import { getCurrentUser, getDemoState, saveDemoState, formatLkr, escapeText } from "./demo-store";
import type { DemoState, Listing } from "../data/marketplace";

const current = getCurrentUser();
const required = document.querySelector<HTMLElement>("[data-required-role='vendor']");
const panel = document.querySelector<HTMLElement>("#vendor-panel");
const stats = document.querySelector<HTMLElement>("#vendor-stats");
let activeTab = "inventory";

if (required && (!current || current.role !== "vendor")) {
  location.replace(current ? current.role === "admin" ? "/admin/" : "/marketplace/" : `/auth/?next=${encodeURIComponent("/vendor/")}`);
} else if (required) required.hidden = false;

document.querySelectorAll<HTMLButtonElement>("[data-sign-out]").forEach((button) => {
  button.addEventListener("click", () => { sessionStorage.removeItem("xauto-demo-session-v1"); location.assign("/"); });
});

function ownedListings(state: DemoState): Listing[] {
  return state.listings.filter((car) => car.vendorId === current?.id);
}

function renderStats(state: DemoState): void {
  if (!stats || !current) return;
  const listings = ownedListings(state);
  const inquiries = state.inquiries.filter((item) => item.vendorId === current.id);
  const orders = state.orders.filter((item) => item.vendorId === current.id);
  stats.innerHTML = [
    ["Active listings", String(listings.filter((item) => item.status === "active").length), "Visible in the public demo"],
    ["Waiting for review", String(listings.filter((item) => item.status === "pending").length), "Submitted to site owner"],
    ["New enquiries", String(inquiries.length), "Customer conversations"],
    ["Open orders", String(orders.filter((item) => item.status !== "completed").length), "Demo follow-ups"],
  ].map(([label, value, note]) => `<article class="stat-card"><span>${label}</span><strong>${value}</strong><small>${note}</small></article>`).join("");
}

function inventoryView(state: DemoState): string {
  const listings = ownedListings(state);
  return `<div class="panel-heading"><div><p class="eyebrow">Manage your stock</p><h2>My inventory</h2><p class="muted">Only listings assigned to your signed-in demo vendor profile are shown here.</p></div><button class="button button-red" type="button" data-add-listing>Add a car</button></div>
    ${listings.length ? `<div class="table-wrap"><table><thead><tr><th>Vehicle</th><th>Price</th><th>Status</th><th>Actions</th></tr></thead><tbody>${listings.map((car) => `<tr><td><strong>${escapeText(car.title)}</strong><small>${escapeText(car.year)} · ${escapeText(car.mileage.toLocaleString("en-LK"))} km</small></td><td>${escapeText(formatLkr(car.price))}</td><td><span class="status-pill status-${escapeText(car.status)}">${escapeText(car.status)}</span></td><td class="table-actions"><button type="button" data-edit-listing="${escapeText(car.id)}">Edit</button><button type="button" data-listing-action="review" data-id="${escapeText(car.id)}">Submit for review</button><button type="button" data-listing-action="sold" data-id="${escapeText(car.id)}">Mark sold</button><button type="button" class="danger-text" data-listing-action="delete" data-id="${escapeText(car.id)}">Delete</button></td></tr>`).join("")}</tbody></table></div>` : `<div class="empty-panel"><h3>No cars listed yet</h3><p>Add your first demo vehicle to get started.</p><button class="button button-red" type="button" data-add-listing>Add a car</button></div>`}`;
}

function inquiriesView(state: DemoState): string {
  const inquiries = state.inquiries.filter((item) => item.vendorId === current?.id);
  return `<div class="panel-heading"><div><p class="eyebrow">Customer conversations</p><h2>Enquiries</h2></div></div>${inquiries.length ? `<div class="record-list">${inquiries.map((item) => {
    const car = state.listings.find((listing) => listing.id === item.listingId);
    return `<article class="record-card"><div><h3>${escapeText(car?.title ?? "Vehicle listing")}</h3><p>${escapeText(item.message)}</p></div><div><strong>${escapeText(item.customerName)}</strong><a href="mailto:${escapeText(item.customerEmail)}">${escapeText(item.customerEmail)}</a><small>${escapeText(new Date(item.createdAt).toLocaleDateString("en-LK"))}</small></div></article>`;
  }).join("")}</div>` : `<div class="empty-panel"><h3>No enquiries yet</h3><p>Customer messages about your active vehicles will appear here.</p></div>`}`;
}

