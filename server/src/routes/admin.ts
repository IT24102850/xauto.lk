import { Router } from "express";
import { z } from "zod";
import Anthropic from "@anthropic-ai/sdk";
import { ADMIN_LEVELS, AI_MODELS, AdminInvite, AuditLog, Invoice, LEAD_STAGES, Lead, ROLES, Sale, User, VENDOR_STATUS, Vehicle, Vendor, getSettings } from "../models.js";
import { env } from "../config.js";
import { audit } from "../lib/audit.js";
import { requireAdmin, requireOwner, revokeAllSessions, stepUp } from "../lib/auth.js";
import { decrypt, encrypt, randomToken, sha256 } from "../lib/crypto.js";
import { mailConfigured, sendMail } from "../lib/mailer.js";
import { alertOwners } from "../lib/notify.js";
import { assertId, badRequest, conflict, escapeRegex, forbidden, notFound, paging, parse } from "../lib/http.js";
import { adminMetrics } from "../lib/metrics.js";

export const admin = Router();
admin.use(requireAdmin);

const list = async (model: any, filter: Record<string, unknown>, p: { page: number; limit: number }, sort: Record<string, 1 | -1>, populate?: any) => {
  let q = model.find(filter).sort(sort).skip((p.page - 1) * p.limit).limit(p.limit);
  if (populate) q = q.populate(populate);
  const [items, total] = await Promise.all([q, model.countDocuments(filter)]);
  return { items, total, page: p.page, pages: Math.max(1, Math.ceil(total / p.limit)) };
};
const search = (q: string | undefined, fields: string[]) => (q ? { $or: fields.map((f) => ({ [f]: new RegExp(escapeRegex(q), "i") })) } : {});
const statusFilter = (s?: string, field = "status") => (s && s !== "all" ? { [field]: s } : {});

admin.get("/overview", async (_req, res) => {
  const [metrics, recent] = await Promise.all([adminMetrics(12), AuditLog.find().sort({ createdAt: -1 }).limit(12)]);
  res.json({ ...metrics, recent });
});

/* ── Users ────────────────────────────────────────────────────────────── */
admin.get("/users", async (req, res) => {
  const p = parse(paging.extend({ role: z.enum(ROLES).optional() }), req.query);
  res.json(await list(User, { ...search(p.q, ["name", "email", "phone"]), ...statusFilter(p.status), ...(p.role && { role: p.role }) }, p, { createdAt: -1 }, { path: "vendor", select: "name status" }));
});
admin.patch("/users/:id", async (req, res) => {
  const d = parse(z.object({ status: z.enum(["active", "suspended"]).optional(), role: z.enum(ROLES).optional() }), req.body);
  const user = await User.findById(assertId(req.params.id, "User"));
  if (!user) throw notFound("User");
  if (String(user._id) === String(req.user!._id)) throw forbidden("You can't change your own role or status.");
  // Admin access is only granted through an invitation (which proves the email), and only owners touch admin accounts.
  if (d.role === "admin" && user.role !== "admin") throw badRequest("Admins join by invitation. Use Admin team → Invite admin.");
  if (user.role === "admin" && req.user!.adminLevel !== "owner") throw forbidden("Only an owner can change another admin's account.");
  if (d.role === "vendor" && !user.vendor) throw badRequest("This user has no dealership. Ask them to register as a dealer.");
  if (user.role === "admin" && (d.role && d.role !== "admin" || d.status === "suspended")) {
    if ((await User.countDocuments({ role: "admin", status: "active" })) <= 1) throw conflict("You can't demote or suspend the last active admin.");
    if (user.adminLevel === "owner" && (await User.countDocuments({ role: "admin", adminLevel: "owner", status: "active" })) <= 1) throw conflict("You can't demote or suspend the last owner.");
  }
  if (d.role && d.role !== "admin") user.adminLevel = undefined;
  user.set(d);
  await user.save();
  if (d.status === "suspended" || d.role) await revokeAllSessions(user._id);
  await audit(req, "admin.user_update", "User", user._id, `Updated ${user.email}: ${Object.entries(d).map(([k, v]) => `${k}=${v}`).join(", ")}`);
  res.json({ item: user });
});
admin.post("/users/:id/revoke-sessions", async (req, res) => {
  const id = assertId(req.params.id, "User");
  const target = await User.findById(id).select("role");
  if (target?.role === "admin" && req.user!.adminLevel !== "owner" && String(target._id) !== String(req.user!._id)) throw forbidden("Only an owner can sign another admin out.");
  await revokeAllSessions(id);
  await audit(req, "admin.revoke_sessions", "User", id, "Signed user out of all devices");
  res.json({ ok: true });
});

