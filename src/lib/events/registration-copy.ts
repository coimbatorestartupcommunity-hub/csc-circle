import { formatEventTime } from "@/lib/format";
import type { EventRecord } from "@/types";

/**
 * Wording for the registration form and the "already registered" notices.
 * One place, so an in-person event never talks about Google Meet and a free event never talks about a payment.
 * Plain data, no JSX, so it is easy to test.
 */

export interface RegistrationCopy {
  title: string;
  items: { label: string; text: string }[];
}

export type RegisteredState = "pass" | "pending" | "payment_review";

/** What the event page asks the server before it shows the form. */
export interface RegistrationStatusAnswer {
  ok: true;
  /** Free seats, or null when the event has no limit. */
  seatsLeft: number | null;
  signedIn: boolean;
  /** The address the pass is sent to. Null when nobody is signed in, or the account has no email address yet. */
  email: string | null;
  registered: { state: RegisteredState; passHref?: string } | null;
}

type Priced = Pick<EventRecord, "admission" | "pricePerAttendee">;

export function isOnlineEvent(event: Pick<EventRecord, "format">): boolean {
  return event.format === "online";
}

export function isPaidEvent(event: Priced): boolean {
  return event.admission === "paid";
}

/** "₹799" or "₹99.50" */
export function priceText(event: Priced): string {
  const price = event.pricePerAttendee ?? 0;
  return `₹${Number.isInteger(price) ? price.toLocaleString("en-IN") : price.toFixed(2)}`;
}

/** Short line shown near the submit button and after registering. Never mentions an online meeting for an in-person event. */
export function checkInNotice(event: Pick<EventRecord, "format" | "startsAt" | "timeTba">): string {
  if (isOnlineEvent(event)) {
    if (event.timeTba) return "Google Meet check-in opens one hour before the session starts. The exact time will be announced.";
    const opens = new Date(Date.parse(event.startsAt) - 60 * 60 * 1000).toISOString();
    return `Google Meet check-in opens one hour before the session starts, at ${formatEventTime(opens)} IST.`;
  }
  if (event.format === "hybrid") {
    return "Show your QR pass at the entrance desk if you attend in person. To attend online, check in with the same pass from one hour before the start.";
  }
  return "This is an in-person event. Please arrive about 10 minutes early and show your QR pass at the entrance desk for check-in.";
}

/** The heading above the form. */
export function registrationHeading(event: Priced & Pick<EventRecord, "format">): { title: string; text: string } {
  const pass = isOnlineEvent(event) ? "Your QR pass for the online check-in" : "Your QR entry pass";
  return isPaidEvent(event)
    ? { title: "Book Your Ticket", text: `Pay securely online. ${pass} is emailed as soon as the payment is confirmed.` }
    : { title: "Register for Your Spot · Free Admission", text: `Your place is confirmed at once. ${pass} is emailed to you.` };
}

/** For somebody who opens the event page again after registering. */
export function registeredNotice(state: RegisteredState): { title: string; text: string } {
  if (state === "pass") return { title: "You are registered for this event", text: "Your entry pass is ready. You can view and download it any time." };
  if (state === "payment_review") return { title: "We have received your payment", text: "Our team is checking it and will write to you by email. Please do not pay again." };
  return { title: "Your registration is waiting for confirmation", text: "Our team will confirm it. Your entry pass is emailed to you as soon as that is done." };
}

export function registrationCopy(event: Pick<EventRecord, "format" | "startsAt" | "pricePerAttendee" | "admission" | "timeTba">): RegistrationCopy {
  const passLine = isOnlineEvent(event)
    ? "Your individual QR pass for the Google Meet check-in is emailed to you, and a confirmation is sent to your WhatsApp number."
    : "Your individual QR entry pass is emailed to you, and a confirmation is sent to your WhatsApp number.";

  if (!isPaidEvent(event)) {
    return {
      title: "Registration & Pass Delivery",
      items: [
        { label: "Admission", text: "Free for community members and guests." },
        { label: "Pass delivery", text: passLine },
        { label: "Check-in", text: checkInNotice(event) },
      ],
    };
  }

  return {
    title: "Payment & Pass Delivery",
    items: [
      { label: "Registration fee", text: `${priceText(event)} per attendee.` },
      {
        label: "Secure payment",
        text: "Pay online through our secure checkout using UPI, cards, netbanking or wallets. Your registration is confirmed automatically once the payment is verified.",
      },
      { label: "Pass & receipt", text: `${passLine} Your payment receipt is emailed as well.` },
      { label: "Check-in", text: checkInNotice(event) },
    ],
  };
}
