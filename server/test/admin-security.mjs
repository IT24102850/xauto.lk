/**
 * End-to-end check of admin 2FA and team management against a running API with a throwaway database:
 *   PORT=4100 MONGODB_DB=xauto_admin_e2e ADMIN_EMAIL=owner@e2e.test ADMIN_PASSWORD=E2e-Owner-Pass-2026 CLIENT_ORIGINS=http://localhost:4100 npx tsx src/index.ts
 *   API=http://localhost:4100 node test/admin-security.mjs
 * Takes ~1–2 minutes: authenticator codes can't be reused, so some steps wait for the next 30-second window.
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";

const API = process.env.API ?? "http://localhost:4100";
const ORIGIN = process.env.ORIGIN ?? API;
const step = (m) => console.log(`  ✓ ${m}`);

/* ── TOTP, independent of the server's implementation ── */
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const b32 = (s) => { let bits = 0, v = 0; const out = []; for (const c of s.replace(/\s/g, "")) { v = (v << 5) | B32.indexOf(c); bits += 5; if (bits >= 8) { out.push((v >>> (bits - 8)) & 255); bits -= 8; } } return Buffer.from(out); };
const totpAt = (secret, counter) => {
  const m = Buffer.alloc(8); m.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac("sha1", b32(secret)).update(m).digest(); const o = h[19] & 15;
  return String((((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1e6).padStart(6, "0");
};
const nowStep = () => Math.floor(Date.now() / 30000);
/** A fresh code for this secret: the next unused window within the server's ±1 drift, waiting if needed. */
async function code(who) {
  for (;;) {
    const s = Math.max(nowStep() - 1, (who.used ?? 0) + 1);
    if (s <= nowStep() + 1) { who.used = s; return totpAt(who.secret, s); }
    await new Promise((r) => setTimeout(r, 2000));
  }
}

function client() {
  const jar = new Map();
  const c = async (method, path, body) => {
    const res = await fetch(API + path, {
      method, headers: { "content-type": "application/json", origin: ORIGIN, "x-requested-with": "xauto", cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; ") },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    for (const sc of res.headers.getSetCookie()) { const [kv] = sc.split(";"); const i = kv.indexOf("="); const k = kv.slice(0, i), v = kv.slice(i + 1); v ? jar.set(k, v) : jar.delete(k); }
    return { status: res.status, body: await res.json().catch(() => ({})) };
  };
  return c;
}

const owner = { call: client(), email: "owner@e2e.test", pw: "E2e-Owner-Pass-2026" };
let r;

console.log("Owner enrolment");
r = await owner.call("POST", "/api/auth/login", { email: owner.email, password: owner.pw });
assert.equal(r.status, 200); assert.ok(r.body.user, "no 2FA yet: password alone signs in"); assert.equal(r.body.user.adminLevel, "owner");
step("bootstrap owner signs in with password (2FA not set up yet)");
r = await owner.call("GET", "/api/admin/overview");
assert.equal(r.status, 403); assert.equal(r.body.error.code, "mfa_setup"); step("console refused until 2FA is on");
r = await owner.call("POST", "/api/auth/mfa/setup");
assert.equal(r.status, 200); assert.match(r.body.qr, /<svg/); assert.match(r.body.uri, /^otpauth:\/\/totp\//);
owner.secret = r.body.secret;
step("setup returns QR + secret");
r = await owner.call("POST", "/api/auth/mfa/enable", { code: "000000" });
assert.equal(r.status, 400); step("wrong code doesn't enable");
r = await owner.call("POST", "/api/auth/mfa/enable", { code: await code(owner) });
assert.equal(r.status, 200); assert.equal(r.body.recoveryCodes.length, 10);
owner.recovery = r.body.recoveryCodes;
step("2FA enabled, 10 recovery codes issued");
r = await owner.call("GET", "/api/admin/overview");
assert.equal(r.status, 200); step("console opens on the verified session");

console.log("Two-step sign-in");
const o2 = client();
r = await o2("POST", "/api/auth/login", { email: owner.email, password: owner.pw });
assert.equal(r.status, 200); assert.equal(r.body.mfaRequired, true); assert.ok(r.body.ticket); assert.equal(r.body.user, undefined);
r = await o2("GET", "/api/auth/me"); assert.equal(r.body.user, null);
step("password alone gives a ticket, not a session");
const ticket = r.body.ticket ?? (await o2("POST", "/api/auth/login", { email: owner.email, password: owner.pw })).body.ticket;
r = await o2("POST", "/api/auth/mfa/verify", { ticket, code: "123456" });
assert.equal(r.status, 400); step("wrong code refused");
const c1 = await code(owner);
r = await o2("POST", "/api/auth/mfa/verify", { ticket, code: c1 });
assert.equal(r.status, 200); step("right code signs in");
const o3 = client();
const t3 = (await o3("POST", "/api/auth/login", { email: owner.email, password: owner.pw })).body.ticket;
r = await o3("POST", "/api/auth/mfa/verify", { ticket: t3, code: c1 });
assert.equal(r.status, 400); step("the same code can't be replayed");
r = await o3("POST", "/api/auth/mfa/verify", { ticket: t3, code: owner.recovery[0] });
assert.equal(r.status, 200); assert.equal(r.body.recoveryLeft, 9); step("recovery code works…");
const o4 = client();
const t4 = (await o4("POST", "/api/auth/login", { email: owner.email, password: owner.pw })).body.ticket;
r = await o4("POST", "/api/auth/mfa/verify", { ticket: t4, code: owner.recovery[0] });
assert.equal(r.status, 400); step("…exactly once");
r = await o4("POST", "/api/auth/mfa/verify", { ticket: "x".repeat(40), code: "123456" });
assert.equal(r.status, 401); step("forged ticket refused");

console.log("Team management");
r = await owner.call("POST", "/api/admin/team/invites", { email: "second@e2e.test", name: "Second Admin", level: "admin", code: "000000" });
assert.equal(r.status, 400); assert.equal(r.body.error.code, "step_up"); step("invite without a fresh code refused");
r = await owner.call("POST", "/api/admin/team/invites", { email: "second@e2e.test", name: "Second Admin", level: "admin", code: await code(owner) });
assert.equal(r.status, 201); assert.match(r.body.link, /\/admin\/accept\/\?token=/);
const token = new URL(r.body.link).searchParams.get("token");
step("owner invites with step-up code");
const admin2 = { call: client(), email: "second@e2e.test", pw: "Second-Admin-Pass-77" };
r = await admin2.call("GET", `/api/auth/admin-invite?token=${token}`);
assert.equal(r.status, 200); assert.equal(r.body.hasAccount, false);
r = await admin2.call("POST", "/api/auth/admin-invite/accept", { token, name: "Second Admin", password: "short" });
assert.equal(r.status, 400); step("weak password refused on accept");
r = await admin2.call("POST", "/api/auth/admin-invite/accept", { token, name: "Second Admin", password: admin2.pw });
assert.equal(r.status, 200); assert.equal(r.body.user.role, "admin"); assert.equal(r.body.user.adminLevel, "admin");
step("invite accepted, account created as admin");
r = await client()("POST", "/api/auth/admin-invite/accept", { token, name: "Thief", password: "Another-Pass-123" });
assert.equal(r.status, 400); step("invite link is single-use");
r = await admin2.call("GET", "/api/admin/overview");
assert.equal(r.body.error?.code, "mfa_setup"); step("new admin must set up 2FA first");
admin2.secret = (await admin2.call("POST", "/api/auth/mfa/setup")).body.secret;
r = await admin2.call("POST", "/api/auth/mfa/enable", { code: await code(admin2) });
assert.equal(r.status, 200);
r = await admin2.call("GET", "/api/admin/overview"); assert.equal(r.status, 200); step("new admin in after enrolling");
r = await admin2.call("POST", "/api/admin/team/invites", { email: "third@e2e.test", code: await code(admin2) });
assert.equal(r.status, 403); step("plain admin can't invite");
const team = (await admin2.call("GET", "/api/admin/team")).body;
const ownerId = team.members.find((m) => m.email === owner.email).id;
const admin2Id = team.members.find((m) => m.email === admin2.email).id;
r = await admin2.call("DELETE", `/api/admin/team/${ownerId}`, { code: await code(admin2) });
assert.equal(r.status, 403); step("plain admin can't remove the owner");
r = await owner.call("PATCH", `/api/admin/users/${admin2Id}`, { role: "customer" }); // the generic Users route
assert.equal(r.status, 200); r = await owner.call("PATCH", `/api/admin/users/${admin2Id}`, { role: "admin" });
assert.equal(r.status, 400); step("Users screen can't grant admin (invites only)");
// put them back through a fresh invite for the removal test
r = await owner.call("POST", "/api/admin/team/invites", { email: admin2.email, code: await code(owner) });
const token2 = new URL(r.body.link).searchParams.get("token");
r = await admin2.call("POST", "/api/auth/admin-invite/accept", { token: token2, password: admin2.pw });
assert.equal(r.status, 200); assert.equal(r.body.user.role, "admin"); step("existing account re-joins with its own password");
r = await owner.call("DELETE", `/api/admin/team/${ownerId}`, { code: await code(owner) });
assert.equal(r.status, 403); step("owner can't remove themselves");
r = await owner.call("DELETE", `/api/admin/team/${admin2Id}`, { code: await code(owner) });
assert.equal(r.status, 200);
r = await admin2.call("GET", "/api/admin/overview");
assert.ok([401, 403].includes(r.status)); step("removed admin is locked out on the next request");

r = await owner.call("GET", "/api/admin/audit?scope=security&limit=50");
assert.ok(r.body.items.some((a) => a.action === "admin.removed") && r.body.items.some((a) => a.action === "auth.mfa_failed"));
step("security log records team changes and failed codes");
console.log("\nAll admin security checks passed.");
