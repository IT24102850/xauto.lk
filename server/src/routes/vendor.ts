import mongoose from "mongoose";
import { Router, type Request } from "express";
import { z } from "zod";
import {
  APPT_TYPES, Appointment, BODIES, CONDITIONS, EXPENSE_CATEGORIES, Expense, FUELS, Invoice, TRANSMISSIONS, VEHICLE_TYPE_IDS, LEAD_STAGES, Lead, Sale, Vehicle, Vendor, getSettings, nextNumber,
} from "../models.js";
import { audit } from "../lib/audit.js";
import { requireApprovedVendor, requireRole } from "../lib/auth.js";
import { crud } from "../lib/crud.js";
import { MAX_IMAGES, deleteUploads, imageRef } from "../lib/images.js";
import { HttpError, assertId, badRequest, conflict, escapeRegex, notFound, objectId, paging, parse } from "../lib/http.js";
import { vendorMetrics } from "../lib/metrics.js";
import { typeSpec } from "../taxonomy.js";

export const vendor = Router();
vendor.use(requireRole("vendor"));

const opt = <T extends z.ZodTypeAny>(s: T) => s.optional().or(z.literal("").transform(() => undefined));
const str = (max: number) => z.string().trim().max(max);
const scope = (req: Request) => ({ vendor: req.vendorId });

/* ── Profile (also reachable while the dealership is pending review) ──── */
const Profile = z.object({
  name: str(120).min(2).optional(), phone: opt(str(30)), email: opt(z.string().trim().toLowerCase().email()), city: opt(str(80)),
  address: opt(str(240)), registrationNo: opt(str(60)), description: opt(str(2000)),
});
vendor.get("/profile", async (req, res) => {
  const v = await Vendor.findById(req.user!.vendor);
  if (!v) throw notFound("Dealership");
  res.json({ vendor: v });
});
vendor.patch("/profile", async (req, res) => {
  const v = await Vendor.findById(req.user!.vendor);
  if (!v) throw notFound("Dealership");
  v.set(parse(Profile, req.body));
  await v.save();
  await audit(req, "vendor.profile_update", "Vendor", v._id, "Updated dealership profile");
  res.json({ vendor: v });
});

/* Everything below needs an approved dealership. */
vendor.use(requireApprovedVendor);

vendor.get("/dashboard", async (req, res) => {
  const months = parse(z.object({ months: z.coerce.number().int().min(3).max(24).default(12) }), req.query).months;
  res.json(await vendorMetrics(req.vendorId!, months));
});

/* ── Inventory ────────────────────────────────────────────────────────── */
const VehicleBase = z.object({
  stockNo: opt(str(40)), vin: opt(str(40)),
  make: str(60).min(1, "Make is required"), model: str(80).min(1, "Model is required"), variant: opt(str(80)),
  year: z.coerce.number().int().min(1950).max(new Date().getFullYear() + 1),
  type: z.enum(VEHICLE_TYPE_IDS).default("car"), condition: z.enum(CONDITIONS).default("Used"),
  bodyType: opt(z.enum(BODIES)), fuel: opt(z.enum(FUELS)), transmission: opt(z.enum(TRANSMISSIONS)),
  engineCc: opt(z.coerce.number().int().min(0).max(100_000)), mileage: opt(z.coerce.number().int().min(0).max(2_000_000)), color: opt(str(40)),
  price: z.coerce.number().min(0).max(5e10), costPrice: z.coerce.number().min(0).max(5e10).default(0),
  images: z.array(imageRef).max(MAX_IMAGES).default([]),
  description: opt(str(5000)), features: z.array(str(80)).max(40).default([]), location: opt(str(80)),
});
/**
 * Keep a listing's specs consistent with its vehicle type: the body style must belong to the type,
 * and fields that don't apply (a bicycle's fuel, a boat's mileage) are never stored.
 * When an edit changes the type, specs left over from the old type are cleared.
 */
