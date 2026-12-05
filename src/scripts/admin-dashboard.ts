import { getCurrentUser, getDemoState, saveDemoState, formatLkr, escapeText } from "./demo-store";

const current = getCurrentUser();
const required = document.querySelector<HTMLElement>("[data-required-role='admin']");
const panel = document.querySelector<HTMLElement>("#admin-panel");
const stats = document.querySelector<HTMLElement>("#admin-stats");
let activeTab = "overview";

if (required && (!current || current.role !== "admin")) {
  location.replace(current ? current.role === "vendor" ? "/vendor/" : "/marketplace/" : `/auth/?next=${encodeURIComponent("/admin/")}`);
} else if (required) required.hidden = false;

document.querySelectorAll<HTMLButtonElement>("[data-sign-out]").forEach((button) => {
  button.addEventListener("click", () => { sessionStorage.removeItem("xauto-demo-session-v1"); location.assign("/"); });
});

function renderStats(state: ReturnType<typeof getDemoState>): void {
  if (!stats) return;
  const vendors = state.users.filter((user) => user.role === "vendor");
  const cars = state.listings;
  const pending = cars.filter((car) => car.status === "pending").length;
  const inquiries = state.inquiries.length;
  stats.innerHTML = [
    ["Demo vendors", String(vendors.length), `${vendors.filter((user) => user.status === "pending").length} awaiting review`],
    ["Active listings", String(cars.filter((car) => car.status === "active").length), `${pending} waiting for moderation`],
    ["Orders", String(state.orders.length), "Local sample records"],
    ["Customer enquiries", String(inquiries), "Across all demo sellers"],
  ].map(([label, value, note]) => `<article class="stat-card"><span>${label}</span><strong>${value}</strong><small>${note}</small></article>`).join("");
}

function overview(state: ReturnType<typeof getDemoState>): string {
  const pendingVendors = state.users.filter((user) => user.role === "vendor" && user.status === "pending");
  const pendingCars = state.listings.filter((car) => car.status === "pending");
  const recent = state.inquiries.slice(0, 4);
  return `<div class="panel-heading"><div><p class="eyebrow">Today in the demo marketplace</p><h2>Overview</h2></div></div>
    <div class="overview-grid"><article class="overview-box"><h3>Vendor applications</h3><p><strong>${pendingVendors.length}</strong> waiting for approval</p><button class="text-button" type="button" data-jump="vendors">Review vendors →</button></article>
    <article class="overview-box"><h3>Listings to review</h3><p><strong>${pendingCars.length}</strong> awaiting moderation</p><button class="text-button" type="button" data-jump="listings">Moderate listings →</button></article></div>
    <h3 class="subheading">Recent enquiries</h3>${recent.length ? `<div class="record-list">${recent.map((item) => `<article class="record-card"><div><h3>${escapeText(state.listings.find((car) => car.id === item.listingId)?.title ?? "Vehicle")}</h3><p>${escapeText(item.message)}</p></div><div><strong>${escapeText(item.customerName)}</strong><a href="mailto:${escapeText(item.customerEmail)}">${escapeText(item.customerEmail)}</a></div></article>`).join("")}</div>` : `<div class="empty-panel"><p>No enquiries yet.</p></div>`}`;
}

function vendorsView(state: ReturnType<typeof getDemoState>): string {
  const vendors = state.users.filter((user) => user.role === "vendor");
  return `<div class="panel-heading"><div><p class="eyebrow">Partner network</p><h2>Vendor review</h2></div></div><div class="table-wrap"><table><thead><tr><th>Dealership</th><th>Contact</th><th>Joined</th><th>Status</th><th>Actions</th></tr></thead><tbody>${vendors.map((user) => `<tr><td><strong>${escapeText(user.vendorName ?? user.name)}</strong></td><td>${escapeText(user.name)}<small>${escapeText(user.email)}</small></td><td>${escapeText(new Date(user.joinedAt).toLocaleDateString("en-LK"))}</td><td><span class="status-pill status-${escapeText(user.status)}">${escapeText(user.status)}</span></td><td class="table-actions">${user.status === "pending" ? `<button type="button" data-vendor-action="approve" data-id="${escapeText(user.id)}">Approve</button>` : ""}${user.status === "suspended" ? `<button type="button" data-vendor-action="activate" data-id="${escapeText(user.id)}">Reactivate</button>` : user.status === "active" ? `<button type="button" class="danger-text" data-vendor-action="suspend" data-id="${escapeText(user.id)}">Suspend</button>` : ""}</td></tr>`).join("")}</tbody></table></div>`;
}

