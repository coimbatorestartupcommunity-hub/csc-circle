import { z } from "zod";
import { authResponse, isSafeOrigin, readAuthBody } from "@/lib/auth/http";
import { MAX_TOPICS, TOPIC_KEYS } from "@/lib/content/topics";
import { introductionState, joinIntroductions, leaveIntroductions } from "@/lib/events/introductions-store";
import { rateLimit } from "@/lib/rate-limit";
import { memberServices } from "@/lib/services/member/services";
import { getAuthUser } from "@/lib/supabase/server";

const topics = z.array(z.enum(TOPIC_KEYS)).max(MAX_TOPICS);
const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("join"), registrationId: z.uuid(), lookingFor: topics.min(1, "Choose at least one thing you are looking for."), canHelpWith: topics }),
  z.object({ action: z.literal("leave"), registrationId: z.uuid() }),
]);

/** The pass belongs to the signed-in person, or null. */
async function owner(registrationId: string | null): Promise<string | null> {
  const user = await getAuthUser();
  if (!user || !registrationId || !z.uuid().safeParse(registrationId).success) return null;
  return (await memberServices.getRegistration(registrationId)).ok ? user.id : null;
}

/** The three people a guest should meet, for the pass page. */
export async function GET(request: Request) {
  const registrationId = new URL(request.url).searchParams.get("registration");
  try {
    const userId = await owner(registrationId);
    if (!userId) return authResponse({ error: "Please sign in with the account of this pass." }, 403);
    const state = await introductionState(registrationId!, userId);
    return state ? authResponse({ ok: true, state }) : authResponse({ error: "This pass was not found." }, 404);
  } catch (error) {
    console.error("[introductions]", error instanceof Error ? error.message : "unknown error");
    return authResponse({ error: "The introductions could not be loaded. Please try again." }, 503);
  }
}

/** Takes part, changes the choices, or stops. */
export async function POST(request: Request) {
  if (!isSafeOrigin(request)) return authResponse({ error: "Request origin could not be verified." }, 403);
  const parsed = schema.safeParse(await readAuthBody(request));
  if (!parsed.success) return authResponse({ error: parsed.error.issues[0]?.message ?? "Please check your choices." }, 422);
  const input = parsed.data;
  try {
    const userId = await owner(input.registrationId);
    if (!userId) return authResponse({ error: "Please sign in with the account of this pass." }, 403);
    if (!rateLimit(`introductions:${userId}`, 30, 60 * 60_000).allowed) return authResponse({ error: "Too many changes in a short time. Please try again later." }, 429);
    if (input.action === "leave") await leaveIntroductions(input.registrationId);
    else {
      const result = await joinIntroductions(input.registrationId, { lookingFor: [...new Set(input.lookingFor)], canHelpWith: [...new Set(input.canHelpWith)] });
      if (result === "missing") return authResponse({ error: "This pass is not confirmed yet." }, 409);
      if (result === "closed") return authResponse({ error: "This event is over." }, 409);
    }
    return authResponse({ ok: true, state: await introductionState(input.registrationId, userId) });
  } catch (error) {
    console.error("[introductions]", input.action, error instanceof Error ? error.message : "unknown error");
    return authResponse({ error: "This could not be saved. Please try again." }, 503);
  }
}
