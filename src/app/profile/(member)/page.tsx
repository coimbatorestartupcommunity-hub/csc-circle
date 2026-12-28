import Link from "next/link";
import {
  IdCard,
  CalendarDays,
  UserCircle,
  Star,
  CheckCircle2,
  Clock,
  ArrowRight,
  Ticket,
  Rocket,
  Briefcase,
  Settings,
  UsersRound,
} from "lucide-react";
import { MemberPageHeader } from "@/components/member/member-page-header";
import { StatusBadge } from "@/components/member/status-badge";
import { EmptyState } from "@/components/common/empty-state";
import { memberServices } from "@/lib/services/member/services";
import { dataOrNull } from "@/types/member";
import {
  membershipStatusMeta,
  registrationStatusMeta,
} from "@/lib/content/member-taxonomy";
import { isPassEligible } from "@/types/member";
import { formatEventDate } from "@/lib/format";
import { CircularSocialIcon } from "@/components/common/brand-icons";
import { siteConfig } from "@/lib/content/site";

export const metadata = {
  title: "My CSC Profile",
  description: "Your membership card, event passes and startup in one place.",
};

const subPages = [
  { href: "/profile/id-card", label: "Member ID Card", desc: "Your digital membership card with its QR code.", icon: IdCard },
  { href: "/profile/events", label: "Event Passes", desc: "Your entry tickets with QR code and the links of online meetings.", icon: Ticket },
  { href: "/profile/account", label: "Account Profile", desc: "Your photo, your role and what others can see about you.", icon: UserCircle },
  { href: "/profile/startups", label: "My Startups", desc: "Add your startup and show it in the Founder Directory.", icon: Rocket },
  { href: "/members", label: "CSC Profiles", desc: "Meet the other members of the community.", icon: UsersRound },
  { href: "/profile/opportunities", label: "Post Opportunities", desc: "Share a job, a co-founder search or a programme.", icon: Briefcase },
  { href: "/profile/reviews", label: "Event Reviews", desc: "Rate the events you attended.", icon: Star },
  { href: "/profile/settings", label: "Settings", desc: "Your phone number, email address, password and privacy.", icon: Settings },
];

