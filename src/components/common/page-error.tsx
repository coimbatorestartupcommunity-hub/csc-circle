"use client";

import { useEffect } from "react";
import { RotateCcw } from "lucide-react";
import { Container } from "@/components/common/container";

/** Shown instead of a page that could not be loaded. Nothing was changed or lost, so trying again is always safe. */
export function PageError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <section role="alert" className="flex flex-1 items-center py-16 sm:py-20">
      <Container className="flex max-w-xl flex-col items-center gap-5 text-center">
        <span className="flex size-14 items-center justify-center rounded-full bg-brand-purple text-brand-accent">
          <RotateCcw className="size-7" aria-hidden />
        </span>
        <h1 className="text-2xl font-bold tracking-tight text-balance text-brand-ink sm:text-3xl">This page could not be loaded</h1>
        <p className="text-brand-secondary">
          The connection was interrupted for a moment. Your data is safe. Please try again, and contact us if it does not help.
        </p>
        <div className="flex flex-col gap-3 sm:flex-row">
          <button
            type="button"
            onClick={() => retry()}
            className="inline-flex h-12 items-center justify-center rounded-lg bg-brand-ink px-6 text-[15px] font-medium text-brand-white hover:bg-brand-ink/90 focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            Try again
          </button>
          {/* A plain link: it loads the site from the start, also when the app itself is in a bad state. */}
          <a href="/contact" className="inline-flex h-12 items-center justify-center rounded-lg border border-brand-border bg-brand-white px-6 text-[15px] font-medium text-brand-ink hover:bg-brand-cloud">
            Contact us
          </a>
        </div>
      </Container>
    </section>
  );
}
