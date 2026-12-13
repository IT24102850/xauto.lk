import { Router, type NextFunction, type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import type Anthropic from "@anthropic-ai/sdk";
import { AgentAction, Conversation, Vendor, getSettings } from "../models.js";
import { AiUnavailable, describeVehicle, executeAction, runTurn } from "../ai/agent.js";
import type { Scope } from "../ai/tools.js";
import { audit } from "../lib/audit.js";
import { requireAuth } from "../lib/auth.js";
import { HttpError, assertId, badRequest, conflict, forbidden, notFound, parse } from "../lib/http.js";

export const ai = Router();
ai.use(requireAuth);

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express { interface Request { aiScope?: Scope } }
}

/** Admins always get the agent; vendors only when their dealership is approved and the admin allows vendor access. */
async function scopeOf(req: Request): Promise<{ scope?: Scope; reason?: string }> {
  const s = await getSettings();
  if (req.user!.role === "admin") return req.user!.mfa?.enabled && req.mfa ? { scope: "admin" } : { reason: "Sign in with two-step verification to use the agent." };
  if (req.user!.role !== "vendor") return { reason: "The AI agent is available to dealerships and admins." };
  const v = await Vendor.findById(req.user!.vendor).select("status");
  if (v?.status !== "approved") return { reason: "Your dealership needs to be approved first." };
  if (s.ai?.vendorAccess === false) return { reason: "The site owner has turned off the AI agent for dealerships." };
  req.vendorId = String(v._id);
  return { scope: "vendor" };
}
async function needScope(req: Request, _res: Response, next: NextFunction) {
  const { scope, reason } = await scopeOf(req);
  if (!scope) return next(forbidden(reason));
  req.aiScope = scope;
  next();
}

ai.get("/status", async (req, res) => {
  const s = await getSettings();
  const { scope, reason } = await scopeOf(req);
  const ready = !!(s.ai?.enabled && s.ai?.encryptedKey);
  res.json({ available: !!scope && ready, scope: scope ?? null, model: s.ai?.model,
    reason: !scope ? reason : !ready ? (req.user!.role === "admin" ? "Add an Anthropic API key in Settings to switch the agent on." : "The AI agent hasn't been set up by the site owner yet.") : null });
});

ai.use(needScope);
const own = (req: Request) => ({ owner: req.user!._id, scope: req.aiScope });

/* ── Conversations ────────────────────────────────────────────────────── */
type Block = Anthropic.Beta.BetaContentBlockParam;
function transcript(messages: Anthropic.Beta.BetaMessageParam[]) {
  const out: { role: "user" | "assistant"; text: string; tools?: string[] }[] = [];
  for (const m of messages) {
    if (m.role === "user") {
      const text = typeof m.content === "string" ? m.content : m.content.filter((b): b is Anthropic.Beta.BetaTextBlockParam => b.type === "text").map((b) => b.text).join("\n");
      if (text) out.push({ role: "user", text: text.replace(/^\[Context:[^\]]*\]\s*/, "") });
    } else {
      const blocks = (typeof m.content === "string" ? [{ type: "text", text: m.content }] : m.content) as Block[];
      const text = blocks.filter((b): b is Anthropic.Beta.BetaTextBlockParam => b.type === "text").map((b) => b.text).join("\n\n");
      const tools = blocks.filter((b): b is Anthropic.Beta.BetaToolUseBlockParam => b.type === "tool_use").map((b) => b.name);
      const last = out[out.length - 1];
      // Merge consecutive assistant steps of one turn into a single bubble.
      if (last?.role === "assistant") { last.text = [last.text, text].filter(Boolean).join("\n\n"); last.tools = [...(last.tools ?? []), ...tools]; }
      else out.push({ role: "assistant", text, tools });
    }
  }
  return out;
}

/** A run that died with the process (deploy, crash) is rolled back instead of staying "running" forever. */
async function recoverStale(c: InstanceType<typeof Conversation>) {
  if (c.status === "running" && c.runStartedAt && Date.now() - c.runStartedAt.getTime() > 10 * 60 * 1000) {
    c.messages.splice(c.runStartLen ?? c.messages.length);
    c.status = "error"; c.lastError = "The previous request was interrupted. Please send it again.";
    c.markModified("messages");
    await c.save();
  }
  return c;
}