export default async function MemberDashboard() {
  const [profileRes, regsRes, reviewsRes] = await Promise.all([
    memberServices.getProfile(),
    memberServices.listRegistrations(),
    memberServices.listReviews(),
  ]);

  const profile = dataOrNull(profileRes);
  const regs = dataOrNull(regsRes) ?? [];
  const reviews = dataOrNull(reviewsRes) ?? [];

  const status = profile?.membership.status ?? "not_started";
  const statusMeta = membershipStatusMeta[status];
  const upcoming = regs.filter((r) =>
    ["confirmed", "waitlisted", "pending", "pending_review"].includes(r.status),
  );
  const passes = regs.filter((r) => isPassEligible(r.status));

  const summary = [
    { label: "Member ID Status", value: statusMeta.label, icon: IdCard, accent: "text-brand-accent bg-purple-50" },
    { label: "Active Event Passes", value: String(passes.length), icon: Ticket, accent: "text-emerald-700 bg-emerald-50" },
    { label: "Upcoming Events", value: String(upcoming.length), icon: CalendarDays, accent: "text-blue-700 bg-blue-50" },
    { label: "Event Reviews", value: String(reviews.length), icon: Star, accent: "text-rose-700 bg-rose-50" },
  ];

  return (
    <>
      <MemberPageHeader
        title={`Welcome${profile?.displayName ? `, ${profile.displayName}` : ""}.`}
        description="Your membership, event passes and startup in one place."
        action={
          profile && profile.profileCompletion < 100 ? (
            <Link
              href="/profile/account"
              prefetch={true}
              className="inline-flex items-center gap-2 rounded-xl bg-brand-purple px-3.5 py-2 text-sm font-medium text-brand-ink hover:bg-brand-lilac shadow-xs"
            >
              Profile {profile.profileCompletion}% complete
              <ArrowRight className="size-4" />
            </Link>
          ) : profile ? (
            <Link
              href="/profile/account"
              prefetch={true}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 px-3.5 py-2 text-sm font-medium text-emerald-800 ring-1 ring-emerald-200 transition hover:bg-emerald-100 shadow-xs"
            >
              <CheckCircle2 className="size-4 text-emerald-600" aria-hidden="true" />
              Profile 100% Complete
            </Link>
          ) : null
        }
      />

      {/* Numbers of this member */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {summary.map((s) => (
          <div
            key={s.label}
            className="flex flex-col justify-between rounded-2xl bg-brand-white p-4 sm:p-5 ring-1 ring-brand-border shadow-xs"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-brand-muted">{s.label}</span>
              <span className={`flex size-8 items-center justify-center rounded-xl ${s.accent}`}>
                <s.icon className="size-4" aria-hidden />
              </span>
            </div>
            <span className="mt-3 text-lg sm:text-xl font-bold tracking-tight text-brand-ink">{s.value}</span>
          </div>
        ))}
      </div>

      {profile && !(profile.lookingFor?.length && profile.canHelpWith?.length && profile.aboutMe?.trim()) ? (
        <section className="mt-6 flex flex-col gap-4 rounded-3xl bg-brand-purple/40 p-5 ring-1 ring-brand-border sm:flex-row sm:items-center sm:justify-between sm:p-7">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-brand-ink">Let the right people find you</h2>
            <p className="mt-1 text-sm leading-6 text-brand-secondary">Say what you are looking for and what you can help with. It takes one minute, and complete profiles come first in the list.</p>
          </div>
          <Link href="/profile/account#connect" className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-brand-ink px-5 text-sm font-semibold text-brand-white hover:bg-brand-ink/90">Complete My Profile <ArrowRight className="size-4" aria-hidden /></Link>
        </section>
      ) : null}

      {/* Official WhatsApp number */}
      <section className="mt-8 rounded-3xl bg-gradient-to-r from-emerald-50 via-teal-50/60 to-white p-5 sm:p-7 ring-1 ring-emerald-200/80 shadow-xs">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-5">
          <div className="flex items-start gap-4">
            <CircularSocialIcon network="ai_agent" size={52} className="shadow-xs shrink-0" />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-bold text-slate-900">CSC Circle on WhatsApp</h3>
              </div>
              <p className="mt-1 text-xs sm:text-sm text-slate-600 leading-relaxed max-w-2xl">
                Our official number is <strong className="text-slate-900">{siteConfig.social.whatsappAgentPhone}</strong>. Your passes, membership status and meeting links are all available in this profile.
              </p>
            </div>
          </div>
          <a
            href={siteConfig.social.whatsappAgent}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex shrink-0 items-center gap-2 rounded-full bg-emerald-600 px-5 py-2.5 text-xs sm:text-sm font-semibold text-white shadow-xs transition hover:bg-emerald-700 active:scale-95"
          >
            Chat on WhatsApp
            <ArrowRight className="size-4" />
          </a>
        </div>
      </section>

      {/* The pages of the profile */}
      <section className="mt-8 flex flex-col gap-4">
        <h2 className="text-sm font-bold uppercase tracking-wider text-brand-accent">Your profile</h2>

        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          {subPages.map((page) => (
            <Link
              key={page.href}
              href={page.href}
              prefetch={true}
              className="group flex flex-col justify-between rounded-3xl border border-brand-border bg-brand-white p-4 sm:p-5 shadow-xs transition hover:border-brand-ink/20 hover:shadow-md"
            >
              <div className="flex flex-col gap-2">
                <span className="flex size-10 items-center justify-center rounded-2xl bg-brand-cloud text-brand-accent transition-colors group-hover:bg-brand-purple group-hover:text-brand-ink">
                  <page.icon className="size-5" />
                </span>
                <h3 className="mt-1 text-sm font-bold text-brand-ink group-hover:text-brand-accent transition-colors">
                  {page.label}
                </h3>
                <p className="text-xs leading-relaxed text-brand-secondary">
                  {page.desc}
                </p>
              </div>

              <div className="mt-4 flex items-center gap-1.5 border-t border-brand-border/60 pt-3 text-xs font-semibold text-brand-accent">
                Open <ArrowRight className="size-3 transition-transform group-hover:translate-x-1" />
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* Upcoming Registrations Spotlight */}
      <section className="mt-8">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-bold tracking-wide text-brand-muted uppercase">
            Active Event Passes &amp; Upcoming Sessions
          </h2>
          {upcoming.length > 0 && (
            <Link href="/profile/events" className="text-xs font-semibold text-brand-accent hover:underline">
              View all ({upcoming.length}) &rarr;
            </Link>
          )}
        </div>

        {upcoming.length > 0 ? (
          <ul className="flex flex-col gap-3">
            {upcoming.map((r) => {
              const meta = registrationStatusMeta[r.status];
              return (
                <li
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-brand-white p-4 sm:p-5 ring-1 ring-brand-border shadow-xs"
                >
                  <div className="flex min-w-0 flex-col">
                    <span className="truncate font-bold text-brand-ink sm:text-base">
                      {r.eventTitle}
                    </span>
                    <span className="flex items-center gap-1.5 text-xs sm:text-sm text-brand-muted mt-0.5">
                      <Clock className="size-3.5 text-brand-accent" />
                      {formatEventDate(r.startsAt)} · {r.location}
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <StatusBadge label={meta.label} tone={meta.tone} />
                    {isPassEligible(r.status) ? (
                      <Link
                        href={`/profile/events/${r.id}`}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-brand-ink px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-brand-ink/90"
                      >
                        <Ticket className="size-3.5" /> View Pass
                      </Link>
                    ) : (
                      <Link
                        href={`/profile/events/${r.id}`}
                        className="text-xs font-medium text-brand-secondary hover:underline"
                      >
                        Details &rarr;
                      </Link>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <EmptyState
            icon={CalendarDays}
            title="No upcoming event registrations."
            description="Browse the CSC events and book your place."
          >
            <Link
              href="/events"
              className="inline-flex items-center gap-2 rounded-xl bg-brand-ink px-4 py-2 text-xs sm:text-sm font-semibold text-brand-white hover:bg-brand-ink/90 shadow-xs"
            >
              Explore CSC Events &rarr;
            </Link>
          </EmptyState>
        )}
      </section>
    </>
  );
}
