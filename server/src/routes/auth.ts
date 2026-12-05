import { Router, type Request } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { env } from "../config.js";
import { AdminInvite, Lead, Session, User, Vendor, getSettings, type UserDoc } from "../models.js";
import { audit } from "../lib/audit.js";
import { checkTotp, clearAuthCookies, hashPassword, mfaTicket, readMfaTicket, requireAuth, revokeAllSessions, rotateRefresh, startSession, verifyPassword, REFRESH_COOKIE } from "../lib/auth.js";
import { decrypt, encrypt, randomToken, sha256 } from "../lib/crypto.js";
import { alertOwners } from "../lib/notify.js";
import { hashRecovery, newRecoveryCodes, newSecret, otpauthUri, qrSvg, verifyTotp } from "../lib/totp.js";
import { HttpError, badRequest, conflict, forbidden, parse, unauthorized, assertId, notFound } from "../lib/http.js";
import { sendMail } from "../lib/mailer.js";

export const auth = Router();

const COMMON = new Set(["password123", "password1234", "qwerty12345", "1234567890", "letmein123", "iloveyou123", "xauto12345", "admin12345", "welcome123", "abc1234567"]);
export const password = z.string().min(10, "Use at least 10 characters").max(128, "Use at most 128 characters")
  .refine((p) => /[a-zA-Z]/.test(p) && /\d/.test(p), "Mix letters and numbers")
  .refine((p) => !COMMON.has(p.toLowerCase()), "That password is too common");
const email = z.string().trim().toLowerCase().email("Enter a valid email address").max(160);
const phone = z.string().trim().regex(/^[+\d][\d\s-]{6,20}$/, "Enter a valid phone number").optional().or(z.literal("").transform(() => undefined));

const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: "draft-8", legacyHeaders: false,
  message: { error: { code: "rate_limited", message: "Too many attempts. Please wait a few minutes and try again." } } });
const resetLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 5, standardHeaders: "draft-8", legacyHeaders: false,
  message: { error: { code: "rate_limited", message: "Too many reset requests. Try again later." } } });

export async function publicUser(user: UserDoc) {
  const vendor = user.vendor ? await Vendor.findById(user.vendor).select("name status statusReason") : null;
  return {
    id: String(user._id), name: user.name, email: user.email, phone: user.phone, role: user.role,
    adminLevel: user.role === "admin" ? (user.adminLevel ?? "admin") : undefined, mfaEnabled: !!user.mfa?.enabled,
    createdAt: (user as unknown as { createdAt: Date }).createdAt, lastLoginAt: user.lastLoginAt,
    vendor: vendor ? { id: String(vendor._id), name: vendor.name, status: vendor.status, statusReason: vendor.statusReason } : null,
  };
}

/* ── Register ─────────────────────────────────────────────────────────── */
const Register = z.object({
  name: z.string().trim().min(2, "Enter your full name").max(80),
  email, password, phone,
  accountType: z.enum(["customer", "vendor"]),
  dealership: z.object({
    name: z.string().trim().min(2, "Enter your dealership name").max(120),
    city: z.string().trim().max(80).optional(),
    registrationNo: z.string().trim().max(60).optional(),
  }).optional(),
  acceptTerms: z.literal(true, { message: "Please accept the terms to continue" }),
}).refine((d) => d.accountType !== "vendor" || d.dealership, { message: "Dealership details are required", path: ["dealership.name"] });

auth.post("/register", authLimiter, async (req, res) => {
  const data = parse(Register, req.body);
  if (await User.exists({ email: data.email })) throw conflict("An account with this email already exists. Try signing in.");
  const user = new User({ name: data.name, email: data.email, phone: data.phone, passwordHash: await hashPassword(data.password), role: data.accountType });
  if (data.accountType === "vendor" && data.dealership) {
    const settings = await getSettings();
    const vendor = await Vendor.create({ ...data.dealership, owner: user._id, email: data.email, phone: data.phone, commissionRate: settings.defaultCommissionRate });
    user.vendor = vendor._id;
  }
  user.lastLoginAt = new Date();
  await user.save();
  await startSession(req, res, user);
  req.user = user;
  await audit(req, "auth.register", "User", user._id, `${user.role} account created`);
  res.status(201).json({ user: await publicUser(user) });
});

