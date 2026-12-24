import { z } from "zod";
import { emailField, whatsappField } from "@/lib/validations/fields";

/** The rules of the event registration form. The form, the free registration and the paid order all use the same ones. */

export const registrationRoles = [
  "Startup Founder / Co-Founder", "Entrepreneur / Business Owner", "Working Professional",
  "Student", "Freelancer / Creator", "Aspiring Entrepreneur", "Other",
] as const;
export const registrationReferrals = ["Instagram", "WhatsApp", "LinkedIn", "Friends / Referral", "CSC Community", "Other"] as const;

export const attendeeSchema = z.object({
  fullName: z.string().trim().min(2, "Please enter the full name (at least 2 characters).").max(100, "The name must be under 100 characters."),
  email: emailField,
  whatsapp: whatsappField,
  organization: z.string().trim().min(2, "Please enter the startup, company or college name.").max(120, "The name must be under 120 characters."),
  role: z.enum(registrationRoles, { message: "Please select a role from the list." }),
});

const fields = attendeeSchema.extend({
  attendeeCount: z.coerce.number().int().min(1, "At least one attendee is required.").max(10, "One person can book up to 10 seats."),
  additionalAttendees: z.array(attendeeSchema).max(9).optional(),
  referralSource: z.enum(registrationReferrals).or(z.literal("")).optional(),
  notes: z.string().trim().max(1000, "Please keep this under 1,000 characters.").optional(),
  consentContact: z.boolean(),
  consentTerms: z.literal(true, { message: "Please confirm the details and the terms to continue." }),
});

type Fields = z.output<typeof fields>;

/** One person per seat, and every name only once, because each name gets its own entry pass. */
function onePersonPerSeat(value: Fields, ctx: z.RefinementCtx) {
  const others = value.additionalAttendees ?? [];
  if (others.length !== value.attendeeCount - 1) {
    ctx.addIssue({ code: "custom", path: ["attendeeCount"], message: `Please give the details of all ${value.attendeeCount} attendees.` });
    return;
  }
  const seen = new Set([value.fullName.toLocaleLowerCase("en-IN")]);
  others.forEach((person, index) => {
    const name = person.fullName.toLocaleLowerCase("en-IN");
    if (seen.has(name)) ctx.addIssue({ code: "custom", path: ["additionalAttendees", index, "fullName"], message: "This name is already on the booking. Every attendee needs their own name." });
    seen.add(name);
  });
}

export const registrationFormSchema = fields.superRefine(onePersonPerSeat);
export type RegistrationInput = z.input<typeof registrationFormSchema>;

/** What the browser sends to the server. */
export const registrationRequestSchema = fields
  .extend({ eventId: z.uuid("Event not found."), waitlistInviteToken: z.string().min(32).max(128).optional() })
  .superRefine(onePersonPerSeat);
export type RegistrationRequest = z.output<typeof registrationRequestSchema>;

export function parseAdditionalAttendeeNames(value: string | undefined) {
  return (value ?? "").split(/[\r\n;]/).map((name) => name.trim()).filter(Boolean);
}
