/**
 * Claude connector end to end: discovery → DCR → PKCE authorize → consent → token → MCP tools → refresh/replay/revoke.
 * Use a throwaway database:
 *   PORT=4100 API_PUBLIC_URL=http://localhost:4100 MONGODB_DB=xauto_connector_e2e ADMIN_EMAIL=owner@e2e.test ADMIN_PASSWORD=E2e-Owner-Pass-2026 npx tsx src/index.ts
 *   API=http://localhost:4100 ADMIN_EMAIL=owner@e2e.test ADMIN_PASSWORD=E2e-Owner-Pass-2026 node test/connector.mjs
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { adminLogin } from "./admin-login.mjs";

const API = process.env.API ?? "http://localhost:4100";
const MCP = `${API}/mcp`;
const CALLBACK = "https://claude.ai/api/mcp/auth_callback";
const stamp = Date.now();
const step = (m) => console.log(`✓ ${m}`);

function browser() {
  const jar = new Map();
  return async (method, path, body) => {
    const res = await fetch(API + path, {
      method, headers: { "content-type": "application/json", origin: "http://localhost:4321", "x-requested-with": "xauto", ...(jar.size && { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; ") }) },
      body: body ? JSON.stringify(body) : undefined,
    });
    for (const c of res.headers.getSetCookie()) { const [pair] = c.split(";"); const [k, ...v] = pair.split("="); v.join("=") ? jar.set(k, v.join("=")) : jar.delete(k); }
    return { status: res.status, ...(await res.json().catch(() => ({}))) };
  };
}
const form = (path, data) => fetch(API + path, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(data) })
  .then(async (r) => ({ status: r.status, ...(await r.json().catch(() => ({}))) }));
let rpcId = 0;
async function mcp(token, method, params = {}) {
  const res = await fetch(MCP, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...(token && { authorization: `Bearer ${token}` }) },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
  });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, www: res.headers.get("www-authenticate"), ...body };
}
const init = (token) => mcp(token, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "connector-test", version: "1" } });
const call = async (token, name, args = {}) => {
  const r = await mcp(token, "tools/call", { name, arguments: args });
  assert.ok(r.result, JSON.stringify(r));
  const text = r.result.content?.[0]?.text ?? "";
  return { isError: !!r.result.isError, text, data: (() => { try { return JSON.parse(text); } catch { return null; } })() };
};
const toolNames = async (token) => (await mcp(token, "tools/list")).result.tools.map((t) => t.name);

/* ── Discovery ── */
let r = await mcp(null, "initialize");
assert.equal(r.status, 401);
assert.match(r.www, /resource_metadata="([^"]+)"/);
const prmUrl = r.www.match(/resource_metadata="([^"]+)"/)[1];
step("unauthenticated MCP call → 401 with resource_metadata");
const prm = await (await fetch(prmUrl)).json();
assert.equal(prm.resource, MCP); assert.ok(prm.authorization_servers.length);
assert.deepEqual(prm.scopes_supported, ["xauto:read", "xauto:write"]);
const issuer = new URL(prm.authorization_servers[0]);
const as = await (await fetch(new URL("/.well-known/oauth-authorization-server", issuer))).json();
assert.ok(as.code_challenge_methods_supported.includes("S256")); assert.ok(as.registration_endpoint); assert.ok(as.revocation_endpoint);
step("protected resource + authorization server metadata (PKCE S256, DCR)");

/* ── Registration ── */
const register = (meta) => fetch(as.registration_endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(meta) }).then(async (x) => ({ status: x.status, ...(await x.json()) }));
r = await register({ client_name: "Evil", redirect_uris: ["http://evil.example/cb"], token_endpoint_auth_method: "none" });
assert.equal(r.status, 400); step("plain-http redirect refused at registration");
const claude = await register({ client_name: "Claude", redirect_uris: [CALLBACK], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] });
assert.equal(claude.status, 201); assert.ok(claude.client_id); assert.equal(claude.client_secret, undefined);
step("Claude registers as a public client");

/* ── One full sign-in for a given browser session ── */
async function connect(who, { scopes = "xauto:read xauto:write", approveScopes } = {}) {
  const verifier = crypto.randomBytes(32).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  const q = new URLSearchParams({ response_type: "code", client_id: claude.client_id, redirect_uri: CALLBACK, code_challenge: challenge, code_challenge_method: "S256", state: "st-1", scope: scopes, resource: MCP });
  const a = await fetch(`${as.authorization_endpoint}?${q}`, { redirect: "manual" });
  assert.equal(a.status, 302);
  const requestId = new URL(a.headers.get("location")).searchParams.get("request");
  assert.ok(requestId, a.headers.get("location"));
  const p = await who("GET", `/api/oauth/requests/${requestId}`);
  assert.equal(p.status, 200, JSON.stringify(p));
  const d = await who("POST", `/api/oauth/requests/${requestId}/decision`, { approve: true, ...(approveScopes && { scopes: approveScopes }) });
  assert.equal(d.status, 200, JSON.stringify(d));
  const back = new URL(d.redirect);
  assert.equal(back.origin + back.pathname, CALLBACK); assert.equal(back.searchParams.get("state"), "st-1");
  const code = back.searchParams.get("code");
  const t = await form(new URL(as.token_endpoint).pathname, { grant_type: "authorization_code", code, code_verifier: verifier, client_id: claude.client_id, redirect_uri: CALLBACK, resource: MCP });
  assert.equal(t.status, 200, JSON.stringify(t));
  return { ...t, code, verifier, preview: p };
}

