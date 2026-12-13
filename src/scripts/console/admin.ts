import { act, ago, api, badge, confirmDialog, date, dateTime, esc, fail, initShell, kpi, lkr, openForm, requireRole, short, table, titleCase, toast } from "./core";
import { hbars, lineChart, seriesColor } from "./charts";
import { photoAt } from "../../lib/photo";
import { mountAgent } from "./agent";
import type { ApiUser } from "../../lib/api";
import { listingTag, specLine } from "../../lib/vehicle-types";

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;
const carName = (v: any) => (v ? `${v.year ?? ""} ${v.make ?? ""} ${v.model ?? ""}`.trim() : "—");
const opts = (xs: readonly string[]): [string, string][] => xs.map((x) => [x, titleCase(x)]);
const setCount = (id: string, n: number) => { const el = document.querySelector<HTMLElement>(`[data-count="${id}"]`); if (el) el.textContent = n ? String(n) : ""; };

requireRole("admin").then((me) => {
  initShell();
  const t = mountTables(me);
  const refreshAll = () => { loadOverview(); loadApprovals(t); t.vendors.reload(); t.vehicles.reload(); t.leads.reload(); };
  loadOverview();
  loadApprovals(t);
  loadSettings();
  mountAgent($("[data-agent]"), ["What's waiting in the approval queue, and what do you recommend?", "Which dealers sold the most this quarter?", "Route this week's house leads to the best-fit dealers", "Any listings that look mispriced?"], refreshAll);
}).catch((e) => { if ((e as Error)?.message !== "redirect") console.error(e); });

/* ── Overview ─────────────────────────────────────────────────────────── */
async function loadOverview() {
  try {
    const m = await api<any>("/admin/overview");
    const cur = m.series[m.series.length - 1] ?? { revenue: 0, commission: 0, units: 0 };
    const dealers = Object.values(m.vendors as Record<string, number>).reduce((a, b) => a + b, 0);
    const users = Object.values(m.users as Record<string, number>).reduce((a, b) => a + b, 0);
    const queue = m.queues.vendors + m.queues.listings;
    $("[data-kpis]").innerHTML = [
      kpi("GMV this month", lkr(cur.revenue), `${cur.units} cars · all-time ${lkr(m.totals.gmv)}`, true),
      kpi("Commission this month", lkr(cur.commission), `all-time ${lkr(m.totals.commission)}`),
      kpi("Awaiting approval", String(queue), `${m.queues.vendors} dealers · ${m.queues.listings} listings`),
      kpi("Live listings", String(m.vehicles.active ?? 0), `${m.vehicles.sold ?? 0} sold to date`),
      kpi("Dealers", String(m.vendors.approved ?? 0), `${dealers} registered`),
      kpi("Users", String(users), `${m.users.customer ?? 0} buyers · ${m.users.vendor ?? 0} dealers`),
      kpi("New house leads", String(m.houseNewLeads), "need routing"),
      kpi("AI actions pending", String(m.queues.agentActions), "awaiting your approval"),
    ].join("");
    lineChart($("[data-chart-gmv]"), {
      rows: m.series, x: "month", label: "Monthly GMV and commission",
      series: [{ key: "revenue", label: "GMV", color: seriesColor(1) }, { key: "commission", label: "Commission", color: seriesColor(2) }],
      format: lkr, axisFormat: short,
    });
    hbars($("[data-top]"), m.topVendors.map((v: any) => ({ label: v.name ?? "—", value: v.gmv, note: `${v.units} sold` })), short, "No sales in the last 3 months.");
    hbars($("[data-listing-mix]"), ["active", "pending", "reserved", "sold", "draft", "rejected"].map((s) => ({ label: titleCase(s), value: m.vehicles[s] ?? 0 })).filter((x) => x.value), String, "No listings yet.");
    $("[data-recent]").innerHTML = m.recent.length ? m.recent.map((a: any) => `<div class="list-row"><div class="grow"><strong style="font-weight:600">${esc(a.summary ?? a.action)}</strong><span>${esc(a.actorName ?? "System")} · ${esc(a.action)}</span></div><time>${ago(a.createdAt)}</time></div>`).join("") : `<div class="empty">No activity yet.</div>`;
    setCount("approvals", queue);
    setCount("leads", m.houseNewLeads);
  } catch (e) { fail(e); }
}

