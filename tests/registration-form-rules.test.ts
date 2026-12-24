import { describe, expect, it } from "vitest";
import { passKeyFromText } from "@/lib/events/pass-text";
import { checkInNotice, priceText, registeredNotice, registrationCopy, registrationHeading } from "@/lib/events/registration-copy";
import { consultationSchema } from "@/lib/validations/forms";
import { registrationFormSchema, registrationRequestSchema } from "@/lib/validations/registration";

const person = { fullName: "Priya Sharma", email: " Priya@Example.test ", whatsapp: "+91 (98765) 43210", organization: "Sharma Labs", role: "Student" as const };
const valid = { ...person, attendeeCount: 1, consentContact: true, consentTerms: true as const, referralSource: "" as const, notes: "" };
const problems = (value: unknown) => {
  const result = registrationFormSchema.safeParse(value);
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join("."));
};

describe("the registration form", () => {
  it("accepts what people really type, and tidies the email address", () => {
    const result = registrationFormSchema.safeParse(valid);
    expect(result.success && result.data.email).toBe("priya@example.test");
  });

  it("marks exactly the field that is wrong", () => {
    expect(problems({ ...valid, fullName: "P" })).toEqual(["fullName"]);
    expect(problems({ ...valid, email: "priya@" })).toEqual(["email"]);
    expect(problems({ ...valid, whatsapp: "12345" })).toEqual(["whatsapp"]);
    expect(problems({ ...valid, whatsapp: "9((((((((((" })).toEqual(["whatsapp"]);
    expect(problems({ ...valid, role: "" })).toEqual(["role"]);
    expect(problems({ ...valid, consentTerms: false })).toEqual(["consentTerms"]);
    expect(problems({ ...valid, consentContact: false })).toEqual([]);
  });

  it("wants the details of every person on the booking, each with an own name", () => {
    const arun = { ...person, fullName: "Arun Kumar", email: "arun@example.test" };
    expect(problems({ ...valid, attendeeCount: 2, additionalAttendees: [arun] })).toEqual([]);
    expect(problems({ ...valid, attendeeCount: 3, additionalAttendees: [arun] })).toEqual(["attendeeCount"]);
    expect(problems({ ...valid, attendeeCount: 2, additionalAttendees: [{ ...arun, email: "" }] })).toEqual(["additionalAttendees.0.email"]);
    expect(problems({ ...valid, attendeeCount: 2, additionalAttendees: [{ ...arun, fullName: "PRIYA SHARMA" }] })).toEqual(["additionalAttendees.0.fullName"]);
  });

  it("is checked with the same rules on the server", () => {
    const eventId = "948bfc48-c627-4b06-a665-5c2cd8226505";
    expect(registrationRequestSchema.safeParse({ ...valid, eventId }).success).toBe(true);
    expect(registrationRequestSchema.safeParse({ ...valid, eventId: "x" }).success).toBe(false);
    expect(registrationRequestSchema.safeParse({ ...valid, eventId, attendeeCount: 2 }).success).toBe(false);
  });
});

describe("the consultation form", () => {
  const request = { fullName: "Priya Sharma", startup: "Sharma Labs", whatsapp: "98765 43210", email: "priya@example.test", challenge: "How do I find my first customers?", consent: true };
  it("can be sent with exactly the fields it shows", () => {
    expect(consultationSchema.safeParse(request).success).toBe(true);
    expect(consultationSchema.safeParse({ ...request, consent: false }).success).toBe(false);
    expect(consultationSchema.safeParse({ ...request, challenge: "Too short" }).success).toBe(false);
  });
});

describe("the texts around a registration", () => {
  const event = { admission: "paid", pricePerAttendee: 1499, format: "offline", startsAt: "2027-02-10T18:00:00+05:30" } as const;
  const everything = (value: Parameters<typeof registrationCopy>[0]) => JSON.stringify([registrationCopy(value), registrationHeading(value), checkInNotice(value)]);

  it("never mention an online meeting for an event at a venue, or a payment for a free one", () => {
    expect(everything(event)).not.toMatch(/google meet|online attendees|meeting/i);
    expect(everything({ ...event, admission: "free", pricePerAttendee: undefined })).not.toMatch(/pay|₹|receipt|fee/i);
    expect(everything({ ...event, admission: "free", format: "online" })).toMatch(/Google Meet/);
  });

  it("show the price and the real check-in time", () => {
    expect(priceText(event)).toBe("₹1,499");
    expect(priceText({ admission: "paid", pricePerAttendee: 99.5 })).toBe("₹99.50");
    expect(checkInNotice({ ...event, format: "online" })).toMatch(/at 5:00\s?pm IST/i);
  });

  it("tell somebody whose payment is being checked not to pay again", () => {
    expect(registeredNotice("payment_review").text).toMatch(/do not pay again/i);
    expect(registeredNotice("pass").title).toBe("You are registered for this event");
  });
});

describe("what can be shown at the online check-in", () => {
  const token = "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90";
  it.each([
    [token, { by: "pass_token", value: token }],
    [JSON.stringify({ t: "csc.eventpass", v: 1, ref: token }), { by: "pass_token", value: token }],
    [`https://csc.example/events/google-meet/check-in?token=${token}`, { by: "pass_token", value: token }],
    [`https://csc.example/events/meet-access/${token}`, { by: "pass_token", value: token }],
    [" csc-evt-c012f5f0d87f4466a9d6609360e7873e ", { by: "reference", value: "CSC-EVT-C012F5F0D87F4466A9D6609360E7873E" }],
    ["Priya@Example.test", { by: "source_email", value: "priya@example.test" }],
  ])("%s", (text, key) => expect(passKeyFromText(text)).toEqual(key));

  it.each(["", "12345", "https://example.com/something", "{broken", "{}", null, 5, "x".repeat(5000)])("nothing else: %s", (text) => {
    expect(passKeyFromText(text)).toBeNull();
  });
});
