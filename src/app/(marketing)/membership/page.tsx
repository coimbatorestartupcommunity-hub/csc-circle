import type { Metadata } from "next";
import Link from "next/link";
import {
  UserPlus,
  ClipboardList,
  Clock,
  BadgeCheck,
  Compass,
  Wallet,
  CheckCircle2,
  Sparkles,
} from "lucide-react";
import { PageHero } from "@/components/common/page-hero";
import { Container } from "@/components/common/container";
import { CtaLink } from "@/components/common/cta-link";
import { routes } from "@/lib/content/site";

export const metadata: Metadata = {
  title: "Membership Guide | Coimbatore Startup Community",
  description:
    "How to become a member of Coimbatore Startup Community: free membership, approval in about 5 minutes, your digital ID card, your CSC Profile, benefits and responsibilities.",
  alternates: { canonical: "/membership" },
};

const audience = [
  "Early-Stage & Scaling Startup Founders",
  "Technical Co-Founders, Full-Stack & AI Engineers",
  "Idea-Stage Innovators & Aspiring Builders",
  "Hardware, Manufacturing & DeepTech Operators",
  "Established Business Owners & Industrial MSMEs",
  "Angel Investors, Syndicates & Ecosystem Enablers",
  "University Student Creators & Campus Ambassadors",
  "Seasoned Industry Mentors & Technology Architects",
];

const steps = [
  {
    icon: UserPlus,
    title: "1. Sign In with Google or Email",
    body: "Sign in with your verified Google account or email address to start your membership request.",
  },
  {
    icon: ClipboardList,
    title: "2. Complete Your Details",
    body: "Choose what describes you best, tell us about your work or your startup, and add a photo if you like.",
  },
  {
    icon: Clock,
    title: "3. Automatic Approval",
    body: "Our system checks your details and gives you a member number, usually within about 5 minutes.",
  },
  {
    icon: BadgeCheck,
    title: "4. Your Digital Card and Profile",
    body: "Your CSC Digital ID Card is ready and you are listed on the public CSC Profiles page. You decide what your profile shows and can hide it.",
  },
  {
    icon: Wallet,
    title: "5. Save Your Card",
    body: "Download your card as a PDF or an image, or open it on your phone, and show its QR code at meetups.",
  },
  {
    icon: Compass,
    title: "6. Join the 5 WhatsApp Groups",
    body: "Use the join links on the Contact page for our 5 WhatsApp groups: Announcements, Circle, Mind Sprint, Business Network and Opportunities.",
  },
];

const benefits = [
  {
    title: "Official Digital Membership ID",
    body: "Issued with a unique Founding Member serial number, with a QR code that organizers can scan to verify it.",
  },
  {
    title: "Easy Event Bookings",
    body: "Book CSC events with your account and keep all your QR passes, receipts and past events in one place.",
  },
  {
    title: "Your Startup in the Founder Directory",
    body: "Add your startup and, after a review by the CSC team, show it to founders, investors and partners who use the directory.",
  },
  {
    title: "CSC Profile and Introductions",
    body: "Say what you are looking for and what you can help with. Others can find you on CSC Profiles, and at events we introduce you to three guests you should meet.",
  },
  {
    title: "Answers From the Community Team",
    body: "Ask the team about your idea, your startup or the community, with the message form on the Contact page or on WhatsApp.",
  },
  {
    title: "Information on Grants and Funding",
    body: "Hear about schemes such as TANSEED by StartupTN and the programmes of Startup India in the CSC Opportunities group. Amounts and dates are on their official pages.",
  },
];

const responsibilities = [
  "Provide true, accurate, and up-to-date information regarding your startup and credentials.",
  "Adhere strictly to the No-Cold-DM rule; never scrape directories or send unsolicited commercial pitches.",
  "Embrace the 'Give-First' spirit by contributing constructive peer feedback and mentorship.",
  "Never lend or pass on your digital card or an event pass to another person.",
  "Respect proprietary data, cap tables, and unreleased prototypes shared during private founder roundtables.",
  "Uphold the highest standards of professional conduct across all 5 WhatsApp groups and live events.",
];