/* ── Admin team ───────────────────────────────────────────────────────── */
const teamView = (u: any) => ({
  id: String(u._id), name: u.name, email: u.email, status: u.status, level: u.adminLevel ?? "admin",
  mfaEnabled: !!u.mfa?.enabled, mfaSince: u.mfa?.enabledAt ?? null, recoveryLeft: u.mfa?.recovery?.length ?? 0,
  lastLoginAt: u.lastLoginAt ?? null, createdAt: u.createdAt, invitedBy: u.invitedBy ? { id: String(u.invitedBy._id), name: u.invitedBy.name } : null,
});

admin.get("/team", async (req, res) => {
  const [members, invites] = await Promise.all([
    User.find({ role: "admin" }).populate("invitedBy", "name").sort({ adminLevel: -1, createdAt: 1 }),
    AdminInvite.find({ acceptedAt: null, revokedAt: null, expiresAt: { $gt: new Date() } }).sort({ createdAt: -1 }),
  ]);
  res.json({ me: { id: String(req.user!._id), level: req.user!.adminLevel ?? "admin" }, members: members.map(teamView), invites, mailConfigured });
});

/** Invite someone to the team. Owner only, re-confirmed with a fresh authenticator code. The link is single-use, 48 h. */
admin.post("/team/invites", requireOwner, async (req, res) => {
  const d = parse(z.object({ email: z.string().trim().toLowerCase().email("Enter a valid email address").max(160), name: z.string().trim().max(80).optional(), level: z.enum(ADMIN_LEVELS).default("admin"), code: z.string() }), req.body);
  await stepUp(req, d.code);
  const existing = await User.findOne({ email: d.email }).select("role vendor");
  if (existing?.role === "admin") throw conflict("That person is already an admin.");
  if (existing?.vendor) throw conflict("That email runs a dealership. Admins need a separate email.");
  await AdminInvite.updateMany({ email: d.email, acceptedAt: null, revokedAt: null }, { revokedAt: new Date() }); // one live invite per email
  const token = randomToken(32);
  const inv = await AdminInvite.create({ email: d.email, name: d.name, level: d.level, tokenHash: sha256(token), invitedBy: req.user!._id, invitedByName: req.user!.name, expiresAt: new Date(Date.now() + 48 * 3600 * 1000) });
  const link = `${env.PUBLIC_SITE_URL.replace(/\/$/, "")}/admin/accept/?token=${token}`;
  const emailed = await sendMail(d.email, `${req.user!.name} invited you to run xauto.lk`,
    `Hello${d.name ? ` ${d.name}` : ""},\n\n${req.user!.name} invited you to join the xauto.lk admin team as ${d.level === "owner" ? "an owner" : "an admin"}.\n\nAccept within 48 hours (the link works once):\n${link}\n\nYou'll set up two-step verification with an authenticator app before you can use the console.\n\nIf you weren't expecting this, ignore this email.\n\n— xauto.lk`);
  await audit(req, "admin.invite_sent", "AdminInvite", inv._id, `Invited ${d.email} as ${d.level}${emailed ? "" : " (link shared manually)"}`);
  await alertOwners(`${req.user!.name} invited ${d.email}`, [`${req.user!.name} invited ${d.email} to join as ${d.level === "owner" ? "an owner" : "an admin"}.`], String(req.user!._id));
  // The link goes back to the inviting owner once, so it can be shared another way when email isn't set up. It's never stored.
  res.status(201).json({ item: inv, emailed, link });
});

admin.delete("/team/invites/:id", requireOwner, async (req, res) => {
  const inv = await AdminInvite.findOneAndUpdate({ _id: assertId(req.params.id, "Invitation"), acceptedAt: null, revokedAt: null }, { revokedAt: new Date() });
  if (!inv) throw notFound("Invitation");
  await audit(req, "admin.invite_revoked", "AdminInvite", inv._id, `Cancelled the invitation for ${inv.email}`);
  res.json({ ok: true });
});

const lastOwnerGuard = async (u: { adminLevel?: string | null; status?: string }) => {
  if (u.adminLevel === "owner" && (await User.countDocuments({ role: "admin", adminLevel: "owner", status: "active" })) <= 1) throw conflict("There has to be at least one owner. Make someone else an owner first.");
};
const teamTarget = async (req: any) => {
  const u = await User.findOne({ _id: assertId(req.params.id, "Admin"), role: "admin" });
  if (!u) throw notFound("Admin");
  if (String(u._id) === String(req.user!._id)) throw forbidden("You can't change your own admin access. Ask another owner.");
  return u;
};

