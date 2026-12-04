import { describe, expect, it } from "vitest";
import { detectBookingIntent, mentionsFeaturedEvent, parseGuestDetails } from "../src/lib/services/whatsapp-booking-intent";

describe("detectBookingIntent", () => {
  it.each([
    "I want to register for the women's networking event",
    "Please book a ticket for me",
    "register me for the rotaract meetup",
    "how do I register?",
    "can I reserve a seat",
    "sign up for the event",
    "ticket venum",
    "event ku register pannanum",
    "book panna",
  ])("treats %j as a booking request", (text) => {
    expect(detectBookingIntent(text)).toBe(true);
  });

  it.each([
    "What is the ticket price?",
    "When is the women entrepreneurs event?",
    "Where is the venue",
    "Is food included in the event",
    "hello",
    "who is the CEO",
    "",
  ])("does not treat %j as a booking request", (text) => {
    expect(detectBookingIntent(text)).toBe(false);
  });

  it("does not treat very long messages as bookings", () => {
    expect(detectBookingIntent("register " + "x".repeat(400))).toBe(false);
  });
});

describe("mentionsFeaturedEvent", () => {
  it("recognises the women's networking event", () => {
    expect(mentionsFeaturedEvent("register me for the women networking meet")).toBe(true);
    expect(mentionsFeaturedEvent("She Builds event")).toBe(true);
    expect(mentionsFeaturedEvent("book a hackathon seat")).toBe(false);
  });
});

describe("parseGuestDetails", () => {
  it("parses name and email in either order and with separators", () => {
    expect(parseGuestDetails("Priya Sharma, priya@example.com")).toEqual({ name: "Priya Sharma", email: "priya@example.com" });
    expect(parseGuestDetails("priya@example.com Priya Sharma")).toEqual({ name: "Priya Sharma", email: "priya@example.com" });
    expect(parseGuestDetails("name: Priya Sharma email: PRIYA@Example.com")).toEqual({ name: "Priya Sharma", email: "priya@example.com" });
  });

  it("rejects missing, malformed or implausible details", () => {
    expect(parseGuestDetails("")).toBeNull();
    expect(parseGuestDetails("Priya Sharma")).toBeNull();
    expect(parseGuestDetails("priya@example.com")).toBeNull();
    expect(parseGuestDetails("Priya Sharma priya@example")).toBeNull();
    expect(parseGuestDetails("12345 priya@example.com")).toBeNull();
  });
});
