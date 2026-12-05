/**
 * Admin sign-in for the API tests. Admins need two-step verification, so:
 *  - a fresh admin (no 2FA yet) is enrolled on the spot;
 *  - an enrolled admin needs ADMIN_TOTP_SECRET (base32) in the environment.
 * `call(method, path, body)` must keep cookies and resolve to { status, ...json }.
 */
import crypto from "node:crypto";

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const b32 = (s) => { let bits = 0, v = 0; const out = []; for (const c of s.replace(/\s/g, "").toUpperCase()) { v = (v << 5) | B32.indexOf(c); bits += 5; if (bits >= 8) { out.push((v >>> (bits - 8)) & 255); bits -= 8; } } return Buffer.from(out); };
export function totp(secret, counter = Math.floor(Date.now() / 30000)) {
  const m = Buffer.alloc(8); m.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac("sha1", b32(secret)).update(m).digest(); const o = h[19] & 15;
  return String((((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1e6).padStart(6, "0");
}

export async function adminLogin(call, email = process.env.ADMIN_EMAIL, password = process.env.ADMIN_PASSWORD) {
  const r = await call("POST", "/api/auth/login", { email, password });
  if (r.status !== 200) throw new Error(`admin login failed: ${JSON.stringify(r)}`);
  if (r.mfaRequired) {
    const secret = process.env.ADMIN_TOTP_SECRET;
    if (!secret) throw new Error("This admin has 2FA on: set ADMIN_TOTP_SECRET, or use a fresh test database.");
    const v = await call("POST", "/api/auth/mfa/verify", { ticket: r.ticket, code: totp(secret) });
    if (v.status !== 200) throw new Error(`2FA verify failed: ${JSON.stringify(v)}`);
    return { ...v, status: 200, secret };
  }
  const { secret } = await call("POST", "/api/auth/mfa/setup");
  const e = await call("POST", "/api/auth/mfa/enable", { code: totp(secret) });
  if (e.status !== 200) throw new Error(`2FA enrolment failed: ${JSON.stringify(e)}`);
  console.log(`  (enrolled ${email} in 2FA for this run; ADMIN_TOTP_SECRET=${secret.replace(/\s/g, "")})`);
  return { ...e, status: 200, secret };
}
