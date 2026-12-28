import type { Metadata } from "next";
import { connection } from "next/server";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink, MapPin, MessageCircle, UserRound, ShieldCheck, Building2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { fetchDiscoverableMember } from "@/lib/services/member/discoverable";
import { getPublicStartups } from "@/lib/services/public-data";
import { siteConfig } from "@/lib/content/site";
import { TOPICS, type Topic } from "@/lib/content/topics";
import { designationLabels } from "@/lib/content/member-taxonomy";
import type { MemberDesignation } from "@/types/member";

export const instant = false;

const roleOf = (designation: string | null) =>
  designation ? designationLabels[designation as MemberDesignation] ?? designation.replaceAll("_", " ") : "Member";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(slug)) {
    return { title: "CSC Member Profile" };
  }
  const member = await fetchDiscoverableMember(slug);
  if (!member) {
    return { title: "CSC Member Profile" };
  }

  const designation = roleOf(member.designation);
  const startup = member.startup_name ? ` at ${member.startup_name}` : "";
  const title = `${member.display_name} — ${designation}${startup} | CSC Circle`;
  const description =
    member.about_me?.slice(0, 160) ||
    `${member.display_name} is a member of Coimbatore Startup Community (CSC Circle). ${designation}${startup}.`;
  const profileUrl = `${siteConfig.url}/members/${member.member_id}`;

  return {
    title,
    description,
    alternates: { canonical: `/members/${member.member_id}` },
    openGraph: {
      type: "profile",
      title,
      description,
      url: profileUrl,
      siteName: "Coimbatore Startup Community",
      images: [
        {
          url: "https://csc.logicintelligencetechnologies.in/brand/csc-homepage-banner.png",
          width: 1200,
          height: 630,
          type: "image/png",
          alt: `${member.display_name} — Coimbatore Startup Community`,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: ["https://csc.logicintelligencetechnologies.in/brand/csc-homepage-banner.png"],
    },
  };
}

export default async function CommunityMemberPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  await connection();
  const { slug } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(slug)) notFound();

  const member = await fetchDiscoverableMember(slug);
  if (!member) notFound();

  const startups = (await getPublicStartups()).filter(
    (startup) => startup.founder.id === member.member_id,
  );
  const phone = member.whatsapp?.replace(/\D/g, "");

  return (
    <article className="mx-auto flex w-full min-w-0 max-w-4xl flex-col gap-5 sm:gap-6">
      <Button
        variant="outline"
        className="w-fit max-w-full gap-2 rounded-xl text-xs font-semibold"
        render={<Link href="/members" />}
      >
        <ArrowLeft className="size-4" /> Back to CSC Profiles
      </Button>

      <header className="flex min-w-0 flex-col items-center rounded-3xl bg-white p-5 text-center ring-1 ring-brand-border sm:p-8 lg:p-10">
        <div className="relative flex size-28 items-center justify-center overflow-hidden rounded-full bg-brand-purple text-2xl font-bold text-brand-ink ring-4 ring-brand-white sm:size-36">
          {member.has_photo ? (
            <Image
              src={`/api/members/${member.member_id}/portrait`}
              alt={`${member.display_name} profile`}
              fill
              unoptimized
              sizes="144px"
              className="object-cover"
            />
          ) : (
            <UserRound className="size-12" />
          )}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200">
            <ShieldCheck className="size-3.5" /> Active Member
          </span>
          {member.member_number ? (
            <span className="rounded-full bg-brand-cloud px-3 py-1 font-mono text-xs font-semibold text-brand-ink ring-1 ring-brand-border">
              Member #{member.member_number}
            </span>
          ) : null}
        </div>

        <h1 className="mt-3 max-w-full break-words text-2xl font-bold text-brand-ink sm:text-3xl">
          {member.display_name}
        </h1>

        <div className="mt-2 flex max-w-full flex-wrap justify-center gap-2 text-sm text-brand-secondary sm:gap-3">
          {member.designation && (
            <span className="font-semibold text-brand-ink break-words">
              {roleOf(member.designation)}
            </span>
          )}
          {member.city && (
            <span className="inline-flex items-center gap-1 text-brand-muted">
              <MapPin className="size-4 shrink-0" />
              {member.city}
            </span>
          )}
        </div>

        {member.startup_name && (
          <p className="mt-2 flex items-center gap-1.5 max-w-full break-words text-sm font-semibold text-brand-accent sm:text-base">
            <Building2 className="size-4 shrink-0 text-brand-muted" />
            {member.startup_slug ? <Link href={`/directory/${member.startup_slug}`} className="underline underline-offset-4">{member.startup_name}</Link> : member.startup_name}
          </p>
        )}

        <div className="mt-6 flex w-full max-w-lg flex-col items-center justify-center gap-3">
          <div className="flex w-full flex-wrap items-center justify-center gap-2.5">
            {phone && (
              <a
                href={`https://wa.me/${phone}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white transition hover:bg-emerald-700 shadow-2xs"
              >
                <MessageCircle className="size-4 shrink-0" /> Contact on WhatsApp
              </a>
            )}
            {member.startup_website && /^https?:\/\//i.test(member.startup_website) && (
              <a
                href={member.startup_website}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-brand-border px-4 text-xs font-semibold text-brand-ink transition hover:bg-brand-cloud shadow-2xs"
              >
                <ExternalLink className="size-4 shrink-0" /> Company Website
              </a>
            )}
          </div>
        </div>
      </header>

      {member.looking_for.length || member.can_help_with.length ? (
        <section className="grid min-w-0 gap-5 rounded-2xl bg-white p-5 ring-1 ring-brand-border sm:grid-cols-2 sm:p-7">
          <Topics title="Looking for" topics={member.looking_for} />
          <Topics title="Can help with" topics={member.can_help_with} />
        </section>
      ) : null}

      {member.about_me && (
        <section className="min-w-0 rounded-2xl bg-white p-5 ring-1 ring-brand-border sm:p-7">
          <h2 className="font-bold text-brand-ink text-sm sm:text-base">About</h2>
          <p className="mt-3 whitespace-pre-wrap break-words text-xs leading-relaxed text-brand-secondary sm:text-sm">
            {member.about_me}
          </p>
        </section>
      )}

      {member.skills && member.skills.length > 0 && (
        <section className="min-w-0 rounded-2xl bg-white p-5 ring-1 ring-brand-border sm:p-7">
          <h2 className="font-bold text-brand-ink text-sm sm:text-base">Skills</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            {member.skills.map((skill) => (
              <span
                key={skill}
                className="max-w-full break-words rounded-full bg-brand-cloud px-3 py-1 text-xs font-medium text-brand-secondary"
              >
                {skill}
              </span>
            ))}
          </div>
        </section>
      )}

      {startups.length > 0 && (
        <section className="min-w-0">
          <h2 className="mb-3 text-base font-bold text-brand-ink">Published Ventures</h2>
          <ul className="grid min-w-0 gap-3 sm:grid-cols-2">
            {startups.map((startup) => (
              <li key={startup.id} className="min-w-0">
                <Link
                  href={`/directory/${startup.slug}`}
                  className="flex min-h-20 min-w-0 items-center justify-between gap-3 rounded-2xl bg-white p-4 ring-1 ring-brand-border transition hover:shadow-xs sm:p-5"
                >
                  <span className="min-w-0">
                    <span className="block break-words font-semibold text-brand-ink">{startup.name}</span>
                    <span className="break-words text-xs text-brand-muted">{startup.industry}</span>
                  </span>
                  <ExternalLink className="size-4 shrink-0 text-brand-accent" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </article>
  );
}

function Topics({ title, topics }: { title: string; topics: Topic[] }) {
  if (!topics.length) return null;
  return (
    <div className="min-w-0">
      <h2 className="text-sm font-bold text-brand-ink sm:text-base">{title}</h2>
      <ul className="mt-3 flex flex-wrap gap-2">{topics.map((topic) => <li key={topic} className="rounded-full bg-brand-purple px-3 py-1 text-sm font-medium text-brand-ink">{TOPICS[topic]}</li>)}</ul>
    </div>
  );
}
