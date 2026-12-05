import { ApiError, api, homeFor, me, signOut, type ApiUser } from "../../lib/api";
import { ago, badge, confirmDialog, date, esc, fail, initShell, lkr, toast } from "./core";

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;
const ROLE_LABEL = { customer: "Buyer", vendor: "Dealer", admin: "Admin" } as const;
// Buyers see a plain-language status rather than the dealer's internal pipeline stage.
const BUYER_STATUS: Record<string, [string, string]> = {
  new: ["Received", "info"], contacted: ["In touch", "info"], qualified: ["In touch", "info"], test_drive: ["Test drive", "info"],
  negotiation: ["Discussing offer", "warning"], won: ["Purchased", "good"], lost: ["Closed", "neutral"],
};

me().then((user) => {
  if (!user) { location.replace(`/signin/?next=${encodeURIComponent(location.pathname + location.hash)}`); return; }
  initShell();
  paintUser(user);
  if (user.role !== "customer") {
    const dash = $<HTMLAnchorElement>("[data-dashboard]");
    dash.href = homeFor(user); dash.hidden = false; dash.textContent = user.role === "admin" ? "Admin console" : "Dealer workspace";
    $("#enquiries").remove();
    document.querySelector('.side nav a[href="#enquiries"]')?.remove();
  } else loadEnquiries();
  loadSessions();
  wireProfile();
  wirePassword();
});

function paintUser(u: ApiUser) {
  document.querySelectorAll<HTMLElement>("[data-user-name]").forEach((el) => (el.textContent = u.name));
  document.querySelectorAll<HTMLElement>("[data-user-initial]").forEach((el) => (el.textContent = u.name.charAt(0).toUpperCase()));
  document.querySelectorAll<HTMLElement>("[data-user-sub]").forEach((el) => (el.textContent = u.email));
  const f = $<HTMLFormElement>("[data-profile]");
  (f.elements.namedItem("name") as HTMLInputElement).value = u.name;
  (f.elements.namedItem("phone") as HTMLInputElement).value = u.phone ?? "";
  (f.elements.namedItem("email") as HTMLInputElement).value = u.email;
  $("[data-role]").innerHTML = `<span class="badge info">${ROLE_LABEL[u.role]}</span>${u.vendor ? ` ${esc(u.vendor.name)} ${badge(u.vendor.status)}` : ""}<br><small style="color:var(--dim)">Member since ${date(u.createdAt)}</small>`;
}

function showErrors(form: HTMLFormElement, err: unknown) {
  const alertEl = form.querySelector<HTMLElement>(".form-alert")!;
  const fields = err instanceof ApiError ? err.fields : {};
  form.querySelectorAll<HTMLElement>("[data-err]").forEach((el) => { const m = fields[el.dataset.err!] ?? ""; el.textContent = m; el.closest(".f")?.classList.toggle("invalid", !!m); });
  alertEl.textContent = err ? (err instanceof Error ? err.message : "Something went wrong.") : "";
  alertEl.hidden = !err;
}

function wireProfile() {
  const f = $<HTMLFormElement>("[data-profile]");
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    showErrors(f, null);
    const g = (n: string) => (f.elements.namedItem(n) as HTMLInputElement).value.trim();
    try {
      const { user } = await api<{ user: ApiUser }>("/auth/me", { method: "PATCH", body: { name: g("name"), phone: g("phone") } });
      await me(true);
      paintUser(user);
      toast("Profile saved.", "good");
    } catch (err) { showErrors(f, err); }
  });
}

