import "server-only";
import { getWhatsAppLockConfig } from "@/lib/services/system-settings";
import { WHATSAPP_SENDING_ENABLED } from "@/lib/whatsapp/sending";

/** True while the admin's WhatsApp lock is on. It ends by itself at the saved unlock time. */
export async function isWhatsAppPaused(): Promise<boolean> {
  const lock = await getWhatsAppLockConfig();
  return lock.locked && Date.now() < lock.unlockEpochMs;
}

/** Whether codes can be sent on WhatsApp now. Pages pass this to the browser, so that it always follows the admin's switch. */
export async function areWhatsAppCodesAvailable(): Promise<boolean> {
  return WHATSAPP_SENDING_ENABLED && !(await isWhatsAppPaused());
}