function listingsView(state: ReturnType<typeof getDemoState>): string {
  return `<div class="panel-heading"><div><p class="eyebrow">Marketplace quality</p><h2>Listing moderation</h2><p class="muted">Approve pending cars or suspend a published listing in the local demo.</p></div></div><div class="table-wrap"><table><thead><tr><th>Vehicle</th><th>Seller</th><th>Price</th><th>Status</th><th>Actions</th></tr></thead><tbody>${state.listings.map((car) => {
    const vendor = state.users.find((user) => user.id === car.vendorId);
    return `<tr><td><strong>${escapeText(car.title)}</strong><small>${escapeText(car.year)} · ${escapeText(car.body)}</small></td><td>${escapeText(vendor?.vendorName ?? "Unknown seller")}</td><td>${escapeText(formatLkr(car.price))}</td><td><span class="status-pill status-${escapeText(car.status)}">${escapeText(car.status)}</span></td><td class="table-actions">${car.status === "pending" || car.status === "rejected" ? `<button type="button" data-listing-action="approve" data-id="${escapeText(car.id)}">Approve</button><button type="button" class="danger-text" data-listing-action="reject" data-id="${escapeText(car.id)}">Reject</button>` : car.status === "active" ? `<button type="button" class="danger-text" data-listing-action="suspend" data-id="${escapeText(car.id)}">Suspend</button>` : car.status === "suspended" ? `<button type="button" data-listing-action="approve" data-id="${escapeText(car.id)}">Restore</button>` : ""}</td></tr>`;
  }).join("")}</tbody></table></div>`;
}

function ordersView(state: ReturnType<typeof getDemoState>): string {
  return `<div class="panel-heading"><div><p class="eyebrow">Marketplace activity</p><h2>Orders & bookings</h2></div></div>${state.orders.length ? `<div class="table-wrap"><table><thead><tr><th>Reference</th><th>Vehicle</th><th>Customer</th><th>Seller</th><th>Status</th></tr></thead><tbody>${state.orders.map((item) => `<tr><td>${escapeText(item.id)}<small>${escapeText(new Date(item.createdAt).toLocaleDateString("en-LK"))}</small></td><td>${escapeText(state.listings.find((car) => car.id === item.listingId)?.title ?? "Vehicle")}</td><td>${escapeText(item.customerName)}<small>${escapeText(item.customerEmail)}</small></td><td>${escapeText(state.users.find((user) => user.id === item.vendorId)?.vendorName ?? "Seller")}</td><td><span class="status-pill">${escapeText(item.status)}</span></td></tr>`).join("")}</tbody></table></div>` : `<div class="empty-panel"><p>No orders yet.</p></div>`}`;
}

function inquiriesView(state: ReturnType<typeof getDemoState>): string {
  return `<div class="panel-heading"><div><p class="eyebrow">Customer support</p><h2>All inquiries</h2></div></div>${state.inquiries.length ? `<div class="record-list">${state.inquiries.map((item) => `<article class="record-card"><div><h3>${escapeText(state.listings.find((car) => car.id === item.listingId)?.title ?? "Vehicle")}</h3><p>${escapeText(item.message)}</p></div><div><strong>${escapeText(item.customerName)}</strong><a href="mailto:${escapeText(item.customerEmail)}">${escapeText(item.customerEmail)}</a><small>Seller: ${escapeText(state.users.find((user) => user.id === item.vendorId)?.vendorName ?? "Unknown")}</small></div></article>`).join("")}</div>` : `<div class="empty-panel"><p>No inquiries yet.</p></div>`}`;
}

