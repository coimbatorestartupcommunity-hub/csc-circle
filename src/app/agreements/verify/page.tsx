import type { Metadata } from "next";
import { Container } from "@/components/common/container";
import { SealCheck } from "@/components/agreements/seal-check";
import { SigningFooter } from "@/components/agreements/signing-footer";

export const metadata: Metadata = {
  title: "Check an Agreement — CSC Circle",
  description: "Check whether an agreement was signed through CSC Circle and is unchanged.",
  robots: { index: false, follow: false },
};

export const instant = false;

export default async function VerifyAgreementPage({ searchParams }: { searchParams: Promise<{ code?: string | string[] }> }) {
  const { code } = await searchParams;
  return (
    <div className="flex min-h-screen flex-col bg-brand-cloud/30">
      <section className="flex-1 py-10 sm:py-14">
        <Container>
          <div className="mx-auto flex max-w-2xl flex-col gap-6">
            <header className="flex flex-col gap-2 text-center">
              <h1 className="text-2xl font-bold tracking-tight text-brand-ink sm:text-3xl">Check an Agreement</h1>
              <p className="text-sm leading-relaxed text-brand-secondary">
                Every agreement signed through CSC Circle has a seal: a code of 64 characters printed in its certificate. Enter it here to see whether the agreement is genuine and unchanged.
              </p>
            </header>
            <SealCheck initialCode={typeof code === "string" ? code.slice(0, 200) : ""} />
          </div>
        </Container>
      </section>
      <SigningFooter />
    </div>
  );
}