/* ── Buyer ── */
const buyer = browser();
r = await buyer("POST", "/api/auth/register", { name: "Sachini Fernando", email: `buyer${stamp}@test.local`, password: "Buyer-Pass-2026", accountType: "customer", acceptTerms: true });
assert.equal(r.status, 201);

{ // authorize edge cases
  const bad = await fetch(`${as.authorization_endpoint}?${new URLSearchParams({ response_type: "code", client_id: claude.client_id, redirect_uri: "https://evil.example/cb", code_challenge: "x".repeat(43), code_challenge_method: "S256" })}`, { redirect: "manual" });
  assert.equal(bad.status, 400); step("unregistered redirect_uri refused (no redirect)");
  const plain = await fetch(`${as.authorization_endpoint}?${new URLSearchParams({ response_type: "code", client_id: claude.client_id, redirect_uri: CALLBACK, code_challenge: "x".repeat(43), code_challenge_method: "plain" })}`, { redirect: "manual" });
  assert.match(plain.headers.get("location"), /error=invalid_request/); step("PKCE plain refused (S256 only)");
  const other = await fetch(`${as.authorization_endpoint}?${new URLSearchParams({ response_type: "code", client_id: claude.client_id, redirect_uri: CALLBACK, code_challenge: "x".repeat(43), code_challenge_method: "S256", resource: "https://other.example/mcp" })}`, { redirect: "manual" });
  assert.match(other.headers.get("location"), /error=invalid_target/); step("tokens for another resource refused");
  const anon = await fetch(`${as.authorization_endpoint}?${new URLSearchParams({ response_type: "code", client_id: claude.client_id, redirect_uri: CALLBACK, code_challenge: "x".repeat(43), code_challenge_method: "S256" })}`, { redirect: "manual" });
  const rid = new URL(anon.headers.get("location")).searchParams.get("request");
  assert.equal((await browser()("GET", `/api/oauth/requests/${rid}`)).status, 401); step("consent needs a signed-in xauto session");
}

const b = await connect(buyer);
assert.equal(b.token_type, "Bearer"); assert.equal(b.expires_in, 3600); assert.ok(b.refresh_token); assert.equal(b.scope, "xauto:read xauto:write");
assert.equal(b.preview.client.name, "Claude"); assert.equal(b.preview.client.redirectHost, "claude.ai");
step("buyer approves → code → tokens (consent shows app name and redirect host)");

r = await init(b.access_token);
assert.equal(r.result.serverInfo.name, "xauto.lk"); assert.match(r.result.instructions, /marketplace/);
let names = await toolNames(b.access_token);
for (const t of ["search_vehicles", "get_vehicle", "list_vehicle_types", "get_my_account", "list_my_enquiries", "send_enquiry"]) assert.ok(names.includes(t), t);
assert.ok(!names.includes("search_inventory") && !names.includes("list_pending_queue"));
step("buyer sees marketplace + account tools only");
let c = await call(b.access_token, "get_my_account");
assert.equal(c.data.role, "customer"); assert.match(c.data.access, /read and write/);
c = await call(b.access_token, "list_vehicle_types");
assert.equal(c.data.types.length, 10); step("tools answer (account, vehicle types)");

/* ── Stock to search: a dealer listing approved by the admin ── */
const dealer = browser(), admin = browser();
r = await dealer("POST", "/api/auth/register", { name: "Kamal Silva", email: `dealer${stamp}@test.local`, password: "Kandy-Road-2026", accountType: "vendor", dealership: { name: "Kandy Auto", city: "Kandy" }, acceptTerms: true });
const vendorId = r.user.vendor.id;
await adminLogin(admin);
await admin("PATCH", `/api/admin/vendors/${vendorId}`, { status: "approved" });
r = await dealer("POST", "/api/vendor/vehicles", { type: "motorbike", make: "Honda", model: "Dio", year: 2023, price: 690000, bodyType: "Scooter", fuel: "Petrol", transmission: "Automatic", engineCc: 110, mileage: 4000, status: "active" });
const bikeId = r.item.id;
await admin("POST", `/api/admin/vehicles/${bikeId}/moderate`, { decision: "approve" });