function ordersView(state: DemoState): string {
  const orders = state.orders.filter((item) => item.vendorId === current?.id);
  return `<div class="panel-heading"><div><p class="eyebrow">Sales follow-up</p><h2>Orders & bookings</h2></div></div>${orders.length ? `<div class="table-wrap"><table><thead><tr><th>Reference</th><th>Vehicle & customer</th><th>Status</th><th>Update</th></tr></thead><tbody>${orders.map((item) => `<tr><td>${escapeText(item.id)}<small>${escapeText(new Date(item.createdAt).toLocaleDateString("en-LK"))}</small></td><td><strong>${escapeText(state.listings.find((car) => car.id === item.listingId)?.title ?? "Vehicle")}</strong><small>${escapeText(item.customerName)} · ${escapeText(item.customerEmail)}</small></td><td><span class="status-pill">${escapeText(item.status)}</span></td><td><select aria-label="Update ${escapeText(item.id)} status" data-order-status="${escapeText(item.id)}"><option value="new" ${item.status === "new" ? "selected" : ""}>New</option><option value="contacted" ${item.status === "contacted" ? "selected" : ""}>Contacted</option><option value="completed" ${item.status === "completed" ? "selected" : ""}>Completed</option></select></td></tr>`).join("")}</tbody></table></div>` : `<div class="empty-panel"><h3>No orders</h3><p>Demo booking requests for your listings will be shown here.</p></div>`}`;
}

function analyticsView(state: DemoState): string {
  const listings = ownedListings(state);
  const active = listings.filter((car) => car.status === "active").length;
  const inquiries = state.inquiries.filter((item) => item.vendorId === current?.id).length;
  const orders = state.orders.filter((item) => item.vendorId === current?.id).length;
  const max = Math.max(1, active, inquiries, orders);
  return `<div class="panel-heading"><div><p class="eyebrow">Local sample data</p><h2>Store activity</h2><p class="muted">These illustrative counts are not connected to a live analytics service.</p></div></div><div class="analytics-card"><div class="bar-row"><span>Active cars</span><i style="--bar:${Math.round(active / max * 100)}%"></i><strong>${active}</strong></div><div class="bar-row"><span>Enquiries</span><i style="--bar:${Math.round(inquiries / max * 100)}%"></i><strong>${inquiries}</strong></div><div class="bar-row"><span>Orders</span><i style="--bar:${Math.round(orders / max * 100)}%"></i><strong>${orders}</strong></div></div>`;
}

function profileView(): string {
  if (!current) return "";
  return `<div class="panel-heading"><div><p class="eyebrow">Your dealership</p><h2>Profile & settings</h2></div></div><form id="vendor-profile-form" class="stack-form profile-form"><label>Contact name<input name="name" required value="${escapeText(current.name)}"></label><label>Dealership name<input name="vendorName" required value="${escapeText(current.vendorName ?? "")}"></label><label>Contact email<input name="email" type="email" required value="${escapeText(current.email)}"></label><button class="button button-red" type="submit">Save demo profile</button><p class="form-message" id="profile-message" role="status"></p></form><p class="profile-note">Changes are stored only in this browser demo; they are not sent to xauto.lk.</p>`;
}

