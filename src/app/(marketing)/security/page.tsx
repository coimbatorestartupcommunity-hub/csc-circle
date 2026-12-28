import type { Metadata } from "next";
import Link from "next/link";
import {
  ShieldCheck,
  Lock,
  Server,
  Cpu,
  FileCheck2,
  AlertCircle,
  KeyRound,
  Fingerprint,
  Layers,
  Shield,
} from "lucide-react";
import { PageHero } from "@/components/common/page-hero";
import { Container } from "@/components/common/container";

export const metadata: Metadata = {
  title: "Security and Responsible Disclosure | CSC Circle",
  description:
    "How CSC Circle protects accounts, passes and payments, and how to report a security vulnerability responsibly.",
  alternates: { canonical: "/security" },
};

export default function SecurityPage() {
  const securityPillars = [
    {
      icon: Lock,
      title: "PostgreSQL Row-Level Security (RLS)",
      body: "Database policies enforced natively in PostgreSQL. They stop signed-in users and visitors from reading the private records of other community members. Stored data is encrypted at rest (AES-256) by our database provider.",
    },
    {
      icon: Fingerprint,
      title: "Cryptographic Pass Verification",
      body: "Each digital ID and event pass carries a random code that is checked on our server. QR codes never contain your email address, phone number or name.",
    },
    {
      icon: Layers,
      title: "Edge Shielding & Hardened CSP",
      body: "The website is served over an encrypted connection (TLS 1.2 or higher) from Vercel's network, which includes DDoS mitigation. A Content Security Policy limits which scripts can run.",
    },
    {
      icon: Server,
      title: "Limits on Repeated Requests",
      body: "Sign-in codes, event check-in, payments and forms accept only a limited number of attempts, which protects them against automated guessing.",
    },
    {
      icon: KeyRound,
      title: "Safe Sign-In",
      body: "You can sign in with Google, a password or a one-time code. Passwords are handled by Supabase Auth and stored only as secure hashes, so nobody at CSC can read them.",
    },
    {
      icon: Cpu,
      title: "Protected Connections",
      body: "Messages from the payment and WhatsApp services are accepted only when their digital signature is valid. Time limits stop a slow service from blocking the website.",
    },
  ];

  return (
    <>
      <PageHero eyebrow="Trust & Technical Architecture" title="Security at CSC Circle" />
      <section className="py-14 sm:py-16">
        <Container className="mx-auto flex max-w-4xl flex-col gap-12 text-brand-secondary">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-brand-border pb-4">
            <span className="text-sm font-medium text-brand-muted">Last updated: 29 December 2026</span>
            <span className="rounded-full bg-brand-cloud px-3 py-1 text-xs font-semibold text-brand-accent">
              Defense in Depth
            </span>
          </div>

          <p className="text-base leading-relaxed">
            CSC Circle is engineered under the technical stewardship of{" "}
            <strong>Logic Intelligence Technologies</strong>. We treat community security and data privacy as fundamental
            engineering obligations, applying modern defense-in-depth principles across every tier of our infrastructure.
          </p>

          {/* Section: Architectural Defense in Depth */}
          <div className="flex flex-col gap-5">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-brand-accent">
                Architectural Safeguards
              </p>
              <h2 className="mt-1 text-2xl font-bold tracking-tight text-brand-ink">
                6-Pillar Defense-in-Depth Architecture
              </h2>
              <p className="mt-0.5 text-xs text-brand-secondary">
                Comprehensive security controls protecting member profiles, passes, payments and the Founder Directory.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {securityPillars.map((pillar) => (
                <div
                  key={pillar.title}
                  className="flex flex-col gap-3 rounded-3xl border border-brand-border bg-brand-white p-6 shadow-xs"
                >
                  <span className="flex size-11 items-center justify-center rounded-2xl bg-brand-cloud text-brand-ink">
                    <pillar.icon className="size-5" />
                  </span>
                  <h3 className="text-base font-bold text-brand-ink">{pillar.title}</h3>
                  <p className="text-xs leading-relaxed text-brand-secondary">{pillar.body}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Section: Member Security Guidelines */}
          <div className="rounded-3xl border border-brand-border bg-brand-cloud/40 p-6 sm:p-8">
            <h2 className="text-lg font-bold text-brand-ink">Best Practices for Community Members</h2>
            <div className="mt-4 grid gap-3 sm:grid-cols-3 text-xs">
              <div className="rounded-2xl bg-brand-white p-4 shadow-2xs">
                <FileCheck2 className="size-4 text-brand-accent mb-2" />
                <strong className="block text-brand-ink text-sm">Secure Sign-In</strong>
                <p className="mt-1 text-brand-secondary">
                  Use Google sign-in, a strong password or a one-time code. Never share your authenticated session.
                </p>
              </div>
              <div className="rounded-2xl bg-brand-white p-4 shadow-2xs">
                <ShieldCheck className="size-4 text-brand-accent mb-2" />
                <strong className="block text-brand-ink text-sm">Guard Digital Passes</strong>
                <p className="mt-1 text-brand-secondary">
                  Do not post un-redacted QR codes or pass references on public social media before event sessions conclude.
                </p>
              </div>
              <div className="rounded-2xl bg-brand-white p-4 shadow-2xs">
                <AlertCircle className="size-4 text-brand-accent mb-2" />
                <strong className="block text-brand-ink text-sm">Strict Anti-Scraping</strong>
                <p className="mt-1 text-brand-secondary">
                  Automated scraping of founder contacts violates our Terms and can lead to a permanent ban.
                </p>
              </div>
            </div>
          </div>

          {/* Section: Maintenance and incidents */}
          <div className="flex flex-col gap-2">
            <h2 className="text-xl font-bold tracking-tight text-brand-ink">Maintenance and Security Incidents</h2>
            <p className="text-xs leading-relaxed">
              Only authorised team members can open the administration area. Each of them has a role that limits what they can see and
              change, and important actions are recorded. Logic Intelligence Technologies monitors the platform and responds to incidents. Planned maintenance is carried out
              outside busy hours wherever possible. During an active threat, a critical vulnerability or a provider outage, the
              website may be placed in maintenance mode without notice to protect members&apos; data. If personal data is affected, we
              follow the steps in our <Link href="/privacy" className="font-semibold text-brand-accent underline">Privacy Policy</Link>.
            </p>
          </div>

          {/* Section: Responsible Disclosure SLA */}
          <div className="rounded-3xl border-2 border-brand-accent/30 bg-brand-white p-6 sm:p-8 shadow-sm">
            <div className="flex items-center gap-2.5">
              <Shield className="size-6 text-brand-accent" />
              <h2 className="text-xl font-bold text-brand-ink">Responsible Vulnerability Disclosure Program</h2>
            </div>
            <p className="mt-2 text-xs leading-relaxed">
              We welcome collaboration with independent security researchers, ethical hackers, and community builders.
              If you identify a security vulnerability in our website or APIs, please
              report it responsibly under our Safe Harbor terms.
            </p>

            <div className="mt-4 rounded-2xl bg-brand-cloud p-4 text-xs font-mono space-y-1 text-brand-ink">
              <p className="break-words"><strong>Primary Security Desk:</strong> hello@logicintelligencetechnologies.in</p>
              <p className="break-words"><strong>CTO Direct Desk:</strong> coimbatorestartup.tech@gmail.com</p>
              <p><strong>Subject Format:</strong> [SECURITY VULNERABILITY REPORT] followed by the name of the affected page or feature</p>
            </div>

            <div className="mt-5 grid gap-3 sm:grid-cols-3 text-xs">
              <div className="rounded-xl border border-brand-border p-3">
                <strong className="block text-brand-ink">Initial Response</strong>
                <p className="text-brand-accent font-semibold mt-0.5">&lt; 24 hours</p>
                <p className="text-[11px] text-brand-muted mt-1">Written confirmation of report receipt.</p>
              </div>
              <div className="rounded-xl border border-brand-border p-3">
                <strong className="block text-brand-ink">Severity Triage</strong>
                <p className="text-brand-accent font-semibold mt-0.5">&lt; 48 hours</p>
                <p className="text-[11px] text-brand-muted mt-1">CVSS impact assessment and reproduction.</p>
              </div>
              <div className="rounded-xl border border-brand-border p-3">
                <strong className="block text-brand-ink">Remediation Target</strong>
                <p className="text-brand-accent font-semibold mt-0.5">Critical: 24 hours. High: 72 hours.</p>
                <p className="text-[11px] text-brand-muted mt-1">Our target times for releasing a fix.</p>
              </div>
            </div>

            <div className="mt-5 border-t border-brand-border/60 pt-4 text-xs leading-relaxed">
              <strong className="text-brand-ink">Safe-Harbor Commitment:</strong>
              <p className="mt-1 text-brand-secondary">
                CSC and Logic Intelligence Technologies pledge not to initiate legal action against researchers who report
                vulnerabilities in good faith, avoid privacy violations or destruction of data, and refrain from denial-of-service
                (DDoS) testing against production endpoints.
              </p>
            </div>
          </div>

          <div className="border-t border-brand-border pt-4 text-xs text-brand-muted">
            For personal data rights and grievance contacts, refer to our{" "}
            <Link href="/privacy" className="break-words font-semibold text-brand-accent underline">Privacy Policy</Link>{" "}
            and{" "}
            <Link href="/terms" className="break-words font-semibold text-brand-accent underline">Terms and Conditions</Link>.
          </div>
        </Container>
      </section>
    </>
  );
}
