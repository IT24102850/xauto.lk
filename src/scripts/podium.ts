/**
 * Light-theme hero podium: a red turntable where the collection takes turns, game-garage style.
 * The current car sinks into the platform and the next one rises out of it; a car-select panel,
 * stat bars and a loading bar sit over the canvas. The scene renders with a transparent background
 * so the white page shows through.
 */
import * as THREE from "three";
import { createStudio, loadCar, type CarId } from "./car-kit";

type Car = Awaited<ReturnType<typeof loadCar>>;
interface Entry { id: CarId; brand: string; model: string; price: string; accel: number; top: number; handling: number; flip?: boolean }

/* Real figures: 0–100 km/h (s), top speed (km/h), and a 0–10 handling rating. Bars are scaled against the lineup. */
export const LINEUP: Entry[] = [
  { id: "taycan", brand: "Porsche", model: "Taycan Turbo S", price: "LKR 108.0M", accel: 2.8, top: 260, handling: 9.2 },
  { id: "ferrari", brand: "Ferrari", model: "458 Spider", price: "Price on request", accel: 3.4, top: 320, handling: 9.4, flip: true },
  { id: "bmw-m5-cs", brand: "BMW", model: "M5 CS", price: "Price on request", accel: 2.9, top: 305, handling: 9.0 },
  { id: "corvette", brand: "Chevrolet", model: "Corvette Stingray", price: "LKR 68.0M", accel: 3.8, top: 290, handling: 8.6, flip: true },
  { id: "range-rover", brand: "Land Rover", model: "Range Rover Sport", price: "LKR 92.5M", accel: 5.7, top: 225, handling: 7.4 },
  { id: "model-3", brand: "Tesla", model: "Model 3", price: "LKR 27.9M", accel: 4.6, top: 233, handling: 8.1, flip: true },
];
const pct = {
  accel: (s: number) => Math.round(100 * (1 - (s - 2.4) / 4.2)), // quicker = fuller
  top: (k: number) => Math.round(100 * (k - 180) / 160),
  handling: (h: number) => Math.round(h * 10),
};

/** Every car is shown nose-first at this three-quarter angle. `flip` corrects GLBs authored facing backwards
 *  (the same models the 3D showroom turns with modelYaw = π in data/vehicles.ts). */
const FRONT_YAW = -0.6;
const R = 3.25;          // platform radius
const TOP = 0.16;        // platform top surface height
const CYCLE_MS = 6500;
const IDLE_RESUME_MS = 14000;

