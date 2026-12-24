import "server-only";
import { can, getAdminContext } from "@/lib/admin/gate";
import type { ReservedPermission } from "@/lib/admin/permissions";
import { recordActivity, reservedAccess, type SignedInAdmin } from "@/lib/admin/reserved-access";
import { authResponse, isSafeOrigin } from "@/lib/auth/http";
import { createAdminClient } from "@/lib/supabase/admin";
import { LEDGER_CLOSED, loadFinanceSettings, type FinanceSettings, type LooseClient } from "@/lib/finance/finance-settings";

export type FinanceAccess =
  | { response: Response }
  | { response: null; admin: SignedInAdmin; userId: string; db: LooseClient; settings: FinanceSettings; eventTitle: string };

/**
 * Shared guard for every change to an event's money records: permission, origin, a real event, and payments still open.
 * Adding expenses and receipts is daily work; everything else names the reserved permission it needs.
 */
export async function financeAccess(request: Request, eventId: string, opts: { allowClosed?: boolean; reserved?: ReservedPermission } = {}): Promise<FinanceAccess> {
  if (!isSafeOrigin(request)) return { response: authResponse({ error: "Request origin could not be verified." }, 403) };
  const ctx = await getAdminContext();
  if (ctx.mode !== "live" || !ctx.userId || !can(ctx, "payments.verify")) return { response: authResponse({ error: "Unauthorized" }, 403) };
  if (opts.reserved) {
    const { refusal } = await reservedAccess(opts.reserved);
    if (refusal) return { response: refusal };
  }
  if (!/^[0-9a-f-]{36}$/i.test(eventId)) return { response: authResponse({ error: "Event not found." }, 404) };
  const db = createAdminClient() as unknown as LooseClient;
  try {
    const { data: event, error } = await db.from("events").select("id,title").eq("id", eventId).maybeSingle();
    if (error) throw new Error(error.message);
    if (!event) return { response: authResponse({ error: "Event not found." }, 404) };
    const settings = await loadFinanceSettings(eventId);
    if (settings.closedAt && !opts.allowClosed) return { response: authResponse({ error: LEDGER_CLOSED }, 409) };
    return { response: null, admin: ctx as SignedInAdmin, userId: ctx.userId, db, settings, eventTitle: event.title };
  } catch (err) {
    console.error("[finance] could not check the event:", err);
    return { response: authResponse({ error: "Could not reach the event records. Please try again." }, 503) };
  }
}

export async function saveFinanceSettings(db: LooseClient, eventId: string, values: Record<string, unknown>): Promise<boolean> {
  const { error } = await db
    .from("event_finance_settings")
    .upsert({ event_id: eventId, ...values, updated_at: new Date().toISOString() }, { onConflict: "event_id" });
  if (error) console.error("[finance] settings update failed:", error);
  return !error;
}

/** A reimbursement marked as paid no longer matches once that partner's advances or adjustments change. */
export async function clearReimbursed(db: LooseClient, eventId: string, settings: FinanceSettings, partner: string): Promise<void> {
  if (!settings.reimbursedPartners.includes(partner)) return;
  await saveFinanceSettings(db, eventId, { reimbursed_partners: settings.reimbursedPartners.filter((k) => k !== partner) });
}

export async function auditFinance(access: Extract<FinanceAccess, { response: null }>, action: string, eventId: string, details: Record<string, unknown>): Promise<void> {
  await recordActivity(access.admin, action, { type: "event", id: eventId }, { title: access.eventTitle, ...details });
}
