// src/scripts/showroom-scene.ts
import * as THREE from "three";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { Reflector } from "three/addons/objects/Reflector.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { vehicles, type Vehicle } from "../data/vehicles";
import { loadCar, studioEnvironment } from "./car-kit";

export type Quality = "high" | "balanced";

export interface SceneHandle {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  focusVehicle: (vehicleId: string) => void;
  clearFocus: () => void;
  setQuality: (q: Quality) => void;
  dispose: () => void;
  render: () => void;
  onLoaded: (cb: () => void) => void;
}

const hexToInt = (hex: string) => parseInt(hex.replace("#", "0x"), 16);

/* ── Backdrop ───────────────────────────────────────────────────── */

function createGradientTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = 2;
  c.height = 512;
  const ctx = c.getContext("2d")!;
  const g = ctx.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, "#05050a"); // deep charcoal sky
  g.addColorStop(0.55, "#0b0910");
  g.addColorStop(1, "#1a0c11"); // subtle red-black at the floor line
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 2, 512);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/* ── Architecture pieces ────────────────────────────────────────── */

function createNeonStrip(x: number, z: number, height = 6, color = 0xff1e2d): THREE.Mesh {
  const geo = new THREE.BoxGeometry(0.1, height, 0.1);
  const mat = new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: 0.9,
    roughness: 0.4,
    metalness: 0,
    toneMapped: false,
  });
  const strip = new THREE.Mesh(geo, mat);
  strip.position.set(x, height / 2 + 0.05, z);
  return strip;
}

function createCeilingBaffle(z: number): THREE.Group {
  const group = new THREE.Group();
  const panelMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xfff6ee,
    emissiveIntensity: 0.12,
    roughness: 1,
    toneMapped: false,
  });
  const panel = new THREE.Mesh(new THREE.BoxGeometry(5, 0.08, 1.4), panelMat);
  panel.position.set(0, 7.4, z);
  group.add(panel);
  return group;
}

/* A rotating turntable podium with a glowing neon rim and a spotlight. */
function createPodium(z: number, accent: number): { group: THREE.Group; spot: THREE.SpotLight } {
  const group = new THREE.Group();
  group.position.z = z;

  // Disc base (dark glossy)
  const disc = new THREE.Mesh(
    new THREE.CylinderGeometry(3.3, 3.5, 0.32, 72),
    new THREE.MeshStandardMaterial({
      color: 0x0c0c12,
      metalness: 0.6,
      roughness: 0.5,
      envMapIntensity: 0.8,
    }),
  );
  disc.position.y = 0.16;
  disc.receiveShadow = true;
  group.add(disc);

  // Glowing neon rim ring
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(3.42, 0.055, 20, 96),
    new THREE.MeshStandardMaterial({
      color: accent,
      emissive: accent,
      emissiveIntensity: 0.55,
      toneMapped: false,
    }),
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.33;
  group.add(ring);

  // Inner thin ring on the floor
  const floorRing = new THREE.Mesh(
    new THREE.RingGeometry(3.7, 3.95, 96),
    new THREE.MeshBasicMaterial({
      color: accent,
      transparent: true,
      opacity: 0.08,
      side: THREE.DoubleSide,
      toneMapped: false,
    }),
  );
  floorRing.rotation.x = -Math.PI / 2;
  floorRing.position.y = 0.012;
  group.add(floorRing);

  // Volumetric light cone (god ray)
  const cone = new THREE.Mesh(
    new THREE.CylinderGeometry(0.25, 3.0, 7.0, 40, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.008,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    }),
  );
  cone.position.y = 3.9;
  group.add(cone);

  // Overhead softbox key: warm-neutral, wide penumbra, pools gently on the car and podium
  const spot = new THREE.SpotLight(0xfff4e8, 120, 0, Math.PI / 5, 0.95, 2);
  spot.position.set(1.2, 8.2, 2.4);
  spot.target.position.set(0, 0.6, 0);
  group.add(spot, spot.target);

  // Cool rim from behind to trace the roofline and shoulders against the dark room
  const rim = new THREE.SpotLight(0xd6e4ff, 45, 0, Math.PI / 5, 0.9, 2);
  rim.position.set(-0.6, 4.2, -6.2);
  rim.target.position.set(0, 1.0, 1.2);
  group.add(rim, rim.target);

  return { group, spot };
}

