import { ApiError, api, esc, lkrShort, me } from "../lib/api";
import { VEHICLE_TYPES, listingTag, specLine, typeSpec } from "../lib/vehicle-types";
import { photoAt, photoSrcset } from "../lib/photo";

interface Car {
  id: string; type?: string; condition?: string; make: string; model: string; variant?: string; year: number;
  bodyType?: string; fuel?: string; transmission?: string; engineCc?: number; mileage?: number;
  color?: string; price: number; images: string[]; description?: string; features?: string[]; location?: string;
  vendor?: { id: string; name: string; city?: string; phone?: string };
  /** Attribution for catalogue photos, aligned by index with images. */
  imageCredits?: { index: number; author: string; licence: string; source: string }[];
  /** What the photos show, when they are not the dealer's own. */
  photoBasis?: "model" | "similar" | "illustration";
}

const grid = document.querySelector<HTMLElement>("#listing-grid")!;
const search = document.querySelector<HTMLInputElement>("#car-search")!;
const bodyFilter = document.querySelector<HTMLSelectElement>("#body-filter")!;
const fuelFilter = document.querySelector<HTMLSelectElement>("#fuel-filter")!;
const conditionFilter = document.querySelector<HTMLSelectElement>("#condition-filter")!;
const typeTabs = document.querySelector<HTMLElement>(".type-tabs")!;
const sort = document.querySelector<HTMLSelectElement>("#sort-cars")!;
const count = document.querySelector<HTMLElement>("#listing-count")!;
const empty = document.querySelector<HTMLElement>("#empty-state")!;
const more = document.querySelector<HTMLButtonElement>("#load-more")!;
const inquiryDialog = document.querySelector<HTMLDialogElement>("#inquiry-dialog")!;
const detailDialog = document.querySelector<HTMLDialogElement>("#car-dialog")!;
const lkr = (n: number) => `LKR ${Math.round(n).toLocaleString("en-LK")}`;
const title = (c: Car) => `${c.year} ${c.make} ${c.model}${c.variant ? ` ${c.variant}` : ""}`;
const PLACEHOLDER = "/cars/ferrari.webp";

let cars: Car[] = [];
let page = 1, pages = 1, ctrl: AbortController | null = null;
let maxPrice = 0; // set from ?maxPrice=, cleared with the budget pill
let type = ""; // vehicle type id; "" = all

