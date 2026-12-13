import { ApiError, api, esc, homeFor, me, signOut, type ApiUser } from "../../lib/api";
import { type ImageField, imageFieldHtml, mountImageField } from "./image-field";
export { api, esc, ApiError };

/* ── Gate: redirect away unless the signed-in user has the right role ──── */
export async function requireRole(role: ApiUser["role"]): Promise<ApiUser> {
  const user = await me();
  if (!user) { location.replace(`/signin/?next=${encodeURIComponent(location.pathname)}`); throw new Error("redirect"); }
  if (user.role !== role) { location.replace(homeFor(user)); throw new Error("redirect"); }
  if (role === "admin") {
    // The console needs 2FA switched on, and this session signed in with it.
    const here = encodeURIComponent(location.pathname);
    const st = await api<{ enabled: boolean; sessionVerified: boolean }>("/auth/mfa");
    if (!st.enabled) { location.replace(`/admin/security/?next=${here}`); throw new Error("redirect"); }
    if (!st.sessionVerified) { await signOut(); location.replace(`/admin/signin/?next=${here}`); throw new Error("redirect"); }
  }
  document.querySelectorAll<HTMLElement>("[data-user-name]").forEach((el) => (el.textContent = user.name));
  document.querySelectorAll<HTMLElement>("[data-user-initial]").forEach((el) => (el.textContent = user.name.charAt(0).toUpperCase()));
  document.querySelectorAll<HTMLElement>("[data-user-sub]").forEach((el) => (el.textContent = user.vendor?.name ?? user.email));
  document.body.classList.add("authed");
  return user;
}

