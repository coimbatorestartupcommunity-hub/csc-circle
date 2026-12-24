import { NextResponse } from "next/server";
import { z } from "zod";
import { authResponse, readAuthBody } from "@/lib/auth/http";
import { auditFinance, financeAccess, saveFinanceSettings } from "@/lib/finance/finance-api";

const schema = z.object({ closed: z.boolean() }).strict();

/** Closes or reopens an event's payments. Closed: no new checkout and a locked ledger. Reports stay available. */
export async function POST(request: Request, { params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const access = await financeAccess(request, eventId, { allowClosed: true, reserved: "finance.close" });
  if (access.response) return access.response;
  const parsed = schema.safeParse(await readAuthBody(request));
  if (!parsed.success) return authResponse({ error: "Invalid request." }, 422);

  const { closed } = parsed.data;
  if (closed === Boolean(access.settings.closedAt)) return NextResponse.json({ ok: true, closed });
  const values = {
    // Keep the partners used so far, so a closed event's split never depends on a later default.
    partners: access.settings.partners,
    closed_at: closed ? new Date().toISOString() : null,
    closed_by: closed ? access.userId : null,
  };
  if (!(await saveFinanceSettings(access.db, eventId, values))) {
    return authResponse({ error: closed ? "Could not close the payments. Please try again." : "Could not reopen the payments. Please try again." }, 503);
  }
  await auditFinance(access, closed ? "event.payments.closed" : "event.payments.reopened", eventId, { closed });
  return NextResponse.json({ ok: true, closed });
}
