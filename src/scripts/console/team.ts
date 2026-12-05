import { ago, api, badge, confirmDialog, date, dateTime, esc, fail, initShell, kpi, openForm, requireRole, showDialog, table, toast } from "./core";
import { signOut, type ApiUser } from "../../lib/api";

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;

interface Member {
  id: string; name: string; email: string; status: "active" | "suspended"; level: "owner" | "admin";
  mfaEnabled: boolean; mfaSince: string | null; recoveryLeft: number; lastLoginAt: string | null; createdAt: string; invitedBy: { id: string; name: string } | null;
}
interface Invite { id: string; email: string; name?: string; level: "owner" | "admin"; invitedByName?: string; expiresAt: string; createdAt: string }
interface Team { me: { id: string; level: "owner" | "admin" }; members: Member[]; invites: Invite[]; mailConfigured: boolean }

const CODE_FIELD = { name: "code", label: "Your authenticator code", type: "text" as const, required: true, placeholder: "123 456", help: "Sensitive changes need a fresh code from your app.", span: 2 as const };
let team: Team;
let isOwner = false;

requireRole("admin").then((me) => {
  initShell();
  loadTeam();
  loadMyMfa(me);
  loadSessions();
  table<any>($("[data-table-security]"), {
    path: "/admin/audit", extraQuery: () => ({ scope: "security" }), empty: "Nothing logged yet.", searchPlaceholder: "Person, action or detail", limit: 20,
    columns: [
      { label: "When", render: (a) => `<span title="${esc(new Date(a.createdAt).toISOString())}">${dateTime(a.createdAt)}</span>` },
      { label: "Who", cls: "primary-cell", render: (a) => `<strong>${esc(a.actorName ?? "System")}</strong><span>${esc(a.ip ?? "")}</span>` },
      { label: "Event", render: (a) => `<code style="font-size:12px;color:${/failed|removed|reset|suspended/.test(a.action) ? "var(--serious)" : "var(--mute)"}">${esc(a.action)}</code>` },
      { label: "Details", render: (a) => esc(a.summary ?? "") },
    ],
  });
}).catch((e) => { if ((e as Error)?.message !== "redirect") console.error(e); });

/* ── Team ─────────────────────────────────────────────────────────────── */
async function loadTeam() {
  try { team = await api<Team>("/admin/team"); } catch (e) { fail(e); return; }
  isOwner = team.me.level === "owner";
  $("[data-owner-only]").hidden = !isOwner;
  const active = team.members.filter((m) => m.status === "active");
  const covered = active.filter((m) => m.mfaEnabled).length;
  $("[data-team-kpis]").innerHTML = [
    kpi("Admins", String(active.length), `${team.members.length - active.length} suspended`, true),
    kpi("Owners", String(active.filter((m) => m.level === "owner").length), "can manage the team"),
    kpi("Two-step coverage", `${active.length ? Math.round((covered / active.length) * 100) : 0}%`, covered === active.length ? "everyone protected" : `${active.length - covered} still setting up`),
    kpi("Pending invites", String(team.invites.length), team.mailConfigured ? "sent by email" : "email not set up: share links yourself"),
  ].join("");
  const el = document.querySelector<HTMLElement>('[data-count="invites"]');
  if (el) el.textContent = team.invites.length ? String(team.invites.length) : "";

  $("[data-members]").innerHTML = team.members.map((m) => {
    const self = m.id === team.me.id;
    const acts = !isOwner || self ? "" : [
      m.level === "admin" ? `<button class="btn sm" data-act="owner">Make owner</button>` : `<button class="btn sm" data-act="admin">Make admin</button>`,
      m.mfaEnabled ? `<button class="btn sm" data-act="reset">Reset 2FA</button>` : "",
      m.status === "active" ? `<button class="btn sm" data-act="suspend">Suspend</button>` : `<button class="btn sm primary" data-act="reactivate">Reactivate</button>`,
      `<button class="btn sm danger" data-act="remove">Remove</button>`,
    ].join("");
    return `<article class="member ${m.level} ${m.status}" data-id="${esc(m.id)}">
      <div class="member-head"><span class="avatar" aria-hidden="true">${esc(m.name.charAt(0).toUpperCase())}</span>
        <div><strong>${esc(m.name)}${self ? " (you)" : ""}</strong><span>${esc(m.email)}</span></div></div>
      <div>${m.level === "owner" ? `<span class="badge critical">Owner</span>` : `<span class="badge info">Admin</span>`} ${m.status === "suspended" ? badge("suspended") : ""}
        ${m.mfaEnabled ? `<span class="badge good">2FA on</span>` : `<span class="badge warning">2FA not set up</span>`}</div>
      <div class="member-facts">
        <span><b>${ago(m.lastLoginAt)}</b>Last sign-in</span>
        <span><b>${date(m.createdAt)}</b>Joined</span>
        <span><b>${m.mfaEnabled ? `${m.recoveryLeft} left` : "—"}</b>Recovery codes</span>
        <span><b>${esc(m.invitedBy?.name ?? "Founding owner")}</b>Invited by</span>
      </div>
      ${acts ? `<div class="member-acts">${acts}</div>` : ""}
    </article>`;
  }).join("");

  $("[data-invites]").innerHTML = team.invites.length ? team.invites.map((i) => `<div class="list-row" data-id="${esc(i.id)}">
      <div class="grow"><strong style="font-weight:600">${esc(i.name ? `${i.name} · ${i.email}` : i.email)}</strong><span>${i.level === "owner" ? "Owner" : "Admin"} · invited by ${esc(i.invitedByName ?? "—")} ${ago(i.createdAt)} · expires ${dateTime(i.expiresAt)}</span></div>
      ${isOwner ? `<button class="btn sm danger" data-cancel>Cancel</button>` : ""}</div>`).join("")
    : `<div class="empty"><strong>No pending invitations</strong>${isOwner ? "Use “Invite admin” to add someone." : "Owners can invite new admins."}</div>`;
}

