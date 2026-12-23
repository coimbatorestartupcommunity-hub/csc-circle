import "server-only";
import { getWhatsAppLockConfig } from "@/lib/services/system-settings";

/** True while the admin's WhatsApp lock is on. It ends by itself at the saved unlock time. */
export async function isWhatsAppPaused(): Promise<boolean> {
  const lock = await getWhatsAppLockConfig();
  return lock.locked && Date.now() < lock.unlockEpochMs;
}
