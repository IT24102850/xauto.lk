/**
 * Generates the studio artwork used by seeded listings that have no dealer photos yet.
 *
 * Why vector art rather than stock photos: these ship with the site, so they always load,
 * cost ~2 KB each, carry no licence and look like one set instead of a scrape. A dealer's
 * own photos replace them the moment they upload any.
 *
 *   node scripts/make-stock-art.mjs     → writes public/stock/<shape>-<colour>.svg
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PAINTS, VIEWS, card } from "./stock-draw.mjs";
import { SHAPES } from "./stock-shapes.mjs";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "stock");
mkdirSync(OUT, { recursive: true });

let n = 0;
for (const [shape, draw] of Object.entries(SHAPES)) {
  for (const [name, hex] of Object.entries(PAINTS)) {
    for (const view of Object.keys(VIEWS)) {
      // The default view keeps the bare name, so links written before the other views existed still resolve.
      writeFileSync(join(OUT, `${shape}-${name}${view === "side" ? "" : `-${view}`}.svg`), card(draw, hex, view));
      n++;
    }
  }
}
const [s, p, v] = [SHAPES, PAINTS, VIEWS].map((o) => Object.keys(o).length);
console.info(`Wrote ${n} files to public/stock/ (${s} shapes × ${p} colours × ${v} views)`);
