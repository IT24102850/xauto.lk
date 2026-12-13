/**
 * The xauto MCP server (Claude connector). Built per request in stateless mode, with the tool list shaped by
 * who the token belongs to and which scopes they granted:
 *  - everyone: marketplace search/details, vehicle types, their own account and enquiries (+ send an enquiry with write);
 *  - approved dealerships: the dealership agent tools (their own stock, leads, sales, calendar);
 *  - admins with two-step verification: the marketplace-wide admin tools.
 * Every "propose_*" tool only queues a change for approval in the xauto dashboard; Claude can't change records directly.
 */
import mongoose from "mongoose";
import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { AuthInfo } from "@modelcontextprotocol/sdk/server/auth/types.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { siteUrl } from "../config.js";
import { HttpError } from "../lib/http.js";
import { INPUTS, runTool, toolsFor, type Scope as AgentScope } from "../ai/tools.js";
import { Lead, User, Vehicle, Vendor, getSettings } from "../models.js";
import { CONDITIONS, FUELS, VEHICLE_TYPES, VEHICLE_TYPE_IDS, typeSpec } from "../taxonomy.js";
import { PUBLIC_FIELDS, browseVehicles } from "../routes/public.js";

const ok = (data: unknown): CallToolResult => ({ content: [{ type: "text", text: JSON.stringify(data, null, 1) }] });
const fail = (message: string): CallToolResult => ({ content: [{ type: "text", text: message }], isError: true });
const LKR = (n: number) => `LKR ${Math.round(n).toLocaleString("en-LK")}`;
const listingUrl = (id: unknown) => `${siteUrl}/marketplace/?car=${id}`;
const objectId = z.string().refine((v) => mongoose.isValidObjectId(v), "not a valid id");

/** Guard every handler: tool errors become readable results instead of protocol errors. */
const safely = <A>(fn: (args: A) => Promise<CallToolResult>) => async (args: A): Promise<CallToolResult> => {
  try { return await fn(args); }
  catch (e) {
    if (e instanceof HttpError) {
      const fields = (e.details as { fields?: Record<string, string> } | undefined)?.fields;
      return fail(fields ? `${e.message} ${Object.entries(fields).map(([k, v]) => `${k}: ${v}`).join("; ")}` : e.message);
    }
    return fail(e instanceof Error ? e.message : "Something went wrong.");
  }
};

/** A listing as Claude should see it: only the specs that apply to its type, plus a link people can open. */
function listing(v: any, detail = false) {
  const t = typeSpec(v.type);
  return {
    id: String(v._id ?? v.id), url: listingUrl(v._id ?? v.id),
    title: `${v.year} ${v.make} ${v.model}${v.variant ? ` ${v.variant}` : ""}`,
    type: t.one, condition: v.condition, body_style: v.bodyType, price: LKR(v.price), price_lkr: v.price,
    ...(t.mileage && v.mileage != null && { mileage_km: v.mileage }), ...(t.engine && v.engineCc && { engine_cc: v.engineCc }),
    ...(t.fuel && v.fuel && { fuel: v.fuel }), ...(t.gearbox && v.transmission && { transmission: v.transmission }),
    colour: v.color, location: v.location ?? v.vendor?.city,
    dealer: v.vendor ? { name: v.vendor.name, city: v.vendor.city, ...(detail && v.vendor.phone && { phone: v.vendor.phone }) } : undefined,
    photo: v.images?.[0],
    ...(detail && { description: v.description, features: v.features, photos: (v.images ?? []).slice(0, 8), listed: v.listedAt }),
  };
}

interface Who {
  user: { _id: mongoose.Types.ObjectId; name: string; email: string; role: string; vendor?: unknown; adminLevel?: string };
  scopes: string[];
  agent: { scope: AgentScope; vendorId?: string } | null;
  agentNote?: string;
}

/** Resolve the caller on every request: roles, approvals and the owner's settings can change after connecting. */
export async function whoFor(auth: AuthInfo): Promise<Who> {
  const user = await User.findById(auth.extra?.userId).select("name email role vendor adminLevel mfa.enabled");
  if (!user) throw new Error("Account not found");
  const who: Who = { user: user.toObject() as Who["user"], scopes: auth.scopes, agent: null };
  if (user.role === "admin") {
    who.agent = user.mfa?.enabled ? { scope: "admin" } : null;
  } else if (user.role === "vendor") {
    const [v, s] = await Promise.all([Vendor.findById(user.vendor).select("status name"), getSettings()]);
    if (v?.status !== "approved") who.agentNote = "Dealership tools unlock once the dealership is approved.";
    else if (s.ai?.vendorAccess === false) who.agentNote = "The site owner has turned off AI tools for dealerships.";
    else who.agent = { scope: "vendor", vendorId: String(v._id) };
  }
  return who;
}

