import { NextResponse } from "next/server";
import { z } from "zod";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { isWaiting, type SentKind } from "@/lib/services/already-sent";

export const dynamic = "force-dynamic";

const Query = z.object({ form: z.enum(["consultation", "contact", "event", "collaboration", "resource", "opportunity"] satisfies [SentKind, ...SentKind[]]), id: z.string().uuid() });

/** "waiting" or "answered" for one entry. The random number is known only to the browser that sent it; nothing else is told. */
export async function GET(request: Request) {
  if (!rateLimit(`form-status:${clientIp(request)}`, 60, 900_000).allowed) return NextResponse.json({ error: "Too many requests." }, { status: 429 });
  const parsed = Query.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) return NextResponse.json({ error: "Not found" }, { status: 404 });
  try {
    const state = (await isWaiting(parsed.data.form, parsed.data.id)) ? "waiting" : "answered";
    return NextResponse.json({ state }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("[forms status]", error);
    return NextResponse.json({ error: "Please try again." }, { status: 503 });
  }
}
