/**
 * Fills a dealership's inventory with a realistic Sri Lankan stock list.
 *
 *   npm run seed:inventory -- --dealer "Weligama Cars" --count 120
 *   npm run seed:inventory -- --owner it24102850@my.sliit.lk --wipe
 *
 * Listings are keyed by stock number, so re-running updates in place instead of duplicating.
 * Specs follow the same taxonomy rules the dealer form enforces: fields a type doesn't have
 * (a bicycle's gearbox, a boat's odometer) are never written.
 */
import { readFileSync } from "node:fs";
import mongoose from "mongoose";
import { env } from "../config.js";
import { User, Vehicle, Vendor } from "../models.js";
import { typeSpec } from "../taxonomy.js";
import { CATALOGUE, type Row } from "./sl-catalogue.js";

const arg = (name: string, fallback = "") => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 && process.argv[i + 1] && !process.argv[i + 1].startsWith("--") ? process.argv[i + 1] : fallback;
};
const flag = (name: string) => process.argv.includes(`--${name}`);

const DEALER = arg("dealer");
const OWNER = arg("owner").toLowerCase();
const COUNT = Number(arg("count", "120"));
/**
 * Artwork lives in the frontend's public/ folder, so a site-relative path is right: the same
 * row then works on localhost, a preview deploy and production without rewriting the database.
 * Pass --site to bake in an absolute host instead.
 */
const SITE = arg("site").replace(/\/$/, "");
/** Four angles per listing — see scripts/stock-draw.mjs. A gallery of one photo looks abandoned. */
const VIEWS = ["", "-front", "-rear", "-far"];

/**
 * Real photographs of each model, found on Wikimedia Commons by `npm run find:photos`.
 * A listing uses them when the model has at least two, and falls back to the drawn artwork
 * when it doesn't — half a photo set looks worse than a consistent set of drawings.
 */
const PHOTOS: Record<string, { photos: { url: string; local?: string; author: string; licence: string; source: string; loose?: boolean }[] }> =
  JSON.parse(readFileSync(new URL("./photo-map.json", import.meta.url), "utf8"));
const MIN_PHOTOS = 2;

/** Fixed seed: the same catalogue always produces the same stock list, so re-runs are stable. */
let s = 0x9e3779b9;
const rnd = () => (((s = Math.imul(s ^ (s >>> 15), 1 | s)) ^ (s + Math.imul(s ^ (s >>> 7), 61 | s))) >>> 0) / 4294967296;
const pick = <T>(a: readonly T[]) => a[Math.floor(rnd() * a.length)];
const between = (lo: number, hi: number) => lo + rnd() * (hi - lo);
const intBetween = (lo: number, hi: number) => Math.round(between(lo, hi));
const roundTo = (v: number, step: number) => Math.round(v / step) * step;
const chance = (p: number) => rnd() < p;

const PAINTS = ["white", "silver", "black", "red", "blue", "grey", "pearl", "green", "maroon"] as const;
const COLOUR_NAMES: Record<string, string> = {
  white: "Pearl White", silver: "Silver", black: "Jet Black", red: "Red", blue: "Deep Blue",
  grey: "Gunmetal Grey", pearl: "Champagne", green: "Racing Green", maroon: "Maroon",
};
/** The dealership is in the south, so most stock sits there; a few units are up-country. */
const CITIES = ["Weligama", "Weligama", "Matara", "Matara", "Galle", "Akuressa", "Mirissa", "Tangalle", "Colombo 05", "Kurunegala"];

