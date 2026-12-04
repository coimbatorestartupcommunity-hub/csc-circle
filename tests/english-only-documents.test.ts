import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

// Policy: generated PDFs (receipts, financial reports, agreements) and the event information are
// written in English only. This guard fails if Tamil script is added to the files that author them.
// (User-entered data such as a member's name is not authored here and still renders via font fallback.)
const TAMIL = /[஀-௿]/;

function files(path: string): string[] {
  if (statSync(path).isFile()) return [path];
  return readdirSync(path).flatMap((name) => files(join(path, name)));
}

const GUARDED = [
  "src/lib/finance",
  "src/lib/agreements",
  "src/lib/services/featured-event.ts",
  "src/lib/services/agent-language.ts",
  "scripts/seed-event-agreements.mjs",
  "scripts/seed-event-knowledge.mjs",
  "scripts/submit-whatsapp-templates.mjs",
  "scripts/refresh-event-agreement-drafts.mjs",
  "src/lib/notifications/whatsapp-event-messages.ts",
  "src/lib/services/whatsapp-booking-intent.ts",
  "src/lib/services/whatsapp-booking.ts",
  "supabase/migrations/20261204190000_women_entrepreneurs_networking_meet.sql",
];

describe("English-only documents and event information", () => {
  for (const target of GUARDED) {
    it(`${target} contains no Tamil script`, () => {
      for (const file of files(target)) {
        if (!/\.(ts|tsx|mjs|js|sql)$/.test(file)) continue;
        expect(TAMIL.test(readFileSync(file, "utf8")), file).toBe(false);
      }
    });
  }
});
