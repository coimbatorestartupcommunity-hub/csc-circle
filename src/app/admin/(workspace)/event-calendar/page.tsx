import type { Metadata } from "next";
import { connection } from "next/server";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { EventPlanBoard } from "@/components/admin/event-plan";
import { can, requireAdminPagePermission } from "@/lib/admin/gate";
import { TEAM_MEETING_ACCESS } from "@/lib/admin/permissions";
import { adminServices } from "@/lib/admin/services";
import { listPlans } from "@/lib/event-plan/store";
import { nowMs } from "@/lib/time";

export const metadata: Metadata = { title: "Event Calendar" };
// Every request shows the calendar as it is now.
export const instant = false;

const indianYear = (instant: string | number) => new Date(new Date(instant).getTime() + 330 * 60_000).getUTCFullYear();

/** The plan of the year. The whole team sees it, and whoever may edit events keeps it up to date. */
export default async function AdminEventCalendarPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  await connection();
  const context = await requireAdminPagePermission(TEAM_MEETING_ACCESS);
  const live = context.mode === "live";
  const canEdit = can(context, "events.update");
  const [plans, events] = await Promise.all([
    live
      ? listPlans().catch((error: unknown) => {
          console.error("[admin/event-calendar]", error instanceof Error ? error.message : "unknown error");
          return null;
        })
      : [],
    live && canEdit ? adminServices.listEvents() : null,
  ]);
  const thisYear = indianYear(nowMs());
  const years = [...new Set((plans ?? []).map((plan) => indianYear(plan.startsAt)))].sort((a, b) => a - b);
  // Without a choice: the year that still has something to come.
  const next = plans?.find((plan) => Date.parse(plan.endsAt) > nowMs());
  const wanted = Number((await searchParams).year);
  const year = years.includes(wanted) ? wanted : next ? indianYear(next.startsAt) : years.at(-1) ?? thisYear;

  return (
    <>
      <AdminPageHeader title={`Event Calendar ${year}`} description="Every event of the year with its partner, its leader and the steps that are done. Visitors see only confirmed dates." isDemo={!live} />
      {plans
        ? <EventPlanBoard year={year} years={years} plans={plans.filter((plan) => indianYear(plan.startsAt) === year)} events={events?.ok ? events.data.map(({ id, title }) => ({ id, title })) : []} canEdit={canEdit} canPublish={can(context, "events.publish")} isDemo={!live} />
        : <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-800">The calendar could not be loaded. Please reload the page.</p>}
    </>
  );
}
