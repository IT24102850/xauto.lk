import { ApiError, api, esc, lkrShort, me } from "../lib/api";

interface Car {
  id: string; make: string; model: string; variant?: string; year: number; bodyType: string; fuel: string; transmission: string; mileage: number;
  color?: string; price: number; images: string[]; description?: string; features?: string[]; location?: string;
  vendor?: { id: string; name: string; city?: string; phone?: string };
}

const grid = document.querySelector<HTMLElement>("#listing-grid")!;
const search = document.querySelector<HTMLInputElement>("#car-search")!;
const bodyFilter = document.querySelector<HTMLSelectElement>("#body-filter")!;
const fuelFilter = document.querySelector<HTMLSelectElement>("#fuel-filter")!;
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
let savedIds: string[] = (() => { try { const v = JSON.parse(localStorage.getItem("xauto-shortlist") ?? "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; } catch { return []; } })();

async function load(reset = true) {
  if (reset) { page = 1; cars = []; }
  ctrl?.abort(); ctrl = new AbortController();
  const params = new URLSearchParams({ page: String(page), limit: "24", sort: sort.value, ...(search.value.trim() && { q: search.value.trim() }), ...(bodyFilter.value && { body: bodyFilter.value }), ...(fuelFilter.value && { fuel: fuelFilter.value }), ...(maxPrice > 0 && { maxPrice: String(maxPrice) }) });
  if (reset) count.textContent = "Loading cars…";
  try {
    const r = await api<{ items: Car[]; total: number; pages: number }>(`/public/vehicles?${params}`, { signal: ctrl.signal });
    cars = reset ? r.items : [...cars, ...r.items];
    pages = r.pages;
    count.textContent = `${r.total} ${r.total === 1 ? "car" : "cars"} available`;
    render();
  } catch (e) {
    if ((e as Error).name === "AbortError") return;
    count.textContent = e instanceof ApiError ? e.message : "Couldn't load cars. Please try again.";
  }
}

function render() {
  empty.hidden = cars.length > 0;
  more.hidden = page >= pages;
  grid.innerHTML = cars.map((c) => {
    const fav = savedIds.includes(c.id);
    return `<article class="listing-card">
      <a class="listing-image" href="?car=${esc(c.id)}" data-detail="${esc(c.id)}"><img src="${esc(c.images[0] ?? PLACEHOLDER)}" alt="${esc(title(c))}" loading="lazy" referrerpolicy="no-referrer"></a>
      <div class="listing-card-body"><div class="listing-card-top"><span class="listing-tag">${esc(c.year)} · ${esc(c.bodyType)}</span><button class="favorite-button" type="button" data-favorite="${esc(c.id)}" aria-pressed="${fav}" aria-label="${fav ? "Remove from" : "Add to"} favourites">${fav ? "♥" : "♡"}</button></div>
        <h3><button class="text-button" type="button" data-detail="${esc(c.id)}">${esc(title(c))}</button></h3>
        <p class="listing-specs">${esc(c.mileage.toLocaleString("en-LK"))} km <span>·</span> ${esc(c.fuel)} <span>·</span> ${esc(c.transmission)}</p>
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
  catch { count.textContent = "That car is no longer available."; return; }
  const content = document.querySelector<HTMLElement>("#car-detail-content")!;
  content.innerHTML = `<div class="detail-grid"><img class="detail-image" src="${esc(c.images[0] ?? PLACEHOLDER)}" alt="${esc(title(c))}" referrerpolicy="no-referrer"><div class="detail-copy">
    <p class="eyebrow">${esc(c.year)} · ${esc(c.bodyType)} · ${esc(c.fuel)} · ${esc(c.transmission)}</p><h2 id="car-detail-title">${esc(title(c))}</h2>
    <strong class="listing-price">${esc(lkr(c.price))}</strong>${c.description ? `<p style="white-space:pre-line">${esc(c.description)}</p>` : ""}
    ${c.features?.length ? `<p class="muted">${c.features.map(esc).join(" · ")}</p>` : ""}
    <dl class="detail-facts"><div><dt>Mileage</dt><dd>${esc(c.mileage.toLocaleString("en-LK"))} km</dd></div>${c.color ? `<div><dt>Colour</dt><dd>${esc(c.color)}</dd></div>` : ""}<div><dt>Dealer</dt><dd>${esc(c.vendor?.name ?? "—")}${c.vendor?.city ? `, ${esc(c.vendor.city)}` : ""}</dd></div>${c.vendor?.phone ? `<div><dt>Phone</dt><dd><a href="tel:${esc(c.vendor.phone)}">${esc(c.vendor.phone)}</a></dd></div>` : ""}</dl>
    ${c.images.length > 1 ? `<div style="display:flex;gap:6px;overflow-x:auto;margin:10px 0">${c.images.slice(1, 8).map((src) => `<img src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer" style="height:60px;border-radius:6px">`).join("")}</div>` : ""}
    <button class="button button-red" type="button" data-inquire="${esc(c.id)}">Ask this dealer</button>
  </div></div>`;
  detailDialog.querySelector<HTMLElement>("[data-inquire]")!.onclick = () => { detailDialog.close(); openInquiry(c); };
  detailDialog.showModal();
}

let t: ReturnType<typeof setTimeout>;
search.addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => load(), 300); });
[bodyFilter, fuelFilter, sort].forEach((el) => el.addEventListener("change", () => load()));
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
pick(bodyFilter, incoming.get("body"));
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
