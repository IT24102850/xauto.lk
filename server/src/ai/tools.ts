import mongoose from "mongoose";
import { z } from "zod";
import type Anthropic from "@anthropic-ai/sdk";
import { AgentAction, Appointment, LEAD_STAGES, Lead, Vehicle, Vendor, APPT_TYPES, VEHICLE_STATUS } from "../models.js";
import { escapeRegex } from "../lib/http.js";
import { adminMetrics, vendorMetrics } from "../lib/metrics.js";

export type Scope = "admin" | "vendor";
export interface ToolContext { scope: Scope; vendorId?: string; userId: string; conversationId?: string; via?: "chat" | "claude" }

type Tool = Anthropic.Beta.BetaTool;
const nullable = (type: string, extra: object = {}) => ({ type: [type, "null"], ...extra });
const tool = (name: string, description: string, properties: Record<string, object>): Tool => ({
  name, description, strict: true,
  input_schema: { type: "object", properties, required: Object.keys(properties), additionalProperties: false },
});
const idSchema = z.string().refine((v) => mongoose.isValidObjectId(v), "not a valid id");
const LKR = (n: number) => `LKR ${Math.round(n).toLocaleString("en-LK")}`;

/* ── Definitions ──────────────────────────────────────────────────────── */
const READ_TOOLS: Tool[] = [
  tool("get_business_overview", "Key numbers: stock by status and value, lead pipeline, this month's revenue/profit, receivables, upcoming appointments. For the admin this covers the whole marketplace.", {}),
  tool("search_inventory", "Find vehicles in stock. Returns id, title, price, cost, status, days listed and views.", {
    query: nullable("string", { description: "Make, model or keyword" }),
    status: nullable("string", { enum: [...VEHICLE_STATUS, null] }),
    max_price: nullable("number", { description: "Maximum price in LKR" }),
    limit: nullable("integer", { description: "Max results (default 15, max 40)" }),
  }),
  tool("list_leads", "List CRM leads, newest activity first. Use stale_days to find leads with no update for that many days.", {
    stage: nullable("string", { enum: [...LEAD_STAGES, null] }),
    stale_days: nullable("integer"),
    limit: nullable("integer"),
  }),
  tool("get_lead", "Full detail for one lead including notes and the vehicle of interest.", { lead_id: { type: "string" } }),
  tool("sales_report", "Monthly revenue, gross profit and units sold for the last N months (default 6).", { months: nullable("integer") }),
  tool("list_appointments", "Scheduled test drives and viewings in the next N days (default 7).", { days_ahead: nullable("integer") }),
  tool("price_benchmark", "Compare asking prices for similar vehicles across the marketplace (same make/model, optionally year ±2).", {
    make: { type: "string" }, model: { type: "string" }, year: nullable("integer"),
  }),
];
const WRITE_TOOLS: Tool[] = [
  tool("propose_lead_update", "Queue a change to a lead (stage, note, next follow-up) for the user to approve.", {
    lead_id: { type: "string" }, stage: nullable("string", { enum: [...LEAD_STAGES, null] }), note: nullable("string"),
    next_follow_up: nullable("string", { description: "ISO 8601 date-time" }), reason: { type: "string" },
  }),
  tool("propose_vehicle_update", "Queue a change to a vehicle listing (price, description, status) for approval.", {
    vehicle_id: { type: "string" }, price: nullable("number"), description: nullable("string"),
    status: nullable("string", { enum: ["draft", "pending", "reserved", null] }), reason: { type: "string" },
  }),
  tool("propose_appointment", "Queue a new test drive / viewing for approval.", {
    vehicle_id: nullable("string"), lead_id: nullable("string"), customer_name: { type: "string" }, phone: nullable("string"),
    scheduled_at: { type: "string", description: "ISO 8601 date-time in Asia/Colombo time" }, type: { type: "string", enum: [...APPT_TYPES] }, reason: { type: "string" },
  }),
];
const ADMIN_TOOLS: Tool[] = [
  tool("list_pending_queue", "Dealerships awaiting approval, listings awaiting moderation, and unassigned house leads.", {}),
  tool("propose_vendor_decision", "Queue approving, rejecting or suspending a dealership.", {
    vendor_id: { type: "string" }, decision: { type: "string", enum: ["approve", "reject", "suspend"] }, reason: { type: "string" },
  }),
  tool("propose_listing_decision", "Queue approving or rejecting a pending listing.", {
    vehicle_id: { type: "string" }, decision: { type: "string", enum: ["approve", "reject"] }, reason: { type: "string" },
  }),
  tool("propose_route_lead", "Queue assigning an unassigned house lead to an approved dealership.", {
    lead_id: { type: "string" }, vendor_id: { type: "string" }, reason: { type: "string" },
  }),
];

