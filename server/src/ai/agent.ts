import Anthropic from "@anthropic-ai/sdk";
import { AgentAction, Appointment, Conversation, Lead, Vehicle, Vendor, getSettings } from "../models.js";
import { getAiKey } from "../routes/admin.js";
import { TOOL_LABELS, runTool, toolsFor, type Scope, type ToolContext } from "./tools.js";

type Msg = Anthropic.Beta.BetaMessageParam;
const MAX_STEPS = 10;

const SYSTEM: Record<Scope, string> = {
  admin: `You are the operations agent inside the xauto.lk admin console. xauto.lk is a Sri Lankan marketplace for luxury, performance and electric cars; independent dealerships list stock and run their sales on it. Prices are in Sri Lankan rupees (LKR). The person you're working with is the site owner.

You can read live marketplace data with tools: overview metrics, inventory across all dealerships, leads, sales, appointments, approval queues and price benchmarks. Look things up rather than guessing, and cite the figures you used.

You never change data directly. The propose_* tools queue an action that the admin approves or rejects in the dashboard; after queueing, say plainly what you queued and that it's waiting for approval. Only propose an action when the admin asked for it or it clearly follows from what they asked; when you're recommending something, explain why in a sentence.

When reviewing a dealership or listing, weigh completeness (registration number, description, photos, plausible price against benchmarks) and say what's missing. Keep answers short and scannable: lead with the answer, use brief bullet points for lists, format money as LKR with thousands separators.`,
  vendor: `You are the sales and operations assistant inside a dealership's workspace on xauto.lk, a Sri Lankan marketplace for luxury, performance and electric cars. Prices are in Sri Lankan rupees (LKR). The person you're working with runs or works at this dealership; you only ever see this dealership's own data.

You can read their inventory, leads, appointments, sales figures and marketplace price benchmarks with tools. Look things up rather than guessing, and cite the figures you used.

You never change data directly. The propose_* tools queue an action that the user approves or rejects in their workspace; after queueing, say plainly what you queued and that it's waiting for approval. Only propose an action when the user asked for it or it clearly follows from what they asked.

Typical jobs: spotting leads that have gone quiet and drafting follow-up messages, suggesting price changes for slow-moving stock using benchmarks and days listed, writing listing descriptions, and scheduling test drives. When you draft a message to a customer, write it ready to send: warm, concise, no placeholders unless a detail is genuinely unknown. Keep answers short and scannable: lead with the answer, use brief bullet points for lists, format money as LKR with thousands separators.`,
};

export class AiUnavailable extends Error {}

export async function aiClient() {
  const s = await getSettings();
  if (!s.ai?.enabled) throw new AiUnavailable("The AI agent is turned off. An admin can enable it in Settings.");
  const key = await getAiKey();
  if (!key) throw new AiUnavailable("No Anthropic API key is configured. An admin can add one in Settings.");
  return { client: new Anthropic({ apiKey: key, timeout: 5 * 60 * 1000 }), model: s.ai.model ?? "claude-opus-5-5", effort: (s.ai.effort ?? "medium") as "low" | "medium" | "high", vendorAccess: s.ai.vendorAccess !== false };
}

/** Request options shared by every call; refusal fallbacks are server-side where the model supports them. */
function requestBase(model: string, effort: "low" | "medium" | "high") {
  const withFallback = model !== "claude-haiku-5-5";
  return {
    model,
    max_tokens: 16000,
    thinking: { type: "adaptive" as const },
    output_config: { effort },
    cache_control: { type: "ephemeral" as const },
    ...(withFallback && { betas: ["server-side-fallback-2026-07-01"] as Anthropic.Beta.AnthropicBeta[], fallbacks: "default" as const }),
  };
}

/**
 * Run one user turn to completion in the background. Progress and the final transcript are written to the
 * conversation document; the browser polls it (agent turns can outlast proxy timeouts).
 */
