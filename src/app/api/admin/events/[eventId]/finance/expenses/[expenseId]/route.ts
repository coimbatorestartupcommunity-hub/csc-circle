import { NextResponse } from "next/server";
import { authResponse } from "@/lib/auth/http";
import { auditFinance, clearReimbursed, financeAccess } from "@/lib/finance/finance-api";
import { isClosedLedgerError, LEDGER_CLOSED, type LooseClient } from "@/lib/finance/finance-settings";
import { attachReceipt, readReceipt, removeReceiptFile } from "@/lib/finance/receipts";

type Params = { params: Promise<{ eventId: string; expenseId: string }> };

async function findExpense(db: LooseClient, eventId: string, expenseId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(expenseId)) return { response: authResponse({ error: "Expense not found." }, 404) };
  const { data, error } = await db
    .from("event_expenses").select("id,description,amount_paise,receipt_path,paid_by,funding_source,entry_type").eq("id", expenseId).eq("event_id", eventId).maybeSingle();
  if (error) return { response: authResponse({ error: "Could not read the expense. Please try again." }, 503) };
  if (!data) return { response: authResponse({ error: "Expense not found." }, 404) };
  return { response: null, expense: data };
}

/** Attaches a receipt to an expense that is already recorded, replacing any earlier one. */
export async function POST(request: Request, { params }: Params) {
  const { eventId, expenseId } = await params;
  const access = await financeAccess(request, eventId);
  if (access.response) return access.response;
  const found = await findExpense(access.db, eventId, expenseId);
  if (found.response) return found.response;

  const form = await request.formData().catch(() => null);
  const file = await readReceipt(form?.get("receipt") ?? null);
  if (file.error !== null) return authResponse({ error: file.error }, 422);
  if (!file.receipt) return authResponse({ error: "Choose a receipt to attach." }, 422);
  if (!(await attachReceipt(access.db, eventId, expenseId, file.receipt))) {
    return authResponse({ error: "The receipt could not be stored. Please try again." }, 503);
  }
  await removeReceiptFile(found.expense.receipt_path);
  await auditFinance(access, "event.expense.receipt_attached", eventId, { expense: found.expense.description });
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: Request, { params }: Params) {
  const { eventId, expenseId } = await params;
  const access = await financeAccess(request, eventId, { reserved: "records.delete" });
  if (access.response) return access.response;
  const found = await findExpense(access.db, eventId, expenseId);
  if (found.response) return found.response;
  const { expense } = found;

  const { error } = await access.db.from("event_expenses").delete().eq("id", expenseId).eq("event_id", eventId);
  if (isClosedLedgerError(error)) return authResponse({ error: LEDGER_CLOSED }, 409);
  if (error) return authResponse({ error: "Could not delete the expense. Please try again." }, 503);
  await removeReceiptFile(expense.receipt_path);
  if (expense.entry_type === "adjustment" || expense.funding_source !== "event_collections") {
    await clearReimbursed(access.db, eventId, access.settings, expense.paid_by);
  }
  await auditFinance(access, "event.expense.deleted", eventId, { expense: expense.description, amount_paise: expense.amount_paise });
  return NextResponse.json({ ok: true });
}
