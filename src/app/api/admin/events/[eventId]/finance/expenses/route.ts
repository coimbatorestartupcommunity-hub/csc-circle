import { NextResponse } from "next/server";
import { z } from "zod";
import { getAdminContext, can } from "@/lib/admin/gate";
import { authResponse, isSafeOrigin } from "@/lib/auth/http";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseRupeesToPaise } from "@/lib/finance/event-finance";

const MAX_RECEIPT_BYTES = 8 * 1024 * 1024;
const RECEIPT_MIME = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp"]);
const EXT: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

const fieldsSchema = z.object({
  description: z.string().trim().min(3).max(200),
  category: z.enum(["venue", "food", "decor", "printing", "marketing", "equipment", "speaker", "transport", "other"]),
  paidBy: z.enum(["csc", "rotaract_texcity", "she_builds", "other"]),
  incurredOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  notes: z.string().trim().max(1000).optional(),
  fundingSource: z.enum(["event_collections", "out_of_pocket_advance"]),
});

/** Adds an expense, optionally with its receipt (PDF or image, up to 8 MB). */
export async function POST(request: Request, { params }: { params: Promise<{ eventId: string }> }) {
  const ctx = await getAdminContext();
  if (ctx.mode !== "live" || !can(ctx, "payments.verify")) return authResponse({ error: "Unauthorized" }, 403);
  if (!isSafeOrigin(request)) return authResponse({ error: "Request origin could not be verified." }, 403);

  const { eventId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(eventId)) return authResponse({ error: "Not found" }, 404);

  const form = await request.formData().catch(() => null);
  if (!form) return authResponse({ error: "Invalid form data." }, 422);

  const parsed = fieldsSchema.safeParse({
    description: form.get("description"),
    category: form.get("category"),
    paidBy: form.get("paidBy"),
    incurredOn: form.get("incurredOn"),
    notes: (form.get("notes") as string | null) || undefined,
    fundingSource: form.get("fundingSource") || "out_of_pocket_advance",
  });
  if (!parsed.success) return authResponse({ error: parsed.error.issues[0]?.message ?? "Invalid expense fields." }, 422);

  const amountPaise = parseRupeesToPaise(String(form.get("amount") ?? ""));
  if (!amountPaise || amountPaise > 100_000_000) return authResponse({ error: "Enter a valid amount in rupees (up to 10,00,000)." }, 422);

  const file = form.get("receipt");
  let receipt: { bytes: Buffer; mime: string } | null = null;
  if (file instanceof File && file.size > 0) {
    if (!RECEIPT_MIME.has(file.type)) return authResponse({ error: "Receipt must be a PDF, JPG, PNG or WebP file." }, 422);
    if (file.size > MAX_RECEIPT_BYTES) return authResponse({ error: "Receipt must be 8 MB or smaller." }, 422);
    receipt = { bytes: Buffer.from(await file.arrayBuffer()), mime: file.type };
  }

  const admin = createAdminClient();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = admin as unknown as { from: (t: string) => any };

  const { data: event } = await db.from("events").select("id").eq("id", eventId).maybeSingle();
  if (!event) return authResponse({ error: "Event not found." }, 404);

  const { data: row, error } = await db
    .from("event_expenses")
    .insert({
      event_id: eventId,
      description: parsed.data.description,
      category: parsed.data.category,
      amount_paise: amountPaise,
      paid_by: parsed.data.paidBy,
      funding_source: parsed.data.fundingSource,
      incurred_on: parsed.data.incurredOn,
      notes: parsed.data.notes ?? null,
      created_by: ctx.userId,
    })
    .select("id")
    .single();
  if (error || !row) {
    console.error("[finance] expense insert failed:", error);
    return authResponse({ error: "Could not save the expense." }, 503);
  }

  if (receipt) {
    const receiptPath = `${eventId}/${row.id}.${EXT[receipt.mime]}`;
    const { error: uploadError } = await admin.storage.from("event-receipts").upload(receiptPath, receipt.bytes, { contentType: receipt.mime, upsert: true });
    if (uploadError) {
      // Do not leave an expense that claims a receipt it does not have.
      await db.from("event_expenses").delete().eq("id", row.id);
      return authResponse({ error: "Receipt upload failed, so the expense was not saved. Please try again." }, 503);
    }
    await db.from("event_expenses").update({ receipt_path: receiptPath, receipt_mime: receipt.mime, updated_at: new Date().toISOString() }).eq("id", row.id);
  }

  return NextResponse.json({ ok: true, id: row.id }, { status: 201, headers: { "Cache-Control": "private, no-store" } });
}
