import { NextResponse } from "next/server";
import { z } from "zod";
import { authResponse, readAuthBody } from "@/lib/auth/http";
import { parseRupeesToPaise } from "@/lib/finance/event-finance";
import { auditFinance, financeAccess, saveFinanceSettings } from "@/lib/finance/finance-api";

const schema = z
  .object({
    /** Rupees as typed. Empty or 0 clears it. */
    pgTax: z.string().trim().max(20).optional(),
    /** Empty means the report uses the closing date, or today's date. */
    reportDate: z.union([z.literal(""), z.string().date()]).optional(),
    reimbursed: z.object({ partner: z.string().max(40), paid: z.boolean() }).optional(),
  })
  .strict();

/** Payment gateway taxes, the date printed on the report, and whether a partner has been reimbursed. */
export async function PATCH(request: Request, { params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const access = await financeAccess(request, eventId, { reserved: "finance.close" });
  if (access.response) return access.response;
  const parsed = schema.safeParse(await readAuthBody(request));
  if (!parsed.success) return authResponse({ error: "Please check the values and try again." }, 422);

  const { pgTax, reportDate, reimbursed } = parsed.data;
  const values: Record<string, unknown> = {};
  if (pgTax !== undefined) {
    const paise = /^(0+(\.0{1,2})?)?$/.test(pgTax) ? 0 : parseRupeesToPaise(pgTax);
    if (paise === null || paise > 100_000_000) return authResponse({ error: "Enter the taxes and charges in rupees, for example 84.85." }, 422);
    values.pg_tax_paise = paise;
  }
  if (reportDate !== undefined) values.report_date = reportDate || null;
  if (reimbursed) {
    if (!access.settings.partners.some((p) => p.key === reimbursed.partner)) return authResponse({ error: "That partner is not part of this event." }, 422);
    const rest = access.settings.reimbursedPartners.filter((k) => k !== reimbursed.partner);
    values.reimbursed_partners = reimbursed.paid ? [...rest, reimbursed.partner] : rest;
  }
  if (Object.keys(values).length === 0) return authResponse({ error: "Nothing to change." }, 422);

  if (!(await saveFinanceSettings(access.db, eventId, values))) return authResponse({ error: "Could not save the change. Please try again." }, 503);
  await auditFinance(access, "event.finance.settings_updated", eventId, values);
  return NextResponse.json({ ok: true });
}
