/**
 * Listing photos.
 *
 * Files live in GridFS on the same Atlas cluster as everything else: Render's disk is wiped
 * on every deploy, and an object store would mean another service and another set of secrets.
 * Stored references are site-relative ("/api/uploads/<id>.webp"), so the same database works
 * from localhost, a preview deploy and production without rewriting rows.
 */
import mongoose from "mongoose";
import { z } from "zod";
import { badRequest } from "./http.js";

export const MAX_BYTES = 2 * 1024 * 1024;
export const MAX_IMAGES = 20;

/** What the browser is allowed to send, and what we name the file once it is stored. */
const TYPES: Record<string, { ext: string; sniff: (b: Buffer) => boolean }> = {
  "image/webp": { ext: "webp", sniff: (b) => b.length > 12 && b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP" },
  "image/jpeg": { ext: "jpg", sniff: (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  "image/png": { ext: "png", sniff: (b) => b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
};

/**
 * A photo reference: either an absolute http(s) URL a dealer pasted, or a same-origin path
 * we serve ourselves. Rejects protocol-relative ("//evil.com") and traversal, so a path can
 * never point off-site.
 */
export const imageRef = z.string().trim().max(600).refine(
  (v) => (/^https?:\/\/\S+$/i.test(v) && !v.includes(" ")) || (v.startsWith("/") && !v.startsWith("//") && !v.includes("..")),
  "Use an https:// address or an uploaded photo",
);

export const bucket = () =>
  new mongoose.mongo.GridFSBucket(mongoose.connection.db!, { bucketName: "uploads" });

/** Validates the declared content type against the bytes themselves, so an .exe can't arrive as a .webp. */
export function checkImage(contentType: string | undefined, body: unknown): { ext: string; buf: Buffer } {
  const type = (contentType ?? "").split(";")[0].trim().toLowerCase();
  const spec = TYPES[type];
  if (!spec) throw badRequest("Upload a WebP, JPEG or PNG image.");
  if (!Buffer.isBuffer(body) || body.length === 0) throw badRequest("The image was empty.");
  if (body.length > MAX_BYTES) throw badRequest("That image is too large. Keep photos under 2 MB.");
  if (!spec.sniff(body)) throw badRequest("That file is not a valid image.");
  return { ext: spec.ext, buf: body };
}

export const uploadTypes = Object.keys(TYPES);

/** Removes stored files for any reference that points at our own uploads. Safe to call with URLs. */
export async function deleteUploads(refs: readonly string[] = []) {
  const ids = refs
    .map((r) => /^\/api\/uploads\/([a-f0-9]{24})\./i.exec(r)?.[1])
    .filter((v): v is string => !!v);
  if (!ids.length) return;
  const gfs = bucket();
  await Promise.all(ids.map(async (id) => {
    try { await gfs.delete(new mongoose.Types.ObjectId(id)); } catch { /* already gone */ }
  }));
}
