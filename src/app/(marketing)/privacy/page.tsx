import type { Metadata } from "next";
import Link from "next/link";
import { PageHero } from "@/components/common/page-hero";
import { Container } from "@/components/common/container";
import { siteConfig } from "@/lib/content/site";

export const metadata: Metadata = {
  title: "Privacy Policy: How We Handle Your Personal Data",
  description: "Which personal data CSC Circle collects, why, who sees it, how long we keep it, and your rights under the Digital Personal Data Protection (DPDP) Act 2023.",
  alternates: { canonical: "/privacy" },
};

const serviceProviders = [
  {
    name: "Supabase: Database, Sign-In and File Storage",
    role: "Stores accounts, registrations, payment records and uploaded files. Our database is located in Seoul, South Korea.",
  },
  {
    name: "Vercel: Website Hosting",
    role: "Runs the website and its server functions, and records technical logs. Our functions run in Seoul, South Korea.",
  },
  {
    name: "Upstash: Temporary Cache",
    role: "Holds short-lived data in Tokyo, Japan, to speed up pages and limit repeated requests.",
  },
  {
    name: "Cashfree Payments: Online Payments",
    role: "Processes payments for paid events. It receives your name, email address, phone number and the amount.",
  },
  {
    name: "Resend: Ticket, Payment and Team Emails",
    role: "Delivers event passes, payment updates, receipts, waitlist invitations, questions about the Founder Directory, team meeting emails and administrator invitations, from Tokyo, Japan.",
  },
  {
    name: "Google: Sign-In, Email and Google Meet",
    role: "Provides Google sign-in, delivers our other emails, such as sign-in codes and community updates, and hosts our online sessions on Google Meet.",
  },
  {
    name: "Meta Platforms: WhatsApp Business Platform",
    role: "Carries the messages sent to and from our official number (+1 555-823-1801), including sign-in codes, booking confirmations, passes, reminders and feedback requests.",
  },
  {
    name: "Logic Intelligence Technologies: Platform and AI Assistant",
    role: "Builds and maintains the platform, issues receipts, and operates Logic Super Intelligence, which writes the assistant's WhatsApp replies.",
  },
];

/** What we store, and why. Shown as a table, and as separate blocks on a phone. */
const dataInventory = [
  {
    category: "Account & Digital ID",
    data: "Full name, email address, WhatsApp number, city, professional role, and optional portrait photo.",
    purpose: "Signing you in, issuing your digital membership card, and sending you messages about your membership and your events.",
  },
  {
    category: "CSC Profiles",
    data: "Name, photo, city, role, startup, About me, skills, and what you are looking for and can help with.",
    purpose: "Helping founders, builders and partners find you. Active members are listed on the CSC Profiles page, which anybody can open without signing in. You can hide your profile or single details there at any time. Your WhatsApp number is shown only if you choose to share it.",
  },
  {
    category: "WhatsApp Messages & Assistant",
    data: "Your phone number, WhatsApp profile name, the messages you send to +1 555-823-1801, our replies, and the time of each message.",
    purpose: "Sending sign-in codes, membership and booking confirmations, passes, reminders and notices of event changes or cancellations; asking for feedback after an event you attended; sharing the collaboration page of that event; occasional community check-ins; and answering your questions. Answers are written by an automated AI assistant, Logic Super Intelligence, which receives your question and the recent messages in that chat. Reply SUPPORT to reach a person. We do not use your number for third-party advertising.",
  },
  {
    category: "Founder Directory",
    data: "Startup name, website, industry, stage, description, logo, and the name, role and photo of the founder.",
    purpose: "Showing founders and startups to people who have signed in. The CSC team reviews a startup before it is published. Members who answered our survey appear with what their public CSC Profile shows.",
  },
  {
    category: "Event Ticketing",
    data: "Event registration ID, cryptographic pass QR token, check-in timestamp, and session admittance.",
    purpose: "Issuing non-transferable passes, entrance check-in at in-person events, and, for online sessions only, the pre-session Google Meet virtual gate. When an event is organised with partner organisations, their named contacts receive each attendee's name, organisation, ticket status and check-in status. Your phone number and email address are shared with them only if you agree.",
  },
  {
    category: "Introductions at Events",
    data: "What you are looking for and can help with, your name, role and startup, and whether you have checked in.",
    purpose: "Suggesting three guests whom you should meet. Only guests who are introduced to you and the hosts of the event see your name and choices. Taking part is voluntary and you can stop at any time. The names can be seen until two weeks after the event.",
  },
  {
    category: "Enquiries, Proposals & Opportunities",
    data: "Name, phone number, email address, organisation, district and your message, from our forms or from a partnership request on WhatsApp.",
    purpose: "Answering you, deciding on your request, and keeping a list of partner contacts that only the CSC team can see. If an event, a collaboration or an opportunity is approved, we publish its details, including the contact address that you gave for applicants.",
  },
  {
    category: "Member Survey & Reviews",
    data: "Your survey answers about your work, your startup and the support you need; your ratings and reviews.",
    purpose: "Planning events and support that fit our members. The CSC team reads the survey answers. If you agree, your name, startup, industry, stage, city, website and description also appear in the Founder Directory; you can take this back at any time. A review is published only with your consent and after moderation.",
  },
  {
    category: "Digital Agreements",
    data: "Name, role, organisation, email address and optional WhatsApp number of the signatory, the time of signing, IP address and browser.",
    purpose: "Preparing the agreement, proving who signed it and when, and sending the signed copy to both parties.",
  },
  {
    category: "Payments & Receipts",
    data: "Order reference, event registration fee, payment reference and method type, payment confirmation status, and receipt records.",
    purpose: "Confirming paid event registrations, issuing receipts, reconciling event revenue and maintaining mandatory accounting records under Indian law. Payments are collected through our online checkout. The payment itself is processed by Cashfree Payments. CSC Circle never sees or stores card numbers, UPI PINs or OTPs.",
  },
  {
    category: "Technical & Telemetry",
    data: "Client IP address, browser user-agent, session cookies, and small notes in your browser, such as a form that you have already sent.",
    purpose: "Protection against attacks and abuse, limits on repeated requests, keeping you signed in, and audit logs. We do not use advertising or analytics cookies.",
  },
];

