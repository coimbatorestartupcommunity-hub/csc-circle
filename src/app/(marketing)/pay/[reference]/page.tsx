import { greetingName } from "@/lib/greeting-name";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { CalendarDays, CheckCircle2, Clock, Lock, MapPin, MessageCircle, ShieldCheck, Ticket } from "lucide-react";
import { Container } from "@/components/common/container";
import { BrandLogo } from "@/components/layout/brand-logo";
import { PayPageClient } from "@/components/payments/pay-page-client";
import { createAdminClient } from "@/lib/supabase/admin";
import { read } from "@/lib/supabase/read";
import { ensureCashfreeCheckout } from "@/lib/payments/cashfree-orders";
import { areEventPaymentsClosed } from "@/lib/payments/event-closed";
import { getCashfreeMode, isCashfreeConfigured } from "@/lib/payments/cashfree";
import { nowMs } from "@/lib/time";
import { formatEventDate, formatEventTime } from "@/lib/format";
import { notesWithoutPeople } from "@/lib/finance/attendees";

export const metadata: Metadata = {
  title: "Secure Payment · CSC Circle",
  robots: { index: false, follow: false },
};

export const instant = false;

/** "startup_founder" becomes "Startup Founder"; values that already read well pass through. */
function prettyRole(role: string): string {
  const cleaned = role.replace(/[_-]+/g, " ").trim();
  return /[A-Z]/.test(cleaned) ? cleaned : cleaned.replace(/\b\w/g, (c) => c.toUpperCase());
}

/** What the page tells the customer after the payment page sends them back (?status=…). */
const RETURN_BANNERS: Record<string, { tone: "warn" | "info"; text: string }> = {
  cancelled: { tone: "info", text: "Payment was cancelled. You have not been charged. You can continue whenever you are ready." },
  failed: { tone: "warn", text: "The payment did not go through. You have not been charged. Please try again." },
  unverified: { tone: "warn", text: "We could not verify that payment. If money left your account it is safe, and it will be matched automatically. Otherwise please try again." },
  processing: { tone: "info", text: "Your payment was received and is being confirmed. Your pass will be emailed in a minute." },
  review: { tone: "warn", text: "We received your payment but need to check it manually. Our team will email you shortly." },
};

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <section className="bg-brand-cloud py-10 sm:py-16">
      <Container className="max-w-xl">
        <div className="pay-sheet overflow-hidden rounded-3xl bg-brand-white shadow-sm ring-1 ring-brand-border">
          <div className="flex items-center justify-between gap-3 border-b border-brand-border bg-brand-cloud px-5 py-3.5 sm:px-7">
            {/* The long tagline is hidden on phones (it is repeated under the card) so the header never wraps. */}
            <BrandLogo showWordmark href={null} markSize={30} priority={false} className="min-w-0" taglineClassName="hidden sm:block" />
            <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-xs font-semibold text-brand-secondary">
              <Lock className="size-3.5 text-brand-accent" aria-hidden /> Secure payment
            </span>
          </div>
          <div className="flex flex-col gap-5 p-5 sm:p-7">{children}</div>
        </div>
        <p className="mt-4 text-center text-xs text-brand-muted">
          Coimbatore Startup Community · Powered by Logic Intelligence Technologies
        </p>
      </Container>
    </section>
  );
}

function Notice({
  icon: Icon,
  title,
  body,
  href,
  cta,
  secondary,
}: {
  icon: React.ElementType;
  title: string;
  body: string;
  href: string;
  cta: string;
  /** Optional second button, opened in a new tab (used for "Get your pass on WhatsApp"). */
  secondary?: { href: string; label: string; hint: string };
}) {
  return (
    <Shell>
      <div className="flex flex-col items-center gap-3 py-4 text-center" role="status">
        <span className="flex size-12 items-center justify-center rounded-2xl bg-brand-purple text-brand-accent">
          <Icon className="size-6" aria-hidden />
        </span>
        <h1 className="text-xl font-bold text-brand-ink">{title}</h1>
        <p className="max-w-sm text-sm leading-relaxed text-brand-secondary">{body}</p>
        <Link href={href} className="mt-1 inline-flex min-h-11 items-center rounded-xl bg-brand-ink px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-ink/90">
          {cta}
        </Link>
        {secondary ? (
          <>
            <a
              href={secondary.href}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-brand-border bg-white px-5 py-2.5 text-sm font-semibold text-brand-ink hover:bg-brand-cloud"
            >
              <MessageCircle className="size-4 text-brand-accent" aria-hidden />
              {secondary.label}
            </a>
            <p className="max-w-xs text-xs leading-relaxed text-brand-secondary">{secondary.hint}</p>
          </>
        ) : null}
      </div>
    </Shell>
  );
}

