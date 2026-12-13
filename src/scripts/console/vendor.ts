import {
  act, ago, api, badge, confirmDialog, date, dateTime, esc, fail, initShell, kpi, lkr, openForm, requireRole, short, showDialog, table, titleCase, toast, type Field,
} from "./core";
import { hbars, lineChart, seriesColor } from "./charts";
import { photoAt } from "../../lib/photo";
import { mountAgent } from "./agent";
import { CONDITIONS, FUELS, TRANSMISSIONS, VEHICLE_TYPES, specLine, typeSpec } from "../../lib/vehicle-types";

const STAGES = ["new", "contacted", "qualified", "test_drive", "negotiation", "won", "lost"] as const;
const STAGE_COLOR: Record<string, string> = { new: "#338ced", contacted: "#6aabf1", qualified: "#9aa0ad", test_drive: "#ff3350", negotiation: "#fbb315", won: "#0aac23", lost: "#dc3c3d" };
const SOURCES = ["walk-in", "phone", "website", "showroom", "marketplace", "referral", "other"];
const EXP_CATS = ["reconditioning", "transport", "import_duty", "registration", "marketing", "rent", "salaries", "utilities", "other"];
const opts = (xs: readonly string[]): [string, string][] => xs.map((x) => [x, titleCase(x)]);
const carName = (v: any) => (v ? `${v.year ?? ""} ${v.make ?? ""} ${v.model ?? ""}`.trim() : "—");

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;

requireRole("vendor").then((user) => {
initShell();
/* Pending / rejected / suspended dealership: profile only. */
if (user.vendor?.status !== "approved") {
  const s = user.vendor?.status ?? "pending";
  $("#pending").hidden = false;
  document.querySelector(".side nav")!.innerHTML = "";
  if (s === "rejected" || s === "suspended") {
    $("[data-pending-title]").textContent = s === "rejected" ? "Your application wasn't approved" : "Your dealership is suspended";
    $("[data-pending-body]").textContent = `${user.vendor?.statusReason ? `Reason: ${user.vendor.statusReason}. ` : ""}Update your profile and contact support to have it reviewed again.`;
  }
  $("[data-edit-profile]").addEventListener("click", editProfile);
} else {
  $("[data-approved]").hidden = false;
  boot();
}
}).catch((e) => { if ((e as Error)?.message !== "redirect") console.error(e); });

