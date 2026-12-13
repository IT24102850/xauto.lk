/**
 * Vehicle types end to end (use a throwaway database!):
 *   PORT=4100 MONGODB_DB=xauto_types_e2e ADMIN_EMAIL=owner@e2e.test ADMIN_PASSWORD=E2e-Owner-Pass-2026 npx tsx src/index.ts
 *   API=http://localhost:4100 ADMIN_EMAIL=owner@e2e.test ADMIN_PASSWORD=E2e-Owner-Pass-2026 node test/vehicle-types.mjs
 */
import assert from "node:assert/strict";
import { adminLogin } from "./admin-login.mjs";

const API = process.env.API ?? "http://localhost:4100";
const ORIGIN = "http://localhost:4321";
const stamp = Date.now();
function client() {
  const jar = new Map();
  return async (method, path, body) => {
    const res = await fetch(API + path, {
      method, headers: { "content-type": "application/json", origin: ORIGIN, "x-requested-with": "xauto", ...(jar.size && { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; ") }) },
      body: body ? JSON.stringify(body) : undefined,
    });
    for (const c of res.headers.getSetCookie()) { const [pair] = c.split(";"); const [k, ...v] = pair.split("="); v.join("=") ? jar.set(k, v.join("=")) : jar.delete(k); }
    return { status: res.status, ...(await res.json().catch(() => ({}))) };
  };
}
const step = (m) => console.log(`✓ ${m}`);
const dealer = client(), admin = client(), visitor = client();

let r = await dealer("POST", "/api/auth/register", { name: "Kamal Silva", email: `types${stamp}@test.local`, password: "Kandy-Road-2026", accountType: "vendor", dealership: { name: "Kandy Auto", city: "Kandy" }, acceptTerms: true });
assert.equal(r.status, 201, JSON.stringify(r));
const vendorId = r.user.vendor.id;
await adminLogin(admin);
r = await admin("PATCH", `/api/admin/vendors/${vendorId}`, { status: "approved" }); assert.equal(r.status, 200);
step("dealer approved");

const add = (v) => dealer("POST", "/api/vendor/vehicles", { year: 2022, price: 500000, status: "active", ...v });

r = await add({ make: "Honda", model: "Dio", type: "motorbike", condition: "Brand New", bodyType: "Scooter", fuel: "Petrol", transmission: "Automatic", engineCc: 110, mileage: 0 });
assert.equal(r.status, 201, JSON.stringify(r)); const bike = r.item;
assert.equal(bike.type, "motorbike"); assert.equal(bike.condition, "Brand New"); assert.equal(bike.engineCc, 110);
step("motorbike listed with its own body style, condition and cc");

r = await add({ make: "Giant", model: "Talon 3", type: "bicycle", bodyType: "Mountain", fuel: "Petrol", transmission: "Manual", mileage: 40, engineCc: 999 });
assert.equal(r.status, 201); const cycle = r.item;
assert.equal(cycle.fuel, undefined); assert.equal(cycle.transmission, undefined); assert.equal(cycle.mileage, undefined); assert.equal(cycle.engineCc, undefined);
step("bicycle stores no fuel, gearbox, mileage or cc even if sent");

r = await add({ make: "Toyota", model: "Aqua", type: "car", bodyType: "Scooter" });
assert.equal(r.status, 400); assert.ok(r.error.details.fields.bodyType, JSON.stringify(r));
step("body style must belong to the type");

r = await add({ make: "Nope", model: "X", type: "spaceship" });
assert.equal(r.status, 400); step("unknown types refused");

r = await add({ make: "Bajaj", model: "RE 4S", type: "three-wheeler", condition: "Used", bodyType: "Passenger", fuel: "Petrol", transmission: "Manual", engineCc: 200, mileage: 61000 });
assert.equal(r.status, 201); const tuk = r.item;

r = await add({ make: "Toyota", model: "Premio", bodyType: "Sedan", fuel: "Petrol", mileage: 30000 });
assert.equal(r.status, 201); assert.equal(r.item.type, "car"); assert.equal(r.item.condition, "Used");
const car = r.item; step("type defaults to car, condition to used");

r = await add({ make: "Suzuki", model: "Every", type: "van", bodyType: "Mini van", fuel: "Petrol", transmission: "Manual", engineCc: 660, mileage: 90000 });
const van = r.item;
r = await dealer("PATCH", `/api/vendor/vehicles/${van.id}`, { type: "boat" });
assert.equal(r.status, 200, JSON.stringify(r));
assert.equal(r.item.type, "boat"); assert.equal(r.item.bodyType, undefined); assert.equal(r.item.transmission, undefined); assert.equal(r.item.mileage, undefined); assert.equal(r.item.engineCc, undefined); assert.equal(r.item.fuel, "Petrol");
step("changing the type clears specs that no longer apply");
r = await dealer("PATCH", `/api/vendor/vehicles/${van.id}`, { bodyType: "Tipper" });
assert.equal(r.status, 400); step("edits are checked against the stored type");

for (const v of [bike, cycle, tuk, car, van]) {
  r = await admin("POST", `/api/admin/vehicles/${v.id}/moderate`, { decision: "approve" });
  assert.equal(r.item?.status, "active", JSON.stringify(r));
}

const ids = (res) => res.items.map((x) => x.id).sort();
r = await visitor("GET", "/api/public/vehicles?type=motorbike");
assert.deepEqual(ids(r), [bike.id]); assert.equal(r.items[0].engineCc, 110); assert.equal(r.items[0].costPrice, undefined);
step("browse by type (public fields include type, condition, cc)");
r = await visitor("GET", "/api/public/vehicles?condition=Brand%20New");
assert.deepEqual(ids(r), [bike.id]); step("browse by condition");
r = await visitor("GET", "/api/public/vehicles?q=bikes"); assert.deepEqual(ids(r), [bike.id]);
r = await visitor("GET", "/api/public/vehicles?q=tuk%20tuk"); assert.deepEqual(ids(r), [tuk.id]);
r = await visitor("GET", "/api/public/vehicles?q=Three-Wheelers"); assert.deepEqual(ids(r), [tuk.id]);
step("searching a type name browses that type");
r = await visitor("GET", "/api/public/vehicles?q=premio"); assert.deepEqual(ids(r), [car.id]); step("ordinary text search unchanged");
r = await visitor("GET", "/api/public/vehicles?type=spaceship"); assert.equal(r.status, 400); step("bad type filter refused");
r = await visitor("GET", "/api/public/vehicles?type=car&body=Sedan"); assert.deepEqual(ids(r), [car.id]); step("type + body filter");

console.log("\nAll vehicle type checks passed.");
