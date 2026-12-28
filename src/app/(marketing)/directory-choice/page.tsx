import type { Metadata } from "next";
import { Suspense } from "react";
import { MailQuestion } from "lucide-react";
import { Container } from "@/components/common/container";
import { CtaLink } from "@/components/common/cta-link";
import { EmptyState } from "@/components/common/empty-state";
import { PageHero } from "@/components/common/page-hero";
import { DirectoryDecision } from "@/components/directory/directory-decision";
import { decisionByToken } from "@/lib/directory/people";

export const metadata: Metadata = { title: "Your Card in the Founder Directory", robots: { index: false, follow: false, noarchive: true }, referrer: "no-referrer" };

async function Decision({ searchParams }: { searchParams: Promise<{ card?: string | string[] }> }) {
  const { card } = await searchParams;
  const decision = typeof card === "string" ? await decisionByToken(card) : null;
  if (!decision) {
    return (
      <EmptyState icon={MailQuestion} title="This link does not work." description="Please open the link from our email again. If it still does not work, write to us and we will help you.">
        <CtaLink href="/contact#inquiry" size="md">Contact Us</CtaLink>
      </EmptyState>
    );
  }
  return <DirectoryDecision card={decision.card} choice={decision.choice} token={decision.token} isMember={decision.isMember} />;
}

export default function DirectoryChoicePage({ searchParams }: { searchParams: Promise<{ card?: string | string[] }> }) {
  return (
    <>
      <PageHero eyebrow="Founder Directory" title="May We Show Your Startup?" description="You answered our member survey. With your permission, founders, investors and partners in Coimbatore can find you in the Founder Directory." />
      <section className="py-14 sm:py-16">
        <Container className="max-w-5xl">
          <Suspense fallback={<div role="status" aria-label="Loading your card" className="h-80 animate-pulse rounded-3xl bg-brand-cloud" />}><Decision searchParams={searchParams} /></Suspense>
        </Container>
      </section>
    </>
  );
}
