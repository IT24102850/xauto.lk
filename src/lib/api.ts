/** Browser client for the xauto.lk API. Auth lives in httpOnly cookies; this file never sees a token. */

export interface ApiUser {
  id: string; name: string; email: string; phone?: string; role: "customer" | "vendor" | "admin";
  createdAt?: string; lastLoginAt?: string;
  adminLevel?: "owner" | "admin"; mfaEnabled?: boolean;
  vendor: { id: string; name: string; status: "pending" | "approved" | "rejected" | "suspended"; statusReason?: string } | null;
}

export class ApiError extends Error {
  constructor(public status: number, message: string, public code = "error", public fields: Record<string, string> = {}) { super(message); }
}

let refreshing: Promise<boolean> | null = null;
async function refresh(): Promise<boolean> {
  refreshing ??= fetch("/api/auth/refresh", { method: "POST", credentials: "same-origin", headers: { "x-requested-with": "xauto" } })
    .then((r) => r.ok).catch(() => false).finally(() => setTimeout(() => (refreshing = null), 0));
  return refreshing;
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; retry?: boolean; signal?: AbortSignal } = {}): Promise<T> {
  const method = opts.method ?? (opts.body ? "POST" : "GET");
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method, credentials: "same-origin", signal: opts.signal,
      headers: { "x-requested-with": "xauto", ...(opts.body !== undefined && { "content-type": "application/json" }) },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
  } catch (err) {
    if ((err as Error).name === "AbortError") throw err;
    throw new ApiError(0, "Can't reach the server. Check your connection and try again.", "network");
  }
  // Access tokens live 15 minutes; refresh once transparently, then retry.
  if (res.status === 401 && opts.retry !== false && !path.startsWith("/auth/login") && !path.startsWith("/auth/refresh")) {
    if (await refresh()) return api<T>(path, { ...opts, retry: false });
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = json?.error ?? {};
    const msg = res.status === 502 || res.status === 503 || res.status === 504
      ? "The server is waking up or briefly unavailable. Try again in a few seconds."
      : e.message ?? `Request failed (${res.status})`;
    throw new ApiError(res.status, msg, e.code, e.details?.fields ?? {});
  }
  return json as T;
}

/* ── Session helpers ──────────────────────────────────────────────────── */
const HINT = "xa-user-hint";
let mePromise: Promise<ApiUser | null> | null = null;

/** Current user, or null. Cached per page load. */
export function me(force = false): Promise<ApiUser | null> {
  if (force) mePromise = null;
  mePromise ??= api<{ user: ApiUser | null }>("/auth/me").then(async (r) => {
    if (r.user) return r.user;
    // Access cookie expired but a refresh cookie may still be valid.
    if (await refresh()) return (await api<{ user: ApiUser | null }>("/auth/me", { retry: false })).user;
    return null;
  }).catch(() => null).then((u) => { rememberHint(u); return u; });
  return mePromise;
}

/** A non-sensitive hint (name + role) so the nav can render instantly before /me returns. */
export function userHint(): { name: string; role: ApiUser["role"] } | null {
  try { return JSON.parse(sessionStorage.getItem(HINT) ?? "null"); } catch { return null; }
}
function rememberHint(u: ApiUser | null) {
  try { u ? sessionStorage.setItem(HINT, JSON.stringify({ name: u.name, role: u.role })) : sessionStorage.removeItem(HINT); } catch { /* private mode */ }
}

export async function signOut(everywhere = false) {
  await api(everywhere ? "/auth/logout-all" : "/auth/logout", { method: "POST" }).catch(() => undefined);
  rememberHint(null);
  mePromise = Promise.resolve(null);
}

export const homeFor = (u: Pick<ApiUser, "role">) => (u.role === "admin" ? "/admin/" : u.role === "vendor" ? "/vendor/" : "/account/");

/** Only same-site relative paths are accepted as post-login redirects (no open redirects). */
export function safeNext(fallback: string): string {
  const n = new URLSearchParams(location.search).get("next");
  return n && /^\/(?!\/)[\w\-/?=&.%]*$/.test(n) ? n : fallback;
}

export const lkr = (n: number) => `LKR ${Math.round(n || 0).toLocaleString("en-LK")}`;
export const lkrShort = (n: number) => n >= 1e9 ? `LKR ${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `LKR ${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `LKR ${(n / 1e3).toFixed(0)}K` : `LKR ${Math.round(n)}`;
export function esc(v: unknown): string {
  return String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}