/* ── Formatting ───────────────────────────────────────────────────────── */
export const lkr = (n: number | undefined) => `LKR ${Math.round(n ?? 0).toLocaleString("en-LK")}`;
export const short = (n: number) => (Math.abs(n) >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : Math.abs(n) >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : Math.abs(n) >= 1e3 ? `${Math.round(n / 1e3)}K` : String(Math.round(n)));
export const date = (d?: string | Date | null) => (d ? new Date(d).toLocaleDateString("en-LK", { day: "numeric", month: "short", year: "numeric" }) : "—");
export const dateTime = (d?: string | Date | null) => (d ? new Date(d).toLocaleString("en-LK", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "—");
export const ago = (d?: string | Date | null) => {
  if (!d) return "—";
  const s = (Date.now() - new Date(d).getTime()) / 1000;
  if (s < 60) return "just now"; if (s < 3600) return `${Math.floor(s / 60)}m ago`; if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d ago`; return date(d);
};
export const titleCase = (s: string) => s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

const TONES: Record<string, string> = {
  active: "good", approved: "good", paid: "good", won: "good", completed: "good", delivered: "good", executed: "good", confirmed: "info",
  pending: "warning", partial: "warning", draft: "neutral", reserved: "info", scheduled: "info", new: "info", contacted: "info", qualified: "info", test_drive: "info", negotiation: "warning",
  unpaid: "serious", rejected: "critical", suspended: "critical", lost: "critical", void: "neutral", cancelled: "neutral", no_show: "serious", failed: "critical", sold: "good",
};
/** Status badges carry a text label (never color alone). */
export const badge = (status?: string | null) => (status ? `<span class="badge ${TONES[status] ?? "neutral"}">${esc(titleCase(status))}</span>` : "");

/* ── Toasts ───────────────────────────────────────────────────────────── */
export function toast(msg: string, kind: "good" | "bad" | "info" = "info") {
  let host = document.querySelector<HTMLElement>(".toasts");
  if (!host) { host = document.createElement("div"); host.className = "toasts"; host.setAttribute("role", "status"); host.setAttribute("aria-live", "polite"); document.body.append(host); }
  const t = document.createElement("div");
  t.className = `toast ${kind}`; t.textContent = msg;
  host.append(t);
  setTimeout(() => t.remove(), 4200);
}
export const fail = (err: unknown) => toast(err instanceof Error && err.message && !(err instanceof TypeError) ? err.message : "Something went wrong.", "bad");

/* ── Modal forms ──────────────────────────────────────────────────────── */
export interface Field {
  name: string; label: string; type?: "text" | "number" | "email" | "tel" | "date" | "datetime-local" | "select" | "textarea" | "checkbox" | "url" | "password" | "images";
  options?: [string, string][]; required?: boolean; placeholder?: string; span?: 2; help?: string; min?: number; max?: number; step?: string; optional?: boolean;
  ai?: (form: HTMLFormElement) => Promise<string>; // adds a "Write with AI" button that fills this field
}
const get = (o: any, path: string) => path.split(".").reduce((a, k) => (a == null ? a : a[k]), o);
const set = (o: any, path: string, v: unknown) => { const ks = path.split("."); let c = o; ks.slice(0, -1).forEach((k) => (c = c[k] ??= {})); c[ks[ks.length - 1]] = v; };

function fieldHtml(f: Field, values: any) {
  const v = get(values, f.name);
  const id = `f-${f.name.replace(/\W/g, "-")}`;
  const req = f.required ? "required" : "";
  const label = `<span>${esc(f.label)}${f.optional ? " <em>(optional)</em>" : ""}${f.ai ? `<button type="button" class="ai-inline" data-ai="${esc(f.name)}"><svg viewBox="0 0 24 24"><path d="M12 2l2.2 6.3L20 10l-5.8 1.7L12 18l-2.2-6.3L4 10l5.8-1.7z"/></svg>Write with AI</button>` : ""}</span>`;
  const help = f.help ? `<small class="help">${esc(f.help)}</small>` : "";
  const err = `<small class="err" data-err="${esc(f.name)}"></small>`;
  const cls = `f${f.span === 2 || f.type === "textarea" ? " span2" : ""}`;
  if (f.type === "images") return imageFieldHtml(f.name, f.label, f.help);
  if (f.type === "checkbox") return `<label class="f check span2"><input type="checkbox" name="${esc(f.name)}" ${v ? "checked" : ""}><span>${esc(f.label)}</span></label>`;
  if (f.type === "select") return `<label class="${cls}" for="${id}">${label}<select id="${id}" name="${esc(f.name)}" ${req}>${(f.options ?? []).map(([val, lbl]) => `<option value="${esc(val)}" ${String(v ?? "") === val ? "selected" : ""}>${esc(lbl)}</option>`).join("")}</select>${help}${err}</label>`;
  if (f.type === "textarea") return `<label class="${cls}" for="${id}">${label}<textarea id="${id}" name="${esc(f.name)}" ${req} placeholder="${esc(f.placeholder ?? "")}">${esc(v ?? "")}</textarea>${help}${err}</label>`;
  let val = v ?? "";
  if (f.type === "date" && val) val = new Date(val).toISOString().slice(0, 10);
  if (f.type === "datetime-local" && val) { const d = new Date(val); val = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); }
  return `<label class="${cls}" for="${id}">${label}<input id="${id}" name="${esc(f.name)}" type="${f.type ?? "text"}" value="${esc(val)}" ${req} placeholder="${esc(f.placeholder ?? "")}" ${f.min != null ? `min="${f.min}"` : ""} ${f.max != null ? `max="${f.max}"` : ""} ${f.step ? `step="${f.step}"` : f.type === "number" ? 'step="any"' : ""}>${help}${err}</label>`;
}

export function openForm(o: { title: string; submit?: string; fields: Field[]; values?: any; intro?: string; onSubmit: (data: any) => Promise<void> }) {
  const dlg = document.createElement("dialog");
  dlg.className = "modal";
  dlg.innerHTML = `<form method="dialog" novalidate>
    <div class="modal-head"><h3>${esc(o.title)}</h3><button class="icon-btn" value="cancel" formnovalidate aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
    <div class="modal-body">${o.intro ? `<p style="color:var(--mute);margin-bottom:14px">${o.intro}</p>` : ""}<div class="form-alert" hidden></div><div class="fgrid">${o.fields.map((f) => fieldHtml(f, o.values ?? {})).join("")}</div></div>
    <div class="modal-foot"><button class="btn ghost" value="cancel" formnovalidate>Cancel</button><button class="btn primary" type="submit" value="ok">${esc(o.submit ?? "Save")}</button></div>
  </form>`;
  document.body.append(dlg);
  const form = dlg.querySelector("form")!;
  const alertEl = dlg.querySelector<HTMLElement>(".form-alert")!;
  dlg.addEventListener("close", () => dlg.remove());
  // Photo pickers hold their own state (upload progress, order), so they get a controller
  // instead of being read off form.elements at submit time.
  const photos = new Map<string, ImageField>();
  for (const f of o.fields.filter((x) => x.type === "images")) {
    const host = dlg.querySelector<HTMLElement>(`[data-photos="${CSS.escape(f.name)}"]`);
    if (host) photos.set(f.name, mountImageField(host, get(o.values ?? {}, f.name) ?? []));
  }
  dlg.querySelectorAll<HTMLButtonElement>("[data-ai]").forEach((b) => b.addEventListener("click", async () => {
    const f = o.fields.find((x) => x.name === b.dataset.ai)!;
    const target = form.elements.namedItem(f.name) as HTMLTextAreaElement;
    const label = b.innerHTML; b.textContent = "Writing…"; b.disabled = true;
    try { target.value = await f.ai!(form); } catch (e) { fail(e); }
    b.innerHTML = label; b.disabled = false;
  }));
  form.addEventListener("submit", async (e) => {
    const submitter = (e as SubmitEvent).submitter as HTMLButtonElement | null;
    if (submitter?.value === "cancel") return;
    e.preventDefault();
    const data: any = {};
    const errs: Record<string, string> = {};
    for (const f of o.fields) {
      const shots = photos.get(f.name);
      if (shots) {
        if (shots.busy()) { errs[f.name] = "Wait for the photos to finish uploading."; continue; }
        const urls = shots.value();
        if (f.required && !urls.length) errs[f.name] = "Add at least one photo";
        set(data, f.name, urls);
        continue;
      }
      const el = form.elements.namedItem(f.name) as HTMLInputElement | null;
      if (!el) continue;
      let v: unknown = f.type === "checkbox" ? el.checked : el.value.trim();
      if (f.required && (v === "" || v == null)) errs[f.name] = "Required";
      if (v === "" && f.type !== "checkbox") { if (o.values && get(o.values, f.name) != null && f.optional) set(data, f.name, ""); continue; }
      if (f.type === "number") v = Number(v);
      if (f.type === "datetime-local" || f.type === "date") v = new Date(v as string).toISOString();
      set(data, f.name, v);
    }
    paintErrors(errs);
    if (Object.keys(errs).length) return;
    const btn = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    btn.disabled = true;
    try { await o.onSubmit(data); dlg.close(); }
    catch (err) {
      if (err instanceof ApiError) { paintErrors(err.fields); alertEl.textContent = err.message; alertEl.hidden = false; }
      else { alertEl.textContent = "Something went wrong."; alertEl.hidden = false; }
    }
    btn.disabled = false;
  });
  function paintErrors(errs: Record<string, string>) {
    dlg.querySelectorAll<HTMLElement>("[data-err]").forEach((el) => { const m = errs[el.dataset.err!] ?? ""; el.textContent = m; el.closest(".f")?.classList.toggle("invalid", !!m); });
  }
  dlg.showModal();
  return dlg;
}

/** Confirmation, optionally asking for a reason. Resolves to the reason (or true), or null if cancelled. */
export function confirmDialog(o: { title: string; body: string; confirm?: string; danger?: boolean; reason?: { label: string; required?: boolean } }): Promise<string | true | null> {
  return new Promise((resolve) => {
    const dlg = document.createElement("dialog");
    dlg.className = "modal"; dlg.style.width = "min(480px, calc(100vw - 24px))";
    dlg.innerHTML = `<form method="dialog"><div class="modal-head"><h3>${esc(o.title)}</h3></div>
      <div class="modal-body"><p style="color:var(--mute)">${o.body}</p>${o.reason ? `<label class="f" style="margin-top:14px"><span>${esc(o.reason.label)}</span><textarea name="reason" ${o.reason.required ? "required" : ""} style="min-height:80px"></textarea></label>` : ""}</div>
      <div class="modal-foot"><button class="btn ghost" value="cancel" formnovalidate>Cancel</button><button class="btn ${o.danger ? "danger" : "primary"}" value="ok">${esc(o.confirm ?? "Confirm")}</button></div></form>`;
    document.body.append(dlg);
    dlg.addEventListener("close", () => {
      const reason = (dlg.querySelector("textarea") as HTMLTextAreaElement | null)?.value.trim();
      resolve(dlg.returnValue === "ok" ? (o.reason ? reason || (o.reason.required ? null : "") as string : true) : null);
      dlg.remove();
    });
    dlg.showModal();
  });
}

export function showDialog(title: string, html: string, wide = false) {
  const dlg = document.createElement("dialog");
  dlg.className = "modal"; if (wide) dlg.style.width = "min(900px, calc(100vw - 24px))";
  dlg.innerHTML = `<div class="modal-head"><h3>${esc(title)}</h3><button class="icon-btn" data-close aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div><div class="modal-body">${html}</div>`;
  document.body.append(dlg);
  dlg.querySelector("[data-close]")!.addEventListener("click", () => dlg.close());
  dlg.addEventListener("close", () => dlg.remove());
  dlg.showModal();
  return dlg;
}

/* ── Data table ───────────────────────────────────────────────────────── */
export interface Column<T> { label: string; render: (r: T) => string; cls?: string }
export interface TableOpts<T> {
  path: string; columns: Column<T>[]; actions?: (r: T) => string; onAction?: (act: string, r: T, reload: () => void) => void;
  statuses?: [string, string][]; extraQuery?: () => Record<string, string>; toolbar?: string; empty: string; limit?: number; searchPlaceholder?: string;
}
export function table<T extends { id: string }>(host: HTMLElement, o: TableOpts<T>) {
  let page = 1, q = "", status = "all", rows: T[] = [];
  host.innerHTML = `<div class="toolbar">
      <label class="search"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input type="search" placeholder="${esc(o.searchPlaceholder ?? "Search")}" aria-label="Search"></label>
      ${o.statuses ? `<div class="chips" role="group" aria-label="Filter">${[["all", "All"], ...o.statuses].map(([v, l]) => `<button class="chip" data-status="${v}" aria-pressed="${v === "all"}">${esc(l)}</button>`).join("")}</div>` : ""}
      <span class="spacer"></span>${o.toolbar ?? ""}
    </div><div class="tbl-wrap"><table class="tbl"><thead><tr>${o.columns.map((c) => `<th class="${c.cls ?? ""}">${esc(c.label)}</th>`).join("")}${o.actions ? '<th class="acts"><span class="sr">Actions</span></th>' : ""}</tr></thead><tbody></tbody></table></div>
    <div class="pager"><span data-count></span><span><button class="btn sm" data-prev>← Prev</button> <button class="btn sm" data-next>Next →</button></span></div>`;
  const tbody = host.querySelector("tbody")!;
  const cols = o.columns.length + (o.actions ? 1 : 0);
  async function load() {
    tbody.innerHTML = Array.from({ length: 4 }, () => `<tr>${Array.from({ length: cols }, () => '<td><div class="skeleton"></div></td>').join("")}</tr>`).join("");
    const params = new URLSearchParams({ page: String(page), limit: String(o.limit ?? 15), ...(q && { q }), ...(status !== "all" && { status }), ...(o.extraQuery?.() ?? {}) });
    try {
      const r = await api<{ items: T[]; total: number; pages: number }>(`${o.path}?${params}`);
      rows = r.items;
      tbody.innerHTML = rows.length ? rows.map((row) => `<tr data-id="${esc(row.id)}">${o.columns.map((c) => `<td class="${c.cls ?? ""}">${c.render(row)}</td>`).join("")}${o.actions ? `<td class="acts">${o.actions(row)}</td>` : ""}</tr>`).join("")
        : `<tr><td colspan="${cols}"><div class="empty"><strong>Nothing here yet</strong>${esc(o.empty)}</div></td></tr>`;
      host.querySelector("[data-count]")!.textContent = `${r.total} ${r.total === 1 ? "record" : "records"} · page ${page} of ${r.pages}`;
      (host.querySelector("[data-prev]") as HTMLButtonElement).disabled = page <= 1;
      (host.querySelector("[data-next]") as HTMLButtonElement).disabled = page >= r.pages;
    } catch (err) {
      tbody.innerHTML = `<tr><td colspan="${cols}"><div class="empty"><strong>Couldn't load</strong>${esc(err instanceof ApiError ? err.message : "Try again.")}</div></td></tr>`;
    }
  }
  let t: ReturnType<typeof setTimeout>;
  host.querySelector("input[type=search]")!.addEventListener("input", (e) => { clearTimeout(t); t = setTimeout(() => { q = (e.target as HTMLInputElement).value.trim(); page = 1; load(); }, 280); });
  host.querySelectorAll<HTMLButtonElement>("[data-status]").forEach((b) => b.addEventListener("click", () => {
    host.querySelectorAll("[data-status]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    status = b.dataset.status!; page = 1; load();
  }));
  host.querySelector("[data-prev]")!.addEventListener("click", () => { page--; load(); });
  host.querySelector("[data-next]")!.addEventListener("click", () => { page++; load(); });
  tbody.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-act]");
    if (!b) return;
    const row = rows.find((r) => r.id === b.closest("tr")?.dataset.id);
    if (row) o.onAction?.(b.dataset.act!, row, load);
  });
  load();
  return { reload: load };
}
export const act = (name: string, label: string, cls = "") => `<button class="btn sm ${cls}" data-act="${name}">${esc(label)}</button>`;