function fitSpecs(data: Record<string, any>, current?: { type?: string; bodyType?: string | null }) {
  const spec = typeSpec(data.type ?? current?.type);
  const typeChanged = "type" in data && data.type !== current?.type;
  const body = "bodyType" in data ? data.bodyType : current?.bodyType;
  if (body && !spec.bodies.includes(body)) {
    if ("bodyType" in data) throw badRequest("Please check the highlighted fields.", { fields: { bodyType: `Pick a ${spec.one.toLowerCase()} body style` } });
    data.bodyType = undefined;
  }
  const applies = { fuel: spec.fuel, transmission: spec.gearbox, mileage: spec.mileage, engineCc: spec.engine };
  for (const [k, on] of Object.entries(applies)) if (!on && (k in data || typeChanged)) data[k] = undefined;
}
// Vendors may move a car between draft / submitted / live / reserved; "active" needs admin approval unless auto-approve is on.
const vendorStatus = z.enum(["draft", "pending", "active", "reserved"]);
crud(vendor, {
  path: "/vehicles", label: "Vehicle", model: Vehicle, scope,
  create: VehicleBase.extend({ status: vendorStatus.default("draft") }),
  update: VehicleBase.partial().extend({ status: vendorStatus.optional() }),
  search: ["make", "model", "variant", "stockNo", "vin"],
  async beforeCreate(_req, data) {
    fitSpecs(data);
    if (data.status === "active") return { status: (await getSettings()).autoApproveListings ? "active" : "pending", listedAt: new Date() };
    return {};
  },
  async beforeUpdate(_req, doc, data) {
    if (doc.status === "sold") throw conflict("Sold vehicles can't be edited. Cancel the sale first.");
    fitSpecs(data, doc);
    // A photo dropped from the list is no longer reachable, so reclaim its storage.
    if (data.images) {
      const kept = new Set<string>(data.images);
      void deleteUploads((doc.images ?? []).filter((u: string) => !kept.has(u)));
      // Attribution is keyed by position, so re-align it on the new order and drop any
      // credit whose photo has gone. A licensed photo without its credit is a licence breach.
      const was: string[] = doc.images ?? [];
      const byUrl = new Map((doc.imageCredits ?? []).map((c: any) => [was[c.index], c]));
      doc.imageCredits = data.images
        .map((u: string, index: number) => { const c: any = byUrl.get(u); return c ? { index, author: c.author, licence: c.licence, source: c.source } : null; })
        .filter(Boolean);
      // Once every borrowed photo is gone, these are the dealer's own pictures.
      if (!doc.imageCredits.length) doc.photoBasis = undefined;
    }
    if (data.status === "active" && !["active", "reserved"].includes(doc.status)) {
      data.status = (await getSettings()).autoApproveListings ? "active" : "pending";
    }
    if (data.status === "active" && !doc.listedAt) doc.listedAt = new Date();
    // Any content change on a live listing goes back to review unless auto-approve is on.
    const contentChanged = ["type", "make", "model", "year", "price", "description", "images"].some((k) => k in data);
    if (doc.status === "active" && contentChanged && !(await getSettings()).autoApproveListings && !("status" in data)) {
      if ("price" in data && Object.keys(data).length === 1) return; // price-only edits stay live
      data.status = "pending";
    }
  },
  canDelete: (doc) => (doc.status === "sold" ? "Sold vehicles are kept for your records and can't be deleted." : null),
  // Photos we host are the listing's own; nothing else points at them once it's gone.
  afterDelete: (doc) => deleteUploads(doc.images),
});

