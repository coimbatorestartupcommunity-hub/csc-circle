/** Our hosting refuses any request above 4.5 MB before it reaches the site, so uploads are kept safely below that. */
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

const TOO_LARGE = "This file is too large. Please choose one smaller than 4 MB.";

async function encode(bitmap: ImageBitmap, scale: number, quality: number): Promise<Blob | null> {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const webp = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", quality));
  if (webp?.type === "image/webp") return webp;
  // Older Safari cannot write WebP. JPEG has no transparency, so put white behind the picture.
  context.globalCompositeOperation = "destination-over";
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
}

/** Returns the file unchanged when it is small enough. A larger photo is re-saved smaller; a larger document is refused. */
export async function fitForUpload(file: File, maxBytes = MAX_UPLOAD_BYTES): Promise<File> {
  if (file.size <= maxBytes) return file;
  if (!file.type.startsWith("image/")) throw new Error(TOO_LARGE);
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error(TOO_LARGE);
  }
  try {
    const start = Math.min(1, 3000 / Math.max(bitmap.width, bitmap.height));
    for (const [shrink, quality] of [[1, 0.9], [1, 0.8], [0.8, 0.8], [0.6, 0.75], [0.4, 0.7]]) {
      const blob = await encode(bitmap, start * shrink, quality);
      if (blob && blob.size <= maxBytes) {
        const extension = blob.type === "image/webp" ? "webp" : "jpg";
        return new File([blob], `${file.name.replace(/\.[^.]+$/, "") || "photo"}.${extension}`, { type: blob.type });
      }
    }
  } finally {
    bitmap.close();
  }
  throw new Error(TOO_LARGE);
}