/* ── Pickers ──────────────────────────────────────────────────────────── */
async function pickers() {
  const { vehicles, leads } = await api<{ vehicles: any[]; leads: any[] }>("/vendor/options");
  return {
    vehicles, leads,
    vehicleOpts: [["", "— None —"], ...vehicles.map((v) => [v.id, `${carName(v)} · ${lkr(v.price)}${v.stockNo ? ` · #${v.stockNo}` : ""}`])] as [string, string][],
    leadOpts: [["", "— None —"], ...leads.map((l) => [l.id, `${l.name}${l.phone ? ` · ${l.phone}` : ""}`])] as [string, string][],
  };
}

/* ── Profile ──────────────────────────────────────────────────────────── */
async function editProfile() {
  const { vendor } = await api<{ vendor: any }>("/vendor/profile");
  openForm({
    title: "Dealership profile", values: vendor, submit: "Save profile",
    fields: [
      { name: "name", label: "Dealership name", required: true, span: 2 },
      { name: "phone", label: "Phone", type: "tel", optional: true }, { name: "email", label: "Public email", type: "email", optional: true },
      { name: "city", label: "City", optional: true }, { name: "registrationNo", label: "Business registration no.", optional: true },
      { name: "address", label: "Address", optional: true, span: 2 },
      { name: "description", label: "About the dealership", type: "textarea", optional: true },
    ],
    async onSubmit(d) { await api("/vendor/profile", { method: "PATCH", body: d }); toast("Profile saved.", "good"); renderProfile(); },
  });
}
async function renderProfile() {
  const host = document.querySelector<HTMLElement>("[data-profile]");
  if (!host) return;
  const { vendor: v } = await api<{ vendor: any }>("/vendor/profile");
  host.innerHTML = `<div class="card-title"><h3>${esc(v.name)} ${badge(v.status)}</h3><button class="btn sm" data-edit>Edit profile</button></div>
    <div class="grid g-2">${[["Phone", v.phone], ["Email", v.email], ["City", v.city], ["Registration no.", v.registrationNo], ["Address", v.address], ["Commission rate", `${((v.commissionRate ?? 0) * 100).toFixed(1)}% of each sale`], ["Approved", date(v.approvedAt)]]
      .map(([k, val]) => `<div><small style="color:var(--dim)">${k}</small><div>${esc(val || "—")}</div></div>`).join("")}</div>
    ${v.description ? `<p style="color:var(--mute);margin-top:14px">${esc(v.description)}</p>` : ""}`;
  host.querySelector("[data-edit]")!.addEventListener("click", editProfile);
}

function boot() {
  loadOverview();
  const tables = mountTables();
  loadLeads();
  loadReports(12);
  renderProfile();
  mountAgent($("[data-agent]"), ["Which cars have been in stock longest, and what should I do about them?", "Summarise this month's sales and profit", "Which leads need a follow-up today?", "Is my BMW stock priced right against the market?"],
    () => { loadOverview(); tables.vehicles.reload(); loadLeads(); });

  document.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    if (t.closest("[data-new-vehicle]")) vehicleForm(null, () => { tables.vehicles.reload(); loadOverview(); });
    if (t.closest("[data-new-lead]")) leadForm(null, () => { loadLeads(); loadOverview(); });
    const view = t.closest<HTMLElement>("[data-lead-view]");
    if (view) {
      document.querySelectorAll("[data-lead-view]").forEach((b) => b.setAttribute("aria-pressed", String(b === view)));
      $("[data-board]").hidden = view.dataset.leadView !== "board";
      $("[data-table-leads]").hidden = view.dataset.leadView !== "table";
      if (view.dataset.leadView === "table") tables.leads.reload(); else loadLeads();
    }
  });
}

/* ── Overview ─────────────────────────────────────────────────────────── */
async function loadOverview() {
  try {
    const m = await api<any>("/vendor/dashboard");
    const live = (m.inventory.active ?? 0) + (m.inventory.reserved ?? 0);
    const margin = m.month.revenue ? Math.round((m.month.grossProfit / m.month.revenue) * 100) : 0;
    $("[data-kpis]").innerHTML = [
      kpi("Revenue this month", lkr(m.month.revenue), `${m.month.units} ${m.month.units === 1 ? "car" : "cars"} sold`, true),
      kpi("Gross profit", lkr(m.month.grossProfit), `${margin}% margin`),
      kpi("Net after expenses", lkr(m.month.netProfit), `Expenses ${lkr(m.month.expenses)}`),
      kpi("Live stock", String(live), `${lkr(m.stockValue)} retail · avg ${m.avgDaysInStock} days`),
      kpi("Open leads", String(m.openLeads), `<b>+${m.newLeadsThisWeek}</b> this week · ${Math.round(m.conversionRate * 100)}% win rate`),
      kpi("Receivables", lkr(m.receivables.due), `${m.receivables.invoices} open ${m.receivables.invoices === 1 ? "invoice" : "invoices"}`),
    ].join("");
    lineChart($("[data-chart-sales]"), {
      rows: m.series, x: "month", label: "Monthly revenue and gross profit",
      series: [{ key: "revenue", label: "Revenue", color: seriesColor(1) }, { key: "profit", label: "Profit", color: seriesColor(2) }],
      format: lkr, axisFormat: short,
    });
    $("[data-upcoming]").innerHTML = m.upcoming.length ? m.upcoming.map((a: any) => {
      const d = new Date(a.scheduledAt);
      return `<div class="list-row"><div class="when">${d.toLocaleDateString("en-LK", { weekday: "short" })}<b>${d.getDate()}</b></div><div class="grow"><strong>${esc(a.customerName)} · ${esc(titleCase(a.type))}</strong><span>${d.toLocaleTimeString("en-LK", { hour: "numeric", minute: "2-digit" })} · ${esc(carName(a.vehicle))}</span></div></div>`;
    }).join("") : `<div class="empty">No appointments in the next 7 days.</div>`;
    hbars($("[data-pipeline]"), STAGES.map((s) => ({ label: titleCase(s), value: m.leads[s] ?? 0 })), (n) => String(n), "No leads yet.");
    hbars($("[data-stock]"), ["draft", "pending", "active", "reserved", "sold", "rejected"].map((s) => ({ label: titleCase(s), value: m.inventory[s] ?? 0 })).filter((x) => x.value), (n) => String(n), "No vehicles yet. Add your first car.");
    setCount("leads", m.leads.new ?? 0);
    setCount("appointments", m.upcoming.length);
    setCount("invoices", m.receivables.invoices);
  } catch (e) { fail(e); }
}
const setCount = (id: string, n: number) => { const el = document.querySelector<HTMLElement>(`[data-count="${id}"]`); if (el) el.textContent = n ? String(n) : ""; };

/* ── Vehicle form ─────────────────────────────────────────────────────── */
function vehicleForm(v: any | null, done: () => void) {
  const fields: Field[] = [
    { name: "make", label: "Make", required: true, placeholder: "Toyota" }, { name: "model", label: "Model", required: true, placeholder: "Land Cruiser" },
    { name: "variant", label: "Variant", optional: true, placeholder: "ZX 3.3 D" }, { name: "year", label: "Year", type: "number", required: true, min: 1950, max: new Date().getFullYear() + 1 },
    { name: "type", label: "Vehicle type", type: "select", options: VEHICLE_TYPES.map((t) => [t.id, t.label]) }, { name: "condition", label: "Condition", type: "select", options: CONDITIONS.map((c) => [c, c]) },
    { name: "bodyType", label: "Body", type: "select", options: typeSpec(v?.type).bodies.map((b) => [b, b]) }, { name: "fuel", label: "Fuel", type: "select", options: FUELS.map((f) => [f, f]) },
    { name: "transmission", label: "Transmission", type: "select", options: TRANSMISSIONS.map((t) => [t, t]) }, { name: "engineCc", label: "Engine (cc)", type: "number", min: 0, optional: true, placeholder: "1500" },
    { name: "mileage", label: "Mileage (km)", type: "number", min: 0 },
    { name: "price", label: "Asking price (LKR)", type: "number", required: true, min: 0 }, { name: "costPrice", label: "Landed cost (LKR)", type: "number", min: 0, help: "Private. Used for profit reports." },
    { name: "color", label: "Colour", optional: true }, { name: "location", label: "Location", optional: true },
    { name: "stockNo", label: "Stock no.", optional: true }, { name: "vin", label: "VIN / chassis no.", optional: true },
    { name: "features", label: "Features", type: "textarea", optional: true, placeholder: "Sunroof, 360 camera, Leather seats", help: "Comma separated" },
    { name: "images", label: "Photos", type: "images", optional: true, help: "Buyers skip listings without photos. Drag to reorder - the first is the cover." },
    {
      name: "description", label: "Description", type: "textarea", optional: true,
      ai: async (form) => {
        const g = (n: string) => (form.elements.namedItem(n) as HTMLInputElement).value.trim();
        if (!g("make") || !g("model") || !g("year")) throw new Error("Fill in make, model and year first.");
        const t = typeSpec(g("type"));
        const { text } = await api<{ text: string }>("/ai/describe-vehicle", { body: {
          type: t.one, condition: g("condition"), engineCc: t.engine ? Number(g("engineCc")) || undefined : undefined, make: g("make"), model: g("model"), variant: g("variant") || undefined, year: Number(g("year")), mileage: t.mileage ? Number(g("mileage")) || undefined : undefined,
          fuel: t.fuel ? g("fuel") : undefined, transmission: t.gearbox ? g("transmission") : undefined, bodyType: g("bodyType"), color: g("color") || undefined,
          features: g("features").split(",").map((s) => s.trim()).filter(Boolean),
        } });
        return text;
      },
    },
    { name: "status", label: "Status", type: "select", options: [["draft", "Draft (private)"], ["active", v?.status === "active" ? "Live" : "Submit for review / publish"], ["reserved", "Reserved"]] },
  ];
  if (v?.status === "pending") fields[fields.length - 1].options!.unshift(["pending", "Awaiting review"]);
  if (v?.status === "rejected") fields[fields.length - 1].options!.unshift(["rejected", "Rejected (edit, then submit)"]);
  const dlg = openForm({
    title: v ? `Edit ${carName(v)}` : "Add a vehicle", submit: v ? "Save changes" : "Add vehicle",
    intro: v?.moderationNote ? `<span class="badge warning">Reviewer note</span> ${esc(v.moderationNote)}` : undefined,
    values: v ? { type: "car", condition: "Used", ...v, images: v.images ?? [], features: (v.features ?? []).join(", ") } : { type: "car", condition: "Used", year: new Date().getFullYear(), mileage: 0, status: "draft", costPrice: 0 },
    fields,
    async onSubmit(d) {
      if (typeof d.features === "string") d.features = d.features.split(",").map((s: string) => s.trim()).filter(Boolean);
      if (v && d.status === v.status) delete d.status;
      // Only send specs that apply to this type (the API drops the rest anyway).
      const t = typeSpec(d.type);
      if (!t.fuel) delete d.fuel;
      if (!t.gearbox) delete d.transmission;
      if (!t.mileage) delete d.mileage;
      if (!t.engine) delete d.engineCc;
      const r = await api<{ item: any }>(v ? `/vendor/vehicles/${v.id}` : "/vendor/vehicles", { method: v ? "PATCH" : "POST", body: d });
      toast(r.item.status === "pending" ? "Saved. It's in the review queue." : "Vehicle saved.", "good");
      done();
    },
  });
  // The type decides which body styles exist and which specs apply (no fuel for a bicycle, no km for a boat).
  const form = dlg.querySelector("form")!;
  const el = <T extends HTMLElement>(n: string) => form.elements.namedItem(n) as unknown as T;
  const typeSel = el<HTMLSelectElement>("type"), bodySel = el<HTMLSelectElement>("bodyType");
  const show = (n: string, on: boolean) => { const f = el<HTMLElement>(n).closest<HTMLElement>(".f")!; f.style.display = on ? "" : "none"; };
  const sync = () => {
    const t = typeSpec(typeSel.value), keep = bodySel.value;
    bodySel.innerHTML = t.bodies.map((b) => `<option value="${esc(b)}">${esc(b)}</option>`).join("");
    bodySel.value = (t.bodies as readonly string[]).includes(keep) ? keep : t.bodies[0];
    show("fuel", t.fuel); show("transmission", t.gearbox); show("mileage", t.mileage); show("engineCc", t.engine);
    const [make, model] = EXAMPLES[t.id] ?? EXAMPLES.car;
    el<HTMLInputElement>("make").placeholder = make; el<HTMLInputElement>("model").placeholder = model;
  };
  typeSel.addEventListener("change", sync);
  sync();
}
/** Placeholder make / model per type, so the form reads right for a three wheeler or an excavator. */
const EXAMPLES: Record<string, [string, string]> = {
  car: ["Toyota", "Aqua"], motorbike: ["Honda", "Dio"], "three-wheeler": ["Bajaj", "RE 4S"], van: ["Toyota", "KDH"], bus: ["Ashok Leyland", "Viking"],
  lorry: ["Isuzu", "Elf"], "heavy-duty": ["Komatsu", "PC200"], tractor: ["Kubota", "L4508"], boat: ["Yamaha", "23 ft FRP"], bicycle: ["Giant", "Talon 3"],
};

/* ── Lead form + detail ───────────────────────────────────────────────── */
async function leadForm(l: any | null, done: () => void) {
  const p = await pickers().catch(() => null);
  openForm({
    title: l ? `Edit lead · ${l.name}` : "Add a lead", submit: l ? "Save" : "Add lead",
    values: l ? { ...l, vehicle: l.vehicle?.id ?? l.vehicle } : { source: "walk-in", stage: "new", value: 0 },
    fields: [
      { name: "name", label: "Customer name", required: true }, { name: "phone", label: "Phone", type: "tel", optional: true },
      { name: "email", label: "Email", type: "email", optional: true }, { name: "source", label: "Source", type: "select", options: opts(SOURCES) },
      { name: "vehicle", label: "Interested in", type: "select", options: p?.vehicleOpts ?? [["", "— None —"]], span: 2 },
      { name: "stage", label: "Stage", type: "select", options: opts(STAGES) }, { name: "value", label: "Deal value (LKR)", type: "number", min: 0 },
      { name: "nextFollowUp", label: "Next follow-up", type: "date", optional: true }, { name: "lostReason", label: "Lost reason", optional: true },
      { name: "message", label: "What they asked", type: "textarea", optional: true },
    ],
    async onSubmit(d) {
      if (d.vehicle && !l?.value && !d.value) d.value = p?.vehicles.find((v) => v.id === d.vehicle)?.price ?? 0;
      await api(l ? `/vendor/leads/${l.id}` : "/vendor/leads", { method: l ? "PATCH" : "POST", body: d });
      toast("Lead saved.", "good"); done();
    },
  });
}

async function leadDetail(id: string) {
  const { item: l } = await api<{ item: any }>(`/vendor/leads/${id}`);
  const dlg = showDialog(l.name, `
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:12px">${badge(l.stage)} <span class="badge neutral">${esc(titleCase(l.source))}</span> <small style="color:var(--dim)">Created ${date(l.createdAt)} · updated ${ago(l.updatedAt)}</small></div>
    <div class="grid g-2" style="margin-bottom:14px">
      <div><small style="color:var(--dim)">Phone</small><div>${l.phone ? `<a href="tel:${esc(l.phone)}" style="color:var(--text)">${esc(l.phone)}</a>` : "—"}</div></div>
      <div><small style="color:var(--dim)">Email</small><div>${l.email ? `<a href="mailto:${esc(l.email)}" style="color:var(--text)">${esc(l.email)}</a>` : "—"}</div></div>
      <div><small style="color:var(--dim)">Vehicle</small><div>${esc(l.vehicle ? carName(l.vehicle) : l.vehicleLabel || "—")}</div></div>
      <div><small style="color:var(--dim)">Deal value</small><div>${lkr(l.value)}</div></div>
      <div><small style="color:var(--dim)">Next follow-up</small><div>${date(l.nextFollowUp)}</div></div>
      <label class="f"><span>Move to stage</span><select data-stage>${STAGES.map((s) => `<option value="${s}" ${s === l.stage ? "selected" : ""}>${titleCase(s)}</option>`).join("")}</select></label>
    </div>
    ${l.message ? `<div class="slab" style="padding:12px 14px;margin-bottom:14px"><small style="color:var(--dim)">Message</small><p style="white-space:pre-wrap">${esc(l.message)}</p></div>` : ""}
    <h4 style="font-size:13px;margin-bottom:8px">Notes</h4>
    <div class="list activity">${(l.notes ?? []).slice().reverse().map((n: any) => `<div class="list-row"><div class="grow"><strong style="font-weight:500;white-space:pre-wrap">${esc(n.text)}</strong><span>${esc(n.byName ?? "")}</span></div><time>${ago(n.at)}</time></div>`).join("") || `<div class="empty" style="padding:14px">No notes yet.</div>`}</div>
    <form data-note style="display:flex;gap:8px;margin-top:10px"><input name="text" placeholder="Log a call, a visit, an offer…" style="flex:1;height:38px;padding:0 12px;border-radius:11px;border:1px solid var(--line-2);background:#0c0d11" maxlength="2000"><button class="btn primary" type="submit">Add note</button></form>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:18px;border-top:1px solid var(--line);padding-top:14px">
      <button class="btn sm" data-x="edit">Edit lead</button><button class="btn sm" data-x="drive">Schedule test drive</button><button class="btn sm primary" data-x="sale">Start a sale</button><button class="btn sm danger" data-x="delete">Delete</button>
    </div>`, true);
  const refresh = () => { loadLeads(); loadOverview(); };
  dlg.querySelector<HTMLSelectElement>("[data-stage]")!.addEventListener("change", async (e) => {
    try { await moveStage(l, (e.target as HTMLSelectElement).value); dlg.close(); } catch (err) { fail(err); }
  });
  dlg.querySelector<HTMLFormElement>("[data-note]")!.addEventListener("submit", async (e) => {
    e.preventDefault();
    const input = (e.target as HTMLFormElement).elements.namedItem("text") as HTMLInputElement;
    if (!input.value.trim()) return;
    try { await api(`/vendor/leads/${l.id}/notes`, { body: { text: input.value } }); dlg.close(); refresh(); leadDetail(l.id); } catch (err) { fail(err); }
  });
  dlg.addEventListener("click", async (e) => {
    const x = (e.target as HTMLElement).closest<HTMLElement>("[data-x]")?.dataset.x;
    if (!x) return;
    if (x === "edit") { dlg.close(); leadForm(l, refresh); }
    if (x === "drive") { dlg.close(); apptForm(null, refresh, { customerName: l.name, phone: l.phone, lead: l.id, vehicle: l.vehicle?.id, type: "test_drive" }); }
    if (x === "sale") { dlg.close(); saleForm(null, refresh, { lead: l.id, vehicle: l.vehicle?.id, salePrice: l.vehicle?.price ?? l.value, customer: { name: l.name, phone: l.phone, email: l.email } }); }
    if (x === "delete" && await confirmDialog({ title: "Delete lead?", body: `${esc(l.name)} and all notes will be removed.`, danger: true, confirm: "Delete" })) {
      try { await api(`/vendor/leads/${l.id}`, { method: "DELETE" }); dlg.close(); toast("Lead deleted.", "good"); refresh(); } catch (err) { fail(err); }
    }
  });
}

async function moveStage(l: any, stage: string) {
  const body: any = { stage };
  if (stage === "lost") {
    const reason = await confirmDialog({ title: "Mark as lost", body: "Why was this lead lost? It helps the reports.", reason: { label: "Reason", required: true }, confirm: "Mark lost" });
    if (reason === null) { loadLeads(); return; }
    body.lostReason = reason;
  }
  await api(`/vendor/leads/${l.id}`, { method: "PATCH", body });
  toast(`Moved to ${titleCase(stage)}.`, "good");
  loadLeads(); loadOverview();
}

/* ── Kanban ───────────────────────────────────────────────────────────── */
let leadCache: any[] = [];
async function loadLeads() {
  const board = $("[data-board]");
  try {
    const r = await api<{ items: any[] }>("/vendor/leads?limit=100");
    leadCache = r.items;
  } catch (e) { board.innerHTML = `<div class="empty">${esc((e as Error).message)}</div>`; return; }
  board.innerHTML = `<div class="board">${STAGES.map((s) => {
    const items = leadCache.filter((l) => l.stage === s);
    return `<div class="lane" data-stage="${s}" style="--lane:${STAGE_COLOR[s]}"><div class="lane-head"><span class="dot"></span>${titleCase(s)}<span class="n">${items.length}</span></div>
      <div class="lane-body">${items.map((l) => {
        const idle = (Date.now() - new Date(l.updatedAt).getTime()) / 864e5;
        return `<div class="lead-card" draggable="true" data-id="${l.id}" tabindex="0" role="button" aria-label="${esc(l.name)}, ${titleCase(s)}"><strong>${esc(l.name)}</strong><div class="meta">${esc(l.vehicle ? carName(l.vehicle) : l.vehicleLabel || titleCase(l.source))}</div>
          <div class="foot"><span>${l.value ? lkr(l.value) : ""}</span>${!["won", "lost"].includes(s) && idle > 3 ? `<span class="stale">Idle ${Math.floor(idle)}d</span>` : `<span>${ago(l.updatedAt)}</span>`}</div></div>`;
      }).join("") || ""}</div></div>`;
  }).join("")}</div>`;
  board.querySelectorAll<HTMLElement>(".lead-card").forEach((c) => {
    c.addEventListener("click", () => leadDetail(c.dataset.id!));
    c.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); leadDetail(c.dataset.id!); } });
    c.addEventListener("dragstart", (e) => { e.dataTransfer!.setData("text/plain", c.dataset.id!); c.classList.add("dragging"); });
    c.addEventListener("dragend", () => c.classList.remove("dragging"));
  });
  board.querySelectorAll<HTMLElement>(".lane").forEach((lane) => {
    lane.addEventListener("dragover", (e) => { e.preventDefault(); lane.classList.add("over"); });
    lane.addEventListener("dragleave", () => lane.classList.remove("over"));
    lane.addEventListener("drop", async (e) => {
      e.preventDefault(); lane.classList.remove("over");
      const l = leadCache.find((x) => x.id === e.dataTransfer!.getData("text/plain"));
      if (l && l.stage !== lane.dataset.stage) { try { await moveStage(l, lane.dataset.stage!); } catch (err) { fail(err); loadLeads(); } }
    });
  });
}