/* ── Sign in ──────────────────────────────────────────────────────────── */
const Login = z.object({ email, password: z.string().min(1, "Enter your password").max(128), remember: z.boolean().optional() });
const MAX_FAILS = 5, LOCK_MS = 15 * 60 * 1000;

auth.post("/login", authLimiter, async (req, res) => {
  const { email: addr, password: pw } = parse(Login, req.body);
  const user = await User.findOne({ email: addr });
  if (user?.lockUntil && user.lockUntil > new Date()) {
    const mins = Math.ceil((user.lockUntil.getTime() - Date.now()) / 60000);
    throw new HttpError(429, `Too many failed attempts. Try again in ${mins} minute${mins === 1 ? "" : "s"} or reset your password.`, "locked");
  }
  const ok = await verifyPassword(user?.passwordHash, pw);
  if (!user || !ok) {
    if (user) {
      user.failedLogins = (user.failedLogins ?? 0) + 1;
      if (user.failedLogins >= MAX_FAILS) { user.lockUntil = new Date(Date.now() + LOCK_MS); user.failedLogins = 0; }
      await user.save();
    }
    throw unauthorized("That email and password don't match.");
  }
  if (user.status !== "active") throw new HttpError(403, "This account is suspended. Contact support.", "suspended");
  // Password was right. With two-step on, the session only starts once the authenticator code checks out.
  if (user.mfa?.enabled) return res.json({ mfaRequired: true, ticket: mfaTicket(user) });
  user.failedLogins = 0; user.lockUntil = undefined; user.lastLoginAt = new Date();
  await user.save();
  await startSession(req, res, user);
  req.user = user;
  await audit(req, "auth.login", "User", user._id, "Signed in");
  res.json({ user: await publicUser(user) });
});

/* ── Two-step verification ────────────────────────────────────────────── */
const mfaLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: "draft-8", legacyHeaders: false,
  message: { error: { code: "rate_limited", message: "Too many codes tried. Wait 15 minutes and sign in again." } } });
const code = z.string().trim().min(6, "Enter the 6-digit code").max(20);

/** Second step of sign-in: a 6-digit authenticator code, or one of the single-use recovery codes. */
auth.post("/mfa/verify", mfaLimiter, async (req, res) => {
  const d = parse(z.object({ ticket: z.string().min(20).max(1000), code }), req.body);
  const t = readMfaTicket(d.ticket);
  if (!t) throw unauthorized("That sign-in took too long. Enter your password again.");
  const user = await User.findById(t.sub);
  if (!user || user.status !== "active" || !user.mfa?.enabled || (user.passwordChangedAt?.getTime() ?? 0) !== t.pw) throw unauthorized("Enter your password again.");
  if (user.lockUntil && user.lockUntil > new Date()) throw new HttpError(429, "Too many failed attempts. Try again later.", "locked");

  let how = "authenticator";
  let ok = checkTotp(user, d.code);
  if (!ok && /[a-z]/i.test(d.code)) {
    const h = hashRecovery(d.code);
    if (user.mfa.recovery?.includes(h)) { user.set("mfa.recovery", user.mfa.recovery.filter((x) => x !== h)); ok = true; how = "recovery code"; }
  }
  req.user = user;
  if (!ok) {
    user.failedLogins = (user.failedLogins ?? 0) + 1;
    if (user.failedLogins >= MAX_FAILS) { user.lockUntil = new Date(Date.now() + LOCK_MS); user.failedLogins = 0; }
    await user.save();
    await audit(req, "auth.mfa_failed", "User", user._id, "Wrong two-step code");
    throw new HttpError(400, "That code isn't right. Check your authenticator app and try again.", "bad_code", { fields: { code: "Invalid code" } });
  }
  user.failedLogins = 0; user.lockUntil = undefined; user.lastLoginAt = new Date();
  await user.save();
  await startSession(req, res, user, undefined, true);
  await audit(req, "auth.login", "User", user._id, `Signed in with two-step verification (${how})`);
  if (how === "recovery code") await alertOwners(`${user.name} used a recovery code`, [`${user.name} (${user.email}) signed in with a recovery code. ${user.mfa.recovery?.length ?? 0} codes left.`]);
  res.json({ user: await publicUser(user), recoveryLeft: how === "recovery code" ? user.mfa.recovery?.length ?? 0 : undefined });
});

