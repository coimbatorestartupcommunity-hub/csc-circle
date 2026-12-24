/**
 * Whether the member has confirmed the number on the profile with a WhatsApp code. Only the server can set this mark, and
 * it disappears when the number changes. Details that members can edit themselves are never used for it.
 */
export function hasConfirmedPhone(profile: { whatsapp?: string | null; consent?: unknown } | null | undefined): boolean {
  const consent = profile?.consent as Record<string, unknown> | null | undefined;
  return Boolean(profile?.whatsapp) && String(consent?.phone_verified ?? "") === "true";
}
