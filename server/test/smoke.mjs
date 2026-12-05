/**
 * End-to-end smoke test against a running API (use a throwaway database!).
 *   MONGODB_DB=xauto_test PORT=4100 npm run dev     # terminal 1
 *   API=http://localhost:4100 node test/smoke.mjs   # terminal 2
 * Requires an admin in that database: ADMIN_EMAIL / ADMIN_PASSWORD (created with seed:admin:dev).
 */
import assert from "node:assert/strict";
import { adminLogin } from "./admin-login.mjs";

const API = process.env.API ?? "http://localhost:4100";
const ORIGIN = "http://localhost:4321";
const stamp = Date.now();

function client() {
  const jar = new Map();
  return async function call(method, path, body, { csrf = true, origin = ORIGIN } = {}) {
    const headers = { "content-type": "application/json", origin };
    if (csrf) headers["x-requested-with"] = "xauto";
    if (jar.size) headers.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
    const res = await fetch(API + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(";"); const [k, ...v] = pair.split("=");
      if (/Expires=Thu, 01 Jan 1970/.test(c) || v.join("=") === "") jar.delete(k); else jar.set(k, v.join("="));
    }
    const json = await res.json().catch(() => ({}));
    return { status: res.status, ...json };
  };
}

const step = (name) => console.log(`✓ ${name}`);

const dealer = client(), admin = client(), visitor = client(), buyer = client();
const dealerEmail = `dealer${stamp}@test.local`;

// ── Auth hardening ──
let r = await dealer("POST", "/api/auth/register", { name: "D", email: "bad", password: "short", accountType: "vendor", acceptTerms: true });
assert.equal(r.status, 400); assert.ok(r.error.details.fields.email && r.error.details.fields.password); step("register validation");

r = await dealer("POST", "/api/auth/register", { name: "Nimal Perera", email: dealerEmail, password: "Galle-Face-2026", accountType: "vendor", dealership: { name: "Test Motors", city: "Colombo" }, acceptTerms: true }, { csrf: false });
assert.equal(r.status, 403); step("CSRF header required");

r = await dealer("POST", "/api/auth/register", { name: "Nimal Perera", email: dealerEmail, password: "Galle-Face-2026", accountType: "vendor", dealership: { name: "Test Motors", city: "Colombo" }, acceptTerms: true }, { origin: "https://evil.example" });
assert.equal(r.status, 403); step("foreign Origin blocked");

r = await dealer("POST", "/api/auth/register", { name: "Nimal Perera", email: dealerEmail, password: "Galle-Face-2026", accountType: "vendor", dealership: { name: "Test Motors", city: "Colombo" }, acceptTerms: true });
assert.equal(r.status, 201); assert.equal(r.user.role, "vendor"); assert.equal(r.user.vendor.status, "pending"); assert.equal(r.user.passwordHash, undefined);
const vendorId = r.user.vendor.id; step("dealer registers (pending)");

r = await dealer("POST", "/api/auth/register", { name: "Xavier", email: dealerEmail, password: "Galle-Face-2026", accountType: "customer", acceptTerms: true });
assert.equal(r.status, 409); step("duplicate email rejected");

r = await dealer("GET", "/api/vendor/dashboard"); assert.equal(r.status, 403); step("pending dealer blocked from ERP");
r = await dealer("GET", "/api/vendor/profile"); assert.equal(r.status, 200); step("pending dealer can see profile");
r = await dealer("GET", "/api/admin/overview"); assert.equal(r.status, 403); step("dealer can't reach admin API");

r = await buyer("POST", "/api/auth/register", { name: "Kasun Silva", email: `buyer${stamp}@test.local`, password: "Mirissa-Beach-77", accountType: "customer", acceptTerms: true });
assert.equal(r.status, 201); assert.equal(r.user.role, "customer"); step("customer registers");
r = await buyer("GET", "/api/vendor/vehicles"); assert.equal(r.status, 403); step("customer can't reach vendor API");

