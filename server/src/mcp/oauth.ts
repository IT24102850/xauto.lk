/**
 * The OAuth 2.1 authorization server behind the Claude connector.
 * The MCP SDK's router supplies the protocol endpoints (metadata, /register, /authorize, /token, /revoke,
 * PKCE S256 checks, redirect_uri matching); this provider supplies storage and xauto's own rules:
 *  - sign-in and consent happen on the xauto site (/connect/), with the user's normal session and 2FA;
 *  - tokens are opaque random strings, stored only as SHA-256 hashes, bound to this MCP server (RFC 8707);
 *  - refresh tokens rotate on every use, and replaying an old one revokes the whole connection;
 *  - a token stops working as soon as the account is suspended or its password changes.
 */
import type { Response } from "express";
import type { OAuthRegisteredClientsStore } from "@modelcontextprotocol/sdk/server/auth/clients.js";
import type { AuthorizationParams, OAuthServerProvider } from "@modelcontextprotocol/sdk/server/auth/provider.js";
import type { AuthInfo } from "@modelcontextprotocol/sdk/server/auth/types.js";
import type { OAuthClientInformationFull, OAuthTokenRevocationRequest, OAuthTokens } from "@modelcontextprotocol/sdk/shared/auth.js";
import {
  InvalidClientMetadataError, InvalidGrantError, InvalidScopeError, InvalidTargetError, InvalidTokenError,
} from "@modelcontextprotocol/sdk/server/auth/errors.js";
import { mcpUrl, siteUrl } from "../config.js";
import { OAUTH_SCOPES, OAuthClient, OAuthConnection, OAuthGrant, User } from "../models.js";
import { decrypt, encrypt, randomToken, sha256 } from "../lib/crypto.js";

export const SCOPES = [...OAUTH_SCOPES];
export type Scope = (typeof OAUTH_SCOPES)[number];

const ACCESS_TTL_S = 60 * 60; // 1 hour
const REFRESH_TTL_MS = { default: 30 * 864e5, admin: 7 * 864e5 }; // admins reconnect weekly
const REQUEST_TTL_MS = 10 * 60 * 1000; // time to finish sign-in + consent
const CODE_TTL_MS = 2 * 60 * 1000;
const UNUSED_CLIENT_TTL_MS = 24 * 3600 * 1000;

