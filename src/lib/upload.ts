/**
 * Listing photo uploads.
 *
 * The browser does the heavy lifting: decode, downscale to a sane edge, re-encode as WebP.
 * A 6 MB phone photo lands at roughly 150 KB, which keeps the Atlas cluster small and the
 * upload quick on a mobile connection — and it means the API needs no native image library.
 * The server still enforces its own type and size limits; this is not a trust boundary.
 */
import { ApiError } from "./api";

export interface Upload { url: string; bytes: number }

const MAX_EDGE = 1600;
const QUALITY = 0.82;
export const ACCEPT = "image/jpeg,image/png,image/webp";

/** Decodes with EXIF rotation applied, so portrait phone photos don't arrive sideways. */
async function decode(file: File): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new ApiError(0, "That file isn't an image this browser can read. JPEG, PNG or WebP works best.", "decode");
  }
}

/** Downscales to fit MAX_EDGE and re-encodes. Falls back to the original bytes if WebP is unavailable. */
export async function shrink(file: File): Promise<{ blob: Blob; type: string }> {
  const bitmap = await decode(file);
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) { bitmap.close(); return { blob: file, type: file.type }; }
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", QUALITY));
  // Safari below 14 can't encode WebP; sending the original is still within the server's limits.
  if (!blob) return { blob: file, type: file.type };
  return { blob, type: "image/webp" };
}

export async function uploadImage(file: File, signal?: AbortSignal): Promise<Upload> {
  const { blob, type } = await shrink(file);
  if (blob.size > 2 * 1024 * 1024) {
    throw new ApiError(0, `"${file.name}" is still too large after resizing. Try a smaller photo.`, "too_large");
  }
  let res: Response;
  try {
    res = await fetch("/api/uploads", {
      method: "POST", credentials: "same-origin", signal, body: blob,
      headers: { "content-type": type, "x-requested-with": "xauto" },
    });
  } catch (err) {
    if ((err as Error).name === "AbortError") throw err;
    throw new ApiError(0, "Couldn't reach the server to upload that photo.", "network");
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, json?.error?.message ?? `Upload failed (${res.status})`, json?.error?.code);
  return json as Upload;
}
