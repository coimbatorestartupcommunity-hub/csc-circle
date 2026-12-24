import { z } from "zod";
import { emailField, whatsappField } from "@/lib/validations/fields";

/** The rules of the public forms. The browser and the server use the same ones, so a form that is accepted can be saved. */

export const consultationSchema = z.object({
  fullName: z.string().trim().min(2, "Please enter your full name.").max(100, "Please keep your name under 100 characters."),
  startup: z.string().trim().min(2, "Tell us your startup name or idea.").max(120, "Please keep this under 120 characters."),
  whatsapp: whatsappField,
  email: emailField,
  challenge: z.string().trim().min(20, "Please describe your request in a little more detail (at least 20 characters).").max(1200, "Please keep this under 1,200 characters."),
  consent: z.literal(true, { message: "Please accept the contact consent to continue." }),
});
export type ConsultationInput = z.input<typeof consultationSchema>;

export const reviewSchema = z.object({
  eventId: z.string().uuid().optional(),
  collaborationId: z.string().uuid().optional(),
  rating: z
    .number()
    .int()
    .min(1, "Select a rating.")
    .max(5, "Rating cannot exceed 5."),
  review: z
    .string()
    .trim()
    .min(20, "Please share a little more about your experience.")
    .max(1200, "Please keep your review under 1200 characters."),
  consent: z.literal(true, {
    message: "Please accept the disclosure to continue.",
  }),
});