/* ── Leads / CRM ──────────────────────────────────────────────────────── */
const LeadBase = z.object({
  name: str(80).min(2, "Enter the customer's name"), email: opt(z.string().trim().toLowerCase().email()), phone: opt(str(30)),
  vehicle: opt(objectId), vehicleLabel: opt(str(160)),
  source: z.enum(["website", "showroom", "marketplace", "walk-in", "phone", "referral", "other"]).default("walk-in"),
  stage: z.enum(LEAD_STAGES).default("new"), message: opt(str(4000)), value: z.coerce.number().min(0).default(0),
  nextFollowUp: opt(z.coerce.date()), lostReason: opt(str(300)),
});
crud(vendor, {
  path: "/leads", label: "Lead", model: Lead, scope, statusField: "stage",
  create: LeadBase, update: LeadBase.partial(),
  search: ["name", "email", "phone", "vehicleLabel"],
  populate: [{ path: "vehicle", select: "make model year price" }],
  sort: { updatedAt: -1 },
});
vendor.post("/leads/:id/notes", async (req, res) => {
  const { text } = parse(z.object({ text: str(2000).min(1, "Write a note") }), req.body);
  const lead = await Lead.findOne({ _id: assertId(req.params.id, "Lead"), vendor: req.vendorId });
  if (!lead) throw notFound("Lead");
  lead.notes.push({ text, by: req.user!._id, byName: req.user!.name, at: new Date() });
  if (lead.stage === "new") lead.stage = "contacted";
  await lead.save();
  res.status(201).json({ item: lead });
});

/* ── Appointments ─────────────────────────────────────────────────────── */
const ApptBase = z.object({
  customerName: str(80).min(2), phone: opt(str(30)), lead: opt(objectId), vehicle: opt(objectId),
  type: z.enum(APPT_TYPES).default("test_drive"), scheduledAt: z.coerce.date(), durationMin: z.coerce.number().int().min(15).max(480).default(45),
  status: z.enum(["scheduled", "completed", "cancelled", "no_show"]).default("scheduled"), notes: opt(str(1000)),
});
crud(vendor, {
  path: "/appointments", label: "Appointment", model: Appointment, scope,
  create: ApptBase, update: ApptBase.partial(), search: ["customerName", "phone"],
  populate: [{ path: "vehicle", select: "make model year" }], sort: { scheduledAt: 1 },
  async beforeCreate(req, data) {
    if (data.vehicle && !(await Vehicle.exists({ _id: data.vehicle, vendor: req.vendorId }))) throw badRequest("That vehicle isn't in your inventory.");
    const clash = data.vehicle && await Appointment.exists({
      vendor: req.vendorId, vehicle: data.vehicle, status: "scheduled",
      scheduledAt: { $gt: new Date(+data.scheduledAt - data.durationMin * 60000), $lt: new Date(+data.scheduledAt + data.durationMin * 60000) },
    });
    if (clash) throw conflict("That vehicle already has an appointment at this time.");
    if (data.lead) await Lead.updateOne({ _id: data.lead, vendor: req.vendorId, stage: { $in: ["new", "contacted", "qualified"] } }, { stage: "test_drive" });
    return {};
  },
});

/* ── Sales ────────────────────────────────────────────────────────────── */
const SaleBase = z.object({
  vehicle: objectId, lead: opt(objectId),
  customer: z.object({ name: str(80).min(2, "Enter the buyer's name"), email: opt(z.string().trim().toLowerCase().email()), phone: opt(str(30)), nic: opt(str(20)), address: opt(str(240)) }),
  salePrice: z.coerce.number().min(0), discount: z.coerce.number().min(0).default(0),
  tradeIn: z.object({ description: opt(str(200)), value: z.coerce.number().min(0).default(0) }).default({ value: 0 }),
  financing: z.object({ provider: opt(str(80)), amount: z.coerce.number().min(0).default(0) }).default({ amount: 0 }),
  notes: opt(str(2000)),
});
crud(vendor, {
  path: "/sales", label: "Sale", model: Sale, scope,
  create: SaleBase, update: SaleBase.omit({ vehicle: true }).partial(),
  search: ["number", "customer.name", "customer.phone"],
  populate: [{ path: "vehicle", select: "make model year price stockNo" }],
  async beforeCreate(req, data) {
    const v = await Vehicle.findOne({ _id: data.vehicle, vendor: req.vendorId });
    if (!v) throw badRequest("That vehicle isn't in your inventory.");
    if (v.status === "sold") throw conflict("That vehicle is already sold.");
    if (await Sale.exists({ vehicle: v._id, status: { $in: ["draft", "confirmed"] } })) throw conflict("There's already an open sale for this vehicle.");
    return { number: await nextNumber("SO"), costAtSale: v.costPrice ?? 0 };
  },
  beforeUpdate(_req, doc) { if (doc.status !== "draft") throw conflict("Only draft sales can be edited."); },
  canDelete: (doc) => (doc.status === "draft" ? null : "Only draft sales can be deleted. Cancel it instead."),
});

