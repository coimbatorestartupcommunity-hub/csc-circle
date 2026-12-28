import { revalidatePath, revalidateTag } from "next/cache";
import { z } from "zod";
import { can } from "@/lib/admin/gate";
import { recordActivity, reservedAccess } from "@/lib/admin/reserved-access";
import { teamAccessTo } from "@/lib/admin/team-area";
import { authResponse, readAuthBody } from "@/lib/auth/http";
import { readPlanForm } from "@/lib/event-plan/rules";
import { addPlan, changePlan, deletePlan, findPlan, PLAN_CACHE, tickPlan } from "@/lib/event-plan/store";

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("save"), id: z.uuid().nullish(), form: z.unknown() }),
  z.object({ action: z.literal("tick"), id: z.uuid(), step: z.enum(["called", "dateOk", "hallOk", "sponsorOk"]), done: z.boolean() }),
  z.object({ action: z.literal("delete"), id: z.uuid() }),
]);
const GONE = "This event is no longer in the calendar. Please reload the page.";

/** The plan of the year. Confirmed dates appear on the website, so confirming one needs the permission to publish events. */
export async function POST(request: Request) {
  const { admin, refusal } = await teamAccessTo("event-calendar", request, ["events.update"]);
  if (refusal) return refusal;
  const parsed = schema.safeParse(await readAuthBody(request));
  if (!parsed.success) return authResponse({ error: "This could not be understood. Please reload the page and try again." }, 422);
  const input = parsed.data;

  try {
    const before = input.id ? await findPlan(input.id) : null;
    if (input.id && !before) return authResponse({ error: GONE }, 404);
    if (input.action === "tick") {
      if (!(await tickPlan(input.id, input.step, input.done))) return authResponse({ error: GONE }, 404);
      return authResponse({ ok: true });
    }
    if (input.action === "delete") {
      const reserved = await reservedAccess("records.delete");
      if (reserved.refusal) return reserved.refusal;
      if (!(await deletePlan(input.id))) return authResponse({ error: GONE }, 404);
      await recordActivity(admin, "event_plan.deleted", { type: "event_plan", id: input.id }, { title: before!.title });
      showOnWebsite();
      return authResponse({ ok: true });
    }

    const form = readPlanForm(input.form);
    if (form.error !== null) return authResponse({ error: form.error }, 422);
    const { values } = form;
    const isPublic = values.state === "confirmed" || before?.state === "confirmed";
    if (isPublic && !can(admin, "events.publish")) return authResponse({ error: "Confirmed events are shown on the website. You need the permission to publish events to change this." }, 403);
    const id = input.id ?? (await addPlan(values, admin.userId));
    if (input.id && !(await changePlan(input.id, values))) return authResponse({ error: GONE }, 404);
    const confirmed = values.state === "confirmed" && before?.state !== "confirmed";
    await recordActivity(admin, confirmed ? "event_plan.confirmed" : before ? "event_plan.changed" : "event_plan.added", { type: "event_plan", id }, { title: values.title });
    if (isPublic) showOnWebsite();
    return authResponse({ ok: true, id }, before ? 200 : 201);
  } catch (error) {
    console.error("[event-calendar]", input.action, error instanceof Error ? error.message : "unknown error");
    return authResponse({ error: "The calendar could not be saved. Please try again." }, 503);
  }
}

function showOnWebsite() {
  revalidateTag(PLAN_CACHE, "max");
  revalidatePath("/events");
}