/* ── Procedural fallback car (used only if a GLB fails) ──────────── */

function createProceduralCar(bodyColor: number, accentColor: number, bodyType: Vehicle["bodyType"]): THREE.Group {
  const car = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color: bodyColor, metalness: 0.7, roughness: 0.2, envMapIntensity: 1.4 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x0b1018, metalness: 0.6, roughness: 0.1 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x0a0b0d, roughness: 0.9 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xcfd3d8, metalness: 0.95, roughness: 0.18 });
  const caliperMat = new THREE.MeshStandardMaterial({ color: accentColor, roughness: 0.4 });
  const lightMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 2.4, toneMapped: false });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0xff1e2d, emissive: 0xff1e2d, emissiveIntensity: 2, toneMapped: false });

  let bodyW = 1.9, bodyH = 0.7, bodyL = 4.4, cabinW = 1.5, cabinH = 0.6, cabinL = 2.0, roofY = 1.3;
  if (bodyType === "SUV") { bodyH = 1.0; bodyL = 4.8; cabinW = 1.7; cabinH = 0.75; cabinL = 2.6; roofY = 1.75; }
  else if (bodyType === "Sedan") { bodyL = 4.9; cabinL = 2.3; roofY = 1.4; }
  else if (bodyType === "EV") { bodyH = 0.66; bodyL = 4.6; cabinH = 0.55; roofY = 1.25; }

  const body = new THREE.Mesh(new THREE.BoxGeometry(bodyW, bodyH, bodyL), paint);
  body.position.y = bodyH / 2 + 0.15; body.castShadow = true; car.add(body);
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(cabinW, cabinH, cabinL), glass);
  cabin.position.set(0, bodyH + cabinH / 2 + 0.15, -0.15); cabin.castShadow = true; car.add(cabin);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(cabinW + 0.08, 0.07, cabinL - 0.2), paint);
  roof.position.set(0, roofY, -0.15); car.add(roof);

  const wheelGeo = new THREE.CylinderGeometry(0.38, 0.38, 0.28, 28);
  const rimGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.3, 28);
  const caliperGeo = new THREE.BoxGeometry(0.12, 0.22, 0.08);
  const halfW = bodyW / 2 - 0.1, wheelZ = bodyL / 2 - 0.9;
  for (const [x, z] of [[-halfW, wheelZ], [halfW, wheelZ], [-halfW, -wheelZ], [halfW, -wheelZ]] as [number, number][]) {
    const wheel = new THREE.Mesh(wheelGeo, tireMat); wheel.rotation.z = Math.PI / 2; wheel.position.set(x, 0.38, z); wheel.castShadow = true; car.add(wheel);
    const rim = new THREE.Mesh(rimGeo, rimMat); rim.rotation.z = Math.PI / 2; rim.position.set(x, 0.38, z); car.add(rim);
    const caliper = new THREE.Mesh(caliperGeo, caliperMat); caliper.position.set(x + (x > 0 ? -0.14 : 0.14), 0.38, z); car.add(caliper);
  }
  for (const x of [-0.6, 0.6]) {
    const h = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.12, 0.08), lightMat); h.position.set(x, bodyH * 0.65, bodyL / 2 + 0.01); car.add(h);
    const t = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.1, 0.06), tailMat); t.position.set(x, bodyH * 0.7, -bodyL / 2 - 0.01); car.add(t);
  }
  return car;
}

/* ── Main initialiser ───────────────────────────────────────────── */

