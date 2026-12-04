import { formatEventTime } from "@/lib/format";
import type { EventRecord } from "@/types";

/**
 * Wording for the registration form and the "already registered" notices.
 * One place, so an in-person event never talks about Google Meet and a paid event never
 * shows a personal payee. Plain data, no JSX, so it is easy to test.
 */

export interface RegistrationCopyInput {
  event: Pick<EventRecord, "format" | "startsAt" | "endsAt" | "pricePerAttendee" | "admission" | "timeTba" | "venue" | "summary">;
  /** True when the event is paid and checkout runs on the platform checkout. */
  platformCheckout: boolean;
}

export interface RegistrationCopy {
  title: string;
  items: { label: string; text: string }[];
}

export function isOnlineEvent(event: Pick<EventRecord, "format">): boolean {
  return event.format === "online";
}

/** Short line shown near the submit button and after registering. Never mentions an online meeting for an in-person event. */
export function checkInNotice(event: Pick<EventRecord, "format" | "startsAt" | "timeTba">): string {
  if (isOnlineEvent(event)) {
    if (event.timeTba) return "Google Meet check-in opens one hour before the session starts. The exact time will be announced.";
    const opens = new Date(Date.parse(event.startsAt) - 60 * 60 * 1000).toISOString();
    return `Google Meet check-in opens one hour before the session starts, at ${formatEventTime(opens)} IST.`;
  }
  if (event.format === "hybrid") {
    return "Show your QR pass at the entrance desk if you attend in person. Online attendees receive a Google Meet link by email.";
  }
  return "This is an in-person event. Please arrive about 10 minutes early and show your QR pass at the entrance desk for check-in.";
}

export function registrationCopy({ event, platformCheckout }: RegistrationCopyInput): RegistrationCopy {
  const free = event.admission === "free" || (event.pricePerAttendee ?? 0) <= 0;
  const online = isOnlineEvent(event);
  const passLine = online
    ? "Your individual QR pass and Google Meet check-in link are emailed to you, and a confirmation is sent to your WhatsApp number."
    : "Your individual QR entry pass is emailed to you, and a confirmation is sent to your WhatsApp number.";

  if (free) {
    return {
      title: "Registration & Pass Delivery",
      items: [
        { label: "Admission", text: "Free for approved attendees and community members." },
        { label: "Pass delivery", text: passLine },
        { label: "Check-in", text: checkInNotice(event) },
      ],
    };
  }

  const fee = event.pricePerAttendee ?? 0;
  const feeText = `₹${Number.isInteger(fee) ? fee : fee.toFixed(2)} per attendee.`;
  return {
    title: "Payment & Pass Delivery",
    items: [
      { label: "Registration fee", text: feeText },
      platformCheckout
        ? {
            label: "Secure payment",
            text: "Pay online through the CSC Circle Logic Intelligence Technologies Platform Checkout using UPI, cards, netbanking or wallets. Your registration is confirmed automatically once the payment is verified.",
          }
        : {
            label: "Secure payment",
            text: "Pay by UPI. The payee name and QR code are shown at checkout, and your registration is confirmed once the payment is verified.",
          },
      { label: "Pass & receipt", text: `${passLine} Your payment receipt is emailed as well.` },
      { label: "Check-in", text: checkInNotice(event) },
    ],
  };
}
