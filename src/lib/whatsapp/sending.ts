/**
 * Master switch for automatic WhatsApp messages (codes, passes, alerts, agent replies).
 *
 * No WhatsApp provider is connected right now, so this is off: screens do not offer WhatsApp codes and nothing is
 * queued for later delivery. To connect a provider, implement src/lib/services/whatsapp-gateway.ts and set this to true.
 * Safe to import from client components.
 */
export const WHATSAPP_SENDING_ENABLED: boolean = false;
