import { z } from "zod";

/** A phone number the way people write it: spaces, hyphens and brackets are fine. */
export const PHONE_PATTERN = /^\+?[0-9][0-9\s()-]{7,18}$/;

export const whatsappField = z
  .string()
  .trim()
  .refine((value) => PHONE_PATTERN.test(value) && value.replace(/\D/g, "").length >= 8, "Please enter a valid WhatsApp number, for example +91 98765 43210.");

export const emailField = z.string().trim().toLowerCase().email("Please enter a valid email address.").max(254, "The email address is too long.");
