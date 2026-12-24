import { OFFLINE_MESSAGE } from "@/lib/client/request";

/** The file name the server chose, for example from: attachment; filename="CSC_Members.csv" */
function fileName(disposition: string | null, fallback: string): string {
  return disposition?.match(/filename="([^"]+)"/)?.[1] ?? fallback;
}

/**
 * Saves a file from our own API. Unlike a plain link, a refused or failed download never opens a page of code: it
 * throws an Error whose message can be shown to the person.
 */
export async function downloadFile(url: string, fallback = "The file could not be created. Please try again.", init: RequestInit = {}): Promise<void> {
  let response: Response;
  try {
    response = await fetch(url, { cache: "no-store", ...init });
  } catch {
    throw new Error(OFFLINE_MESSAGE);
  }
  if (!response.ok || response.headers.get("content-type")?.includes("application/json")) {
    const body = (await response.json().catch(() => null)) as { error?: unknown } | null;
    throw new Error(typeof body?.error === "string" && body.error ? body.error : fallback);
  }
  const blob = await response.blob().catch(() => null);
  if (!blob?.size) throw new Error(fallback);
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = fileName(response.headers.get("content-disposition"), "download");
  document.body.append(link);
  link.click();
  link.remove();
  // Some browsers read the file a moment after the click.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}
