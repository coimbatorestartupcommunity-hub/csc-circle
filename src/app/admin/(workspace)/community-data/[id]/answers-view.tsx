import Link from "next/link";
import { ArrowLeft, ChevronLeft, ChevronRight, ExternalLink, Mail, MessageCircle, Phone } from "lucide-react";
import { CopyButton } from "@/components/admin/copy-button";
import { LinkIcon } from "@/components/admin/link-icon";
import { Button } from "@/components/ui/button";
import { surveyAnswers, type SurveyAnswer } from "@/lib/community-data/answers";
import { normalizeWebsiteUrl } from "@/lib/community-data/schema";
import type { CommunityMemberDetails } from "@/lib/community-data/service";
import { tidyName } from "@/lib/finance/attendees";
import { displayPhone, phoneKey } from "@/lib/phone/key";

function dateAndTime(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }).replace(/[\u202f\u00a0]/g, " ");
}

function Answer({ answer }: { answer: SurveyAnswer }) {
  return (
    <div className="grid gap-x-8 gap-y-1.5 py-4 md:grid-cols-[15rem_minmax(0,1fr)]">
      <dt className="text-sm leading-6 font-medium text-brand-secondary">{answer.question}</dt>
      <dd className="min-w-0 text-sm leading-6 break-words text-brand-ink">
        {answer.kind === "missing" ? <span className="text-brand-muted italic">Not answered</span> : null}
        {answer.kind === "text" ? <span className="whitespace-pre-wrap">{answer.text}</span> : null}
        {answer.kind === "list" ? (
          <ul className="flex flex-wrap gap-2">
            {answer.items.map((item) => <li key={item} className="max-w-full rounded-full bg-brand-cloud px-3 py-1 text-sm leading-5 break-words text-brand-ink ring-1 ring-brand-border/70">{item}</li>)}
          </ul>
        ) : null}
        {answer.kind === "link" ? (
          <a href={normalizeWebsiteUrl(answer.url)} target="_blank" rel="noopener noreferrer" className="inline-flex max-w-full items-start gap-1.5 font-medium break-all text-brand-ink underline underline-offset-4">{answer.url.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "")}<ExternalLink className="mt-1 size-3.5 shrink-0" aria-hidden /></a>
        ) : null}
      </dd>
    </div>
  );
}

/** All answers of one person on a full page. `filters` keeps the selection of the list the person came from. */
export function SurveyAnswersView({ details, filters }: { details: CommunityMemberDetails; filters: string }) {
  const withFilters = (path: string) => `${path}${filters ? `?${filters}` : ""}`;
  const { member, previous, next, sameEmail } = details;
  const phone = displayPhone(member.contact_number) || member.contact_number;

  return (
    <div className="mx-auto w-full max-w-5xl">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <Button variant="outline" render={<Link href={withFilters("/admin/community-data")} />} className="h-10 gap-2"><LinkIcon className="size-4"><ArrowLeft className="size-4" aria-hidden /></LinkIcon>Back to Community Data</Button>
        <div className="flex gap-2">
          {previous ? <Button variant="outline" render={<Link href={withFilters(`/admin/community-data/${previous}`)} />} className="h-10 gap-1.5"><LinkIcon className="size-4"><ChevronLeft className="size-4" aria-hidden /></LinkIcon>Previous</Button> : null}
          {next ? <Button variant="outline" render={<Link href={withFilters(`/admin/community-data/${next}`)} />} className="h-10 gap-1.5">Next<LinkIcon className="size-4"><ChevronRight className="size-4" aria-hidden /></LinkIcon></Button> : null}
        </div>
      </div>

      <header className="rounded-2xl bg-white p-5 ring-1 ring-brand-border sm:p-7">
        <span className="inline-flex rounded-full bg-brand-purple/50 px-3 py-1 text-xs font-semibold text-brand-ink">{member.member_category}</span>
        <h1 className="mt-3 text-2xl font-bold tracking-tight text-balance break-words text-brand-ink sm:text-3xl">{tidyName(member.full_name)}</h1>
        <p className="mt-1 text-base leading-7 break-words text-brand-secondary">{member.business_or_idea_name}{member.city?.trim() ? `, ${tidyName(member.city)}` : ""}</p>
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <div className="flex min-w-0 items-center justify-between gap-3 rounded-xl bg-brand-cloud/70 p-3 pl-4">
            <span className="min-w-0"><span className="block text-xs text-brand-muted">Email</span><span className="block text-sm font-medium break-all text-brand-ink">{member.email}</span></span>
            <span className="flex shrink-0 gap-1.5">
              <CopyButton value={member.email} label="Email address" />
              <Button size="icon" variant="outline" aria-label="Write an email" render={<a href={`mailto:${member.email}`} />}><Mail className="size-4" aria-hidden /></Button>
            </span>
          </div>
          <div className="flex min-w-0 items-center justify-between gap-3 rounded-xl bg-brand-cloud/70 p-3 pl-4">
            <span className="min-w-0"><span className="block text-xs text-brand-muted">Phone</span><span className="block text-sm font-medium text-brand-ink">{phone}</span></span>
            <span className="flex shrink-0 gap-1.5">
              <CopyButton value={phone} label="Phone number" />
              <Button size="icon" variant="outline" aria-label="Call" render={<a href={`tel:+${phoneKey(member.contact_number)}`} />}><Phone className="size-4" aria-hidden /></Button>
              <Button size="icon" variant="outline" aria-label="Write on WhatsApp" render={<a href={`https://wa.me/${phoneKey(member.contact_number)}`} target="_blank" rel="noopener noreferrer" />}><MessageCircle className="size-4" aria-hidden /></Button>
            </span>
          </div>
        </div>
        <p className="mt-4 text-sm leading-6 text-brand-muted">
          Submitted on {dateAndTime(member.created_at)}. {member.consent_at ? "The person agreed to the privacy notice with the form." : "No privacy consent is recorded."}
          {sameEmail.length ? <> The same email address was used for {sameEmail.length === 1 ? "another entry" : `${sameEmail.length} other entries`}: {sameEmail.map((entry, i) => <span key={entry.id}>{i ? ", " : ""}<Link href={withFilters(`/admin/community-data/${entry.id}`)} className="font-medium text-brand-ink underline underline-offset-4">{dateAndTime(entry.created_at)}</Link></span>)}.</> : null}
        </p>
      </header>

      {surveyAnswers(member).map((section) => (
        <section key={section.title} aria-label={section.title} className="mt-5 rounded-2xl bg-white px-5 pt-5 pb-1 ring-1 ring-brand-border sm:px-7 sm:pt-6">
          <h2 className="text-base font-bold text-brand-ink">{section.title}</h2>
          <dl className="mt-1 divide-y divide-brand-border/70">{section.answers.map((answer) => <Answer key={answer.question} answer={answer} />)}</dl>
        </section>
      ))}

      <p className="mt-5 text-sm leading-6 text-brand-muted">These are private contact details. Use them only for community work.</p>
    </div>
  );
}
