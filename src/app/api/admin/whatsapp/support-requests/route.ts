import { z } from "zod";
import { getAdminContext } from "@/lib/admin/gate";
import { recordActivity, reservedAccess } from "@/lib/admin/reserved-access";
import { authResponse, isSafeOrigin } from "@/lib/auth/http";
import { answerSupportRequest, deleteSupportRequest, setSupportRequestDone } from "@/lib/services/support-requests";
import { SUPPORT_REPLY_LIMIT } from "@/lib/whatsapp/message-labels";

const schema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("reply"),
    id: z.uuid(),
    text: z.string().trim().min(1, "Write your answer first.").max(SUPPORT_REPLY_LIMIT, `An answer can have up to ${SUPPORT_REPLY_LIMIT} characters.`),
  }),
  z.object({ action: z.enum(["done", "reopen", "delete"]), id: z.uuid() }),
]);

/** Answers, finishes, reopens or deletes a WhatsApp support request. */
export async function POST(request: Request) {
  if (!isSafeOrigin(request)) return authResponse({ error: "Permission denied." }, 403);
  const ctx = await getAdminContext();
  if (ctx.mode !== "live" || !ctx.userId || !ctx.permissions.has("members.read")) return authResponse({ error: "Permission denied." }, 403);
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return authResponse({ error: parsed.error.issues[0]?.message ?? "This request is not complete." }, 422);
  const input = parsed.data;
  if (input.action === "delete") {
    const { refusal } = await reservedAccess("records.delete");
    if (refusal) return refusal;
  }

  const result =
    input.action === "reply"
      ? await answerSupportRequest(input.id, input.text, ctx.displayName)
      : input.action === "delete"
        ? await deleteSupportRequest(input.id)
        : await setSupportRequestDone(input.id, input.action === "done");
  if (result.error !== null) return authResponse({ error: result.error }, result.status);

  await recordActivity({ ...ctx, userId: ctx.userId }, `support_request.${input.action}`, { type: "whatsapp_support_request", id: input.id });
  return authResponse({ ok: true, message: result.message });
}