/** Owner ↔ admin. */
admin.patch("/team/:id", requireOwner, async (req, res) => {
  const d = parse(z.object({ level: z.enum(ADMIN_LEVELS), code: z.string() }), req.body);
  await stepUp(req, d.code);
  const u = await teamTarget(req);
  if (d.level === "admin") await lastOwnerGuard(u);
  u.adminLevel = d.level;
  await u.save();
  await audit(req, "admin.level_changed", "User", u._id, `${u.email} is now ${d.level}`);
  await alertOwners(`${u.name} is now ${d.level === "owner" ? "an owner" : "an admin"}`, [`${req.user!.name} changed ${u.name} (${u.email}) to ${d.level}.`], String(req.user!._id));
  res.json({ item: teamView(u) });
});

/** Remove from the team: back to a normal buyer account, signed out everywhere, 2FA kept. */
admin.delete("/team/:id", requireOwner, async (req, res) => {
  const { code } = parse(z.object({ code: z.string() }), req.body ?? {});
  await stepUp(req, code);
  const u = await teamTarget(req);
  await lastOwnerGuard(u);
  u.role = "customer"; u.adminLevel = undefined;
  await u.save();
  await revokeAllSessions(u._id);
  await audit(req, "admin.removed", "User", u._id, `Removed ${u.email} from the admin team`);
  await alertOwners(`${u.name} was removed from the admin team`, [`${req.user!.name} removed ${u.name} (${u.email}). They've been signed out everywhere.`], String(req.user!._id));
  res.json({ ok: true });
});

/** Lost phone: clear their 2FA so they enrol again at next sign-in. Signs them out everywhere. */
admin.post("/team/:id/reset-mfa", requireOwner, async (req, res) => {
  const { code } = parse(z.object({ code: z.string() }), req.body);
  await stepUp(req, code);
  const u = await teamTarget(req);
  u.set("mfa", { enabled: false });
  await u.save();
  await revokeAllSessions(u._id);
  await audit(req, "admin.mfa_reset", "User", u._id, `Reset two-step verification for ${u.email}`);
  await alertOwners(`2FA reset for ${u.name}`, [`${req.user!.name} reset two-step verification for ${u.name} (${u.email}). They must set it up again at next sign-in.`], String(req.user!._id));
  res.json({ ok: true });
});

admin.post("/team/:id/suspend", requireOwner, async (req, res) => {
  const d = parse(z.object({ suspend: z.boolean(), code: z.string() }), req.body);
  await stepUp(req, d.code);
  const u = await teamTarget(req);
  if (d.suspend) await lastOwnerGuard(u);
  u.status = d.suspend ? "suspended" : "active";
  await u.save();
  if (d.suspend) await revokeAllSessions(u._id);
  await audit(req, d.suspend ? "admin.suspended" : "admin.reactivated", "User", u._id, `${d.suspend ? "Suspended" : "Reactivated"} admin ${u.email}`);
  await alertOwners(`${u.name} was ${d.suspend ? "suspended" : "reactivated"}`, [`${req.user!.name} ${d.suspend ? "suspended" : "reactivated"} admin ${u.name} (${u.email}).`], String(req.user!._id));
  res.json({ item: teamView(u) });
});

/* ── Dealerships ──────────────────────────────────────────────────────── */
admin.get("/vendors", async (req, res) => {
  const p = parse(paging, req.query);
  const out = await list(Vendor, { ...search(p.q, ["name", "city", "email", "registrationNo"]), ...statusFilter(p.status) }, p, { createdAt: -1 }, { path: "owner", select: "name email phone" });
  const ids = out.items.map((v: { _id: unknown }) => v._id);
  const stock = await Vehicle.aggregate([{ $match: { vendor: { $in: ids } } }, { $group: { _id: "$vendor", n: { $sum: 1 }, live: { $sum: { $cond: [{ $eq: ["$status", "active"] }, 1, 0] } } } }]);
  res.json({ ...out, items: out.items.map((v: any) => ({ ...v.toJSON(), stock: stock.find((s) => String(s._id) === String(v._id)) ?? { n: 0, live: 0 } })) });
});
admin.patch("/vendors/:id", async (req, res) => {
  const d = parse(z.object({ status: z.enum(VENDOR_STATUS).optional(), statusReason: z.string().trim().max(500).optional(), commissionRate: z.coerce.number().min(0).max(0.5).optional() }), req.body);
  const v = await Vendor.findById(assertId(req.params.id, "Dealership"));
  if (!v) throw notFound("Dealership");
  if (d.status && ["rejected", "suspended"].includes(d.status) && !d.statusReason) throw badRequest("Give a reason so the dealer knows what to fix.", { fields: { statusReason: "Required" } });
  v.set(d);
  if (d.status === "approved") { v.approvedAt ??= new Date(); v.statusReason = undefined; }
  await v.save();
  // A suspended dealership's live listings come off the marketplace immediately.
  if (d.status === "suspended" || d.status === "rejected") await Vehicle.updateMany({ vendor: v._id, status: "active" }, { status: "pending", moderationNote: `Dealership ${d.status}` });
  await audit(req, "admin.vendor_update", "Vendor", v._id, `${v.name}: ${Object.entries(d).map(([k, val]) => `${k}=${val}`).join(", ")}`);
  res.json({ item: v });
});

