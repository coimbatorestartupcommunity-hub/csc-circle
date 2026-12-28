import { z } from "zod";
import { can, getAdminContext } from "@/lib/admin/gate";
import { reservedAccess } from "@/lib/admin/reserved-access";
import { authResponse, isSafeOrigin } from "@/lib/auth/http";
import { rateLimit } from "@/lib/rate-limit";
import { getAuthUser } from "@/lib/supabase/server";
import { MEETING_FILE_LIMIT, meetingFile, storeMeetingFile } from "@/lib/team/meeting-files";
import { findMeeting } from "@/lib/team/meetings";

/** Stores a PDF for a meeting. It belongs to the meeting once the form is saved. */
export async function POST(request: Request) {
  const { admin, refusal } = await reservedAccess("meetings.manage");
  if (refusal) return refusal;
  if (!isSafeOrigin(request)) return authResponse({ error: "Request origin could not be verified." }, 403);
  if (!rateLimit(`team-meeting-file:${admin.userId}`, 20, 60 * 60_000).allowed) return authResponse({ error: "Too many files in a short time. Please try again later." }, 429);
  const file = (await request.formData().catch(() => null))?.get("file");
  if (!(file instanceof File) || !file.size) return authResponse({ error: "Choose a PDF file." }, 422);
  if (file.size > MEETING_FILE_LIMIT) return authResponse({ error: "This PDF is larger than 4 MB. Please choose a smaller one." }, 413);
  const bytes = Buffer.from(await file.arrayBuffer());
  if (bytes.subarray(0, 5).toString("latin1") !== "%PDF-") return authResponse({ error: "This is not a PDF file." }, 422);
  const path = await storeMeetingFile(bytes);
  if (!path) return authResponse({ error: "The file could not be stored. Please try again." }, 503);
  const name = file.name.replace(/[^\p{L}\p{N} ._()-]/gu, "").trim().slice(-120) || "Document.pdf";
  return authResponse({ ok: true, path, name }, 201);
}

/** Opens the PDF of a meeting, for the Super Admin and for everybody who is invited. */
export async function GET(request: Request) {
  const context = await getAdminContext();
  const id = new URL(request.url).searchParams.get("meeting") ?? "";
  if (context.mode !== "live" || !z.uuid().safeParse(id).success) return authResponse({ error: "This file is not available." }, 404);
  try {
    const meeting = await findMeeting(id);
    const invited = meeting?.status !== "draft" && meeting?.recipients.includes((await getAuthUser())?.email?.toLowerCase() ?? "");
    if (!meeting?.attachment || !(can(context, "meetings.manage") || invited)) return authResponse({ error: "This file is not available." }, 404);
    return new Response(new Uint8Array(await meetingFile(meeting.attachment.path)), {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(meeting.attachment.name)}`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
    });
  } catch (error) {
    console.error("[team-meetings] file:", error instanceof Error ? error.message : "unknown error");
    return authResponse({ error: "The file could not be opened. Please try again." }, 503);
  }
}
