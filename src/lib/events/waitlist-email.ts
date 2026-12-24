import "server-only";
import { emailConfiguration } from "@/lib/notifications/config";
import { htmlDetails } from "@/lib/notifications/templates";
import { renderMerakiEditorialEmail } from "@/lib/notifications/template-meraki";

export interface WaitlistSeat {
  eventTitle: string;
  name: string;
  email: string;
  when: string;
  where: string;
  /** For example "₹799", or empty for a free event. */
  price: string;
  link: string;
  /** When the link stops working, in Indian time. */
  expires: string;
}

/** The email that offers a free seat to someone on the waitlist, with a personal payment link. */
export function waitlistSeatMessage(seat: WaitlistSeat) {
  const config = emailConfiguration();
  const fee = seat.price ? `${seat.price} per person` : "";
  const complete = seat.price ? "your registration and payment" : "your registration";
  const passSent = seat.price ? "as soon as the payment is confirmed" : "as soon as you have registered";
  const details: Array<[string, string]> = [
    ["Event", seat.eventTitle],
    ["Date and time", seat.when],
    ["Venue", seat.where],
    ["Entry fee", fee],
    ["Link works until", `${seat.expires} IST`],
  ];

  return {
    subject: `Your seat is available: ${seat.eventTitle.slice(0, 120)}`,
    html: renderMerakiEditorialEmail({
      base: config.base,
      support: config.support,
      badgeText: "YOUR SEAT IS AVAILABLE ✦",
      headline: "Your Seat Is Available",
      headlineItalic: seat.eventTitle,
      greeting: `Hello ${seat.name},`,
      body: `Good news! A seat is now available for you from the waitlist. Please complete ${complete} to confirm it.\n\nSign in with this email address (${seat.email}) when you register. The link is only for you. Your QR entry pass is emailed to you ${passSent}.`,
      htmlDetailsContent: htmlDetails(details.filter(([, value]) => value)),
      buttonText: seat.price ? "Complete Registration & Pay" : "Complete Registration",
      buttonUrl: seat.link,
      thumbtackNote: `Your seat is confirmed only after ${seat.price ? "the payment" : "you have registered"}. Please complete it before the link expires.`,
    }),
    text: [
      `Hello ${seat.name},`,
      "",
      `Good news! A seat is now available for ${seat.eventTitle}, and you can confirm it from the waitlist.`,
      "",
      `Date and time: ${seat.when}`,
      seat.where ? `Venue: ${seat.where}` : null,
      fee ? `Entry fee: ${fee}` : null,
      "",
      `Complete ${complete} here: ${seat.link}`,
      "",
      `Please sign in with this email address (${seat.email}) when you register. This link is only for you and works until ${seat.expires} IST.`,
      `Your QR entry pass will be emailed to you ${passSent}.`,
      "",
      `Questions? Reply to this email or write to ${config.support}.`,
      "",
      "Coimbatore Startup Community",
    ].filter((line) => line !== null).join("\n"),
  };
}
