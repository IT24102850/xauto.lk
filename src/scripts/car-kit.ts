import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

export type CarId = "taycan" | "ferrari" | "range-rover" | "corvette" | "model-3" | "bmw-m5-cs";
type Role = "paint" | "seat" | "seat2" | "carpet" | "glass" | "chrome" | "tyre";

export interface CarSpec { name: string; url: string; length: number; paint: number; seat?: number; roles: Partial<Record<Role, RegExp>> }

export const CARS: Record<CarId, CarSpec> = {
  taycan: { name: "Porsche Taycan", url: "/models/porsche-taycan-turbo-s.glb", length: 4.9, paint: 0x101115, seat: 0x7c1220,
    roles: { paint: /^por_taycan_paint$/, seat: /^por_taycan_leather[12]$/, seat2: /^por_taycan_(alcantara|cloth)$/, carpet: /^generic_carpet$/, glass: /^generic_windows_2$/, tyre: /^generic_(tyre|tread)$/ } },
  ferrari: { name: "Ferrari 458 Spider", url: "/models/ferrari.glb", length: 4.7, paint: 0xb5000c, seat: 0xa9693a,
    roles: { paint: /^Body_Color$/, seat: /^(Leather|Leather_red)$/, seat2: /^Interior_light$/, carpet: /^Carpet$/, glass: /^Glass_Gray$/, chrome: /^metal_(chrome|gray)$/, tyre: /^Tires$/ } },
  "range-rover": { name: "Range Rover Sport", url: "/models/range-rover-sport.glb", length: 4.9, paint: 0, roles: {} },
  corvette: { name: "Chevrolet Corvette Stingray", url: "/models/corvette-c7.glb", length: 4.49, paint: 0xc3101b, roles: { paint: /^CarpaintMain$/ } },
  "model-3": { name: "Tesla Model 3", url: "/models/tesla-model-3.glb", length: 4.69, paint: 0xe9eaee, seat: 0x17171a,
    roles: { paint: /^primary$/, seat: /^Seat_Leather_white\.0$/, carpet: /^Carpet\.0$/ } },
  "bmw-m5-cs": { name: "BMW M5 CS", url: "/models/bmw-m5-cs.glb", length: 4.97, paint: 0x1b3a26, roles: { paint: /^body$/ } },
};

/** Photo-studio surroundings: dark room with large softboxes, which give paint its long highlights. */
export function studioEnvironment(renderer: THREE.WebGLRenderer) {
  const room = new THREE.Scene();
  room.add(new THREE.Mesh(new THREE.SphereGeometry(30, 32, 16), new THREE.MeshBasicMaterial({ color: 0x15161a, side: THREE.BackSide })));
  const box = (w: number, h: number, x: number, y: number, z: number, power: number, color = 0xffffff) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide }));
    m.position.set(x, y, z); m.lookAt(0, 0, 0); room.add(m);
  };
  box(16, 7, 0, 12, 0, 3.2);
  box(18, 1.6, 0, 4, 12, 2.4);
  box(18, 1.2, 0, 3, -13, 2.0, 0xdce8ff);
  box(3, 9, -13, 4, 2, 2.6);
  box(2, 8, 13, 3, -3, 3.5, 0xff2a3c);
  box(40, 3, 0, -3, 14, 0.35);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const texture = pmrem.fromScene(room, 0.015).texture;
  pmrem.dispose();
  return texture;
}

export function createStudio(canvas: HTMLCanvasElement) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  scene.environment = studioEnvironment(renderer);
  const key = new THREE.DirectionalLight(0xffffff, 1.8); key.position.set(-3, 7, 5);
  const rim = new THREE.DirectionalLight(0xff2035, 2.4); rim.position.set(6, 2, -3);
  const fill = new THREE.HemisphereLight(0xdfe8ff, 0x1a1214, 0.5);
  scene.add(key, rim, fill);
  return { renderer, scene };
}