auth.get("/mfa", requireAuth, (req, res) => {
  const m = req.user!.mfa;
  res.json({ enabled: !!m?.enabled, enabledAt: m?.enabledAt ?? null, recoveryLeft: m?.recovery?.length ?? 0, sessionVerified: !!req.mfa, required: req.user!.role === "admin" });
});

/** Start (or restart) enrolment: a fresh secret, held encrypted as "pending" for 15 minutes until a code proves the app has it. */
auth.post("/mfa/setup", requireAuth, async (req, res) => {
  const user = req.user!;
  if (user.mfa?.enabled) throw conflict("Two-step verification is already on.");
  const secret = newSecret();
  user.set("mfa.pendingSecret", encrypt(secret));
  user.set("mfa.pendingExpires", new Date(Date.now() + 15 * 60 * 1000));
  await user.save();
  const uri = otpauthUri(secret, user.email);
  res.json({ secret: secret.replace(/(.{4})/g, "$1 ").trim(), uri, qr: await qrSvg(uri) });
});

auth.post("/mfa/enable", requireAuth, async (req, res) => {
  const d = parse(z.object({ code }), req.body);
  const user = req.user!;
  if (user.mfa?.enabled) throw conflict("Two-step verification is already on.");
  if (!user.mfa?.pendingSecret || !user.mfa.pendingExpires || user.mfa.pendingExpires < new Date()) throw badRequest("Setup timed out. Start again to get a new QR code.");
  const secret = decrypt(user.mfa.pendingSecret);
  const step = verifyTotp(secret, d.code);
  if (step === null) throw badRequest("That code doesn't match. Make sure your phone's clock is set automatically, then try the newest code.", { fields: { code: "Invalid code" } });
  const codes = newRecoveryCodes();
  user.set("mfa", { enabled: true, secret: user.mfa.pendingSecret, pendingSecret: undefined, pendingExpires: undefined, lastStep: step, recovery: codes.map(hashRecovery), enabledAt: new Date() });
  await user.save();
  // Every other session was opened without 2FA: end them, and re-issue this one as verified.
  await revokeAllSessions(user._id);
  await startSession(req, res, user, undefined, true);
  await audit(req, "auth.mfa_enabled", "User", user._id, "Two-step verification switched on");
  res.json({ ok: true, recoveryCodes: codes, user: await publicUser(user) });
});

/** New recovery codes (the old ones stop working). Needs a current authenticator code. */
auth.post("/mfa/recovery-codes", requireAuth, async (req, res) => {
  const d = parse(z.object({ code }), req.body);
  const user = req.user!;
  if (!checkTotp(user, d.code)) throw badRequest("That code isn't right.", { fields: { code: "Invalid code" } });
  const codes = newRecoveryCodes();
  user.set("mfa.recovery", codes.map(hashRecovery));
  await user.save();
  await audit(req, "auth.mfa_recovery_regenerated", "User", user._id, "Recovery codes regenerated");
  res.json({ recoveryCodes: codes });
});

/** Buyers and dealers may switch 2FA off. Admins can't: it's mandatory for the console (an owner can reset a lost device). */
auth.post("/mfa/disable", requireAuth, async (req, res) => {
  const d = parse(z.object({ password: z.string().min(1).max(128), code }), req.body);
  const user = req.user!;
  if (user.role === "admin") throw forbidden("Two-step verification is required for admins.");
  if (!(await verifyPassword(user.passwordHash, d.password))) throw badRequest("Your password is incorrect.", { fields: { password: "Incorrect password" } });
  if (!checkTotp(user, d.code)) throw badRequest("That code isn't right.", { fields: { code: "Invalid code" } });
  user.set("mfa", { enabled: false });
  await user.save();
  await audit(req, "auth.mfa_disabled", "User", user._id, "Two-step verification switched off");
  res.json({ ok: true });
});

