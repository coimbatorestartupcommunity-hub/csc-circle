import { z } from "zod";
import { findAgreementBySeal, SEAL_CODE } from "@/lib/agreements/record";
import { authResponse, readAuthBody } from "@/lib/auth/http";
import { clientIp, rateLimit } from "@/lib/rate-limit";

const bodySchema = z.object({ code: z.string().max(200).transform((value) => value.replace(/\s+/g, "").toLowerCase()).pipe(z.string().regex(SEAL_CODE)) });

/** Tells anyone whether a seal code belongs to an agreement signed through CSC Circle. The text itself is never shown. */
export async function POST(request: Request) {
  if (!rateLimit(`verify-agreement:${clientIp(request)}`, 20, 10 * 60_000).allowed) return authResponse({ error: "Too many checks. Please try again in a few minutes." }, 429);
  const body = bodySchema.safeParse(await readAuthBody(request));
  if (!body.success) return authResponse({ error: "A seal code has exactly 64 characters, using only the digits 0 to 9 and the letters a to f." }, 422);
  try {
    const agreement = await findAgreementBySeal(body.data.code);
    return authResponse({ ok: true, agreement });
  } catch (error) {
    console.error("[agreements] seal check failed:", error instanceof Error ? error.message : "unknown error");
    return authResponse({ error: "The check is not available right now. Please try again in a moment." }, 503);
  }
}
