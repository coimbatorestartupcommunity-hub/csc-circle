import { revalidateTag } from "next/cache";
import { z } from "zod";
import { authResponse, isSafeOrigin, readAuthBody } from "@/lib/auth/http";
import { decisionByEmail, decisionByToken, PEOPLE_TAG, saveDecision } from "@/lib/directory/people";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { getMemberContext } from "@/lib/services/member/context";

const schema = z.object({
  /** From the email. Without it, the signed-in person decides. */
  token: z.uuid().nullish(),
  choice: z.enum(["yes", "no"]),
  about: z.string().trim().max(400, "Please keep the text under 400 characters.").nullish(),
});

/** Somebody who answered the member survey says whether the startup may appear in the Founder Directory. */
export async function POST(request: Request) {
  if (!isSafeOrigin(request)) return authResponse({ error: "Request origin could not be verified." }, 403);
  if (!rateLimit(`directory-choice:${clientIp(request)}`, 30, 60 * 60_000).allowed) return authResponse({ error: "Too many tries in a short time. Please try again later." }, 429);
  const parsed = schema.safeParse(await readAuthBody(request));
  if (!parsed.success) return authResponse({ error: parsed.error.issues[0]?.message ?? "Please check your answer." }, 422);
  const { token, choice, about } = parsed.data;
  if (choice === "yes" && about !== null && about !== undefined && about.length < 10) return authResponse({ error: "Please describe your startup in at least 10 characters." }, 422);
  try {
    let decision = null;
    if (token) decision = await decisionByToken(token);
    else {
      const ctx = await getMemberContext();
      if (ctx.mode !== "live" || !ctx.user?.email || !ctx.user.emailVerified) return authResponse({ error: "Please sign in first." }, 401);
      decision = await decisionByEmail(ctx.user.email);
    }
    if (!decision) return authResponse({ error: "We could not find your survey answers. Please open the link from the email again." }, 404);
    await saveDecision(decision.id, choice, choice === "yes" ? about ?? null : null);
    revalidateTag(PEOPLE_TAG, { expire: 0 });
    return authResponse({ ok: true, choice });
  } catch (error) {
    console.error("[directory] a decision was not saved:", error instanceof Error ? error.message : "unknown error");
    return authResponse({ error: "Your answer was not saved. Please try again." }, 503);
  }
}
