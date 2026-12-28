import { z } from "zod";
import { TEAM_ADDRESSES } from "@/lib/team/addresses";

/** Communities, colleges and companies that CSC wants to work with, and how far the talks are. */
export const PARTNER_KINDS = { community: "Community", incubator: "Incubator", college: "College", industry: "Industry body", company: "Company", government: "Government" } as const;
export type PartnerKind = keyof typeof PARTNER_KINDS;
export const PARTNER_STATES = { new: "Not contacted yet", called: "Contacted", answered: "Answered", agreed: "Agreed", declined: "Declined" } as const;
export type PartnerState = keyof typeof PARTNER_STATES;
export const PARTNER_PLACES = ["Coimbatore", "Tiruppur", "Erode", "Salem", "Karur", "Several districts", "Chennai", "Other"] as const;

export interface PartnerContact {
  id: string;
  name: string;
  kind: PartnerKind;
  place: string;
  /** What they do, and what we could do together. */
  about: string;
  email: string;
  phone: string;
  /** Website or profile page. */
  link: string;
  instagram: string;
  /** One of the first calls. */
  priority: boolean;
  /** Address of the team member who takes care of the contact. */
  responsible: string | null;
  state: PartnerState;
  nextStep: string;
  nextStepOn: string | null;
}

const known = new Set(TEAM_ADDRESSES.map((person) => person.email));
const short = (max: number) => z.string().trim().max(max, "One of the texts is too long.");
const schema = z.object({
  name: z.string().trim().min(2, "Enter the name.").max(140, "The name is too long."),
  kind: z.enum(["community", "incubator", "college", "industry", "company", "government"]),
  place: z.enum(PARTNER_PLACES),
  about: short(500),
  email: z.union([z.literal(""), z.string().trim().email("This email address is not complete.")]),
  phone: short(40).refine((value) => /^[\d\s+()/-]*$/.test(value), "Enter a phone number with digits only."),
  link: z.union([z.literal(""), z.string().trim().url("The web address starts with https://.").startsWith("https://", "The web address starts with https://.")]),
  instagram: short(60).refine((value) => /^@?[\w.]*$/.test(value), "Enter only the Instagram name, such as @csc."),
  priority: z.boolean(),
  responsible: z.string().trim().toLowerCase().nullable(),
  state: z.enum(["new", "called", "answered", "agreed", "declined"]),
  nextStep: short(300),
  nextStepOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date.").nullable(),
});
export type PartnerForm = z.infer<typeof schema>;

export function readPartnerForm(form: unknown): { values: PartnerForm; error: null } | { values: null; error: string } {
  const parsed = schema.safeParse(form);
  if (!parsed.success) return { values: null, error: parsed.error.issues[0]?.message ?? "Please check the form." };
  if (parsed.data.responsible && !known.has(parsed.data.responsible)) return { values: null, error: "Choose a person of the team." };
  return { values: { ...parsed.data, responsible: parsed.data.responsible || null }, error: null };
}
