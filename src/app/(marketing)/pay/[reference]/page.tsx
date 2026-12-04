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
  attendee_count: number;
  amount_paise: number | string;
  status: string;
  expires_at: string;
  payment_gateway?: string | null;
  razorpay_order_id?: string | null;
};

const rupees = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN")}`;
const when = (iso: string) =>
  new Intl.DateTimeFormat("en-IN", { dateStyle: "full", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(new Date(iso)) + " IST";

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
    .select("title, slug, starts_at, venue, location")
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
  const firstName = order.full_name.trim().split(/\s+/)[0] || "there";
  const place = [event.venue, event.location].filter(Boolean).join(", ");

  return (
    <Shell>
      <div>
        <p className="text-sm font-semibold text-brand-accent">Hi {firstName},</p>
        <h1 className="mt-1 text-2xl font-bold leading-tight text-brand-ink">Complete your booking</h1>
        <p className="mt-1 text-sm text-brand-secondary">One secure payment and your entry pass is on its way.</p>
      </div>

      <div className="rounded-2xl bg-brand-cloud p-4 ring-1 ring-brand-border">
        <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-brand-muted">
          <Ticket className="size-4 text-brand-accent" aria-hidden /> Event pass
        </p>
        <h2 className="mt-1.5 text-lg font-bold leading-snug text-brand-ink">{event.title}</h2>
        <ul className="mt-3 space-y-2 text-sm text-brand-secondary">
          <li className="flex items-start gap-2"><CalendarDays className="mt-0.5 size-4 shrink-0 text-brand-accent" aria-hidden />{when(event.starts_at)}</li>
          {place ? <li className="flex items-start gap-2"><MapPin className="mt-0.5 size-4 shrink-0 text-brand-accent" aria-hidden />{place}</li> : null}
        </ul>
        <div className="mt-4 flex items-end justify-between border-t border-brand-border pt-3">
          <span className="text-sm text-brand-secondary">
            Total payable{order.attendee_count > 1 ? ` · ${order.attendee_count} attendees` : ""}
          </span>
          <span className="text-2xl font-extrabold tracking-tight text-brand-ink">{rupees(totalPaise)}</span>
        </div>
      </div>

      <PayPageClient
        order={{ orderReference: order.order_reference, totalRupees: totalPaise / 100, attendeeCount: order.attendee_count }}
        razorpay={{ keyId: getRazorpayKeyId(), orderId: razorpayOrderId, amount: totalPaise, currency: "INR" }}
        eventTitle={event.title}
        attendeeName={firstName}
        eventPath={eventPath}
      />

      <ul className="space-y-1.5 text-xs text-brand-secondary">
        <li className="flex items-center gap-2"><ShieldCheck className="size-4 text-brand-accent" aria-hidden />UPI, cards, netbanking and wallets accepted</li>
        <li className="flex items-center gap-2"><ShieldCheck className="size-4 text-brand-accent" aria-hidden />Your entry pass and receipt are emailed once payment is confirmed</li>
        <li className="flex items-center gap-2"><ShieldCheck className="size-4 text-brand-accent" aria-hidden />Reference <span className="font-mono font-semibold text-brand-ink">{order.order_reference}</span></li>
      </ul>
    </Shell>
  );
}