/* ── Listing moderation ───────────────────────────────────────────────── */
admin.get("/vehicles", async (req, res) => {
  const p = parse(paging, req.query);
  res.json(await list(Vehicle, { ...search(p.q, ["make", "model", "variant", "vin", "stockNo"]), ...statusFilter(p.status) }, p, { updatedAt: -1 }, { path: "vendor", select: "name status" }));
});
admin.post("/vehicles/:id/moderate", async (req, res) => {
  const d = parse(z.object({ decision: z.enum(["approve", "reject", "unpublish"]), note: z.string().trim().max(500).optional() }), req.body);
  const v = await Vehicle.findById(assertId(req.params.id, "Vehicle")).populate<{ vendor: { status: string; name: string } }>("vendor", "status name");
  if (!v) throw notFound("Vehicle");
  if (d.decision === "approve" && v.vendor.status !== "approved") throw conflict("Approve the dealership first; its listings can't go live while it's not approved.");
  if (d.decision !== "approve" && !d.note) throw badRequest("Add a note so the dealer knows what to change.", { fields: { note: "Required" } });
  v.status = d.decision === "approve" ? "active" : d.decision === "reject" ? "rejected" : "pending";
  v.moderationNote = d.note;
  if (d.decision === "approve") v.listedAt ??= new Date();
  await v.save();
  await audit(req, `admin.listing_${d.decision}`, "Vehicle", v._id, `${v.year} ${v.make} ${v.model} (${v.vendor.name}) → ${v.status}`);
  res.json({ item: v });
});

/* ── Leads (all, plus house leads the site owner handles directly) ────── */
admin.get("/leads", async (req, res) => {
  const p = parse(paging.extend({ house: z.enum(["1", "0"]).optional() }), req.query);
  const filter = { ...search(p.q, ["name", "email", "phone", "vehicleLabel"]), ...statusFilter(p.status, "stage"), ...(p.house === "1" && { vendor: null }) };
  res.json(await list(Lead, filter, p, { createdAt: -1 }, { path: "vendor", select: "name" }));
});
admin.patch("/leads/:id", async (req, res) => {
  const d = parse(z.object({ stage: z.enum(LEAD_STAGES).optional(), note: z.string().trim().max(2000).optional(), vendor: z.string().optional() }), req.body);
  const lead = await Lead.findById(assertId(req.params.id, "Lead"));
  if (!lead) throw notFound("Lead");
  if (d.stage) lead.stage = d.stage;
  if (d.note) lead.notes.push({ text: d.note, by: req.user!._id, byName: req.user!.name, at: new Date() });
  if (d.vendor) { // route a house lead to a dealership
    const v = await Vendor.findOne({ _id: assertId(d.vendor, "Dealership"), status: "approved" });
    if (!v) throw badRequest("Pick an approved dealership.");
    lead.vendor = v._id;
  }
  await lead.save();
  await audit(req, "admin.lead_update", "Lead", lead._id, `Lead ${lead.name} updated`);
  res.json({ item: lead });
});

/* ── Finance (read-only across the marketplace) ───────────────────────── */
admin.get("/sales", async (req, res) => {
  const p = parse(paging, req.query);
  res.json(await list(Sale, { ...search(p.q, ["number", "customer.name"]), ...statusFilter(p.status) }, p, { createdAt: -1 }, [{ path: "vendor", select: "name" }, { path: "vehicle", select: "make model year" }]));
});
admin.get("/invoices", async (req, res) => {
  const p = parse(paging, req.query);
  res.json(await list(Invoice, { ...search(p.q, ["number", "customer.name"]), ...statusFilter(p.status) }, p, { issuedAt: -1 }, { path: "vendor", select: "name" }));
});

