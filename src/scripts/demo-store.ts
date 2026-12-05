import { seedState, type AccountRole, type DemoState, type DemoUser, type Listing } from "../data/marketplace";

const STATE_KEY = "xauto-marketplace-demo-v1";
const SESSION_KEY = "xauto-demo-session-v1";
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

function isDemoState(value: unknown): value is DemoState {
  if (!value || typeof value !== "object") return false;
  const state = value as Partial<DemoState>;
  const isRecord = (entry: unknown): entry is Record<string, unknown> => !!entry && typeof entry === "object";
  const usersValid = Array.isArray(state.users) && state.users.every((entry) =>
    isRecord(entry) && ["id", "name", "email", "role", "status", "joinedAt"].every((key) => typeof entry[key] === "string")
    && ["admin", "vendor", "customer"].includes(String(entry.role))
    && ["active", "pending", "suspended"].includes(String(entry.status)));
  const listingsValid = Array.isArray(state.listings) && state.listings.every((entry) =>
    isRecord(entry) && ["id", "title", "make", "model", "image", "description", "vendorId", "createdAt"].every((key) => typeof entry[key] === "string")
    && ["year", "price", "mileage"].every((key) => typeof entry[key] === "number" && Number.isFinite(entry[key]))
    && ["pending", "active", "rejected", "sold", "suspended"].includes(String(entry.status)));
  const ordersValid = Array.isArray(state.orders) && state.orders.every((entry) =>
    isRecord(entry) && ["id", "listingId", "customerName", "customerEmail", "vendorId", "createdAt"].every((key) => typeof entry[key] === "string")
    && ["new", "contacted", "completed"].includes(String(entry.status)));
  const inquiriesValid = Array.isArray(state.inquiries) && state.inquiries.every((entry) =>
    isRecord(entry) && ["id", "listingId", "customerName", "customerEmail", "vendorId", "message", "createdAt"].every((key) => typeof entry[key] === "string"));
  return usersValid && listingsValid && ordersValid && inquiriesValid
    && Array.isArray(state.favorites) && state.favorites.every((id) => typeof id === "string");
}

export function getDemoState(): DemoState {
  if (typeof window === "undefined") return clone(seedState);
  try {
    const raw = window.localStorage.getItem(STATE_KEY);
    if (!raw) return clone(seedState);
    const parsed: unknown = JSON.parse(raw);
    return isDemoState(parsed) ? parsed : clone(seedState);
  } catch {
    return clone(seedState);
  }
}

export function saveDemoState(state: DemoState): boolean {
  try {
    window.localStorage.setItem(STATE_KEY, JSON.stringify(state));
    window.dispatchEvent(new CustomEvent("xauto-demo-change"));
    return true;
  } catch {
    return false;
  }
}

export function getCurrentUser(state = getDemoState()): DemoUser | null {
  try {
    const id = window.sessionStorage.getItem(SESSION_KEY);
    const user = state.users.find((candidate) => candidate.id === id);
    return user?.status === "active" ? user : null;
  } catch {
    return null;
  }
}

function setCurrentUser(userId: string | null): boolean {
  try {
    if (userId) window.sessionStorage.setItem(SESSION_KEY, userId);
    else window.sessionStorage.removeItem(SESSION_KEY);
    return true;
  } catch {
    return false;
  }
}

export function signIn(email: string, password: string): { ok: boolean; message: string; user?: DemoUser } {
  const state = getDemoState();
  const normalized = email.trim().toLowerCase();
  if (!password.trim()) return { ok: false, message: "Enter a demo password to continue." };
  const user = state.users.find((candidate) => candidate.email.toLowerCase() === normalized);
  if (!user) return { ok: false, message: "No demo account found for that email. Create a vendor demo account instead." };
  if (user.status === "suspended") return { ok: false, message: "This demo account is suspended. Contact the site owner." };
  if (user.status === "pending") return { ok: false, message: "This vendor is waiting for demo site-owner approval." };
  if (user.role === "admin" && password !== "owner-demo") return { ok: false, message: "Use the displayed admin demo password." };
  if (user.id === "vendor-demo" && password !== "vendor-demo") return { ok: false, message: "Use the displayed vendor demo password." };
  if (!setCurrentUser(user.id)) return { ok: false, message: "Browser session storage is disabled; this demo cannot keep you signed in." };
  return { ok: true, message: "Signed in to the local demo.", user };
}

export function signUpVendor(name: string, email: string, vendorName: string, password: string): { ok: boolean; message: string; user?: DemoUser } {
  const state = getDemoState();
  const normalized = email.trim().toLowerCase();
  if (name.trim().length < 2 || vendorName.trim().length < 2 || !normalized.includes("@") || password.trim().length < 4) {
    return { ok: false, message: "Complete each field and use a demo password of at least four characters." };
  }
  if (state.users.some((user) => user.email.toLowerCase() === normalized)) {
    return { ok: false, message: "That email already exists in this browser demo. Try signing in." };
  }
  const user: DemoUser = {
    id: `vendor-${Date.now()}`,
    name: name.trim(),
    email: normalized,
    role: "vendor",
    status: "active",
    vendorName: vendorName.trim(),
    joinedAt: new Date().toISOString(),
  };
  state.users.push(user);
  if (!saveDemoState(state)) return { ok: false, message: "Browser storage is unavailable. Try a non-private browser window." };
  if (!setCurrentUser(user.id)) return { ok: false, message: "Account saved locally, but browser session storage is disabled so sign-in is unavailable." };
  return { ok: true, message: "Your vendor demo workspace is ready.", user };
}

export function signOut(): void {
  setCurrentUser(null);
}

export function pathForRole(role: AccountRole): string {
  if (role === "admin") return "/admin/";
  if (role === "vendor") return "/vendor/";
  return "/marketplace/";
}

export function listingOwner(state: DemoState, listing: Listing): string {
  return state.users.find((user) => user.id === listing.vendorId)?.vendorName ?? "xauto.lk demo seller";
}

export function formatLkr(amount: number): string {
  return `LKR ${new Intl.NumberFormat("en-LK").format(amount)}`;
}

export function escapeText(text: unknown): string {
  const div = document.createElement("div");
  div.textContent = String(text ?? "");
  return div.innerHTML;
}
