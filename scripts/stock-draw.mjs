/**
 * Drawing primitives for the seeded-listing artwork.
 *
 * Shapes are described in a 1000 × 400 side-profile box with y = 0 at the ground,
 * so each vehicle spec reads like a measurement rather than SVG soup.
 */
export const P = "var(--p)";   // paint, set per file
export const D = "#1b1d24";    // shadowed lower body
export const G = "#8fb4d8";    // glass
export const M = "#575c66";    // metal / mechanical

export const box = (x, y, w, h, r = 10, fill = P) =>
  `<rect x="${x}" y="${400 - y - h}" width="${w}" height="${h}" rx="${r}" fill="${fill}"/>`;

export const poly = (pts, fill = P) =>
  `<path d="M${pts.map(([x, y]) => `${x},${400 - y}`).join("L")}Z" fill="${fill}"/>`;

export const dot = (cx, cy, r, fill) => `<circle cx="${cx}" cy="${400 - cy}" r="${r}" fill="${fill}"/>`;

export const bar = (x1, y1, x2, y2, w = 9, stroke = M) =>
  `<path d="M${x1},${400 - y1}L${x2},${400 - y2}" stroke="${stroke}" stroke-width="${w}" stroke-linecap="round" fill="none"/>`;

/** Tyre + rim as one unit, so every vehicle's wheels match. */
export const wheel = (cx, r, rim = 0.5) =>
  dot(cx, r, r, "#0e1016") + dot(cx, r, r * rim, "#4a4e58") + dot(cx, r, r * rim * 0.42, "#23262e");

/** Open ring — a spoked wheel reads as a rim, not a solid disc. */
export const ring = (cx, cy, r, w, stroke) =>
  `<circle cx="${cx}" cy="${400 - cy}" r="${r}" fill="none" stroke="${stroke}" stroke-width="${w}"/>`;

/** Half-arc over a wheel, for mudguards and tractor fenders. */
export const arc = (cx, cy, r, w, stroke = P) =>
  `<path d="M${cx - r},${400 - cy}A${r},${r} 0 0 1 ${cx + r},${400 - cy}" fill="none" stroke="${stroke}" stroke-width="${w}" stroke-linecap="round"/>`;

/** Evenly spaced window strip, for vans and buses. */
export const windows = (x, y, w, h, n) =>
  Array.from({ length: n }, (_, i) => box(x + (i * w) / n + 6, y, w / n - 12, h, 6, G)).join("");

/** The studio, tinted per view so four shots of one vehicle don't look like one file. */
const backdrop = (glow) => `<defs>
<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#191b22"/><stop offset="1" stop-color="#0b0c10"/></linearGradient>
<radialGradient id="pool" cx="50%" cy="100%" r="62%"><stop offset="0" stop-color="${glow}" stop-opacity=".3"/><stop offset="1" stop-color="${glow}" stop-opacity="0"/></radialGradient>
<radialGradient id="shade" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#000" stop-opacity=".62"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
</defs>`;

/**
 * The four shots every listing gets. A buyer scrolling a gallery wants to see the vehicle
 * from more than one angle, and these are the angles a single side profile can honestly give:
 * both flanks, plus a tighter crop at each end. The crops use a viewBox window rather than a
 * second drawing, so nothing has to be modelled twice.
 *
 * The crops keep the floor line and the full height of the tallest shape (the heavy-duty
 * boom, which tops out at y = 220), and drop 240 px from the far end. Tighter than this and
 * a wheel fills the frame instead of the vehicle.
 */
export const VIEWS = {
  side: { box: "0 0 1000 562", flip: false, glow: "#ff3350" },
  far: { box: "0 0 1000 562", flip: true, glow: "#4f7bd8" },
  front: { box: "0 135 760 427", flip: false, glow: "#ff3350" },
  rear: { box: "240 135 760 427", flip: false, glow: "#8a93a4" },
};

/** One 16:9 card: studio backdrop, floor glow, contact shadow, then the vehicle. */
export const card = (draw, paint, view = "side") => {
  const v = VIEWS[view];
  // Mirroring is about x = 500, so the vehicle stays centred on the floor glow.
  const flank = v.flip ? ' transform="translate(1000,0) scale(-1,1)"' : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${v.box}" width="1000" height="562" role="img" style="--p:${paint}">
${backdrop(v.glow)}
<rect width="1000" height="562" fill="url(#sky)"/>
<rect y="300" width="1000" height="262" fill="url(#pool)"/>
<g transform="translate(0,150)"><ellipse cx="500" cy="396" rx="400" ry="38" fill="url(#shade)"/>
<g${flank}>${draw()}</g>
</g></svg>`;
};

/** Paints that read clearly on the dark backdrop and match what people actually buy here. */
export const PAINTS = {
  white: "#e8eaee", silver: "#9aa0ab", black: "#23262d", red: "#c8202f",
  blue: "#2b5f9e", grey: "#5d636e", pearl: "#d7cfc2", green: "#2f5f45", maroon: "#6d2230",
};
