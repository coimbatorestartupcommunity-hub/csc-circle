import { MemberPageHeader } from "@/components/member/member-page-header";
import { RegistrationsClient } from "@/components/member/registrations-client";
import { EmptyState } from "@/components/common/empty-state";
import { CalendarX } from "lucide-react";
import Link from "next/link";
import { memberServices } from "@/lib/services/member/services";

export const metadata = { title: "Events Pass" };

export default async function MemberEventsPage() {
  const res = await memberServices.listRegistrations();

  return (
    <>
      <MemberPageHeader
        title="Events Pass"
        description="Your confirmed event passes and registrations. View and download your passes."
      />
      {!res.ok ? (
        <EmptyState icon={CalendarX} title="Your passes could not be loaded." description={res.error.message} />
      ) : res.data.length > 0 ? (
        <RegistrationsClient registrations={res.data} />
      ) : (
        <EmptyState
          icon={CalendarX}
          title="No event registrations yet."
          description="Register for a CSC event to see your pass here. If you booked with a different email address, sign in with that address to see the pass."
        >
          <Link
            href="/events"
            className="inline-flex items-center gap-2 rounded-lg bg-brand-ink px-4 py-2 text-sm font-medium text-brand-white hover:bg-brand-ink/90"
          >
            Explore CSC Events
          </Link>
        </EmptyState>
      )}
    </>
  );
}
