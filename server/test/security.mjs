/** Refresh-token reuse detection + AI key validation. Same setup as smoke.mjs. */
import assert from "node:assert/strict";
import { adminLogin } from "./admin-login.mjs";
const API = process.env.API ?? "http://localhost:4100";
const H = { "content-type": "application/json", origin: "http://localhost:4321", "x-requested-with": "xauto" };
const cookiesOf = (res) => Object.fromEntries(res.headers.getSetCookie().map((c) => c.split(";")[0].split("=")).map(([k, ...v]) => [k, v.join("=")]));
const call = (method, path, cookie, body) => fetch(API + path, { method, headers: { ...H, ...(cookie && { cookie }) }, body: body && JSON.stringify(body) });
const jar = (c) => Object.entries(c).map(([k, v]) => `${k}=${v}`).join("; ");

const email = `sec${Date.now()}@test.local`;
let res = await call("POST", "/api/auth/register", null, { name: "Sec Test", email, password: "Unawatuna-2026", accountType: "customer", acceptTerms: true });
const first = cookiesOf(res);
res = await call("POST", "/api/auth/refresh", `xa_rt=${first.xa_rt}`); assert.equal(res.status, 200);
const second = cookiesOf(res);
// attacker replays the old (already rotated) refresh token
res = await call("POST", "/api/auth/refresh", `xa_rt=${first.xa_rt}`); assert.equal(res.status, 401);
// the whole family is now revoked, so the legitimate newer token is dead too
res = await call("POST", "/api/auth/refresh", `xa_rt=${second.xa_rt}`); assert.equal(res.status, 401);
console.log("✓ refresh-token reuse revokes the session family");

// Admins sign in with 2FA: drive the login through a cookie-keeping adapter, then reuse its cookies.
const adminJar = {};
const adminCall = async (method, path, body) => {
  const r = await call(method, path, jar(adminJar), body);
  Object.assign(adminJar, cookiesOf(r));
  return { status: r.status, ...(await r.json().catch(() => ({}))) };
};
await adminLogin(adminCall);
const admin = jar(adminJar);
res = await call("PUT", "/api/admin/settings/ai-key", admin, { apiKey: "not-a-key-at-all-xxxxxxxx" });
assert.equal(res.status, 400); console.log("✓ malformed key rejected locally");
res = await call("PUT", "/api/admin/settings/ai-key", admin, { apiKey: "sk-ant-api03-" + "x".repeat(60) });
const body = await res.json(); assert.equal(res.status, 400); console.log(`✓ fake key verified against Anthropic and rejected: "${body.error.message}"`);
