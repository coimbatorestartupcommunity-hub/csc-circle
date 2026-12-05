/**
 * Shared domain types for the CSC Circle public website.
 *
 * These contracts are intentionally backend-agnostic. Phase 1 will connect them
 * to Supabase without requiring the UI to change. Until then, data is served
 * from the typed providers in `src/lib/services` (development fixtures only).
 */

/** Publication lifecycle shared by content that an admin approves before it goes public. */
export type PublicationStatus = "draft" | "pending" | "published" | "archived";

/* -------------------------------------------------------------------------- */
/*  Directory                                                                 */
/* -------------------------------------------------------------------------- */

export type IndustryCategory =
  | "ai"
  | "saas"
  | "d2c-ecommerce"
  | "healthtech"
  | "fintech"
  | "marketing"
  | "education"
  | "other";

export type CollaborationIntent =
  | "open-to-collaboration"
  | "looking-for-co-founder"
  | "seeking-technology-support"
  | "looking-for-marketing-partners"
  | "exploring-funding"
  | "offering-mentorship";

export interface FounderProfile {
  id: string;
  /** Approved display name. */
  name: string;
  /** Role / title within the startup. */
  role: string;
  /** Short, approved biography. */
  bio?: string;
  /** Approved portrait URL. Optional — initials are shown as a fallback. */
  avatarUrl?: string;
  /** Verified external profile (e.g. LinkedIn). Validated before rendering. */
  profileUrl?: string;
}

export interface Startup {
  id: string;
  slug: string;
  name: string;
  /** Approved logo URL. Optional — initials are shown as a fallback. */
  logoUrl?: string;
  /** Approved startup-specific 4:3 directory photograph. Separate from a founder's 4:5 portrait. */
  directoryImageUrl?: string;
  /** Free-form industry name entered by the founder. */
  industry: string;
  /** Short approved description (2–4 lines). */
  description: string;
  city?: string;
  tagline?: string;
  stage?: string;
  category?: string;
  details?: Record<string, unknown>;
  /** Collaboration interests this startup is signalling. */
  collaboration: CollaborationIntent[];
  /** Validated website URL (optional). */
  website?: string;
  founder: FounderProfile;
  status: PublicationStatus;
  /** Marks development fixtures so they never appear as real members in production. */
  isFixture?: boolean;
}

export interface DirectoryFilters {
  /** Free-text query against name, startup, industry, skills. */
  search: string;
  industry: IndustryCategory | "all";
  collaboration: CollaborationIntent | "all";
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  hasMore: boolean;
}

/* -------------------------------------------------------------------------- */
/*  Events                                                                    */
/* -------------------------------------------------------------------------- */

export type EventCategory =
  | "meetup"
  | "pitch-session"
  | "workshop"
  | "networking"
  | "consultation";

export type EventRegistrationState =
  | "completed"
  | "open"
  | "closed"
  | "full"
  | "coming-soon"
  | "unavailable";

export interface EventRecord {
  id: string;
  slug: string;
  title: string;
  category: EventCategory;
  description: string;
  /** Cover image URL (optional). Shown on the registration form (4:3). */
  coverImage?: string;
  /** Wide image for the Events page cards (optional). Falls back to coverImage. */
  listingImage?: string;
  /** ISO 8601 timestamps. Displayed in Asia/Kolkata. */
  startsAt: string;
  endsAt: string;
  location: string;
  /** Venue line (building / area). */
  venue?: string;
  capacity?: number;
  /** ISO 8601 registration deadline. */
  registrationDeadline?: string;
  status: PublicationStatus;
  admission: "free" | "paid";
  registrationState: EventRegistrationState;
  registrationMode?: "rsvp" | "paid_upi";
  pricePerAttendee?: number;
  maxAttendeesPerRegistration?: number;
  upiPayeeName?: string;
  upiVpa?: string;
  upiQrImage?: string;
  paymentNote?: string;
  summary?: string;
  organizer?: string;
  mapsUrl?: string;
  onlineInfo?: string;
  format?: "offline" | "online" | "hybrid";
  featured?: boolean;
  timeTba?: boolean;
  /** Admin "Allow waitlist": after registration closes, visitors can join a waitlist instead. */
  allowWaitlist?: boolean;
  /** Admin "Special instructions": shown to visitors once registration has closed. */
  specialInstructions?: string;
  isFixture?: boolean;
  isTestEvent?: boolean;
  testRunId?: string;
}

/* -------------------------------------------------------------------------- */
/*  Testimonials                                                              */
/* -------------------------------------------------------------------------- */

export interface Testimonial {
  id: string;
  /** Approved reviewer display name. */
  name: string;
  /** Approved profile image URL. Optional — initials are shown as a fallback. */
  avatarUrl?: string;
  /** Community designation / role. */
  designation: string;
  /** Review body. */
  quote: string;
  /** 1–5. */
  rating: number;
  /** ISO 8601 creation date. */
  createdAt: string;
  status: PublicationStatus;
  isFixture?: boolean;
}

/* -------------------------------------------------------------------------- */
/*  Marketing content                                                         */
/* -------------------------------------------------------------------------- */

export interface CommunityStat {
  id: string;
  label: string;
  /** Numeric value — only rendered when `published` is true. */
  value: number;
  suffix?: string;
  /** When false, the figure is withheld and the proposition is shown instead. */
  published: boolean;
}
