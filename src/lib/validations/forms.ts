import { z } from "zod";

/** The rules of the public forms. The browser and the server use the same ones, so a form that is accepted can be saved. */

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