ai.get("/conversations", async (req, res) => {
  const items = await Conversation.find(own(req)).select("title status updatedAt usage").sort({ updatedAt: -1 }).limit(50);
  res.json({ items });
});
ai.post("/conversations", async (req, res) => {
  const c = await Conversation.create({ ...own(req), vendor: req.vendorId });
  res.status(201).json({ item: c });
});
ai.get("/conversations/:id", async (req, res) => {
  const c = await Conversation.findOne({ _id: assertId(req.params.id, "Conversation"), ...own(req) });
  if (!c) throw notFound("Conversation");
  await recoverStale(c);
  const actions = await AgentAction.find({ conversation: c._id }).sort({ createdAt: 1 });
  res.json({ item: c, transcript: c.status === "running" ? transcript((c.messages as never[]).slice(0, c.runStartLen ?? 0)) : transcript(c.messages as never[]), actions,
    pendingText: c.status === "running" ? (() => { const m = c.messages[c.runStartLen ?? 0] as { content?: unknown } | undefined; return typeof m?.content === "string" ? m.content.replace(/^\[Context:[^\]]*\]\s*/, "") : null; })() : null });
});
ai.delete("/conversations/:id", async (req, res) => {
  const r = await Conversation.deleteOne({ _id: assertId(req.params.id, "Conversation"), ...own(req), status: { $ne: "running" } });
  if (!r.deletedCount) throw conflict("Can't delete this conversation right now.");
  await AgentAction.updateMany({ conversation: req.params.id, status: "pending" }, { status: "rejected", result: "Conversation deleted" });
  res.json({ ok: true });
});

const chatLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 60, keyGenerator: (req) => String(req.user?._id), standardHeaders: "draft-8", legacyHeaders: false,
  message: { error: { code: "rate_limited", message: "You've sent a lot of messages to the agent this hour. Try again later." } } });
ai.post("/conversations/:id/messages", chatLimiter, async (req, res) => {
  const { text } = parse(z.object({ text: z.string().trim().min(1, "Type a message").max(4000) }), req.body);
  const c = await Conversation.findOne({ _id: assertId(req.params.id, "Conversation"), ...own(req) });
  if (!c) throw notFound("Conversation");
  await recoverStale(c);
  if (c.status === "running") throw conflict("The agent is still working on your last message.");
  // Atomic claim so two tabs can't start overlapping runs on one transcript.
  const claimed = await Conversation.updateOne({ _id: c._id, status: { $ne: "running" } },
    { status: "running", progress: [], lastError: null, runStartedAt: new Date(), runStartLen: c.messages.length });
  if (!claimed.modifiedCount) throw conflict("The agent is still working on your last message.");
  void runTurn(String(c._id), text, { scope: req.aiScope!, vendorId: req.vendorId, userId: String(req.user!._id) });
  res.status(202).json({ ok: true });
});

/* ── Approval queue ───────────────────────────────────────────────────── */
const actionScope = (req: Request): { scope: Scope; vendor?: string } => (req.aiScope === "admin" ? { scope: "admin" } : { scope: "vendor", vendor: req.vendorId });
ai.get("/actions", async (req, res) => {
  const status = parse(z.object({ status: z.enum(["pending", "executed", "rejected", "failed", "all"]).default("pending") }), req.query).status;
  const items = await AgentAction.find({ ...actionScope(req), ...(status !== "all" && { status }) }).sort({ createdAt: -1 }).limit(100);
  res.json({ items });
});
ai.post("/actions/:id/approve", async (req, res) => {
  const id = assertId(req.params.id, "Action");
  if (!(await AgentAction.exists({ _id: id, ...actionScope(req) }))) throw notFound("Action");
  try {
    const a = await executeAction(id, { id: String(req.user!._id), scope: req.aiScope!, vendorId: req.vendorId });
    await audit(req, `ai.action_${a.status}`, "AgentAction", a._id, `${a.summary} → ${a.result}`);
    res.json({ item: a });
  } catch (err) {
    throw badRequest(err instanceof Error ? err.message : "Couldn't run this action.");
  }
});
ai.post("/actions/:id/reject", async (req, res) => {
  const a = await AgentAction.findOneAndUpdate({ _id: assertId(req.params.id, "Action"), ...actionScope(req), status: "pending" },
    { status: "rejected", decidedBy: req.user!._id, decidedAt: new Date() }, { new: true });
  if (!a) throw notFound("Action");
  await audit(req, "ai.action_rejected", "AgentAction", a._id, a.summary ?? "Rejected");
  res.json({ item: a });
});

/* ── One-shot helpers ─────────────────────────────────────────────────── */
ai.post("/describe-vehicle", rateLimit({ windowMs: 60 * 60 * 1000, limit: 40, keyGenerator: (req) => String(req.user?._id) }), async (req, res) => {
  const v = parse(z.object({
    type: z.string().max(40).optional(), condition: z.string().max(20).optional(), engineCc: z.coerce.number().optional(),
    make: z.string().max(60), model: z.string().max(80), variant: z.string().max(80).optional(), year: z.coerce.number().int(),
    mileage: z.coerce.number().optional(), fuel: z.string().max(30).optional(), transmission: z.string().max(20).optional(), bodyType: z.string().max(30).optional(),
    color: z.string().max(40).optional(), features: z.array(z.string().max(80)).max(40).optional(), notes: z.string().max(1000).optional(),
  }), req.body);
  try {
    res.json({ text: await describeVehicle(v) });
  } catch (err) {
    if (err instanceof AiUnavailable) throw new HttpError(503, err.message, "ai_unavailable");
    throw new HttpError(502, "The AI service couldn't write a description right now. Try again.", "ai_error");
  }
});