$("[data-invite-open]").addEventListener("click", () => openForm({
  title: "Invite an admin", submit: "Send invitation",
  intro: `They get a single-use link (valid 48 hours), choose a password, and must set up two-step verification before they see anything.${team?.mailConfigured ? "" : " <b>Email isn't set up on the server yet</b>, so you'll get the link to send them yourself."}`,
  fields: [
    { name: "email", label: "Email", type: "email", required: true, placeholder: "name@example.com" },
    { name: "name", label: "Name", optional: true, placeholder: "Their full name" },
    { name: "level", label: "Access", type: "select", options: [["admin", "Admin: runs the marketplace"], ["owner", "Owner: also manages the admin team"]], span: 2 },
    CODE_FIELD,
  ],
  async onSubmit(d) {
    const r = await api<{ emailed: boolean; link: string }>("/admin/team/invites", { body: { ...d, code: String(d.code).replace(/\s/g, "") } });
    loadTeam();
    showInviteLink(d.email, r.link, r.emailed);
  },
}));

function showInviteLink(email: string, link: string, emailed: boolean) {
  const dlg = showDialog("Invitation ready", `<p style="color:var(--mute)">${emailed ? `We emailed the link to <b style="color:var(--text)">${esc(email)}</b>. You can also send it yourself:` : `Email isn't set up on the server, so send this link to <b style="color:var(--text)">${esc(email)}</b> yourself (WhatsApp, Signal…). It works once and expires in 48 hours.`}</p>
    <div class="invite-link"><span style="flex:1">${esc(link)}</span><button class="btn sm" type="button" data-copy-link>Copy</button></div>
    <p style="color:var(--dim);font-size:12.5px;margin-top:10px">This is the only time the link is shown. If it's lost, cancel the invitation and send a new one.</p>`);
  dlg.querySelector("[data-copy-link]")!.addEventListener("click", async (e) => {
    await navigator.clipboard.writeText(link).catch(() => undefined);
    (e.currentTarget as HTMLButtonElement).textContent = "Copied";
  });
}

$("[data-invites]").addEventListener("click", async (e) => {
  const b = (e.target as HTMLElement).closest("[data-cancel]");
  if (!b) return;
  const id = b.closest<HTMLElement>("[data-id]")!.dataset.id!;
  if (!(await confirmDialog({ title: "Cancel this invitation?", body: "The link stops working straight away.", danger: true, confirm: "Cancel invitation" }))) return;
  try { await api(`/admin/team/invites/${id}`, { method: "DELETE" }); toast("Invitation cancelled.", "good"); loadTeam(); } catch (x) { fail(x); }
});

$("[data-members]").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>("[data-act]");
  if (!b) return;
  const m = team.members.find((x) => x.id === b.closest<HTMLElement>("[data-id]")!.dataset.id)!;
  const ACTIONS: Record<string, { title: string; intro: string; submit: string; run: (code: string) => Promise<unknown>; done: string }> = {
    owner: { title: `Make ${m.name} an owner?`, intro: "Owners can invite, remove and promote admins, and reset anyone's two-step verification.", submit: "Make owner", done: "They're now an owner.",
      run: (code) => api(`/admin/team/${m.id}`, { method: "PATCH", body: { level: "owner", code } }) },
    admin: { title: `Make ${m.name} an admin?`, intro: "They keep the console but can no longer manage the team.", submit: "Make admin", done: "They're now an admin.",
      run: (code) => api(`/admin/team/${m.id}`, { method: "PATCH", body: { level: "admin", code } }) },
    reset: { title: `Reset 2FA for ${m.name}?`, intro: "Use this when they've lost their phone. They're signed out everywhere and set up a new authenticator at next sign-in. Make sure it's really them asking.", submit: "Reset 2FA", done: "Two-step verification reset.",
      run: (code) => api(`/admin/team/${m.id}/reset-mfa`, { body: { code } }) },
    suspend: { title: `Suspend ${m.name}?`, intro: "They're signed out everywhere and can't sign in until reactivated.", submit: "Suspend", done: "Admin suspended.",
      run: (code) => api(`/admin/team/${m.id}/suspend`, { body: { suspend: true, code } }) },
    reactivate: { title: `Reactivate ${m.name}?`, intro: "They can sign in again with their password and authenticator.", submit: "Reactivate", done: "Admin reactivated.",
      run: (code) => api(`/admin/team/${m.id}/suspend`, { body: { suspend: false, code } }) },
    remove: { title: `Remove ${m.name} from the team?`, intro: "Their account becomes a normal buyer account and they're signed out everywhere. You can invite them again later.", submit: "Remove admin", done: "Removed from the team.",
      run: (code) => api(`/admin/team/${m.id}`, { method: "DELETE", body: { code } }) },
  };
  const a = ACTIONS[b.dataset.act!];
  if (!a) return;
  openForm({ title: a.title, intro: esc(a.intro), submit: a.submit, fields: [CODE_FIELD],
    async onSubmit(d) { await a.run(String(d.code).replace(/\s/g, "")); toast(a.done, "good"); loadTeam(); } });
});