/* ── Admin invitations ────────────────────────────────────────────────── */
const findInvite = (token: string) => AdminInvite.findOne({ tokenHash: sha256(token), acceptedAt: null, revokedAt: null, expiresAt: { $gt: new Date() } });

auth.get("/admin-invite", authLimiter, async (req, res) => {
  const token = String(req.query.token ?? "");
  const inv = token.length >= 20 ? await findInvite(token) : null;
  if (!inv) throw notFound("Invitation");
  res.json({ email: inv.email, name: inv.name, level: inv.level, invitedBy: inv.invitedByName, expiresAt: inv.expiresAt, hasAccount: !!(await User.exists({ email: inv.email })) });
});

/**
 * Accept: a new person sets their name and password; someone who already has an account proves it with their password.
 * Either way they join as an admin with two-step still to set up, which the console demands before showing anything.
 */
auth.post("/admin-invite/accept", authLimiter, async (req, res) => {
  const d = parse(z.object({ token: z.string().min(20).max(200), name: z.string().trim().min(2).max(80).optional(), password: z.string().min(1).max(128) }), req.body);
  const inv = await findInvite(d.token);
  if (!inv) throw badRequest("This invitation is invalid, expired or already used. Ask an owner for a new one.");
  let user = await User.findOne({ email: inv.email });
  if (user) {
    if (!(await verifyPassword(user.passwordHash, d.password))) throw badRequest("That's not the password for this account.", { fields: { password: "Incorrect password" } });
    if (user.status !== "active") throw forbidden("This account is suspended.");
    if (user.vendor) throw conflict("This account runs a dealership. Use a separate email for admin access.");
    user.role = "admin";
  } else {
    const pw = password.safeParse(d.password);
    if (!pw.success) throw badRequest("Please check the highlighted fields.", { fields: { password: pw.error.issues[0]?.message ?? "Choose a stronger password" } });
    if (!d.name) throw badRequest("Please check the highlighted fields.", { fields: { name: "Enter your full name" } });
    user = new User({ name: d.name, email: inv.email, passwordHash: await hashPassword(d.password), role: "admin" });
  }
  user.adminLevel = inv.level;
  user.invitedBy = inv.invitedBy;
  user.lastLoginAt = new Date();
  await user.save();
  inv.acceptedAt = new Date(); inv.acceptedBy = user._id;
  await inv.save();
  await revokeAllSessions(user._id);
  await startSession(req, res, user);
  req.user = user;
  await audit(req, "admin.invite_accepted", "User", user._id, `${user.email} joined the admin team as ${inv.level}`);
  await alertOwners(`${user.name} joined the admin team`, [`${user.name} (${user.email}) accepted the invitation from ${inv.invitedByName ?? "an owner"} and is now ${inv.level === "owner" ? "an owner" : "an admin"}.`]);
  res.json({ user: await publicUser(user) });
});

auth.post("/refresh", async (req, res) => {
  const user = await rotateRefresh(req, res);
  res.json({ user: await publicUser(user) });
});

/** Signed-out visitors get 200 { user: null } so the nav can check cheaply without console noise. */
auth.get("/me", async (req, res) => {
  res.json({ user: req.user ? await publicUser(req.user) : null });
});

auth.post("/logout", async (req, res) => {
  const token = req.cookies?.[REFRESH_COOKIE];
  if (typeof token === "string") await Session.updateOne({ tokenHash: sha256(token) }, { revokedAt: new Date() });
  clearAuthCookies(res);
  res.json({ ok: true });
});

auth.post("/logout-all", requireAuth, async (req, res) => {
  await revokeAllSessions(req.user!._id);
  clearAuthCookies(res);
  await audit(req, "auth.logout_all", "User", req.user!._id, "Signed out of all devices");
  res.json({ ok: true });
});