/* ── Approvals ────────────────────────────────────────────────────────── */
async function loadApprovals(t: ReturnType<typeof mountTables>) {
  const [vs, ls] = await Promise.all([api<any>("/admin/vendors?status=pending&limit=50"), api<any>("/admin/vehicles?status=pending&limit=50")]).catch((e) => { fail(e); return [null, null]; });
  if (!vs || !ls) return;
  $("[data-q-vendors]").textContent = `${vs.total} waiting`;
  $("[data-q-listings]").textContent = `${ls.total} waiting`;
  $("[data-approve-vendors]").innerHTML = vs.items.length ? vs.items.map((v: any) => `<div class="approve-card" data-id="${v.id}">
      <h4>${esc(v.name)}</h4><p>${esc([v.city, v.registrationNo && `Reg. ${v.registrationNo}`].filter(Boolean).join(" · ") || "No details yet")}</p>
      <p>Owner: ${esc(v.owner?.name ?? "—")} · ${esc(v.owner?.email ?? "")}${v.owner?.phone ? ` · ${esc(v.owner.phone)}` : ""}</p>
      ${v.description ? `<p>${esc(v.description.slice(0, 180))}</p>` : ""}<small style="color:var(--dim)">Applied ${ago(v.createdAt)}</small>
      <div class="row"><button class="btn sm primary" data-v="approved">Approve</button><button class="btn sm danger" data-v="rejected">Reject</button></div></div>`).join("")
    : `<div class="empty">No dealerships waiting.</div>`;
  $("[data-approve-listings]").innerHTML = ls.items.length ? ls.items.map((v: any) => `<div class="approve-card" data-id="${v.id}">
      ${v.images?.[0] ? `<img src="${esc(photoAt(v.images[0], 500))}" alt="" loading="lazy" referrerpolicy="no-referrer" style="width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:10px;background:#1b1d24">` : ""}
      <h4>${esc(carName(v))} ${v.variant ? `<small style="color:var(--dim)">${esc(v.variant)}</small>` : ""}</h4>
      <p><b style="color:var(--text)">${lkr(v.price)}</b> · ${esc([listingTag(v), ...specLine(v)].join(" · "))}</p>
      <p>${esc(v.vendor?.name ?? "—")} ${v.vendor?.status !== "approved" ? badge(v.vendor?.status) : ""}</p>
      ${v.description ? `<p>${esc(v.description.slice(0, 200))}${v.description.length > 200 ? "…" : ""}</p>` : `<p style="color:var(--warning)">No description.</p>`}
      <div class="row"><button class="btn sm primary" data-l="approve">Approve</button><button class="btn sm danger" data-l="reject">Reject</button></div></div>`).join("")
    : `<div class="empty">No listings waiting.</div>`;

  const after = () => { loadApprovals(t); loadOverview(); t.vendors.reload(); t.vehicles.reload(); };
  $("[data-approve-vendors]").onclick = async (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-v]");
    if (!b) return;
    const id = b.closest<HTMLElement>(".approve-card")!.dataset.id!;
    await vendorStatus(id, b.dataset.v!, after);
  };
  $("[data-approve-listings]").onclick = async (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-l]");
    if (!b) return;
    await moderate(b.closest<HTMLElement>(".approve-card")!.dataset.id!, b.dataset.l!, after);
  };
}

async function vendorStatus(id: string, status: string, done: () => void) {
  const needsReason = status === "rejected" || status === "suspended";
  const r = await confirmDialog({
    title: `${titleCase(status === "approved" ? "approve" : status === "rejected" ? "reject" : status === "suspended" ? "suspend" : status)} dealership?`,
    body: status === "approved" ? "The dealer gets full access to inventory, CRM, sales and invoicing." : status === "suspended" ? "Their live listings come off the marketplace immediately." : "The dealer will see your reason.",
    reason: needsReason ? { label: "Reason (shown to the dealer)", required: true } : undefined, danger: needsReason, confirm: titleCase(status === "approved" ? "approve" : status === "rejected" ? "reject" : status === "suspended" ? "suspend" : "save"),
  });
  if (r === null || (needsReason && !r)) return;
  try {
    await api(`/admin/vendors/${id}`, { method: "PATCH", body: { status, ...(needsReason && { statusReason: r }) } });
    toast(`Dealership ${status}.`, "good"); done();
  } catch (e) { fail(e); }
}

