import { NextResponse } from "next/server";
import { z } from "zod";
import { authResponse } from "@/lib/auth/http";
import { EXPENSE_CATEGORIES, parseRupeesToPaise, type ExpenseCategory } from "@/lib/finance/event-finance";
import { auditFinance, clearReimbursed, financeAccess } from "@/lib/finance/finance-api";
import { isClosedLedgerError, LEDGER_CLOSED } from "@/lib/finance/finance-settings";
import { attachReceipt, readReceipt } from "@/lib/finance/receipts";

const categories = Object.keys(EXPENSE_CATEGORIES) as [ExpenseCategory, ...ExpenseCategory[]];

const fieldsSchema = z.object({
  description: z.string().trim().min(3, "Say what it was for (at least 3 characters).").max(200),
  category: z.enum(categories),
  // "collection" = paid from the event money, "advance:<partner>" = paid from their own pocket, "adjust:<partner>" = charged back to them.
  source: z.string().regex(/^(collection|(advance|adjust):[a-z0-9_]{2,40})$/, "Choose who paid."),
  incurredOn: z.string().date("Choose the date."),
  notes: z.string().trim().max(1000).optional(),
});

/** Adds an expense or a partner adjustment, optionally with its receipt. */
export async function POST(request: Request, { params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const access = await financeAccess(request, eventId);
  if (access.response) return access.response;
  const { db, settings } = access;

  const form = await request.formData().catch(() => null);
  if (!form) return authResponse({ error: "Invalid form data." }, 422);
  const parsed = fieldsSchema.safeParse({
    description: form.get("description"),
    category: form.get("category"),
    source: form.get("source"),
    incurredOn: form.get("incurredOn"),
    notes: (form.get("notes") as string | null) || undefined,
  });
  if (!parsed.success) return authResponse({ error: parsed.error.issues[0]?.message ?? "Please check the expense details." }, 422);

  const [kind, key = "csc"] = parsed.data.source.split(":");
  const isPartner = settings.partners.some((p) => p.key === key);
  if ((kind === "adjust" && !isPartner) || (kind === "advance" && !isPartner && key !== "other")) {
    return authResponse({ error: "That partner is not part of this event." }, 422);
  }
  const amountPaise = parseRupeesToPaise(String(form.get("amount") ?? ""));
  if (!amountPaise || amountPaise > 100_000_000) return authResponse({ error: "Enter a valid amount in rupees (up to 10,00,000)." }, 422);
  const file = await readReceipt(form.get("receipt"));
  if (file.error !== null) return authResponse({ error: file.error }, 422);

  const { data: row, error } = await db
    .from("event_expenses")
    .insert({
      event_id: eventId,
      description: parsed.data.description,
      category: parsed.data.category,
      amount_paise: amountPaise,
      entry_type: kind === "adjust" ? "adjustment" : "expense",
      paid_by: key,
      funding_source: kind === "collection" ? "event_collections" : "out_of_pocket_advance",
      incurred_on: parsed.data.incurredOn,
      notes: parsed.data.notes ?? null,
      created_by: access.userId,
    })
    .select("id")
    .single();
  if (isClosedLedgerError(error)) return authResponse({ error: LEDGER_CLOSED }, 409);
  if (error || !row) {
    console.error("[finance] expense insert failed:", error);
    return authResponse({ error: "Could not save the expense. Please try again." }, 503);
  }

  if (file.receipt && !(await attachReceipt(db, eventId, row.id, file.receipt))) {
    // Do not leave an expense that claims a receipt it does not have.
    await db.from("event_expenses").delete().eq("id", row.id);
    return authResponse({ error: "The receipt could not be stored, so the expense was not saved. Please try again." }, 503);
  }
  if (kind !== "collection") await clearReimbursed(db, eventId, settings, key);
  await auditFinance(access, "event.expense.added", eventId, { expense: parsed.data.description, amount_paise: amountPaise });
  return NextResponse.json({ ok: true, id: row.id }, { status: 201, headers: { "Cache-Control": "private, no-store" } });
}
