import { esc } from "./core";

export interface Series { key: string; label: string; color: string }

/**
 * Series colours live in CSS so light and dark each get their own validated pair
 * (both checked for CVD separation and contrast against their surface).
 */
export function seriesColor(n: 1 | 2): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(`--series-${n}`).trim();
  return v || (n === 1 ? "#ff3350" : "#338ced");
}
type Row = Record<string, number | string>;

const monthLabel = (m: string) => {
  const [y, mo] = m.split("-").map(Number);
  return new Date(y, mo - 1, 1).toLocaleDateString("en-LK", { month: "short" });
};

function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}

/**
 * Multi-series line chart on ONE shared axis. Legend + direct end labels (≤4 series),
 * crosshair tooltip, and a table view so identity never rests on color alone.
 */
export function lineChart(host: HTMLElement, o: { rows: Row[]; x: string; series: Series[]; format: (n: number) => string; axisFormat: (n: number) => string; label: string }) {
  const W = 680, H = 250, L = 52, R = 92, T = 14, B = 28;
  const iw = W - L - R, ih = H - T - B;
  const vals = o.rows.flatMap((r) => o.series.map((s) => Number(r[s.key]) || 0));
  const min = Math.min(0, ...vals);
  const max = niceMax(Math.max(...vals, 1));
  const lo = min < 0 ? -niceMax(-min) : 0;
  const y = (v: number) => T + ih - ((v - lo) / (max - lo)) * ih;
  const n = o.rows.length;
  const x = (i: number) => L + (n <= 1 ? iw / 2 : (i / (n - 1)) * iw);
  const ticks = 4;
  const grid = Array.from({ length: ticks + 1 }, (_, i) => lo + ((max - lo) * i) / ticks);

  const paths = o.series.map((s) => {
    const pts = o.rows.map((r, i) => [x(i), y(Number(r[s.key]) || 0)] as const);
    const d = pts.map(([px, py], i) => `${i ? "L" : "M"}${px.toFixed(1)},${py.toFixed(1)}`).join("");
    const area = `${d}L${x(n - 1).toFixed(1)},${y(Math.max(lo, 0)).toFixed(1)}L${x(0).toFixed(1)},${y(Math.max(lo, 0)).toFixed(1)}Z`;
    return { s, d, area, last: pts[pts.length - 1] };
  });
  // Nudge end labels apart if they collide.
  const ends = paths.map((p) => ({ p, y: p.last?.[1] ?? 0 })).sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 15) ends[i].y = ends[i - 1].y + 15;

  host.classList.add("chart");
  host.innerHTML = `
    <div class="chart-legend" aria-hidden="true">${o.series.map((s) => `<span style="--c:${s.color}"><i></i>${esc(s.label)}</span>`).join("")}</div>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.label)}">
      ${grid.map((g) => `<line class="${g === 0 ? "baseline" : "gridline"}" x1="${L}" x2="${W - R}" y1="${y(g)}" y2="${y(g)}"/><text class="tick" x="${L - 8}" y="${y(g) + 4}" text-anchor="end">${esc(o.axisFormat(g))}</text>`).join("")}
      ${o.rows.map((r, i) => `<text class="tick" x="${x(i)}" y="${H - 8}" text-anchor="middle">${esc(monthLabel(String(r[o.x])))}</text>`).join("")}
      ${paths.map((p) => `<path class="area" d="${p.area}" fill="${p.s.color}"/>`).join("")}
      ${paths.map((p) => `<path class="series-line" d="${p.d}" stroke="${p.s.color}"/>`).join("")}
      ${ends.map(({ p, y: ly }) => p.last ? `<circle class="marker" cx="${p.last[0]}" cy="${p.last[1]}" r="4.5" fill="${p.s.color}"/><text class="end-label" x="${p.last[0] + 10}" y="${ly + 4}">${esc(p.s.label)}</text>` : "").join("")}
      <g class="hover" visibility="hidden">
        <line class="crosshair" y1="${T}" y2="${T + ih}"/>
        ${o.series.map((s) => `<circle class="marker" r="5" fill="${s.color}" data-k="${s.key}"/>`).join("")}
      </g>
      <rect x="${L}" y="${T}" width="${iw}" height="${ih}" fill="transparent" data-hit/>
    </svg>
    <div class="tip" role="presentation"></div>
    <button class="table-toggle" type="button" aria-expanded="false">Show as table</button>
    <div class="data-table tbl-wrap" hidden><table class="tbl"><thead><tr><th>Month</th>${o.series.map((s) => `<th class="num">${esc(s.label)}</th>`).join("")}</tr></thead>
      <tbody>${o.rows.map((r) => `<tr><td>${esc(monthLabel(String(r[o.x])))} ${String(r[o.x]).slice(0, 4)}</td>${o.series.map((s) => `<td class="num">${esc(o.format(Number(r[s.key]) || 0))}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;

  const svg = host.querySelector("svg")!;
  const hover = svg.querySelector<SVGGElement>(".hover")!;
  const cross = hover.querySelector("line")!;
  const tip = host.querySelector<HTMLElement>(".tip")!;
  const hit = svg.querySelector("[data-hit]")!;
  const move = (e: PointerEvent) => {
    const rect = svg.getBoundingClientRect();
    const sx = ((e.clientX - rect.left) / rect.width) * W;
    const i = Math.max(0, Math.min(n - 1, Math.round(((sx - L) / iw) * (n - 1))));
    const r = o.rows[i];
    if (!r) return;
    hover.setAttribute("visibility", "visible");
    cross.setAttribute("x1", String(x(i))); cross.setAttribute("x2", String(x(i)));
    hover.querySelectorAll<SVGCircleElement>("circle").forEach((c) => { c.setAttribute("cx", String(x(i))); c.setAttribute("cy", String(y(Number(r[c.dataset.k!]) || 0))); });
    tip.innerHTML = `<b>${esc(monthLabel(String(r[o.x])))} ${String(r[o.x]).slice(0, 4)}</b>${o.series.map((s) => `<div class="r"><span><i style="--c:${s.color}"></i>${esc(s.label)}</span><em>${esc(o.format(Number(r[s.key]) || 0))}</em></div>`).join("")}`;
    tip.style.left = `${(x(i) / W) * rect.width}px`;
    tip.style.top = `${(Math.min(...o.series.map((s) => y(Number(r[s.key]) || 0))) / H) * rect.height + 30}px`;
    tip.classList.add("show");
  };
  hit.addEventListener("pointermove", move as EventListener);
  hit.addEventListener("pointerdown", move as EventListener);
  hit.addEventListener("pointerleave", () => { hover.setAttribute("visibility", "hidden"); tip.classList.remove("show"); });
  tableToggle(host);
}

/** Horizontal magnitude bars: one hue, sorted, value labels in text ink. */
export function hbars(host: HTMLElement, items: { label: string; value: number; note?: string; display?: string }[], format: (n: number) => string, empty = "No data yet.") {
  if (!items.length) { host.innerHTML = `<div class="empty">${esc(empty)}</div>`; return; }
  const max = Math.max(...items.map((i) => i.value), 1);
  host.innerHTML = `<div class="hbars">${items.map((i) => `<div class="hbar" title="${esc(`${i.label}: ${i.display ?? format(i.value)}${i.note ? ` · ${i.note}` : ""}`)}">
      <span class="lbl">${esc(i.label)}</span><span class="track"><span class="fill" style="width:0"></span></span><span class="val">${esc(i.display ?? format(i.value))}</span></div>`).join("")}</div>`;
  requestAnimationFrame(() => host.querySelectorAll<HTMLElement>(".fill").forEach((f, k) => (f.style.width = `${(items[k].value / max) * 100}%`)));
}

function tableToggle(host: HTMLElement) {
  const btn = host.querySelector<HTMLButtonElement>(".table-toggle")!;
  const tbl = host.querySelector<HTMLElement>(".data-table")!;
  btn.addEventListener("click", () => {
    tbl.hidden = !tbl.hidden;
    btn.setAttribute("aria-expanded", String(!tbl.hidden));
    btn.textContent = tbl.hidden ? "Show as table" : "Hide table";
  });
}
