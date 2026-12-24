import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { requireAdminPagePermission } from "@/lib/admin/gate";
import { communityDataFilterSchema } from "@/lib/community-data/schema";
import { getCommunityMember, type CommunityMemberDetails } from "@/lib/community-data/service";
import { SurveyAnswersView } from "./answers-view";

export const metadata: Metadata = { title: "Survey Answers", robots: { index: false, follow: false, noarchive: true } };

export default async function SurveyAnswersPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const context = await requireAdminPagePermission("members.read");
  const [{ id }, query] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/i.test(id) || context.mode !== "live") notFound();

  // The filters of the list stay in the address, so "Back" and "Next" follow the list the person came from.
  const given = Object.fromEntries(Object.entries(query).filter((entry): entry is [string, string] => typeof entry[1] === "string" && entry[1] !== ""));
  const parsed = communityDataFilterSchema.safeParse(given);
  const filters = parsed.success ? new URLSearchParams(given).toString() : "";

  let details: CommunityMemberDetails | null;
  try {
    details = await getCommunityMember(id, parsed.success ? parsed.data : null);
  } catch (error) {
    console.error("[community-data] answers not loaded:", error instanceof Error ? error.message : "unknown error");
    return (
      <div className="flex flex-col items-start gap-4">
        <Button variant="outline" render={<Link href={`/admin/community-data${filters ? `?${filters}` : ""}`} />} className="gap-2"><ArrowLeft className="size-4" aria-hidden />Back to Community Data</Button>
        <p role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-950">The answers could not be loaded. Please reload the page.</p>
      </div>
    );
  }
  if (!details) notFound();
  return <SurveyAnswersView details={details} filters={filters} />;
}
