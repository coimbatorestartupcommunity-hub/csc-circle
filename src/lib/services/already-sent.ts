import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { read } from "@/lib/supabase/read";

export { ALREADY_REQUESTED, ALREADY_SENT } from "@/lib/ui/already-sent";

/** Finds what somebody has already sent, so that the team does not get the same request twice. */

/** A pattern for `ilike` that finds exactly this text, in capital or small letters. */
export const exactly = (text: string) => text.trim().replace(/[\\%_]/g, "\\$&");

/**
 * Open while the person waits for the team's answer, and until a fixed appointment is over. Every other answer (more
 * information needed, approved, completed, declined, cancelled) opens the form again.
 */
export const isOpenConsultation = (row: { status: string; scheduled_at: string | null }, now: number): boolean =>
  row.status === "submitted" || row.status === "under_review" || (row.status === "scheduled" && row.scheduled_at !== null && Date.parse(row.scheduled_at) >= now);

/** A consultation request of this person that is not finished yet. */
export async function hasOpenConsultation(email: string): Promise<boolean> {
  const rows = await read(createAdminClient().from("consultation_submissions").select("status,scheduled_at").ilike("email", exactly(email)).order("created_at", { ascending: false }).limit(50));
  return (rows ?? []).some((row) => isOpenConsultation(row, Date.now()));
}

/** A proposal with the same title from the same email address that still waits for its review. */
export async function hasOpenProposal(kind: "events" | "collaborations" | "resources" | "opportunities", title: string, email: string): Promise<boolean> {
  // The generated types do not know the table of the resources yet.
  const db = createAdminClient() as any; // eslint-disable-line @typescript-eslint/no-explicit-any
  const mail = exactly(email);
  const drafts = db.from(kind).select("id").eq(kind === "events" ? "status" : "publication_status", "draft").ilike("title", exactly(title));
  const mine = kind === "collaborations" ? drafts.ilike("highlights->>email", mail) : kind === "opportunities" ? drafts.ilike("contact", mail) : drafts.ilike("description", kind === "events" ? `%Email: ${mail}\nPhone%` : `%Email: ${mail} | Phone%`);
  const rows = (await read(mine.limit(1))) as unknown[] | null;
  return (rows ?? []).length > 0;
}

/** The number of the same contact message from the same phone within a day that is not answered yet, or null. */
export async function sameContactMessage(phone: string, message: string | null): Promise<string | null> {
  const query = createAdminClient().from("contact_submissions").select("id").eq("phone", phone).neq("source", "system").is("handled_at", null).gte("created_at", new Date(Date.now() - 86_400_000).toISOString());
  const rows = await read((message === null ? query.is("inquiry", null) : query.eq("inquiry", message)).limit(1));
  return rows?.[0]?.id ?? null;
}

export type SentKind = "consultation" | "contact" | "event" | "collaboration" | "resource" | "opportunity";
const DRAFTS = { event: ["events", "status"], collaboration: ["collaborations", "publication_status"], resource: ["resources", "publication_status"], opportunity: ["opportunities", "publication_status"] } as const;

/** Whether one entry still waits for the answer of the team. A deleted entry does not wait. */
export async function isWaiting(kind: SentKind, id: string): Promise<boolean> {
  // The generated types do not know every one of these tables yet.
  const db = createAdminClient() as any; // eslint-disable-line @typescript-eslint/no-explicit-any
  if (kind === "consultation") {
    const row = (await read(db.from("consultation_submissions").select("status,scheduled_at").eq("id", id).maybeSingle())) as { status: string; scheduled_at: string | null } | null;
    return row !== null && isOpenConsultation(row, Date.now());
  }
  if (kind === "contact") {
    const row = (await read(db.from("contact_submissions").select("handled_at").eq("id", id).maybeSingle())) as { handled_at: string | null } | null;
    return row !== null && row.handled_at === null;
  }
  const [table, column] = DRAFTS[kind];
  const row = (await read(db.from(table).select(column).eq("id", id).maybeSingle())) as Record<string, string> | null;
  return row?.[column] === "draft";
}