async function loadSale(req: Request) {
  const sale = await Sale.findOne({ _id: assertId(req.params.id, "Sale"), vendor: req.vendorId });
  if (!sale) throw notFound("Sale");
  return sale;
}
vendor.post("/sales/:id/confirm", async (req, res) => {
  const sale = await loadSale(req);
  if (sale.status !== "draft") throw conflict("Only draft sales can be confirmed.");
  const v = await Vendor.findById(req.vendorId).select("commissionRate");
  sale.status = "confirmed"; sale.confirmedAt = new Date();
  sale.commission = Math.round((sale.salePrice - (sale.discount ?? 0)) * (v?.commissionRate ?? 0));
  await sale.save();
  await Vehicle.updateOne({ _id: sale.vehicle }, { status: "reserved" });
  if (sale.lead) await Lead.updateOne({ _id: sale.lead, vendor: req.vendorId }, { stage: "won" });
  await audit(req, "sale.confirm", "Sale", sale._id, `Confirmed sale ${sale.number}`);
  res.json({ item: sale });
});
vendor.post("/sales/:id/deliver", async (req, res) => {
  const sale = await loadSale(req);
  if (sale.status !== "confirmed") throw conflict("Confirm the sale before marking it delivered.");
  sale.status = "delivered"; sale.deliveredAt = new Date();
  await sale.save();
  await Vehicle.updateOne({ _id: sale.vehicle }, { status: "sold", soldAt: new Date() });
  await audit(req, "sale.deliver", "Sale", sale._id, `Delivered ${sale.number}`);
  res.json({ item: sale });
});
vendor.post("/sales/:id/cancel", async (req, res) => {
  const sale = await loadSale(req);
  if (sale.status === "cancelled") throw conflict("This sale is already cancelled.");
  const wasDelivered = sale.status === "delivered";
  sale.status = "cancelled";
  await sale.save();
  await Vehicle.updateOne({ _id: sale.vehicle }, { status: "active", ...(wasDelivered && { soldAt: null }) });
  await Invoice.updateMany({ sale: sale._id, status: "unpaid" }, { status: "void" });
  await audit(req, "sale.cancel", "Sale", sale._id, `Cancelled ${sale.number}`);
  res.json({ item: sale });
});

