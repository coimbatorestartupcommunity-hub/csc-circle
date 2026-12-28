import "server-only";

import { randomUUID } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { DatabaseReadError } from "@/lib/supabase/read";

/** The PDFs that go out with a team meeting. They are stored privately, and only the server reads them. */
const bucket = () => createAdminClient().storage.from("member-portraits");

/** A larger file would not get through to the server, and mailboxes refuse it too. */
export const MEETING_FILE_LIMIT = 4 * 1024 * 1024;

export async function storeMeetingFile(bytes: Buffer): Promise<string | null> {
  const path = `team-documents/${randomUUID()}.pdf`;
  const { error } = await bucket().upload(path, bytes, { contentType: "application/pdf", upsert: false });
  if (error) console.error("[team-meetings] file not stored:", error.message);
  return error ? null : path;
}

/** Throws when the file cannot be read, so the email waits and is tried again instead of going out without it. */
export async function meetingFile(path: string): Promise<Buffer> {
  const { data, error } = await bucket().download(path);
  if (error || !data) throw new DatabaseReadError(`the attached file: ${error?.message ?? "no data"}`);
  return Buffer.from(await data.arrayBuffer());
}
