import { z } from "zod";

const slug = z.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers and hyphens.").min(3).max(90);
const optionalText = (max: number) => z.string().trim().max(max).optional().or(z.literal("")).transform((v) => (v ? v : null));
// A bare scheme ("https://") is the editor placeholder left in the field, not a
// link. Treat it as empty instead of failing the whole save.
const bareScheme = /^(https?:\/{0,2})$/i;
const httpUrl = (value: string) => {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
};
const optionalUrl = z.string().trim().max(500).refine((v) => v === "" || bareScheme.test(v) || httpUrl(v), "Use an HTTP or HTTPS link.").optional().or(z.literal("")).transform((v) => (!v || bareScheme.test(v) ? null : v));

export function cmsValidationMessage(error: z.ZodError, fallback: string): string {
  const details = error.issues.slice(0, 3).map((issue) => {
    const field = issue.path.map(String).filter(Boolean).join(".") || "value";
    return `${field}: ${issue.message}`;
  });
  return details.length ? `${fallback} ${details.join(" ")}` : fallback;
}
const mediaPath = z.string().trim().max(200).regex(/^opportunity-media\/[0-9a-f-]{36}(?:\.[a-z0-9]+)?$/i).optional().or(z.literal("")).transform((v) => (v ? v : null));

export const opportunitySaveSchema = z.object({
  id: z.string().uuid().optional().nullable(),
  slug,
  title: z.string().trim().min(3).max(140),
  category: z.string().trim().min(2).max(60),
  summary: optionalText(400),
  description: optionalText(8000),
  organization: optionalText(140),
  audience: optionalText(200),
  eligibility: optionalText(1000),
  skills: optionalText(600),
  location: optionalText(160),
  participationMode: z.enum(["onsite", "remote", "hybrid"]).optional().or(z.literal("")).transform((v) => (v ? v : null)),
  startsOn: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")).transform((v) => (v ? v : null)),
  deadline: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")).transform((v) => (v ? v : null)),
  endsOn: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")).transform((v) => (v ? v : null)),
  applicationUrl: optionalUrl,
  applicationInstructions: optionalText(1000),
  contact: optionalText(200),
  bannerPath: mediaPath,
  orgLogoPath: mediaPath,
  source: optionalText(200),
  organizationVerified: z.boolean().default(false),
  publicationConsent: z.boolean().default(false),
  seoTitle: optionalText(140),
  metaDescription: optionalText(300),
});
export type OpportunitySaveValues = z.infer<typeof opportunitySaveSchema>;

export const cmsActionSchema = z.object({
  action: z.enum(["publish", "unpublish", "archive", "delete"]),
});
