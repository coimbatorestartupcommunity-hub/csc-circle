import { NextResponse } from "next/server";
import sharp from "sharp";
import { z } from "zod";
import { authResponse, readAuthBody } from "@/lib/auth/http";
import { MAX_PARTNERS } from "@/lib/finance/event-finance";
import { auditFinance, financeAccess, saveFinanceSettings } from "@/lib/finance/finance-api";
import { createAdminClient } from "@/lib/supabase/admin";

const MAX_LOGO_BYTES = 4 * 1024 * 1024;
const nameSchema = z.string().trim().min(2).max(80);

/** Adds an event partner, or replaces the logo of a partner with the same name. */
export async function POST(request: Request, { params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const access = await financeAccess(request, eventId);
  if (access.response) return access.response;
  const form = await request.formData().catch(() => null);
  const name = nameSchema.safeParse(form?.get("name"));
  if (!form || !name.success) return authResponse({ error: "Enter the partner's name (2 to 80 characters)." }, 422);

  const { partners } = access.settings;
  const existing = partners.find((p) => p.name.toLowerCase() === name.data.toLowerCase());
  const file = form.get("logo");
  const hasLogo = file instanceof File && file.size > 0;
  if (existing && !hasLogo) return authResponse({ error: "This partner is already in the list." }, 409);
  if (!existing && partners.length >= MAX_PARTNERS) return authResponse({ error: `An event can have up to ${MAX_PARTNERS} partners.` }, 422);

  let key = existing?.key ?? (name.data.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 34) || "partner");
  if (!existing && (key.length < 2 || key === "other" || partners.some((p) => p.key === key))) key = `${key}_${Date.now().toString(36).slice(-4)}`;

  let logo = existing?.logo ?? null;
  if (hasLogo) {
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > MAX_LOGO_BYTES) {
      return authResponse({ error: "The logo must be a PNG, JPG or WebP image under 4 MB." }, 422);
    }
    let png: Buffer;
    try {
      png = await sharp(Buffer.from(await file.arrayBuffer()), { limitInputPixels: 40_000_000 }).rotate().resize(600, 600, { fit: "inside", withoutEnlargement: true }).png().toBuffer();
    } catch {
      return authResponse({ error: "This logo could not be read. Please choose another image." }, 422);
    }
    logo = `logos/${eventId}/${key}-${Date.now()}.png`;
    const { error } = await createAdminClient().storage.from("event-receipts").upload(logo, png, { contentType: "image/png" });
    if (error) return authResponse({ error: "The logo could not be stored, so nothing was saved. Please try again." }, 503);
  }

  const next = existing
    ? partners.map((p) => (p.key === key ? { ...p, logo } : p))
    : [...partners, { key, name: name.data, logo }];
  if (!(await saveFinanceSettings(access.db, eventId, { partners: next }))) return authResponse({ error: "Could not save the partner. Please try again." }, 503);
  await auditFinance(access.db, access.userId, existing ? "event.finance.partner_logo_updated" : "event.finance.partner_added", eventId, { key, name: name.data });
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: Request, { params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const access = await financeAccess(request, eventId);
  if (access.response) return access.response;
  const key = (await readAuthBody(request))?.key;
  const { partners, reimbursedPartners } = access.settings;
  const partner = partners.find((p) => p.key === key);
  if (!partner) return authResponse({ error: "That partner is not part of this event." }, 404);
  if (partners.length === 1) return authResponse({ error: "An event needs at least one partner." }, 422);

  const { count, error } = await access.db
    .from("event_expenses")
    .select("id", { count: "exact", head: true })
    .eq("event_id", eventId)
    .eq("paid_by", partner.key)
    .or("funding_source.eq.out_of_pocket_advance,entry_type.eq.adjustment");
  if (error) return authResponse({ error: "Could not check this partner's entries. Please try again." }, 503);
  if (count) return authResponse({ error: `${partner.name} has advances or adjustments in this event. Remove those entries first.` }, 409);

  const saved = await saveFinanceSettings(access.db, eventId, {
    partners: partners.filter((p) => p.key !== partner.key),
    reimbursed_partners: reimbursedPartners.filter((k) => k !== partner.key),
  });
  if (!saved) return authResponse({ error: "Could not remove the partner. Please try again." }, 503);
  await auditFinance(access.db, access.userId, "event.finance.partner_removed", eventId, { key: partner.key, name: partner.name });
  return NextResponse.json({ ok: true });
}