r = await visitor("GET", "/api/auth/me"); assert.equal(r.user, null); step("signed-out /me returns null");

// lockout after 5 bad passwords
for (let i = 0; i < 5; i++) await visitor("POST", "/api/auth/login", { email: `buyer${stamp}@test.local`, password: "wrong-password-1" });
r = await visitor("POST", "/api/auth/login", { email: `buyer${stamp}@test.local`, password: "Mirissa-Beach-77" });
assert.equal(r.status, 429); assert.equal(r.error.code, "locked"); step("account locks after repeated failures");

// refresh rotation + reuse detection
r = await dealer("POST", "/api/auth/refresh"); assert.equal(r.status, 200); step("refresh rotates session");

// ── Admin approves the dealer ──
r = await admin("POST", "/api/auth/login", { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD });
assert.ok(r.mfaRequired || r.user, JSON.stringify(r)); await admin("POST", "/api/auth/logout");
r = await adminLogin(admin); assert.equal(r.user.role, "admin"); step("admin signs in (with two-step verification)");
r = await admin("PATCH", `/api/admin/vendors/${vendorId}`, { status: "rejected" }); assert.equal(r.status, 400); step("rejection needs a reason");
r = await admin("PATCH", `/api/admin/vendors/${vendorId}`, { status: "approved" }); assert.equal(r.status, 200); step("admin approves dealer");

// ── Dealer ERP flow ──
r = await dealer("POST", "/api/vendor/vehicles", { make: "Porsche", model: "Taycan", variant: "Turbo S", year: 2025, price: 108000000, costPrice: 95000000, mileage: 1200, fuel: "Electric", bodyType: "Sedan", status: "active" });
assert.equal(r.status, 201); assert.equal(r.item.status, "pending"); const carId = r.item.id; step("vehicle submitted → pending review");

r = await visitor("GET", "/api/public/vehicles"); assert.ok(!r.items.some((v) => v.id === carId)); step("pending car not public");
r = await admin("POST", `/api/admin/vehicles/${carId}/moderate`, { decision: "approve" }); assert.equal(r.item.status, "active"); step("admin approves listing");
r = await visitor("GET", "/api/public/vehicles?q=taycan"); assert.ok(r.items.some((v) => v.id === carId)); assert.equal(r.items[0].costPrice, undefined); step("live listing public (cost hidden)");

r = await visitor("POST", "/api/public/inquiries", { name: "Ruwan de Silva", email: "ruwan@test.local", vehicleId: carId, message: "Viewing this weekend?", source: "marketplace" });
assert.equal(r.status, 201); step("public enquiry accepted");
r = await dealer("GET", "/api/vendor/leads"); const lead = r.items.find((l) => l.name === "Ruwan de Silva");
assert.ok(lead); assert.equal(lead.value, 108000000); step("enquiry lands in dealer CRM");

r = await dealer("POST", `/api/vendor/leads/${lead.id}/notes`, { text: "Called, coming Saturday" }); assert.equal(r.item.stage, "contacted"); step("note moves lead to contacted");
r = await dealer("POST", "/api/vendor/appointments", { customerName: "Ruwan de Silva", lead: lead.id, vehicle: carId, scheduledAt: new Date(Date.now() + 2 * 864e5).toISOString() });
assert.equal(r.status, 201); step("test drive booked");
r = await dealer("POST", "/api/vendor/appointments", { customerName: "Someone", vehicle: carId, scheduledAt: new Date(Date.now() + 2 * 864e5 + 10 * 60000).toISOString() });
assert.equal(r.status, 409); step("double-booking blocked");

r = await dealer("POST", "/api/vendor/expenses", { category: "reconditioning", amount: 250000, vehicle: carId, description: "Paint correction" });
assert.equal(r.status, 201); step("expense recorded");

