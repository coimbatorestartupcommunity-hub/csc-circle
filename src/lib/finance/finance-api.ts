import "server-only";
import { randomUUID } from "node:crypto";
import { can, getAdminContext } from "@/lib/admin/gate";
import { authResponse, isSafeOrigin } from "@/lib/auth/http";
import { createAdminClient } from "@/lib/supabase/admin";
import { LEDGER_CLOSED, loadFinanceSettings, type FinanceSettings, type LooseClient } from "@/lib/finance/finance-settings";

export type FinanceAccess =
  | { response: Response }
  | { response: null; userId: string; db: LooseClient; settings: FinanceSettings };

/** Shared guard for every change to an event's money records: permission, origin, a real event, and payments still open. */
export async function financeAccess(request: Request, eventId: string, opts: { allowClosed?: boolean } = {}): Promise<FinanceAccess> {
  const ctx = await getAdminContext();
  if (ctx.mode !== "live" || !ctx.userId || !can(ctx, "payments.verify")) return { response: authResponse({ error: "Unauthorized" }, 403) };
  if (!isSafeOrigin(request)) return { response: authResponse({ error: "Request origin could not be verified." }, 403) };
  if (!/^[0-9a-f-]{36}$/i.test(eventId)) return { response: authResponse({ error: "Event not found." }, 404) };
  const db = createAdminClient() as unknown as LooseClient;
  try {
    const { data: event, error } = await db.from("events").select("id").eq("id", eventId).maybeSingle();
    if (error) throw new Error(error.message);
    if (!event) return { response: authResponse({ error: "Event not found." }, 404) };
    const settings = await loadFinanceSettings(eventId);
    if (settings.closedAt && !opts.allowClosed) return { response: authResponse({ error: LEDGER_CLOSED }, 409) };
    return { response: null, userId: ctx.userId, db, settings };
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

export async function auditFinance(db: LooseClient, actorId: string, action: string, eventId: string, after: object): Promise<void> {
  const { error } = await db.from("audit_logs").insert({
    action, actor_id: actorId, target_type: "event", target_id: eventId, after, correlation_id: randomUUID(),
  });
  if (error) console.error("[finance] audit entry failed:", error);
}
