/**
 * The words that matter in a contract: defined terms, the parties, laws, amounts, shares, dates and time limits.
 * They are bold on the website and in the PDF. Safe to import from any component.
 */
const MONTHS = "January|February|March|April|May|June|July|August|September|October|November|December";
const TERMS = [
  // Defined terms and official credits
  '"[^"]{2,80}"',
  // Our own names. The other names of an agreement are passed in.
  "Coimbatore Startup Community",
  "Logic Intelligence Technologies(?: \\(LIT\\))?",
  // Laws
  "Section (?:10A|65B|27)(?= of)",
  "Information Technology Act, 2000",
  "Indian Contract Act, 1872",
  "Arbitration and Conciliation Act, 1996",
  "Digital Personal Data Protection Act, 2023",
  "Income Tax Act, 1961",
  "Data Fiduciary",
  "Data Processor",
  "sole and exclusive",
  // Amounts and shares
  "(?:INR ?|₹)[\\d,]+(?:\\.\\d+)?",
  "one-(?:half|third|quarter) \\([\\d.]+%\\)",
  "\\d+(?:\\.\\d+)?%",
  "shared equally",
  // Dates, times and time limits
  `\\d{1,2} (?:${MONTHS}) \\d{4}(?: \\([A-Z][a-z]+day\\))?`,
  "\\d{1,2}:\\d{2} [ap]m(?: to \\d{1,2}:\\d{2} [ap]m)?(?: IST)?",
  "[a-z]+(?:-[a-z]+)? \\(\\d+\\) (?:business )?(?:days|day|hours|months|years)",
  "\\d+ (?:business )?(?:hours|days)",
  "T\\+2",
  // Reference numbers
  "(?:CSC-AGR|DIG-CSC|UDYAM)-[A-Z0-9-]*[A-Z0-9]",
];

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export interface TextRun {
  text: string;
  strong: boolean;
}

/** Splits a text into normal and bold parts. `names` are the people, organisations and events of this agreement. */
export function emphasise(text: string, names: string[] = []): TextRun[] {
  const own = [...new Set(names.map((name) => name.trim()).filter((name) => name.length > 2))].sort((a, b) => b.length - a.length).map(escape);
  const pattern = new RegExp(`(${[...TERMS, ...own].join("|")})`, "g");
  return text.split(pattern).flatMap((part, index) => (part ? [{ text: part, strong: index % 2 === 1 }] : []));
}

export interface ClauseParts {
  /** "3.2", or empty for a clause without a number. */
  number: string;
  /** "Calculation of the Shares:", or empty. */
  title: string;
  body: string;
}

/** Splits "3.2 Calculation of the Shares: The shares ..." into its number, its title and its text. */
export function splitClause(clause: string): ClauseParts {
  const [, number = "", rest] = /^(\d+\.\d+)?\s*([\s\S]*)$/.exec(clause) ?? ["", "", clause];
  const titled = /^([^:]{2,79}:)\s+([\s\S]+)$/.exec(rest);
  return titled ? { number, title: titled[1], body: titled[2] } : { number, title: "", body: rest };
}
