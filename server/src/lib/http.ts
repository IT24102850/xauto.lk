import type { NextFunction, Request, Response } from "express";
import { z, type ZodType } from "zod";
import mongoose from "mongoose";

export class HttpError extends Error {
  constructor(public status: number, message: string, public code = "error", public details?: unknown) {
    super(message);
  }
}

export const badRequest = (msg: string, details?: unknown) => new HttpError(400, msg, "bad_request", details);
export const unauthorized = (msg = "Please sign in to continue.") => new HttpError(401, msg, "unauthorized");
export const forbidden = (msg = "You don't have access to this.") => new HttpError(403, msg, "forbidden");
export const notFound = (what = "Resource") => new HttpError(404, `${what} not found.`, "not_found");
export const conflict = (msg: string) => new HttpError(409, msg, "conflict");

/** Parse and validate input; throws a 400 with field-level messages. */
export function parse<T>(schema: ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    const fields: Record<string, string> = {};
    for (const issue of result.error.issues) fields[issue.path.join(".") || "_"] ??= issue.message;
    throw badRequest("Please check the highlighted fields.", { fields });
  }
  return result.data;
}

export const objectId = z.string().refine((v) => mongoose.isValidObjectId(v), "Invalid id");

export function assertId(id: unknown, what = "Resource"): string {
  if (typeof id !== "string" || !mongoose.isValidObjectId(id)) throw notFound(what);
  return id;
}

export const paging = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(100).optional(),
  status: z.string().trim().max(40).optional(),
  sort: z.string().trim().max(40).optional(),
});

/** Escape user text before using it inside a RegExp. */
export const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
    return;
  }
  if (err instanceof mongoose.Error.ValidationError) {
    const fields = Object.fromEntries(Object.entries(err.errors).map(([k, v]) => [k, v.message]));
    res.status(400).json({ error: { code: "bad_request", message: "Please check the highlighted fields.", details: { fields } } });
    return;
  }
  if (typeof err === "object" && err && (err as { code?: number }).code === 11000) {
    const key = Object.keys((err as { keyValue?: object }).keyValue ?? {})[0] ?? "value";
    res.status(409).json({ error: { code: "conflict", message: `That ${key} is already in use.` } });
    return;
  }
  if (typeof err === "object" && err && (err as { type?: string }).type === "entity.too.large") {
    res.status(413).json({ error: { code: "too_large", message: "Request is too large." } });
    return;
  }
  console.error(`[${req.method} ${req.originalUrl}]`, err);
  res.status(500).json({ error: { code: "server_error", message: "Something went wrong on our side. Please try again." } });
}
