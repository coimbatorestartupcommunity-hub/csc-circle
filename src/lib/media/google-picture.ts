import "server-only";

const MAX_BYTES = 2 * 1024 * 1024;
const TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

/** The address of a Google profile picture, or null for anything else. Members can edit the stored address. */
export function googlePictureUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value.trim());
    const isGoogle = /(^|\.)googleusercontent\.com$/i.test(url.hostname);
    return url.protocol === "https:" && isGoogle && !url.username && !url.password && !url.port ? url.toString() : null;
  } catch {
    return null;
  }
}

/** Loads a Google profile picture for our own address: pictures only, limited in size, and never another website. */
export async function loadGooglePicture(value: unknown): Promise<{ bytes: Uint8Array<ArrayBuffer>; type: string } | null> {
  const url = googlePictureUrl(value);
  if (!url) return null;
  try {
    const upstream = await fetch(url, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(5000) });
    const type = upstream.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
    const tooLarge = Number(upstream.headers.get("content-length") ?? 0) > MAX_BYTES;
    if (!upstream.ok || !upstream.body || tooLarge || !TYPES.has(type)) return null;

    const reader = upstream.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      size += part.value.byteLength;
      if (size > MAX_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(part.value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return { bytes, type };
  } catch {
    return null;
  }
}