async function moderate(id: string, decision: string, done: () => void) {
  const r = await confirmDialog({
    title: decision === "approve" ? "Publish listing?" : decision === "reject" ? "Reject listing?" : "Unpublish listing?",
    body: decision === "approve" ? "It goes live on the marketplace right away." : "The dealer sees your note and can fix and resubmit.",
    reason: decision === "approve" ? undefined : { label: "Note to the dealer", required: true }, danger: decision !== "approve", confirm: titleCase(decision),
  });
  if (r === null || (decision !== "approve" && !r)) return;
  try {
    await api(`/admin/vehicles/${id}/moderate`, { body: { decision, ...(typeof r === "string" && r && { note: r }) } });
    toast(decision === "approve" ? "Listing published." : "Sent back to the dealer.", "good"); done();
  } catch (e) { fail(e); }
}

/* ── Tables ───────────────────────────────────────────────────────────── */
function mountTables(me: ApiUser) {
  let house = "1", role = "";
  const vendors = table<any>($("[data-table-vendors]"), {
    path: "/admin/vendors", empty: "No dealerships yet.", searchPlaceholder: "Name, city, email, reg. no.",
    statuses: opts(["pending", "approved", "rejected", "suspended"]),
    columns: [
      { label: "Dealership", cls: "primary-cell", render: (v) => `<strong>${esc(v.name)}</strong><span>${esc([v.city, v.registrationNo].filter(Boolean).join(" · "))}</span>` },
      { label: "Owner", cls: "primary-cell", render: (v) => `<strong>${esc(v.owner?.name ?? "—")}</strong><span>${esc(v.owner?.email ?? "")}</span>` },
      { label: "Stock", cls: "num", render: (v) => `${v.stock.live} live / ${v.stock.n}` },
      { label: "Commission", cls: "num", render: (v) => `${((v.commissionRate ?? 0) * 100).toFixed(1)}%` },
      { label: "Status", render: (v) => badge(v.status) + (v.statusReason ? `<br><small style="color:var(--dim)">${esc(v.statusReason)}</small>` : "") },
      { label: "Joined", render: (v) => date(v.createdAt) },
    ],
    actions: (v) => [v.status !== "approved" && act("approved", "Approve", "primary"), v.status === "approved" && act("suspended", "Suspend", "danger"), v.status === "pending" && act("rejected", "Reject", "danger"), act("commission", "Commission")].filter(Boolean).join(""),
    async onAction(a, v, reload) {
      const done = () => { reload(); loadOverview(); loadApprovals(t); };
      if (a === "commission") return openForm({
        title: `Commission · ${v.name}`, values: { rate: +((v.commissionRate ?? 0) * 100).toFixed(2) }, submit: "Save rate",
        intro: "Charged on the net price of each confirmed sale. Changes apply to future confirmations only.",
        fields: [{ name: "rate", label: "Commission (%)", type: "number", min: 0, max: 50, step: "0.1", required: true }],
        async onSubmit(d) { await api(`/admin/vendors/${v.id}`, { method: "PATCH", body: { commissionRate: d.rate / 100 } }); toast("Commission updated.", "good"); reload(); },
      });
      await vendorStatus(v.id, a, done);
    },
  });

  const vehicles = table<any>($("[data-table-vehicles]"), {
    path: "/admin/vehicles", empty: "No listings yet.", searchPlaceholder: "Make, model, VIN, stock no.",
    statuses: opts(["pending", "active", "reserved", "sold", "rejected", "draft"]),
    columns: [
      { label: "", render: (v) => v.images?.[0] ? `<img class="thumb" src="${esc(photoAt(v.images[0], 120))}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<span class="thumb"></span>` },
      { label: "Vehicle", cls: "primary-cell", render: (v) => `<strong>${esc(carName(v))}</strong><span>${esc([v.variant, v.fuel, `${(v.mileage ?? 0).toLocaleString("en-LK")} km`].filter(Boolean).join(" · "))}</span>` },
      { label: "Dealer", render: (v) => esc(v.vendor?.name ?? "—") },
      { label: "Price", cls: "num", render: (v) => lkr(v.price) },
      { label: "Views", cls: "num", render: (v) => String(v.views ?? 0) },
      { label: "Status", render: (v) => badge(v.status) + (v.moderationNote ? `<br><small style="color:var(--dim)">${esc(v.moderationNote)}</small>` : "") },
    ],
    actions: (v) => [["pending", "rejected"].includes(v.status) && act("approve", "Approve", "primary"), v.status === "pending" && act("reject", "Reject", "danger"), v.status === "active" && act("unpublish", "Unpublish", "danger"), v.status === "active" && `<a class="btn sm ghost" href="/marketplace/?car=${v.id}" target="_blank" rel="noopener">View</a>`].filter(Boolean).join(""),
    onAction: (a, v, reload) => moderate(v.id, a, () => { reload(); loadOverview(); loadApprovals(t); }),
  });

  const leads = table<any>($("[data-table-leads]"), {
    path: "/admin/leads", empty: "No leads here.", searchPlaceholder: "Name, email, phone, vehicle", extraQuery: (): Record<string, string> => (house === "1" ? { house } : {}),
    statuses: opts(["new", "contacted", "qualified", "won", "lost"]),
    columns: [
      { label: "Customer", cls: "primary-cell", render: (l) => `<strong>${esc(l.name)}</strong><span>${esc([l.phone, l.email].filter(Boolean).join(" · "))}</span>` },
      { label: "About", render: (l) => `${esc(l.vehicleLabel || l.topic || titleCase(l.source))}${l.message ? `<br><small style="color:var(--dim)">${esc(l.message.slice(0, 90))}${l.message.length > 90 ? "…" : ""}</small>` : ""}` },
      { label: "Dealer", render: (l) => (l.vendor ? esc(l.vendor.name) : `<span class="badge warning">House</span>`) },
      { label: "Stage", render: (l) => badge(l.stage) },
      { label: "Received", render: (l) => ago(l.createdAt) },
    ],
    actions: (l) => [!l.vendor && act("route", "Route to dealer", "primary"), act("update", "Update")].filter(Boolean).join(""),
    async onAction(a, l, reload) {
      const done = () => { reload(); loadOverview(); };
      if (a === "route") {
        const { vendors: vs } = await api<{ vendors: any[] }>("/admin/options/vendors");
        if (!vs.length) return toast("There are no approved dealers yet.", "bad");
        return openForm({
          title: `Route ${l.name}`, submit: "Route lead", intro: "The dealer sees this lead in their CRM straight away.",
          fields: [{ name: "vendor", label: "Dealership", type: "select", required: true, options: vs.map((v) => [v.id, `${v.name}${v.city ? ` · ${v.city}` : ""}`]), span: 2 }, { name: "note", label: "Note for the dealer", type: "textarea", optional: true }],
          async onSubmit(d) { await api(`/admin/leads/${l.id}`, { method: "PATCH", body: d }); toast("Lead routed.", "good"); done(); },
        });
      }
      openForm({
        title: `Update ${l.name}`, values: { stage: l.stage }, submit: "Save",
        intro: l.notes?.length ? `<b>Notes</b><br>${l.notes.slice(-4).map((n: any) => `${esc(n.byName ?? "")}: ${esc(n.text)} <small>(${ago(n.at)})</small>`).join("<br>")}` : undefined,
        fields: [{ name: "stage", label: "Stage", type: "select", options: opts(["new", "contacted", "qualified", "test_drive", "negotiation", "won", "lost"]) }, { name: "note", label: "Add a note", type: "textarea", optional: true }],
        async onSubmit(d) { await api(`/admin/leads/${l.id}`, { method: "PATCH", body: d }); toast("Lead updated.", "good"); done(); },
      });
    },
  });
  document.querySelectorAll<HTMLElement>("[data-house]").forEach((b) => b.addEventListener("click", () => {
    document.querySelectorAll("[data-house]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    house = b.dataset.house!; leads.reload();
  }));

  const users = table<any>($("[data-table-users]"), {
    path: "/admin/users", empty: "No users found.", searchPlaceholder: "Name, email, phone", extraQuery: (): Record<string, string> => (role ? { role } : {}),
    statuses: opts(["active", "suspended"]),
    toolbar: `<label class="f" style="min-width:150px"><select data-role-filter aria-label="Role"><option value="">All roles</option><option value="customer">Buyers</option><option value="vendor">Dealers</option><option value="admin">Admins</option></select></label>`,
    columns: [
      { label: "User", cls: "primary-cell", render: (u) => `<strong>${esc(u.name)}${u.id === me.id ? " (you)" : ""}</strong><span>${esc(u.email)}${u.phone ? ` · ${esc(u.phone)}` : ""}</span>` },
      { label: "Role", render: (u) => `<span class="badge ${u.role === "admin" ? "critical" : u.role === "vendor" ? "info" : "neutral"}">${esc(titleCase(u.role === "customer" ? "buyer" : u.role === "vendor" ? "dealer" : u.role))}</span>${u.vendor ? `<br><small style="color:var(--dim)">${esc(u.vendor.name)}</small>` : ""}` },
      { label: "Status", render: (u) => badge(u.status) },
      { label: "Last sign-in", render: (u) => ago(u.lastLoginAt) },
      { label: "Joined", render: (u) => date(u.createdAt) },
    ],
    // Admin accounts are managed from Admin team (owner + fresh 2FA code), not from here.
    actions: (u) => (u.id === me.id ? "" : u.role === "admin" ? `<a class="btn sm ghost" href="/admin/team/">Manage in team</a>` : [u.status === "active" ? act("suspend", "Suspend", "danger") : act("activate", "Reactivate", "primary"), act("role", "Role"), act("signout", "Sign out")].join("")),
    async onAction(a, u, reload) {
      try {
        if (a === "role") return openForm({
          title: `Role · ${u.name}`, values: { role: u.role }, submit: "Change role", intro: "They'll be signed out and need to sign in again.",
          fields: [{ name: "role", label: "Role", type: "select", options: [["customer", "Buyer"], ["vendor", "Dealer (needs a dealership)"], ...(u.role === "admin" ? [["admin", "Admin"] as [string, string]] : [])] }],
          async onSubmit(d) { await api(`/admin/users/${u.id}`, { method: "PATCH", body: d }); toast("Role updated.", "good"); reload(); },
        });
        if (a === "suspend" && await confirmDialog({ title: `Suspend ${u.name}?`, body: "They're signed out everywhere and can't sign in until reactivated.", danger: true, confirm: "Suspend" })) {
          await api(`/admin/users/${u.id}`, { method: "PATCH", body: { status: "suspended" } }); toast("User suspended.", "good"); reload();
        }
        if (a === "activate") { await api(`/admin/users/${u.id}`, { method: "PATCH", body: { status: "active" } }); toast("User reactivated.", "good"); reload(); }
        if (a === "signout" && await confirmDialog({ title: `Sign ${u.name} out everywhere?`, body: "All their sessions end now. Their password stays the same." })) {
          await api(`/admin/users/${u.id}/revoke-sessions`, { method: "POST" }); toast("Signed out of all devices.", "good");
        }
      } catch (e) { fail(e); }
    },
  });
  $("[data-table-users]").addEventListener("change", (e) => { const s = (e.target as HTMLElement).closest<HTMLSelectElement>("[data-role-filter]"); if (s) { role = s.value; users.reload(); } });

  const sales = table<any>($("[data-table-sales]"), {
    path: "/admin/sales", empty: "No sales yet.", searchPlaceholder: "Sale no. or buyer", statuses: opts(["draft", "confirmed", "delivered", "cancelled"]),
    columns: [
      { label: "Sale", cls: "primary-cell", render: (s) => `<strong>${esc(s.number)}</strong><span>${date(s.confirmedAt ?? s.createdAt)}</span>` },
      { label: "Dealer", render: (s) => esc(s.vendor?.name ?? "—") },
      { label: "Vehicle", render: (s) => esc(carName(s.vehicle)) },
      { label: "Buyer", render: (s) => esc(s.customer?.name ?? "—") },
      { label: "Net price", cls: "num", render: (s) => lkr(s.salePrice - (s.discount ?? 0)) },
      { label: "Commission", cls: "num", render: (s) => (s.commission ? lkr(s.commission) : "—") },
      { label: "Status", render: (s) => badge(s.status) },
    ],
  });
  const invoices = table<any>($("[data-table-invoices]"), {
    path: "/admin/invoices", empty: "No invoices yet.", searchPlaceholder: "Invoice no. or customer", statuses: opts(["unpaid", "partial", "paid", "void"]),
    columns: [
      { label: "Invoice", cls: "primary-cell", render: (i) => `<strong>${esc(i.number)}</strong><span>${date(i.issuedAt)}</span>` },
      { label: "Dealer", render: (i) => esc(i.vendor?.name ?? "—") },
      { label: "Customer", render: (i) => esc(i.customer?.name ?? "—") },
      { label: "Total", cls: "num", render: (i) => lkr(i.total) },
      { label: "Paid", cls: "num", render: (i) => lkr(i.paid) },
      { label: "Status", render: (i) => badge(i.status) },
    ],
  });
  document.querySelectorAll<HTMLElement>("[data-fin]").forEach((b) => b.addEventListener("click", () => {
    document.querySelectorAll("[data-fin]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    $("[data-table-sales]").hidden = b.dataset.fin !== "sales";
    $("[data-table-invoices]").hidden = b.dataset.fin !== "invoices";
  }));

  table<any>($("[data-table-audit]"), {
    path: "/admin/audit", empty: "Nothing logged yet.", searchPlaceholder: "Action, summary or person", limit: 25,
    columns: [
      { label: "When", render: (a) => `<span title="${esc(new Date(a.createdAt).toISOString())}">${dateTime(a.createdAt)}</span>` },
      { label: "Who", cls: "primary-cell", render: (a) => `<strong>${esc(a.actorName ?? "System")}</strong><span>${esc(a.actorRole ?? "")}</span>` },
      { label: "Action", render: (a) => `<code style="font-size:12px;color:var(--mute)">${esc(a.action)}</code>` },
      { label: "Details", render: (a) => esc(a.summary ?? "") },
    ],
  });

  const t = { vendors, vehicles, leads, users, sales, invoices };
  return t;
}

/* ── Settings + AI key ────────────────────────────────────────────────── */
async function loadSettings() {
  let s: any;
  try { s = await api<any>("/admin/settings"); } catch (e) { fail(e); return; }
  const site = $("[data-site-settings]");
  site.innerHTML = `<div class="card-title"><h3>Marketplace</h3></div>
    <form class="fgrid" data-site novalidate>
      <label class="f"><span>Site name</span><input name="siteName" value="${esc(s.siteName ?? "")}" required minlength="2" maxlength="60"></label>
      <label class="f"><span>Support email</span><input name="supportEmail" type="email" value="${esc(s.supportEmail ?? "")}"></label>
      <label class="f"><span>Default commission for new dealers (%)</span><input name="rate" type="number" min="0" max="50" step="0.1" value="${+((s.defaultCommissionRate ?? 0) * 100).toFixed(2)}"></label>
      <span></span>
      <label class="f check"><input type="checkbox" name="autoApproveListings" ${s.autoApproveListings ? "checked" : ""}><span>Publish dealer listings without review</span></label>
      <div class="span2" style="display:flex;justify-content:flex-end"><button class="btn primary" type="submit">Save marketplace settings</button></div>
    </form>`;
  site.querySelector<HTMLFormElement>("[data-site]")!.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target as HTMLFormElement, g = (n: string) => f.elements.namedItem(n) as HTMLInputElement;
    try {
      await api("/admin/settings", { method: "PATCH", body: { siteName: g("siteName").value.trim(), ...(g("supportEmail").value.trim() && { supportEmail: g("supportEmail").value.trim() }), defaultCommissionRate: Number(g("rate").value) / 100, autoApproveListings: g("autoApproveListings").checked } });
      toast("Settings saved.", "good");
    } catch (err) { fail(err); }
  });

  const ai = $("[data-ai-settings]");
  const MODEL_NOTES: Record<string, string> = { "claude-opus-5-5": "Most capable (recommended)", "claude-sonnet-5-5": "Faster, lower cost", "claude-haiku-5-5": "Fastest, lowest cost" };
  ai.innerHTML = `<div class="card-title"><h3>AI agent</h3>${s.ai.enabled && s.ai.hasKey ? `<span class="badge good">On</span>` : `<span class="badge neutral">Off</span>`}</div>
    <p style="color:var(--mute);font-size:13px;margin-bottom:14px">Uses your Anthropic API key. The key is checked with Anthropic, encrypted at rest, and never shown again${s.ai.hasKey ? ` (current key ends in <b style="color:var(--text)">${esc(s.ai.keyLast4 ?? "")}</b>, saved ${ago(s.ai.updatedAt)})` : ""}.</p>
    <form data-key novalidate style="display:flex;gap:8px;margin-bottom:6px">
      <label class="sr" for="ai-key">Anthropic API key</label>
      <input id="ai-key" name="apiKey" type="password" autocomplete="off" spellcheck="false" placeholder="${s.ai.hasKey ? "Paste a new key to replace it" : "sk-ant-…"}" style="flex:1;height:40px;padding:0 12px;border-radius:11px;border:1px solid var(--line-2);background:#0c0d11">
      <button class="btn primary" type="submit">${s.ai.hasKey ? "Replace key" : "Save key"}</button>
      ${s.ai.hasKey ? `<button class="btn danger" type="button" data-remove>Remove</button>` : ""}
    </form>
    <small class="err" data-key-err style="color:var(--err-text);display:block;min-height:18px"></small>
    <form class="fgrid" data-ai novalidate style="margin-top:8px">
      <label class="f"><span>Model</span><select name="model">${(s.models as string[]).map((m) => `<option value="${m}" ${m === s.ai.model ? "selected" : ""}>${m} · ${MODEL_NOTES[m] ?? ""}</option>`).join("")}</select></label>
      <label class="f"><span>Effort</span><select name="effort">${["low", "medium", "high"].map((x) => `<option value="${x}" ${x === s.ai.effort ? "selected" : ""}>${titleCase(x)}${x === "high" ? " (most thorough)" : x === "low" ? " (quickest)" : ""}</option>`).join("")}</select></label>
      <label class="f check"><input type="checkbox" name="enabled" ${s.ai.enabled ? "checked" : ""} ${s.ai.hasKey ? "" : "disabled"}><span>Agent switched on</span></label>
      <label class="f check"><input type="checkbox" name="vendorAccess" ${s.ai.vendorAccess !== false ? "checked" : ""}><span>Let approved dealers use the agent</span></label>
      <div class="span2" style="display:flex;justify-content:flex-end"><button class="btn" type="submit">Save AI settings</button></div>
    </form>`;
  ai.querySelector<HTMLFormElement>("[data-key]")!.addEventListener("submit", async (e) => {
    e.preventDefault();
    const input = ai.querySelector<HTMLInputElement>("#ai-key")!;
    const err = ai.querySelector<HTMLElement>("[data-key-err]")!;
    const btn = (e.target as HTMLFormElement).querySelector<HTMLButtonElement>('button[type="submit"]')!;
    err.textContent = "";
    if (!input.value.trim().startsWith("sk-ant-")) { err.textContent = "Anthropic API keys start with sk-ant-"; return; }
    btn.disabled = true; btn.textContent = "Checking with Anthropic…";
    try {
      await api("/admin/settings/ai-key", { method: "PUT", body: { apiKey: input.value.trim() } });
      input.value = "";
      toast("Key verified and saved. The agent is on.", "good");
      loadSettings(); refreshAgent();
    } catch (x) { err.textContent = (x as Error).message; btn.disabled = false; btn.textContent = s.ai.hasKey ? "Replace key" : "Save key"; }
  });
  ai.querySelector("[data-remove]")?.addEventListener("click", async () => {
    if (!(await confirmDialog({ title: "Remove the API key?", body: "The agent switches off for everyone until a new key is added.", danger: true, confirm: "Remove key" }))) return;
    try { await api("/admin/settings/ai-key", { method: "DELETE" }); toast("Key removed.", "good"); loadSettings(); refreshAgent(); } catch (e) { fail(e); }
  });
  ai.querySelector<HTMLFormElement>("[data-ai]")!.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target as HTMLFormElement, g = (n: string) => f.elements.namedItem(n) as HTMLInputElement;
    try {
      await api("/admin/settings", { method: "PATCH", body: { ai: { model: g("model").value, effort: g("effort").value, vendorAccess: g("vendorAccess").checked, ...(s.ai.hasKey && { enabled: g("enabled").checked }) } } });
      toast("AI settings saved.", "good"); loadSettings(); refreshAgent();
    } catch (err) { fail(err); }
  });
}
function refreshAgent() {
  mountAgent($("[data-agent]"), ["What's waiting in the approval queue, and what do you recommend?", "Which dealers sold the most this quarter?", "Route this week's house leads to the best-fit dealers", "Any listings that look mispriced?"], () => loadOverview());
}
