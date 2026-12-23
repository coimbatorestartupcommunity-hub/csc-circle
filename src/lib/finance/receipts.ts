import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { LooseClient } from "@/lib/finance/finance-settings";

// Our hosting refuses requests above 4.5 MB, so a larger limit could never work.
const MAX_RECEIPT_BYTES = 4 * 1024 * 1024;
const EXT: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

export interface ReceiptFile {
  bytes: Buffer;
  mime: string;
}

export async function readReceipt(value: FormDataEntryValue | null): Promise<{ error: string } | { error: null; receipt: ReceiptFile | null }> {
  if (!(value instanceof File) || value.size === 0) return { error: null, receipt: null };
  if (!EXT[value.type]) return { error: "The receipt must be a PDF, JPG, PNG or WebP file." };
  if (value.size > MAX_RECEIPT_BYTES) return { error: "The receipt must be 4 MB or smaller." };
  return { error: null, receipt: { bytes: Buffer.from(await value.arrayBuffer()), mime: value.type } };
}

/** Stores the file and links it to the expense. Returns false, with nothing left behind, when either step fails. */
export async function attachReceipt(db: LooseClient, eventId: string, expenseId: string, receipt: ReceiptFile): Promise<boolean> {
  const bucket = createAdminClient().storage.from("event-receipts");
  const path = `${eventId}/${expenseId}-${Date.now()}.${EXT[receipt.mime]}`;
  const { error: uploadError } = await bucket.upload(path, receipt.bytes, { contentType: receipt.mime });
  if (uploadError) {
    console.error("[finance] receipt upload failed:", uploadError);
    return false;
  }
  const { error } = await db
    .from("event_expenses")
    .update({ receipt_path: path, receipt_mime: receipt.mime, updated_at: new Date().toISOString() })
    .eq("id", expenseId)
    .eq("event_id", eventId);
  if (error) {
    console.error("[finance] receipt link failed:", error);
    await bucket.remove([path]).catch(() => undefined);
    return false;
  }
  return true;
}

export async function removeReceiptFile(path: string | null | undefined): Promise<void> {
  if (path) await createAdminClient().storage.from("event-receipts").remove([path]).catch(() => undefined);
}
