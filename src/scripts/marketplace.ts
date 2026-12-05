import { getCurrentUser, getDemoState, listingOwner, formatLkr, escapeText, saveDemoState } from "./demo-store";
import type { Listing } from "../data/marketplace";

const grid = document.querySelector<HTMLElement>("#listing-grid");
const search = document.querySelector<HTMLInputElement>("#car-search");
const bodyFilter = document.querySelector<HTMLSelectElement>("#body-filter");
const fuelFilter = document.querySelector<HTMLSelectElement>("#fuel-filter");
const sort = document.querySelector<HTMLSelectElement>("#sort-cars");
const count = document.querySelector<HTMLElement>("#listing-count");
const empty = document.querySelector<HTMLElement>("#empty-state");
const inquiryDialog = document.querySelector<HTMLDialogElement>("#inquiry-dialog");
const detailDialog = document.querySelector<HTMLDialogElement>("#car-dialog");
let selectedListingId = "";
let savedIds = readShortlist();

function readShortlist(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem("xauto-demo-shortlist-v1") ?? "[]");
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

function getVisibleListings(): Listing[] {
  const state = getDemoState();
  const query = search?.value.trim().toLowerCase() ?? "";
  const result = state.listings.filter((car) => car.status === "active")
    .filter((car) => !query || `${car.title} ${car.make} ${car.model} ${car.description}`.toLowerCase().includes(query))
    .filter((car) => !bodyFilter?.value || car.body === bodyFilter.value)
    .filter((car) => !fuelFilter?.value || car.fuel === fuelFilter.value);
  if (sort?.value === "price-low") result.sort((a, b) => a.price - b.price);
  if (sort?.value === "price-high") result.sort((a, b) => b.price - a.price);
  if (sort?.value === "year") result.sort((a, b) => b.year - a.year);
  return result;
}

function render(): void {
  if (!grid) return;
  const state = getDemoState();
  const listings = getVisibleListings();
  if (count) count.textContent = `${listings.length} ${listings.length === 1 ? "car" : "cars"} available`;
  if (empty) empty.hidden = listings.length > 0;
  grid.innerHTML = listings.map((car) => {
    const vendor = escapeText(listingOwner(state, car));
    const fav = savedIds.includes(car.id);
    return `<article class="listing-card">
      <a class="listing-image" href="#car-${escapeText(car.id)}" data-detail="${escapeText(car.id)}"><img src="${escapeText(car.image)}" alt="${escapeText(car.title)}" loading="lazy"></a>
      <div class="listing-card-body"><div class="listing-card-top"><span class="listing-tag">${escapeText(car.year)} · ${escapeText(car.body)}</span><button class="favorite-button" type="button" data-favorite="${escapeText(car.id)}" aria-pressed="${fav}" aria-label="${fav ? "Remove from" : "Add to"} favourites">${fav ? "♥" : "♡"}</button></div>
        <h3><button class="text-button" type="button" data-detail="${escapeText(car.id)}">${escapeText(car.title)}</button></h3>
        <p class="listing-specs">${escapeText(car.mileage.toLocaleString("en-LK"))} km <span>·</span> ${escapeText(car.fuel)}</p>
        <strong class="listing-price">${escapeText(formatLkr(car.price))}</strong>
        <p class="seller-line">Listed by <strong>${vendor}</strong></p>
        <div class="listing-actions"><button class="button button-outline" type="button" data-detail="${escapeText(car.id)}">Details</button><button class="button button-red" type="button" data-inquire="${escapeText(car.id)}">Arrange a viewing</button></div>
      </div>
    </article>`;
  }).join("");
}