const FEATURES: Record<string, string[]> = {
  car: ["Air conditioning", "Power steering", "Power windows", "ABS", "Dual airbags", "Reverse camera", "Alloy wheels", "Push start", "Multi-function steering", "Fabric seats", "Leather seats", "Sunroof", "Cruise control", "Android head unit", "Winker mirrors", "New tyres", "First owner", "Accident free", "Full service history"],
  van: ["Air conditioning", "Dual AC", "Power steering", "Reverse camera", "Roof rack", "New tyres", "Rear AC vents", "Full service history", "Accident free", "Rotating seats"],
  motorbike: ["Disc brake", "Alloy wheels", "Digital meter", "Electric start", "Tubeless tyres", "New tyres", "First owner", "Full service history", "Crash guard", "USB charger"],
  "three-wheeler": ["Hood cover", "Meter fitted", "Alloy wheels", "Music system", "New tyres", "Rexine seats", "First owner", "Full service history"],
  bus: ["Air conditioning", "Reclining seats", "Music system", "LED lighting", "Luggage rack", "New tyres", "Route permit", "Full service history"],
  lorry: ["Power steering", "New tyres", "Body in good condition", "Freezer unit", "Tipper hydraulics", "Full service history", "Accident free"],
  "heavy-duty": ["Low hours", "Imported unit", "Service records", "New undercarriage", "Working condition", "AC cabin", "Spare bucket"],
  tractor: ["Power steering", "4WD", "Trailer included", "Rotavator included", "New tyres", "Service records"],
  boat: ["Outboard motor included", "Life jackets", "GPS fish finder", "Trailer included", "New paint", "Fibreglass hull"],
  bicycle: ["Disc brakes", "21 speed Shimano", "Alloy frame", "Suspension fork", "LED lights", "New tyres", "Mudguards", "Carrier"],
};

/** Reads like a dealer wrote it, from the facts actually stored on the listing. */
function describe(r: Row, year: number, km: number, condition: string, type: string, feats: string[]): string {
  const spec = typeSpec(type);
  const bits: string[] = [`${year} ${r.make} ${r.model}${r.variant ? ` ${r.variant}` : ""} in ${condition.toLowerCase()} condition.`];
  if (spec.mileage && km) bits.push(`Done ${km.toLocaleString("en-LK")} km.`);
  if (spec.fuel && r.fuel !== "-") bits.push(`${r.fuel}${spec.gearbox && r.gearbox !== "-" ? `, ${r.gearbox.toLowerCase()}` : ""}${spec.engine && r.cc ? `, ${r.cc}cc` : ""}.`);
  bits.push(`${feats.slice(0, 4).join(", ")}.`);
  bits.push("Documents are clear and ready for transfer. Leasing can be arranged. Call to arrange a viewing at our yard.");
  return bits.join(" ");
}

/**
 * The listing's photos, with their attribution.
 *
 * A photograph of the right model beats a drawing of the right silhouette, so real ones win
 * when we have them. They are photos of the *model*, not of the unit in the yard, which is
 * why `stockPhotos` is set — the listing page says so rather than letting a buyer assume
 * they're looking at the actual vehicle.
 */
function shots(r: Row, paint: string) {
  const found = PHOTOS[`${r.make} ${r.model}`]?.photos ?? [];
  if (found.length >= MIN_PHOTOS) {
    return {
      // Prefer our own copy: Wikimedia throttles hotlinks hard enough to break a listing grid.
      images: found.map((p) => (p.local ? `${SITE}${p.local}` : p.url)),
      imageCredits: found.map((p, index) => ({ index, author: p.author, licence: p.licence, source: p.source })),
      // One borrowed photo of a lookalike makes the whole set a lookalike set.
      photoBasis: found.some((p) => p.loose) ? "similar" : "model",
    };
  }
  return {
    images: VIEWS.map((v) => `${SITE}/stock/${r.art}-${paint}${v}.svg`),
    imageCredits: [],
    photoBasis: "illustration",
  };
}