export default function PrivacyPage() {
  return (
    <>
      <PageHero eyebrow="Legal & Privacy Governance" title="Privacy Policy" />
      <section className="py-14 sm:py-16">
        <Container className="mx-auto flex max-w-4xl flex-col gap-8 text-brand-secondary">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-brand-border pb-4">
            <span className="text-sm font-medium text-brand-muted">Last updated: 29 December 2026</span>
            <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200">
              DPDP Act 2023
            </span>
          </div>

          <p className="text-base leading-relaxed">
            Coimbatore Startup Community (&ldquo;CSC&rdquo;), operating in technical stewardship with{" "}
            <strong>Logic Intelligence Technologies</strong>, administers the CSC Circle platform (
            <span className="break-all font-mono text-xs">{siteConfig.url}</span>). We are dedicated to transparent, lawful, and
            ethical data handling in line with the{" "}
            <strong>Digital Personal Data Protection Act, 2023 (&ldquo;DPDP Act&rdquo;)</strong> of India, the Digital Personal
            Data Protection Rules, 2025, and the Information Technology Act, 2000. The main duties of the DPDP Act take effect in
            May 2027. We already work by the principles on this page.
          </p>

          {/* Section: Fiduciary and Processor Roles */}
          <div className="rounded-3xl border border-brand-border bg-brand-white p-6 sm:p-8 shadow-xs">
            <h2 className="text-lg font-bold text-brand-ink">Institutional Roles Under the DPDP Act</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2 text-xs leading-relaxed">
              <div className="rounded-2xl bg-brand-cloud/40 p-4">
                <span className="font-bold text-brand-ink block text-sm">Data Fiduciary</span>
                <p className="mt-1 font-semibold text-brand-accent">Coimbatore Startup Community (CSC)</p>
                <p className="mt-1 text-brand-secondary">
                  Decides why and how personal data is used for membership cards, event passes, CSC Profiles, the Founder
                  Directory and introductions at events.
                </p>
              </div>
              <div className="rounded-2xl bg-brand-cloud/40 p-4">
                <span className="font-bold text-brand-ink block text-sm">Data Processor &amp; Technology Partner</span>
                <p className="mt-1 font-semibold text-brand-accent">Logic Intelligence Technologies</p>
                <p className="mt-1 text-brand-secondary">
                  Builds and maintains the platform, manages the database, runs the checks on membership cards and event passes, and maintains the security safeguards.
                </p>
              </div>
            </div>
          </div>

          {/* Section: Core Principles */}
          <div className="rounded-3xl border border-brand-border bg-brand-cloud/40 p-6 sm:p-8">
            <h2 className="text-lg font-bold text-brand-ink">Our Core Data Principles</h2>
            <ul className="mt-4 grid gap-3 text-xs sm:grid-cols-3">
              <li className="rounded-2xl bg-brand-white p-4 shadow-2xs ring-1 ring-brand-border/60">
                <strong className="block text-brand-ink text-sm">1. Purpose Limitation</strong>
                We use personal data only for the purposes listed on this page: membership, events and passes, payments, profiles and introductions, answering you, messages about your participation, and security.
              </li>
              <li className="rounded-2xl bg-brand-white p-4 shadow-2xs ring-1 ring-brand-border/60">
                <strong className="block text-brand-ink text-sm">2. Data Minimization</strong>
                We ask only for the details we need to provide these services. Phone numbers are private by default.
              </li>
              <li className="rounded-2xl bg-brand-white p-4 shadow-2xs ring-1 ring-brand-border/60">
                <strong className="block text-brand-ink text-sm">3. Your Control</strong>
                You can ask to access, correct, download or erase your personal data at any time. Some payment records must be kept by law, as explained below.
              </li>
            </ul>
            <p className="mt-4 text-xs leading-relaxed">
              <strong>We do not sell your data.</strong> CSC and Logic Intelligence Technologies never sell, rent or trade personal
              data. Logic Intelligence Technologies processes it only on CSC&apos;s instructions and only to run the platform.
            </p>
          </div>

          {/* Section: Data Inventory */}
          <div className="flex flex-col gap-3">
            <h2 className="text-xl font-bold tracking-tight text-brand-ink">Data Inventory: What We Process</h2>
            <div className="overflow-x-auto rounded-3xl border border-brand-border bg-brand-white shadow-xs">
              <table className="block w-full text-left text-xs sm:table">
                <thead className="hidden border-b border-brand-border bg-brand-cloud/70 font-semibold text-brand-ink sm:table-header-group">
                  <tr>
                    <th className="p-4">Category</th>
                    <th className="p-4">Data</th>
                    <th className="p-4">Purpose</th>
                  </tr>
                </thead>
                <tbody className="block divide-y divide-brand-border sm:table-row-group">
                  {dataInventory.map((row) => (
                    <tr key={row.category} className="block p-4 sm:table-row sm:p-0">
                      <th scope="row" className="block text-sm font-bold text-brand-ink sm:table-cell sm:w-[18%] sm:p-4 sm:align-top sm:text-xs">{row.category}</th>
                      <td className="mt-2 block leading-relaxed sm:mt-0 sm:table-cell sm:w-[32%] sm:p-4 sm:align-top">
                        <span className="font-semibold text-brand-ink sm:hidden">Data: </span>
                        {row.data}
                      </td>
                      <td className="mt-2 block leading-relaxed sm:mt-0 sm:table-cell sm:p-4 sm:align-top">
                        <span className="font-semibold text-brand-ink sm:hidden">Purpose: </span>
                        {row.purpose}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Section: Sub-Processors */}
          <div className="flex flex-col gap-3">
            <h2 className="text-xl font-bold tracking-tight text-brand-ink">Authorized Service Providers (Sub-Processors)</h2>
            <p className="text-xs">
              These companies process personal data for us, only to provide the services described on this page. Some of them
              store or process data outside India:
            </p>
            <div className="grid gap-3 sm:grid-cols-2 text-xs">
              {serviceProviders.map((provider) => (
                <div key={provider.name} className="rounded-2xl border border-brand-border bg-brand-white p-4 shadow-xs">
                  <strong className="block text-brand-ink text-sm">{provider.name}</strong>
                  <p className="mt-1 text-brand-secondary">{provider.role}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Section: Rights under DPDP Act */}
          <div className="flex flex-col gap-3">
            <h2 className="text-xl font-bold tracking-tight text-brand-ink">Your Rights Under the DPDP Act 2023</h2>
            <div className="grid gap-3 sm:grid-cols-2 text-xs">
              <div className="rounded-2xl border border-brand-border bg-brand-white p-4 shadow-xs">
                <strong className="block text-brand-ink text-sm">Right to Access &amp; Summary</strong>
                <p className="mt-1 text-brand-secondary">Request a summary of the personal data that CSC Circle processes about you.</p>
              </div>
              <div className="rounded-2xl border border-brand-border bg-brand-white p-4 shadow-xs">
                <strong className="block text-brand-ink text-sm">Right to Correction &amp; Erasure</strong>
                <p className="mt-1 text-brand-secondary">Correct inaccurate details, withdraw your consent, or request the erasure of your personal data. Withdrawing consent is as simple as writing to the email address below.</p>
              </div>
              <div className="rounded-2xl border border-brand-border bg-brand-white p-4 shadow-xs">
                <strong className="block text-brand-ink text-sm">Right to Grievance Redressal</strong>
                <p className="mt-1 text-brand-secondary">Send a question or complaint to our Data Grievance Officer. If you are not satisfied with the outcome, you may complain to the Data Protection Board of India once this part of the Act is in force.</p>
              </div>
              <div className="rounded-2xl border border-brand-border bg-brand-white p-4 shadow-xs">
                <strong className="block text-brand-ink text-sm">Right to Nominate</strong>
                <p className="mt-1 text-brand-secondary">Nominate an individual to exercise data rights in the event of death or incapacity.</p>
              </div>
            </div>
          </div>

          {/* Section: Data Retention */}
          <div className="flex flex-col gap-2">
            <h2 className="text-xl font-bold tracking-tight text-brand-ink">Data Retention &amp; Deletion Schedule</h2>
            <p className="text-xs leading-relaxed">
              We keep your account and profile for as long as you are a member. Survey answers, enquiries, proposals and WhatsApp
              messages are kept for as long as we need them for the purposes above. To have your account or any of this data
              deleted, write to our Grievance Officer at the address below from your registered email address. We delete profile
              records and uploaded portraits within 30 calendar days. Payment references and receipts are kept for 7 years for tax
              and accounting purposes, and signed agreements for as long as they may be needed as proof.
            </p>
          </div>

          {/* Section: Children */}
          <div className="flex flex-col gap-2">
            <h2 className="text-xl font-bold tracking-tight text-brand-ink">Members Under 18</h2>
            <p className="text-xs leading-relaxed">
              If you are under 18, please use CSC Circle only with the consent of your parent or legal guardian. A parent or guardian
              can ask us at any time to show, correct or delete a child&apos;s data. We do not track children and do not show them
              targeted advertising.
            </p>
          </div>

          {/* Section: Personal Data Breaches */}
          <div className="flex flex-col gap-2">
            <h2 className="text-xl font-bold tracking-tight text-brand-ink">If a Personal Data Breach Occurs</h2>
            <p className="text-xs leading-relaxed">
              Logic Intelligence Technologies must inform CSC of any personal data breach on the platform without undue delay. CSC
              will then inform the affected members and the Data Protection Board of India as the law requires. Our notice will
              explain what happened, which data is affected, what we are doing about it and what you can do to protect yourself.
            </p>
          </div>

          {/* Section: Grievance Officer */}
          <div className="rounded-3xl border-2 border-brand-accent/30 bg-brand-white p-6 sm:p-8 shadow-sm">
            <h2 className="text-lg font-bold text-brand-ink">Designated Data Grievance Officer</h2>
            <p className="mt-1 text-xs">
              In accordance with Section 13 of the DPDP Act 2023 and the Information Technology Act 2000, our Grievance Officer is:
            </p>
            <div className="mt-4 space-y-1.5 text-xs font-medium text-brand-ink">
              <p><strong>Designation:</strong> Data Grievance &amp; Regulatory Compliance Officer</p>
              <p><strong>Entities:</strong> Coimbatore Startup Community (CSC) &amp; Logic Intelligence Technologies</p>
              <p><strong>Jurisdiction:</strong> Coimbatore, Tamil Nadu 641001, India</p>
              <p>
                <strong>Compliance Email:</strong>{" "}
                <a href="mailto:coimbatorestartupcommunity@gmail.com" className="break-words text-brand-accent underline">
                  coimbatorestartupcommunity@gmail.com
                </a>
              </p>
              <p>
                <strong>Technology Partner Desk:</strong>{" "}
                <a href="mailto:hello@logicintelligencetechnologies.in" className="break-words text-brand-accent underline">
                  hello@logicintelligencetechnologies.in
                </a>
              </p>
            </div>
            <p className="mt-4 text-[11px] text-brand-muted">
              We commit to acknowledging formal grievance inquiries within 24–48 hours and resolving all matters within 30 calendar days.
            </p>
          </div>

          <div className="border-t border-brand-border pt-4 text-xs text-brand-muted">
            When we change this policy, we change the date at the top of the page. To read how we protect the platform, visit our{" "}
            <Link href="/security" className="break-words font-semibold text-brand-accent underline">Security</Link> page.
          </div>
        </Container>
      </section>
    </>
  );
}
