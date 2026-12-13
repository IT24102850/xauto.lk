/**
 * What can be listed in inventory, by vehicle type (categories as Sri Lankan buyers browse them).
 * Pure data, no imports: the API validates against it and the Astro frontend imports it directly,
 * so the vendor form, marketplace filters and server rules can't drift apart.
 * Parts, services and rentals aren't stock units, so they aren't vehicle types.
 */
export interface VehicleTypeSpec {
  id: string;
  /** Category name, plural, as used in browse menus */
  label: string;
  /** Short name for tabs and chips */
  short: string;
  /** Singular, for a single listing */
  one: string;
  bodies: readonly string[];
  /** Which spec fields apply. Fields that don't are hidden in forms and never stored. */
  fuel: boolean;
  gearbox: boolean;
  mileage: boolean;
  engine: boolean;
}

export const VEHICLE_TYPES = [
  { id: "car", label: "Cars", short: "Cars", one: "Car", bodies: ["Sedan", "Hatchback", "Wagon", "SUV", "Coupe", "Convertible", "MPV", "Pickup", "Other"], fuel: true, gearbox: true, mileage: true, engine: true },
  { id: "motorbike", label: "Motorbikes & Scooters", short: "Motorbikes", one: "Motorbike", bodies: ["Scooter", "Commuter", "Sports", "Cruiser", "Off-road", "Other"], fuel: true, gearbox: true, mileage: true, engine: true },
  { id: "three-wheeler", label: "Three Wheelers", short: "Three Wheelers", one: "Three wheeler", bodies: ["Passenger", "Goods carrier", "Other"], fuel: true, gearbox: true, mileage: true, engine: true },
  { id: "van", label: "Vans", short: "Vans", one: "Van", bodies: ["Passenger van", "Cargo van", "Mini van", "Other"], fuel: true, gearbox: true, mileage: true, engine: true },
  { id: "bus", label: "Buses", short: "Buses", one: "Bus", bodies: ["Mini bus", "Standard bus", "Coach", "Other"], fuel: true, gearbox: true, mileage: true, engine: true },
  { id: "lorry", label: "Lorries & Trucks", short: "Lorries", one: "Lorry", bodies: ["Open body", "Box / covered", "Tipper", "Freezer", "Crew cab", "Other"], fuel: true, gearbox: true, mileage: true, engine: true },
  { id: "heavy-duty", label: "Heavy Duty", short: "Heavy Duty", one: "Machine", bodies: ["Excavator", "Backhoe loader", "Wheel loader", "Crane", "Forklift", "Roller", "Other"], fuel: true, gearbox: false, mileage: false, engine: false },
  { id: "tractor", label: "Tractors", short: "Tractors", one: "Tractor", bodies: ["Two-wheel (hand)", "Four-wheel", "Other"], fuel: true, gearbox: true, mileage: false, engine: true },
  { id: "boat", label: "Boats & Water Transport", short: "Boats", one: "Boat", bodies: ["Fishing boat", "Speed boat", "Jet ski", "Yacht", "Other"], fuel: true, gearbox: false, mileage: false, engine: false },
  { id: "bicycle", label: "Bicycles", short: "Bicycles", one: "Bicycle", bodies: ["Road", "Mountain", "City / hybrid", "Kids", "Electric", "Other"], fuel: false, gearbox: false, mileage: false, engine: false },
] as const satisfies readonly VehicleTypeSpec[];

export type VehicleTypeId = (typeof VEHICLE_TYPES)[number]["id"];
/** Words buyers type for each type, so a search for "tuk tuk" or "bikes" browses that category. */
const ALIASES: Record<VehicleTypeId, string[]> = {
  car: ["car", "cars"],
  motorbike: ["motorbike", "motorbikes", "motorcycle", "motorcycles", "bike", "bikes", "scooter", "scooters", "scooty"],
  "three-wheeler": ["three wheeler", "three wheelers", "threewheeler", "3 wheeler", "3wheeler", "tuk", "tuk tuk", "tuktuk", "trishaw"],
  van: ["van", "vans"], bus: ["bus", "buses", "coach"],
  lorry: ["lorry", "lorries", "truck", "trucks", "tipper"],
  "heavy-duty": ["heavy duty", "heavy machinery", "machinery", "excavator", "backhoe", "loader", "crane", "forklift"],
  tractor: ["tractor", "tractors", "land master", "landmaster"],
  boat: ["boat", "boats", "jet ski", "yacht"],
  bicycle: ["bicycle", "bicycles", "cycle", "cycles", "push bike"],
};
/** The type a whole search query names, if it names one ("Bikes" → motorbike). */
export function typeFromQuery(q: string): VehicleTypeId | null {
  const n = q.toLowerCase().replace(/[-_]/g, " ").replace(/\s+/g, " ").trim();
  for (const [id, words] of Object.entries(ALIASES)) if (words.includes(n)) return id as VehicleTypeId;
  return null;
}
export const VEHICLE_TYPE_IDS = VEHICLE_TYPES.map((t) => t.id) as [VehicleTypeId, ...VehicleTypeId[]];
export const typeSpec = (id: string | undefined | null): VehicleTypeSpec => VEHICLE_TYPES.find((t) => t.id === id) ?? VEHICLE_TYPES[0];

/** Every body style across all types (for the database enum). */
export const BODIES = [...new Set(VEHICLE_TYPES.flatMap((t) => t.bodies))] as [string, ...string[]];
export const FUELS = ["Petrol", "Diesel", "Hybrid", "Plug-in Hybrid", "Electric"] as const;
export const TRANSMISSIONS = ["Automatic", "Manual", "Tiptronic"] as const;
export const CONDITIONS = ["Brand New", "Reconditioned", "Used"] as const;
