import type { MemberDesignation } from "@/types/member";

/** The groups above the list of CSC profiles. Every role belongs to exactly one of them. */
export const MEMBER_GROUPS = {
  all: { label: "Everybody", roles: [] },
  founders: { label: "Founders", roles: ["startup_founder", "founder", "co_founder"] },
  ideas: { label: "Idea stage", roles: ["aspiring_entrepreneur", "student_entrepreneur"] },
  business: { label: "Entrepreneurs", roles: ["early_entrepreneur", "entrepreneur", "business_person"] },
  mentors: { label: "Investors and mentors", roles: ["investor", "mentor"] },
  builders: { label: "Builders and creatives", roles: ["innovator", "team_member", "developer", "designer", "marketing", "other"] },
} as const satisfies Record<string, { label: string; roles: readonly MemberDesignation[] }>;
export type MemberGroup = keyof typeof MEMBER_GROUPS;
export const isMemberGroup = (value: unknown): value is MemberGroup => typeof value === "string" && value in MEMBER_GROUPS;
