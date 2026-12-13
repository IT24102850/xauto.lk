/**
 * The light-theme search hero: one bar over the whole marketplace.
 *
 * It behaves like a browser omnibox rather than a plain form — live suggestions with a
 * photo and a price, remembered searches, full keyboard control — and it reads real stock
 * from the API, falling back to the landing collection when the API can't be reached.
 */
import { api, esc, lkrShort } from "../lib/api";
import { collection } from "../data/collection";
import { typeSpec } from "../lib/vehicle-types";
import { photoAt } from "../lib/photo";

interface Hit { id: string; type?: string; make: string; model: string; variant?: string; year: number; bodyType?: string; fuel?: string; price: number; images: string[] }

const form = document.querySelector<HTMLFormElement>("[data-omni]");
const input = document.querySelector<HTMLInputElement>("#omni-input");
const panel = document.querySelector<HTMLElement>("#omni-panel");

/** Split out so TypeScript keeps the non-null narrowing inside every nested handler. */
function mount(form: HTMLFormElement, input: HTMLInputElement, panel: HTMLElement) {
  const clearBtn = form.querySelector<HTMLButtonElement>("[data-omni-clear]")!;
  const statLine = document.querySelector<HTMLElement>("[data-omni-stat]");
  const lucky = document.querySelector<HTMLButtonElement>("[data-omni-lucky]");

  const RECENT_KEY = "xauto-recent-search";
  const POPULAR = ["Taycan", "Range Rover", "Ferrari", "Model 3", "M5 CS", "Corvette"];

  const readRecent = (): string[] => {
    try {
      const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
      return Array.isArray(v) ? v.filter((x) => typeof x === "string").slice(0, 5) : [];
    } catch { return []; }
  };
  const remember = (q: string) => {
    const next = [q, ...readRecent().filter((r) => r.toLowerCase() !== q.toLowerCase())].slice(0, 5);
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* private mode */ }
  };

  /* ── Rendering ─────────────────────────────────────────────────────── */
  let rows: { kind: "car" | "term"; value: string; label: string }[] = [];
  let active = -1;

  const titleOf = (c: Hit) => `${c.year} ${c.make} ${c.model}${c.variant ? ` ${c.variant}` : ""}`;

  /** Wraps the matched part of a label so the eye lands on it, like an omnibox does. */
  function mark(label: string, q: string): string {
    const at = q ? label.toLowerCase().indexOf(q.toLowerCase()) : -1;
    if (at < 0) return esc(label);
    return `${esc(label.slice(0, at))}<b>${esc(label.slice(at, at + q.length))}</b>${esc(label.slice(at + q.length))}`;
  }

  function open(html: string) {
    panel.innerHTML = html;
    panel.hidden = false;
    input.setAttribute("aria-expanded", "true");
  }
  function close() {
    panel.hidden = true;
    panel.innerHTML = "";
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
    rows = []; active = -1;
  }

  function highlight(i: number) {
    const items = [...panel.querySelectorAll<HTMLElement>("[data-row]")];
    active = i < 0 ? -1 : (i + items.length) % items.length;
    items.forEach((el, n) => el.classList.toggle("on", n === active));
    if (active < 0) { input.removeAttribute("aria-activedescendant"); return; }
    const el = items[active];
    el.setAttribute("aria-selected", "true");
    input.setAttribute("aria-activedescendant", el.id);
    el.scrollIntoView({ block: "nearest" });
  }

  function termRows(terms: string[], heading: string, icon: string): string {
    if (!terms.length) return "";
    const list = terms.map((t) => {
      const i = rows.push({ kind: "term", value: t, label: t }) - 1;
      return `<button class="omni-row omni-row-term" type="button" role="option" aria-selected="false" id="omni-row-${i}" data-row="${i}">
        <span class="omni-row-ico">${icon}</span><span class="omni-row-main">${esc(t)}</span>
      </button>`;
    }).join("");
    return `<p class="omni-group">${esc(heading)}</p>${list}`;
  }

  function carRows(hits: Hit[], q: string): string {
    return hits.map((c) => {
      const i = rows.push({ kind: "car", value: c.id, label: titleOf(c) }) - 1;
      // A 48px row thumbnail should not pull a 1280px catalogue photo.
      const img = photoAt(c.images?.[0], 120) || "/cars/ferrari.webp";
      return `<button class="omni-row omni-row-car" type="button" role="option" aria-selected="false" id="omni-row-${i}" data-row="${i}">
        <img class="omni-row-img" src="${esc(img)}" alt="" loading="lazy" referrerpolicy="no-referrer">
        <span class="omni-row-main">${mark(titleOf(c), q)}<small>${esc([c.type && c.type !== "car" ? typeSpec(c.type).one : null, c.bodyType, c.fuel].filter(Boolean).join(" · "))}</small></span>
        <span class="omni-row-price">${c.price > 0 ? esc(lkrShort(c.price)) : "On request"}</span>
      </button>`;
    }).join("");
  }

  /** The empty state: what you looked at before, then what everyone looks at. */
  function openIdle() {
    rows = [];
    const recent = readRecent();
    const clock = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7.5V12l3 2.2"/></svg>';
    const trend = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 17l5.5-5.5 3.5 3.5L21 6"/><path d="M15 6h6v6"/></svg>';
    const body = termRows(recent, "Recent searches", clock)
      + termRows(POPULAR.filter((p) => !recent.some((r) => r.toLowerCase() === p.toLowerCase())).slice(0, 5), "Popular right now", trend);
    open(body + (recent.length ? '<button class="omni-wipe" type="button" data-omni-wipe>Clear recent searches</button>' : ""));
    highlight(-1);
  }

  /* ── Suggestions ───────────────────────────────────────────────────── */
  /** Offline/instant answer drawn from the landing collection. */
  function localHits(q: string): Hit[] {
    const n = q.toLowerCase();
    return collection
      .filter((c) => `${c.name} ${c.trim} ${c.category} ${c.filters}`.toLowerCase().includes(n))
      .slice(0, 5)
      .map((c) => {
        const [, year = "2024"] = c.specs.find(([k]) => k === "Year") ?? [];
        return {
          id: c.id, make: c.name.split(" ")[0], model: c.name.split(" ").slice(1).join(" "),
          year: Number(year) || 2024, bodyType: c.specs.find(([k]) => k === "Body style")?.[1] ?? "Car",
          fuel: c.specs.find(([k]) => k === "Fuel")?.[1] ?? "Petrol",
          price: Number(c.price.replace(/[^\d.]/g, "")) * 1e6 || 0, images: [c.image],
        };
      });
  }

  let ctrl: AbortController | null = null;
  let timer = 0;

  async function suggest(q: string) {
    rows = [];
    // Show something immediately, then replace it with real stock.
    const instant = localHits(q);
    const head = `<button class="omni-row omni-row-term omni-row-go" type="button" role="option" aria-selected="false" id="omni-row-0" data-row="0">
        <span class="omni-row-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 4 4"/></svg></span>
        <span class="omni-row-main">Search for <b>${esc(q)}</b></span>
      </button>`;
    rows.push({ kind: "term", value: q, label: q });
    open(head + carRows(instant, q));
    highlight(-1);

    ctrl?.abort(); ctrl = new AbortController();
    try {
      const r = await api<{ items: Hit[]; total: number }>(`/public/vehicles?q=${encodeURIComponent(q)}&limit=6`, { signal: ctrl.signal });
      if (input.value.trim() !== q) return;
      rows = [{ kind: "term", value: q, label: q }];
      const list = r.items.length
        ? `<p class="omni-group">${r.total} match${r.total === 1 ? "" : "es"} in stock</p>${carRows(r.items, q)}`
        : `<p class="omni-group">No listing matches yet — searching takes you to the full marketplace</p>${carRows(instant, q)}`;
      open(head + list);
      highlight(-1);
    } catch (e) {
      if ((e as Error).name === "AbortError") return; // a newer keystroke won
      // Offline: the instant list already on screen is the answer.
    }
  }

  /* ── Events ────────────────────────────────────────────────────────── */
  input.addEventListener("input", () => {
    const q = input.value.trim();
    clearBtn.hidden = !input.value;
    clearTimeout(timer);
    if (!q) { openIdle(); return; }
    timer = window.setTimeout(() => suggest(q), 160);
  });

  input.addEventListener("focus", () => { if (!input.value.trim()) openIdle(); });

  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); if (panel.hidden) { input.value.trim() ? suggest(input.value.trim()) : openIdle(); } else highlight(active + 1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); highlight(active - 1); }
    else if (e.key === "Escape") { if (!panel.hidden) { e.preventDefault(); close(); } }
    else if (e.key === "Enter" && active >= 0) { e.preventDefault(); choose(active); }
  });

  function choose(i: number) {
    const row = rows[i];
    if (!row) return;
    if (row.kind === "car") { location.href = `/marketplace/?car=${encodeURIComponent(row.value)}`; return; }
    remember(row.value);
    location.href = `/marketplace/?q=${encodeURIComponent(row.value)}`;
  }

  panel.addEventListener("mousedown", (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-row]");
    if (el) { e.preventDefault(); choose(Number(el.dataset.row)); return; }
    if ((e.target as HTMLElement).closest("[data-omni-wipe]")) {
      e.preventDefault();
      try { localStorage.removeItem(RECENT_KEY); } catch { /* private mode */ }
      openIdle();
    }
  });
  panel.addEventListener("pointerover", (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-row]");
    if (el) highlight(Number(el.dataset.row));
  });

  clearBtn.addEventListener("click", () => { input.value = ""; clearBtn.hidden = true; input.focus(); openIdle(); });

  document.addEventListener("pointerdown", (e) => { if (!form.contains(e.target as Node)) close(); });

  form.addEventListener("submit", (e) => {
    const q = input.value.trim();
    if (!q) { e.preventDefault(); input.focus(); return; }
    remember(q);
    // Let the form navigate on its own (action="/marketplace/", name="q").
  });

  // "Surprise me" reuses the collection dialog the dark hero already wires up.
  lucky?.addEventListener("click", () => {
    const cards = [...document.querySelectorAll<HTMLElement>(".vehicle-card [data-car]")];
    const pick = cards[Math.floor(Math.random() * cards.length)];
    if (pick) pick.click(); else location.href = "/marketplace/";
  });

  // A live count is more persuasive than a claim, so only show it once it's real.
  api<{ total: number }>("/public/vehicles?limit=1")
    .then((r) => { if (statLine && r.total > 0) statLine.textContent = `${r.total.toLocaleString("en-LK")} car${r.total === 1 ? "" : "s"} listed by verified dealers`; })
    .catch(() => { /* leave the line empty rather than guess */ });
}

// The search hero only exists in the light theme's markup; in dark there is nothing to mount.
if (form && input && panel) mount(form, input, panel);
