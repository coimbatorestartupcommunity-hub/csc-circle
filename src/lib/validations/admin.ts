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
const eventQrImage = z.string().trim().optional().refine(
  (value) => !value || /^event-upi-qr\/[0-9a-f-]{36}\.(jpg|png|webp)$/i.test(value),
  "Upload a valid UPI QR image.",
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
  approvalMode: z.enum(["automatic", "manual"]),
  allowWaitlist: z.boolean(),
  cancellationDeadline: z.string().optional(),
  specialInstructions: z.string().trim().max(500).optional(),
  // G. Payments
  admission: z.enum(["free", "paid"]),
  price: z.string().trim().optional(),
  currency: z.string().trim().min(1).max(8),
  paymentInstructions: z.string().trim().max(500).optional(),
  registrationMode: z.enum(["rsvp", "paid_upi"]),
  // Online checkout provider for paid events. "cashfree" events never use the manual UPI flow.
  paymentGateway: z.enum(["upi", "cashfree"]).optional(),
  pricePerAttendee: z.string().trim().optional(),
  maxAttendeesPerRegistration: z.coerce.number().int().min(1).max(10),
  upiVpa: z.string().trim().max(120).optional(),
  upiPayeeName: z.string().trim().max(120).optional(),
  upiQrPath: eventQrImage,
  paymentNote: z.string().trim().max(500).optional(),
  // H. Publication
  status: z.enum(["draft", "published"]),
  completed: z.boolean().optional(),
}).transform((event) => {
  const isPaid = event.admission === "paid";
  const isCashfree = isPaid && event.paymentGateway === "cashfree";
  const parsedPrice = isPaid
    ? (event.pricePerAttendee?.trim() || event.price?.trim() || "1")
    : "0";

  return {
    ...event,
    price: parsedPrice,
    pricePerAttendee: parsedPrice,
    currency: "INR",
    // Cashfree events keep registration_mode "rsvp" (the Cashfree order route only needs admission = paid).
    registrationMode: isPaid && !isCashfree ? ("paid_upi" as const) : ("rsvp" as const),
    paymentGateway: isCashfree ? ("cashfree" as const) : ("upi" as const),
    upiQrPath: isPaid && !isCashfree ? (event.upiQrPath?.trim() || "") : "",
    upiPayeeName: isPaid && !isCashfree ? (event.upiPayeeName?.trim() || "") : "",
    upiVpa: isPaid && !isCashfree ? (event.upiVpa?.trim() || "") : "",
    paymentInstructions: isPaid ? (event.paymentInstructions?.trim() || "") : "",
    paymentNote: isPaid ? (event.paymentNote?.trim() || "") : "",
    ...(event.format === "online"
      ? {
          venueName: event.venueName?.trim() || "Online (Google Meet)",
          venueAddress: event.venueAddress?.trim() || "Google Meet",
          mapsUrl: "",
        }
      : {}),
    ...(event.format === "offline" ? { onlineInfo: "" } : {}),
  };
}).superRefine((event, ctx) => {
  if (event.format !== "offline" && !event.onlineInfo && event.status === "published") {
    ctx.addIssue({
      code: "custom",
      path: ["onlineInfo"],
      message: "Add the online meeting or calendar link before publishing.",
    });
  }
  if (event.paymentGateway === "cashfree") {
    const price = Number(event.pricePerAttendee);
    if (!Number.isFinite(price) || price <= 0) {
      ctx.addIssue({ code: "custom", path: ["pricePerAttendee"], message: "Online checkout requires a positive price per attendee." });
    }
  }
  if (event.registrationMode === "paid_upi") {
    const price = Number(event.pricePerAttendee);
    if (event.admission !== "paid" || !Number.isFinite(price) || price <= 0) {
      ctx.addIssue({
        code: "custom",
        path: ["pricePerAttendee"],
        message: "Paid UPI registration requires a positive price per attendee.",
      });
    }
    if (event.status === "published") {
      if (!event.upiVpa?.trim()) ctx.addIssue({ code: "custom", path: ["upiVpa"], message: "Set the UPI VPA before publishing." });
      if (!event.upiPayeeName?.trim()) ctx.addIssue({ code: "custom", path: ["upiPayeeName"], message: "Set the payee name before publishing." });
      if (!event.upiQrPath?.trim()) ctx.addIssue({ code: "custom", path: ["upiQrPath"], message: "Set the UPI QR reference before publishing." });
    }
  }
});

export type EventEditorValues = z.input<typeof eventEditorSchema>;
export type ParsedEventEditorValues = z.output<typeof eventEditorSchema>;

export const eventEditorDefaults: Partial<EventEditorValues> = {
  category: "meetup",
  format: "offline",
  approvalMode: "automatic",
  allowWaitlist: true,
  admission: "free",
  currency: "INR",
  registrationMode: "rsvp",
  maxAttendeesPerRegistration: 10,
  timeTba: false,
  status: "draft",
};
