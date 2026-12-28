import Link from "next/link";
import { connection } from "next/server";
import { Settings2 } from "lucide-react";
import { CommunityMemberDirectory } from "@/components/member/community-member-directory";
import { MemberPageHeader } from "@/components/member/member-page-header";
import { Button } from "@/components/ui/button";
import { fetchDiscoverableMembers, fetchMemberFilters } from "@/lib/services/member/discoverable";

export const metadata = {
  title: "CSC Profiles: Founders and Builders in Coimbatore",
  description: "Meet the members of the Coimbatore Startup Community. Find people by what they are looking for, what they can help with, their city and their skills.",
};

export const instant = false;

export default async function MembersPage() {
  await connection();
  const failed = (what: string) => (error: unknown) => {
    console.error(`[members] ${what}:`, error instanceof Error ? error.message : "unknown error");
    return null;
  };
  // When the first page is missing, the list asks again and shows the error itself.
  const [first, filters] = await Promise.all([
    fetchDiscoverableMembers({ limit: 50 }).catch(failed("the first page could not be read")),
    fetchMemberFilters().catch(failed("the filters could not be read")),
  ]);

  return (
    <div className="mx-auto flex w-full min-w-0 flex-col gap-6 py-2">
      <MemberPageHeader title="CSC Profiles" description="Find the right person: a co-founder, a first customer, or somebody who has solved your problem before." />
      <Button render={<Link href="/profile/account#connect" />} nativeButton={false} className="mx-auto h-11 px-5"><Settings2 aria-hidden /> Say What You Are Looking For</Button>
      <CommunityMemberDirectory initial={first ? { ...first, hasMore: first.members.length < first.total } : null} filters={filters ?? { cities: [], industries: [], skills: [], lookingFor: [], canHelpWith: [] }} />
    </div>
  );
}
