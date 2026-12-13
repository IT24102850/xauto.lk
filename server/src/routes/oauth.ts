/** Consent screen and connected-apps API for the Claude connector (browser-facing, so it lives under /api with CSRF + session). */
import { Router, type Request } from "express";
import { z } from "zod";
import { mcpUrl } from "../config.js";
import { OAuthConnection } from "../models.js";
import { audit } from "../lib/audit.js";
import { requireAuth } from "../lib/auth.js";
import { assertId, badRequest, forbidden, notFound, parse } from "../lib/http.js";
import { SCOPES, approve, deny, pendingRequest } from "../mcp/oauth.js";

export const oauth = Router();

oauth.get("/info", (_req, res) => { res.json({ mcpUrl, scopes: SCOPES }); });

/** Admins may only connect from a session that passed two-step verification, matching the admin console. */
function blocker(req: Request): string | null {
  const u = req.user!;
  if (u.status !== "active") return "This account is suspended.";
  if (u.role === "admin" && !(u.mfa?.enabled && req.mfa)) return "Admins connect from a session signed in with two-step verification. Sign out, sign in again with your authenticator code, then retry.";
  return null;
}

const requestId = z.string().min(20).max(64).regex(/^[\w-]+$/);

oauth.get("/requests/:id", requireAuth, async (req, res) => {
  const p = await pendingRequest(parse(requestId, req.params.id));
  if (!p) throw notFound("Connection request");
  const redirect = new URL(p.grant.redirectUri);
  const meta = p.client.metadata as { client_name?: string; client_uri?: string; logo_uri?: string; redirect_uris?: string[] };
  const loopbackOnly = (meta.redirect_uris ?? []).every((u) => ["localhost", "127.0.0.1", "[::1]"].includes(new URL(u).hostname));
  res.json({
    client: { name: meta.client_name ?? "An unnamed app", uri: meta.client_uri, redirectHost: redirect.host, loopbackOnly },
    scopes: p.grant.scopes, expiresAt: p.grant.expiresAt, blocked: blocker(req),
    account: { name: req.user!.name, email: req.user!.email, role: req.user!.role },
  });
});

const Decision = z.object({ approve: z.boolean(), scopes: z.array(z.enum(SCOPES as [string, ...string[]])).optional() });
oauth.post("/requests/:id/decision", requireAuth, async (req, res) => {
  const id = parse(requestId, req.params.id);
  const d = parse(Decision, req.body);
  const p = await pendingRequest(id);
  if (!p) throw notFound("Connection request");
  const name = (p.client.metadata as { client_name?: string }).client_name ?? "MCP client";
  if (!d.approve) {
    const redirect = await deny(id);
    await audit(req, "connector.denied", "User", req.user!._id, `Declined to connect ${name}`);
    res.json({ redirect });
    return;
  }
  const reason = blocker(req);
  if (reason) throw forbidden(reason);
  const scopes = (d.scopes ?? p.grant.scopes).filter((s) => p.grant.scopes.includes(s as never));
  if (!scopes.includes("xauto:read")) throw badRequest("Reading your xauto data is required to connect.");
  const redirect = await approve(id, req.user!._id, scopes);
  if (!redirect) throw notFound("Connection request");
  await audit(req, "connector.approved", "User", req.user!._id, `Connected ${name} (${scopes.join(", ")})`, { redirectHost: new URL(p.grant.redirectUri).host });
  res.json({ redirect });
});

oauth.get("/connections", requireAuth, async (req, res) => {
  const items = await OAuthConnection.find({ user: req.user!._id, revokedAt: null, refreshExpiresAt: { $gt: new Date() } })
    .select("clientName scopes createdAt lastUsedAt refreshExpiresAt").sort({ createdAt: -1 });
  res.json({ items });
});

oauth.delete("/connections/:id", requireAuth, async (req, res) => {
  const c = await OAuthConnection.findOneAndUpdate({ _id: assertId(req.params.id, "Connection"), user: req.user!._id, revokedAt: null }, { revokedAt: new Date() });
  if (!c) throw notFound("Connection");
  await audit(req, "connector.revoked", "User", req.user!._id, `Disconnected ${c.clientName ?? "an app"}`);
  res.json({ ok: true });
});
