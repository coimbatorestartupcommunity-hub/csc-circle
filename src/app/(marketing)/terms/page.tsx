import type { Metadata } from "next";
import Link from "next/link";
import { PageHero } from "@/components/common/page-hero";
import { Container } from "@/components/common/container";

export const metadata: Metadata = {
  title: "Terms and Conditions | Coimbatore Startup Community",
  description: "Terms of use, event registration, payment and refund terms, and participation rules for CSC Circle.",
  alternates: { canonical: "/terms" },
};

export default function TermsPage() {
  return (
    <>
      <PageHero eyebrow="Legal & Participation Terms" title="Terms and Conditions" />
      <section className="py-14 sm:py-16">
        <Container className="mx-auto flex max-w-4xl flex-col gap-8 text-brand-secondary">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-brand-border pb-4">
            <span className="text-sm font-medium text-brand-muted">Last updated: 29 December 2026</span>
            <span className="rounded-full bg-brand-cloud px-3 py-1 text-xs font-semibold text-brand-accent">
              Binding Electronic Agreement
            </span>
          </div>

          <p className="text-base leading-relaxed">
            These Terms and Conditions (&ldquo;Terms&rdquo;) constitute a legally binding electronic agreement between you
            (&ldquo;User&rdquo;, &ldquo;Member&rdquo;, or &ldquo;Partner&rdquo;) and{" "}
            <strong>Coimbatore Startup Community (CSC)</strong>, whose Official Technology Partner is{" "}
            <strong>Logic Intelligence Technologies</strong>, governing your access to the CSC Circle platform,
            digital membership cards, CSC Profiles, the Founder Directory, event bookings, collaborations, opportunities, WhatsApp
            groups and the CSC WhatsApp assistant.
          </p>

          {/* Section 1: Electronic Execution */}
          <div className="rounded-3xl border border-brand-border bg-brand-white p-6 sm:p-8 shadow-xs">
            <h2 className="text-lg font-bold text-brand-ink">
              1. Electronic Contract Execution (Section 10A, IT Act 2000)
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-brand-secondary">
              In terms of Section 10A of the Information Technology Act, 2000 and the Indian Contract Act, 1872, contracts
              formed through electronic means (including clicking &ldquo;I Agree&rdquo;, submitting membership claims,
              confirming a one-time code, booking an event pass, or signing an agreement on the platform)
              are not invalid merely because they were made electronically. By taking one of these actions, you confirm that you accept the terms shown to you at that time.
            </p>
          </div>

          {/* Section 2: Account & Eligibility */}
          <div className="flex flex-col gap-2">
            <h2 className="text-xl font-bold tracking-tight text-brand-ink">2. Eligibility &amp; Account Integrity</h2>
            <p className="text-xs leading-relaxed">
              CSC Circle is designed for startup founders, co-founders, technical builders, students with ideas, investors, mentors
              and ecosystem enablers. If you are under 18, you may use it only with the consent of your parent or legal guardian, who
              accepts these Terms for you. You agree to provide true, verifiable details during profile registration. You are solely responsible for
              maintaining the security of your authentication sessions. You must notify CSC immediately at{" "}
              <a href="mailto:coimbatorestartupcommunity@gmail.com" className="break-words text-brand-accent underline">
                coimbatorestartupcommunity@gmail.com
              </a>{" "}
              if you suspect unauthorized access.
            </p>
          </div>

          {/* Section 3: Digital Membership ID */}
          <div className="flex flex-col gap-2">
            <h2 className="text-xl font-bold tracking-tight text-brand-ink">3. Digital Membership Cards</h2>
            <ul className="list-disc space-y-1.5 pl-5 text-xs leading-relaxed">
              <li>
                <strong>Automated 5-Minute Verification:</strong> Membership claims are checked automatically, and an official digital membership ID is normally issued within about 5 minutes. Active members appear on the public CSC Profiles page. They decide what their profile shows and can hide it.
              </li>
              <li>
                <strong>Strict Non-Transferability:</strong> An official CSC Digital ID Card is issued exclusively to an individual
                verified member. Passes cannot be sold, rented, lent, or transferred. Attempting to share digital passes or QR tokens
                may result in the suspension or cancellation of the membership.
              </li>
              <li>
                <strong>Personal Copies:</strong> Members may save a copy of their pass on their own devices for identification at
                community events.
              </li>
            </ul>
          </div>

          {/* Section 4: Events, Passes, Payments & Refunds */}
          <div id="ticketing" className="flex scroll-mt-24 flex-col gap-2">
            <h2 className="text-xl font-bold tracking-tight text-brand-ink">4. Event Passes, Payments, Check-In &amp; Refunds</h2>
            <ul className="list-disc space-y-1.5 pl-5 text-xs leading-relaxed">
              <li>
                <strong>Passes:</strong> A confirmed registration issues a unique, non-transferable QR pass. For in-person events, show it at
                the entrance desk; for online sessions, use it at the virtual check-in portal.
              </li>
              <li>
                <strong>Save the Date:</strong> A date marked &ldquo;Save the Date&rdquo; is an announcement. No place is reserved until
                booking has opened and your registration is confirmed. The date, the time and the venue can still change.
              </li>
              <li>
                <strong>Introductions:</strong> Guests may choose to be introduced to other guests. Taking part is voluntary. CSC suggests
                people by the topics they chose. It does not check them and is not responsible for what guests agree with each other.
              </li>
              <li>
                <strong>Paid Events &amp; Payment:</strong> Registration fees for paid events are collected only through our secure online checkout, processed by Cashfree Payments, which accepts UPI, cards, netbanking and wallets. Your registration is
                confirmed automatically once the payment has been verified, and your pass and receipt are then sent to your email and your
                WhatsApp number. CSC Circle never asks for card details, OTPs or PINs on WhatsApp, email or phone.
              </li>
              <li>
                <strong>Receipts:</strong> Receipts are issued by Logic Intelligence Technologies, Official Technology Partner of CSC (Udyam
                registration UDYAM-TN-03-0345274). No GST is charged.
              </li>
              <li>
                <strong>Virtual Check-In:</strong> For online sessions only, the check-in portal opens one hour before the scheduled start
                time. Attendees verify their pass reference to receive the private Google Meet link. In-person events have no virtual gate.
              </li>
              <li>
                <strong>Cancellations &amp; Refunds:</strong> If you cancel a paid registration at least 48 hours before the scheduled start
                time, your registration fee is refunded to the original payment method. Cancellations made later are not refundable. If the
                organisers cancel an event and do not reschedule it, every registered attendee is refunded. Approved refunds are processed
                within 5 to 7 business days. Registration fees are not refundable for non-attendance.
              </li>
            </ul>
          </div>

          {/* Section 5: Anti-Scraping & Cold DMs */}
          <div className="rounded-3xl border border-rose-200 bg-rose-50/40 p-6 sm:p-8">
            <h2 className="text-lg font-bold text-rose-950">5. Strict Anti-Scraping &amp; Anti-Solicitation Prohibition</h2>
            <p className="mt-2 text-xs leading-relaxed text-rose-900">
              Scraping member profiles, downloading founder directories via automated scripts or crawlers, or extracting telephone
              numbers to send unsolicited WhatsApp cold pitches, recruitment messages, or commercial flyers is strictly prohibited.
              Violations may lead to a permanent ban and to legal action under applicable law, including the Information Technology Act, 2000.
            </p>
          </div>

          {/* Section 6: Intellectual Property */}
          <div className="flex flex-col gap-2">
            <h2 className="text-xl font-bold tracking-tight text-brand-ink">6. Ownership of Content &amp; Technology</h2>
            <div className="grid gap-3 sm:grid-cols-2 text-xs">
              <div className="rounded-2xl border border-brand-border bg-brand-white p-4 shadow-xs">
                <strong className="block text-brand-ink text-sm">CSC Community Marks</strong>
                <p className="mt-1 text-brand-secondary">
                  CSC Circle, Coimbatore Startup Community, logos, and event banners are proprietary marks of Coimbatore Startup Community.
                </p>
              </div>
              <div className="rounded-2xl border border-brand-border bg-brand-white p-4 shadow-xs">
                <strong className="block text-brand-ink text-sm">Platform Technology</strong>
                <p className="mt-1 text-brand-secondary">
                  The software, APIs, card and pass systems, and interface components remain the exclusive intellectual property of Logic Intelligence Technologies.
                </p>
              </div>
            </div>
            <p className="mt-2 text-xs leading-relaxed">
              Founders retain full ownership of all startup pitch decks, business blueprints, trade secrets, and proprietary
              materials submitted or presented on the platform.
            </p>
            <p className="text-xs leading-relaxed">
              You also keep the ownership of what you publish here, such as your profile, photo, startup details, reviews and
              opportunities. You allow CSC to show this content on the website and in its own channels for as long as it is
              published. You confirm that it is true and that you may share it. CSC may refuse or remove content that breaks our{" "}
              <Link href="/community-guidelines" className="font-semibold text-brand-accent underline">Community Guidelines</Link>.
            </p>
          </div>

          {/* Section 7: Availability and Limitation of Liability */}
          <div className="flex flex-col gap-2">
            <h2 className="text-xl font-bold tracking-tight text-brand-ink">7. Availability, Disclaimers &amp; Limitation of Liability</h2>
            <p className="text-xs leading-relaxed">
              We work to keep CSC Circle available at all times. Planned maintenance is carried out outside busy hours wherever
              possible. Emergency maintenance may take place without notice to deal with a security threat, a serious fault or an
              outage at a service provider. The platform relies on other companies for hosting, storage, payments and messages. We
              are not responsible for their outages, but we will restore the service as quickly as we can.
            </p>
            <p className="text-xs leading-relaxed">
              An enquiry, a proposal or a chat on WhatsApp is not a contract. A partnership, a sponsorship or a promotion is agreed
              only when CSC has confirmed it in writing. The CSC WhatsApp assistant answers automatically and can make mistakes, so
              please check important information on the website or send SUPPORT to reach a person. Grants and other schemes are run by
              their own organisations. Only their official pages show the current amounts, conditions and dates.
            </p>
            <p className="text-xs leading-relaxed">
              CSC Circle is a community platform for founder collaboration and peer networking.
              CSC does not guarantee angel investment, grant awards, customer revenue, or commercial outcomes. To the fullest extent
              permitted by applicable Indian law, CSC and Logic Intelligence Technologies disclaim all liability for indirect,
              incidental, or consequential damages resulting from third-party interactions or platform downtime.
            </p>
          </div>

          {/* Section 8: Dispute Resolution */}
          <div className="flex flex-col gap-2">
            <h2 className="text-xl font-bold tracking-tight text-brand-ink">8. Governing Law &amp; Exclusive Jurisdiction</h2>
            <p className="text-xs leading-relaxed">
              These Terms are governed by and construed in accordance with the laws of the Republic of India. Any controversy,
              claim, or dispute arising out of or relating to these Terms shall first be referred to amicable conciliation for a
              period of 30 days. If unresolved, it shall be settled by binding arbitration seated exclusively in{" "}
              <strong>Coimbatore, Tamil Nadu, India</strong>, under the provisions of the Arbitration and Conciliation Act, 1996.
              The competent civil courts of Coimbatore shall have exclusive supervisory jurisdiction.
            </p>
          </div>

          {/* Section 9: Changes */}
          <div className="flex flex-col gap-2">
            <h2 className="text-xl font-bold tracking-tight text-brand-ink">9. Changes to These Terms</h2>
            <p className="text-xs leading-relaxed">
              We may update these Terms when the platform or the law changes. The date at the top of the page shows the latest
              version. For a paid registration, the terms that you accepted when you booked continue to apply.
            </p>
          </div>

          {/* Inquiries */}
          <div className="rounded-2xl border border-brand-border bg-brand-cloud/40 p-5 text-xs">
            <strong className="block text-brand-ink text-sm">Questions Regarding Legal Terms?</strong>
            <p className="mt-1 leading-relaxed">
              Reach our legal and administrative compliance desk at{" "}
              <a href="mailto:coimbatorestartupcommunity@gmail.com" className="break-words font-semibold text-brand-accent underline">
                coimbatorestartupcommunity@gmail.com
              </a>{" "}
              or{" "}
              <a href="mailto:coimbatorestartup.president@gmail.com" className="break-words font-semibold text-brand-accent underline">
                coimbatorestartup.president@gmail.com
              </a>
              . For personal data handling questions, review our{" "}
              <Link href="/privacy" className="break-words font-semibold text-brand-accent underline">Privacy Policy</Link>.
            </p>
          </div>
        </Container>
      </section>
    </>
  );
}
