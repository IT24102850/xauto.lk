import * as THREE from "three";

/**
 * Console backdrop: a dark showroom avenue of glass monoliths and light strips.
 * Scrolling the page flies the camera down the avenue; the pointer adds parallax.
 */
/** One palette per theme: the avenue is a lit room in the dark skin, a daylit one in the light skin. */
const PALETTE = {
  dark: { air: 0x07080b, gridA: 0x2a1016, gridB: 0x15171d, stone: 0x15171d, metal: 0.7, rough: 0.35, dimStrip: 0x3a1018, sky: 0x9aa6c0, sun: 0.6, hemi: 0.5, spark: 0.7, fog: 0.028 },
  // Light keeps the same avenue but almost dissolves it: on a pale page the monoliths
  // otherwise read as grey blocks sitting on top of the content.
  light: { air: 0xeef1f6, gridA: 0xeadbe0, gridB: 0xe6e9ee, stone: 0xe9edf3, metal: 0.15, rough: 0.8, dimStrip: 0xf2dde2, sky: 0xffffff, sun: 0.5, hemi: 1.1, spark: 0.3, fog: 0.055 },
};

export function startBackdrop(canvas: HTMLCanvasElement) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: "low-power" });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  let pal = PALETTE[document.documentElement.dataset.theme === "light" ? "light" : "dark"];
  renderer.setClearColor(pal.air);
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(pal.air, pal.fog);
  const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 200);

  const LEN = 160;
  // Floor grid
  const grid = new THREE.GridHelper(LEN * 1.4, 70, pal.gridA, pal.gridB);
  grid.position.z = -LEN / 2;
  scene.add(grid);

  // Monoliths, two rows, instanced
  const COUNT = 64;
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const mat = new THREE.MeshStandardMaterial({ color: pal.stone, metalness: pal.metal, roughness: pal.rough });
  const blocks = new THREE.InstancedMesh(geo, mat, COUNT);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  for (let i = 0; i < COUNT; i++) {
    const side = i % 2 ? 1 : -1;
    const h = 3 + ((i * 7919) % 11) * 0.9;
    s.set(1.4 + (i % 3) * 0.5, h, 1.4 + ((i >> 1) % 3) * 0.6);
    p.set(side * (7 + ((i * 31) % 5)), h / 2, -i * (LEN / COUNT) * 2 + 4);
    m.compose(p, q, s);
    blocks.setMatrixAt(i, m);
  }
  scene.add(blocks);

  // Light strips along the avenue + floating red sparks
  const stripMat = new THREE.MeshBasicMaterial({ color: 0xff3350 });
  const dimStrip = new THREE.MeshBasicMaterial({ color: pal.dimStrip });
  for (const xPos of [-4.2, 4.2]) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.02, LEN), xPos < 0 ? stripMat : dimStrip);
    strip.position.set(xPos, 0.02, -LEN / 2 + 4);
    scene.add(strip);
  }
  const sparkGeo = new THREE.BufferGeometry();
  const SP = 220, pos = new Float32Array(SP * 3);
  for (let i = 0; i < SP; i++) { pos[i * 3] = (Math.random() - 0.5) * 26; pos[i * 3 + 1] = Math.random() * 10; pos[i * 3 + 2] = -Math.random() * LEN; }
  sparkGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const sparkMat = new THREE.PointsMaterial({ color: 0xff3350, size: 0.07, transparent: true, opacity: pal.spark });
  const sparks = new THREE.Points(sparkGeo, sparkMat);
  scene.add(sparks);

  const hemi = new THREE.HemisphereLight(pal.sky, pal.air, pal.hemi);
  scene.add(hemi);
  const red = new THREE.PointLight(0xff3350, 60, 30, 1.6);
  scene.add(red);
  const cool = new THREE.DirectionalLight(0x8fb4ff, pal.sun);
  cool.position.set(-6, 12, 4);
  scene.add(cool);

  /** Repaint in place when the theme switch is flipped — no need to rebuild the scene. */
  let floor = grid;
  function repaint() {
    pal = PALETTE[document.documentElement.dataset.theme === "light" ? "light" : "dark"];
    renderer.setClearColor(pal.air);
    (scene.fog as THREE.FogExp2).color.setHex(pal.air);
    (scene.fog as THREE.FogExp2).density = pal.fog;
    // GridHelper bakes its two colours into vertex data, so swap the whole helper.
    scene.remove(floor);
    floor.geometry.dispose();
    (floor.material as THREE.Material).dispose();
    floor = new THREE.GridHelper(LEN * 1.4, 70, pal.gridA, pal.gridB);
    floor.position.z = -LEN / 2;
    scene.add(floor);
    mat.color.setHex(pal.stone); mat.metalness = pal.metal; mat.roughness = pal.rough; mat.needsUpdate = true;
    dimStrip.color.setHex(pal.dimStrip);
    sparkMat.opacity = pal.spark;
    hemi.color.setHex(pal.sky); hemi.groundColor.setHex(pal.air); hemi.intensity = pal.hemi;
    cool.intensity = pal.sun;
    if (!running || reduce) renderer.render(scene, camera);
  }
  addEventListener("xauto:theme", repaint);

  let target = 0, z = 0, px = 0, py = 0, raf = 0, running = true;
  const onScroll = () => {
    const max = Math.max(1, document.documentElement.scrollHeight - innerHeight);
    target = (scrollY / max) * (LEN - 30);
  };
  const onResize = () => {
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    onScroll();
  };
  const onPointer = (e: PointerEvent) => { px = e.clientX / innerWidth - 0.5; py = e.clientY / innerHeight - 0.5; };
  addEventListener("scroll", onScroll, { passive: true });
  addEventListener("resize", onResize);
  addEventListener("pointermove", onPointer, { passive: true });
  document.addEventListener("visibilitychange", () => { running = !document.hidden; if (running) loop(); });
  onResize();

  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const t0 = performance.now();
  function loop() {
    if (!running) return;
    const t = (performance.now() - t0) / 1000;
    z += (target - z) * (reduce ? 1 : 0.06);
    camera.position.set(px * 1.6 + 1.2, 3.2 - py * 0.8, 8 - z);
    camera.lookAt(px * 2 - 1.5, 1.6, -z - 14);
    red.position.set(Math.sin(t * 0.4) * 3, 2.5, -z - 8);
    sparks.rotation.y = reduce ? 0 : Math.sin(t * 0.05) * 0.05;
    renderer.render(scene, camera);
    if (!reduce) raf = requestAnimationFrame(loop);
  }
  if (reduce) addEventListener("scroll", () => requestAnimationFrame(loop), { passive: true });
  loop();
  canvas.classList.add("on");
  return () => { cancelAnimationFrame(raf); renderer.dispose(); };
}
