export type PublicationStatus = "draft" | "pending" | "published" | "archived";

export const OPPORTUNITY_CATEGORIES = [
  "Startup Collaborations",
  "Mentorship",
  "Volunteering",
  "Community Programs",
  "Workshops & Challenges",
  "Partnership Opportunities",
  "Founder Opportunities",
] as const;

export type ParticipationMode = "onsite" | "remote" | "hybrid";

export interface OpportunityRecord {
  id: string;
  slug: string;
  title: string;
  category: string;
  summary: string | null;
  description: string | null;
  organization: string | null;
  audience: string | null;
  eligibility: string | null;
  skills: string | null;
  location: string | null;
  participationMode: ParticipationMode | null;
  startsOn: string | null;
  deadline: string | null;
  endsOn: string | null;
  applicationUrl: string | null;
  applicationInstructions: string | null;
  contact: string | null;
  bannerPath: string | null;
  orgLogoPath: string | null;
  source: string | null;
  organizationVerified: boolean;
  publicationConsent: boolean;
  seoTitle: string | null;
  metaDescription: string | null;
  status: PublicationStatus;
  completedAt?: string | null;
  publishedAt: string | null;
  updatedAt: string | null;
}