admin.get("/audit", async (req, res) => {
  const p = parse(paging.extend({ scope: z.enum(["security"]).optional() }), req.query);
  // "security": sign-ins, 2FA and team changes by admins: the trail an owner reviews.
  const security = p.scope === "security" ? { $or: [{ action: /^admin\.(invite|level|removed|mfa|suspended|reactivated|user_update|revoke)/ }, { actorRole: "admin", action: /^auth\./ }] } : {};
  res.json(await list(AuditLog, { ...search(p.q, ["action", "summary", "actorName"]), ...security }, p, { createdAt: -1 }));
});

admin.get("/options/vendors", async (_req, res) => {
  res.json({ vendors: await Vendor.find({ status: "approved" }).select("name city").sort({ name: 1 }).limit(500) });
});

/* ── Settings & AI key ────────────────────────────────────────────────── */
const publicSettings = (s: Awaited<ReturnType<typeof getSettings>>) => ({
  siteName: s.siteName, supportEmail: s.supportEmail, defaultCommissionRate: s.defaultCommissionRate, autoApproveListings: s.autoApproveListings,
  ai: { enabled: s.ai?.enabled ?? false, hasKey: !!s.ai?.encryptedKey, keyLast4: s.ai?.keyLast4 ?? null, model: s.ai?.model, effort: s.ai?.effort, vendorAccess: s.ai?.vendorAccess, updatedAt: s.ai?.updatedAt },
  models: AI_MODELS,
});
admin.get("/settings", async (_req, res) => res.json(publicSettings(await getSettings())));
admin.patch("/settings", async (req, res) => {
  const d = parse(z.object({
    siteName: z.string().trim().min(2).max(60).optional(), supportEmail: z.string().trim().email().optional(),
    defaultCommissionRate: z.coerce.number().min(0).max(0.5).optional(), autoApproveListings: z.boolean().optional(),
    ai: z.object({ enabled: z.boolean().optional(), model: z.enum(AI_MODELS).optional(), effort: z.enum(["low", "medium", "high"]).optional(), vendorAccess: z.boolean().optional() }).optional(),
  }), req.body);
  const s = await getSettings();
  const { ai, ...rest } = d;
  s.set(rest);
  if (ai) for (const [k, v] of Object.entries(ai)) if (v !== undefined) s.set(`ai.${k}`, v);
  if (ai?.enabled && !s.ai?.encryptedKey) throw badRequest("Add an Anthropic API key before enabling the AI agent.");
  await s.save();
  await audit(req, "admin.settings_update", "Setting", "global", `Settings updated: ${Object.keys(d).join(", ")}`);
  res.json(publicSettings(s));
});

/** Validate the key against the API before storing it; it's encrypted at rest and never sent back to any browser. */
admin.put("/settings/ai-key", async (req, res) => {
  const { apiKey } = parse(z.object({ apiKey: z.string().trim().min(20, "That doesn't look like an API key").max(300).startsWith("sk-ant-", "Anthropic keys start with sk-ant-") }), req.body);
  const s = await getSettings();
  try {
    await new Anthropic({ apiKey, maxRetries: 1, timeout: 15000 }).models.retrieve(s.ai?.model ?? "claude-opus-5-5");
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) throw badRequest("Anthropic rejected that key. Check it and try again.", { fields: { apiKey: "Invalid key" } });
    if (err instanceof Anthropic.PermissionDeniedError) throw badRequest("That key doesn't have access to the selected model.", { fields: { apiKey: "No model access" } });
    if (err instanceof Anthropic.APIError) throw badRequest(`Couldn't verify the key (Anthropic API ${err.status}). Try again shortly.`);
    throw badRequest("Couldn't reach the Anthropic API to verify the key. Try again shortly.");
  }
  s.set("ai.encryptedKey", encrypt(apiKey));
  s.set("ai.keyLast4", apiKey.slice(-4));
  s.set("ai.updatedAt", new Date());
  s.set("ai.enabled", true); // saving a verified key switches the agent on; it can be paused from settings
  await s.save();
  await audit(req, "admin.ai_key_set", "Setting", "global", `AI key set (…${apiKey.slice(-4)})`);
  res.json(publicSettings(s));
});
admin.delete("/settings/ai-key", async (req, res) => {
  const s = await getSettings();
  s.set("ai.encryptedKey", undefined); s.set("ai.keyLast4", undefined); s.set("ai.enabled", false); s.set("ai.updatedAt", new Date());
  await s.save();
  await audit(req, "admin.ai_key_removed", "Setting", "global", "AI key removed; agent disabled");
  res.json(publicSettings(s));
});

/** Internal helper for the AI module. */
export async function getAiKey(): Promise<string | null> {
  const s = await getSettings();
  if (!s.ai?.encryptedKey) return null;
  try { return decrypt(s.ai.encryptedKey); } catch { return null; }
}