/** `firstCar` (a carId or vehicle id, e.g. from ?car=) jumps the model download queue. */
export function createShowroomScene(canvas: HTMLCanvasElement, quality: Quality = "high", firstCar?: string | null): SceneHandle {
  const isMobile = window.matchMedia("(max-width: 760px)").matches;
  let useReflector = quality === "high" && !isMobile;

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: quality === "high" && !isMobile,
    alpha: false,
    powerPreference: "high-performance",
  });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, quality === "high" && !isMobile ? 2 : 1.25));
  renderer.shadowMap.enabled = quality === "high" && !isMobile;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.92;

  const scene = new THREE.Scene();
  scene.background = createGradientTexture();
  scene.fog = new THREE.FogExp2(0x05050a, 0.008);

  const camera = new THREE.PerspectiveCamera(isMobile ? 64 : 48, window.innerWidth / window.innerHeight, 0.1, 200);
  camera.position.set(0, 2.9, 24);

  /* Reflections: the same dark photo studio (big softboxes, black walls) the landing page uses.
     Most of a car's realism comes from these long, soft highlights — not from direct lights. */
  const env = studioEnvironment(renderer);
  scene.environment = env;
  scene.environmentIntensity = 0.75;

  /* Global fill — very low, so shadows under and between cars stay dark */
  const hemi = new THREE.HemisphereLight(0xdfe6f5, 0x0d0a0b, 0.18);
  scene.add(hemi);

  /* Floor — a real mirror on high quality, glossy dark otherwise */
  const floorExtent = 160;
  let reflector: Reflector | null = null;
  let staticFloor: THREE.Mesh | null = null;

  const addFloor = () => {
    if (useReflector) {
      reflector = new Reflector(new THREE.PlaneGeometry(60, floorExtent), {
        color: 0x0a0a10,
        textureWidth: Math.min(1024, window.innerWidth),
        textureHeight: Math.min(1024, window.innerHeight),
        clipBias: 0.003,
      });
      reflector.rotation.x = -Math.PI / 2;
      reflector.position.set(0, 0, -30);
      scene.add(reflector);
      // A faint dark tint plane on top to keep the mirror moody
      const tint = new THREE.Mesh(
        new THREE.PlaneGeometry(60, floorExtent),
        new THREE.MeshBasicMaterial({ color: 0x05050a, transparent: true, opacity: 0.78 }),
      );
      tint.rotation.x = -Math.PI / 2;
      tint.position.set(0, 0.002, -30);
      scene.add(tint);
      staticFloor = tint;
    } else {
      staticFloor = new THREE.Mesh(
        new THREE.PlaneGeometry(60, floorExtent),
        new THREE.MeshStandardMaterial({ color: 0x0a0a0f, metalness: 0.92, roughness: 0.28, envMapIntensity: 1.1 }),
      );
      staticFloor.rotation.x = -Math.PI / 2;
      staticFloor.position.set(0, 0, -30);
      staticFloor.receiveShadow = true;
      scene.add(staticFloor);
    }
  };
  addFloor();

  /* Red guide strips painting the aisle toward the back */
  for (const x of [-1.6, 1.6]) {
    const strip = new THREE.Mesh(
      new THREE.PlaneGeometry(0.08, floorExtent),
      new THREE.MeshBasicMaterial({ color: 0xff1e2d, transparent: true, opacity: 0.3, toneMapped: false }),
    );
    strip.rotation.x = -Math.PI / 2;
    strip.position.set(x, 0.014, -30);
    scene.add(strip);
  }

  /* Entrance portal arch (white, lit) */
  const portal = new THREE.Group();
  const portalMat = new THREE.MeshStandardMaterial({ color: 0x2b2d33, metalness: 0.8, roughness: 0.38 });
  const pillarGeo = new THREE.BoxGeometry(0.4, 9, 0.6);
  const pl = new THREE.Mesh(pillarGeo, portalMat); pl.position.set(-4.2, 4.5, 6);
  const pr = new THREE.Mesh(pillarGeo, portalMat); pr.position.set(4.2, 4.5, 6);
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.5, 0.6), portalMat); lintel.position.set(0, 9, 6);
  const portalGlow = new THREE.Mesh(
    new THREE.BoxGeometry(0.08, 8.6, 0.08),
    new THREE.MeshStandardMaterial({ color: 0xff1e2d, emissive: 0xff1e2d, emissiveIntensity: 1.0, toneMapped: false }),
  );
  portalGlow.position.set(-4.0, 4.5, 6.3);
  const portalGlow2 = portalGlow.clone(); portalGlow2.position.x = 4.0;
  portal.add(pl, pr, lintel, portalGlow, portalGlow2);
  scene.add(portal);

  /* Neon strips + ceiling baffles down the corridor */
  for (const z of [0, -14, -28, -42, -56, -70, -84, -98]) {
    scene.add(createNeonStrip(-6.5, z));
    scene.add(createNeonStrip(6.5, z));
    scene.add(createCeilingBaffle(z));
  }

  /* Cars + podiums */
  const carMap = new Map<string, THREE.Object3D>();
  const carDisposers: (() => void)[] = [];
  // Download cars nearest-first, two at a time, so the bay you're looking at isn't starved by
  // the ~23 MB of models further down the aisle. A deep-linked car goes to the front.
  const loadQueue: (() => Promise<unknown>)[] = [];
  let inFlight = 0;
  const pump = () => {
    while (inFlight < 2 && loadQueue.length) {
      inFlight++;
      loadQueue.shift()!().finally(() => { inFlight--; pump(); });
    }
  };
  const queueLoad = (urgent: boolean, task: () => Promise<unknown>) => {
    if (urgent) loadQueue.unshift(task); else loadQueue.push(task);
    queueMicrotask(pump);
  };
  const spinning: THREE.Object3D[] = [];
  let pending = 0;
  let loadedCbs: (() => void)[] = [];
  const fireLoaded = () => { loadedCbs.forEach((cb) => cb()); loadedCbs = []; };

  const draco = new DRACOLoader().setDecoderPath("/draco/");
  const loader = new GLTFLoader().setDRACOLoader(draco).setMeshoptDecoder(MeshoptDecoder);

  const placeModel = (model: THREE.Object3D, v: Vehicle) => {
    // Orient first so the car's front faces down the aisle.
    model.rotation.y = v.modelYaw ?? 0;

    // Normalise scale by the longest dimension, then seat on the podium.
    const box = new THREE.Box3().setFromObject(model, true);
    const size = box.getSize(new THREE.Vector3());
    const targetLen = v.bodyType === "SUV" ? 4.9 : 4.7;
    const longest = Math.max(size.x, size.y, size.z) || 1;
    model.scale.setScalar((v.modelScale ?? 1) * (targetLen / longest));

    const box2 = new THREE.Box3().setFromObject(model, true);
    const center = box2.getCenter(new THREE.Vector3());
    const inner = new THREE.Group();
    model.position.set(-center.x, -box2.min.y, -center.z);
    inner.add(model);

    const pivot = new THREE.Group();
    pivot.add(inner);
    pivot.position.set(0, 0.33, v.z); // on top of the podium disc
    pivot.rotation.y = -0.5; // slight 3/4 presentation
    return pivot;
  };

  for (const v of vehicles) {
    const accent = hexToInt(v.accent);
    const { group: podium } = createPodium(v.z, accent);
    scene.add(podium);

    // Procedural placeholder (shown until the GLB arrives, or if it fails)
    const placeholder = createProceduralCar(0x111318, accent, v.bodyType);
    const phPivot = new THREE.Group();
    placeholder.position.y = 0;
    phPivot.add(placeholder);
    phPivot.position.set(0, 0.33, v.z);
    phPivot.rotation.y = -0.5;
    scene.add(phPivot);
    carMap.set(v.id, phPivot);
    spinning.push(phPivot);

    const swapIn = (pivot: THREE.Object3D) => {
      pivot.traverse((o) => { if (o instanceof THREE.Mesh) o.castShadow = renderer.shadowMap.enabled; });
      scene.remove(phPivot);
      const idx = spinning.indexOf(phPivot);
      if (idx >= 0) spinning.splice(idx, 1);
      scene.add(pivot);
      carMap.set(v.id, pivot);
      spinning.push(pivot);
    };

    if (v.carId) {
      // Same pipeline as the landing page: clearcoat paint, tinted glass, matte tyres, contact shadow
      pending++;
      const carId = v.carId;
      const first = firstCar === v.carId || firstCar === v.id;
      queueLoad(first, () => loadCar(carId, renderer)
        .then((kit) => {
          carDisposers.push(kit.dispose);
          const yaw = new THREE.Group();
          yaw.rotation.y = v.modelYaw ?? 0;
          yaw.add(kit.group);
          const pivot = new THREE.Group();
          pivot.add(yaw);
          pivot.position.set(0, 0.33, v.z);
          pivot.rotation.y = -0.5;
          swapIn(pivot);
        })
        .catch((err) => console.warn(`Showroom: ${v.name} model unavailable`, err))
        .finally(() => { if (--pending === 0) fireLoaded(); }));
    } else if (v.modelUrl) {
      pending++;
      loader.load(
        v.modelUrl,
        (gltf) => {
          const model = gltf.scene;
          model.traverse((o) => {
            if (o instanceof THREE.Mesh) {
              const m = o.material as THREE.MeshStandardMaterial;
              if (m && "envMapIntensity" in m) m.envMapIntensity = 0.9;
            }
          });
          swapIn(placeModel(model, v));
          if (--pending === 0) fireLoaded();
        },
        undefined,
        () => {
          // keep procedural fallback
          if (--pending === 0) fireLoaded();
        },
      );
    }
  }
  if (pending === 0) queueMicrotask(fireLoaded);

  /* ── Post-processing (bloom) ──────────────────────────────────── */
  const composer = new EffectComposer(renderer);
  composer.setSize(window.innerWidth, window.innerHeight);
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    quality === "high" ? 0.16 : 0.1, // strength
    0.2, // radius
    0.96, // threshold — paint highlights stay crisp; only LED cores bloom
  );
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  /* ── Focus / turntable ────────────────────────────────────────── */
  let focused: THREE.Object3D | null = null;

  const focusVehicle = (vehicleId: string) => {
    focused = carMap.get(vehicleId) ?? null;
  };
  const clearFocus = () => { focused = null; };

  const clock = new THREE.Clock();
  const render = () => {
    const dt = Math.min(clock.getDelta(), 0.05);
    for (const g of spinning) {
      const base = 0.14;
      const speed = g === focused ? 0.7 : base;
      g.rotation.y += dt * speed;
    }
    composer.render();
  };

  /* ── Resize ───────────────────────────────────────────────────── */
  const onResize = () => {
    const w = window.innerWidth, h = window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    const mobile = window.matchMedia("(max-width: 760px)").matches;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, useReflector && !mobile ? 2 : 1.25));
    composer.setSize(w, h);
    composer.setPixelRatio(renderer.getPixelRatio());
    bloom.setSize(w, h);
  };
  window.addEventListener("resize", onResize);

  const setQuality = (q: Quality) => {
    const mobile = window.matchMedia("(max-width: 760px)").matches;
    const next = q === "high" && !mobile;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, next ? 2 : 1.25));
    renderer.shadowMap.enabled = next;
    bloom.strength = q === "high" ? 0.16 : 0.1;
    // Note: the mirror floor is chosen at init for stability; quality mainly
    // adjusts resolution, shadows, and bloom at runtime.
    void useReflector;
  };

  const dispose = () => {
    window.removeEventListener("resize", onResize);
    scene.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach((m) => m.dispose());
      }
    });
    reflector?.dispose?.();
    draco.dispose();
    env.dispose();
    carDisposers.forEach((d) => d());
    composer.dispose();
    renderer.dispose();
  };

  const onLoaded = (cb: () => void) => {
    if (pending === 0) cb();
    else loadedCbs.push(cb);
  };

  return { scene, camera, renderer, focusVehicle, clearFocus, setQuality, dispose, render, onLoaded };
}