/* ── My security ──────────────────────────────────────────────────────── */
async function loadMyMfa(me: ApiUser) {
  const st = await api<{ enabled: boolean; enabledAt: string | null; recoveryLeft: number }>("/auth/mfa").catch(() => null);
  if (!st) return;
  $("[data-my-mfa]").innerHTML = `<div class="card-title"><h3>Two-step verification</h3><span class="badge good">On</span></div>
    <div class="mfa-card">
      <div class="state"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>
        <div><strong>${esc(me.email)}</strong><br><small style="color:var(--mute)">On since ${date(st.enabledAt)} · ${st.recoveryLeft} recovery code${st.recoveryLeft === 1 ? "" : "s"} left · ${me.adminLevel === "owner" ? "Owner" : "Admin"}</small></div></div>
      ${st.recoveryLeft <= 3 ? `<p style="color:var(--warning);font-size:13px">You're low on recovery codes. Make a new set.</p>` : ""}
      <div style="display:flex;gap:8px;flex-wrap:wrap"><a class="btn sm" href="/admin/security/?next=/admin/team/">New recovery codes</a><a class="btn sm ghost" href="/account/#security">Change password</a></div>
    </div>`;
}

async function loadSessions() {
  try {
    const { sessions } = await api<{ sessions: any[] }>("/auth/sessions");
    $("[data-sessions]").innerHTML = sessions.length ? sessions.map((s) => `<div class="list-row" data-id="${esc(s.id)}">
        <div class="grow"><strong style="font-weight:600">${esc(device(s.userAgent))}${s.current ? ` <span class="badge good">This device</span>` : ""}</strong><span>${esc(s.ip ?? "")} · active ${ago(s.lastUsedAt ?? s.createdAt)} · ${s.mfa ? "2FA verified" : "no 2FA"}</span></div>
        ${s.current ? "" : `<button class="btn sm" data-end>End</button>`}</div>`).join("") : `<div class="empty">No other sessions.</div>`;
  } catch (e) { fail(e); }
}
const device = (ua = "") => {
  const os = /Windows/.test(ua) ? "Windows" : /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Mac OS/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "Unknown device";
  const br = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "";
  return br ? `${br} on ${os}` : os;
};
$("[data-sessions]").addEventListener("click", async (e) => {
  const b = (e.target as HTMLElement).closest("[data-end]");
  if (!b) return;
  try { await api(`/auth/sessions/${b.closest<HTMLElement>("[data-id]")!.dataset.id}`, { method: "DELETE" }); toast("Session ended.", "good"); loadSessions(); } catch (x) { fail(x); }
});
$("[data-logout-all]").addEventListener("click", async () => {
  if (!(await confirmDialog({ title: "Sign out everywhere?", body: "Every session ends, including this one. You'll sign in again with your password and authenticator.", danger: true, confirm: "Sign out everywhere" }))) return;
  await signOut(true);
  location.replace("/admin/signin/");
});