export function startPodium(root: HTMLElement) {
  const canvas = root.querySelector<HTMLCanvasElement>("canvas")!;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const { renderer, scene } = createStudio(canvas);
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setClearColor(0x000000, 0);
  renderer.toneMappingExposure = 1.05;
  // Cars rise out of / sink into the deck: anything below its top surface is clipped away.
  renderer.localClippingEnabled = true;
  const deckClip = new THREE.Plane(new THREE.Vector3(0, 1, 0), -TOP + 0.002);
  scene.add(new THREE.AmbientLight(0xffffff, 0.35));
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 80);

  /* ── The platform ── */
  const glow = document.createElement("canvas"); glow.width = glow.height = 512;
  const g = glow.getContext("2d")!;
  const grad = g.createRadialGradient(256, 256, 30, 256, 256, 256);
  grad.addColorStop(0, "#160709"); grad.addColorStop(0.55, "#2a0a10"); grad.addColorStop(0.86, "#6d0a1a"); grad.addColorStop(0.97, "#c3102b"); grad.addColorStop(1, "#ff2a48");
  g.fillStyle = grad; g.fillRect(0, 0, 512, 512);
  const glowTex = new THREE.CanvasTexture(glow); glowTex.colorSpace = THREE.SRGBColorSpace;
  const topMat = new THREE.MeshPhysicalMaterial({ color: 0x1a0a0d, metalness: 0.45, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.08, emissive: 0xffffff, emissiveMap: glowTex, emissiveIntensity: 0.55 });
  const sideMat = new THREE.MeshStandardMaterial({ color: 0x14070a, metalness: 0.6, roughness: 0.35, emissive: 0xc3102b, emissiveIntensity: 0.35 });
  const deck = new THREE.Mesh(new THREE.CylinderGeometry(R, R * 1.02, TOP, 160, 1), [sideMat, topMat, sideMat]);
  deck.position.y = TOP / 2;
  const rimMat = new THREE.MeshBasicMaterial({ color: 0xff2a48 });
  const rim = new THREE.Mesh(new THREE.TorusGeometry(R + 0.005, 0.022, 12, 200), rimMat);
  rim.rotation.x = Math.PI / 2; rim.position.y = TOP;
  const baseRim = new THREE.Mesh(new THREE.TorusGeometry(R * 1.02 + 0.01, 0.012, 8, 200), new THREE.MeshBasicMaterial({ color: 0xff5068, transparent: true, opacity: 0.55 }));
  baseRim.rotation.x = Math.PI / 2; baseRim.position.y = 0.005;
  // Soft shadow the podium casts on the (transparent) page below it
  const sh = document.createElement("canvas"); sh.width = sh.height = 256;
  const sg = sh.getContext("2d")!;
  const sgrad = sg.createRadialGradient(128, 128, 60, 128, 128, 128);
  sgrad.addColorStop(0, "rgba(30,8,14,.5)"); sgrad.addColorStop(0.7, "rgba(30,8,14,.18)"); sgrad.addColorStop(1, "rgba(30,8,14,0)");
  sg.fillStyle = sgrad; sg.fillRect(0, 0, 256, 256);
  const floorShadow = new THREE.Mesh(new THREE.PlaneGeometry(R * 2.5, R * 2.5), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sh), transparent: true, depthWrite: false }));
  floorShadow.rotation.x = -Math.PI / 2; floorShadow.position.y = -0.01;
  scene.add(floorShadow, deck, rim, baseRim);

  // Everything on the turntable spins together
  const turntable = new THREE.Group(); turntable.position.y = TOP;
  scene.add(turntable);

  /* ── UI ── */
  const $ = <T extends HTMLElement>(s: string) => root.querySelector<T>(s)!;
  const brandEl = $("[data-pod-brand]"), modelEl = $("[data-pod-model]"), priceEl = $("[data-pod-price]");
  const loadBar = $("[data-pod-load]"), loadFill = $<HTMLElement>("[data-pod-load] i"), loadPct = $("[data-pod-load] b");
  const dots = $("[data-pod-dots]");
  const show3d = $<HTMLAnchorElement>("[data-pod-3d]"), details = $<HTMLButtonElement>("[data-pod-details]");
  dots.innerHTML = LINEUP.map((c, i) => `<button type="button" role="tab" aria-label="${c.brand} ${c.model}" data-i="${i}"></button>`).join("");
  const setStat = (key: "accel" | "top" | "handling", value: number, label: string) => {
    const el = root.querySelector<HTMLElement>(`[data-stat="${key}"]`)!;
    el.style.setProperty("--v", `${Math.max(6, Math.min(100, value))}%`);
    el.querySelector("b")!.textContent = label;
  };
  function paintUi(i: number) {
    const c = LINEUP[i];
    root.dataset.car = c.id;
    brandEl.textContent = c.brand;
    modelEl.textContent = c.model;
    priceEl.textContent = c.price;
    setStat("accel", pct.accel(c.accel), `${c.accel.toFixed(1)} s`);
    setStat("top", pct.top(c.top), `${c.top} km/h`);
    setStat("handling", pct.handling(c.handling), `${c.handling.toFixed(1)} / 10`);
    show3d.href = `/showroom/?car=${c.id}`;
    details.dataset.car = c.id;
    dots.querySelectorAll("button").forEach((b, k) => b.setAttribute("aria-selected", String(k === i)));
    root.querySelector("[data-pod-live]")!.textContent = `${c.brand} ${c.model}, ${c.price}`;
  }

  /* ── Car cache (a few at most, so GPU memory stays modest) ── */
  const cache = new Map<CarId, Promise<Car>>();
  const order: CarId[] = [];
  function get(id: CarId, onProgress?: (f: number) => void) {
    let p = cache.get(id);
    if (!p) {
      p = loadCar(id, renderer, onProgress);
      cache.set(id, p);
      p.catch(() => cache.delete(id));
    }
    if (order.includes(id)) order.splice(order.indexOf(id), 1);
    order.push(id);
    while (order.length > 3) {
      const old = order.shift()!;
      const gone = cache.get(old);
      cache.delete(old);
      // Never free a car that's still on the turntable (showing, or sinking out)
      gone?.then((c) => { if (!c.group.parent) c.dispose(); }).catch(() => undefined);
    }
    return p;
  }

  /* ── Swapping: sink the old car, raise the new one ── */
  let index = 0;
  let current: { id: CarId; car: Car } | null = null;
  let anim: { from?: Car; to: Car; t: number; delay: number } | null = null;
  let pulse = 0;
  let wanted = 0;
  let sinceSwap = 0;
  async function go(i: number) {
    i = (i + LINEUP.length) % LINEUP.length;
    wanted = i; index = i;
    paintUi(i);
    const id = LINEUP[i].id;
    const firstLoad = !cache.has(id);
    if (firstLoad) { loadBar.hidden = false; loadFill.style.setProperty("--p", "0"); loadPct.textContent = "0%"; }
    let car: Car;
    try {
      car = await get(id, (f) => { if (wanted === i) { loadFill.style.setProperty("--p", String(f)); loadPct.textContent = `${Math.round(f * 100)}%`; } });
    } catch (err) {
      console.warn(err);
      if (wanted === i) { loadBar.hidden = true; root.classList.add("pod-error"); }
      return;
    }
    if (wanted !== i) return;
    loadBar.hidden = true; root.classList.remove("pod-error");
    root.classList.add("pod-ready");
    if (current?.id === id) return;
    const from = current?.car;
    current = { id, car };
    car.group.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) m.clippingPlanes = [deckClip];
    });
    car.group.position.y = -car.height * 1.1;
    car.group.rotation.y = FRONT_YAW + (LINEUP[i].flip ? Math.PI : 0);
    turntable.add(car.group);
    anim = { from, to: car, t: 0, delay: from ? 0.38 : 0.1 };
    pulse = 1;
    sinceSwap = 0;
    // Warm the next car while this one is on show
    const nextId = LINEUP[(i + 1) % LINEUP.length].id;
    setTimeout(() => { if (!cache.has(nextId)) void get(nextId); }, 1200);
  }

  /* ── Interaction ── */
  let lastInteract = -Infinity;
  const touched = () => (lastInteract = performance.now());
  $("[data-pod-prev]").addEventListener("click", () => { touched(); void go(index - 1); });
  $("[data-pod-next]").addEventListener("click", () => { touched(); void go(index + 1); });
  dots.addEventListener("click", (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>("[data-i]"); if (b) { touched(); void go(Number(b.dataset.i)); } });
  root.addEventListener("keydown", (e) => {
    if ((e.target as HTMLElement).closest("input,textarea")) return;
    if (e.key === "ArrowRight") { e.preventDefault(); touched(); void go(index + 1); }
    if (e.key === "ArrowLeft") { e.preventDefault(); touched(); void go(index - 1); }
  });
  // Drag to spin the turntable (with a little momentum)
  let dragging = false, lastX = 0;
  canvas.addEventListener("pointerdown", (e) => { dragging = true; lastX = e.clientX; canvas.setPointerCapture(e.pointerId); touched(); });
  canvas.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    const dx = e.clientX - lastX; lastX = e.clientX;
    turntable.rotation.y += dx * 0.008;
  });
  const endDrag = () => {
    dragging = false;
    const r = turntable.rotation.y;
    turntable.rotation.y = Math.atan2(Math.sin(r), Math.cos(r)); // shortest way back to the front
  };
  canvas.addEventListener("pointerup", endDrag); canvas.addEventListener("pointercancel", endDrag);
  root.addEventListener("pointerenter", touched);

  /* ── Sizing & framing ── */
  const frame = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    const narrow = camera.aspect < 1.25;
    camera.fov = narrow ? 36 : 26;
    camera.position.set(0, narrow ? 3.9 : 3.1, narrow ? 11.8 : 10.4);
    camera.lookAt(0, narrow ? 0.75 : 0.45, 0);
    camera.updateProjectionMatrix();
  };
  new ResizeObserver(frame).observe(canvas); frame();

  /* ── Loop: only while visible and the light theme is on ── */
  let visible = false;
  new IntersectionObserver(([e]) => (visible = e.isIntersecting), { rootMargin: "80px" }).observe(root);
  const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  let last = performance.now();
  renderer.setAnimationLoop((now) => {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!visible || document.hidden) return;
    if (!dragging) {
      // Let go and the turntable eases back so the car faces front again
      turntable.rotation.y += (0 - turntable.rotation.y) * Math.min(1, dt * (reduced ? 20 : 3));
    }
    if (anim) {
      anim.t += dt;
      const outT = Math.min(1, anim.t / 0.45);
      if (anim.from) {
        anim.from.group.position.y = -anim.from.height * 1.15 * ease(outT);
        if (outT >= 1) { turntable.remove(anim.from.group); anim.from = undefined; }
      }
      const inT = Math.max(0, Math.min(1, (anim.t - anim.delay) / 0.65));
      anim.to.group.position.y = -anim.to.height * 1.1 * (1 - ease(inT));
      if (inT >= 1 && !anim.from) { anim.to.group.position.y = 0; anim = null; }
    }
    pulse = Math.max(0, pulse - dt * 1.4);
    rimMat.color.setRGB(1, 0.16 + pulse * 0.5, 0.28 + pulse * 0.4);
    topMat.emissiveIntensity = 0.55 + pulse * 0.6;
    sideMat.emissiveIntensity = 0.35 + pulse * 0.8;
    renderer.render(scene, camera);

    // Auto-cycle like the garage screen, unless someone is browsing
    sinceSwap += dt * 1000;
    if (!reduced && current && !anim && sinceSwap > CYCLE_MS && now - lastInteract > IDLE_RESUME_MS && !root.matches(":focus-within")) {
      sinceSwap = 0;
      void go(index + 1);
    }
  });

  void go(0);
}