/* ── Appointment, sale, expense, invoice forms ────────────────────────── */
async function apptForm(a: any | null, done: () => void, preset: any = {}) {
  const p = await pickers().catch(() => null);
  openForm({
    title: a ? "Edit appointment" : "Book an appointment", submit: a ? "Save" : "Book",
    values: a ? { ...a, vehicle: a.vehicle?.id ?? a.vehicle } : { type: "test_drive", durationMin: 45, ...preset },
    fields: [
      { name: "customerName", label: "Customer", required: true }, { name: "phone", label: "Phone", type: "tel", optional: true },
      { name: "type", label: "Type", type: "select", options: opts(["test_drive", "viewing", "delivery", "service"]) },
      { name: "scheduledAt", label: "Date and time", type: "datetime-local", required: true },
      { name: "vehicle", label: "Vehicle", type: "select", options: p?.vehicleOpts ?? [["", "— None —"]], span: 2 },
      { name: "lead", label: "Lead", type: "select", options: p?.leadOpts ?? [["", "— None —"]] }, { name: "durationMin", label: "Duration (minutes)", type: "number", min: 15, max: 480 },
      ...(a ? [{ name: "status", label: "Status", type: "select", options: opts(["scheduled", "completed", "cancelled", "no_show"]) } as Field] : []),
      { name: "notes", label: "Notes", type: "textarea", optional: true },
    ],
    async onSubmit(d) { await api(a ? `/vendor/appointments/${a.id}` : "/vendor/appointments", { method: a ? "PATCH" : "POST", body: d }); toast("Appointment saved.", "good"); done(); },
  });
}

