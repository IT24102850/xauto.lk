// src/data/vehicles.ts

import type { CarId } from "../scripts/car-kit";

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
  /** Shared id with the landing collection + car-kit (realistic materials, deep links like /showroom/?car=taycan). */
  carId?: CarId;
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
    carId: "ferrari",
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
    carId: "range-rover",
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
    carId: "taycan",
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
  {
    id: "corvette-c7",
    carId: "corvette",
    name: "Chevrolet Corvette Stingray",
    tagline: "American Coupe Bay",
    bodyType: "Coupe",
    fuel: "Petrol",
    year: 2017,
    priceLKR: 68_000_000,
    power: "466 PS",
    transmission: "8‑speed automatic",
    blurb:
      "The seventh‑generation Stingray in Torch Red: a hand‑built 6.2L LT1 V8 up front, Z51 performance pack, quad‑exit exhaust and a carbon‑look roof panel.",
    modelUrl: "/models/corvette-c7.glb",
    modelScale: 1,
    modelYaw: Math.PI,
    z: -54,
    accent: "#FF1E2D",
    specs: [
      { label: "Engine", value: "6.2L LT1 V8" },
      { label: "0–100 km/h", value: "3.8 s" },
      { label: "Top speed", value: "290 km/h" },
      { label: "Drive", value: "RWD" },
    ],
  },
  {
    id: "tesla-model-3",
    carId: "model-3",
    name: "Tesla Model 3",
    tagline: "Electric Sedan Bay",
    bodyType: "EV",
    fuel: "Electric",
    year: 2018,
    priceLKR: 27_900_000,
    power: "351 PS",
    transmission: "Single‑speed (direct drive)",
    blurb:
      "The Long Range dual‑motor Model 3: glass roof, minimalist 15‑inch touchscreen cabin, over‑the‑air updates and a 560 km WLTP range.",
    modelUrl: "/models/tesla-model-3.glb",
    modelScale: 1,
    modelYaw: Math.PI,
    z: -69,
    accent: "#E11D48",
    specs: [
      { label: "Range", value: "560 km (WLTP)" },
      { label: "0–100 km/h", value: "4.6 s" },
      { label: "Drive", value: "AWD" },
      { label: "Battery", value: "75 kWh" },
    ],
  },
  {
    id: "bmw-m5-cs",
    carId: "bmw-m5-cs",
    name: "BMW M5 CS",
    tagline: "Super Sedan Bay",
    bodyType: "Sedan",
    fuel: "Petrol",
    year: 2021,
    priceLKR: 0,
    power: "635 PS",
    transmission: "8‑speed M Steptronic",
    blurb:
      "The most extreme production M5: a 635 PS twin‑turbo V8, carbon‑fibre bonnet and roof, bronze forged wheels and M xDrive with a rear‑biased setup.",
    modelUrl: "/models/bmw-m5-cs.glb",
    modelScale: 1,
    modelYaw: 0,
    z: -84,
    accent: "#FF1E2D",
    specs: [
      { label: "Engine", value: "4.4L V8 Twin‑Turbo" },
      { label: "0–100 km/h", value: "2.9 s" },
      { label: "Top speed", value: "305 km/h" },
      { label: "Drive", value: "M xDrive AWD" },
    ],
  },
];

export const stations = [
  { id: 0, label: "Entrance", depth: "01", cameraIndex: 0 },
  { id: 1, label: "Performance", depth: "02", cameraIndex: 1 },
  { id: 2, label: "SUV Gallery", depth: "03", cameraIndex: 2 },
  { id: 3, label: "Electric", depth: "04", cameraIndex: 3 },
  { id: 4, label: "Corvette", depth: "05", cameraIndex: 4 },
  { id: 5, label: "Model 3", depth: "06", cameraIndex: 5 },
  { id: 6, label: "M5 CS", depth: "07", cameraIndex: 6 },
  { id: 7, label: "Reserve", depth: "08", cameraIndex: 7 },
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
  // Station 4 — Corvette: sweep from the left; car sits right of the card
  { position: [-4.4, 2.2, -48.0], target: [-1.4, 0.85, -54] },
  // Station 5 — Model 3: hero 3/4 from the right; car sits left of the card
  { position: [4.4, 2.3, -63.0], target: [1.4, 0.9, -69] },
  // Station 6 — M5 CS: sweep from the left; car sits right of the card
  { position: [-4.4, 2.4, -78.0], target: [-1.4, 0.95, -84] },
  // Station 7 — Reserve: pull back out through the aisle
  { position: [0, 3.0, 21], target: [0, 1.2, 1] },
] as const;