export const toolsFor = (scope: Scope): Tool[] => [...READ_TOOLS, ...WRITE_TOOLS, ...(scope === "admin" ? ADMIN_TOOLS : [])];

export const TOOL_LABELS: Record<string, string> = {
  get_business_overview: "Reading business overview", search_inventory: "Searching inventory", list_leads: "Reviewing leads", get_lead: "Opening lead",
  sales_report: "Pulling sales report", list_appointments: "Checking calendar", price_benchmark: "Benchmarking prices",
  propose_lead_update: "Queueing lead update", propose_vehicle_update: "Queueing listing change", propose_appointment: "Queueing appointment",
  list_pending_queue: "Checking approval queues", propose_vendor_decision: "Queueing dealership decision", propose_listing_decision: "Queueing listing decision",
  propose_route_lead: "Queueing lead routing",
};

/* ── Input validation (strict schemas guarantee shape; zod re-checks values and ids) ── */
const n = <T extends z.ZodTypeAny>(s: T) => s.nullable();
export const INPUTS: Record<string, z.ZodObject<z.ZodRawShape>> = {
  get_business_overview: z.object({}),
  search_inventory: z.object({ query: n(z.string().max(80)), status: n(z.enum(VEHICLE_STATUS)), max_price: n(z.number().min(0)), limit: n(z.number().int().min(1).max(40)) }),
  list_leads: z.object({ stage: n(z.enum(LEAD_STAGES)), stale_days: n(z.number().int().min(1).max(365)), limit: n(z.number().int().min(1).max(40)) }),
  get_lead: z.object({ lead_id: idSchema }),
  sales_report: z.object({ months: n(z.number().int().min(1).max(24)) }),
  list_appointments: z.object({ days_ahead: n(z.number().int().min(1).max(60)) }),
  price_benchmark: z.object({ make: z.string().min(1).max(60), model: z.string().min(1).max(80), year: n(z.number().int().min(1950).max(2100)) }),
  propose_lead_update: z.object({ lead_id: idSchema, stage: n(z.enum(LEAD_STAGES)), note: n(z.string().max(2000)), next_follow_up: n(z.string().datetime({ offset: true }).or(z.string().date())), reason: z.string().max(500) }),
  propose_vehicle_update: z.object({ vehicle_id: idSchema, price: n(z.number().min(0).max(5e10)), description: n(z.string().max(5000)), status: n(z.enum(["draft", "pending", "reserved"])), reason: z.string().max(500) }),
  propose_appointment: z.object({ vehicle_id: n(idSchema), lead_id: n(idSchema), customer_name: z.string().min(2).max(80), phone: n(z.string().max(30)), scheduled_at: z.string().datetime({ offset: true }).or(z.string().datetime({ local: true })), type: z.enum(APPT_TYPES), reason: z.string().max(500) }),
  list_pending_queue: z.object({}),
  propose_vendor_decision: z.object({ vendor_id: idSchema, decision: z.enum(["approve", "reject", "suspend"]), reason: z.string().min(3).max(500) }),
  propose_listing_decision: z.object({ vehicle_id: idSchema, decision: z.enum(["approve", "reject"]), reason: z.string().min(3).max(500) }),
  propose_route_lead: z.object({ lead_id: idSchema, vendor_id: idSchema, reason: z.string().max(500) }),
};

