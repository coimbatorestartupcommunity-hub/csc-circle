import * as React from "react";
import Image from "next/image";
import { Section, SectionHeading } from "@/components/common/section";
import { CtaLink } from "@/components/common/cta-link";
import { RevealOnScroll } from "@/components/motion";
import { Badge } from "@/components/ui/badge";
import { getPublicCollaborations } from "@/lib/services/public-data";

export async function CommunityCollaborations() {
  const collaborations = await getPublicCollaborations().catch(() => []);
  const featured = collaborations[0];
  if (!featured) return null;

  return (
    <Section className="bg-brand-cloud">
      <SectionHeading
        eyebrow="Community collaborations"
        title="Building Meaningful Connections Together"
        description="Through shared ideas, communities, and experiences — here's who we've been building with."
      />

      <RevealOnScroll className="mt-8 sm:mt-10">
        <div className="grid items-stretch overflow-hidden rounded-[2rem] bg-brand-white ring-1 ring-brand-border lg:grid-cols-2">
          <div className="relative min-h-[260px] sm:min-h-[340px] lg:min-h-[420px] w-full h-full">
            {featured.featuredImagePath ? (
              <Image
                src={featured.featuredImagePath}
                alt={`${featured.title} meetup`}
                fill
                sizes="(max-width: 1024px) 100vw, 50vw"
                className="object-cover object-center"
              />
            ) : null}
          </div>
          <div className="flex flex-col justify-center gap-4 p-6 sm:p-10 lg:p-12">
            <div className="flex items-center gap-2">
              {featured.partners.slice(0, 3).map((p) =>
                p.organization.logoPath ? (
                  <span key={p.organization.id} className="flex size-9 items-center justify-center overflow-hidden rounded-full bg-brand-white ring-1 ring-brand-border">
                    <Image src={p.organization.logoPath} alt={p.organization.name} width={36} height={36} className="size-full object-contain p-0.5" />
                  </span>
                ) : null,
              )}
              <Badge className="bg-brand-purple text-brand-ink">{featured.category}</Badge>
            </div>
            <h3 className="text-xl sm:text-2xl font-bold tracking-tight text-brand-ink lg:text-3xl">{featured.title}</h3>
            {featured.tagline ? <p className="font-serif text-base sm:text-lg text-brand-accent">{featured.tagline}</p> : null}
            <p className="text-sm sm:text-[15px] leading-relaxed text-brand-secondary">{featured.summary}</p>
            <div className="mt-2 flex flex-col gap-3 sm:flex-row">
              <CtaLink href={`/collaborations/${featured.slug}`} size="md">View story</CtaLink>
              <CtaLink href="/collaborations" variant="outline" size="md">Explore collaborations</CtaLink>
            </div>
          </div>
        </div>
      </RevealOnScroll>
    </Section>
  );
}
