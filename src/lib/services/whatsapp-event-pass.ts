import "server-only";
import { isWhatsAppUserId } from "@/lib/whatsapp/meta-webhook";
import { createAdminClient } from "@/lib/supabase/admin";
import { read } from "@/lib/supabase/read";
import { phoneKey } from "@/lib/phone/key";
import { CSC_WHATSAPP_FOOTER } from "@/lib/whatsapp/footer";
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
  /** The pass page, where a guest can ask for introductions. */
  passUrl: string;
}

/**
 * Finds the sender's newest confirmed upcoming event pass, by the WhatsApp number used at registration
 * (guest checkout) or on the member's profile. Null when nothing matches. "unreadable" when the lookup failed: somebody who
 * has booked must never be told that there is no pass.
 */
export async function findEventPassForPhone(phone: string): Promise<WhatsAppEventPass | "unreadable" | null> {
  if (isWhatsAppUserId(phone)) return null;
  const number = phoneKey(phone);
  if (number.length < 11) return null;
  try {
    const admin = createAdminClient();
    const ids = new Set<string>();

    const paid = await read(admin
      .from("paid_event_registrations")
      .select("id,whatsapp")
      .ilike("whatsapp", `%${number.slice(-5)}%`)
      .limit(100));
    const paidIds = paid.filter((r) => phoneKey(r.whatsapp) === number).map((r) => r.id);

    const accounts = (await read(admin.rpc("csc_accounts_for_phone", { p_phone: number }))) ?? [];
    // Once a number is confirmed on an account, other accounts that merely list it do not count.
    const confirmed = accounts.filter((account) => account.verified);
    const userIds = (confirmed.length ? confirmed : accounts).map((account) => account.account_id);

    if (!paidIds.length && !userIds.length) return null;

    const filters: string[] = [];
    if (paidIds.length) filters.push(`paid_registration_id.in.(${paidIds.join(",")})`);
    if (userIds.length) filters.push(`user_id.in.(${userIds.join(",")})`);

    const regs = await read(admin
      .from("event_registrations")
      .select("id,reference,attendee_name,pass_token,event_id,status,created_at")
      .or(filters.join(","))
      .eq("status", "confirmed")
      .not("pass_token", "is", null)
      .order("created_at", { ascending: false })
      .limit(10));
    regs.forEach((r) => ids.add(r.event_id as string));
    if (!regs.length) return null;

    const events = await read(admin
      .from("events")
      .select("id,title,starts_at,venue,status")
      .in("id", Array.from(ids))
      .eq("status", "published"));
    const now = Date.now();
    const upcoming = events.filter((e) => Date.parse(String(e.starts_at)) > now - 6 * 3600_000);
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
        passUrl: `${SITE}/profile/events/${reg.id}`,
      };
    }
    return null;
  } catch (error) {
    console.error("[whatsapp] event pass:", error instanceof Error ? error.message : error);
    return "unreadable";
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
    pass.qrImageUrl,
    "",
    tanglish ? "🤝 *Yaara meet pannanum?* Unga pass-la enna thedureenga nu sollunga, naanga moonu pera introduce pannrom:" : "🤝 *Meet the right people:* say on your pass what you are looking for, and we introduce three guests to you:",
    pass.passUrl,
    "",
    CSC_WHATSAPP_FOOTER,
  ];
  return lines.filter((l, i) => l !== "" || lines[i - 1] !== "").join("\n");
}