/* ── Invoices ─────────────────────────────────────────────────────────── */
const Item = z.object({ description: str(200).min(1), qty: z.coerce.number().int().min(1).default(1), unitPrice: z.coerce.number().min(0) });
vendor.get("/invoices", async (req, res) => {
  const p = parse(paging.extend({ status: z.enum(["unpaid", "partial", "paid", "void", "all"]).default("all") }), req.query);
  const filter: Record<string, unknown> = { vendor: req.vendorId, ...(p.status !== "all" && { status: p.status }) };
  if (p.q) { const rx = new RegExp(escapeRegex(p.q), "i"); filter.$or = [{ number: rx }, { "customer.name": rx }, { "customer.phone": rx }]; }
  const [items, total] = await Promise.all([Invoice.find(filter).sort({ issuedAt: -1 }).skip((p.page - 1) * p.limit).limit(p.limit), Invoice.countDocuments(filter)]);
  res.json({ items, total, page: p.page, pages: Math.max(1, Math.ceil(total / p.limit)) });
});
vendor.get("/invoices/:id", async (req, res) => {
  const inv = await Invoice.findOne({ _id: assertId(req.params.id, "Invoice"), vendor: req.vendorId }).populate("sale", "number");
  if (!inv) throw notFound("Invoice");
  const v = await Vendor.findById(req.vendorId).select("name address phone email registrationNo city");
  res.json({ item: inv, vendor: v });
});
vendor.post("/invoices", async (req, res) => {
  const d = parse(z.object({
    sale: opt(objectId), customer: z.object({ name: str(80).min(2), email: opt(z.string().email()), phone: opt(str(30)), address: opt(str(240)) }).optional(),
    items: z.array(Item).max(30).optional(), taxRate: z.coerce.number().min(0).max(0.5).default(0), dueDate: opt(z.coerce.date()), notes: opt(str(1000)),
  }), req.body);
  let customer = d.customer, items = d.items ?? [];
  if (d.sale) {
    const sale = await Sale.findOne({ _id: d.sale, vendor: req.vendorId }).populate<{ vehicle: { year: number; make: string; model: string; vin?: string } }>("vehicle", "year make model vin");
    if (!sale) throw badRequest("That sale doesn't exist.");
    if (sale.status === "draft" || sale.status === "cancelled") throw conflict("Confirm the sale before invoicing it.");
    if (await Invoice.exists({ sale: sale._id, status: { $ne: "void" } })) throw conflict("This sale already has an invoice.");
    customer = { name: sale.customer!.name, email: sale.customer!.email ?? undefined, phone: sale.customer!.phone ?? undefined, address: sale.customer!.address ?? undefined };
    const v = sale.vehicle;
    items = [{ description: `${v.year} ${v.make} ${v.model}${v.vin ? ` · VIN ${v.vin}` : ""}`, qty: 1, unitPrice: sale.salePrice }];
    if (sale.discount) items.push({ description: "Discount", qty: 1, unitPrice: -sale.discount } as never);
    if (sale.tradeIn?.value) items.push({ description: `Trade-in credit${sale.tradeIn.description ? ` · ${sale.tradeIn.description}` : ""}`, qty: 1, unitPrice: -sale.tradeIn.value } as never);
  }
  if (!customer) throw badRequest("Add the customer details.", { fields: { "customer.name": "Required" } });
  if (!items.length) throw badRequest("Add at least one line item.");
  // Discounts/trade-ins are negative lines; the schema keeps unitPrice >= 0 for manual lines, so fold them into one net line.
  const net = items.reduce((s, i) => s + i.qty * i.unitPrice, 0);
  const lines = items.some((i) => i.unitPrice < 0) ? [{ description: items.map((i) => `${i.description}${i.unitPrice < 0 ? ` (−${Math.abs(i.unitPrice).toLocaleString("en-LK")})` : ""}`).join(" · "), qty: 1, unitPrice: net }] : items;
  const inv = await Invoice.create({ vendor: req.vendorId, sale: d.sale, number: await nextNumber("INV"), customer, items: lines, taxRate: d.taxRate, dueDate: d.dueDate, notes: d.notes });
  await audit(req, "invoice.create", "Invoice", inv._id, `Issued ${inv.number}`);
  res.status(201).json({ item: inv });
});
vendor.post("/invoices/:id/payments", async (req, res) => {
  const p = parse(z.object({ amount: z.coerce.number().min(1), method: z.enum(["cash", "bank_transfer", "card", "cheque", "lease", "other"]).default("bank_transfer"), reference: opt(str(80)), at: opt(z.coerce.date()) }), req.body);
  const inv = await Invoice.findOne({ _id: assertId(req.params.id, "Invoice"), vendor: req.vendorId });
  if (!inv) throw notFound("Invoice");
  if (inv.status === "void") throw conflict("This invoice is void.");
  if (inv.paid + p.amount > inv.total) throw badRequest(`That's more than the balance due (LKR ${(inv.total - inv.paid).toLocaleString("en-LK")}).`);
  inv.payments.push({ ...p, at: p.at ?? new Date() });
  await inv.save();
  await audit(req, "invoice.payment", "Invoice", inv._id, `Recorded LKR ${p.amount.toLocaleString("en-LK")} on ${inv.number}`);
  res.json({ item: inv });
});
vendor.post("/invoices/:id/void", async (req, res) => {
  const inv = await Invoice.findOne({ _id: assertId(req.params.id, "Invoice"), vendor: req.vendorId });
  if (!inv) throw notFound("Invoice");
  if (inv.paid > 0) throw new HttpError(409, "Invoices with payments can't be voided. Refund the payments first.", "conflict");
  inv.status = "void";
  await inv.save();
  await audit(req, "invoice.void", "Invoice", inv._id, `Voided ${inv.number}`);
  res.json({ item: inv });
});

