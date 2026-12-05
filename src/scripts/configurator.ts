import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CARS, createStudio, loadCar, type CarId } from "./car-kit";

export function startConfigurator(root: HTMLElement, reduced: boolean) {
  const canvas = root.querySelector<HTMLCanvasElement>("canvas")!;
  const status = root.querySelector<HTMLElement>(".viewer-status")!;
  const { renderer, scene } = createStudio(canvas);
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 60);
  const controls = new OrbitControls(camera, canvas);
  controls.enableZoom = false; controls.enablePan = false; controls.enableDamping = true;
  controls.minPolarAngle = 0.35; controls.maxPolarAngle = 1.5;
  controls.autoRotate = !reduced; controls.autoRotateSpeed = 1.1;
  canvas.style.touchAction = "pan-y"; // vertical swipes still scroll the page

  const ring = new THREE.Mesh(new THREE.RingGeometry(3.15, 3.19, 128), new THREE.MeshBasicMaterial({ color: 0xff2a48 }));
  const disc = new THREE.Mesh(new THREE.CircleGeometry(3.15, 128), new THREE.MeshStandardMaterial({ color: 0x0d0e12, metalness: 0.6, roughness: 0.62, envMapIntensity: 0.45 }));
  ring.rotation.x = disc.rotation.x = -Math.PI / 2; ring.position.y = 0.012;
  scene.add(disc, ring);

  let car: Awaited<ReturnType<typeof loadCar>> | undefined;
  let wanted: CarId = "ferrari", interior = false;
  const chosen: { paint?: number; seat?: number } = {};

  const frame = () => {
    const narrow = camera.aspect < 1.2;
    if (interior) { camera.position.set(2.2, 4.3, 2.7); controls.target.set(0, 0.55, 0); }
    else { const k = narrow ? 1.5 : 1; camera.position.set(-5.6 * k, 2.3 * k, 6.6 * k); controls.target.set(0, 0.6, 0); }
    controls.update();
  };
  const press = (selector: string, active: Element | null) => root.querySelectorAll(selector).forEach((b) => b.setAttribute("aria-pressed", String(b === active)));

  async function show(id: CarId) {
    wanted = id; status.textContent = `Loading ${CARS[id].name}…`; status.hidden = false;
    try {
      const next = await loadCar(id, renderer);
      if (wanted !== id) return next.dispose();
      if (car) { scene.remove(car.group); car.dispose(); }
      car = next; scene.add(car.group);
      delete chosen.paint; delete chosen.seat;
      press("[data-paint]", null); press("[data-seat]", null);
      root.querySelector<HTMLElement>(".paints")!.hidden = !car.canPaint;
      root.querySelector<HTMLElement>(".seats")!.hidden = !car.canSeat;
      status.hidden = true;
    } catch (error) {
      console.warn(error); status.textContent = "This car could not be loaded. Please try again.";
    }
  }

  const showroomLink = document.querySelector<HTMLAnchorElement>("[data-showroom-link]");
  root.querySelectorAll<HTMLButtonElement>("[data-model]").forEach((b) => b.addEventListener("click", () => {
    press("[data-model]", b); void show(b.dataset.model as CarId);
    if (showroomLink) showroomLink.href = `/showroom/?car=${b.dataset.model}`; // "Explore the showroom" opens on this car
  }));
  root.querySelectorAll<HTMLButtonElement>("[data-paint]").forEach((b) => b.addEventListener("click", () => { press("[data-paint]", b); car?.setPaint(Number(b.dataset.paint)); }));
  root.querySelectorAll<HTMLButtonElement>("[data-seat]").forEach((b) => b.addEventListener("click", () => {
    press("[data-seat]", b); car?.setSeat(Number(b.dataset.seat));
    if (!interior) root.querySelector<HTMLButtonElement>("[data-view=interior]")!.click();
  }));
  root.querySelectorAll<HTMLButtonElement>("[data-view]").forEach((b) => b.addEventListener("click", () => {
    interior = b.dataset.view === "interior"; press("[data-view]", b);
    controls.autoRotate = !interior && !reduced; root.querySelector("[data-spin]")!.setAttribute("aria-pressed", String(controls.autoRotate)); frame();
  }));
  const spin = root.querySelector<HTMLButtonElement>("[data-spin]")!;
  spin.setAttribute("aria-pressed", String(controls.autoRotate));
  spin.addEventListener("click", () => { controls.autoRotate = !controls.autoRotate; spin.setAttribute("aria-pressed", String(controls.autoRotate)); });

  const resize = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  };
  new ResizeObserver(resize).observe(canvas); resize(); frame();
  let visible = true;
  new IntersectionObserver(([e]) => (visible = e.isIntersecting)).observe(root);
  renderer.setAnimationLoop(() => { if (visible) { controls.update(); renderer.render(scene, camera); } });
  void show(wanted);
}
