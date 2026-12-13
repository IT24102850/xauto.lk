/** Vehicle types and specs, shared with the API (single source of truth: server/src/taxonomy.ts). */
export { BODIES, CONDITIONS, FUELS, TRANSMISSIONS, VEHICLE_TYPES, typeSpec, type VehicleTypeId, type VehicleTypeSpec } from "../../server/src/taxonomy";
import { typeSpec } from "../../server/src/taxonomy";

interface Specs { type?: string; condition?: string; bodyType?: string; fuel?: string; transmission?: string; engineCc?: number; mileage?: number; year?: number }

/** "Toyota Aqua" style listings get a short tag: "2018 · Car · Hatchback". */
export function listingTag(v: Specs) {
  const t = typeSpec(v.type);
  return [v.year, t.one, v.bodyType && v.bodyType !== "Other" ? v.bodyType : null].filter(Boolean).join(" · ");
}

/** The one-line spec summary, only with fields that apply to this type: "Reconditioned · 1,500 cc · 42,000 km · Hybrid · Automatic". */
export function specLine(v: Specs, { condition = true } = {}) {
  const t = typeSpec(v.type);
  return [
    condition && v.condition,
    t.engine && v.engineCc ? `${v.engineCc.toLocaleString("en-LK")} cc` : null,
    t.mileage && v.mileage != null ? `${v.mileage.toLocaleString("en-LK")} km` : null,
    t.fuel && v.fuel,
    t.gearbox && v.transmission,
  ].filter(Boolean) as string[];
}