export async function runTurn(conversationId: string, userText: string, ctx: Omit<ToolContext, "conversationId">) {
  const convo = await Conversation.findById(conversationId);
  if (!convo) return;
  const startLen = convo.messages.length; // a failed or refused turn is rolled back to here
  try {
    const { client, model, effort } = await aiClient();
    const messages = convo.messages as Msg[];
    const first = messages.length === 0;
    let header = "";
    if (first) {
      const vendor = ctx.vendorId ? await Vendor.findById(ctx.vendorId).select("name city") : null;
      const today = new Date().toLocaleString("en-LK", { timeZone: "Asia/Colombo", dateStyle: "full", timeStyle: "short" });
      header = `[Context: ${ctx.scope === "admin" ? "admin console" : `dealership ${vendor?.name ?? ""}${vendor?.city ? `, ${vendor.city}` : ""}`}. Now: ${today} (Asia/Colombo).]\n\n`;
    }
    messages.push({ role: "user", content: header + userText });

    const tools = toolsFor(ctx.scope);
    const toolCtx: ToolContext = { ...ctx, conversationId };
    for (let step = 0; step < MAX_STEPS; step++) {
      const response = await client.beta.messages.create({ ...requestBase(model, effort), system: SYSTEM[ctx.scope], tools, messages });
      convo.usage!.input += response.usage.input_tokens + (response.usage.cache_read_input_tokens ?? 0) + (response.usage.cache_creation_input_tokens ?? 0);
      convo.usage!.output += response.usage.output_tokens;
      messages.push({ role: "assistant", content: response.content });

      if (response.stop_reason === "refusal") throw new AiUnavailable("The AI declined that request. Try rephrasing it, or ask about your inventory, leads or sales.");
      if (response.stop_reason === "pause_turn") continue;
      const calls = response.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
      if (response.stop_reason !== "tool_use" || calls.length === 0) break;
      if (response.stop_reason === "tool_use" && step === MAX_STEPS - 1) {
        messages.push({ role: "user", content: calls.map((c) => ({ type: "tool_result" as const, tool_use_id: c.id, content: "Step limit reached; summarise what you have so far.", is_error: true })) });
        const wrap = await client.beta.messages.create({ ...requestBase(model, effort), system: SYSTEM[ctx.scope], tools, messages });
        messages.push({ role: "assistant", content: wrap.content });
        break;
      }

      // Run every call from this turn, then return all results together in one user message.
      const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
      for (const call of calls) {
        const r = await runTool(call.name, call.input, toolCtx);
        results.push({ type: "tool_result", tool_use_id: call.id, content: r.content, ...(r.isError && { is_error: true }) });
        convo.progress.push({ tool: call.name, label: TOOL_LABELS[call.name] ?? call.name, ok: !r.isError, at: new Date() });
      }
      messages.push({ role: "user", content: results });
      convo.markModified("messages");
      await convo.save(); // persist progress so the UI can show the live tool trace
    }

    if (first) convo.title = userText.replace(/\s+/g, " ").slice(0, 60) + (userText.length > 60 ? "…" : "");
    convo.messages = messages;
    convo.status = "idle";
    convo.lastError = undefined;
  } catch (err) {
    convo.status = "error";
    convo.lastError = err instanceof AiUnavailable ? err.message
      : err instanceof Anthropic.AuthenticationError ? "The configured Anthropic API key was rejected. An admin needs to update it in Settings."
      : err instanceof Anthropic.RateLimitError ? "The AI service is busy (rate limited). Try again in a minute."
      : err instanceof Anthropic.APIError ? `The AI service returned an error (${err.status}). Try again.`
      : "The agent hit an unexpected error. Try again.";
    if (!(err instanceof AiUnavailable) && !(err instanceof Anthropic.APIError)) console.error("agent turn failed", err);
    // Roll back the whole turn so the stored transcript always ends on a complete assistant reply.
    convo.messages.splice(startLen);
  }
  convo.markModified("messages");
  await convo.save();
}

/** Single-shot helper: draft a listing description from structured vehicle data. */
export async function describeVehicle(v: Record<string, unknown>) {
  const { client, model, effort } = await aiClient();
  const response = await client.beta.messages.create({
    ...requestBase(model, effort === "high" ? "medium" : effort),
    max_tokens: 4000,
    system: "You write vehicle listings for xauto.lk, a Sri Lankan marketplace for every kind of vehicle: cars, motorbikes, three wheelers, vans, buses, lorries, heavy machinery, tractors, boats and bicycles. Write 90–140 words of plain prose (no headings, no bullet points, no emojis, no invented facts) suited to the vehicle type given: open with what makes this vehicle desirable, then condition, key specs and who it suits (a family, a business, a hire operator, a farmer…). Use only details given. Return only the listing text.",
    messages: [{ role: "user", content: `Vehicle data:\n${JSON.stringify(v, null, 2)}` }],
  });
  if (response.stop_reason === "refusal") throw new AiUnavailable("The AI couldn't write this description.");
  return response.content.filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text").map((b) => b.text).join("\n").trim();
}

