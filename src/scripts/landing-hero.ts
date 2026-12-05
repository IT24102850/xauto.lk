import * as THREE from "three";
import { createStudio, loadCar } from "./car-kit";

/** Shared with landing.ts: the dock buttons flip these, the render loop reads them every frame. */
export interface HeroMotion { playing: boolean; spin: boolean; focus: boolean }

export async function startHero(canvas: HTMLCanvasElement, motion: HeroMotion) {
  const hero = canvas.closest<HTMLElement>(".hero")!;
  const { renderer, scene } = createStudio(canvas);
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
  scene.fog = new THREE.Fog(0x0b0c0f, 13, 30);
  scene.environmentIntensity = 0.9;
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 80);

  // Raised floor tiles and dark architecture behind the car
  const dummy = new THREE.Object3D();
  const tiles = new THREE.InstancedMesh(new THREE.BoxGeometry(1.9, 0.3, 1.9), new THREE.MeshStandardMaterial({ color: 0x0c0d11, metalness: 0.7, roughness: 0.5, envMapIntensity: 0.25 }), 225);
  const walls = new THREE.InstancedMesh(new THREE.BoxGeometry(1.8, 1, 1.4), new THREE.MeshStandardMaterial({ color: 0x0b0c10, metalness: 0.5, roughness: 0.7, envMapIntensity: 0.2 }), 60);
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 225; i++) {
    const x = (i % 15 - 7) * 1.96, z = (Math.floor(i / 15) - 7) * 1.96;
    dummy.position.set(x, -0.19 - (Math.hypot(x, z) > 4 ? rnd() * 0.12 : 0), z); dummy.scale.set(1, 1, 1); dummy.updateMatrix(); tiles.setMatrixAt(i, dummy.matrix);
  }
  for (let i = 0; i < 60; i++) {
    const h = 1 + rnd() * 3.5;
    dummy.position.set((i % 20 - 10) * 1.95, h / 2 - 0.1, -9 - Math.floor(i / 20) * 2 - rnd()); dummy.scale.set(1, h, 1); dummy.updateMatrix(); walls.setMatrixAt(i, dummy.matrix);
  }
  const world = new THREE.Group(); world.add(tiles, walls); world.rotation.y = 0.62; scene.add(world);

  const glow = new THREE.MeshBasicMaterial({ color: 0xff1f3d });
  const sparks = new THREE.Group(); scene.add(sparks);
  for (let i = 0; i < 42; i++) {
    const s = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.04), glow);
    s.position.set(rnd() * 18 - 6, rnd() * 4, rnd() * 16 - 11); sparks.add(s);
  }
  const strip = (x: number, z: number, w: number, color: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.015, 0.035), new THREE.MeshBasicMaterial({ color }));
    m.position.set(x, 0, z); world.add(m);
  };
  strip(-5, 2.9, 2.4, 0xffffff); strip(5, -1, 5, 0x8a0f1f); strip(3, 4.9, 3, 0x8a0f1f);

  // A light bar that sweeps across the paint
  const sweep = new THREE.PointLight(0xffffff, 28, 9); sweep.position.set(0, 2.4, 2.2); scene.add(sweep);
  const under = new THREE.PointLight(0xff1830, 18, 8); under.position.set(1.5, 0.35, -0.4); scene.add(under);

  let visible = true;
  new IntersectionObserver(([e]) => (visible = e.isIntersecting)).observe(hero);

  const { group: car } = await loadCar("taycan", renderer);
  car.rotation.y = -0.72; scene.add(car);

  let narrow = false;
  const resize = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    renderer.setSize(w, h, false); camera.aspect = w / h; narrow = camera.aspect < 1;
    camera.fov = narrow ? 46 : 30; camera.updateProjectionMatrix();
    // Place the car right of the headline on wide screens, below it on phones
    camera.setViewOffset(w, h, narrow ? 0 : -w * 0.13, narrow ? -h * 0.2 : 0, w, h);
  };
  new ResizeObserver(resize).observe(canvas); resize();

  const pointer = new THREE.Vector2();
  addEventListener("pointermove", (e) => pointer.set(e.clientX / innerWidth - 0.5, e.clientY / innerHeight - 0.5), { passive: true });
  const floats = [...hero.querySelectorAll<HTMLElement>(".float")];
  let progress = 0, px = 0, py = 0, last = performance.now(), t = 0, orbitA = 0, focusK = 0;

  renderer.setAnimationLoop((now) => {
    const dt = Math.min((now - last) / 1000, 0.05); last = now;
    if (!visible) return;
    const play = motion.playing;
    if (play) t += dt;

    const goal = THREE.MathUtils.clamp(-hero.getBoundingClientRect().top / Math.max(1, hero.offsetHeight - innerHeight), 0, 1);
    const k = play ? 1 - Math.exp(-dt * 5) : 1, slow = 1 - Math.exp(-dt * 2.2);
    progress += (goal - progress) * k;
    if (play) { px += (pointer.x - px) * k; py += (pointer.y - py) * k; }

    // Dock controls: optional full orbit and a closer "focus" framing, both easing back to the default view
    focusK += ((motion.focus ? 1 : 0) - focusK) * slow;
    if (motion.spin && play) orbitA += dt * 0.45;
    else if (!motion.spin) orbitA += (Math.round(orbitA / (Math.PI * 2)) * Math.PI * 2 - orbitA) * slow;

    const angle = progress * 0.85 + px * 0.16 + orbitA, dist = (narrow ? 12.5 : 11.4) - progress * 3.2 - focusK * 3.2;
    camera.position.set(Math.sin(angle) * dist, 3.2 - progress * 1.4 - py * 0.5 - focusK * 0.9, Math.cos(angle) * dist);
    camera.lookAt(0, 0.75 - focusK * 0.15, 0);
    floats.forEach((f) => {
      const d = Number(f.dataset.depth);
      f.style.translate = `${-px * d * 26}px ${-py * d * 18 + (play ? Math.sin(now / 900 + d * 4) * 5 : 0) - progress * d * 90}px`;
    });
    if (play) sweep.position.x = Math.sin(now / 1700) * 4;
    if (play) sparks.position.y = Math.sin(now / 2200) * 0.15;
    renderer.render(scene, camera);
    canvas.parentElement!.classList.add("ready");
  });
}
