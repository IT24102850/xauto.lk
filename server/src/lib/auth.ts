import type { CookieOptions, NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import argon2 from "argon2";
import crypto from "node:crypto";
import type { Types } from "mongoose";
import { env, isProd } from "../config.js";
import { Session, User, Vendor, type Role, type UserDoc } from "../models.js";
import { HttpError, forbidden, unauthorized } from "./http.js";
import { decrypt, randomToken, sha256 } from "./crypto.js";
import { verifyTotp } from "./totp.js";

const ACCESS_TTL_S = 15 * 60;
const REFRESH_TTL_MS = 30 * 24 * 3600 * 1000;
const ADMIN_REFRESH_TTL_MS = 12 * 3600 * 1000; // admins sign in (with 2FA) at least twice a day
export const ACCESS_COOKIE = "xa_at";
export const REFRESH_COOKIE = "xa_rt";

/* ── Passwords ────────────────────────────────────────────────────────── */
const ARGON = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const; // OWASP 2024 baseline
export const hashPassword = (pw: string) => argon2.hash(pw, ARGON);
let dummyHash: Promise<string> | null = null;
/** Verify, spending the same time whether or not the account exists (no user enumeration by timing). */
export async function verifyPassword(hash: string | undefined, pw: string) {
  if (!hash) { dummyHash ??= hashPassword(randomToken(16)); await argon2.verify(await dummyHash, pw).catch(() => false); return false; }
  return argon2.verify(hash, pw).catch(() => false);
}

/* ── Cookies ──────────────────────────────────────────────────────────── */
const base: CookieOptions = { httpOnly: true, secure: isProd, sameSite: "lax" };
const accessCookie: CookieOptions = { ...base, path: "/", maxAge: ACCESS_TTL_S * 1000 };

interface AccessClaims { sub: string; role: Role; sid: string; mfa?: boolean }

/**
 * Issue a session. `mfa` records that this sign-in passed two-step verification; admin routes refuse sessions without it.
 * A rotated session keeps its family's original expiry, so refreshing can't stretch an admin session past 12 hours.
 */
export async function startSession(req: Request, res: Response, user: UserDoc, family: string = crypto.randomUUID(), mfa = false, expiresAt?: Date) {
  const refresh = randomToken();
  const exp = expiresAt ?? new Date(Date.now() + (user.role === "admin" ? ADMIN_REFRESH_TTL_MS : REFRESH_TTL_MS));
  const session = await Session.create({
    user: user._id, tokenHash: sha256(refresh), family, mfa,
    expiresAt: exp,
    userAgent: String(req.headers["user-agent"] ?? "").slice(0, 200), ip: req.ip, lastUsedAt: new Date(),
  });
  const access = jwt.sign({ role: user.role, sid: String(session._id), mfa } satisfies Omit<AccessClaims, "sub">, env.JWT_ACCESS_SECRET,
    { subject: String(user._id), expiresIn: ACCESS_TTL_S, algorithm: "HS256", issuer: "xauto-api" });
  res.cookie(ACCESS_COOKIE, access, accessCookie);
  res.cookie(REFRESH_COOKIE, refresh, { ...base, path: "/api/auth", maxAge: Math.max(0, exp.getTime() - Date.now()) });
  return session;
}

/* ── Two-step sign-in ticket: proves the password step passed, valid 5 minutes, useless for anything else ── */
const TICKET_AUD = "xauto-mfa";
export const mfaTicket = (user: UserDoc) =>
  jwt.sign({ pw: user.passwordChangedAt?.getTime() ?? 0 }, env.JWT_ACCESS_SECRET, { subject: String(user._id), audience: TICKET_AUD, expiresIn: "5m", algorithm: "HS256", issuer: "xauto-api" });
export function readMfaTicket(ticket: string): { sub: string; pw: number } | null {
  try { return jwt.verify(ticket, env.JWT_ACCESS_SECRET, { audience: TICKET_AUD, algorithms: ["HS256"], issuer: "xauto-api" }) as { sub: string; pw: number }; }
  catch { return null; }
}

/** Check an authenticator code against the user's enabled secret and burn the time step. Does not save. */
export function checkTotp(user: UserDoc, code: string) {
  if (!user.mfa?.enabled || !user.mfa.secret) return false;
  let secret: string;
  try { secret = decrypt(user.mfa.secret); } catch { return false; }
  const step = verifyTotp(secret, code, user.mfa.lastStep ?? 0);
  if (step === null) return false;
  user.set("mfa.lastStep", step);
  return true;
}

export function clearAuthCookies(res: Response) {
  res.clearCookie(ACCESS_COOKIE, { ...base, path: "/" });
  res.clearCookie(REFRESH_COOKIE, { ...base, path: "/api/auth" });
}

/**
 * Rotate a refresh token. A token that was already rotated or revoked being presented again means it
 * leaked: the whole session family is revoked so neither the thief nor the victim keeps a live session.
 */
export async function rotateRefresh(req: Request, res: Response) {
  const token = req.cookies?.[REFRESH_COOKIE];
  if (typeof token !== "string" || token.length < 20) throw unauthorized();
  const session = await Session.findOne({ tokenHash: sha256(token) });
  if (!session || session.expiresAt < new Date()) { clearAuthCookies(res); throw unauthorized("Your session has expired. Please sign in again."); }
  if (session.revokedAt || session.replacedAt) {
    await Session.updateMany({ family: session.family, revokedAt: null }, { revokedAt: new Date() });
    clearAuthCookies(res);
    throw unauthorized("Your session was ended for security reasons. Please sign in again.");
  }
  const user = await User.findById(session.user);
  if (!user || user.status !== "active") { clearAuthCookies(res); throw unauthorized(); }
  session.replacedAt = new Date();
  await session.save();
  await startSession(req, res, user, session.family, session.mfa ?? false, user.role === "admin" ? session.expiresAt : undefined);
  return user;
}

export async function revokeAllSessions(userId: string | Types.ObjectId) {
  await Session.updateMany({ user: userId, revokedAt: null }, { revokedAt: new Date() });
}

/* ── Request guards ───────────────────────────────────────────────────── */
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request { user?: UserDoc; sessionId?: string; vendorId?: string; mfa?: boolean }
  }
}

