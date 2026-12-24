import { formatEventSchedule } from "@/lib/agreements/dates";
import {
  AGREEMENT_TYPE_META,
  LEADERSHIP_PROFILES,
  type AgreementType,
  type BuildAgreementInput,
  type LeadershipRoleKey,
} from "@/lib/agreements/templates";

/** Sample texts for the studio. Everything that is not a fixed part of the agreement is clearly marked as a sample. */
export function sampleAgreement(type: AgreementType, leadershipRole: LeadershipRoleKey, effectiveDate: string): BuildAgreementInput {
  const leader = LEADERSHIP_PROFILES[leadershipRole];
  const signer =
    type === "tech_partner"
      ? { recipientName: "Vikash Saravanan", recipientRole: "Founder & CEO", recipientOrg: "Logic Intelligence Technologies" }
      : type === "leadership_charter"
        ? { recipientName: leader.defaultName, recipientRole: leader.roleTitle, recipientOrg: "Coimbatore Startup Community" }
        : type === "speaker_mentor"
          ? { recipientName: "Sample Speaker", recipientRole: "Speaker", recipientOrg: "" }
          : { recipientName: "Sample Signatory", recipientRole: "Director", recipientOrg: "Sample Organisation" };
  const facts: Partial<Record<AgreementType, Record<string, string>>> = {
    strategic_mou: { collaborationScope: "Sample text: joint founder meetups and student workshops." },
    event_collaboration: {
      eventName: "Sample Event",
      eventDate: formatEventSchedule(effectiveDate, "16:00", "19:00"),
      eventVenue: "Sample Venue, Coimbatore",
      entryFee: "INR 100",
      partnerResponsibilities: "Sample text: the venue and the volunteers at the entrance.",
      revenueSplit: "equal",
    },
    sponsorship: {
      eventName: "Sample Event",
      sponsorshipTier: "Sample Sponsor",
      sponsorshipAmount: "INR 10,000 (sample amount)",
      deliverables: "Sample text: the logo on the event page and on the stage banner.",
    },
    speaker_mentor: { sessionName: "Sample Session", sessionDate: effectiveDate, sessionFormat: "45-minute talk with questions" },
  };
  return {
    agreementType: type,
    ...signer,
    recipientEmail: "partner@example.com",
    effectiveDate,
    durationLabel: AGREEMENT_TYPE_META[type].defaultDuration,
    leadershipRole,
    formData: facts[type] ?? {},
    ...(type === "custom" ? { customSections: [{ heading: "Agreed Terms", clauses: ["Sample text: this is where the terms you write appear.", "Sample text: every line becomes a clause of its own."] }] } : {}),
  };
}
