import { NextResponse } from "next/server";
import { isMemberGroup, MEMBER_GROUPS } from "@/lib/content/member-groups";
import { fetchDiscoverableMembers } from "@/lib/services/member/discoverable";
import { rateLimit, rateLimitResponse } from "@/lib/rate-limit";

const PAGE = 50;

/** The list of CSC profiles with its search and filters. */
export async function GET(request: Request) {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const limitCheck = rateLimit(`members-search:${ip}`, 60, 60_000);
  if (!limitCheck.allowed) return rateLimitResponse("Search limit reached. Please wait a moment.", limitCheck, 60);
  const url = new URL(request.url);
  const value = (name: string) => (url.searchParams.get(name) ?? "").trim().slice(0, 80);
  const group = value("group");
  const offset = Math.max(0, Math.min(Number(url.searchParams.get("offset") ?? 0) || 0, 10000));

  try {
    const { members, total } = await fetchDiscoverableMembers({
      search: value("q"), roles: isMemberGroup(group) ? [...MEMBER_GROUPS[group].roles] : null, city: value("city"), industry: value("industry"), skill: value("skill"), lookingFor: value("looking"), canHelpWith: value("help"), limit: PAGE, offset,
    });
    return NextResponse.json({ members, total, hasMore: offset + members.length < total }, { headers: { "Cache-Control": "private, no-cache, no-store, must-revalidate" } });
  } catch (err) {
    console.error("[api/members] Failed to load discoverable members:", err);
    return NextResponse.json({ error: "Member profiles could not be loaded. Please try again in a moment." }, { status: 503 });
  }
}
