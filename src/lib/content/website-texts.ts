/** The texts of the public website that administrators can change themselves (Updates & Highlights, Website Texts). */
export const WEBSITE_TEXTS = [
  { key: "homepage.announcement", label: "Homepage Announcement", place: "Homepage, at the very top", unused: "No announcement is shown." },
  { key: "community.introduction", label: "Community Introduction", place: "Homepage, below the main banner", unused: "Not shown at the moment." },
  { key: "about.mission", label: "Mission", place: "About page", unused: "The standard text is shown." },
  { key: "about.vision", label: "Vision", place: "About page", unused: "The standard text is shown." },
] as const;

export type WebsiteTextKey = (typeof WEBSITE_TEXTS)[number]["key"];
export const WEBSITE_TEXT_KEYS = WEBSITE_TEXTS.map((text) => text.key) as [WebsiteTextKey, ...WebsiteTextKey[]];
