import { Router } from "express";
import type { Types } from "mongoose";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { Lead, Vehicle, Vendor, BODIES, CONDITIONS, FUELS, VEHICLE_TYPE_IDS } from "../models.js";
import { typeFromQuery } from "../taxonomy.js";
import { escapeRegex, notFound, objectId, parse, assertId } from "../lib/http.js";

export const publicRoutes = Router();

export const PUBLIC_FIELDS = "type condition make model variant year bodyType fuel transmission engineCc mileage color price images imageCredits photoBasis description features location vendor listedAt";

const Browse = z.object({
  q: z.string().trim().max(80).optional(),
  type: z.enum(VEHICLE_TYPE_IDS).optional().or(z.literal("").transform(() => undefined)),
  condition: z.enum(CONDITIONS).optional().or(z.literal("").transform(() => undefined)),
  body: z.enum(BODIES).optional().or(z.literal("").transform(() => undefined)),
  fuel: z.enum(FUELS).optional().or(z.literal("").transform(() => undefined)),
  minPrice: z.coerce.number().min(0).optional(),
  maxPrice: z.coerce.number().min(0).optional(),
  sort: z.enum(["featured", "price-low", "price-high", "year", "newest"]).default("featured"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(48).default(24),
});

/** Live marketplace search, shared by the browse page and the Claude connector. */
export async function browseVehicles(query: unknown) {
  const f = parse(Browse, query);
  const filter: Record<string, unknown> = { status: "active" };
  if (f.type) filter.type = f.type;
  if (f.condition) filter.condition = f.condition;
  if (f.body) filter.bodyType = f.body;
  if (f.fuel) filter.fuel = f.fuel;
  if (f.minPrice != null || f.maxPrice != null) filter.price = { ...(f.minPrice != null && { $gte: f.minPrice }), ...(f.maxPrice != null && { $lte: f.maxPrice }) };
  // A query that just names a type ("bikes", "tuk tuk") browses that type instead of text-matching it.
  const namedType = f.q ? typeFromQuery(f.q) : null;
  if (namedType) { if (!f.type) filter.type = namedType; f.q = undefined; }
  if (f.q) { const rx = new RegExp(escapeRegex(f.q), "i"); filter.$or = [{ make: rx }, { model: rx }, { variant: rx }, { description: rx }]; }
  const sort: Record<string, 1 | -1> = { "price-low": { price: 1 }, "price-high": { price: -1 }, year: { year: -1 }, newest: { listedAt: -1 }, featured: { views: -1, listedAt: -1 } }[f.sort] as Record<string, 1 | -1>;
  const [items, total] = await Promise.all([
    Vehicle.find(filter).select(PUBLIC_FIELDS).populate("vendor", "name city").sort(sort).skip((f.page - 1) * f.limit).limit(f.limit),
    Vehicle.countDocuments(filter),
  ]);
  return { items, total, page: f.page, pages: Math.max(1, Math.ceil(total / f.limit)) };
}
publicRoutes.get("/vehicles", async (req, res) => { res.json(await browseVehicles(req.query)); });

publicRoutes.get("/vehicles/:id", async (req, res) => {
  const id = assertId(req.params.id, "Vehicle");
  const v = await Vehicle.findOneAndUpdate({ _id: id, status: "active" }, { $inc: { views: 1 } }, { new: true })
    .select(PUBLIC_FIELDS).populate("vendor", "name city phone");
  if (!v) throw notFound("Vehicle");
  res.json({ vehicle: v });
});

publicRoutes.get("/vendors/:id", async (req, res) => {
  const id = assertId(req.params.id, "Dealership");
  const vendor = await Vendor.findOne({ _id: id, status: "approved" }).select("name city description phone");
  if (!vendor) throw notFound("Dealership");
  res.json({ vendor });
});

/* Enquiries from the landing page, showroom and marketplace all land in the CRM as leads. */
const inquiryLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 10, standardHeaders: "draft-8", legacyHeaders: false,
  message: { error: { code: "rate_limited", message: "You've sent several enquiries already. Please try again later." } } });
const Inquiry = z.object({
  name: z.string().trim().min(2, "Enter your name").max(80),
  email: z.string().trim().toLowerCase().email("Enter a valid email").max(160),
  phone: z.string().trim().max(30).optional(),
  message: z.string().trim().max(2000).optional(),
  vehicleId: objectId.optional().or(z.literal("").transform(() => undefined)),
  vehicleLabel: z.string().trim().max(160).optional(),
  topic: z.string().trim().max(80).optional(),
  preferredDate: z.coerce.date().optional().or(z.literal("").transform(() => undefined)),
  source: z.enum(["website", "showroom", "marketplace"]).default("website"),
  website: z.string().max(0, "Spam detected").optional(), // honeypot: real users never fill this
});

publicRoutes.post("/inquiries", inquiryLimiter, async (req, res) => {
  const d = parse(Inquiry, req.body);
  let vendor: Types.ObjectId | undefined, value = 0, label = d.vehicleLabel;
  if (d.vehicleId) {
    const v = await Vehicle.findOne({ _id: d.vehicleId, status: { $in: ["active", "reserved"] } }).select("vendor price make model year");
    if (v) { vendor = v.vendor; value = v.price; label = `${v.year} ${v.make} ${v.model}`; }
  }
  const lead = await Lead.create({
    vendor, vehicle: d.vehicleId, vehicleLabel: label, name: d.name, email: d.email, phone: d.phone,
    message: d.message, topic: d.topic, preferredDate: d.preferredDate, source: d.source, value,
    user: req.user?._id, // signed-in buyers can follow their enquiries from /account/
  });
  res.status(201).json({ ok: true, reference: String(lead._id).slice(-6).toUpperCase(), message: "Thanks — our team will be in touch shortly." });
});