async function saleForm(s: any | null, done: () => void, preset: any = {}) {
  const p = await pickers().catch(() => null);
  const vehicleOpts = p?.vehicleOpts.filter(([id]) => id) ?? [];
  if (!s && !vehicleOpts.length) { toast("Add a vehicle to your inventory first.", "bad"); return; }
  openForm({
    title: s ? `Edit ${s.number}` : "New sale", submit: s ? "Save draft" : "Create draft sale",
    intro: "Drafts don't touch your stock. Confirming reserves the car and sets the platform commission.",
    values: s ? { ...s } : { discount: 0, tradeIn: { value: 0 }, financing: { amount: 0 }, ...preset },
    fields: [
      ...(s ? [] : [{ name: "vehicle", label: "Vehicle", type: "select", options: vehicleOpts, required: true, span: 2 } as Field,
        { name: "lead", label: "From lead", type: "select", options: p?.leadOpts ?? [["", "— None —"]], span: 2 } as Field]),
      { name: "customer.name", label: "Buyer name", required: true }, { name: "customer.phone", label: "Buyer phone", type: "tel", optional: true },
      { name: "customer.email", label: "Buyer email", type: "email", optional: true }, { name: "customer.nic", label: "NIC", optional: true },
      { name: "customer.address", label: "Address", optional: true, span: 2 },
      { name: "salePrice", label: "Sale price (LKR)", type: "number", required: true, min: 0 }, { name: "discount", label: "Discount (LKR)", type: "number", min: 0 },
      { name: "tradeIn.description", label: "Trade-in", optional: true, placeholder: "2015 Vitz, 82,000 km" }, { name: "tradeIn.value", label: "Trade-in value (LKR)", type: "number", min: 0 },
      { name: "financing.provider", label: "Finance / lease company", optional: true }, { name: "financing.amount", label: "Financed amount (LKR)", type: "number", min: 0 },
      { name: "notes", label: "Notes", type: "textarea", optional: true },
    ],
    async onSubmit(d) {
      if (!s && d.vehicle && !d.salePrice) d.salePrice = p?.vehicles.find((v) => v.id === d.vehicle)?.price;
      await api(s ? `/vendor/sales/${s.id}` : "/vendor/sales", { method: s ? "PATCH" : "POST", body: d });
      toast("Sale saved as draft.", "good"); done();
    },
  });
}

