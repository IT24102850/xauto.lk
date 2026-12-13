/**
 * Finds a real photograph for every model in the catalogue.
 *
 *   npm run find:photos            → writes src/scripts/photo-map.json
 *   npm run find:photos -- --only "Toyota Aqua"   → redo one row
 *
 * Source is Wikimedia Commons, for three reasons: it files photographs by exact make, model
 * and generation, so the picture actually matches the listing; everything on it is freely
 * licensed, so these can ship on a commercial marketplace; and it carries the author and
 * licence in the same response, so the credit can travel with the photo.
 *
 * What this does NOT do is pretend the photo is of the car being sold. Listings that use one
 * are marked as carrying a representative photo, and the credit renders under the gallery.
 */
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { CATALOGUE, type Row } from "./sl-catalogue.js";

const API = "https://commons.wikimedia.org/w/api.php";
const UA = "xauto-catalogue/1.0 (vehicle marketplace demo; non-commercial student project)";
const WANTED = 4;
const ONLY = (() => {
  const i = process.argv.indexOf("--only");
  return i > -1 ? (process.argv[i + 1] ?? "").toLowerCase() : "";
})();

export interface Photo {
  url: string; author: string; licence: string; source: string; detail: boolean;
  /** Set when the match is by maker and machine type, not by model — a similar vehicle. */
  loose?: boolean;
}

/** A close-up of a badge or a dashboard is a fine third photo and a terrible cover. */
const DETAIL = /\b(interiors?|dash|dashboard|cockpit|engines?|badge|logo|emblem|wheels?|tyres?|tires?|headlamp|headlights?|taillights?|gauges?|seats?|boot|trunk|console|steering|rim)\b|tail light|rear light|motor bay/i;
/**
 * Wrong vehicle, or not a vehicle at all. Every term is anchored on word boundaries —
 * without them "toy" matches every single Toyota.
 */
const WRONG = /\b(police|polizei|ambulance|fire brigade|rally|racing|crashed?|wrecked?|scrapyard|junkyard|toys?|diecast|miniature|replica|drawing|blueprint|patent|advert|brochure|cutaway|burnt|abandoned)\b|race car|die-cast|model car|scale model|1:18|1:43|logo of|assembly line/i;
const OK_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const clean = (html: string) => html.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();

/**
 * Commons' Artist field is free-form HTML. Stripping the tags concatenates nested spans
 * ("Unknown authorUnknown author or not provided") and leaves the project's boilerplate,
 * so normalise it — the credit goes on a listing page and has to read like a name.
 */
function tidyAuthor(raw: string): string {
  let a = clean(raw);
  a = a.replace(/^No machine-readable author provided\.\s*(\S+)\s*assumed.*$/i, "$1");
  a = a.replace(/^(.{4,}?)\1+/, "$1");
  if (/^unknown author/i.test(a)) a = "Unknown author";
  a = a.replace(/\s*\(talk\)\s*$/i, "").trim();
  return (a.length > 80 ? a.slice(0, 77).trimEnd() + "…" : a) || "Wikimedia Commons";
}

async function search(query: string, limit = 24): Promise<any[]> {
  const url = `${API}?${new URLSearchParams({
    action: "query", format: "json", origin: "*",
    generator: "search", gsrsearch: query, gsrnamespace: "6", gsrlimit: String(limit),
    prop: "imageinfo", iiprop: "url|extmetadata|mime|size", iiurlwidth: "1280",
  })}`;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, { headers: { "user-agent": UA, accept: "application/json" } });
      if (res.status === 429 || res.status >= 500) { await sleep(1500 * (attempt + 1)); continue; }
      const json: any = await res.json();
      return Object.values(json?.query?.pages ?? {});
    } catch (e) { console.error("fetch failed:", String(e)); await sleep(1200 * (attempt + 1)); }
  }
  return [];
}