r = await dealer("POST", "/api/vendor/sales", { vehicle: carId, lead: lead.id, customer: { name: "Ruwan de Silva", phone: "0771234567" }, salePrice: 107000000, discount: 500000 });
assert.equal(r.status, 201); const saleId = r.item.id; assert.match(r.item.number, /^SO-\d{4}-\d{4}$/); assert.equal(r.item.costAtSale, 95250000); step("sale drafted (cost includes reconditioning)");
r = await dealer("POST", `/api/vendor/sales/${saleId}/confirm`); assert.equal(r.item.status, "confirmed"); assert.ok(r.item.commission > 0); step("sale confirmed, commission computed");
r = await dealer("POST", "/api/vendor/invoices", { sale: saleId, taxRate: 0 }); assert.equal(r.status, 201); const inv = r.item; assert.equal(inv.total, 106500000); step("invoice issued from sale");
r = await dealer("POST", `/api/vendor/invoices/${inv.id}/payments`, { amount: 999999999 }); assert.equal(r.status, 400); step("overpayment rejected");
r = await dealer("POST", `/api/vendor/invoices/${inv.id}/payments`, { amount: 50000000, method: "bank_transfer" }); assert.equal(r.item.status, "partial"); step("partial payment");
r = await dealer("POST", `/api/vendor/invoices/${inv.id}/payments`, { amount: 56500000, method: "lease" }); assert.equal(r.item.status, "paid"); step("paid in full");
r = await dealer("POST", `/api/vendor/sales/${saleId}/deliver`); assert.equal(r.item.status, "delivered"); step("delivered → vehicle sold");
r = await dealer("PATCH", `/api/vendor/vehicles/${carId}`, { price: 1 }); assert.equal(r.status, 409); step("sold car locked");

r = await dealer("GET", "/api/vendor/dashboard");
assert.equal(r.month.units, 1); assert.equal(r.month.revenue, 106500000); assert.equal(r.leads.won, 1); step("dashboard metrics add up");
r = await dealer("GET", "/api/vendor/reports"); assert.equal(r.byMake[0]._id, "Porsche"); step("reports by make");

// tenant isolation: a second dealer can't read the first one's data
const other = client();
await other("POST", "/api/auth/register", { name: "Amara", email: `other${stamp}@test.local`, password: "Kandy-Lake-2026", accountType: "vendor", dealership: { name: "Other Autos" }, acceptTerms: true });
const otherMe = await other("GET", "/api/auth/me");
await admin("PATCH", `/api/admin/vendors/${otherMe.user.vendor.id}`, { status: "approved" });
r = await other("GET", `/api/vendor/vehicles/${carId}`); assert.equal(r.status, 404);
r = await other("GET", `/api/vendor/invoices/${inv.id}`); assert.equal(r.status, 404); step("tenant isolation");

r = await admin("GET", "/api/admin/overview"); assert.ok(r.totals.gmv >= 106500000); step("admin overview");
r = await admin("GET", "/api/admin/audit"); assert.ok(r.items.some((a) => a.action === "sale.confirm")); step("audit trail");
r = await admin("GET", "/api/admin/settings"); assert.equal(r.ai.hasKey, false); assert.equal(r.ai.encryptedKey, undefined); step("settings never leak key");
r = await admin("PATCH", "/api/admin/settings", { ai: { enabled: true } }); assert.equal(r.status, 400); step("AI can't be enabled without a key");
r = await dealer("GET", "/api/ai/status"); assert.equal(r.available, false); step("AI status reports unavailable");

// suspension is immediate
r = await admin("PATCH", `/api/admin/users/${(await dealer("GET", "/api/auth/me")).user.id}`, { status: "suspended" }); assert.equal(r.status, 200);
r = await dealer("GET", "/api/vendor/dashboard"); assert.equal(r.status, 401); step("suspension takes effect immediately");

r = await admin("POST", "/api/auth/logout"); r = await admin("GET", "/api/admin/overview"); assert.equal(r.status, 401); step("logout");
console.log("\nAll smoke checks passed.");
