import "server-only";
import { isWhatsAppUserId } from "@/lib/whatsapp/meta-webhook";
import { createAdminClient } from "@/lib/supabase/admin";
import { CSC_WHATSAPP_FOOTER } from "@/lib/services/community-pulse";
import { formatEventDate, formatEventTime } from "@/lib/format";

const SITE = "https://csc.logicintelligencetechnologies.in";

export interface WhatsAppEventPass {
  reference: string;
  attendeeName: string;
  eventTitle: string;
  startsAt: string;
  venue: string | null;
  token: string;
  qrImageUrl: string;
}

/** Last 10 digits of a phone number, so +91 97914 81609, 919791481609 and 9791481609 all match. */
function tail10(phone: string): string {
  return phone.replace(/\D/g, "").slice(-10);
}

/**
 * Finds the sender's newest confirmed upcoming event pass, by the WhatsApp number used at registration
 * (guest checkout) or on the member's profile. Returns null when nothing matches or on any lookup error.
 */
export async function findEventPassForPhone(phone: string): Promise<WhatsAppEventPass | null> {
  if (isWhatsAppUserId(phone)) return null;
  const last10 = tail10(phone);
  if (last10.length < 10) return null;
  try {
    const admin = createAdminClient();
    const ids = new Set<string>();

    const { data: paid } = await admin
      .from("paid_event_registrations")
      .select("id,whatsapp")
      .ilike("whatsapp", `%${last10.slice(-5)}%`)
      .limit(25);
    const paidIds = (paid ?? []).filter((r) => tail10(String(r.whatsapp ?? "")) === last10).map((r) => r.id as string);

    const { data: profiles } = await admin
      .from("profiles")
      .select("id,whatsapp")
      .ilike("whatsapp", `%${last10.slice(-5)}%`)
      .limit(25);
    const userIds = (profiles ?? []).filter((r) => tail10(String(r.whatsapp ?? "")) === last10).map((r) => r.id as string);

    if (!paidIds.length && !userIds.length) return null;

    const filters: string[] = [];
    if (paidIds.length) filters.push(`paid_registration_id.in.(${paidIds.join(",")})`);
    if (userIds.length) filters.push(`user_id.in.(${userIds.join(",")})`);

    const { data: regs } = await admin
      .from("event_registrations")
      .select("id,reference,attendee_name,pass_token,event_id,status,created_at")
      .or(filters.join(","))
      .eq("status", "confirmed")
      .not("pass_token", "is", null)
      .order("created_at", { ascending: false })
      .limit(10);
    regs?.forEach((r) => ids.add(r.event_id as string));
    if (!regs?.length) return null;

    const { data: events } = await admin
      .from("events")
      .select("id,title,starts_at,venue,status")
      .in("id", Array.from(ids))
      .eq("status", "published");
    const now = Date.now();
    const upcoming = (events ?? []).filter((e) => Date.parse(String(e.starts_at)) > now - 6 * 3600_000);
    for (const reg of regs) {
      const event = upcoming.find((e) => e.id === reg.event_id);
      const token = String(reg.pass_token ?? "");
      if (!event || !/^[a-f0-9]{64}$/i.test(token)) continue;
      return {
        reference: String(reg.reference ?? ""),
        attendeeName: String(reg.attendee_name ?? "").trim(),
        eventTitle: String(event.title),
        startsAt: String(event.starts_at),
        venue: (event.venue as string | null) ?? null,
        token,
        qrImageUrl: `${SITE}/api/pass-qr/${token}.png`,
      };
    }
    return null;
  } catch {
    return null;
  }
}

/** The WhatsApp text that carries the pass details and the QR link. */
export function formatEventPassReply(pass: WhatsAppEventPass, tanglish: boolean): string {
  const when = `${formatEventDate(pass.startsAt)}, ${formatEventTime(pass.startsAt)}`;
  const lines = [
    tanglish ? "🎟️ *Ungal Event Pass Ready!*" : "🎟️ *Your Event Pass is Ready*",
    "",
    pass.attendeeName ? `*${pass.attendeeName}*` : "",
    `*Event:* ${pass.eventTitle}`,
    `*When:* ${when}`,
    pass.venue ? `*Venue:* ${pass.venue}` : "",
    pass.reference ? `*Reference:* ${pass.reference}` : "",
    "",
    tanglish
      ? "Entrance-la intha QR-a kaamingga. Download panna intha link-a open pannunga:"
      : "Please show this QR at the entrance. Open the link to view or save it:",
    `👉 ${pass.qrImageUrl}`,
    "",
    CSC_WHATSAPP_FOOTER,
  ];
  return lines.filter((l, i) => l !== "" || lines[i - 1] !== "").join("\n");
}
