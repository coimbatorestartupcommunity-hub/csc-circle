import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { Container } from "@/components/common/container";
import { PageHero } from "@/components/common/page-hero";
import { DirectoryClient } from "@/components/directory/directory-client";
import { directoryPeople } from "@/lib/directory/people";
import type { DirectoryEntry } from "@/lib/services/directory";
import { getPublicStartups } from "@/lib/services/public-data";
import { siteConfig } from "@/lib/content/site";

const description = "Founders and startups of the Coimbatore Startup Community. Search by name, and filter by industry, stage and city.";

export const metadata: Metadata = {
  title: "Founder Directory",
  description,
  alternates: { canonical: "/directory" },
  openGraph: { title: "Founder Directory · CSC Circle", description, url: `${siteConfig.url}/directory` },
};

async function Directory() {
  await connection();
  const [startups, people] = await Promise.all([
    getPublicStartups(),
    directoryPeople().catch((error) => {
      console.error("[directory] the people could not be read:", error instanceof Error ? error.message : "unknown error");
      return [];
    }),
  ]);
  const entries: DirectoryEntry[] = [...startups.map((startup) => ({ kind: "startup" as const, startup })), ...people.map((person) => ({ kind: "person" as const, person }))];
  return <DirectoryClient entries={entries} />;
}

export default function DirectoryPage() {
  return (
    <>
      <PageHero
        eyebrow="Founder Directory"
        title="Discover Founders. Explore Startups. Build Connections."
        description="Meet the founders and startups of the Coimbatore Startup Community. Search by name, and filter by industry, stage and city."
      />
      <section className="py-14 sm:py-16 lg:py-20">
        <Container>
          <Suspense fallback={<div role="status" aria-label="Loading the directory" className="h-96 animate-pulse rounded-3xl bg-brand-cloud" />}><Directory /></Suspense>
        </Container>
      </section>
    </>
  );
}
