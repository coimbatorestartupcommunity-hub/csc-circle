import type { Metadata } from "next";
import { Suspense } from "react";
import { Sparkles } from "lucide-react";
import { PageHero } from "@/components/common/page-hero";
import { Container } from "@/components/common/container";
import { MemberOpportunityForm } from "@/components/member/member-opportunity-form";
import { OpportunityList } from "@/components/opportunities/opportunity-list";
import { listPublishedOpportunities } from "@/lib/services/cms-public";
import { siteConfig } from "@/lib/content/site";

const title = "Startup Opportunities — CSC Circle";
const description =
  "Share a co-founder search, an open role, a grant or a programme with the Coimbatore Startup Community.";
const banner = `${siteConfig.url}/brand/csc-homepage-banner.png`;

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: "/opportunities" },
  openGraph: {
    title,
    description,
    url: `${siteConfig.url}/opportunities`,
    siteName: "Coimbatore Startup Community",
    images: [{ url: banner, width: 1200, height: 630, type: "image/png", alt: "Coimbatore Startup Community" }],
  },
  twitter: { card: "summary_large_image", title, description, images: [banner] },
};

/** Shown only when the team has published something. */
async function PublishedOpportunities() {
  const opportunities = await listPublishedOpportunities();
  if (!opportunities?.length) return null;
  return (
    <div className="flex flex-col gap-5">
      <h2 className="text-2xl font-bold tracking-tight text-brand-ink">Published Opportunities</h2>
      <OpportunityList opportunities={opportunities} />
    </div>
  );
}

export default function OpportunitiesPage() {
  return (
    <>
      <PageHero eyebrow="Opportunities" title="Opportunities in the CSC Ecosystem" description={description} />

      <section className="py-14 sm:py-16">
        <Container className="mx-auto flex max-w-5xl flex-col gap-12">
          <Suspense fallback={null}>
            <PublishedOpportunities />
          </Suspense>

          <div className="w-full rounded-3xl border border-brand-border bg-brand-white p-6 shadow-xs ring-1 ring-brand-border/60 sm:p-10">
            <div className="mb-6 border-b border-brand-border/60 pb-5">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-cloud px-3.5 py-1 text-xs font-semibold text-brand-accent">
                <Sparkles className="size-3.5" aria-hidden /> Founder &amp; Startup Intake
              </span>
              <h2 className="mt-3 text-xl font-bold tracking-tight text-brand-ink sm:text-2xl">
                Publish a Founder Opportunity
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-brand-secondary sm:text-sm">
                Founders, startups and business leaders can share co-founder searches, seed grants, hackathons and technical openings with the Coimbatore Startup Community. The CSC team reviews every post before it is published, usually within 24 hours.
              </p>
            </div>

            <MemberOpportunityForm />
          </div>
        </Container>
      </section>
    </>
  );
}