async function expenseForm(x: any | null, done: () => void) {
  const p = await pickers().catch(() => null);
  openForm({
    title: x ? "Edit expense" : "Record an expense", values: x ? { ...x, vehicle: x.vehicle?.id ?? x.vehicle } : { category: "reconditioning", date: new Date().toISOString() },
    fields: [
      { name: "category", label: "Category", type: "select", options: opts(EXP_CATS) }, { name: "amount", label: "Amount (LKR)", type: "number", required: true, min: 0 },
      { name: "date", label: "Date", type: "date", required: true }, { name: "vehicle", label: "Vehicle (optional)", type: "select", options: p?.vehicleOpts ?? [["", "— None —"]] },
      { name: "description", label: "Description", optional: true, span: 2 },
    ],
    async onSubmit(d) { await api(x ? `/vendor/expenses/${x.id}` : "/vendor/expenses", { method: x ? "PATCH" : "POST", body: d }); toast("Expense saved.", "good"); done(); },
  });
}

function manualInvoice(done: () => void) {
  const line = (n: number): Field[] => [
    { name: `l${n}d`, label: `Line ${n}`, required: n === 1, optional: n > 1, placeholder: n === 1 ? "Service package" : "" },
    { name: `l${n}p`, label: "Amount (LKR)", type: "number", required: n === 1, min: 0 },
  ];
  openForm({
    title: "New invoice", submit: "Issue invoice", values: { taxRate: 0 },
    fields: [
      { name: "customer.name", label: "Customer", required: true }, { name: "customer.phone", label: "Phone", type: "tel", optional: true },
      { name: "customer.email", label: "Email", type: "email", optional: true }, { name: "customer.address", label: "Address", optional: true },
      ...line(1), ...line(2), ...line(3),
      { name: "taxRate", label: "Tax (%)", type: "number", min: 0, max: 50 }, { name: "dueDate", label: "Due date", type: "date", optional: true },
      { name: "notes", label: "Notes", type: "textarea", optional: true },
    ],
    async onSubmit(d) {
      const items = [1, 2, 3].filter((n) => d[`l${n}d`] && d[`l${n}p`] != null).map((n) => ({ description: d[`l${n}d`], qty: 1, unitPrice: d[`l${n}p`] }));
      await api("/vendor/invoices", { body: { customer: d.customer, items, taxRate: (d.taxRate ?? 0) / 100, dueDate: d.dueDate, notes: d.notes } });
      toast("Invoice issued.", "good"); done();
    },
  });
}