export default async function PayPage({
  params,
  searchParams,
}: {
  params: Promise<{ reference: string }>;
  searchParams?: Promise<{ status?: string }>;
}) {
  await connection();
  const { reference } = await params;
  const returnStatus = (await searchParams)?.status ?? "";
  if (!/^CSC-ORD-[0-9A-Z]{8,32}$/.test(reference)) notFound();

  const admin = createAdminClient();
  const order = await read(admin.from("event_payment_orders").select("*").eq("order_reference", reference).maybeSingle());
  if (!order) notFound();

  const event = await read(admin
    .from("events")
    .select("title, slug, starts_at, ends_at, venue, location, status, cancelled_at")
    .eq("id", order.event_id)
    .maybeSingle());
  if (!event) notFound();
  const eventPath = `/events/${event.slug}`;

  if (order.status === "verified" || order.status === "reconciled") {
    return (
      <Notice
        icon={CheckCircle2}
        title={returnStatus === "paid" ? "Payment successful. You're in!" : "Payment already received"}
        body="This booking is confirmed. Your QR entry pass, receipt and invoice are on their way to your email. You can also view and download your event pass from your profile on this website."
        href="/profile/events"
        cta="View and download your pass"
      />
    );
  }
  // The money has arrived, but the ticket needs a person to look at it. Never ask for a second payment here.
  if (order.status === "needs_review") {
    return (
      <Notice
        icon={ShieldCheck}
        title="We have received your payment"
        body={`We are checking your booking, so please do not pay again. Our team has been told and will write to you by email. Your order number is ${order.order_reference}.`}
        href="/contact"
        cta="Contact us"
      />
    );
  }
  if (event.cancelled_at || event.status !== "published" || Date.parse(event.ends_at) <= nowMs()) {
    return (
      <Notice
        icon={CalendarDays}
        title={event.cancelled_at ? "This event was cancelled" : "Booking for this event has ended"}
        body={`${event.title} can no longer be booked, so please do not pay. If money has already left your account, contact us with your order number ${order.order_reference} and we will help.`}
        href="/events"
        cta="See upcoming events"
      />
    );
  }
  if (["failed", "expired", "cancelled"].includes(order.status) || new Date(order.expires_at).getTime() < nowMs()) {
    return (
      <Notice
        icon={Clock}
        title="This payment link has expired"
        body="You have not been charged. You can start a new booking in a minute from the event page, or send BOOK on WhatsApp."
        href={eventPath}
        cta="Book again"
      />
    );
  }
  if (await areEventPaymentsClosed(admin, order.event_id)) {
    return (
      <Notice
        icon={Clock}
        title="Payments for this event are closed"
        body="This event is no longer accepting payments, so please do not pay again. If money has already left your account, contact us with your booking reference and we will help."
        href={eventPath}
        cta="Back to the event"
      />
    );
  }
  if (!isCashfreeConfigured()) {
    return (
      <Notice
        icon={Clock}
        title="Payments are briefly unavailable"
        body="We can't open the secure payment page right now. Please try again in a few minutes. You have not been charged."
        href={eventPath}
        cta="Back to the event"
      />
    );
  }

  let paymentSessionId = order.cashfree_payment_session_id ?? null;
  if (!paymentSessionId) {
    try {
      const created = await ensureCashfreeCheckout(admin, order);
      paymentSessionId = created.paymentSessionId;
    } catch (err) {
      console.error("[pay] could not prepare checkout:", err instanceof Error ? err.message : err);
      return (
        <Notice
          icon={Clock}
          title="We couldn't open the payment window"
          body="Something went wrong while preparing your payment. You have not been charged. Please try again in a few minutes."
          href={eventPath}
          cta="Back to the event"
        />
      );
    }
  }

  const banner = RETURN_BANNERS[returnStatus] ?? null;
  const totalPaise = Number(order.amount_paise);
  const attendees = Math.max(1, Number(order.attendee_count) || 1);
  const perAttendeePaise = Math.round(totalPaise / attendees);
  const firstName = greetingName(order.full_name);
  const place = [event.venue, event.location].filter(Boolean).join(", ");
  const money = (paise: number) => `\u20B9${(paise / 100).toLocaleString("en-IN")}`;

  const facts: { icon: React.ElementType; label: string; value: string }[] = [
    { icon: CalendarDays, label: "Date", value: formatEventDate(event.starts_at) },
    { icon: Clock, label: "Time", value: `${formatEventTime(event.starts_at)} \u2013 ${formatEventTime(event.ends_at)} IST` },
    { icon: MapPin, label: "Location", value: place || "To be announced" },
    { icon: Ticket, label: "Admission", value: `Paid \u00B7 ${money(perAttendeePaise)} per attendee` },
  ];

  const note = notesWithoutPeople(order.dietary_accessibility_notes);
  const details: { label: string; value: string }[] = [
    { label: "Full name", value: order.full_name },
    ...(order.email ? [{ label: "Email", value: order.email }] : []),
    ...(order.whatsapp ? [{ label: "WhatsApp", value: order.whatsapp }] : []),
    ...(order.organization ? [{ label: "Startup / company", value: order.organization }] : []),
    ...(order.role ? [{ label: "Role", value: prettyRole(order.role) }] : []),
    { label: "Attendees", value: String(attendees) },
    ...(order.additional_attendee_names?.trim() ? [{ label: "Additional attendees", value: order.additional_attendee_names.trim().split(/\n+/).join(", ") }] : []),
    ...(note ? [{ label: "Building / looking for", value: note }] : []),
  ];

  return (
    <Shell>
      <div>
        <p className="text-sm font-semibold text-brand-accent">Hi {firstName},</p>
        <h1 className="mt-1 text-2xl font-bold leading-tight text-brand-ink">Review your booking</h1>
        <p className="mt-1 text-sm text-brand-secondary">Check the details below, then continue to the secure payment.</p>
      </div>

      <div className="rounded-2xl bg-brand-cloud p-4 ring-1 ring-brand-border sm:p-5">
        <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-brand-muted">
          <Ticket className="size-4 text-brand-accent" aria-hidden /> Event pass
        </p>
        <h2 className="mt-1.5 text-lg font-bold leading-snug text-brand-ink">{event.title}</h2>
        <dl className="mt-4 grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
          {facts.map((fact) => (
            <div key={fact.label} className="flex min-h-[4.5rem] items-start gap-3 rounded-2xl bg-brand-white p-4 ring-1 ring-brand-border">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-brand-cloud">
                <fact.icon className="size-4.5 text-brand-accent" aria-hidden />
              </span>
              <div className="flex min-w-0 flex-col gap-0.5">
                <dt className="text-xs font-medium uppercase tracking-wide text-brand-muted">{fact.label}</dt>
                <dd className="text-sm font-semibold leading-snug text-brand-ink sm:text-base">{fact.value}</dd>
              </div>
            </div>
          ))}
        </dl>
      </div>

      <section aria-labelledby="your-details" className="rounded-2xl bg-brand-white ring-1 ring-brand-border">
        <h2 id="your-details" className="border-b border-brand-border px-4 py-3 text-sm font-bold text-brand-ink sm:px-5">Your details</h2>
        <dl className="divide-y divide-brand-border">
          {details.map((row) => (
            <div key={row.label} className="grid gap-0.5 px-4 py-3 sm:grid-cols-[11rem_1fr] sm:gap-4 sm:px-5">
              <dt className="text-xs font-medium uppercase tracking-wide text-brand-muted sm:pt-0.5">{row.label}</dt>
              <dd className="text-sm font-medium leading-snug text-brand-ink break-words">{row.value}</dd>
            </div>
          ))}
        </dl>
      </section>

      {banner ? (
        <p
          role="status"
          className={`rounded-xl px-4 py-3 text-sm leading-relaxed ring-1 ${banner.tone === "warn" ? "bg-amber-50 text-amber-900 ring-amber-200" : "bg-brand-cloud text-brand-secondary ring-brand-border"}`}
        >
          {banner.text}
        </p>
      ) : null}

      <div className="flex items-end justify-between gap-4 rounded-2xl bg-brand-ink px-5 py-4 text-white">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-white/70">Total payable</p>
          <p className="mt-0.5 text-xs text-white/70">
            {attendees} {attendees === 1 ? "attendee" : "attendees"} × {money(perAttendeePaise)} per attendee
          </p>
        </div>
        <p className="text-3xl font-extrabold tracking-tight">{money(totalPaise)}</p>
      </div>

      {returnStatus === "processing" || returnStatus === "review" ? null : (
      <PayPageClient
          totalRupees={totalPaise / 100}
          description={event.title}
          checkout={{
            paymentSessionId,
            mode: getCashfreeMode(),
            orderReference: order.order_reference,
          }}
        />
      )}

      <ul className="space-y-1.5 text-xs text-brand-secondary">
        <li className="flex items-center gap-2"><ShieldCheck className="size-4 shrink-0 text-brand-accent" aria-hidden />UPI, cards, netbanking and wallets accepted</li>
        <li className="flex items-center gap-2"><ShieldCheck className="size-4 shrink-0 text-brand-accent" aria-hidden />Your entry pass and receipt are emailed once payment is confirmed</li>
      </ul>
    </Shell>
  );
}
