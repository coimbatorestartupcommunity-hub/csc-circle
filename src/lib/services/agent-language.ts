/**
 * Language policy for the WhatsApp agent: it speaks English or Tanglish (Tamil written in English
 * letters) and never replies in Tamil script. Tamil-script INPUT is understood and answered in Tanglish.
 */
export const TAMIL_SCRIPT = /[\u0B80-\u0BFF]/;

export function containsTamilScript(text: string): boolean {
  return TAMIL_SCRIPT.test(text);
}

/** True for a non-empty string reply that contains no Tamil script (used to vet AI model output). */
export function isAcceptableAgentReply(reply: unknown): reply is string {
  return typeof reply === "string" && reply.trim().length > 0 && !containsTamilScript(reply);
}