/* ── Expenses ─────────────────────────────────────────────────────────── */
const ExpenseBase = z.object({
  category: z.enum(EXPENSE_CATEGORIES).default("other"), amount: z.coerce.number().min(0), date: z.coerce.date().default(() => new Date()),
  vehicle: opt(objectId), description: opt(str(300)),
});
crud(vendor, {
  path: "/expenses", label: "Expense", model: Expense, scope, statusField: "category",
  create: ExpenseBase, update: ExpenseBase.partial(), search: ["description"],
  populate: [{ path: "vehicle", select: "make model year" }], sort: { date: -1 },
  async beforeCreate(req, data) {
    if (data.vehicle) {
      const v = await Vehicle.findOne({ _id: data.vehicle, vendor: req.vendorId });
      if (!v) throw badRequest("That vehicle isn't in your inventory.");
      // Reconditioning/transport/duty on a specific car raises its landed cost, so per-car profit stays honest.
      if (["reconditioning", "transport", "import_duty", "registration"].includes(data.category)) await Vehicle.updateOne({ _id: v._id }, { $inc: { costPrice: data.amount } });
    }
    return {};
  },
});

/* ── Reports ──────────────────────────────────────────────────────────── */
vendor.get("/reports", async (req, res) => {
  const { months } = parse(z.object({ months: z.coerce.number().int().min(3).max(24).default(12) }), req.query);
  const vid = new mongoose.Types.ObjectId(req.vendorId!);
  const from = new Date(); from.setMonth(from.getMonth() - months);
  const [metrics, byMake, expenseByCat, leadSources] = await Promise.all([
    vendorMetrics(req.vendorId!, months),
    Sale.aggregate([
      { $match: { vendor: vid, status: { $in: ["confirmed", "delivered"] }, confirmedAt: { $gte: from } } },
      { $lookup: { from: "vehicles", localField: "vehicle", foreignField: "_id", as: "car" } },
      { $group: { _id: { $first: "$car.make" }, units: { $sum: 1 }, revenue: { $sum: { $subtract: ["$salePrice", "$discount"] } }, profit: { $sum: { $subtract: [{ $subtract: ["$salePrice", "$discount"] }, "$costAtSale"] } } } },
      { $sort: { revenue: -1 } },
    ]),
    Expense.aggregate([{ $match: { vendor: vid, date: { $gte: from } } }, { $group: { _id: "$category", total: { $sum: "$amount" } } }, { $sort: { total: -1 } }]),
    Lead.aggregate([{ $match: { vendor: vid, createdAt: { $gte: from } } }, { $group: { _id: "$source", n: { $sum: 1 }, won: { $sum: { $cond: [{ $eq: ["$stage", "won"] }, 1, 0] } } } }, { $sort: { n: -1 } }]),
  ]);
  res.json({ ...metrics, byMake, expenseByCategory: expenseByCat, leadSources });
});

/* Lightweight pickers for form dropdowns. */
vendor.get("/options", async (req, res) => {
  const [vehicles, leads] = await Promise.all([
    Vehicle.find({ vendor: req.vendorId, status: { $ne: "sold" } }).select("make model year price stockNo status").sort({ updatedAt: -1 }).limit(200),
    Lead.find({ vendor: req.vendorId, stage: { $nin: ["won", "lost"] } }).select("name phone email vehicle").sort({ updatedAt: -1 }).limit(200),
  ]);
  res.json({ vehicles, leads });
});