/* ── Shell behaviour ──────────────────────────────────────────────────── */
export function initShell() {
  document.documentElement.classList.add("js");
  const side = document.querySelector<HTMLElement>(".side")!;
  document.querySelector(".top .menu")?.addEventListener("click", () => side.classList.toggle("open"));
  side.querySelectorAll("a").forEach((a) => a.addEventListener("click", () => side.classList.remove("open")));

  // Highlight the section in view; update the top-bar title.
  const links = new Map([...side.querySelectorAll<HTMLAnchorElement>("nav a[href^='#']")].map((a) => [a.hash.slice(1), a]));
  const title = document.querySelector<HTMLElement>("[data-section-title]");
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      e.target.classList.toggle("in", e.isIntersecting || e.target.classList.contains("in"));
      if (!e.isIntersecting) continue;
      links.forEach((a, id) => a.classList.toggle("active", id === e.target.id));
      if (title) title.textContent = e.target.querySelector("h2")?.textContent ?? "";
    }
  }, { rootMargin: "-35% 0px -55% 0px" });
  document.querySelectorAll(".deck").forEach((d) => io.observe(d));

  // Pointer tilt on KPI tiles.
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches && matchMedia("(hover: hover)").matches) {
    document.addEventListener("pointermove", (e) => {
      const k = (e.target as HTMLElement).closest<HTMLElement>(".kpi");
      document.querySelectorAll<HTMLElement>(".kpi.tilting").forEach((x) => { if (x !== k) { x.classList.remove("tilting"); x.style.transform = ""; } });
      if (!k) return;
      const r = k.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
      k.classList.add("tilting");
      k.style.transform = `perspective(700px) rotateY(${x * 10}deg) rotateX(${-y * 10}deg) translateZ(6px)`;
    }, { passive: true });
  }

  const canvas = document.querySelector<HTMLCanvasElement>("#console-bg");
  if (canvas && matchMedia("(min-width: 700px)").matches) import("./bg3d").then((m) => m.startBackdrop(canvas)).catch(() => undefined);
}

export function kpi(label: string, value: string, note = "", accent = false) {
  return `<div class="kpi${accent ? " accent" : ""}"><span class="label">${esc(label)}</span><span class="value">${value}</span>${note ? `<div class="note">${note}</div>` : ""}</div>`;
}
