/**
 * Downloads the catalogue's listing photos so the site serves them itself.
 *
 *   node scripts/fetch-photos.mjs            → public/photos/*.jpg, map updated in place
 *   node scripts/fetch-photos.mjs --force    → re-download even if the file is already there
 *
 * Why not just hotlink Wikimedia: upload.wikimedia.org throttles hard — eight parallel
 * requests already returns 429 for most of them — so a listing grid would show broken
 * images. Serving our own copies from the CDN is faster, can't be rate limited, and keeps
 * someone else's bandwidth out of our critical path. The licences still travel with the
 * photos: `imageCredits` on each listing, rendered under the gallery.
 *
 * It is deliberately slow and sequential for the same reason, and resumable: a file already
 * on disk is skipped, so an interrupted run picks up where it stopped.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const MAP = join(ROOT, "server", "src", "scripts", "photo-map.json");
const OUT = join(ROOT, "public", "photos");
const UA = "xauto-catalogue/1.0 (vehicle marketplace demo; caching listing photos locally instead of hotlinking)";
const WIDTH = 500;              // covers the card grid and the detail stage
const GAP = 400;                // be a good citizen; this is someone else's bandwidth
const FORCE = process.argv.includes("--force");

/**
 * Fetch through Special:FilePath rather than upload.wikimedia.org directly.
 *
 * The CDN rate-limits direct thumbnail hotlinks aggressively — measured here, the fifth
 * request in a row at 300 ms spacing already comes back 429. The PHP entry point serves the
 * same bytes, rounds the width up to the nearest standard size for us, and sustains the
 * whole run without throttling.
 */
const viaPhp = (sourcePage, width) => {
  const file = decodeURIComponent(sourcePage.split("/wiki/File:")[1] ?? "");
  return file ? `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}?width=${width}` : "";
};

const SIZES = [20, 40, 60, 120, 250, 330, 500, 960, 1280, 1920, 3840];
const atWidth = (url, w) => {
  const m = /^(.+\/thumb\/.+\/)(\d+)px-(.+)$/.exec(url);
  if (!m) return url;
  const have = Number(m[2]);
  const want = SIZES.find((s) => s >= w && s <= have);
  return want && want !== have ? `${m[1]}${want}px-${m[3]}` : url;
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** One request, backing off politely when told to. */
async function grab(url) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const res = await fetch(url, { headers: { "user-agent": UA, accept: "image/*" } }).catch(() => null);
    if (res?.ok) return Buffer.from(await res.arrayBuffer());
    if (res && res.status !== 429 && res.status < 500) return { status: res.status };
    // 429 or a 5xx: wait longer each time. The CDN hands out long penalties under load.
    await sleep([5000, 15000, 45000, 90000][attempt] ?? 90000);
  }
  return { status: 429 };
}

const map = JSON.parse(readFileSync(MAP, "utf8"));
mkdirSync(OUT, { recursive: true });

let saved = 0, skipped = 0, failed = 0, bytes = 0;
const rows = Object.entries(map).filter(([, v]) => v.photos.length >= 2);
const total = rows.reduce((a, [, v]) => a + v.photos.length, 0);
let seen = 0;

for (const [key, entry] of rows) {
  for (const [i, photo] of entry.photos.entries()) {
    seen++;
    const ext = (/\.(jpe?g|png|webp)$/i.exec(decodeURIComponent(photo.url))?.[1] ?? "jpg").toLowerCase().replace("jpeg", "jpg");
    // Hash the source URL into the name so a re-run of find:photos can't collide two models.
    const name = `${slug(key)}-${i + 1}-${createHash("sha1").update(photo.url).digest("hex").slice(0, 6)}.${ext}`;
    const file = join(OUT, name);
    photo.local = `/photos/${name}`;

    if (!FORCE && existsSync(file) && statSync(file).size > 1024) { skipped++; bytes += statSync(file).size; continue; }

    const got = await grab(viaPhp(photo.source, WIDTH) || atWidth(photo.url, WIDTH));
    if (Buffer.isBuffer(got)) {
      writeFileSync(file, got);
      saved++; bytes += got.length;
    } else {
      failed++;
      delete photo.local;     // fall back to the remote URL for this one
      console.error(`\n  ${got.status} ${key} #${i + 1}`);
    }
    process.stdout.write(`\r${seen}/${total}  saved ${saved}  skipped ${skipped}  failed ${failed}  ${(bytes / 1048576).toFixed(1)} MB   `);
    await sleep(GAP);
  }
}

writeFileSync(MAP, JSON.stringify(map, null, 1));
console.info(`\n\n${saved} downloaded, ${skipped} already present, ${failed} failed — ${(bytes / 1048576).toFixed(1)} MB in public/photos/`);
if (failed) console.info("Re-run to retry the failures; files already on disk are skipped.");