/** How well a file matches the row. Negative means don't use it at all. */
function score(page: any, row: Row): number {
  const info = page.imageinfo?.[0];
  if (!info || !OK_MIME.has(info.mime) || info.width < 900) return -1;
  const title = String(page.title).replace(/^File:/, "").replace(/_/g, " ");
  if (WRONG.test(title)) return -1;

  const low = title.toLowerCase();
  const words = (s: string) => s.toLowerCase().split(/[\s-]+/).filter((w) => w.length > 1);
  let s = 0;
  if (low.includes(row.make.toLowerCase())) s += 5;
  const modelWords = words(row.model);
  const hit = modelWords.filter((w) => low.includes(w)).length;
  if (!hit) return -1;                       // a photo that doesn't name the model is a guess
  s += (hit / modelWords.length) * 6;

  // Prefer a photo from the generation we're actually selling.
  const years = [...title.matchAll(/\b(19|20)\d{2}\b/g)].map((m) => Number(m[0]));
  if (years.length) {
    const near = Math.min(...years.map((y) => Math.abs(y - (row.yearFrom + row.yearTo) / 2)));
    s += near <= 2 ? 3 : near <= 5 ? 1.5 : near <= 10 ? 0 : -2;
  }
  if (info.width > info.height) s += 1.5;    // listings are 16:9
  if (DETAIL.test(title)) s -= 2;
  return s;
}

/**
 * Which way the camera was pointing. A real listing leads with a front three-quarter and
 * then works around the vehicle, so the gallery is assembled one angle at a time rather
 * than by raw score — otherwise Commons' habit of uploading three rear shots of the same
 * car wins and every listing opens on a tailgate.
 */
type Angle = "front" | "side" | "rear" | "detail" | "other";
const angleOf = (title: string): Angle =>
  DETAIL.test(title) ? "detail"
    : /\bfront\b|\bnose\b/i.test(title) ? "front"
      : /\brear\b|\bback\b|\btail\b/i.test(title) ? "rear"
        : /\bside\b|profile|three.quarter|3\/4/i.test(title) ? "side"
          : "other";

/** Best of each angle, in showroom order, then whatever else scored well. */
function assemble(ranked: { page: any; s: number }[]): Photo[] {
  const bucket = new Map<Angle, { page: any; s: number }[]>();
  for (const r of ranked) {
    const a = angleOf(String(r.page.title));
    (bucket.get(a) ?? bucket.set(a, []).get(a)!).push(r);
  }
  const picked: { page: any; s: number }[] = [];
  for (const a of ["front", "other", "side", "rear", "detail"] as Angle[]) {
    const next = bucket.get(a)?.shift();
    if (next) picked.push(next);
  }
  // Short of four because this model only has one or two angles on Commons? Top up by score.
  const rest = ranked.filter((r) => !picked.includes(r));
  while (picked.length < WANTED && rest.length) picked.push(rest.shift()!);
  return picked.slice(0, WANTED).map((r) => toPhoto(r.page));
}

function toPhoto(page: any): Photo {
  const info = page.imageinfo[0];
  const meta = info.extmetadata ?? {};
  return {
    // Strip the API's tracking parameters; the bare thumbnail URL is stable and cacheable.
    url: String(info.thumburl).split("?")[0].replace("//thumb.wikimedia.org/", "//upload.wikimedia.org/"),
    author: tidyAuthor(meta.Artist?.value ?? ""),
    licence: clean(meta.LicenseShortName?.value ?? "") || "see source",
    source: info.descriptionurl,
    detail: DETAIL.test(String(page.title)),
  };
}

/**
 * What to call this thing when the model number alone finds nothing. The catalogue's `body`
 * column is already the right noun for the specialist categories ("Backhoe loader",
 * "Fishing boat", "Coach"); the rest need the category word spelling out.
 */
function noun(row: Row, type: string): string {
  const body = row.body.replace(/\b(standard|semi|luxury|deluxe|tourist)\b/gi, "").trim();
  if (type === "bicycle") return `${body} bicycle`;
  if (type === "motorbike") return "motorcycle";
  if (type === "three-wheeler") return "auto rickshaw";
  if (type === "lorry") return `${body} truck`;
  if (type === "tractor") return "tractor";
  return body;
}