function peopleView(state: ReturnType<typeof getDemoState>): string {
  const people = state.users.filter((user) => user.role !== "admin");
  return `<div class="panel-heading"><div><p class="eyebrow">Marketplace accounts</p><h2>Customers & vendors</h2></div></div><div class="table-wrap"><table><thead><tr><th>Name</th><th>Email</th><th>Type</th><th>Status</th><th>Demo activity</th></tr></thead><tbody>${people.map((user) => `<tr><td><strong>${escapeText(user.name)}</strong><small>${escapeText(user.vendorName ?? "Customer profile")}</small></td><td>${escapeText(user.email)}</td><td>${escapeText(user.role)}</td><td><span class="status-pill status-${escapeText(user.status)}">${escapeText(user.status)}</span></td><td>${user.role === "vendor" ? `${state.listings.filter((car) => car.vendorId === user.id).length} listings` : "—"}</td></tr>`).join("")}</tbody></table></div>`;
}

function settingsView(): string {
  return `<div class="panel-heading"><div><p class="eyebrow">Local demo controls</p><h2>Settings</h2></div></div><div class="settings-card"><h3>Reset demo data</h3><p>This restores the illustrative vendor, listing, order and inquiry data in this browser. It does not change any server-side information because there is no backend.</p><button class="button button-outline danger-outline" type="button" data-reset-demo>Reset local demo</button></div><div class="settings-card"><h3>About demo access</h3><p>Role-aware screens are a user-interface simulation only. They are not real authentication, authorization, moderation, or data protection.</p></div>`;
}

function render(): void {
  const state = getDemoState();
  renderStats(state);
  const views: Record<string, (snapshot: ReturnType<typeof getDemoState>) => string> = {
    overview, vendors: vendorsView, listings: listingsView, orders: ordersView, inquiries: inquiriesView, people: peopleView, settings: settingsView,
  };
  if (panel) panel.innerHTML = views[activeTab](state);
  document.querySelectorAll<HTMLButtonElement>("[data-admin-tab]").forEach((button) => {
    const active = button.dataset.adminTab === activeTab;
    button.classList.toggle("active", active);
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
}

document.querySelectorAll<HTMLButtonElement>("[data-admin-tab]").forEach((button) => {
  button.addEventListener("click", () => { activeTab = button.dataset.adminTab ?? "overview"; render(); });
});
panel?.addEventListener("click", (event) => {
  const target = event.target as HTMLElement;
  const jump = target.closest<HTMLElement>("[data-jump]");
  const vendorAction = target.closest<HTMLElement>("[data-vendor-action]");
  const listingAction = target.closest<HTMLElement>("[data-listing-action]");
  const reset = target.closest<HTMLElement>("[data-reset-demo]");
  if (jump?.dataset.jump) { activeTab = jump.dataset.jump; render(); return; }
  if (reset) {
    if (!confirm("Reset all xauto.lk demo data in this browser?")) return;
    localStorage.removeItem("xauto-marketplace-demo-v1");
    sessionStorage.removeItem("xauto-demo-session-v1");
    location.assign("/auth/");
    return;
  }
  const state = getDemoState();
  if (vendorAction?.dataset.id) {
    const user = state.users.find((item) => item.id === vendorAction.dataset.id && item.role === "vendor");
    if (!user) return;
    user.status = vendorAction.dataset.vendorAction === "approve" || vendorAction.dataset.vendorAction === "activate" ? "active" : "suspended";
    saveDemoState(state);
    render();
  } else if (listingAction?.dataset.id) {
    const listing = state.listings.find((item) => item.id === listingAction.dataset.id);
    if (!listing) return;
    const action = listingAction.dataset.listingAction;
    listing.status = action === "approve" ? "active" : action === "reject" ? "rejected" : "suspended";
    saveDemoState(state);
    render();
  }
});

window.addEventListener("xauto-demo-change", render);
render();