async function viewInvoice(id: string) {
  const { item: i, vendor: v } = await api<{ item: any; vendor: any }>(`/vendor/invoices/${id}`);
  const dlg = showDialog(i.number, `
    <div class="invoice-doc">
      <div style="display:flex;justify-content:space-between;gap:20px;flex-wrap:wrap">
        <div><h2>${esc(v?.name ?? "")}</h2><div style="color:#555">${[v?.address, v?.city, v?.phone, v?.email].filter(Boolean).map(esc).join("<br>")}${v?.registrationNo ? `<br>Reg. ${esc(v.registrationNo)}` : ""}</div></div>
        <div style="text-align:right"><h2>INVOICE</h2><div>${esc(i.number)}</div><div>Issued ${date(i.issuedAt)}</div>${i.dueDate ? `<div>Due ${date(i.dueDate)}</div>` : ""}<div style="margin-top:6px"><b>${esc(titleCase(i.status)).toUpperCase()}</b></div></div>
      </div>
      <div style="margin-top:18px"><b>Bill to</b><br>${[i.customer?.name, i.customer?.address, i.customer?.phone, i.customer?.email].filter(Boolean).map(esc).join("<br>")}</div>
      <table><thead><tr><th>Description</th><th class="num">Qty</th><th class="num">Unit price</th><th class="num">Amount</th></tr></thead>
        <tbody>${i.items.map((x: any) => `<tr><td>${esc(x.description)}</td><td class="num">${x.qty}</td><td class="num">${lkr(x.unitPrice)}</td><td class="num">${lkr(x.qty * x.unitPrice)}</td></tr>`).join("")}</tbody></table>
      <div class="tot"><div>Subtotal ${lkr(i.subtotal)}</div>${i.tax ? `<div>Tax (${(i.taxRate * 100).toFixed(1)}%) ${lkr(i.tax)}</div>` : ""}<div><b>Total ${lkr(i.total)}</b></div><div>Paid ${lkr(i.paid)}</div><div><b>Balance ${lkr(i.total - i.paid)}</b></div></div>
      ${i.payments?.length ? `<p style="margin-top:14px;color:#555">Payments: ${i.payments.map((p: any) => `${date(p.at)} · ${titleCase(p.method)} · ${lkr(p.amount)}${p.reference ? ` (${esc(p.reference)})` : ""}`).join("; ")}</p>` : ""}
      ${i.notes ? `<p style="margin-top:10px;color:#555">${esc(i.notes)}</p>` : ""}
    </div>
    <div style="display:flex;justify-content:flex-end;margin-top:14px"><button class="btn primary" data-print>Print / save PDF</button></div>`, true);
  dlg.querySelector("[data-print]")!.addEventListener("click", () => print());
}

