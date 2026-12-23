/**
 * Master switch for automatic WhatsApp messages (codes, passes, alerts, agent replies).
 *
 * On only when NEXT_PUBLIC_WHATSAPP_ENABLED is "true". Set it after the Meta values used by
 * src/lib/services/whatsapp-gateway.ts are in place. The admin lock can still pause sending until a chosen time.
 * Safe to import from client components.
 */
export const WHATSAPP_SENDING_ENABLED: boolean = process.env.NEXT_PUBLIC_WHATSAPP_ENABLED === "true";
