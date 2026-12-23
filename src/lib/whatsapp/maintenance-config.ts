/**
 * Default pause for WhatsApp messages, the assistant and mobile number codes: until 29 December 2026, 12:00 AM IST.
 * On the server the lock saved by an admin decides (see src/lib/whatsapp/pause.ts); this is the fallback and what
 * browser components use to avoid offering codes too early.
 */
const FIXED_UNLOCK_EPOCH_MS = 1798482600000;

export const WHATSAPP_MAINTENANCE_LOCK = {
  FIXED_UNLOCK_EPOCH_MS,

  isLocked(overrideEpoch?: number | null): boolean {
    return Date.now() < (overrideEpoch ?? this.FIXED_UNLOCK_EPOCH_MS);
  },

  getNotice(overrideReason?: string, overrideTamil?: string, unlockEpochMs: number = FIXED_UNLOCK_EPOCH_MS) {
    const when = new Date(unlockEpochMs).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit",
    });
    return {
      title: "WhatsApp Services Under Scheduled Maintenance",
      tamilTitle: overrideTamil || "WhatsApp சேவைகள் பராமரிப்பில் உள்ளன",
      message: overrideReason || `Our WhatsApp assistant and mobile number codes are paused. They start again on ${when} IST.`,
      tamilMessage: "எங்கள் WhatsApp உதவியாளர் மற்றும் மொபைல் எண் சரிபார்ப்பு தற்காலிகமாக நிறுத்தப்பட்டுள்ளது. குறிப்பிட்ட நேரத்தில் தானாகவே மீண்டும் தொடங்கும்.",
      unlocksAt: `${when} IST`,
    };
  },
};