const INSTRUCTIONS = `xauto.lk is a Sri Lankan vehicle marketplace: cars, motorbikes, three wheelers, vans, buses, lorries, heavy machinery, tractors, boats and bicycles from verified dealers. Prices are in Sri Lankan rupees (LKR).
- Use search_vehicles for anything a buyer asks; call list_vehicle_types first if you need the exact type, body style or condition values. Always give people the listing url so they can open it.
- Only state facts the tools return. Don't invent specs, prices or availability.
- Tools named propose_* never change anything directly: they queue the change for the user to approve in the xauto dashboard. Say so after using one.
- send_enquiry contacts a real dealer with the user's name and email. Confirm the vehicle and message with the user first.`;

export function buildServer(who: Who) {
  const server = new McpServer({ name: "xauto.lk", version: "1.0.0" }, { instructions: INSTRUCTIONS });
  const canWrite = who.scopes.includes("xauto:write");

  /* ── Marketplace (everyone) ─────────────────────────────────────────── */
  server.registerTool("search_vehicles", {
    title: "Search the marketplace",
    description: "Search live listings on the xauto.lk marketplace. Filter by vehicle type, condition, body style, fuel and price. A query that just names a type (\"bikes\", \"tuk tuk\") browses that type. Returns up to 12 results per page, each with a url to the listing.",
    inputSchema: {
      query: z.string().max(80).optional().describe("Make, model or keyword, e.g. \"Toyota Aqua\""),
      type: z.enum(VEHICLE_TYPE_IDS).optional().describe("Vehicle type id (see list_vehicle_types)"),
      condition: z.enum(CONDITIONS).optional(),
      body_style: z.string().max(40).optional().describe("Body style for the chosen type, e.g. SUV, Scooter, Tipper"),
      fuel: z.enum(FUELS).optional(),
      min_price_lkr: z.number().min(0).optional(), max_price_lkr: z.number().min(0).optional(),
      sort: z.enum(["featured", "price-low", "price-high", "year", "newest"]).optional(),
      page: z.number().int().min(1).max(50).optional(),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, safely(async (a) => {
    const r = await browseVehicles({
      q: a.query, type: a.type, condition: a.condition, body: a.body_style, fuel: a.fuel, minPrice: a.min_price_lkr, maxPrice: a.max_price_lkr,
      sort: a.sort ?? "featured", page: a.page ?? 1, limit: 12,
    });
    return ok({ total: r.total, page: r.page, pages: r.pages, results: r.items.map((v) => listing(v)), browse_url: `${siteUrl}/marketplace/${a.type ? `?type=${a.type}` : ""}` });
  }));

  server.registerTool("get_vehicle", {
    title: "Listing details",
    description: "Full details of one live listing: description, features, photos and the dealer's contact details.",
    inputSchema: { vehicle_id: objectId },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, safely(async ({ vehicle_id }) => {
    const v = await Vehicle.findOne({ _id: vehicle_id, status: { $in: ["active", "reserved"] } }).select(`${PUBLIC_FIELDS} status`).populate("vendor", "name city phone");
    if (!v) return fail("That listing isn't on the marketplace (it may have been sold or removed).");
    return ok({ ...listing(v.toObject(), true), reserved: v.status === "reserved" });
  }));

  server.registerTool("list_vehicle_types", {
    title: "Vehicle types",
    description: "The vehicle types xauto.lk lists, with each type's body styles and which specs apply, plus the condition and fuel values the search accepts.",
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async () => ok({
    types: VEHICLE_TYPES.map((t) => ({ id: t.id, name: t.label, body_styles: t.bodies, specs: Object.entries({ fuel: t.fuel, transmission: t.gearbox, mileage: t.mileage, engine_cc: t.engine }).filter(([, on]) => on).map(([k]) => k) })),
    conditions: CONDITIONS, fuels: FUELS,
  }));

  /* ── The signed-in user ─────────────────────────────────────────────── */
  server.registerTool("get_my_account", {
    title: "My xauto account",
    description: "Who is connected, their role, and which xauto tools are available to them (and why any aren't).",
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async () => ok({
    name: who.user.name, email: who.user.email, role: who.user.role, ...(who.user.adminLevel && { admin_level: who.user.adminLevel }),
    access: canWrite ? "read and write (changes are queued for approval)" : "read only",
    dealership_tools: who.agent?.scope === "vendor" ? "available" : who.user.role === "vendor" ? who.agentNote : undefined,
    admin_tools: who.agent?.scope === "admin" ? "available" : undefined,
    manage_connection: `${siteUrl}/connect/`,
  }));

  server.registerTool("list_my_enquiries", {
    title: "My enquiries",
    description: "Enquiries this user has sent to dealers on xauto.lk, newest first, with their status.",
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, safely(async () => {
    const items = await Lead.find({ user: who.user._id }).select("vehicleLabel topic message stage createdAt updatedAt vendor vehicle").populate("vendor", "name city").sort({ createdAt: -1 }).limit(30);
    return ok(items.map((l: any) => ({
      reference: String(l._id).slice(-6).toUpperCase(), vehicle: l.vehicleLabel ?? l.topic, dealer: l.vendor?.name ?? "xauto.lk team",
      status: l.stage, sent: l.createdAt, last_update: l.updatedAt, message: l.message, ...(l.vehicle && { url: listingUrl(l.vehicle) }),
    })));
  }));

  if (canWrite) {
    server.registerTool("send_enquiry", {
      title: "Send an enquiry to the dealer",
      description: "Send the dealer of a listing an enquiry from this user (their xauto name and email are included). Use only after the user confirms the vehicle and message.",
      inputSchema: {
        vehicle_id: objectId, message: z.string().trim().min(5).max(2000),
        phone: z.string().trim().max(30).optional().describe("Optional phone number for the dealer to call back"),
        preferred_date: z.string().date().optional().describe("Optional viewing date, YYYY-MM-DD"),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    }, safely(async (a) => {
      const recent = await Lead.countDocuments({ user: who.user._id, createdAt: { $gt: new Date(Date.now() - 3600_000) } });
      if (recent >= 10) return fail("You've sent 10 enquiries in the last hour. Try again later.");
      const v = await Vehicle.findOne({ _id: a.vehicle_id, status: { $in: ["active", "reserved"] } }).select("vendor price make model year");
      if (!v) return fail("That listing isn't available any more.");
      const label = `${v.year} ${v.make} ${v.model}`;
      const lead = await Lead.create({
        vendor: v.vendor, vehicle: v._id, vehicleLabel: label, name: who.user.name, email: who.user.email, phone: a.phone,
        message: a.message, topic: "Sent from Claude", preferredDate: a.preferred_date ? new Date(a.preferred_date) : undefined,
        source: "marketplace", value: v.price, user: who.user._id,
      });
      return ok({ sent: true, reference: String(lead._id).slice(-6).toUpperCase(), vehicle: label, follow_up: `${siteUrl}/account/` });
    }));
  }

  /* ── Dealership / admin agent tools (same tools as the in-dashboard agent) ── */
  if (who.agent) {
    const { scope, vendorId } = who.agent;
    const prefix = scope === "admin" ? "Admin, whole marketplace: " : "Your dealership: ";
    for (const t of toolsFor(scope)) {
      const write = t.name.startsWith("propose_");
      if (write && !canWrite) continue;
      const schema = INPUTS[t.name];
      if (!schema) continue;
      const props = (t.input_schema.properties ?? {}) as Record<string, { description?: string }>;
      // The in-app agent uses strict schemas (every key present, null when unused); for MCP, unused keys may simply be left out.
      const shape = Object.fromEntries(Object.entries(schema.shape).map(([k, s]) => {
        const base = s as z.ZodType;
        const field = base instanceof z.ZodNullable ? base.optional() : base;
        return [k, props[k]?.description ? field.describe(props[k].description!) : field];
      }));
      server.registerTool(t.name, {
        title: t.name.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()),
        description: prefix + t.description + (write ? " Nothing changes until the user approves it in the xauto dashboard." : ""),
        inputSchema: shape,
        annotations: write ? { readOnlyHint: false, destructiveHint: false, openWorldHint: false } : { readOnlyHint: true, openWorldHint: false },
      }, async (args: Record<string, unknown>) => {
        const full = Object.fromEntries(Object.keys(schema.shape).map((k) => [k, args[k] ?? null]));
        const r = await runTool(t.name, full, { scope, vendorId, userId: String(who.user._id), via: "claude" });
        return r.isError ? fail(r.content) : { content: [{ type: "text", text: r.content }] };
      });
    }
  }
  return server;
}