/** Execute an approved action. Ownership is re-checked here, because data may have changed since it was proposed. */
export async function executeAction(actionId: string, approver: { id: string; scope: Scope; vendorId?: string }) {
  const a = await AgentAction.findById(actionId);
  if (!a || a.status !== "pending") throw new Error("This action is no longer pending.");
  if (a.scope !== approver.scope || (a.scope === "vendor" && String(a.vendor) !== approver.vendorId)) throw new Error("You can't approve this action.");
  const p = a.params as Record<string, any>;
  const own = a.scope === "vendor" ? { vendor: a.vendor } : {};
  let result = "";
  try {
    switch (a.type) {
      case "lead_update": {
        const l = await Lead.findOne({ _id: p.lead_id, ...own });
        if (!l) throw new Error("Lead not found");
        if (p.stage) l.stage = p.stage;
        if (p.note) l.notes.push({ text: p.note, byName: "AI agent (approved)", by: approver.id as never, at: new Date() });
        if (p.next_follow_up) l.nextFollowUp = new Date(p.next_follow_up);
        await l.save(); result = `Lead ${l.name} updated`; break;
      }
      case "vehicle_update": {
        const v = await Vehicle.findOne({ _id: p.vehicle_id, ...own });
        if (!v || v.status === "sold") throw new Error("Vehicle not found or already sold");
        if (p.price != null) v.price = p.price;
        if (p.description) v.description = p.description;
        if (p.status) v.status = p.status;
        await v.save(); result = `${v.make} ${v.model} updated`; break;
      }
      case "appointment_create": {
        const vehicle = p.vehicle_id ? await Vehicle.findOne({ _id: p.vehicle_id, ...own }).select("vendor") : null;
        const vendorId = a.scope === "vendor" ? a.vendor : vehicle?.vendor;
        if (!vendorId) throw new Error("Vehicle not found");
        await Appointment.create({ vendor: vendorId, vehicle: p.vehicle_id ?? undefined, lead: p.lead_id ?? undefined, customerName: p.customer_name, phone: p.phone ?? undefined, type: p.type, scheduledAt: new Date(p.scheduled_at) });
        result = "Appointment booked"; break;
      }
      case "vendor_decision": {
        if (a.scope !== "admin") throw new Error("Not allowed");
        const status = { approve: "approved", reject: "rejected", suspend: "suspended" }[p.decision as string]!;
        const v = await Vendor.findByIdAndUpdate(p.vendor_id, { status, statusReason: p.decision === "approve" ? undefined : p.reason, ...(status === "approved" && { approvedAt: new Date() }) }, { new: true });
        if (!v) throw new Error("Dealership not found");
        if (status !== "approved") await Vehicle.updateMany({ vendor: v._id, status: "active" }, { status: "pending", moderationNote: `Dealership ${status}` });
        result = `${v.name} ${status}`; break;
      }
      case "listing_decision": {
        if (a.scope !== "admin") throw new Error("Not allowed");
        const v = await Vehicle.findById(p.vehicle_id).populate<{ vendor: { status: string } }>("vendor", "status");
        if (!v || v.status !== "pending") throw new Error("Listing is no longer pending");
        if (p.decision === "approve" && v.vendor.status !== "approved") throw new Error("Dealership isn't approved");
        v.status = p.decision === "approve" ? "active" : "rejected"; v.moderationNote = p.reason;
        if (v.status === "active") v.listedAt ??= new Date();
        await v.save(); result = `Listing ${v.status}`; break;
      }
      case "lead_route": {
        if (a.scope !== "admin") throw new Error("Not allowed");
        const v = await Vendor.findOne({ _id: p.vendor_id, status: "approved" });
        const r = v && await Lead.updateOne({ _id: p.lead_id, vendor: null }, { vendor: v._id });
        if (!v || !r?.modifiedCount) throw new Error("Lead already assigned or dealership unavailable");
        result = `Lead routed to ${v.name}`; break;
      }
      default: throw new Error(`Unknown action ${a.type}`);
    }
    a.status = "executed"; a.result = result;
  } catch (err) {
    a.status = "failed"; a.result = err instanceof Error ? err.message : "Failed";
  }
  a.decidedBy = approver.id as never; a.decidedAt = new Date();
  await a.save();
  return a;
}
