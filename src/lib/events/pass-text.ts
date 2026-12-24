/**
 * What an attendee scans, uploads or types at the online check-in: the QR code of the pass, a check-in link, the pass
 * reference, or the email address of the registration. Everything becomes one key that the server can look up.
 */
export type PassKey = { by: "pass_token" | "reference" | "source_email"; value: string };

export function passKeyFromText(input: unknown): PassKey | null {
  let text = typeof input === "string" ? input.trim() : "";
  if (!text || text.length > 4000) return null;

  if (text.startsWith("{")) {
    try {
      const parsed = JSON.parse(text) as { ref?: unknown; token?: unknown };
      text = String(parsed.ref ?? parsed.token ?? "").trim();
    } catch {
      return null;
    }
  }
  const inLink = text.match(/(?:[?&]token=|\/meet-access\/)([a-f0-9]{32,64})/i);
  if (inLink) text = inLink[1];

  if (/^[a-f0-9]{32,64}$/i.test(text)) return { by: "pass_token", value: text };
  if (/^CSC-EVT-[A-Z0-9-]{4,64}$/i.test(text)) return { by: "reference", value: text.toUpperCase() };
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text) && text.length <= 254) return { by: "source_email", value: text.toLowerCase() };
  return null;
}