/** One listing, built so every spec obeys the rules for its vehicle type. */
function build(r: Row, type: string, vendorId: mongoose.Types.ObjectId, stockNo: string) {
  const spec = typeSpec(type);
  const year = intBetween(r.yearFrom, r.yearTo);
  // Newer end of the band is worth more, so price tracks the year rather than being random noise.
  const age = r.yearTo === r.yearFrom ? 1 : (year - r.yearFrom) / (r.yearTo - r.yearFrom);
  const millions = r.priceFrom + (r.priceTo - r.priceFrom) * (age * 0.75 + rnd() * 0.25);
  const price = roundTo(millions * 1e6, millions < 1 ? 5_000 : 50_000);

  const paint = pick(PAINTS);
  // Condition has to follow the facts: nothing is "Brand New" with 85,000 km on it, and a
  // used-car yard only sells new bikes and bicycles, not new cars.
  const thisYear = new Date().getFullYear();
  // "Current model year" means the top of this model's band, not literally this year —
  // nothing has been imported here since the restrictions, so 2024 stock is still the newest.
  const newable = ["bicycle", "motorbike", "three-wheeler", "tractor"].includes(type);
  const asNew = newable && year >= r.yearTo - 1 && r.yearTo >= thisYear - 3;
  const condition = asNew && chance(0.45) ? "Brand New"
    : year >= thisYear - 9 && chance(0.3) ? "Reconditioned"
      : "Used";
  const km = !spec.mileage ? 0
    : condition === "Brand New" ? intBetween(0, 120)
      // A reconditioned import has not been on the road here long, so it sits low in the band.
      : condition === "Reconditioned" ? roundTo(intBetween(r.kmFrom, r.kmFrom + (r.kmTo - r.kmFrom) * 0.35) * 1000, 500)
        : roundTo(intBetween(r.kmFrom, r.kmTo) * 1000, 500);
  const pool = FEATURES[type] ?? FEATURES.car;
  const feats = [...pool].sort(() => rnd() - 0.5).slice(0, intBetween(4, 8));

  // Most stock is live; the rest exercises the other states the dashboard reports on.
  const roll = rnd();
  const status = roll < 0.78 ? "active" : roll < 0.86 ? "reserved" : roll < 0.92 ? "sold" : roll < 0.97 ? "draft" : "pending";
  const listedAt = new Date(Date.now() - intBetween(1, 150) * 864e5);

  return {
    vendor: vendorId, stockNo, type,
    make: r.make, model: r.model, variant: r.variant || undefined,
    year, condition, bodyType: r.body,
    fuel: spec.fuel && r.fuel !== "-" ? r.fuel : undefined,
    transmission: spec.gearbox && r.gearbox !== "-" ? r.gearbox : undefined,
    engineCc: spec.engine && r.cc ? r.cc : undefined,
    mileage: spec.mileage ? km : undefined,
    color: COLOUR_NAMES[paint],
    price,
    // Rounding must never push cost above the asking price, which it can on cheap stock.
    costPrice: Math.min(roundTo(price * between(0.86, 0.94), price >= 1e6 ? 10_000 : 500), price - (price >= 1e6 ? 10_000 : 500)),
    status,
    ...shots(r, paint),
    description: describe(r, year, km, condition, type, feats),
    features: feats,
    location: pick(CITIES),
    views: status === "active" ? intBetween(18, 820) : intBetween(0, 120),
    listedAt: status === "draft" || status === "pending" ? undefined : listedAt,
    soldAt: status === "sold" ? new Date(listedAt.getTime() + intBetween(5, 60) * 864e5) : undefined,
  };
}

/* ── Run ──────────────────────────────────────────────────────────────── */
await mongoose.connect(env.MONGODB_URI, { dbName: env.MONGODB_DB });

let vendor = null;
if (OWNER) {
  const user = await User.findOne({ email: OWNER });
  if (user) vendor = await Vendor.findOne({ owner: user._id });
} else if (DEALER) {
  vendor = await Vendor.findOne({ name: new RegExp(`^${DEALER.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") });
} else {
  vendor = await Vendor.findOne({ status: "approved" }).sort({ createdAt: 1 });
}
if (!vendor) {
  console.error("No dealership matched. Pass --dealer \"Name\" or --owner email@example.com.");
  process.exit(1);
}
console.info(`Dealership: ${vendor.name} (${vendor.status})`);

if (flag("wipe")) {
  const { deletedCount } = await Vehicle.deleteMany({ vendor: vendor._id });
  console.info(`Removed ${deletedCount} existing listings.`);
}

// Round-robin the categories so the first N listings still cover the whole market.
const queue: { type: string; row: Row }[] = [];
for (let i = 0; ; i++) {
  const before = queue.length;
  for (const { type, rows } of CATALOGUE) if (rows[i]) queue.push({ type, row: rows[i] });
  if (queue.length === before) break;
}

const wanted = Math.min(COUNT, queue.length);
let created = 0, updated = 0;
for (let i = 0; i < wanted; i++) {
  const { type, row } = queue[i];
  const stockNo = `WC-${String(i + 1).padStart(4, "0")}`;
  const doc = build(row, type, vendor._id, stockNo);
  const res = await Vehicle.updateOne({ vendor: vendor._id, stockNo }, { $set: doc }, { upsert: true });
  res.upsertedCount ? created++ : updated++;
}

const live = await Vehicle.countDocuments({ vendor: vendor._id, status: "active" });
console.info(`${created} created, ${updated} updated — ${live} live on the marketplace.`);
console.info(`Each listing carries ${VIEWS.length} photos from ${SITE || "(this site)"}/stock/.`);
await mongoose.disconnect();