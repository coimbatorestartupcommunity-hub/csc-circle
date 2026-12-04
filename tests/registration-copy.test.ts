import { describe, expect, it } from "vitest";
import { checkInNotice, registrationCopy } from "../src/lib/events/registration-copy";

const base = {
  startsAt: "2026-12-19T10:30:00+00:00",
  endsAt: "2026-12-19T13:30:00+00:00",
  admission: "paid" as const,
  pricePerAttendee: 799,
};
const text = (c: ReturnType<typeof registrationCopy>) => [c.title, ...c.items.map((i) => `${i.label}: ${i.text}`)].join("\n");

describe("registration copy", () => {
  it("never mentions Google Meet for an in-person event", () => {
    const copy = registrationCopy({ event: { ...base, format: "offline" }, platformCheckout: true });
    expect(text(copy)).not.toMatch(/google meet|online meeting/i);
    expect(checkInNotice({ format: "offline", startsAt: base.startsAt })).toMatch(/in-person.*10 minutes early.*entrance/i);
  });

  it("describes the platform checkout, fee, pass, receipt and WhatsApp for the paid event", () => {
    const t = text(registrationCopy({ event: { ...base, format: "offline" }, platformCheckout: true }));
    expect(t).toContain("₹799 per attendee");
    expect(t).toContain("CSC Circle Logic Intelligence Technologies Platform Checkout");
    expect(t).toMatch(/QR entry pass is emailed/);
    expect(t).toMatch(/WhatsApp/);
    expect(t).toMatch(/receipt/);
  });

  it("never exposes a personal payee or UPI id", () => {
    for (const platformCheckout of [true, false]) {
      const t = text(registrationCopy({ event: { ...base, format: "offline" }, platformCheckout }));
      expect(t).not.toMatch(/@upi|@okaxis|@ybl|@paytm|payee\s*:/i);
    }
  });

  it("computes the Google Meet unlock time from the session start for online events", () => {
    // Starts 10:30 UTC = 4:00 PM IST, so check-in opens at 3:00 PM IST.
    expect(checkInNotice({ format: "online", startsAt: base.startsAt })).toContain("3:00 pm IST");
    expect(checkInNotice({ format: "online", startsAt: base.startsAt, timeTba: true })).toMatch(/will be announced/);
  });

  it("uses a free-admission heading for free events", () => {
    const copy = registrationCopy({ event: { ...base, admission: "free", pricePerAttendee: 0, format: "offline" }, platformCheckout: false });
    expect(copy.title).toBe("Registration & Pass Delivery");
    expect(text(copy)).toContain("Free");
  });
});