c = await call(b.access_token, "search_vehicles", { query: "bikes" });
assert.equal(c.data.total, 1); assert.equal(c.data.results[0].id, bikeId); assert.match(c.data.results[0].url, /\/marketplace\/\?car=/); assert.equal(c.data.results[0].engine_cc, 110);
c = await call(b.access_token, "search_vehicles", { type: "car" }); assert.equal(c.data.total, 0);
c = await call(b.access_token, "get_vehicle", { vehicle_id: bikeId }); assert.equal(c.data.dealer.name, "Kandy Auto"); assert.equal(c.data.cost, undefined);
r = await mcp(b.access_token, "tools/call", { name: "get_vehicle", arguments: { vehicle_id: "not-an-id" } }); assert.ok(r.error || r.result?.isError, JSON.stringify(r));
step("search + details match the live marketplace (cost never exposed)");
c = await call(b.access_token, "send_enquiry", { vehicle_id: bikeId, message: "Is it still available? Can I see it Saturday?" });
assert.equal(c.data.sent, true);
c = await call(b.access_token, "list_my_enquiries"); assert.equal(c.data[0].vehicle, "2023 Honda Dio");
r = await dealer("GET", "/api/vendor/leads"); assert.ok(r.items.some((l) => l.topic === "Sent from Claude"));
step("send_enquiry reaches the dealer's CRM and shows in the buyer's enquiries");

/* ── Codes and refresh tokens are single-use ── */
r = await form("/token", { grant_type: "authorization_code", code: b.code, code_verifier: b.verifier, client_id: claude.client_id, redirect_uri: CALLBACK });
assert.equal(r.status, 400); assert.equal(r.error, "invalid_grant");
assert.equal((await init(b.access_token)).status, 401); step("replayed code refused and the connection it made is revoked");

const b2 = await connect(buyer, { approveScopes: ["xauto:read"] });
assert.equal(b2.scope, "xauto:read");
names = await toolNames(b2.access_token); assert.ok(!names.includes("send_enquiry")); step("read-only consent hides send_enquiry");
r = await form("/token", { grant_type: "refresh_token", refresh_token: b2.refresh_token, client_id: claude.client_id });
assert.equal(r.status, 200); assert.notEqual(r.refresh_token, b2.refresh_token);
assert.equal((await init(b2.access_token)).status, 401); assert.equal((await init(r.access_token)).status, 200);
step("refresh rotates both tokens; the old access token stops working");
const rotated = r;
r = await form("/token", { grant_type: "refresh_token", refresh_token: b2.refresh_token, client_id: claude.client_id });
assert.equal(r.error, "invalid_grant"); assert.equal((await init(rotated.access_token)).status, 401);
step("replayed refresh token revokes the whole connection");
r = await form("/token", { grant_type: "refresh_token", refresh_token: rotated.refresh_token, client_id: claude.client_id, scope: "xauto:read xauto:write" });
assert.equal(r.status, 400); step("dead connection can't refresh");

/* ── Dealer ── */
const d1 = await connect(dealer);
names = await toolNames(d1.access_token);
for (const t of ["search_inventory", "list_leads", "sales_report", "propose_vehicle_update"]) assert.ok(names.includes(t), t);
assert.ok(!names.includes("list_pending_queue")); step("approved dealer gets the dealership tools");
c = await call(d1.access_token, "search_inventory", {}); assert.equal(c.data[0].id, bikeId); assert.equal(c.data[0].cost, 0);
c = await call(d1.access_token, "propose_vehicle_update", { vehicle_id: bikeId, price: 650000, reason: "Match the market" });
assert.equal(c.data.queued, true);
r = await dealer("GET", "/api/ai/actions?status=pending");
assert.ok(r.items.some((a) => a.summary.startsWith("[Claude]") && a.type === "vehicle_update"));
r = await dealer("GET", `/api/vendor/vehicles/${bikeId}`); assert.equal(r.item.price, 690000);
step("propose_* only queues: approval item appears, price unchanged");

/* ── Admin (2FA session) ── */
const a1 = await connect(admin);
names = await toolNames(a1.access_token); assert.ok(names.includes("list_pending_queue")); assert.ok(names.includes("propose_listing_decision"));
c = await call(a1.access_token, "get_my_account"); assert.equal(c.data.admin_tools, "available");
step("admin (signed in with 2FA) gets the admin tools");

/* ── Disconnect from xauto ── */
r = await dealer("GET", "/api/oauth/connections"); assert.equal(r.items.length, 1); assert.equal(r.items[0].clientName, "Claude"); assert.equal(r.items[0].accessHash, undefined);
r = await dealer("DELETE", `/api/oauth/connections/${r.items[0].id}`); assert.equal(r.status, 200);
assert.equal((await init(d1.access_token)).status, 401); step("disconnecting in xauto kills the token immediately");
r = await form("/revoke", { token: a1.access_token, client_id: claude.client_id }); assert.equal(r.status, 200);
assert.equal((await init(a1.access_token)).status, 401); step("RFC 7009 revocation works");

console.log("\nAll connector checks passed.");
