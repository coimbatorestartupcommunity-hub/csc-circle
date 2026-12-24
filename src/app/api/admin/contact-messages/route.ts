import { z } from "zod";
import { can, getAdminContext } from "@/lib/admin/gate";
import { recordActivity, reservedAccess } from "@/lib/admin/reserved-access";
import { authResponse, isSafeOrigin, readAuthBody } from "@/lib/auth/http";
import { deleteContactMessage, setContactMessageHandled } from "@/lib/services/contact-messages";

const bodySchema = z.object({ id: z.uuid(), action: z.enum(["answered", "reopen", "delete"]) });

/** Marks a message from the contact form as answered, opens it again or deletes it. */
export async function POST(request: Request) {
  if (!isSafeOrigin(request)) return authResponse({ error: "Permission denied." }, 403);
  const ctx = await getAdminContext();
  if (ctx.mode !== "live" || !ctx.userId || !can(ctx, "consultations.manage")) return authResponse({ error: "Permission denied." }, 403);
  const body = bodySchema.safeParse(await readAuthBody(request));
  if (!body.success) return authResponse({ error: "This message was not found. Please reload the page." }, 422);

  const { id, action } = body.data;
  if (action === "delete") {
    const { refusal } = await reservedAccess("records.delete");
    if (refusal) return refusal;
  }
  try {
    const found = action === "delete" ? await deleteContactMessage(id) : await setContactMessageHandled(id, action === "answered", ctx.userId);
    if (!found) return authResponse({ error: "This message no longer exists. Please reload the page." }, 404);
    await recordActivity({ ...ctx, userId: ctx.userId }, `contact_message.${action}`, { type: "contact_submissions", id });
    return authResponse({ ok: true });
  } catch (error) {
    console.error("[contact] change failed:", error instanceof Error ? error.message : "unknown error");
    return authResponse({ error: "The change could not be saved. Please try again." }, 503);
  }
}
