import { NextResponse } from "next/server";
import { getAdminContext, can } from "@/lib/admin/gate";
import { authResponse, isSafeOrigin } from "@/lib/auth/http";
import { createAdminClient } from "@/lib/supabase/admin";

export async function DELETE(request: Request, { params }: { params: Promise<{ eventId: string; expenseId: string }> }) {
  const ctx = await getAdminContext();
  if (ctx.mode !== "live" || !can(ctx, "payments.verify")) return authResponse({ error: "Unauthorized" }, 403);
  if (!isSafeOrigin(request)) return authResponse({ error: "Request origin could not be verified." }, 403);

  const { eventId, expenseId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(eventId) || !/^[0-9a-f-]{36}$/i.test(expenseId)) return authResponse({ error: "Not found" }, 404);

  const admin = createAdminClient();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = admin as unknown as { from: (t: string) => any };
  const { data: expense } = await db.from("event_expenses").select("id,receipt_path").eq("id", expenseId).eq("event_id", eventId).maybeSingle();
  if (!expense) return authResponse({ error: "Expense not found." }, 404);

  const { error } = await db.from("event_expenses").delete().eq("id", expenseId).eq("event_id", eventId);
  if (error) return authResponse({ error: "Could not delete the expense." }, 503);
  if (expense.receipt_path) await admin.storage.from("event-receipts").remove([expense.receipt_path]).catch(() => undefined);
  return NextResponse.json({ ok: true });
}