/** Body styles follow the type; with every type showing, they're grouped by type. */
function paintBodies() {
  const keep = bodyFilter.value;
  const groups = type ? [typeSpec(type)] : VEHICLE_TYPES;
  bodyFilter.innerHTML = `<option value="">All body styles</option>` + groups.map((t) => {
    const opts = t.bodies.filter((b) => b !== "Other").map((b) => `<option value="${esc(b)}">${esc(b)}</option>`).join("");
    return type ? opts : `<optgroup label="${esc(t.label)}">${opts}</optgroup>`;
  }).join("");
  if ([...bodyFilter.options].some((o) => o.value === keep)) bodyFilter.value = keep;
  const fuelField = document.querySelector<HTMLElement>("[data-fuel-field]")!;
  fuelField.hidden = !!type && !typeSpec(type).fuel;
  fuelField.parentElement!.classList.toggle("no-fuel", fuelField.hidden);
  if (fuelField.hidden) fuelFilter.value = "";
}
function setType(next: string, push = true) {
  type = VEHICLE_TYPES.some((t) => t.id === next) ? next : "";
  typeTabs.querySelectorAll<HTMLAnchorElement>("[data-type]").forEach((a) => (a.dataset.type === type ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  paintBodies();
  if (push) { const u = new URL(location.href); type ? u.searchParams.set("type", type) : u.searchParams.delete("type"); history.replaceState(null, "", u); }
}
const noun = (n: number) => (type ? (n === 1 ? typeSpec(type).one.toLowerCase() : typeSpec(type).label.toLowerCase()) : n === 1 ? "vehicle" : "vehicles");
let savedIds: string[] = (() => { try { const v = JSON.parse(localStorage.getItem("xauto-shortlist") ?? "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; } catch { return []; } })();

async function load(reset = true) {
  if (reset) { page = 1; cars = []; }
  ctrl?.abort(); ctrl = new AbortController();
  const params = new URLSearchParams({ page: String(page), limit: "24", sort: sort.value, ...(search.value.trim() && { q: search.value.trim() }), ...(type && { type }), ...(conditionFilter.value && { condition: conditionFilter.value }), ...(bodyFilter.value && { body: bodyFilter.value }), ...(fuelFilter.value && { fuel: fuelFilter.value }), ...(maxPrice > 0 && { maxPrice: String(maxPrice) }) });
  if (reset) count.textContent = `Loading ${noun(2)}…`;
  try {
    const r = await api<{ items: Car[]; total: number; pages: number }>(`/public/vehicles?${params}`, { signal: ctrl.signal });
    cars = reset ? r.items : [...cars, ...r.items];
    pages = r.pages;
    count.textContent = `${r.total.toLocaleString("en-LK")} ${noun(r.total)} available`;
    render();
  } catch (e) {
    if ((e as Error).name === "AbortError") return;
    count.textContent = e instanceof ApiError ? e.message : "Couldn't load listings. Please try again.";
  }
}

function render() {
  empty.hidden = cars.length > 0;
  more.hidden = page >= pages;
  grid.innerHTML = cars.map((c) => {
    const fav = savedIds.includes(c.id);
    return `<article class="listing-card">
      <a class="listing-image" href="?car=${esc(c.id)}" data-detail="${esc(c.id)}"><img src="${esc(photoAt(c.images[0], 500) || PLACEHOLDER)}" srcset="${esc(photoSrcset(c.images[0], 500))}" alt="${esc(title(c))}" loading="lazy" referrerpolicy="no-referrer"></a>
      <div class="listing-card-body"><div class="listing-card-top"><span class="listing-tag">${esc(listingTag(c))}</span><button class="favorite-button" type="button" data-favorite="${esc(c.id)}" aria-pressed="${fav}" aria-label="${fav ? "Remove from" : "Add to"} favourites">${fav ? "♥" : "♡"}</button></div>
        <h3><button class="text-button" type="button" data-detail="${esc(c.id)}">${esc(title(c))}</button></h3>
        <p class="listing-specs">${specLine(c).map(esc).join(" <span>·</span> ")}</p>
        <strong class="listing-price">${esc(lkr(c.price))}</strong>
        <p class="seller-line">Listed by <strong>${esc(c.vendor?.name ?? "xauto.lk dealer")}</strong>${c.vendor?.city ? ` · ${esc(c.vendor.city)}` : ""}</p>
        <div class="listing-actions"><button class="button button-outline" type="button" data-detail="${esc(c.id)}">Details</button><button class="button button-red" type="button" data-inquire="${esc(c.id)}">Arrange a viewing</button></div>
      </div>
    </article>`;
  }).join("");
}

let selected: Car | null = null;
async function openInquiry(c: Car) {
  selected = c;
  (document.querySelector("#inquiry-listing") as HTMLInputElement).value = c.id;
  document.querySelector("#inquiry-car")!.textContent = `${title(c)} · ${lkr(c.price)} · ${c.vendor?.name ?? ""}`;
  document.querySelector("#inquiry-message")!.textContent = "";
  const form = document.querySelector<HTMLFormElement>("#inquiry-form")!;
  // Signed-in buyers get their details prefilled, and the enquiry shows up under their account.
  const u = await me();
  if (u) {
    const set = (n: string, v?: string) => { const el = form.elements.namedItem(n) as HTMLInputElement; if (!el.value && v) el.value = v; };
    set("name", u.name); set("email", u.email); set("phone", u.phone);
  }
  inquiryDialog.showModal();
}

async function openDetails(id: string) {
  let c: Car;
  try { c = (await api<{ vehicle: Car }>(`/public/vehicles/${id}`)).vehicle; }
  catch { count.textContent = "That listing is no longer available."; return; }
  const content = document.querySelector<HTMLElement>("#car-detail-content")!;
  const shots = c.images.length ? c.images : [PLACEHOLDER];
  content.innerHTML = `<div class="detail-grid">${galleryHtml(shots, title(c), c.photoBasis)}<div class="detail-copy">
    <p class="eyebrow">${esc(listingTag(c))}</p><h2 id="car-detail-title">${esc(title(c))}</h2>
    <strong class="listing-price">${esc(lkr(c.price))}</strong>${c.description ? `<p style="white-space:pre-line">${esc(c.description)}</p>` : ""}
    ${c.features?.length ? `<p class="muted">${c.features.map(esc).join(" · ")}</p>` : ""}
    <dl class="detail-facts">${facts(c)}${c.color ? `<div><dt>Colour</dt><dd>${esc(c.color)}</dd></div>` : ""}<div><dt>Dealer</dt><dd>${esc(c.vendor?.name ?? "—")}${c.vendor?.city ? `, ${esc(c.vendor.city)}` : ""}</dd></div>${c.vendor?.phone ? `<div><dt>Phone</dt><dd><a href="tel:${esc(c.vendor.phone)}">${esc(c.vendor.phone)}</a></dd></div>` : ""}</dl>
    <button class="button button-red" type="button" data-inquire="${esc(c.id)}">Ask this dealer</button>
  </div></div>`;
  detailDialog.querySelector<HTMLElement>("[data-inquire]")!.onclick = () => { detailDialog.close(); openInquiry(c); };
  wireGallery(content.querySelector<HTMLElement>("[data-gallery]")!, shots, c.imageCredits ?? []);
  detailDialog.showModal();
}

/* ── Photo gallery ────────────────────────────────────────────────────── */
interface Credit { index: number; author: string; licence: string; source: string }

/** A big photo with a thumbnail rail, plus whatever the photo's licence obliges us to say. */
function galleryHtml(shots: readonly string[], label: string, basis?: Car["photoBasis"]): string {
  // Say plainly what the buyer is looking at. A borrowed photo passed off as the actual
  // vehicle wastes a viewing trip and is the fastest way to lose trust in a listing.
  const note = basis === "model" ? "Photo of this model, not of this vehicle — ask the dealer for pictures of the actual unit."
    : basis === "similar" ? "Photo of a similar machine — ask the dealer for pictures of the actual unit."
      : basis === "illustration" ? "Illustration, not a photo — ask the dealer for pictures of the actual unit."
        : "";
  const many = shots.length > 1;
  return `<div class="gallery" data-gallery>
    <div class="gal-stage">
      <img class="detail-image" data-main src="${esc(shots[0])}" alt="${esc(label)}" referrerpolicy="no-referrer">
      ${many ? `<button type="button" class="gal-nav prev" data-step="-1" aria-label="Previous photo">‹</button>
      <button type="button" class="gal-nav next" data-step="1" aria-label="Next photo">›</button>
      <span class="gal-pos" data-pos>1 / ${shots.length}</span>` : ""}
    </div>
    ${many ? `<div class="gal-thumbs" data-thumbs>${shots.map((src, i) => `<button type="button" class="gal-thumb" data-go="${i}" aria-label="Photo ${i + 1}" aria-current="${i === 0}"><img src="${esc(photoAt(src, 250))}" alt="" loading="lazy" referrerpolicy="no-referrer"></button>`).join("")}</div>` : ""}
    <p class="gal-note">${note ? `<span>${esc(note)}</span>` : ""}<span data-credit></span></p>
  </div>`;
}

function wireGallery(root: HTMLElement, shots: readonly string[], credits: Credit[]) {
  const main = root.querySelector<HTMLImageElement>("[data-main]")!;
  const pos = root.querySelector<HTMLElement>("[data-pos]");
  const thumbs = [...root.querySelectorAll<HTMLButtonElement>("[data-go]")];
  const credit = root.querySelector<HTMLElement>("[data-credit]");
  let at = 0;

  // A listing can outlive a photo host, and a dead image in the hero looks like a broken site.
  root.addEventListener("error", (e) => {
    const img = e.target as HTMLImageElement;
    if (img.tagName === "IMG" && img.src !== PLACEHOLDER) img.src = PLACEHOLDER;
  }, true);

  function show(n: number) {
    at = (n + shots.length) % shots.length;
    main.src = shots[at];
    if (pos) pos.textContent = `${at + 1} / ${shots.length}`;
    if (credit) {
      // CC BY and CC BY-SA both require the author and the licence to appear with the photo,
      // so the credit follows whichever one is on screen.
      const c = credits.find((x) => x.index === at);
      credit.innerHTML = c
        ? `Photo: <a href="${esc(c.source)}" target="_blank" rel="noopener nofollow">${esc(c.author)}</a> · ${esc(c.licence)}`
        : "";
    }
    thumbs.forEach((b, i) => b.setAttribute("aria-current", String(i === at)));
    thumbs[at]?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
    // Warm the next one so stepping through feels instant.
    if (shots.length > 1) new Image().src = shots[(at + 1) % shots.length];
  }

  root.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    const step = t.closest<HTMLElement>("[data-step]");
    const go = t.closest<HTMLElement>("[data-go]");
    if (step) show(at + Number(step.dataset.step));
    else if (go) show(Number(go.dataset.go));
    else if (t === main && shots.length > 1) show(at + 1);
  });

  step = shots.length > 1 ? (d) => show(at + d) : null;
  // The markup ships showing photo 1; this paints the credit that belongs to it.
  show(0);
  if (shots.length > 1) new Image().src = shots[1];
}

/** The gallery currently in the detail dialog, so the arrow keys have one owner. */
let step: ((delta: number) => void) | null = null;
detailDialog.addEventListener("keydown", (e) => {
  if (!step || e.altKey || e.metaKey || e.ctrlKey) return;
  if (e.key === "ArrowLeft") { e.preventDefault(); step(-1); }
  if (e.key === "ArrowRight") { e.preventDefault(); step(1); }
});
detailDialog.addEventListener("close", () => { step = null; });

/** Only the facts that apply to this vehicle type. */
function facts(c: Car) {
  const t = typeSpec(c.type);
  const rows: [string, string | undefined | false][] = [
    ["Condition", c.condition],
    ["Engine", t.engine && c.engineCc ? `${c.engineCc.toLocaleString("en-LK")} cc` : undefined],
    ["Mileage", t.mileage && c.mileage != null ? `${c.mileage.toLocaleString("en-LK")} km` : undefined],
    ["Fuel", t.fuel && c.fuel], ["Transmission", t.gearbox && c.transmission],
  ];
  return rows.filter(([, v]) => v).map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v as string)}</dd></div>`).join("");
}

let t: ReturnType<typeof setTimeout>;
search.addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => load(), 300); });
[bodyFilter, fuelFilter, conditionFilter, sort].forEach((el) => el.addEventListener("change", () => load()));
typeTabs.addEventListener("click", (e) => {
  const a = (e.target as HTMLElement).closest<HTMLAnchorElement>("[data-type]");
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault();
  setType(a.dataset.type ?? "");
  load();
});
more.addEventListener("click", () => { page++; load(false); });
grid.addEventListener("click", (event) => {
  const target = event.target as HTMLElement;
  const fav = target.closest<HTMLElement>("[data-favorite]");
  const detail = target.closest<HTMLElement>("[data-detail]");
  const inquiry = target.closest<HTMLElement>("[data-inquire]");
  if (fav) {
    const id = fav.dataset.favorite!;
    savedIds = savedIds.includes(id) ? savedIds.filter((s) => s !== id) : [...savedIds, id];
    try { localStorage.setItem("xauto-shortlist", JSON.stringify(savedIds)); } catch { /* optional */ }
    render();
  } else if (detail) { event.preventDefault(); openDetails(detail.dataset.detail!); }
  else if (inquiry) { const c = cars.find((x) => x.id === inquiry.dataset.inquire); if (c) openInquiry(c); }
});

document.querySelector<HTMLFormElement>("#inquiry-form")!.addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget as HTMLFormElement;
  const msg = document.querySelector<HTMLElement>("#inquiry-message")!;
  const g = (n: string) => (form.elements.namedItem(n) as HTMLInputElement).value.trim();
  if (g("name").length < 2) { msg.textContent = "Enter your name."; return; }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(g("email"))) { msg.textContent = "Enter a valid email address."; return; }
  const btn = form.querySelector<HTMLButtonElement>("button[type=submit]")!;
  btn.disabled = true; msg.textContent = "Sending…";
  try {
    const r = await api<{ reference: string; message: string }>("/public/inquiries", { body: {
      vehicleId: g("vehicleId"), vehicleLabel: selected ? title(selected) : undefined, name: g("name"), email: g("email"),
      phone: g("phone") || undefined, message: g("message") || "I'd like to arrange a viewing.", source: "marketplace", website: g("website"),
    } });
    form.reset();
    msg.textContent = `${r.message} Reference ${r.reference}.`;
  } catch (e) {
    msg.textContent = e instanceof ApiError ? (Object.values(e.fields)[0] ?? e.message) : "Couldn't send. Please try again.";
  }
  btn.disabled = false;
});

/* Arrive with filters already set: the landing search bar and its category chips link here. */
const incoming = new URLSearchParams(location.search);
const pick = (sel: HTMLSelectElement, value: string | null) => {
  if (value && [...sel.options].some((o) => (o.value || o.text) === value)) sel.value = value;
};
search.value = incoming.get("q") ?? "";
setType(incoming.get("type") ?? "", false);
pick(bodyFilter, incoming.get("body"));
pick(conditionFilter, incoming.get("condition"));
pick(fuelFilter, incoming.get("fuel"));
pick(sort, incoming.get("sort"));
// maxPrice has no control of its own, so it gets a removable pill next to the count.
maxPrice = Math.max(0, Number(incoming.get("maxPrice")) || 0);
const budgetPill = document.createElement("button");
budgetPill.type = "button";
budgetPill.className = "budget-pill";
count.after(budgetPill);
function syncBudget() {
  budgetPill.hidden = maxPrice <= 0;
  if (maxPrice > 0) {
    budgetPill.innerHTML = `Under ${esc(lkrShort(maxPrice))} <span aria-hidden="true">✕</span>`;
    budgetPill.setAttribute("aria-label", `Remove the under ${lkrShort(maxPrice)} price filter`);
  }
}
budgetPill.addEventListener("click", () => { maxPrice = 0; syncBudget(); load(); });
syncBudget();

load();
const deepLink = incoming.get("car");
if (deepLink && /^[a-f0-9]{24}$/i.test(deepLink)) openDetails(deepLink);
