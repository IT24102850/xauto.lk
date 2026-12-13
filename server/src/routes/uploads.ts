/**
 * Listing photo storage.
 *
 *   POST /api/uploads      raw image body, dealers and admins only → { url }
 *   GET  /api/uploads/:id  public, immutable, streamed straight out of GridFS
 *
 * The browser downscales and re-encodes before sending (see src/lib/upload.ts on the
 * frontend), so what arrives here is already small; the limits below are the backstop.
 */
import { Router, raw } from "express";
import mongoose from "mongoose";
import rateLimit from "express-rate-limit";
import { MAX_BYTES, bucket, checkImage, uploadTypes } from "../lib/images.js";
import { badRequest, forbidden, notFound, unauthorized } from "../lib/http.js";

export const uploads = Router();

/** Served straight from the database and content-addressed, so it can cache forever. */
uploads.get("/:id", async (req, res) => {
  const [, id, ext] = /^([a-f0-9]{24})\.(webp|jpg|png)$/i.exec(req.params.id) ?? [];
  if (!id) throw notFound("Image");
  const _id = new mongoose.Types.ObjectId(id);
  const file = await mongoose.connection.db!.collection("uploads.files").findOne({ _id });
  if (!file) throw notFound("Image");

  res.setHeader("Content-Type", file.metadata?.contentType ?? file.contentType ?? `image/${ext === "jpg" ? "jpeg" : ext}`);
  res.setHeader("Content-Length", String(file.length));
  res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
  res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
  bucket().openDownloadStream(_id)
    .on("error", () => res.destroy())
    .pipe(res);
});

/** Uploading is cheap per request but writes to the database, so it gets its own budget. */
const limiter = rateLimit({ windowMs: 60 * 1000, limit: 60, standardHeaders: "draft-8", legacyHeaders: false });

uploads.post("/", limiter, raw({ type: uploadTypes, limit: MAX_BYTES }), async (req, res) => {
  if (!req.user) throw unauthorized();
  if (req.user.role !== "vendor" && req.user.role !== "admin") throw forbidden("Only dealers can upload photos.");
  // raw() leaves an empty object when the content type did not match anything it accepts.
  if (!Buffer.isBuffer(req.body)) throw badRequest("Upload a WebP, JPEG or PNG image.");

  const { ext, buf } = checkImage(req.headers["content-type"], req.body);
  // The driver no longer takes contentType as a write option, so it rides along in metadata.
  const contentType = ext === "jpg" ? "image/jpeg" : `image/${ext}`;
  const stream = bucket().openUploadStream(`${Date.now()}.${ext}`, {
    metadata: { contentType, by: req.user._id, vendor: req.user.vendor ?? null, at: new Date() },
  });
  await new Promise<void>((resolve, reject) => {
    stream.on("error", reject).on("finish", () => resolve());
    stream.end(buf);
  });
  res.status(201).json({ url: `/api/uploads/${stream.id}.${ext}`, bytes: buf.length });
});
