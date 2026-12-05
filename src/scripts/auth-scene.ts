import * as THREE from "three";
import { createStudio, loadCar } from "./car-kit";

/** Hero for the sign-in / sign-up pages: a Ferrari on a slow turntable under red studio light. */
export async function startAuthScene(canvas: HTMLCanvasElement) {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const { renderer, scene } = createStudio(canvas);
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
  scene.fog = new THREE.Fog(0x08090c, 9, 22);
  scene.environmentIntensity = 0.85;
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 60);

  // Glossy floor with concentric light rings
  const floor = new THREE.Mesh(new THREE.CircleGeometry(14, 96), new THREE.MeshStandardMaterial({ color: 0x0b0c10, metalness: 0.85, roughness: 0.32, envMapIntensity: 0.4 }));
  floor.rotation.x = -Math.PI / 2; scene.add(floor);
  const ring = (r: number, w: number, color: number, o: number) => {
    const m = new THREE.Mesh(new THREE.RingGeometry(r, r + w, 160), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: o, toneMapped: false }));
    m.rotation.x = -Math.PI / 2; m.position.y = 0.004; scene.add(m); return m;
  };
  const rings = [ring(3.1, 0.025, 0xff2a45, 0.9), ring(3.6, 0.01, 0xffffff, 0.25), ring(5.2, 0.012, 0xff2a45, 0.35)];
  const red = new THREE.PointLight(0xff1830, 26, 9); red.position.set(-2.6, 0.6, -1.8); scene.add(red);
  const sweep = new THREE.PointLight(0xffffff, 22, 10); sweep.position.set(0, 3, 3); scene.add(sweep);

  const resize = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false); camera.aspect = w / h;
    camera.fov = camera.aspect < 0.9 ? 44 : 32; camera.updateProjectionMatrix();
  };
  new ResizeObserver(resize).observe(canvas); resize();

  const pointer = new THREE.Vector2();
  addEventListener("pointermove", (e) => pointer.set(e.clientX / innerWidth - 0.5, e.clientY / innerHeight - 0.5), { passive: true });

  let car: THREE.Object3D | null = null;
  loadCar("ferrari", renderer).then((kit) => {
    car = kit.group; car.rotation.y = 0.6; scene.add(car);
    canvas.closest(".auth-stage")?.classList.add("ready");
  }).catch(() => canvas.closest(".auth-stage")?.classList.add("ready", "no-car"));

  let px = 0, py = 0, last = performance.now(), t = 0;
  renderer.setAnimationLoop((now) => {
    const dt = Math.min((now - last) / 1000, 0.05); last = now;
    if (document.hidden) return;
    if (!reduced) t += dt;
    px += (pointer.x - px) * 0.04; py += (pointer.y - py) * 0.04;
    if (car) car.rotation.y = 0.6 + t * 0.18;
    const a = 0.35 + px * 0.25;
    camera.position.set(Math.sin(a) * 9.2, 2.3 - py * 0.6, Math.cos(a) * 9.2);
    camera.lookAt(0, 0.6, 0);
    rings[0].scale.setScalar(1 + Math.sin(t * 1.6) * 0.012);
    (rings[2].material as THREE.MeshBasicMaterial).opacity = 0.25 + Math.sin(t * 1.1) * 0.12;
    sweep.position.x = Math.sin(t * 0.5) * 3.5;
    renderer.render(scene, camera);
  });
}
