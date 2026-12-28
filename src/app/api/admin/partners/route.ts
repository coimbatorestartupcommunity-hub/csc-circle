import { z } from "zod";
import { recordActivity, reservedAccess } from "@/lib/admin/reserved-access";
import { teamAccessTo } from "@/lib/admin/team-area";
import { authResponse, readAuthBody } from "@/lib/auth/http";
import { readPartnerForm } from "@/lib/partners/rules";
import { deletePartner, savePartner, setPartnerState } from "@/lib/partners/store";

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("save"), id: z.uuid().nullish(), form: z.unknown() }),
  z.object({ action: z.literal("state"), id: z.uuid(), state: z.enum(["new", "called", "answered", "agreed", "declined"]) }),
  z.object({ action: z.literal("delete"), id: z.uuid() }),
]);
const GONE = "This contact is no longer in the list. Please reload the page.";

/** Communities, colleges and companies that the team talks to. Everybody who looks after an area keeps the list up to date. */
export async function POST(request: Request) {
  const { admin, refusal } = await teamAccessTo("partners", request);
  if (refusal) return refusal;
  const parsed = schema.safeParse(await readAuthBody(request));
  if (!parsed.success) return authResponse({ error: "This could not be understood. Please reload the page and try again." }, 422);
  const input = parsed.data;

  try {
    if (input.action === "save") {
      const form = readPartnerForm(input.form);
      if (form.error !== null) return authResponse({ error: form.error }, 422);
      const { result, id } = await savePartner(input.id ?? null, form.values, admin.userId);
      if (result === "gone") return authResponse({ error: GONE }, 404);
      if (result === "double") return authResponse({ error: "A contact with this name is already in the list." }, 409);
      await recordActivity(admin, input.id ? "partner.changed" : "partner.added", { type: "partner_contact", id }, { title: form.values.name });
      return authResponse({ ok: true, id }, input.id ? 200 : 201);
    }
    if (input.action === "delete") {
      const reserved = await reservedAccess("records.delete");
      if (reserved.refusal) return reserved.refusal;
    }
    const name = input.action === "delete" ? await deletePartner(input.id) : await setPartnerState(input.id, input.state);
    if (name === null) return authResponse({ error: GONE }, 404);
    await recordActivity(admin, input.action === "delete" ? "partner.deleted" : "partner.changed", { type: "partner_contact", id: input.id }, { title: name });
    return authResponse({ ok: true });
  } catch (error) {
    console.error("[partners]", input.action, error instanceof Error ? error.message : "unknown error");
    return authResponse({ error: "The contact could not be saved. Please try again." }, 503);
  }
}
