import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { CalendarDays, CheckCircle2, Clock, Lock, MapPin, ShieldCheck, Ticket } from "lucide-react";
import { Container } from "@/components/common/container";
import { BrandLogo } from "@/components/layout/brand-logo";
import { PayPageClient } from "@/components/payments/pay-page-client";
import { createAdminClient } from "@/lib/supabase/admin";
import { attachRazorpayOrder } from "@/lib/payments/razorpay-orders";
import { getRazorpayKeyId, isRazorpayConfigured } from "@/lib/payments/razorpay";
import { nowMs } from "@/lib/time";
import { formatEventDate, formatEventTime } from "@/lib/format";
import { maskEmail, maskPhone, prettyRole } from "@/lib/payments/mask";

export const metadata: Metadata = {
  title: "Secure Payment · CSC Circle",
  robots: { index: false, follow: false },
};

export const instant = false;

type PayOrder = {
  id: string;
  order_reference: string;
  event_id: string;
  full_name: string;
  email?: string | null;
  whatsapp?: string | null;
  organization?: string | null;
  role?: string | null;
  additional_attendee_names?: string | null;
  dietary_accessibility_notes?: string | null;
  attendee_count: number;
  amount_paise: number | string;
  status: string;
  expires_at: string;
  payment_gateway?: string | null;
  razorpay_order_id?: string | null;
};


function Shell({ children }: { children: React.ReactNode }) {
  return (
    <section className="bg-brand-cloud py-10 sm:py-16">
      <Container className="max-w-xl">
        <div className="overflow-hidden rounded-3xl bg-brand-white shadow-sm ring-1 ring-brand-border">
          <div className="flex items-center justify-between border-b border-brand-border bg-brand-cloud px-5 py-3.5 sm:px-7">
            <BrandLogo showWordmark href={null} markSize={30} priority={false} />
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-secondary">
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

function Notice({ icon: Icon, title, body, href, cta }: { icon: React.ElementType; title: string; body: string; href: string; cta: string }) {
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
      </div>
    </Shell>
  );
}

export default async function PayPage({ params }: { params: Promise<{ reference: string }> }) {
  await connection();
  const { reference } = await params;
  if (!/^CSC-ORD-[0-9A-Z]{8,32}$/.test(reference)) notFound();

  const admin = createAdminClient();
  const { data } = await admin.from("event_payment_orders").select("*").eq("order_reference", reference).maybeSingle();
  const order = data as unknown as PayOrder | null;
  if (!order || order.payment_gateway !== "razorpay") notFound();

  const { data: event } = await admin
    .from("events")
    .select("title, slug, starts_at, ends_at, venue, location")
    .eq("id", order.event_id)
    .maybeSingle();
  if (!event) notFound();
  const eventPath = `/events/${event.slug}`;

  if (order.status === "verified" || order.status === "reconciled") {
    return (
      <Notice
        icon={CheckCircle2}
        title="Payment already received"
        body="This booking is confirmed. Your QR entry pass and receipt were sent to your email address."
        href={eventPath}
        cta="View event details"
      />
    );
  }
  if (["failed", "expired", "cancelled"].includes(order.status) || new Date(order.expires_at).getTime() < nowMs()) {
    return (
      <Notice
        icon={Clock}
        title="This payment link has expired"
        body="Payment links stay valid for 24 hours. You can start a new booking in a minute from the event page, or send BOOK on WhatsApp."
        href={eventPath}
        cta="Book again"
      />
    );
  }
  if (!isRazorpayConfigured()) {
    return (
      <Notice
        icon={Clock}
        title="Payments are briefly unavailable"
        body="We can't open the secure payment window right now. Please try again in a few minutes. You have not been charged."
        href={eventPath}
        cta="Back to the event"
      />
    );
  }

  let razorpayOrderId = order.razorpay_order_id ?? null;
  if (!razorpayOrderId) {
    try {
      const created = await attachRazorpayOrder(admin, order as never);
      razorpayOrderId = created.id;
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

  const totalPaise = Number(order.amount_paise);
  const attendees = Math.max(1, Number(order.attendee_count) || 1);
  const perAttendeePaise = Math.round(totalPaise / attendees);
  const firstName = order.full_name.trim().split(/\s+/)[0] || "there";
  const place = [event.venue, event.location].filter(Boolean).join(", ");
  const money = (paise: number) => `\u20B9${(paise / 100).toLocaleString("en-IN")}`;

  const facts: { icon: React.ElementType; label: string; value: string }[] = [
    { icon: CalendarDays, label: "Date", value: formatEventDate(event.starts_at) },
    { icon: Clock, label: "Time", value: `${formatEventTime(event.starts_at)} \u2013 ${formatEventTime(event.ends_at)} IST` },
    { icon: MapPin, label: "Location", value: place || "To be announced" },
    { icon: Ticket, label: "Admission", value: `Paid \u00B7 ${money(perAttendeePaise)} per attendee` },
  ];

  // Contact details are masked: this link can be forwarded, so it never shows the full email or number.
  const details: { label: string; value: string }[] = [
    { label: "Full name", value: order.full_name },
    ...(order.email ? [{ label: "Email", value: maskEmail(order.email) }] : []),
    ...(order.whatsapp ? [{ label: "WhatsApp", value: maskPhone(order.whatsapp) }] : []),
    ...(order.organization ? [{ label: "Startup / company", value: order.organization }] : []),
    ...(order.role ? [{ label: "Role", value: prettyRole(order.role) }] : []),
    { label: "Attendees", value: String(attendees) },
    ...(order.additional_attendee_names?.trim() ? [{ label: "Additional attendees", value: order.additional_attendee_names.trim().split(/\n+/).join(", ") }] : []),
    ...(order.dietary_accessibility_notes?.trim() ? [{ label: "Building / looking for", value: order.dietary_accessibility_notes.trim() }] : []),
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

      <div className="flex items-end justify-between gap-4 rounded-2xl bg-brand-ink px-5 py-4 text-white">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-white/70">Total payable</p>
          <p className="mt-0.5 text-xs text-white/70">
            {attendees} {attendees === 1 ? "attendee" : "attendees"} \u00D7 {money(perAttendeePaise)}
          </p>
        </div>
        <p className="text-3xl font-extrabold tracking-tight">{money(totalPaise)}</p>
      </div>

      <PayPageClient
        order={{ orderReference: order.order_reference, totalRupees: totalPaise / 100, attendeeCount: attendees }}
        razorpay={{ keyId: getRazorpayKeyId(), orderId: razorpayOrderId, amount: totalPaise, currency: "INR" }}
        eventTitle={event.title}
        attendeeName={firstName}
        eventPath={eventPath}
      />

      <ul className="space-y-1.5 text-xs text-brand-secondary">
        <li className="flex items-center gap-2"><ShieldCheck className="size-4 shrink-0 text-brand-accent" aria-hidden />UPI, cards, netbanking and wallets accepted</li>
        <li className="flex items-center gap-2"><ShieldCheck className="size-4 shrink-0 text-brand-accent" aria-hidden />Your entry pass and receipt are emailed once payment is confirmed</li>
      </ul>
    </Shell>
  );
}