/* ── Execution ────────────────────────────────────────────────────────── */
export async function runTool(name: string, rawInput: unknown, ctx: ToolContext): Promise<{ content: string; isError?: boolean }> {
  const allowed = toolsFor(ctx.scope).some((t) => t.name === name);
  if (!allowed) return { content: `Tool ${name} is not available to you.`, isError: true };
  const parsed = INPUTS[name]?.safeParse(rawInput);
  if (!parsed?.success) return { content: `Invalid input for ${name}: ${parsed?.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}`, isError: true };
  try {
    return { content: JSON.stringify(await impl[name](parsed.data, ctx)) };
  } catch (err) {
    return { content: err instanceof Error ? err.message : "Tool failed", isError: true };
  }
}

const vid = (ctx: ToolContext) => (ctx.scope === "vendor" ? new mongoose.Types.ObjectId(ctx.vendorId) : undefined);
/** Vendor-scoped filter; the admin sees everything. */
const own = (ctx: ToolContext): Record<string, unknown> => (ctx.scope === "vendor" ? { vendor: vid(ctx) } : {});

async function queue(ctx: ToolContext, type: string, params: Record<string, unknown>, summary: string) {
  const a = await AgentAction.create({ conversation: ctx.conversationId || undefined, requestedBy: ctx.userId, scope: ctx.scope, vendor: ctx.vendorId, type, params, summary: ctx.via === "claude" ? `[Claude] ${summary}`.slice(0, 600) : summary });
  return { queued: true, action_id: String(a._id), summary, note: "Queued for the user's approval in the xauto dashboard (AI agent → Approvals). Nothing has changed yet." };
}

