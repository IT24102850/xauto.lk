import { ApiError, ago, api, badge, esc, fail, toast, titleCase } from "./core";

interface Thread { id: string; title?: string; status: string; updatedAt: string }
interface Action { id: string; type: string; summary: string; status: string; result?: string; createdAt: string }
interface Detail {
  item: Thread & { progress: { label: string; ok: boolean }[]; lastError?: string | null };
  transcript: { role: "user" | "assistant"; text: string; tools?: string[] }[];
  actions: Action[]; pendingText: string | null;
}

const TOOL_NAMES: Record<string, string> = {
  get_business_overview: "Overview", search_inventory: "Inventory", list_leads: "Leads", get_lead: "Lead", sales_report: "Sales",
  list_appointments: "Calendar", price_benchmark: "Pricing", list_pending_queue: "Queue",
  propose_lead_update: "Proposed lead change", propose_vehicle_update: "Proposed listing change", propose_appointment: "Proposed appointment",
  propose_vendor_decision: "Proposed dealer decision", propose_listing_decision: "Proposed listing decision", propose_route_lead: "Proposed lead routing",
};

/** Minimal, safe formatting for assistant text: escape first, then bold + bullets. */
const fmt = (t: string) => esc(t).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/^[-*] /gm, "• ").replace(/^#{1,4} (.+)$/gm, "<b>$1</b>");

export async function mountAgent(host: HTMLElement, suggestions: string[], onActionDone?: () => void) {
  const status = await api<{ available: boolean; reason: string | null; model?: string }>("/ai/status").catch(() => ({ available: false, reason: "Couldn't reach the AI service.", model: undefined }));
  const fab = document.querySelector<HTMLElement>("[data-agent-fab]");
  if (!status.available) {
    host.innerHTML = `<div class="agent-off"><div><h3>The AI agent is off</h3><p>${esc(status.reason ?? "")}</p></div></div>`;
    return;
  }
  if (fab) fab.hidden = false;

  host.innerHTML = `
    <div class="agent-threads"><button class="btn sm primary" data-new>+ New chat</button><div data-list></div></div>
    <div class="agent-chat">
      <div class="agent-log" aria-live="polite"></div>
      <div class="agent-suggest">${suggestions.map((s) => `<button type="button">${esc(s)}</button>`).join("")}</div>
      <form class="agent-input"><label class="sr" for="agent-text">Message the agent</label><textarea id="agent-text" rows="1" maxlength="4000" placeholder="Ask about stock, leads, sales… e.g. “Which cars have been in stock over 60 days?”"></textarea><button class="btn primary" type="submit">Send</button></form>
    </div>
    <div class="agent-actions"><h4>Waiting for your approval</h4><div data-actions></div><small style="color:var(--dim);font-size:11.5px;display:block;margin-top:8px">The agent can read your data, but every change it suggests waits here until you approve it. Model: ${esc(status.model ?? "")}</small></div>`;

  const list = host.querySelector<HTMLElement>("[data-list]")!;
  const log = host.querySelector<HTMLElement>(".agent-log")!;
  const form = host.querySelector<HTMLFormElement>(".agent-input")!;
  const input = form.querySelector("textarea")!;
  const sendBtn = form.querySelector<HTMLButtonElement>("button")!;
  const actionsEl = host.querySelector<HTMLElement>("[data-actions]")!;
  const suggest = host.querySelector<HTMLElement>(".agent-suggest")!;
  let current: string | null = null;
  let poll: ReturnType<typeof setTimeout> | undefined;

  async function loadThreads() {
    const { items } = await api<{ items: Thread[] }>("/ai/conversations");
    list.innerHTML = items.map((t) => `<button class="thread${t.id === current ? " active" : ""}" data-id="${t.id}" title="${esc(t.title ?? "New chat")}">${esc(t.title ?? "New chat")}<br><small style="color:var(--dim)">${ago(t.updatedAt)}</small></button>`).join("");
    return items;
  }
  async function loadActions() {
    const { items } = await api<{ items: Action[] }>("/ai/actions?status=pending");
    actionsEl.innerHTML = items.length ? items.map((a) => `<div class="action" data-id="${a.id}">${badge("pending")} <small style="color:var(--dim)">${esc(titleCase(a.type))}</small><p>${esc(a.summary)}</p>
      <div class="row"><button class="btn sm primary" data-approve>Approve</button><button class="btn sm ghost" data-reject>Reject</button></div></div>`).join("")
      : `<div class="empty" style="padding:20px 6px">Nothing to approve.</div>`;
    const count = document.querySelector<HTMLElement>('[data-count="agent"]');
    if (count) count.textContent = items.length ? String(items.length) : "";
  }

  function render(d: Detail) {
    const bubbles = d.transcript.map((m) => `<div class="msg ${m.role}">${m.tools?.length ? `<div class="tools">${[...new Set(m.tools)].map((t) => `<span>${esc(TOOL_NAMES[t] ?? t)}</span>`).join("")}</div>` : ""}${m.role === "assistant" ? fmt(m.text || "(no reply)") : esc(m.text)}</div>`);
    if (d.item.status === "running") {
      if (d.pendingText) bubbles.push(`<div class="msg user">${esc(d.pendingText)}</div>`);
      bubbles.push(`<div class="msg thinking"><span class="pulse"><i></i><i></i><i></i></span>${(d.item.progress ?? []).map((p) => `<span class="step">${esc(p.label)}${p.ok ? "" : " (failed)"}</span>`).join("")}</div>`);
    }
    if (d.item.status === "error" && d.item.lastError) bubbles.push(`<div class="msg error">${esc(d.item.lastError)}</div>`);
    if (!bubbles.length) bubbles.push(`<div class="empty"><strong>Ask anything about your business</strong>The agent looks up live data, and proposes changes for you to approve.</div>`);
    log.innerHTML = bubbles.join("");
    log.scrollTop = log.scrollHeight;
    suggest.hidden = d.transcript.length > 0;
    sendBtn.disabled = d.item.status === "running";
  }

  async function open(id: string) {
    current = id;
    clearTimeout(poll);
    list.querySelectorAll(".thread").forEach((b) => b.classList.toggle("active", (b as HTMLElement).dataset.id === id));
    const tick = async () => {
      if (current !== id) return;
      try {
        const d = await api<Detail>(`/ai/conversations/${id}`);
        render(d);
        if (d.item.status === "running") poll = setTimeout(tick, 1500);
        else { loadActions(); loadThreads(); }
      } catch (e) { fail(e); }
    };
    await tick();
  }

  async function send(text: string) {
    if (!text.trim()) return;
    try {
      if (!current) { const { item } = await api<{ item: Thread }>("/ai/conversations", { method: "POST" }); current = item.id; await loadThreads(); }
      input.value = "";
      sendBtn.disabled = true;
      await api(`/ai/conversations/${current}/messages`, { body: { text } });
      await open(current!);
    } catch (e) { sendBtn.disabled = false; fail(e); }
  }

  form.addEventListener("submit", (e) => { e.preventDefault(); send(input.value); });
  input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(input.value); } });
  input.addEventListener("input", () => { input.style.height = "auto"; input.style.height = `${Math.min(160, input.scrollHeight)}px`; });
  suggest.addEventListener("click", (e) => { const b = (e.target as HTMLElement).closest("button"); if (b) send(b.textContent!); });
  host.querySelector("[data-new]")!.addEventListener("click", () => { current = null; clearTimeout(poll); list.querySelectorAll(".thread").forEach((b) => b.classList.remove("active")); render({ item: { id: "", status: "idle", updatedAt: "", progress: [] }, transcript: [], actions: [], pendingText: null }); input.focus(); });
  list.addEventListener("click", (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>(".thread"); if (b) open(b.dataset.id!); });
  actionsEl.addEventListener("click", async (e) => {
    const t = e.target as HTMLElement;
    const card = t.closest<HTMLElement>(".action");
    if (!card || !(t.matches("[data-approve]") || t.matches("[data-reject]"))) return;
    card.querySelectorAll("button").forEach((b) => (b.disabled = true));
    try {
      const { item } = await api<{ item: Action }>(`/ai/actions/${card.dataset.id}/${t.matches("[data-approve]") ? "approve" : "reject"}`, { method: "POST" });
      toast(item.status === "executed" ? `Done: ${item.result ?? item.summary}` : item.status === "rejected" ? "Rejected." : `Failed: ${item.result}`, item.status === "failed" ? "bad" : "good");
      onActionDone?.();
    } catch (err) { toast(err instanceof ApiError ? err.message : "Couldn't run this action.", "bad"); }
    loadActions();
  });

  const threads = await loadThreads().catch(() => []);
  render({ item: { id: "", status: "idle", updatedAt: "", progress: [] }, transcript: [], actions: [], pendingText: null });
  if (threads[0]) open(threads[0].id);
  loadActions().catch(() => undefined);
}