const sameResource = (a: string | URL, b: string | URL) => String(a).replace(/[#].*$/, "").replace(/\/$/, "") === String(b).replace(/[#].*$/, "").replace(/\/$/, "");
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

/* ── Clients (Dynamic Client Registration, RFC 7591) ─────────────────── */
const clientsStore: OAuthRegisteredClientsStore = {
  async getClient(clientId) {
    const c = await OAuthClient.findOne({ clientId }).lean();
    if (!c) return undefined;
    return {
      ...(c.metadata as object), client_id: c.clientId, client_id_issued_at: c.issuedAt,
      ...(c.secretEnc && { client_secret: decrypt(c.secretEnc), client_secret_expires_at: c.secretExpiresAt }),
    } as OAuthClientInformationFull;
  },
  async registerClient(client) {
    // Redirects must be HTTPS, or loopback for native apps like Claude Code (MCP auth spec, Communication Security).
    if (!client.redirect_uris?.length || client.redirect_uris.length > 10) throw new InvalidClientMetadataError("Register between 1 and 10 redirect_uris.");
    for (const uri of client.redirect_uris) {
      let u: URL;
      try { u = new URL(uri); } catch { throw new InvalidClientMetadataError(`Invalid redirect_uri: ${uri}`); }
      if (u.hash || !(u.protocol === "https:" || (u.protocol === "http:" && LOOPBACK.has(u.hostname)))) {
        throw new InvalidClientMetadataError("redirect_uris must use https (or http on a loopback address) and have no fragment.");
      }
    }
    const full = client as OAuthClientInformationFull;
    const { client_id, client_secret, client_secret_expires_at, client_id_issued_at, ...metadata } = full;
    if (metadata.client_name) metadata.client_name = String(metadata.client_name).slice(0, 100);
    await OAuthClient.create({
      clientId: client_id, issuedAt: client_id_issued_at, metadata,
      ...(client_secret && { secretEnc: encrypt(client_secret), secretExpiresAt: client_secret_expires_at }),
      expiresAt: new Date(Date.now() + UNUSED_CLIENT_TTL_MS),
    });
    return full;
  },
};

/** A code presented twice has leaked: end whatever connection it produced (OAuth 2.1 §4.1.3). */
async function revokeReplayed(connection: unknown) {
  if (connection) await OAuthConnection.updateOne({ _id: connection, revokedAt: null }, { revokedAt: new Date() });
}

/* ── Tokens ───────────────────────────────────────────────────────────── */
const newPair = () => ({ access: `xat_${randomToken(32)}`, refresh: `xrt_${randomToken(40)}` });
const tokenResponse = (p: { access: string; refresh: string }, scopes: string[]): OAuthTokens => ({
  access_token: p.access, token_type: "Bearer", expires_in: ACCESS_TTL_S, refresh_token: p.refresh, scope: scopes.join(" "),
});

/** Who may hold a connector token, re-checked at every use. */
async function eligibleUser(userId: unknown, issuedAfter?: Date) {
  const u = await User.findById(userId).select("name email role status vendor adminLevel passwordChangedAt mfa.enabled");
  if (!u || u.status !== "active") return null;
  if (issuedAfter && u.passwordChangedAt && u.passwordChangedAt > issuedAfter) return null; // password changed since: sign in again
  if (u.role === "admin" && !u.mfa?.enabled) return null;
  return u;
}

export const provider: OAuthServerProvider = {
  get clientsStore() { return clientsStore; },

  /** Park the request and send the browser to the xauto consent screen, where the user signs in and decides. */
  async authorize(client: OAuthClientInformationFull, params: AuthorizationParams, res: Response) {
    const asked = params.scopes?.filter((s) => s !== "offline_access") ?? [];
    const unknown = asked.filter((s) => !SCOPES.includes(s as Scope));
    if (unknown.length) throw new InvalidScopeError(`Unknown scope: ${unknown.join(", ")}. Supported: ${SCOPES.join(" ")}`);
    if (params.resource && !sameResource(params.resource, mcpUrl)) throw new InvalidTargetError(`This server only issues tokens for ${mcpUrl}`);
    const requestId = randomToken(24);
    await OAuthGrant.create({
      requestId, clientId: client.client_id, redirectUri: params.redirectUri, codeChallenge: params.codeChallenge,
      scopes: (asked.length ? asked : SCOPES) as Scope[], state: params.state, resource: mcpUrl, expiresAt: new Date(Date.now() + REQUEST_TTL_MS),
    });
    res.redirect(302, `${siteUrl}/connect/?request=${encodeURIComponent(requestId)}`);
  },

  async challengeForAuthorizationCode(client, code) {
    // The SDK calls this first (to check PKCE), so this is also where a replayed code is caught.
    const g = await OAuthGrant.findOne({ codeHash: sha256(code), clientId: client.client_id }).select("codeChallenge codeExpiresAt status connection");
    if (g?.status === "used") await revokeReplayed(g.connection);
    if (!g || g.status !== "approved" || !g.codeExpiresAt || g.codeExpiresAt < new Date()) throw new InvalidGrantError("Invalid or expired authorization code");
    return g.codeChallenge;
  },

  async exchangeAuthorizationCode(client, code, _verifier, redirectUri, resource) {
    // Claim the code atomically: it works exactly once.
    const g = await OAuthGrant.findOneAndUpdate(
      { codeHash: sha256(code), clientId: client.client_id, status: "approved", codeExpiresAt: { $gt: new Date() } },
      { status: "used" }, { new: true },
    );
    if (!g) {
      const used = await OAuthGrant.findOne({ codeHash: sha256(code), status: "used" }).select("connection");
      if (used) await revokeReplayed(used.connection);
      throw new InvalidGrantError("Invalid or expired authorization code");
    }
    if (redirectUri !== undefined && redirectUri !== g.redirectUri) throw new InvalidGrantError("redirect_uri doesn't match the authorization request");
    if (resource && !sameResource(resource, g.resource ?? mcpUrl)) throw new InvalidTargetError("resource doesn't match the authorization request");
    const user = await eligibleUser(g.user);
    if (!user) throw new InvalidGrantError("This account can't connect right now");

    const pair = newPair();
    const conn = await OAuthConnection.create({
      user: user._id, clientId: client.client_id, clientName: client.client_name ?? "MCP client", scopes: g.scopes, resource: g.resource ?? mcpUrl,
      accessHash: sha256(pair.access), accessExpiresAt: new Date(Date.now() + ACCESS_TTL_S * 1000),
      refreshHash: sha256(pair.refresh), refreshExpiresAt: new Date(Date.now() + (user.role === "admin" ? REFRESH_TTL_MS.admin : REFRESH_TTL_MS.default)),
      lastUsedAt: new Date(),
    });
    await Promise.all([
      OAuthGrant.updateOne({ _id: g._id }, { connection: conn._id }),
      OAuthClient.updateOne({ clientId: client.client_id }, { $unset: { expiresAt: 1 } }), // a client that's been used stays registered
    ]);
    return tokenResponse(pair, g.scopes);
  },

  async exchangeRefreshToken(client, refreshToken, scopes, resource) {
    const hash = sha256(refreshToken);
    const conn = await OAuthConnection.findOne({ refreshHash: hash, clientId: client.client_id });
    if (!conn) {
      // An already-rotated refresh token is being replayed: someone else has a copy. Revoke the connection.
      await OAuthConnection.updateOne({ prevRefreshHash: hash, clientId: client.client_id }, { revokedAt: new Date() });
      throw new InvalidGrantError("Invalid refresh token");
    }
    if (conn.revokedAt || conn.refreshExpiresAt < new Date()) throw new InvalidGrantError("This connection has ended. Connect again.");
    if (resource && !sameResource(resource, conn.resource)) throw new InvalidTargetError("resource doesn't match this connection");
    const granted = scopes?.length ? scopes : conn.scopes;
    if (granted.some((s) => !conn.scopes.includes(s as Scope))) throw new InvalidScopeError("A refresh can't add scopes");
    const user = await eligibleUser(conn.user, conn.createdAt);
    if (!user) { conn.revokedAt = new Date(); await conn.save(); throw new InvalidGrantError("This account can't use the connector right now. Connect again."); }

    const pair = newPair();
    // Rotate in one conditional write, so two refreshes racing with the same token can't both win.
    const ok = await OAuthConnection.updateOne({ _id: conn._id, refreshHash: hash }, {
      accessHash: sha256(pair.access), accessExpiresAt: new Date(Date.now() + ACCESS_TTL_S * 1000),
      refreshHash: sha256(pair.refresh), prevRefreshHash: hash, scopes: granted as Scope[], lastUsedAt: new Date(),
      refreshExpiresAt: new Date(Date.now() + (user.role === "admin" ? REFRESH_TTL_MS.admin : REFRESH_TTL_MS.default)),
    });
    if (!ok.modifiedCount) throw new InvalidGrantError("Invalid refresh token");
    return tokenResponse(pair, granted);
  },

  async verifyAccessToken(token): Promise<AuthInfo> {
    const conn = await OAuthConnection.findOne({ accessHash: sha256(token) });
    if (!conn || conn.revokedAt || conn.accessExpiresAt < new Date()) throw new InvalidTokenError("Invalid or expired access token");
    const user = await eligibleUser(conn.user, conn.createdAt);
    if (!user) throw new InvalidTokenError("This account can't use the connector right now");
    if (!conn.lastUsedAt || Date.now() - conn.lastUsedAt.getTime() > 5 * 60_000) void OAuthConnection.updateOne({ _id: conn._id }, { lastUsedAt: new Date() }).exec();
    return {
      token, clientId: conn.clientId, scopes: conn.scopes, expiresAt: Math.floor(conn.accessExpiresAt.getTime() / 1000),
      resource: new URL(conn.resource), extra: { userId: String(user._id), connectionId: String(conn._id) },
    };
  },

  async revokeToken(client, request: OAuthTokenRevocationRequest) {
    const h = sha256(request.token);
    await OAuthConnection.updateOne({ clientId: client.client_id, $or: [{ accessHash: h }, { refreshHash: h }] }, { revokedAt: new Date() });
  },
};

/* ── Consent (called by /api/oauth routes once the user has decided) ──── */
export async function pendingRequest(requestId: string) {
  const g = await OAuthGrant.findOne({ requestId, status: "pending", expiresAt: { $gt: new Date() } });
  if (!g) return null;
  const client = await OAuthClient.findOne({ clientId: g.clientId }).lean();
  return client ? { grant: g, client } : null;
}

/** Approve: mint the one-time code and return where to send the browser. */
export async function approve(requestId: string, userId: unknown, scopes: string[]) {
  const code = randomToken(32);
  const g = await OAuthGrant.findOneAndUpdate(
    { requestId, status: "pending", expiresAt: { $gt: new Date() } },
    { status: "approved", user: userId, scopes, codeHash: sha256(code), codeExpiresAt: new Date(Date.now() + CODE_TTL_MS) }, { new: true },
  );
  if (!g) return null;
  const to = new URL(g.redirectUri);
  to.searchParams.set("code", code);
  if (g.state) to.searchParams.set("state", g.state);
  return to.href;
}

export async function deny(requestId: string) {
  const g = await OAuthGrant.findOneAndUpdate({ requestId, status: "pending" }, { status: "denied" }, { new: true });
  if (!g) return null;
  const to = new URL(g.redirectUri);
  to.searchParams.set("error", "access_denied");
  to.searchParams.set("error_description", "The user declined to connect");
  if (g.state) to.searchParams.set("state", g.state);
  return to.href;
}
