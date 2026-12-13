/**
 * Mounts the Claude connector on the API's own origin (outside /api, whose CSRF guard is for browsers):
 *   /.well-known/oauth-authorization-server     RFC 8414 metadata
 *   /.well-known/oauth-protected-resource/mcp   RFC 9728 metadata
 *   /register /authorize /token /revoke         OAuth 2.1 (+ DCR), via the MCP SDK router
 *   /mcp                                        the MCP server (Streamable HTTP, stateless, JSON responses)
 */
import type { Express, Request, Response } from "express";
import rateLimit from "express-rate-limit";
import { mcpAuthRouter, getOAuthProtectedResourceMetadataUrl } from "@modelcontextprotocol/sdk/server/auth/router.js";
import { requireBearerAuth } from "@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js";
import type { AuthInfo } from "@modelcontextprotocol/sdk/server/auth/types.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { apiPublicUrl, mcpUrl, siteUrl } from "../config.js";
import { SCOPES, provider } from "./oauth.js";
import { buildServer, whoFor } from "./server.js";

export function mountConnector(app: Express) {
  const resource = new URL(mcpUrl);
  app.use(mcpAuthRouter({
    provider, issuerUrl: new URL(apiPublicUrl), resourceServerUrl: resource, scopesSupported: SCOPES,
    resourceName: "xauto.lk", serviceDocumentationUrl: new URL(`${siteUrl}/connect/`),
    // Every Claude user reaches these from Anthropic's shared egress range, so per-IP limits must be generous.
    clientRegistrationOptions: { rateLimit: { windowMs: 3600_000, limit: 600 } },
    tokenOptions: { rateLimit: { windowMs: 15 * 60_000, limit: 3000 } },
  }));

  const bearer = requireBearerAuth({ verifier: provider, resourceMetadataUrl: getOAuthProtectedResourceMetadataUrl(resource), expectedResource: resource });
  const perConnection = rateLimit({
    windowMs: 60_000, limit: 120, standardHeaders: "draft-8", legacyHeaders: false,
    keyGenerator: (req) => String((req as Request & { auth?: AuthInfo }).auth?.extra?.connectionId ?? req.ip),
    message: { jsonrpc: "2.0", error: { code: -32000, message: "Too many requests. Slow down for a minute." }, id: null },
  });

  app.all("/mcp", bearer, perConnection, async (req: Request & { auth?: AuthInfo }, res: Response) => {
    if (req.method !== "POST") {
      // Stateless server: no server-initiated stream (GET) and no sessions to end (DELETE).
      res.set("Allow", "POST").status(405).json({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed." }, id: null });
      return;
    }
    try {
      const server = buildServer(await whoFor(req.auth!));
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      res.on("close", () => { void transport.close(); void server.close(); });
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (err) {
      console.error("[mcp]", err);
      if (!res.headersSent) res.status(500).json({ jsonrpc: "2.0", error: { code: -32603, message: "Internal server error" }, id: null });
    }
  });
}