function render(): void {
  const state = getDemoState();
  renderStats(state);
  const sections: Record<string, (snapshot: DemoState) => string> = {
    inventory: inventoryView,
    inquiries: inquiriesView,
    orders: ordersView,
    analytics: analyticsView,
    profile: profileView,
  };
  if (panel) panel.innerHTML = sections[activeTab](state);
  document.querySelectorAll<HTMLButtonElement>("[data-vendor-tab]").forEach((button) => {
    const active = button.dataset.vendorTab === activeTab;
    button.classList.toggle("active", active);
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  const title = document.querySelector<HTMLElement>("#welcome-name");
  const subtitle = document.querySelector<HTMLElement>("#vendor-subtitle");
  if (title && current) title.textContent = current.name.split(" ")[0];
  if (subtitle && current) subtitle.textContent = `${current.vendorName ?? "Your dealership"} · Local demo workspace`;
}

document.querySelectorAll<HTMLButtonElement>("[data-vendor-tab]").forEach((button) => {
  button.addEventListener("click", () => { activeTab = button.dataset.vendorTab ?? "inventory"; render(); });
});
panel?.addEventListener("click", (event) => {
  const target = event.target as HTMLElement;
  const add = target.closest<HTMLElement>("[data-add-listing]");
  const edit = target.closest<HTMLElement>("[data-edit-listing]");
  const action = target.closest<HTMLElement>("[data-listing-action]");
  if (add) {
    const form = document.querySelector<HTMLFormElement>("#listing-form");
    form?.reset();
    const id = form?.elements.namedItem("id") as HTMLInputElement | null;
    if (id) id.value = "";
    document.querySelector<HTMLElement>("#listing-form-title")!.textContent = "Add a vehicle";
    document.querySelector<HTMLDialogElement>("#listing-dialog")?.showModal();
  } else if (edit?.dataset.editListing) {
    const listing = getDemoState().listings.find((car) => car.id === edit.dataset.editListing && car.vendorId === current?.id);
    const form = document.querySelector<HTMLFormElement>("#listing-form");
    if (!listing || !form) return;
    for (const [key, value] of Object.entries(listing)) {
      const field = form.elements.namedItem(key) as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null;
      if (field && "value" in field) field.value = String(value);
    }
    document.querySelector<HTMLElement>("#listing-form-title")!.textContent = "Edit vehicle";
    document.querySelector<HTMLDialogElement>("#listing-dialog")?.showModal();
  } else if (action?.dataset.id && current) {
    const state = getDemoState();
    const listing = state.listings.find((car) => car.id === action.dataset.id && car.vendorId === current.id);
    if (!listing) return;
    if (action.dataset.listingAction === "delete") {
      if (!confirm("Delete this demo listing?")) return;
      state.listings = state.listings.filter((car) => car.id !== listing.id);
      state.inquiries = state.inquiries.filter((item) => item.listingId !== listing.id);
    } else {
      listing.status = action.dataset.listingAction === "sold" ? "sold" : "pending";
    }
    saveDemoState(state);
    render();
  }
});

document.querySelector<HTMLFormElement>("#listing-form")?.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!current) return;
  const form = event.currentTarget as HTMLFormElement;
  const data = new FormData(form);
  const state = getDemoState();
  const id = String(data.get("id") ?? "");
  const existing = state.listings.find((car) => car.id === id && car.vendorId === current.id);
  const listing: Listing = {
    id: existing?.id ?? `car-${Date.now()}`,
    title: String(data.get("title") ?? "").trim(),
    make: String(data.get("make") ?? "").trim(),
    model: String(data.get("model") ?? "").trim(),
    year: Number(data.get("year")),
    price: Number(data.get("price")),
    mileage: Number(data.get("mileage")),
    fuel: String(data.get("fuel") ?? "Petrol"),
    body: String(data.get("body") ?? "Sedan"),
    image: existing?.image ?? "/cars/bmw-m5-cs.webp",
    description: String(data.get("description") ?? "").trim(),
    vendorId: current.id,
    status: existing?.status === "active" ? "pending" : existing?.status ?? "pending",
    createdAt: existing?.createdAt ?? new Date().toISOString(),
  };
  if (!listing.title || !listing.make || !listing.model || listing.price <= 0 || !Number.isFinite(listing.year) || !Number.isFinite(listing.mileage)) return;
  if (existing) state.listings = state.listings.map((car) => car.id === existing.id ? listing : car);
  else state.listings.unshift(listing);
  if (!saveDemoState(state)) {
    document.querySelector<HTMLElement>("#listing-form-message")!.textContent = "Could not save this listing. Browser storage may be unavailable.";
    return;
  }
  document.querySelector<HTMLDialogElement>("#listing-dialog")?.close();
  form.reset();
  activeTab = "inventory";
  render();
});

panel?.addEventListener("change", (event) => {
  const target = event.target as HTMLSelectElement;
  if (!target.dataset.orderStatus || !current) return;
  const state = getDemoState();
  const order = state.orders.find((item) => item.id === target.dataset.orderStatus && item.vendorId === current.id);
  if (order) { order.status = target.value as "new" | "contacted" | "completed"; saveDemoState(state); render(); }
});

panel?.addEventListener("submit", (event) => {
  const target = event.target as HTMLFormElement;
  if (target.id !== "vendor-profile-form" || !current) return;
  event.preventDefault();
  const data = new FormData(target);
  const state = getDemoState();
  const user = state.users.find((item) => item.id === current.id);
  if (!user) return;
  const email = String(data.get("email") ?? "").trim().toLowerCase();
  if (state.users.some((item) => item.id !== user.id && item.email.toLowerCase() === email)) {
    document.querySelector<HTMLElement>("#profile-message")!.textContent = "That email is already used by another demo account.";
    return;
  }
  user.name = String(data.get("name") ?? "").trim();
  user.vendorName = String(data.get("vendorName") ?? "").trim();
  user.email = email;
  saveDemoState(state);
  render();
});

window.addEventListener("xauto-demo-change", render);
render();
