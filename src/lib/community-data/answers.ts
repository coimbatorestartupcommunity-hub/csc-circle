import type { CommunityMember } from "@/lib/community-data/service";

/** The answers of one person, in the order and with the questions of the survey form. */
export type SurveyAnswer =
  | { question: string; kind: "missing" }
  | { question: string; kind: "text"; text: string }
  | { question: string; kind: "list"; items: string[] }
  | { question: string; kind: "link"; url: string };

export interface SurveySection {
  title: string;
  answers: SurveyAnswer[];
}

function text(question: string, value: string | number | null | undefined, other?: string | null): SurveyAnswer {
  const answer = String(value ?? "").trim();
  if (!answer) return { question, kind: "missing" };
  return { question, kind: "text", text: answer === "Other" && other?.trim() ? `Other: ${other.trim()}` : answer };
}

function list(question: string, value: readonly string[] | null | undefined, other?: string | null): SurveyAnswer {
  if (!value?.length) return { question, kind: "missing" };
  return { question, kind: "list", items: value.map((item) => (item === "Other" && other?.trim() ? `Other: ${other.trim()}` : item)) };
}

function link(question: string, value: string | null | undefined): SurveyAnswer {
  return value?.trim() ? { question, kind: "link", url: value.trim() } : { question, kind: "missing" };
}

const STAGE_QUESTION: Record<string, string> = {
  "Established Business": "What is your current business stage?",
  "Startup Founder": "What is your current startup stage?",
  "Idea Stage": "Have you started developing your idea?",
};

export function surveyAnswers(row: CommunityMember): SurveySection[] {
  const byCategory: SurveySection =
    row.member_category === "Established Business"
      ? {
          title: "About the established business",
          answers: [
            text("In which year was your business established?", row.established_year),
            text("How many people are currently working in your business?", row.business_team_size),
            list("What type of business connections are you looking for?", row.business_connections, row.business_connections_other),
          ],
        }
      : row.member_category === "Startup Founder"
        ? {
            title: "About the startup",
            answers: [
              text("Do you currently have a startup team?", row.startup_team_structure),
              list("What support would help your startup most?", row.startup_support, row.startup_support_other),
              text("What are you currently working on?", row.startup_current_focus),
            ],
          }
        : {
            title: "About the idea",
            answers: [
              text("Are you looking for a co-founder or team?", row.seeking_cofounder),
              list("What would help you move forward with your idea?", row.idea_support, row.idea_support_other),
              text("What problem are you hoping to solve?", row.idea_problem_statement),
            ],
          };
  return [
    {
      title: "Business, startup or idea",
      answers: [
        text("Which category best describes you?", row.member_category),
        text("Business, startup, or idea name", row.business_or_idea_name),
        text("Which industry or sector are you involved in?", row.industry_sector, row.industry_other),
        text(STAGE_QUESTION[row.member_category] ?? "Current stage", row.current_stage),
        text("Tell us about your business or idea", row.description),
      ],
    },
    byCategory,
    {
      title: "Interests and support",
      answers: [
        list("What support are you looking for from CSC Circle?", row.support_needed, row.support_needed_other),
        text("What is your biggest current challenge?", row.biggest_challenge),
      ],
    },
    {
      title: "Additional information",
      answers: [
        text("City / location", row.city),
        link("Website", row.website_url),
        link("LinkedIn", row.linkedin_url),
        link("Portfolio", row.portfolio_url),
        text("How did you hear about Coimbatore Startup Community?", row.discovery_source, row.discovery_source_other),
        text("How would you prefer CSC Circle to contact you?", row.preferred_contact_method),
      ],
    },
  ];
}
