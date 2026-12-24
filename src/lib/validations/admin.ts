import { z } from "zod";
import { MAX_PARTNERS } from "@/lib/finance/event-finance";

const urlOrEmpty = z
  .string()
  .trim()
  .optional()
  .refine((v) => !v || /^https?:\/\/.+/.test(v), "Enter a valid URL.");

const eventCoverImage = z.string().trim().optional().refine(
  (value) => !value || /^https?:\/\/.+/.test(value) || /^event-covers\/[0-9a-f-]{36}\.webp$/i.test(value) || /^\/events\/[a-z0-9-]+\.(jpg|png|webp)$/i.test(value),
  "Choose a valid URL or upload an event cover image.",
);

export const eventEditorSchema = z.object({
  // A. Basic
  title: z.string().trim().min(3, "Enter an event title.").max(140),
  slug: z
    .string()
    .trim()
    .min(3, "Enter a slug.")
    .regex(/^[a-z0-9-]+$/, "Lowercase letters, numbers and hyphens only."),
  summary: z.string().trim().max(200).optional(),
  description: z.string().trim().min(10, "Add a description.").max(4000),
  category: z.enum([
    "meetup",
    "pitch-session",
    "workshop",
    "networking",
    "consultation",
  ]),
  organizer: z.string().trim().max(600).optional(),
  // B. Media
  coverImage: eventCoverImage,
  imageAlt: z.string().trim().max(160).optional(),
  // C. Scheduling (Asia/Kolkata)
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date."),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Choose a start time."),
  endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Choose an end time."),
  timeTba: z.boolean().optional(),
  registrationDeadline: z.string().optional(),
  // D. Location
  format: z.enum(["offline", "online", "hybrid"]),
  venueName: z.string().trim().max(160).optional(),
  venueAddress: z.string().trim().max(300).optional(),
  mapsUrl: urlOrEmpty,
  onlineInfo: urlOrEmpty,
  // E. Participating organizations. They share the event's net amount on the payments page and the reports.
  organizerIds: z.array(z.string().uuid()).min(1, "Choose at least one organization.").max(MAX_PARTNERS, `Choose up to ${MAX_PARTNERS} organizations.`).optional(),
  // F. Registration
  capacity: z.string().trim().optional(),
  allowWaitlist: z.boolean(),
  specialInstructions: z.string().trim().max(500).optional(),
  // G. Payments
  admission: z.enum(["free", "paid"]),
  /** In rupees. Paid through the secure online checkout. */
  pricePerAttendee: z.string().trim().optional(),
  maxAttendeesPerRegistration: z.coerce.number().int().min(1).max(10),
  // H. Publication
  // "archived" means hidden from the website. Hiding has a button of its own; here a hidden event can only stay hidden.
  status: z.enum(["draft", "published", "archived"]),
  completed: z.boolean().optional(),
}).superRefine((event, ctx) => {
  if (event.format !== "offline" && !event.onlineInfo && event.status === "published") {
    ctx.addIssue({ code: "custom", path: ["onlineInfo"], message: "Add the online meeting or calendar link before publishing." });
  }
  if (event.admission === "paid" && !(Number(event.pricePerAttendee) > 0)) {
    ctx.addIssue({ code: "custom", path: ["pricePerAttendee"], message: "Enter the ticket price." });
  }
}).transform((event) => {
  const price = event.admission === "paid" ? String(Number(event.pricePerAttendee)) : "0";
  return {
    ...event,
    price,
    pricePerAttendee: price,
    currency: "INR",
    // The database reads these two from the event. Every paid event uses the online checkout.
    registrationMode: "rsvp" as const,
    paymentGateway: event.admission === "paid" ? ("cashfree" as const) : null,
    ...(event.format === "online"
      ? {
          venueName: event.venueName?.trim() || "Online (Google Meet)",
          venueAddress: event.venueAddress?.trim() || "Google Meet",
          mapsUrl: "",
        }
      : {}),
    ...(event.format === "offline" ? { onlineInfo: "" } : {}),
  };
});

export type EventEditorValues = z.input<typeof eventEditorSchema>;
export type ParsedEventEditorValues = z.output<typeof eventEditorSchema>;

export const eventEditorDefaults: Partial<EventEditorValues> = {
  category: "meetup",
  format: "offline",
  allowWaitlist: true,
  admission: "free",
  maxAttendeesPerRegistration: 10,
  timeTba: false,
  status: "draft",
};