/**
 * The fallback pass, for models Commons has never photographed by name — most of the plant,
 * tractor, boat and bus catalogue. It looks for the maker plus the kind of machine, and only
 * accepts a file whose title carries both. The result is a photo of a comparable vehicle
 * rather than of that model, so it is flagged `loose` and the listing says so.
 */
async function findLoose(row: Row, type: string): Promise<Photo[]> {
  const n = noun(row, type);
  const words = n.toLowerCase().split(/\s+/).filter((w) => w.length > 3);
  if (!words.length) return [];
  const seen = new Map<string, { page: any; s: number }>();

  for (const q of [`intitle:"${row.make}" intitle:"${words[0]}"`, `"${row.make}" ${n}`]) {
    for (const page of await search(q, 20)) {
      if (seen.has(page.title)) continue;
      const info = page.imageinfo?.[0];
      const title = String(page.title).replace(/^File:/, "").replace(/_/g, " ");
      if (!info || !OK_MIME.has(info.mime) || info.width < 900) continue;
      if (WRONG.test(title)) continue;
      const low = title.toLowerCase();
      // Both halves must be present, or "Yamaha" alone returns a motorbike for a fishing boat.
      if (!low.includes(row.make.toLowerCase()) || !words.some((w) => low.includes(w))) continue;
      seen.set(page.title, { page, s: 5 + (info.width > info.height ? 1 : 0) - (DETAIL.test(title) ? 2 : 0) });
    }
    await sleep(220);
    if (seen.size >= WANTED) break;
  }
  return assemble([...seen.values()].sort((a, b) => b.s - a.s)).map((p) => ({ ...p, loose: true }));
}

async function findFor(row: Row, type: string): Promise<Photo[]> {
  // Narrow to wide: an exact title match is worth far more than a description match.
  const queries = [
    `intitle:"${row.make}" intitle:"${row.model}"`,
    `"${row.make} ${row.model}"`,
    `${row.make} ${row.model} ${type === "car" ? row.body : type}`,
  ];
  const seen = new Map<string, { page: any; s: number }>();
  for (const q of queries) {
    for (const page of await search(q)) {
      if (seen.has(page.title)) continue;
      const s = score(page, row);
      if (process.env.DEBUG_PHOTOS) console.error(`  ${s.toFixed(1)}  ${page.title}`);
      if (s > 0) seen.set(page.title, { page, s });
    }
    await sleep(220);
    // Enough good exterior shots already — don't burn requests on the looser queries.
    if ([...seen.values()].filter((v) => v.s >= 8).length >= WANTED) break;
  }
  const exact = assemble([...seen.values()].sort((a, b) => b.s - a.s));
  return exact.length >= 2 ? exact : findLoose(row, type);
}

/* ── Run ──────────────────────────────────────────────────────────────── */
const out: Record<string, { type: string; photos: Photo[] }> = {};
const thin: string[] = [];
let done = 0;

for (const { type, rows } of CATALOGUE) {
  for (const row of rows) {
    const key = `${row.make} ${row.model}`;
    if (ONLY && !key.toLowerCase().includes(ONLY)) continue;
    const photos = await findFor(row, type);
    out[key] = { type, photos };
    done++;
    if (photos.length < 2) thin.push(`${key} (${photos.length})`);
    process.stdout.write(`\r${done} rows searched — ${key.padEnd(34).slice(0, 34)} ${photos.length} photo(s)   `);
  }
}

const file = join(dirname(fileURLToPath(import.meta.url)), "photo-map.json");
writeFileSync(file, JSON.stringify(out, null, 1));
console.info(`\n\nWrote ${Object.keys(out).length} rows to photo-map.json.`);
console.info(`Rows with fewer than two photos (these fall back to the drawn artwork): ${thin.length}`);
for (const t of thin) console.info(`  · ${t}`);
