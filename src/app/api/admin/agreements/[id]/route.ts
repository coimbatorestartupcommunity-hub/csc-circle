import { NextResponse } from "next/server";
import { z } from "zod";
import { getAdminContext, can } from "@/lib/admin/gate";
import { recordActivity, reservedAccess } from "@/lib/admin/reserved-access";
import { authResponse, isSafeOrigin, readAuthBody } from "@/lib/auth/http";
import { agreementsTable, type DigitalAgreementRow } from "@/lib/agreements/db";
import { sendAgreementCopyEmail, sendAgreementInvitationEmail, sendAgreementInvitationWhatsApp } from "@/lib/agreements/notify";
import { agreementPdf, withSigningLink } from "@/lib/agreements/record";
import { siteConfig } from "@/lib/content/site";

const patchSchema = z.object({
  action: z.enum(["void", "resend", "send", "email_copy"]),
});

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await getAdminContext();
  if (ctx.mode !== "live" || !can(ctx, "settings.read")) {
    return authResponse({ error: "Unauthorized" }, 403);
  }
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return authResponse({ error: "Not found" }, 404);
  const { data, error } = await agreementsTable().select("*").eq("id", id).maybeSingle();
  if (error || !data) return authResponse({ error: "Not found" }, 404);
  return NextResponse.json(
    { agreement: withSigningLink(data as DigitalAgreementRow, can(ctx, "agreements.manage")) },
    {
      headers: {
        "Cache-Control": "private, no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
        Pragma: "no-cache",
        Expires: "0",
      },
    },
  );
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { admin, refusal } = await reservedAccess("agreements.manage");
  if (refusal) return refusal;
  if (!isSafeOrigin(request)) {
    return authResponse({ error: "Request origin could not be verified." }, 403);
  }
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return authResponse({ error: "Not found" }, 404);

  const body = await readAuthBody(request);
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) return authResponse({ error: "Invalid action." }, 422);

  const { data } = await agreementsTable().select("*").eq("id", id).maybeSingle();
  const agreement = data as DigitalAgreementRow | null;
  if (!agreement) return authResponse({ error: "Agreement not found." }, 404);
  const record = (action: string, details: Record<string, unknown> = {}) =>
    recordActivity(admin, action, { type: "agreement", id }, { title: agreement.title, reference: agreement.reference_code, recipient: agreement.recipient_name, ...details });

  if (parsed.data.action === "void") {
    if (agreement.status === "signed") {
      return authResponse({ error: "Signed agreements cannot be voided." }, 409);
    }
    const { data: updated, error } = await agreementsTable()
      .update({ status: "voided", updated_at: new Date().toISOString() })
      .eq("id", id)
      .select("*")
      .single();
    if (error) return authResponse({ error: "Could not void agreement." }, 503);
    await record("agreement.withdrawn");
    return NextResponse.json({ agreement: updated as DigitalAgreementRow });
  }

  const signingUrl = `${siteConfig.url}/agreements/sign/${agreement.signing_token}`;

  const pdfOf = (row: DigitalAgreementRow, version?: "current" | "original") =>
    agreementPdf(row, version).catch((err: unknown) => {
      console.error("[agreements] PDF failed:", err instanceof Error ? err.message : "unknown error");
      return null;
    });

  // The signer gets the current PDF again; after an amendment the signed original comes with it.
  if (parsed.data.action === "email_copy") {
    if (agreement.status !== "signed" || !agreement.signed_at) return authResponse({ error: "Only a signed agreement can be sent as a copy." }, 409);
    const amendedAt = agreement.amendments?.at(-1)?.amended_at ?? null;
    const files = await Promise.all([pdfOf(agreement), ...(amendedAt ? [pdfOf(agreement, "original")] : [])]);
    if (files.some((file) => !file)) return authResponse({ error: "The PDF could not be created, so nothing was sent. Please try again." }, 503);
    const emailed = await sendAgreementCopyEmail(
      {
        agreementId: agreement.id,
        referenceCode: agreement.reference_code,
        title: agreement.title,
        recipientEmail: agreement.recipient_email,
        recipientName: agreement.recipient_name,
        signedName: agreement.signed_name || agreement.recipient_name,
        signedAt: agreement.signed_at,
        agreementUrl: signingUrl,
        amendedAt,
      },
      files.flatMap((file) => file ?? []),
    );
    if (!emailed) return authResponse({ error: "The email could not be sent. Please try again in a moment." }, 502);
    await record("agreement.copy_emailed");
    return NextResponse.json({ ok: true, emailed });
  }

  /** Sends the signing link and the PDF by email and, when a number is on file, the link on WhatsApp. Says honestly what was sent. */
  const invite = async (row: DigitalAgreementRow) => {
    const invitation = { recipientName: agreement.recipient_name, title: agreement.title, referenceCode: agreement.reference_code, signingUrl };
    const file = await pdfOf(row);
    const [emailed, whatsapp] = await Promise.all([
      sendAgreementInvitationEmail({ ...invitation, recipientEmail: agreement.recipient_email }, file),
      sendAgreementInvitationWhatsApp({ ...invitation, recipientWhatsapp: agreement.recipient_whatsapp }).catch(() => ({ sent: false })),
    ]);
    await record("agreement.sent", { emailed, whatsapp: whatsapp.sent });
    return NextResponse.json({ ok: true, signingUrl, emailed, whatsapp: whatsapp.sent });
  };

  // Explicit, human-triggered issue of a draft: this is the ONLY path that first emails the partner.
  if (parsed.data.action === "send") {
    if (agreement.status !== "draft") {
      return authResponse({ error: "Only draft agreements can be sent for signing." }, 409);
    }
    // Start the 30-day signing window now, not at draft creation.
    const now = new Date();
    const { data: issued, error: issueError } = await agreementsTable()
      .update({
        status: "sent",
        issued_at: now.toISOString(),
        expires_at: new Date(now.getTime() + 30 * 86_400_000).toISOString(),
        updated_at: now.toISOString(),
      })
      .eq("id", id)
      .eq("status", "draft") // guards against a double click sending twice
      .select("*");
    if (issueError) return authResponse({ error: "The agreement could not be sent. Please try again." }, 503);
    if (!issued?.length) return authResponse({ error: "This agreement was already sent. Please reload the page." }, 409);
    return invite(issued[0] as DigitalAgreementRow);
  }

  if (agreement.status !== "sent" && agreement.status !== "opened") {
    return authResponse({ error: "Only agreements that are waiting for a signature can be sent again." }, 409);
  }
  return invite(agreement);
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { admin, refusal } = await reservedAccess("agreements.manage");
  if (refusal) return refusal;
  if (!isSafeOrigin(request)) {
    return authResponse({ error: "Request origin could not be verified." }, 403);
  }
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return authResponse({ error: "Not found" }, 404);

  const { data } = await agreementsTable().select("*").eq("id", id).maybeSingle();
  const agreement = data as DigitalAgreementRow | null;
  if (!agreement) return authResponse({ error: "Agreement not found." }, 404);
  if (agreement.status === "signed") {
    return authResponse({ error: "A signed agreement is a legal record, so it can't be deleted." }, 409);
  }

  // If partner logo was stored, clean it up
  if (agreement.partner_logo_path) {
    try {
      const { createAdminClient } = await import("@/lib/supabase/admin");
      await createAdminClient()
        .storage.from("agreement-assets")
        .remove([agreement.partner_logo_path]);
    } catch {
      // Best-effort cleanup
    }
  }

  const { error } = await agreementsTable().delete().eq("id", id);
  if (error) {
    console.error("[agreements] delete failed:", error.message);
    return authResponse({ error: "The agreement could not be deleted. Please try again." }, 500);
  }
  await recordActivity(admin, "agreement.deleted", { type: "agreement", id }, { title: agreement.title, reference: agreement.reference_code, recipient: agreement.recipient_name });

  return NextResponse.json({ ok: true, deletedId: id });
}