const impl: Record<string, (input: any, ctx: ToolContext) => Promise<unknown>> = {
  async get_business_overview(_i, ctx) {
    if (ctx.scope === "admin") { const m = await adminMetrics(6); return { ...m, series: m.series.slice(-3) }; }
    const m = await vendorMetrics(ctx.vendorId!, 6);
    return { ...m, series: m.series.slice(-3), upcoming: m.upcoming.length };
  },
  async search_inventory(i, ctx) {
    const f: Record<string, unknown> = { ...own(ctx) };
    if (i.status) f.status = i.status;
    if (i.max_price != null) f.price = { $lte: i.max_price };
    if (i.query) { const rx = new RegExp(escapeRegex(i.query), "i"); f.$or = [{ make: rx }, { model: rx }, { variant: rx }, { stockNo: rx }]; }
    const items = await Vehicle.find(f).sort({ updatedAt: -1 }).limit(i.limit ?? 15).populate("vendor", "name");
    return items.map((v: any) => ({
      id: String(v._id), title: `${v.year} ${v.make} ${v.model}${v.variant ? ` ${v.variant}` : ""}`, price: v.price, cost: ctx.scope === "vendor" ? v.costPrice : undefined,
      status: v.status, mileage: v.mileage, views: v.views, days_listed: v.listedAt ? Math.floor((Date.now() - v.listedAt) / 864e5) : null,
      dealership: ctx.scope === "admin" ? v.vendor?.name : undefined, has_description: !!v.description,
    }));
  },
  async list_leads(i, ctx) {
    const f: Record<string, unknown> = { ...own(ctx) };
    if (i.stage) f.stage = i.stage; else f.stage = { $nin: ["won", "lost"] };
    if (i.stale_days) f.updatedAt = { $lte: new Date(Date.now() - i.stale_days * 864e5) };
    const leads = await Lead.find(f).sort({ updatedAt: -1 }).limit(i.limit ?? 15).populate("vendor", "name");
    return leads.map((l: any) => ({
      id: String(l._id), name: l.name, stage: l.stage, source: l.source, interest: l.vehicleLabel, value: l.value,
      last_update_days: Math.floor((Date.now() - l.updatedAt) / 864e5), next_follow_up: l.nextFollowUp, notes: l.notes.length,
      dealership: ctx.scope === "admin" ? l.vendor?.name ?? "house (unassigned)" : undefined,
    }));
  },
  async get_lead(i, ctx) {
    const l: any = await Lead.findOne({ _id: i.lead_id, ...own(ctx) }).populate("vehicle", "make model year price status");
    if (!l) throw new Error("Lead not found");
    return { id: String(l._id), name: l.name, email: l.email, phone: l.phone, stage: l.stage, source: l.source, message: l.message, interest: l.vehicleLabel,
      vehicle: l.vehicle && { id: String(l.vehicle._id), title: `${l.vehicle.year} ${l.vehicle.make} ${l.vehicle.model}`, price: l.vehicle.price, status: l.vehicle.status },
      notes: l.notes.map((nt: any) => ({ by: nt.byName, at: nt.at, text: nt.text })), created: l.createdAt, updated: l.updatedAt, next_follow_up: l.nextFollowUp };
  },
  async sales_report(i, ctx) {
    const m = ctx.scope === "admin" ? await adminMetrics(i.months ?? 6) : await vendorMetrics(ctx.vendorId!, i.months ?? 6);
    return m.series;
  },
  async list_appointments(i, ctx) {
    const appts = await Appointment.find({ ...own(ctx), status: "scheduled", scheduledAt: { $gte: new Date(), $lte: new Date(Date.now() + (i.days_ahead ?? 7) * 864e5) } })
      .sort({ scheduledAt: 1 }).limit(30).populate("vehicle", "make model year");
    return appts.map((a: any) => ({ id: String(a._id), when: a.scheduledAt, type: a.type, customer: a.customerName, phone: a.phone, vehicle: a.vehicle ? `${a.vehicle.year} ${a.vehicle.make} ${a.vehicle.model}` : null }));
  },
  async price_benchmark(i) {
    const f: Record<string, unknown> = { make: new RegExp(`^${escapeRegex(i.make)}$`, "i"), model: new RegExp(escapeRegex(i.model), "i"), status: { $in: ["active", "reserved", "sold"] } };
    if (i.year) f.year = { $gte: i.year - 2, $lte: i.year + 2 };
    const rows = await Vehicle.find(f).select("year mileage price status").limit(100);
    if (!rows.length) return { comparables: 0, note: "No comparable vehicles on the marketplace." };
    const prices = rows.map((r) => r.price).sort((a, b) => a - b);
    const q = (p: number) => prices[Math.min(prices.length - 1, Math.floor(p * prices.length))];
    return { comparables: rows.length, min: LKR(prices[0]), p25: LKR(q(0.25)), median: LKR(q(0.5)), p75: LKR(q(0.75)), max: LKR(prices[prices.length - 1]),
      sold_count: rows.filter((r) => r.status === "sold").length, sample: rows.slice(0, 8).map((r) => ({ year: r.year, mileage: r.mileage, price: r.price, status: r.status })) };
  },
  async propose_lead_update(i, ctx) {
    const l = await Lead.findOne({ _id: i.lead_id, ...own(ctx) }).select("name stage");
    if (!l) throw new Error("Lead not found");
    const parts = [i.stage && `stage ${l.stage} → ${i.stage}`, i.note && "add note", i.next_follow_up && `follow up ${new Date(i.next_follow_up).toLocaleString("en-LK", { timeZone: "Asia/Colombo" })}`].filter(Boolean);
    if (!parts.length) throw new Error("Nothing to change");
    return queue(ctx, "lead_update", i, `Lead ${l.name}: ${parts.join(", ")}. ${i.reason}`);
  },
  async propose_vehicle_update(i, ctx) {
    const v = await Vehicle.findOne({ _id: i.vehicle_id, ...own(ctx) }).select("make model year price status");
    if (!v) throw new Error("Vehicle not found");
    if (v.status === "sold") throw new Error("Vehicle is sold");
    const parts = [i.price != null && `price ${LKR(v.price)} → ${LKR(i.price)}`, i.description && "new description", i.status && `status ${v.status} → ${i.status}`].filter(Boolean);
    if (!parts.length) throw new Error("Nothing to change");
    return queue(ctx, "vehicle_update", i, `${v.year} ${v.make} ${v.model}: ${parts.join(", ")}. ${i.reason}`);
  },
  async propose_appointment(i, ctx) {
    if (ctx.scope === "admin" && !i.vehicle_id) throw new Error("Admin appointments must reference a dealership vehicle");
    if (i.vehicle_id && !(await Vehicle.exists({ _id: i.vehicle_id, ...own(ctx) }))) throw new Error("Vehicle not found");
    if (i.lead_id && !(await Lead.exists({ _id: i.lead_id, ...own(ctx) }))) throw new Error("Lead not found");
    const when = new Date(i.scheduled_at);
    if (Number.isNaN(+when) || when < new Date()) throw new Error("scheduled_at must be a future date-time");
    return queue(ctx, "appointment_create", i, `${i.type.replace("_", " ")} with ${i.customer_name} on ${when.toLocaleString("en-LK", { timeZone: "Asia/Colombo" })}. ${i.reason}`);
  },
  async list_pending_queue() {
    const [vendors, listings, leads] = await Promise.all([
      Vendor.find({ status: "pending" }).select("name city registrationNo createdAt").limit(20),
      Vehicle.find({ status: "pending" }).select("make model year price vendor description images").populate("vendor", "name status").limit(20),
      Lead.find({ vendor: null, stage: "new" }).select("name vehicleLabel topic createdAt").limit(20),
    ]);
    return {
      dealerships: vendors.map((v: any) => ({ id: String(v._id), name: v.name, city: v.city, registration_no: v.registrationNo, waiting_days: Math.floor((Date.now() - v.createdAt) / 864e5) })),
      listings: listings.map((v: any) => ({ id: String(v._id), title: `${v.year} ${v.make} ${v.model}`, price: v.price, dealership: v.vendor?.name, dealership_status: v.vendor?.status, has_description: !!v.description, images: v.images.length })),
      house_leads: leads.map((l: any) => ({ id: String(l._id), name: l.name, interest: l.vehicleLabel ?? l.topic })),
    };
  },
  async propose_vendor_decision(i, ctx) {
    const v = await Vendor.findById(i.vendor_id).select("name status");
    if (!v) throw new Error("Dealership not found");
    return queue(ctx, "vendor_decision", i, `${i.decision} dealership ${v.name} (currently ${v.status}). ${i.reason}`);
  },
  async propose_listing_decision(i, ctx) {
    const v = await Vehicle.findById(i.vehicle_id).select("make model year status");
    if (!v) throw new Error("Vehicle not found");
    if (v.status !== "pending") throw new Error(`Listing is ${v.status}, not pending`);
    return queue(ctx, "listing_decision", i, `${i.decision} listing ${v.year} ${v.make} ${v.model}. ${i.reason}`);
  },
  async propose_route_lead(i, ctx) {
    const [l, v] = await Promise.all([Lead.findOne({ _id: i.lead_id, vendor: null }).select("name"), Vendor.findOne({ _id: i.vendor_id, status: "approved" }).select("name")]);
    if (!l) throw new Error("House lead not found (it may already be assigned)");
    if (!v) throw new Error("Approved dealership not found");
    return queue(ctx, "lead_route", i, `Route lead ${l.name} to ${v.name}. ${i.reason}`);
  },
};