/** Attach req.user if a valid access token is present. Never throws. */
export async function loadUser(req: Request, _res: Response, next: NextFunction) {
  const token = req.cookies?.[ACCESS_COOKIE];
  if (typeof token === "string") {
    try {
      const claims = jwt.verify(token, env.JWT_ACCESS_SECRET, { algorithms: ["HS256"], issuer: "xauto-api" }) as jwt.JwtPayload & AccessClaims;
      const user = await User.findById(claims.sub);
      // Status is re-checked on every request so a suspension takes effect immediately, not after token expiry.
      const fresh = user && user.status === "active" && !(user.passwordChangedAt && claims.iat && user.passwordChangedAt.getTime() / 1000 > claims.iat + 1);
      // Admin tokens are also checked against their session, so "sign out everywhere" and removing an admin bite within one request, not 15 minutes.
      const live = fresh && (user.role !== "admin" || (await Session.exists({ _id: claims.sid, revokedAt: null })));
      if (live) {
        req.user = user;
        req.sessionId = claims.sid;
        req.mfa = claims.mfa === true;
      }
    } catch { /* expired or tampered: treated as signed out; the client refreshes */ }
  }
  next();
}

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  if (!req.user) return next(unauthorized());
  next();
}

export const requireRole = (...roles: Role[]) => (req: Request, _res: Response, next: NextFunction) => {
  if (!req.user) return next(unauthorized());
  if (!roles.includes(req.user.role as Role)) return next(forbidden());
  next();
};

/**
 * Admin routes: role admin, two-step verification switched on, and this session signed in with it.
 * The 403 codes let the console send the person to the right place (set up 2FA, or sign in again).
 */
export function requireAdmin(req: Request, _res: Response, next: NextFunction) {
  if (!req.user) return next(unauthorized());
  if (req.user.role !== "admin") return next(forbidden());
  if (!req.user.mfa?.enabled) return next(new HttpError(403, "Set up two-step verification to use the admin console.", "mfa_setup"));
  if (!req.mfa) return next(new HttpError(401, "Sign in again with your authenticator code.", "mfa_required"));
  next();
}

export function requireOwner(req: Request, _res: Response, next: NextFunction) {
  if (req.user?.adminLevel !== "owner") return next(forbidden("Only an owner can manage the admin team."));
  next();
}

/** Re-confirm a fresh authenticator code before a sensitive change (adding or removing admins, resetting 2FA). */
export async function stepUp(req: Request, code: unknown) {
  if (typeof code !== "string" || !checkTotp(req.user!, code)) {
    throw new HttpError(400, "That authenticator code isn't right, or it was already used. Wait for the next one.", "step_up", { fields: { code: "Invalid code" } });
  }
  await req.user!.save();
}

/** Vendor ERP routes: the dealership must exist and be approved. Sets req.vendorId for scoping every query. */
export async function requireApprovedVendor(req: Request, _res: Response, next: NextFunction) {
  if (!req.user) return next(unauthorized());
  if (req.user.role !== "vendor" || !req.user.vendor) return next(forbidden());
  const vendor = await Vendor.findById(req.user.vendor).select("status");
  if (!vendor) return next(forbidden("Your dealership profile is missing. Contact support."));
  if (vendor.status !== "approved") return next(forbidden(vendor.status === "pending"
    ? "Your dealership is awaiting approval. You'll get full access once an admin approves it."
    : `Your dealership account is ${vendor.status}. Contact support.`));
  req.vendorId = String(vendor._id);
  next();
}
