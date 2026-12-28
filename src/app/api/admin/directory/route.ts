import { revalidateTag } from "next/cache";
import { z } from "zod";
import { recordActivity } from "@/lib/admin/reserved-access";
import { teamAccessTo } from "@/lib/admin/team-area";
import { authResponse, readAuthBody } from "@/lib/auth/http";
import { askPeople } from "@/lib/directory/ask";
import { PEOPLE_TAG, setPersonState } from "@/lib/directory/people";

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.enum(["approve", "hide", "show"]), id: z.uuid() }),
  z.object({ action: z.literal("ask"), ids: z.array(z.uuid()).max(200).nullable() }),
]);

/** The people of the member survey in the Founder Directory: approve, hide, show again, and ask for permission by email. */
export async function POST(request: Request) {
  const { admin, refusal } = await teamAccessTo("directory", request, ["directory.manage"]);
  if (refusal) return refusal;
  const parsed = schema.safeParse(await readAuthBody(request));
  if (!parsed.success) return authResponse({ error: "This could not be understood. Please reload the page and try again." }, 422);
  const input = parsed.data;
  try {
    if (input.action === "ask") {
      const result = await askPeople(input.ids);
      if (result.sent) await recordActivity(admin, "directory.asked", { type: "survey_person", id: input.ids?.length === 1 ? input.ids[0] : "several" }, { count: result.sent });
      return authResponse({ ok: true, ...result });
    }
    const name = await setPersonState(input.id, input.action);
    if (name === null) return authResponse({ error: "This person is no longer in the list. Please reload the page." }, 404);
    revalidateTag(PEOPLE_TAG, { expire: 0 });
    await recordActivity(admin, `directory.person_${input.action}`, { type: "survey_person", id: input.id }, { title: name });
    return authResponse({ ok: true });
  } catch (error) {
    console.error("[directory]", input.action, error instanceof Error ? error.message : "unknown error");
    return authResponse({ error: "This did not work. Please try again." }, 503);
  }
}
