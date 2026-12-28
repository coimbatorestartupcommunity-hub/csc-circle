import type { Metadata } from "next";
import * as React from "react";
import Link from "next/link";
import {
  ChevronDown,
  Mail,
  MessageSquare,
  PhoneCall,
} from "lucide-react";
import { PageHero } from "@/components/common/page-hero";
import { Container } from "@/components/common/container";
import { siteConfig } from "@/lib/content/site";

export const metadata: Metadata = {
  title: "Help & FAQ | Coimbatore Startup Community",
  description:
    "Answers about CSC membership, digital cards, events and refunds, CSC Profiles, introductions, partnerships, the WhatsApp number, agreements and your data.",
  alternates: { canonical: "/help" },
};

interface FAQItem {
  q: string;
  a: React.ReactNode;
}

interface FAQCategory {
  category: string;
  description: string;
  items: FAQItem[];
}

const faq: FAQCategory[] = [
  {
    category: "WhatsApp & 5 Community Circles",
    description: "The official CSC Circle number (+1 555-823-1801) and the 5 official community circles.",
    items: [
      {
        q: "What is the official CSC Circle WhatsApp number?",
        a: (
          <>
            The official number is <strong>+1 555-823-1801</strong>. Our automated assistant answers
            questions there at any time and can make mistakes; send SUPPORT to reach a person. WhatsApp link:{" "}
            <a
              href={siteConfig.social.whatsappAgent}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-brand-accent underline underline-offset-2"
            >
              wa.me/15558231801
            </a>
            .
          </>
        ),
      },
      {
        q: "What can I send to the WhatsApp number?",
        a: "Ask your question in your own words, in English or Tanglish. You can also send one of these words: EVENTS for upcoming events, BOOK to book an event, PASS for your event pass, CARD for your membership card, LOGIN for a sign-in code, PARTNER for a partnership, a sponsorship or a promotion, SUPPORT to reach a person, and MENU to see everything.",
      },
      {
        q: "What are the 5 Official WhatsApp Community Circles and how do I join?",
        a: (
          <div className="flex flex-col gap-2">
            <p>
              To maintain high signal and eliminate spam, CSC maintains 5 dedicated WhatsApp circles, each with a strict scope:
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-xs text-brand-secondary">
              <li>
                <strong>1. CSC Announcements:</strong> Official messages from the CSC team only: events, booking dates and important news.
              </li>
              <li>
                <strong>2. CSC Circle:</strong> Main founder network for introductions, peer discussions, product showcases, UI/UX critiques, and founder matchmaking.
              </li>
              <li>
                <strong>3. CSC Mind Sprint:</strong> Innovation &amp; build hub featuring daily engineering challenges (Monday Logic), product teardowns, Build-in-Public sprints, and hackathons.
              </li>
              <li>
                <strong>4. CSC Business Network:</strong> B2B enterprise matchmaking, connecting traditional Coimbatore manufacturing (foundries, pumps, textiles) with tech startups and angel syndicates.
              </li>
              <li>
                <strong>5. CSC Opportunities:</strong> Grants, funding calls and accelerator programmes, for example from StartupTN, Startup India and BIRAC. The official page of each scheme shows the current amounts and dates.
              </li>
            </ul>
            <p className="mt-1">
              All 5 groups are accessible directly from our{" "}
              <Link href="/contact" className="font-semibold text-brand-accent underline underline-offset-2">
                Contact &amp; Circles directory
              </Link>
              .
            </p>
          </div>
        ),
      },
      {
        q: "Is my WhatsApp phone number kept private?",
        a: "Yes. In compliance with the DPDP Act 2023, your telephone number is strictly private by default. It is never shown on the public CSC Profiles page unless you tick “WhatsApp number” under “Your CSC Profile” on your Account Profile page. Messages you send us are used only to answer you and provide the service you asked for.",
      },
    ],
  },
  {
    category: "Digital Membership ID",
    description: "Automated approval in about 5 minutes, with a digital card and QR code.",
    items: [
      {
        q: "How do I become a member, and how long does it take?",
        a: "Membership is free. Sign in with Google or email and submit your profile details. Our system checks them, gives you a member number and activates your digital ID, usually within about 5 minutes.",
      },
      {
        q: "Can I use my CSC Membership Card without an internet connection?",
        a: (
          <>
            Yes. Open your{" "}
            <Link href="/profile/id-card" className="font-semibold text-brand-accent underline underline-offset-2">
              Digital ID Card
            </Link>{" "}
            before you travel. You can show it on your phone or download it as a PDF or an image. Apple Wallet and Google Wallet passes are not available yet.
          </>
        ),
      },
      {
        q: "How do ecosystem partners and venues verify my CSC Digital ID?",
        a: "Each digital card has its own QR code. A CSC organizer scans it with the check-in tool, which confirms whether the membership is active. The QR code itself contains no personal details.",
      },
      {
        q: "Can I transfer my Digital ID to a team member or co-founder?",
        a: "No. Digital IDs are strictly non-transferable and permanently bound to the authenticated individual's account. Lending or transferring a card or a pass can lead to its cancellation under our Community Guidelines.",
      },
      {
        q: "What should I do if my name, startup, or designation needs an update?",
        a: (
          <>
            You can change your details on your{" "}
            <Link href="/profile/account" className="font-semibold text-brand-accent underline underline-offset-2">
              Account Profile
            </Link>{" "}
            page. If something on your card is still wrong, email{" "}
            <a
              href="mailto:coimbatorestartup.tech@gmail.com?subject=ID%20Card%20Update%20Request"
              className="font-semibold text-brand-accent underline underline-offset-2"
            >
              coimbatorestartup.tech@gmail.com
            </a>{" "}
            with your registered account details.
          </>
        ),
      },
    ],
  },
  {
    category: "Event Passes, Check-In & Google Meet Portal",
    description: "Paying for events, entry passes, in-person and online check-in, and refunds.",
    items: [
      {
        q: "What does “Save the Date” mean?",
        a: "The date of an event is announced, but booking has not opened yet and no place is reserved. We announce the opening of the booking in the CSC Announcements group. The date, the time and the venue can still change.",
      },
      {
        q: "How do I pay for a paid event, and what happens next?",
        a: "Open the event page, fill in your details and pay securely through our online checkout using UPI, a card, netbanking or a wallet. As soon as the payment is verified your registration is confirmed, and you receive your QR entry pass and receipt by email and a confirmation on your WhatsApp number. You can also book by messaging the CSC WhatsApp assistant and following the payment link it sends.",
      },
      {
        q: "I paid but I have not received my pass. What should I do?",
        a: "Wait a few minutes and check your spam or promotions folder, because the pass is emailed to the address you registered with. If nothing arrives within 30 minutes, write to coimbatorestartupcommunity@gmail.com with your payment reference and the name you registered with, and the team will resolve it. Never share card details, OTPs or PINs with anyone, including on WhatsApp.",
      },
      {
        q: "How does the virtual Google Meet check-in process work for online sessions?",
        a: (
          <>
            For online sessions only, the automated check-in portal unlocks on the{" "}
            <Link href="/events/google-meet/check-in" className="font-semibold text-brand-accent underline underline-offset-2">
              Virtual Check-in page
            </Link>{" "}
            <strong>one hour before the session starts</strong>, for example at 2:00 PM IST for a session at 3:00 PM. Scan the QR code of your pass, or type the pass reference. If you are signed in, your email address works as well. You are then taken to the private Google Meet session.
          </>
        ),
      },
      {
        q: "Do I need to sign in to browse events or join the live check-in portal?",
        a: (
          <>
            No. Browsing the{" "}
            <Link href="/events" className="font-semibold text-brand-accent underline underline-offset-2">
              Events calendar
            </Link>{" "}
            and accessing the check-in gate are open. Authenticated sign-in is required only when reserving a ticketed pass.
          </>
        ),
      },
      {
        q: "What is the cancellation and refund policy for paid events?",
        a: "If you cancel a paid registration at least 48 hours before the event starts, your registration fee is refunded to the original payment method. Later cancellations and non-attendance are not refundable. If the organisers cancel an event and do not reschedule it, every registered attendee is refunded. Approved refunds are processed within 5 to 7 business days. See the Terms and Conditions for the full policy.",
      },
      {
        q: "How does check-in work at an in-person event?",
        a: "Please arrive about 10 minutes early and show the QR pass from your email or your profile at the entrance desk. The organizer scans it. In-person events do not use Google Meet.",
      },
    ],
  },
  {
    category: "CSC Profiles, Introductions & Partnerships",
    description: "Finding the right people, meeting them at events, and working with the CSC team.",
    items: [
      {
        q: "What is a CSC Profile, and who can see it?",
        a: (
          <>
            Active members are listed on the public{" "}
            <Link href="/members" className="font-semibold text-brand-accent underline underline-offset-2">
              CSC Profiles
            </Link>{" "}
            page. Visitors can search for people by what they are looking for, what they can help with, their city and their skills. You fill in your profile and choose what it shows on your{" "}
            <Link href="/profile/account" className="font-semibold text-brand-accent underline underline-offset-2">
              Account Profile
            </Link>{" "}
            page. You can hide it at any time.
          </>
        ),
      },
      {
        q: "How do the introductions at events work?",
        a: "On your event pass page, choose what you are looking for and what you can help with. After you have checked in, you see three guests whom you should meet, and why. Taking part is voluntary and you can stop at any time. The names can be seen until two weeks after the event.",
      },
      {
        q: "How can I partner with CSC, sponsor an event, offer a venue or promote something?",
        a: (
          <>
            Send your proposal with the form on the{" "}
            <Link href="/collaborations" className="font-semibold text-brand-accent underline underline-offset-2">
              Collaborations
            </Link>{" "}
            page, or send PARTNER to our WhatsApp number. The CSC team reads every request and decides on it. Nothing is agreed until the team has confirmed it in writing.
          </>
        ),
      },
      {
        q: "Can I get advice for my idea or my startup?",
        a: (
          <>
            Yes. Send your question with the form on the{" "}
            <Link href="/contact#inquiry" className="font-semibold text-brand-accent underline underline-offset-2">
              Contact
            </Link>{" "}
            page or on WhatsApp, or look for a member who can help on the CSC Profiles page. Advice from the team and from members is general guidance. It does not replace a lawyer, a chartered accountant or another professional.
          </>
        ),
      },
      {
        q: "How do I share a job, a co-founder search or another opportunity?",
        a: (
          <>
            Open the{" "}
            <Link href="/opportunities" className="font-semibold text-brand-accent underline underline-offset-2">
              Opportunities
            </Link>{" "}
            page and fill in the form. The CSC team reviews your post before it is published. The contact address that you enter is shown to applicants.
          </>
        ),
      },
    ],
  },
  {
    category: "Digital Agreements & Legal Execution",
    description: "Agreements that are signed on CSC Circle, and their legal basis.",
    items: [
      {
        q: "Are digital agreements on CSC Circle legally binding under Indian Law?",
        a: "Yes. Section 10A of the Information Technology Act 2000 recognises contracts that are made electronically, and the Indian Contract Act 1872 applies to them as to any other contract. For each agreement we record who signed it and when, together with an SHA-256 checksum that shows whether the text was changed later.",
      },
      {
        q: "Who is required to execute a digital agreement on the platform?",
        a: "Only people and organisations who work with CSC in a formal role, such as team leaders, speakers, co-hosts and partners. They receive a personal link by email. Members and event guests do not need to sign one.",
      },
    ],
  },
  {
    category: "Founder Directory & Moderation",
    description: "Showcasing your venture, submission requirements, and moderation guidelines.",
    items: [
      {
        q: "How do I list my startup in the Founder Directory?",
        a: (
          <>
            Sign in and open{" "}
            <Link href="/profile/startups" className="font-semibold text-brand-accent underline underline-offset-2">
              My Startups
            </Link>{" "}
            in your profile. Enter the name, website, sector, stage and founder details. The CSC team reviews them before the startup appears in the{" "}
            <Link href="/directory" className="font-semibold text-brand-accent underline underline-offset-2">
              Founder Directory
            </Link>
            .
          </>
        ),
      },
      {
        q: "What criteria must a startup meet for approval?",
        a: "Startups must represent an active venture, prototype, or tech-enabled business. Speculative crypto schemes, multi-level marketing (MLM), and deceptive listings are permanently rejected.",
      },
    ],
  },
  {
    category: "Security, Privacy & Data Rights",
    description: "DPDP compliance, data protection, sub-processors, and vulnerability disclosures.",
    items: [
      {
        q: "How does CSC protect personal information under the Indian DPDP Act 2023?",
        a: (
          <>
            Database rules stop visitors and members from reading the private records of other people, and each administrator sees only what the role allows. We use your data only for the purposes in our{" "}
            <Link href="/privacy" className="font-semibold text-brand-accent underline underline-offset-2">
              Privacy Policy
            </Link>
            . Our safeguards are described on the{" "}
            <Link href="/security" className="font-semibold text-brand-accent underline underline-offset-2">
              Security
            </Link>{" "}
            page.
          </>
        ),
      },
      {
        q: "How do I see, correct or delete my data?",
        a: (
          <>
            You can change most details on your Account Profile page. For a copy of your data, or to delete your account, write to the Grievance Officer named in the{" "}
            <Link href="/privacy" className="font-semibold text-brand-accent underline underline-offset-2">
              Privacy Policy
            </Link>{" "}
            from your registered email address. We delete profile records within 30 days. Payment records must be kept longer for tax purposes.
          </>
        ),
      },
      {
        q: "Who should security researchers contact regarding vulnerabilities?",
        a: (
          <>
            Send responsible disclosure reports to{" "}
            <a
              href="mailto:hello@logicintelligencetechnologies.in?subject=Security%20Vulnerability%20Report"
              className="font-semibold text-brand-accent underline underline-offset-2"
            >
              hello@logicintelligencetechnologies.in
            </a>
            . We acknowledge valid reports within 24 hours under our Safe Harbor commitment.
          </>
        ),
      },
    ],
  },
];