/** Soft contact shadow, so the car sits on the floor instead of floating. */
function contactShadow(w: number, d: number) {
  const c = document.createElement("canvas"); c.width = c.height = 256;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(128, 128, 20, 128, 128, 128);
  grad.addColorStop(0, "rgba(0,0,0,.92)"); grad.addColorStop(0.62, "rgba(0,0,0,.6)"); grad.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = grad; g.fillRect(0, 0, 256, 256);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
  mesh.rotation.x = -Math.PI / 2; mesh.position.y = 0.025;
  return mesh;
}

// One Draco decoder (and its worker pool) shared by every car on the page
let draco: DRACOLoader | null = null;
const sharedDraco = () => (draco ??= new DRACOLoader().setDecoderPath("/draco/gltf/"));

export async function loadCar(id: CarId, renderer: THREE.WebGLRenderer, onProgress?: (fraction: number) => void) {
  const spec = CARS[id];
  const loader = new GLTFLoader().setDRACOLoader(sharedDraco()).setMeshoptDecoder(MeshoptDecoder);
  const { scene: model } = await loader.loadAsync(spec.url, onProgress && ((e) => { if (e.total) onProgress(e.loaded / e.total); }));

  const made = new Map<THREE.Material, THREE.Material>();
  const byRole: Partial<Record<Role, THREE.MeshPhysicalMaterial[]>> = {};
  const aniso = renderer.capabilities.getMaxAnisotropy();
  model.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const old = o.material as THREE.MeshStandardMaterial;
    if (old.map) old.map.anisotropy = aniso;
    const role = (Object.keys(spec.roles) as Role[]).find((r) => spec.roles[r]!.test(old.name));
    if (!role) return;
    let m = made.get(old) as THREE.MeshPhysicalMaterial | undefined;
    if (!m) {
      m = new THREE.MeshPhysicalMaterial({ name: old.name, normalMap: old.normalMap, side: old.side });
      if (old.normalMap) m.normalScale.copy(old.normalScale);
      if (role === "paint") m.setValues({ color: spec.paint, metalness: 0.55, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.025 });
      if (role === "seat") m.setValues({ color: spec.seat, roughness: 0.5, sheen: 0.4, sheenColor: new THREE.Color(0xffffff), sheenRoughness: 0.6, clearcoat: 0.15, clearcoatRoughness: 0.4 });
      if (role === "seat2") m.setValues({ color: new THREE.Color(spec.seat).multiplyScalar(0.55), roughness: 0.85 });
      if (role === "carpet") m.setValues({ color: 0x0c0c0e, roughness: 1 });
      if (role === "glass") m.setValues({ color: 0x0d151c, metalness: 0.2, roughness: 0.02, transparent: true, opacity: 0.38, clearcoat: 1, depthWrite: false });
      if (role === "chrome") m.setValues({ color: 0x8f949c, metalness: 1, roughness: 0.22 });
      if (role === "tyre") m.setValues({ color: 0x0a0a0b, roughness: 0.82, map: old.map });
      made.set(old, m);
      (byRole[role] ??= []).push(m);
    }
    o.material = m;
  });

  const size = new THREE.Box3().setFromObject(model, true).getSize(new THREE.Vector3());
  model.scale.multiplyScalar(spec.length / Math.max(size.x, size.z));
  const box = new THREE.Box3().setFromObject(model, true);
  const c = box.getCenter(new THREE.Vector3());
  model.position.x -= c.x; model.position.z -= c.z; model.position.y -= box.min.y;
  const fit = box.getSize(new THREE.Vector3());
  const group = new THREE.Group();
  const shadow = contactShadow(fit.x * 1.35, fit.z * 1.2);
  group.add(model, shadow);

  return {
    group, shadow,
    height: fit.y,
    canPaint: !!byRole.paint,
    canSeat: !!byRole.seat,
    setPaint: (color: number) => byRole.paint?.forEach((m) => m.color.setHex(color)),
    setSeat: (color: number) => {
      byRole.seat?.forEach((m) => m.color.setHex(color));
      byRole.seat2?.forEach((m) => m.color.setHex(color).multiplyScalar(0.55));
    },
    dispose: () => group.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.geometry.dispose();
      const m = o.material as THREE.MeshStandardMaterial;
      m.map?.dispose(); m.normalMap?.dispose(); m.dispose();
    }),
  };
}