export default function MembershipPage() {
  return (
    <>
      <PageHero
        eyebrow="Membership"
        title="CSC Membership Guide"
        description="How membership works at Coimbatore Startup Community, from creating your account to receiving your digital ID card."
      />
      <section className="py-14 sm:py-16">
        <Container className="mx-auto flex max-w-4xl flex-col gap-14">
          {/* Overview Callout */}
          <div className="flex flex-col gap-4 rounded-3xl border border-brand-border bg-brand-white p-6 sm:p-8 shadow-xs">
            <div className="flex items-center gap-2">
              <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200">
                100% Free Lifetime Membership
              </span>
              <span className="rounded-full bg-brand-cloud px-3 py-1 text-xs font-semibold text-brand-accent">
                Usually Approved in About 5 Minutes
              </span>
            </div>
            <h2 className="text-xl font-bold tracking-tight text-brand-ink">
              An Open, Founder-First Community for Coimbatore
            </h2>
            <p className="text-sm leading-relaxed text-brand-secondary">
              CSC membership gives you a digital membership ID, your own CSC Profile, the Founder Directory, event bookings and
              passes, introductions at events, and our 5 WhatsApp groups. Membership is completely free for founders, builders,
              students with ideas, investors and mentors.
            </p>
          </div>

          {/* Registration Pipeline Steps */}
          <div className="flex flex-col gap-5">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-brand-accent">
                Step by Step
              </p>
              <h2 className="mt-1 text-2xl font-bold tracking-tight text-brand-ink">
                How to Become a Member
              </h2>
              <p className="mt-0.5 text-xs text-brand-secondary">
                From sign-in to your digital card in 6 simple steps.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {steps.map((s) => (
                <div
                  key={s.title}
                  className="flex flex-col justify-between rounded-3xl border border-brand-border bg-brand-white p-6 shadow-xs"
                >
                  <div className="flex flex-col gap-3">
                    <span className="flex size-11 items-center justify-center rounded-2xl bg-brand-cloud text-brand-ink">
                      <s.icon className="size-5" />
                    </span>
                    <div>
                      <h3 className="text-sm font-bold text-brand-ink">{s.title}</h3>
                      <p className="mt-1 text-xs leading-relaxed text-brand-secondary">{s.body}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Who Can Participate */}
          <div className="flex flex-col gap-5">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-brand-accent">
                Inclusivity &amp; Diversity
              </p>
              <h2 className="mt-1 text-2xl font-bold tracking-tight text-brand-ink">Who Can Participate?</h2>
              <p className="mt-0.5 text-xs text-brand-secondary">
                CSC is an open, non-exclusionary community. You do not need a registered entity (Pvt Ltd or LLP) to join.
              </p>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2">
              {audience.map((item) => (
                <div
                  key={item}
                  className="flex items-center gap-3 rounded-2xl border border-brand-border bg-brand-white p-3.5 shadow-xs"
                >
                  <span className="flex size-2 rounded-full bg-brand-accent shrink-0" />
                  <span className="text-xs font-semibold text-brand-ink">{item}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Member Benefits */}
          <div className="flex flex-col gap-5">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-brand-accent">
                Ecosystem Privileges
              </p>
              <h2 className="mt-1 text-2xl font-bold tracking-tight text-brand-ink">What Your Membership Unlocks</h2>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {benefits.map((b) => (
                <div
                  key={b.title}
                  className="flex flex-col justify-between rounded-3xl border border-brand-border bg-brand-white p-6 shadow-xs"
                >
                  <div>
                    <h3 className="text-sm font-bold text-brand-ink">{b.title}</h3>
                    <p className="mt-1.5 text-xs leading-relaxed text-brand-secondary">{b.body}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Member Responsibilities */}
          <div className="flex flex-col gap-5">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-brand-accent">
                Ethical Stewardship
              </p>
              <h2 className="mt-1 text-2xl font-bold tracking-tight text-brand-ink">Member Responsibilities</h2>
              <p className="mt-0.5 text-xs text-brand-secondary">
                Maintaining high trust and psychological safety requires active accountability from every member.
              </p>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2">
              {responsibilities.map((r, idx) => (
                <div
                  key={idx}
                  className="flex items-start gap-3 rounded-2xl border border-brand-border bg-brand-white p-4 shadow-xs"
                >
                  <CheckCircle2 className="size-4 shrink-0 text-emerald-600 mt-0.5" />
                  <p className="text-xs leading-relaxed text-brand-secondary">{r}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Ready to Join CTA */}
          <div className="flex flex-col items-center gap-4 rounded-3xl bg-brand-cloud p-8 text-center sm:p-12">
            <span className="rounded-full bg-brand-white px-3.5 py-1 text-xs font-semibold text-brand-accent shadow-2xs">
              <Sparkles className="inline size-3.5 mr-1" /> Join Coimbatore&apos;s Founder Movement
            </span>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-brand-ink">
              Ready to Claim Your Digital Membership Pass?
            </h2>
            <p className="max-w-md text-xs sm:text-sm text-brand-secondary">
              Create your account in seconds. Your digital membership card is usually ready within about 5 minutes.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 mt-2">
              <CtaLink href={routes.join} size="md">
                Claim Free Membership
              </CtaLink>
              <Link
                href="/members"
                className="inline-flex items-center gap-1.5 rounded-full border border-brand-border bg-brand-white px-5 py-2.5 text-xs font-semibold text-brand-ink shadow-2xs hover:bg-brand-cloud transition"
              >
                Explore CSC Profiles &rarr;
              </Link>
            </div>
          </div>
        </Container>
      </section>
    </>
  );
}
