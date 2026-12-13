import { ApiError, api, esc, me, type ApiUser } from "../lib/api";

const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;
const title = $("[data-connect-title]"), sub = $("[data-connect-sub]"), alertBox = $("[data-alert]");
const showAlert = (m: string) => { alertBox.textContent = m; alertBox.hidden = !m; };
const requestId = new URLSearchParams(location.search).get("request") ?? "";

interface Pending {
  client: { name: string; uri?: string; redirectHost: string; loopbackOnly: boolean };
  scopes: string[]; expiresAt: string; blocked: string | null;
  account: { name: string; email: string; role: string };
}
interface Connection { id: string; clientName?: string; scopes: string[]; createdAt: string; lastUsedAt?: string; refreshExpiresAt: string }

const ROLE_EXTRA: Record<string, { read: string; write: string }> = {
  vendor: { read: ", plus your dealership's stock, leads, sales and calendar", write: " and queue lead, listing and appointment changes for your approval" },
  admin: { read: ", plus marketplace-wide stats, queues and leads", write: " and queue approvals and lead routing for your approval" },
};

me().then(async (user) => {
  if (!user) {
    // Come back here after signing in (sign-in keeps ?next= on site-relative paths).
    location.replace(`/signin/?next=${encodeURIComponent(location.pathname + location.search)}`);
    return;
  }
  if (requestId) await consent(user);
  else await manage();
}).catch(() => showAlert("Couldn't reach xauto.lk. Refresh to try again."));

/* ── Consent ──────────────────────────────────────────────────────────── */
async function consent(user: ApiUser) {
  let p: Pending;
  try { p = await api<Pending>(`/oauth/requests/${encodeURIComponent(requestId)}`); }
  catch {
    title.textContent = "Link expired";
    sub.textContent = "This connection request has expired or was already used. Start again from Claude.";
    return;
  }
  const form = $<HTMLFormElement>("[data-consent]");
  title.textContent = `Connect ${p.client.name}`;
  sub.textContent = `Signed in as ${user.email}.`;
  $("[data-app-name]").textContent = p.client.name;
  $("[data-app-initial]").textContent = (p.client.name.trim()[0] ?? "?").toUpperCase();
  $("[data-account]").textContent = `(${p.account.email})`;
  $("[data-redirect-host]").textContent = p.client.redirectHost;
  $("[data-loopback]").hidden = !p.client.loopbackOnly;
  const extra = ROLE_EXTRA[p.account.role];
  if (extra) { $("[data-role-read]").textContent = extra.read; $("[data-role-write]").textContent = extra.write; }
  const writeRow = $("[data-write-row]");
  writeRow.hidden = !p.scopes.includes("xauto:write");
  form.hidden = false;
  if (p.blocked) { showAlert(p.blocked); $<HTMLButtonElement>("[data-allow]").disabled = true; }

  const decide = async (approve: boolean, btn: HTMLButtonElement) => {
    form.querySelectorAll("button").forEach((b) => (b.disabled = true));
    btn.classList.add("busy");
    showAlert("");
    try {
      const write = (form.elements.namedItem("write") as HTMLInputElement).checked && !writeRow.hidden;
      const r = await api<{ redirect: string }>(`/oauth/requests/${encodeURIComponent(requestId)}/decision`, {
        body: { approve, scopes: ["xauto:read", ...(write ? ["xauto:write"] : [])] },
      });
      sub.textContent = approve ? `Connected. Returning you to ${p.client.name}…` : "Cancelled. Returning you…";
      form.hidden = true;
      location.assign(r.redirect);
    } catch (e) {
      showAlert(e instanceof ApiError ? e.message : "Something went wrong. Try again.");
      form.querySelectorAll("button").forEach((b) => (b.disabled = false));
      btn.classList.remove("busy");
    }
  };
  form.addEventListener("submit", (e) => { e.preventDefault(); void decide(true, $<HTMLButtonElement>("[data-allow]")); });
  $<HTMLButtonElement>("[data-deny]").addEventListener("click", (e) => void decide(false, e.currentTarget as HTMLButtonElement));
}

/* ── Manage ───────────────────────────────────────────────────────────── */
async function manage() {
  title.textContent = "Claude connector";
  sub.textContent = "Use xauto.lk from Claude on the web, desktop and mobile.";
  $("[data-manage]").hidden = false;
  const { mcpUrl } = await api<{ mcpUrl: string }>("/oauth/info");
  $("[data-mcp-url]").textContent = mcpUrl;
  $<HTMLButtonElement>("[data-copy-url]").addEventListener("click", async (e) => {
    await navigator.clipboard.writeText(mcpUrl).catch(() => undefined);
    (e.currentTarget as HTMLButtonElement).textContent = "Copied";
  });
  await renderConnections();
}

const when = (d?: string) => (d ? new Date(d).toLocaleString("en-LK", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "never");
async function renderConnections() {
  const list = $("[data-connections]");
  const { items } = await api<{ items: Connection[] }>("/oauth/connections");
  list.innerHTML = items.length ? items.map((c) => `<li>
      <div><strong>${esc(c.clientName ?? "App")}</strong><span>${c.scopes.includes("xauto:write") ? "Read and act" : "Read only"} · connected ${esc(when(c.createdAt))} · last used ${esc(when(c.lastUsedAt))}</span></div>
      <button type="button" class="ghost-btn" data-revoke="${esc(c.id)}">Disconnect</button></li>`).join("")
    : `<li class="connect-empty">Nothing connected yet.</li>`;
  list.querySelectorAll<HTMLButtonElement>("[data-revoke]").forEach((b) => b.addEventListener("click", async () => {
    b.disabled = true; b.textContent = "Disconnecting…";
    try { await api(`/oauth/connections/${b.dataset.revoke}`, { method: "DELETE" }); await renderConnections(); }
    catch (e) { showAlert(e instanceof ApiError ? e.message : "Couldn't disconnect."); b.disabled = false; b.textContent = "Disconnect"; }
  }));
}