function wirePassword() {
  const f = $<HTMLFormElement>("[data-password]");
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const g = (n: string) => (f.elements.namedItem(n) as HTMLInputElement).value;
    const local: Record<string, string> = {};
    if (!g("currentPassword")) local.currentPassword = "Enter your current password";
    if (g("newPassword").length < 10) local.newPassword = "Use at least 10 characters";
    else if (!(/[a-z]/i.test(g("newPassword")) && /\d/.test(g("newPassword")))) local.newPassword = "Mix letters and numbers";
    if (g("confirm") !== g("newPassword")) local.confirm = "Passwords don't match";
    if (Object.keys(local).length) return showErrors(f, new ApiError(400, "Check the highlighted fields.", "validation", local));
    const btn = f.querySelector<HTMLButtonElement>("button[type=submit]")!;
    btn.disabled = true;
    try {
      await api("/auth/change-password", { body: { currentPassword: g("currentPassword"), newPassword: g("newPassword") } });
      f.reset(); showErrors(f, null);
      toast("Password updated. Other devices were signed out.", "good");
      loadSessions();
    } catch (err) { showErrors(f, err); }
    btn.disabled = false;
  });
  $("[data-logout-all]").addEventListener("click", async () => {
    if (!(await confirmDialog({ title: "Sign out everywhere?", body: "Every device, including this one, will need to sign in again.", danger: true, confirm: "Sign out everywhere" }))) return;
    await signOut(true);
    location.assign("/signin/");
  });
}

function device(ua = "") {
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Mac OS X/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "Unknown OS";
  return `${browser} on ${os}`;
}

async function loadSessions() {
  const host = $("[data-sessions]");
  try {
    const { sessions } = await api<{ sessions: any[] }>("/auth/sessions");
    host.innerHTML = sessions.map((s) => `<div class="list-row"><div class="grow"><strong>${esc(device(s.userAgent))}${s.current ? ' <span class="badge good">This device</span>' : ""}</strong>
      <span>${esc(s.ip ?? "")} · active ${ago(s.lastUsedAt ?? s.createdAt)} · signed in ${date(s.createdAt)}</span></div>${s.current ? "" : `<button class="btn sm" data-revoke="${s.id}">Sign out</button>`}</div>`).join("")
      || `<div class="empty">No other sessions.</div>`;
    host.querySelectorAll<HTMLButtonElement>("[data-revoke]").forEach((b) => b.addEventListener("click", async () => {
      try { await api(`/auth/sessions/${b.dataset.revoke}`, { method: "DELETE" }); toast("Device signed out.", "good"); loadSessions(); } catch (e) { fail(e); }
    }));
  } catch (e) { host.innerHTML = `<div class="empty">${esc((e as Error).message)}</div>`; }
}

async function loadEnquiries() {
  const host = $("[data-enquiries]");
  try {
    const { items } = await api<{ items: any[] }>("/auth/my-enquiries");
    host.innerHTML = items.length ? items.map((l) => {
      const [label, tone] = BUYER_STATUS[l.stage] ?? ["Received", "info"];
      const car = l.vehicle ? `${l.vehicle.year} ${l.vehicle.make} ${l.vehicle.model}` : l.vehicleLabel || l.topic || "General enquiry";
      return `<div class="list-row">${l.vehicle?.images?.[0] ? `<img class="thumb" src="${esc(l.vehicle.images[0])}" alt="" style="width:72px;height:48px;border-radius:10px;object-fit:cover" referrerpolicy="no-referrer">` : ""}
        <div class="grow"><strong>${esc(car)}${l.vehicle?.price ? ` · ${lkr(l.vehicle.price)}` : ""}</strong>
        <span>${l.vendor ? `${esc(l.vendor.name)}${l.vendor.phone ? ` · <a href="tel:${esc(l.vendor.phone)}" style="color:var(--mute)">${esc(l.vendor.phone)}</a>` : ""}` : "xauto.lk team"} · sent ${ago(l.createdAt)} · ref ${esc(String(l.id).slice(-6).toUpperCase())}</span></div>
        <span class="badge ${tone}">${label}</span></div>`;
    }).join("") : `<div class="empty"><strong>No enquiries yet</strong>Enquiries you send while signed in show up here.</div>`;
  } catch (e) { host.innerHTML = `<div class="empty">${esc((e as Error).message)}</div>`; }
}