export default function HelpPage() {
  return (
    <>
      <PageHero
        eyebrow="Knowledge Base & FAQ"
        title="Help & FAQ"
        description="Answers about membership, events and refunds, CSC Profiles, partnerships, our WhatsApp number, agreements and your data."
      />
      <section className="py-14 sm:py-16">
        <Container className="mx-auto flex max-w-4xl flex-col gap-12">
          {/* Quick Support Banner */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 rounded-3xl border border-emerald-500/20 bg-emerald-50/50 p-6 shadow-xs">
            <div className="flex items-center gap-3.5">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-600 text-white">
                <PhoneCall className="size-5" />
              </span>
              <div>
                <h3 className="text-sm sm:text-base font-bold text-brand-ink">
                  Official CSC Circle WhatsApp Number
                </h3>
                <p className="text-xs text-brand-secondary">
                  {siteConfig.social.whatsappAgentPhone}. The assistant answers here at any time. Send SUPPORT to reach a person.
                </p>
              </div>
            </div>
            <a
              href={siteConfig.social.whatsappAgent}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-emerald-700 transition"
            >
              Chat on WhatsApp &rarr;
            </a>
          </div>

          {/* Accordion FAQ Groups */}
          {faq.map((group) => (
            <div key={group.category} className="flex flex-col gap-4">
              <div>
                <h2 className="text-xl font-bold tracking-tight text-brand-ink">{group.category}</h2>
                <p className="mt-1 text-xs text-brand-secondary">{group.description}</p>
              </div>
              <div className="flex flex-col gap-3">
                {group.items.map((item) => (
                  <details
                    key={item.q}
                    className="group rounded-2xl border border-brand-border bg-brand-white p-5 transition-colors open:bg-brand-cloud/40"
                  >
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-sm font-semibold text-brand-ink [&::-webkit-details-marker]:hidden">
                      <span>{item.q}</span>
                      <ChevronDown
                        aria-hidden="true"
                        className="size-4 shrink-0 text-brand-muted transition-transform duration-200 group-open:rotate-180"
                      />
                    </summary>
                    <div className="mt-3 text-sm leading-relaxed text-brand-secondary">{item.a}</div>
                  </details>
                ))}
              </div>
            </div>
          ))}

          {/* Segmented Help Desks and Guidance */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2 rounded-3xl border border-brand-border bg-brand-white p-6 shadow-xs">
              <span className="flex size-9 items-center justify-center rounded-full bg-brand-cloud text-brand-ink">
                <Mail className="size-4" />
              </span>
              <h3 className="text-base font-bold text-brand-ink">7 Core Leadership Desks</h3>
              <p className="text-xs leading-relaxed text-brand-secondary">
                Connect directly with our 7 specialized executive desks covering President, Partnerships, CEO, CTO, Community, Operations, and Brand.
              </p>
              <Link
                href="/contact"
                className="mt-2 inline-flex items-center text-xs font-semibold text-brand-accent hover:underline"
              >
                View all leadership desks &rarr;
              </Link>
            </div>
            <div className="flex flex-col gap-2 rounded-3xl border border-brand-border bg-brand-white p-6 shadow-xs">
              <span className="flex size-9 items-center justify-center rounded-full bg-brand-cloud text-brand-ink">
                <MessageSquare className="size-4" />
              </span>
              <h3 className="text-base font-bold text-brand-ink">Your Question Is Not Here?</h3>
              <p className="text-xs leading-relaxed text-brand-secondary">
                Send it with the message form on the Contact page. The CSC team reads every message and will get back to you.
              </p>
              <Link
                href="/contact#inquiry"
                className="mt-2 inline-flex items-center text-xs font-semibold text-brand-accent hover:underline"
              >
                Send us a message &rarr;
              </Link>
            </div>

          </div>
        </Container>
      </section>
    </>
  );
}
