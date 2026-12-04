// src/data/vehicles.ts

export type BodyType = "Coupe" | "SUV" | "Sedan" | "EV";
export type FuelType = "Petrol" | "Hybrid" | "Electric";

export interface Vehicle {
  id: string;
  name: string;
  tagline: string;
  bodyType: BodyType;
  fuel: FuelType;
  year: number;
  priceLKR: number;
  power: string;
  transmission: string;
  /** Short marketing line shown on the station HUD card. */
  blurb: string;
  /** Optional GLB path. If omitted, a procedural car is generated. */
  modelUrl?: string;
  /** How the loaded GLB should be scaled to the showroom. */
  modelScale?: number;
  /** Extra Y rotation (radians) applied to the loaded GLB so its front faces the aisle. */
  modelYaw?: number;
  /** Z‑position along the showroom corridor (negative = deeper). */
  z: number;
  /** Accent colour for calipers / HUD glow / podium ring. */
  accent: string;
  specs: { label: string; value: string }[];
}

export const vehicles: Vehicle[] = [
  {
    id: "ferrari-roma",
    name: "Ferrari Roma",
    tagline: "Performance Bay",
    bodyType: "Coupe",
    fuel: "Petrol",
    year: 2024,
    priceLKR: 165_000_000,
    power: "620 hp",
    transmission: "8‑speed DCT",
    blurb:
      "A front‑mid V8 grand tourer finished in Rosso Corsa with red calipers and active aero. The signature of the xauto.lk floor.",
    modelUrl: "/models/ferrari.glb",
    modelScale: 1,
    modelYaw: Math.PI,
    z: -9,
    accent: "#FF1E2D",
    specs: [
      { label: "Engine", value: "3.9L V8 Twin‑Turbo" },
      { label: "0–100 km/h", value: "3.4 s" },
      { label: "Top speed", value: "320 km/h" },
      { label: "Condition", value: "Brand new" },
    ],
  },
  {
    id: "range-rover-sport",
    name: "Range Rover Sport",
    tagline: "Executive SUV Gallery",
    bodyType: "SUV",
    fuel: "Hybrid",
    year: 2024,
    priceLKR: 92_500_000,
    power: "440 hp",
    transmission: "8‑speed automatic",
    blurb:
      "A mild‑hybrid luxury SUV with air suspension, three‑zone climate, and a cabin finished to private‑jet standards.",
    modelUrl: "/models/range-rover-sport.glb",
    modelScale: 1,
    modelYaw: 0,
    z: -24,
    accent: "#E11D48",
    specs: [
      { label: "Engine", value: "3.0L I6 MHEV" },
      { label: "Seats", value: "5" },
      { label: "Drive", value: "AWD" },
      { label: "Condition", value: "Certified" },
    ],
  },
  {
    id: "porsche-taycan",
    name: "Porsche Taycan Turbo S",
    tagline: "Electric Atrium",
    bodyType: "EV",
    fuel: "Electric",
    year: 2025,
    priceLKR: 108_000_000,
    power: "952 hp",
    transmission: "2‑speed (rear)",
    blurb:
      "A dual‑motor electric grand tourer with launch control, 800‑volt architecture, and silent, seamless surge.",
    modelUrl: "/models/porsche-taycan-turbo-s.glb",
    modelScale: 1,
    modelYaw: 0,
    z: -39,
    accent: "#E11D48",
    specs: [
      { label: "Range", value: "560 km (WLTP)" },
      { label: "0–100 km/h", value: "2.4 s" },
      { label: "Drive", value: "AWD" },
      { label: "Condition", value: "Brand new" },
    ],
  },
];

export const stations = [
  { id: 0, label: "Entrance", depth: "01", cameraIndex: 0 },
  { id: 1, label: "Performance", depth: "02", cameraIndex: 1 },
  { id: 2, label: "SUV Gallery", depth: "03", cameraIndex: 2 },
  { id: 3, label: "Electric", depth: "04", cameraIndex: 3 },
  { id: 4, label: "Reserve", depth: "05", cameraIndex: 4 },
];

/**
 * Camera keyframes. The scroll engine builds a Catmull‑Rom spline
 * through these points. Each car bay gets a cinematic 3/4 approach.
 */
export const cameraKeyframes = [
  // Station 0 — Entrance: wide, looking down the aisle
  { position: [0, 2.7, 23], target: [0, 1.0, 2] },
  // Station 1 — Ferrari: hero 3/4 from the right; car sits left of the card
  { position: [4.4, 2.3, -3.0], target: [1.4, 0.85, -9] },
  // Station 2 — Range Rover: sweep from the left; car sits right of the card
  { position: [-4.4, 2.4, -18.0], target: [-1.4, 1.0, -24] },
  // Station 3 — Taycan: hero 3/4 from the right; car sits left of the card
  { position: [4.4, 2.3, -33.0], target: [1.4, 0.9, -39] },
  // Station 4 — Reserve: pull back out through the aisle
  { position: [0, 3.0, 21], target: [0, 1.2, 1] },
] as const;
