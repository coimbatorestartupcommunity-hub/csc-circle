import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { directoryQuestionMessage } from "@/lib/directory/ask-email";
import { arrivalTime, canAsk } from "@/lib/directory/types";
import { sendCommunityEmail } from "@/lib/notifications/email";
import { createAdminClient } from "@/lib/supabase/admin";
import { read } from "@/lib/supabase/read";
import { surveyPeople } from "@/lib/directory/people";

const db = () => createAdminClient() as unknown as SupabaseClient;
/** Resend accepts two emails each second. */
const pause = () => new Promise((resolve) => setTimeout(resolve, process.env.NODE_ENV === "test" ? 0 : 600));

export interface AskResult { sent: number; failed: string[]; arrivesAt: string | null }

/** Sends the question to these people, or to everybody who has not been asked yet. One email that fails does not stop the others. */
export async function askPeople(ids: string[] | null): Promise<AskResult> {
  const people = (await surveyPeople()).filter((person) => canAsk(person) && (ids ? ids.includes(person.id) : person.askedTimes === 0));
  const sendAt = arrivalTime();
  const result: AskResult = { sent: 0, failed: [], arrivesAt: sendAt?.toISOString() ?? null };
  if (!people.length) return result;
  const answers = (await read(db().from("csc_members").select("id,directory_token,industry_sector,industry_other").in("id", people.map((person) => person.id)))) as { id: string; directory_token: string; industry_sector: string | null; industry_other: string | null }[];
  for (const [index, person] of people.entries()) {
    const answer = answers.find((one) => one.id === person.id);
    if (!answer) continue;
    if (index) await pause();
    const industry = answer.industry_sector === "Other" ? answer.industry_other : answer.industry_sector;
    const times = person.askedTimes + 1;
    try {
      const message = directoryQuestionMessage({ name: person.name, token: answer.directory_token, isMember: person.isMember, business: person.business, industry, city: person.city });
      await sendCommunityEmail({ to: person.email, ...message, notificationId: `directory-${person.id}`, attempt: times, viaResend: true, ...(sendAt ? { sendAt } : {}) });
      result.sent += 1;
    } catch (error) {
      console.error("[directory] a question was not sent:", error instanceof Error ? error.message : "unknown error");
      result.failed.push(person.name);
      continue;
    }
    const { error } = await db().from("csc_members").update({ directory_asked_at: (sendAt ?? new Date()).toISOString(), directory_asked_times: times }).eq("id", person.id);
    if (error) console.error("[directory] the time of a question was not saved:", error.message);
  }
  return result;
}