/* ── Tables ───────────────────────────────────────────────────────────── */
function mountTables() {
  const vehicles = table<any>($("[data-table-vehicles]"), {
    path: "/vendor/vehicles", empty: "Add your first vehicle to start selling.", searchPlaceholder: "Make, model, stock no., VIN",
    statuses: opts(["draft", "pending", "active", "reserved", "sold", "rejected"]),
    toolbar: `<button class="btn sm primary" data-new-vehicle>+ Add vehicle</button>`,
    columns: [
      { label: "", render: (v) => v.images?.[0] ? `<img class="thumb" src="${esc(photoAt(v.images[0], 120))}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<span class="thumb"></span>` },
      { label: "Vehicle", cls: "primary-cell", render: (v) => `<strong>${esc(carName(v))}</strong><span>${esc([typeSpec(v.type).one, v.variant, ...specLine(v, { condition: false }).filter((x) => !x.endsWith(" km")), v.stockNo && `#${v.stockNo}`].filter(Boolean).join(" · "))}</span>` },
      { label: "Status", render: (v) => badge(v.status) + (v.moderationNote && v.status === "rejected" ? `<br><small style="color:var(--dim)">${esc(v.moderationNote)}</small>` : "") },
      { label: "Price", cls: "num", render: (v) => lkr(v.price) },
      { label: "Margin", cls: "num", render: (v) => (v.costPrice ? lkr(v.price - v.costPrice) : "—") },
      { label: "Days", cls: "num", render: (v) => (v.listedAt && v.status !== "sold" ? String(Math.floor((Date.now() - new Date(v.listedAt).getTime()) / 864e5)) : "—") },
      { label: "Views", cls: "num", render: (v) => String(v.views ?? 0) },
    ],
    actions: (v) => v.status === "sold" ? `<span class="badge good">Sold ${date(v.soldAt)}</span>`
      : [["draft", "rejected"].includes(v.status) && act("submit", "Submit"), v.status === "active" && act("reserve", "Reserve"), v.status === "reserved" && act("release", "Release"), act("edit", "Edit"), act("delete", "Delete", "danger")].filter(Boolean).join(""),
    async onAction(a, v, reload) {
      const done = () => { reload(); loadOverview(); };
      try {
        if (a === "edit") return vehicleForm(v, done);
        if (a === "submit") { const r = await api<{ item: any }>(`/vendor/vehicles/${v.id}`, { method: "PATCH", body: { status: "active" } }); toast(r.item.status === "active" ? "Listing is live." : "Submitted for review.", "good"); }
        if (a === "reserve") { await api(`/vendor/vehicles/${v.id}`, { method: "PATCH", body: { status: "reserved" } }); toast("Marked reserved.", "good"); }
        if (a === "release") { await api(`/vendor/vehicles/${v.id}`, { method: "PATCH", body: { status: "active" } }); toast("Back on sale.", "good"); }
        if (a === "delete") {
          if (!(await confirmDialog({ title: "Delete vehicle?", body: `${esc(carName(v))} will be removed from your inventory and the marketplace.`, danger: true, confirm: "Delete" }))) return;
          await api(`/vendor/vehicles/${v.id}`, { method: "DELETE" }); toast("Vehicle deleted.", "good");
        }
        done();
      } catch (e) { fail(e); }
    },
  });

  const leads = table<any>($("[data-table-leads]"), {
    path: "/vendor/leads", empty: "Leads from the website, showroom and walk-ins appear here.", searchPlaceholder: "Name, phone, email, vehicle",
    statuses: opts(STAGES),
    columns: [
      { label: "Customer", cls: "primary-cell", render: (l) => `<strong>${esc(l.name)}</strong><span>${esc([l.phone, l.email].filter(Boolean).join(" · "))}</span>` },
      { label: "Vehicle", render: (l) => esc(l.vehicle ? carName(l.vehicle) : l.vehicleLabel || "—") },
      { label: "Source", render: (l) => esc(titleCase(l.source)) },
      { label: "Stage", render: (l) => badge(l.stage) },
      { label: "Value", cls: "num", render: (l) => (l.value ? lkr(l.value) : "—") },
      { label: "Updated", render: (l) => ago(l.updatedAt) },
    ],
    actions: () => act("open", "Open"),
    onAction: (_a, l) => leadDetail(l.id),
  });

  const appts = table<any>($("[data-table-appts]"), {
    path: "/vendor/appointments", empty: "Book a test drive from a lead, or add one here.", searchPlaceholder: "Customer or phone",
    statuses: opts(["scheduled", "completed", "cancelled", "no_show"]),
    toolbar: `<button class="btn sm primary" data-new-appt>+ Book</button>`,
    columns: [
      { label: "When", render: (a) => `<strong>${dateTime(a.scheduledAt)}</strong><br><small style="color:var(--dim)">${a.durationMin} min</small>` },
      { label: "Customer", cls: "primary-cell", render: (a) => `<strong>${esc(a.customerName)}</strong><span>${esc(a.phone ?? "")}</span>` },
      { label: "Type", render: (a) => esc(titleCase(a.type)) },
      { label: "Vehicle", render: (a) => esc(carName(a.vehicle)) },
      { label: "Status", render: (a) => badge(a.status) },
    ],
    actions: (a) => [a.status === "scheduled" && act("completed", "Done"), a.status === "scheduled" && act("no_show", "No-show"), a.status === "scheduled" && act("cancelled", "Cancel"), act("edit", "Edit")].filter(Boolean).join(""),
    async onAction(x, a, reload) {
      if (x === "edit") return apptForm(a, () => { reload(); loadOverview(); });
      try { await api(`/vendor/appointments/${a.id}`, { method: "PATCH", body: { status: x } }); toast(`Marked ${titleCase(x).toLowerCase()}.`, "good"); reload(); loadOverview(); } catch (e) { fail(e); }
    },
  });
  $("[data-table-appts]").addEventListener("click", (e) => { if ((e.target as HTMLElement).closest("[data-new-appt]")) apptForm(null, () => { appts.reload(); loadOverview(); }); });

  const sales = table<any>($("[data-table-sales]"), {
    path: "/vendor/sales", empty: "Start a sale from a lead or here.", searchPlaceholder: "Sale no., buyer name or phone",
    statuses: opts(["draft", "confirmed", "delivered", "cancelled"]),
    toolbar: `<button class="btn sm primary" data-new-sale>+ New sale</button>`,
    columns: [
      { label: "Sale", cls: "primary-cell", render: (s) => `<strong>${esc(s.number)}</strong><span>${date(s.createdAt)}</span>` },
      { label: "Buyer", cls: "primary-cell", render: (s) => `<strong>${esc(s.customer?.name)}</strong><span>${esc(s.customer?.phone ?? "")}</span>` },
      { label: "Vehicle", render: (s) => esc(carName(s.vehicle)) },
      { label: "Net price", cls: "num", render: (s) => lkr(s.salePrice - (s.discount ?? 0)) },
      { label: "Profit", cls: "num", render: (s) => lkr(s.salePrice - (s.discount ?? 0) - (s.costAtSale ?? 0)) },
      { label: "Commission", cls: "num", render: (s) => (s.commission ? lkr(s.commission) : "—") },
      { label: "Status", render: (s) => badge(s.status) },
    ],
    actions: (s) => [
      s.status === "draft" && act("confirm", "Confirm", "primary"), s.status === "draft" && act("edit", "Edit"),
      s.status === "confirmed" && act("deliver", "Delivered"), ["confirmed", "delivered"].includes(s.status) && act("invoice", "Invoice"),
      s.status !== "cancelled" && s.status !== "draft" && act("cancel", "Cancel", "danger"), s.status === "draft" && act("delete", "Delete", "danger"),
    ].filter(Boolean).join(""),
    async onAction(a, s, reload) {
      const done = () => { reload(); vehicles.reload(); loadOverview(); loadLeads(); };
      try {
        if (a === "edit") return saleForm(s, done);
        if (a === "invoice") return openForm({
          title: `Invoice ${s.number}`, submit: "Issue invoice", values: { taxRate: 0 },
          intro: `Bills ${esc(s.customer?.name)} for ${esc(carName(s.vehicle))}, less any discount and trade-in.`,
          fields: [{ name: "taxRate", label: "Tax (%)", type: "number", min: 0, max: 50 }, { name: "dueDate", label: "Due date", type: "date", optional: true }, { name: "notes", label: "Notes", type: "textarea", optional: true }],
          async onSubmit(d) { await api("/vendor/invoices", { body: { sale: s.id, taxRate: (d.taxRate ?? 0) / 100, dueDate: d.dueDate, notes: d.notes } }); toast("Invoice issued.", "good"); invoices.reload(); loadOverview(); },
        });
        if (a === "confirm" && await confirmDialog({ title: `Confirm ${s.number}?`, body: "The car is reserved, the lead is marked won and the platform commission is calculated." })) {
          await api(`/vendor/sales/${s.id}/confirm`, { method: "POST" }); toast("Sale confirmed.", "good");
        }
        if (a === "deliver" && await confirmDialog({ title: "Mark delivered?", body: "The car is marked sold and leaves your live stock." })) {
          await api(`/vendor/sales/${s.id}/deliver`, { method: "POST" }); toast("Delivered. Congratulations!", "good");
        }
        if (a === "cancel" && await confirmDialog({ title: `Cancel ${s.number}?`, body: "The car goes back on sale and unpaid invoices are voided.", danger: true, confirm: "Cancel sale" })) {
          await api(`/vendor/sales/${s.id}/cancel`, { method: "POST" }); toast("Sale cancelled.", "good"); invoices.reload();
        }
        if (a === "delete" && await confirmDialog({ title: "Delete draft?", body: "This draft sale will be removed.", danger: true, confirm: "Delete" })) {
          await api(`/vendor/sales/${s.id}`, { method: "DELETE" }); toast("Draft deleted.", "good");
        }
        done();
      } catch (e) { fail(e); }
    },
  });
  $("[data-table-sales]").addEventListener("click", (e) => { if ((e.target as HTMLElement).closest("[data-new-sale]")) saleForm(null, () => sales.reload()); });

  const invoices = table<any>($("[data-table-invoices]"), {
    path: "/vendor/invoices", empty: "Issue an invoice from a confirmed sale, or create one manually.", searchPlaceholder: "Invoice no. or customer",
    statuses: opts(["unpaid", "partial", "paid", "void"]),
    toolbar: `<button class="btn sm primary" data-new-invoice>+ Manual invoice</button>`,
    columns: [
      { label: "Invoice", cls: "primary-cell", render: (i) => `<strong>${esc(i.number)}</strong><span>${date(i.issuedAt)}${i.dueDate ? ` · due ${date(i.dueDate)}` : ""}</span>` },
      { label: "Customer", render: (i) => esc(i.customer?.name ?? "—") },
      { label: "Total", cls: "num", render: (i) => lkr(i.total) },
      { label: "Balance", cls: "num", render: (i) => (i.status === "void" ? "—" : lkr(i.total - i.paid)) },
      { label: "Status", render: (i) => badge(i.status) + (i.dueDate && ["unpaid", "partial"].includes(i.status) && new Date(i.dueDate) < new Date() ? ` <span class="badge critical">Overdue</span>` : "") },
    ],
    actions: (i) => [act("view", "View"), ["unpaid", "partial"].includes(i.status) && act("pay", "Record payment", "primary"), i.status === "unpaid" && act("void", "Void", "danger")].filter(Boolean).join(""),
    async onAction(a, i, reload) {
      try {
        if (a === "view") return viewInvoice(i.id);
        if (a === "pay") return openForm({
          title: `Payment on ${i.number}`, submit: "Record payment", values: { amount: i.total - i.paid, method: "bank_transfer", at: new Date().toISOString() },
          intro: `Balance due: <b>${lkr(i.total - i.paid)}</b>`,
          fields: [{ name: "amount", label: "Amount (LKR)", type: "number", required: true, min: 1 }, { name: "method", label: "Method", type: "select", options: opts(["bank_transfer", "cash", "card", "cheque", "lease", "other"]) },
            { name: "reference", label: "Reference", optional: true }, { name: "at", label: "Date", type: "date" }],
          async onSubmit(d) { await api(`/vendor/invoices/${i.id}/payments`, { body: d }); toast("Payment recorded.", "good"); reload(); loadOverview(); },
        });
        if (a === "void" && await confirmDialog({ title: `Void ${i.number}?`, body: "Voided invoices stay on record but no longer count as receivable.", danger: true, confirm: "Void invoice" })) {
          await api(`/vendor/invoices/${i.id}/void`, { method: "POST" }); toast("Invoice voided.", "good"); reload(); loadOverview();
        }
      } catch (e) { fail(e); }
    },
  });
  $("[data-table-invoices]").addEventListener("click", (e) => { if ((e.target as HTMLElement).closest("[data-new-invoice]")) manualInvoice(() => { invoices.reload(); loadOverview(); }); });

  const expenses = table<any>($("[data-table-expenses]"), {
    path: "/vendor/expenses", empty: "Record reconditioning, transport, rent and other costs.", searchPlaceholder: "Description",
    statuses: opts(EXP_CATS),
    toolbar: `<button class="btn sm primary" data-new-expense>+ Add expense</button>`,
    columns: [
      { label: "Date", render: (x) => date(x.date) },
      { label: "Category", render: (x) => `<span class="badge neutral">${esc(titleCase(x.category))}</span>` },
      { label: "Description", render: (x) => esc(x.description ?? "—") },
      { label: "Vehicle", render: (x) => esc(carName(x.vehicle)) },
      { label: "Amount", cls: "num", render: (x) => lkr(x.amount) },
    ],
    actions: () => act("edit", "Edit") + act("delete", "Delete", "danger"),
    async onAction(a, x, reload) {
      if (a === "edit") return expenseForm(x, () => { reload(); loadOverview(); });
      if (a === "delete" && await confirmDialog({ title: "Delete expense?", body: `${lkr(x.amount)} · ${esc(titleCase(x.category))}`, danger: true, confirm: "Delete" })) {
        try { await api(`/vendor/expenses/${x.id}`, { method: "DELETE" }); toast("Expense deleted.", "good"); reload(); loadOverview(); } catch (e) { fail(e); }
      }
    },
  });
  $("[data-table-expenses]").addEventListener("click", (e) => { if ((e.target as HTMLElement).closest("[data-new-expense]")) expenseForm(null, () => { expenses.reload(); loadOverview(); }); });

  return { vehicles, leads, appts, sales, invoices, expenses };
}

/* ── Reports ──────────────────────────────────────────────────────────── */
async function loadReports(months: number) {
  try {
    const r = await api<any>(`/vendor/reports?months=${months}`);
    const rev = r.series.reduce((s: number, x: any) => s + x.revenue, 0);
    const profit = r.series.reduce((s: number, x: any) => s + x.profit, 0);
    const units = r.series.reduce((s: number, x: any) => s + x.units, 0);
    const commission = r.series.reduce((s: number, x: any) => s + x.commission, 0);
    const exp = r.expenseByCategory.reduce((s: number, x: any) => s + x.total, 0);
    $("[data-report-kpis]").innerHTML = [
      kpi(`Revenue · ${months} months`, lkr(rev), `${units} cars`, true), kpi("Gross profit", lkr(profit), rev ? `${Math.round((profit / rev) * 100)}% margin` : ""),
      kpi("Expenses", lkr(exp)), kpi("Net profit", lkr(profit - exp - commission), `after ${lkr(commission)} commission`),
      kpi("Avg. profit per car", lkr(units ? profit / units : 0)), kpi("Lead win rate", `${Math.round(r.conversionRate * 100)}%`, `avg ${r.avgDaysInStock} days in stock`),
    ].join("");
    hbars($("[data-by-make]"), r.byMake.map((x: any) => ({ label: x._id ?? "Other", value: x.revenue, note: `${x.units} sold` })), lkr, "No sales in this period.");
    hbars($("[data-profit-make]"), r.byMake.map((x: any) => ({ label: x._id ?? "Other", value: Math.max(0, x.profit), display: lkr(x.profit), note: `${x.units} sold` })).sort((a: any, b: any) => b.value - a.value), lkr, "No sales in this period.");
    hbars($("[data-by-cat]"), r.expenseByCategory.map((x: any) => ({ label: titleCase(x._id), value: x.total })), lkr, "No expenses in this period.");
    hbars($("[data-sources]"), r.leadSources.map((x: any) => ({ label: titleCase(x._id), value: x.n, note: `${x.won} won` })), (n) => String(n), "No leads in this period.");
  } catch (e) { fail(e); }
}
document.querySelectorAll<HTMLButtonElement>("[data-report-range] .chip").forEach((b) => b.addEventListener("click", () => {
  document.querySelectorAll("[data-report-range] .chip").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
  loadReports(Number(b.dataset.m));
}));