/* ── Profile & password ───────────────────────────────────────────────── */
auth.patch("/me", requireAuth, async (req, res) => {
  const data = parse(z.object({ name: z.string().trim().min(2).max(80).optional(), phone }), req.body);
  Object.assign(req.user!, data);
  await req.user!.save();
  res.json({ user: await publicUser(req.user!) });
});

auth.post("/change-password", requireAuth, async (req, res) => {
  const data = parse(z.object({ currentPassword: z.string().min(1).max(128), newPassword: password }), req.body);
  if (!(await verifyPassword(req.user!.passwordHash, data.currentPassword))) throw badRequest("Your current password is incorrect.", { fields: { currentPassword: "Incorrect password" } });
  req.user!.passwordHash = await hashPassword(data.newPassword);
  req.user!.passwordChangedAt = new Date();
  await req.user!.save();
  await revokeAllSessions(req.user!._id);
  await startSession(req, res, req.user!, undefined, !!req.mfa);
  await audit(req, "auth.password_changed", "User", req.user!._id, "Password changed; other sessions signed out");
  res.json({ ok: true });
});

auth.get("/sessions", requireAuth, async (req, res) => {
  const sessions = await Session.find({ user: req.user!._id, revokedAt: null, replacedAt: null, expiresAt: { $gt: new Date() } })
    .sort({ lastUsedAt: -1 }).limit(20);
  res.json({ sessions: sessions.map((s) => ({ ...s.toJSON(), current: String(s._id) === req.sessionId })) });
});

/** Enquiries this user sent while signed in. Linked by account, never by email (emails aren't proof of ownership). */
auth.get("/my-enquiries", requireAuth, async (req, res) => {
  const items = await Lead.find({ user: req.user!._id }).select("vehicleLabel topic message stage createdAt updatedAt vendor vehicle")
    .populate("vendor", "name phone city").populate("vehicle", "make model year price images").sort({ createdAt: -1 }).limit(50);
  res.json({ items: items.map((l) => { const j = l.toJSON() as Record<string, unknown>; delete j.notes; delete j.value; return j; }) });
});

auth.delete("/sessions/:id", requireAuth, async (req, res) => {
  const id = assertId(req.params.id, "Session");
  const r = await Session.updateOne({ _id: id, user: req.user!._id }, { revokedAt: new Date() });
  if (!r.matchedCount) throw notFound("Session");
  res.json({ ok: true });
});

/* ── Password reset ───────────────────────────────────────────────────── */
auth.post("/forgot-password", resetLimiter, async (req, res) => {
  const { email: addr } = parse(z.object({ email }), req.body);
  const user = await User.findOne({ email: addr });
  if (user && user.status === "active") {
    const token = randomToken(32);
    user.resetTokenHash = sha256(token);
    user.resetTokenExpires = new Date(Date.now() + 30 * 60 * 1000);
    await user.save();
    const link = `${env.PUBLIC_SITE_URL.replace(/\/$/, "")}/reset-password/?token=${token}&email=${encodeURIComponent(addr)}`;
    await sendMail(addr, "Reset your xauto.lk password",
      `Hello ${user.name},\n\nUse this link within 30 minutes to choose a new password:\n${link}\n\nIf you didn't ask for this, you can ignore this email.\n\n— xauto.lk`);
  }
  // Same answer either way: never reveal whether an email is registered.
  res.json({ ok: true, message: "If an account exists for that email, a reset link is on its way." });
});

auth.post("/reset-password", resetLimiter, async (req, res) => {
  const data = parse(z.object({ email, token: z.string().min(20).max(200), password }), req.body);
  const user = await User.findOne({ email: data.email, resetTokenHash: sha256(data.token), resetTokenExpires: { $gt: new Date() } });
  if (!user) throw badRequest("This reset link is invalid or has expired. Request a new one.");
  user.passwordHash = await hashPassword(data.password);
  user.passwordChangedAt = new Date();
  user.resetTokenHash = undefined; user.resetTokenExpires = undefined; user.failedLogins = 0; user.lockUntil = undefined;
  await user.save();
  await revokeAllSessions(user._id);
  (req as Request).user = user;
  await audit(req, "auth.password_reset", "User", user._id, "Password reset via email link");
  res.json({ ok: true });
});