function openInquiry(id: string): void {
  const listing = getDemoState().listings.find((car) => car.id === id);
  if (!listing || !inquiryDialog) return;
  selectedListingId = listing.id;
  const input = document.querySelector<HTMLInputElement>("#inquiry-listing");
  const label = document.querySelector<HTMLElement>("#inquiry-car");
  const message = document.querySelector<HTMLElement>("#inquiry-message");
  if (input) input.value = listing.id;
  if (label) label.textContent = `${listing.title} · ${formatLkr(listing.price)} · Seller: ${listingOwner(getDemoState(), listing)}`;
  if (message) message.textContent = "";
  inquiryDialog.showModal();
}

function openDetails(id: string): void {
  const state = getDemoState();
  const listing = state.listings.find((car) => car.id === id && car.status === "active");
  const content = document.querySelector<HTMLElement>("#car-detail-content");
  if (!listing || !content || !detailDialog) return;
  content.innerHTML = `<div class="detail-grid"><img class="detail-image" src="${escapeText(listing.image)}" alt="${escapeText(listing.title)}"><div class="detail-copy">
    <p class="eyebrow">${escapeText(listing.year)} · ${escapeText(listing.body)} · ${escapeText(listing.fuel)}</p><h2 id="car-detail-title">${escapeText(listing.title)}</h2>
    <strong class="listing-price">${escapeText(formatLkr(listing.price))}</strong><p>${escapeText(listing.description)}</p>
    <dl class="detail-facts"><div><dt>Mileage</dt><dd>${escapeText(listing.mileage.toLocaleString("en-LK"))} km</dd></div><div><dt>Seller</dt><dd>${escapeText(listingOwner(state, listing))}</dd></div></dl>
    <button class="button button-red" type="button" data-inquire="${escapeText(listing.id)}">Ask this seller</button>
  </div></div>`;
  detailDialog.showModal();
}

search?.addEventListener("input", render);
bodyFilter?.addEventListener("change", render);
fuelFilter?.addEventListener("change", render);
sort?.addEventListener("change", render);
grid?.addEventListener("click", (event) => {
  const target = event.target as HTMLElement;
  const fav = target.closest<HTMLElement>("[data-favorite]");
  const detail = target.closest<HTMLElement>("[data-detail]");
  const inquiry = target.closest<HTMLElement>("[data-inquire]");
  if (fav?.dataset.favorite) {
    const id = fav.dataset.favorite;
    savedIds = savedIds.includes(id) ? savedIds.filter((saved) => saved !== id) : [...savedIds, id];
    try { localStorage.setItem("xauto-demo-shortlist-v1", JSON.stringify(savedIds)); } catch { /* favourites are optional */ }
    render();
  } else if (detail?.dataset.detail) openDetails(detail.dataset.detail);
  else if (inquiry?.dataset.inquire) openInquiry(inquiry.dataset.inquire);
});
detailDialog?.addEventListener("click", (event) => {
  const button = (event.target as HTMLElement).closest<HTMLElement>("[data-inquire]");
  if (button?.dataset.inquire) {
    detailDialog.close();
    openInquiry(button.dataset.inquire);
  }
});

document.querySelector<HTMLFormElement>("#inquiry-form")?.addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.currentTarget as HTMLFormElement;
  const data = new FormData(form);
  const state = getDemoState();
  const listing = state.listings.find((car) => car.id === String(data.get("listingId") || selectedListingId));
  const message = document.querySelector<HTMLElement>("#inquiry-message");
  if (!listing || !message) return;
  state.inquiries.unshift({
    id: `INQ-${Date.now()}`,
    listingId: listing.id,
    customerName: String(data.get("name") ?? "").trim(),
    customerEmail: String(data.get("email") ?? "").trim(),
    vendorId: listing.vendorId,
    message: String(data.get("message") ?? "").trim() || "I'd like to arrange a viewing.",
    createdAt: new Date().toISOString(),
  });
  if (!saveDemoState(state)) {
    message.textContent = "Could not save this demo enquiry. Browser storage may be unavailable.";
    return;
  }
  form.reset();
  message.textContent = "Enquiry saved in this browser demo. The listed seller can see it in their vendor workspace.";
});

window.addEventListener("xauto-demo-change", render);
render();
