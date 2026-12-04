import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

gsap.registerPlugin(ScrollTrigger);

interface CameraKeyframe {
  position: THREE.Vector3;
  target: THREE.Vector3;
}

interface CameraProxy {
  px: number;
  py: number;
  pz: number;
  tx: number;
  ty: number;
  tz: number;
}

const cameraKeyframes: CameraKeyframe[] = [
  {
    position: new THREE.Vector3(0, 2.2, 24),
    target: new THREE.Vector3(0, 1.3, 8),
  },
  {
    position: new THREE.Vector3(2.2, 2, 7),
    target: new THREE.Vector3(0, 0.9, 0),
  },
  {
    position: new THREE.Vector3(-3.5, 2.1, -3),
    target: new THREE.Vector3(0, 0.9, -10),
  },
  {
    position: new THREE.Vector3(3.2, 3.8, -13),
    target: new THREE.Vector3(0, 1.1, -20),
  },
  {
    position: new THREE.Vector3(-2.2, 2.8, -23),
    target: new THREE.Vector3(0, 1, -30),
  },
  {
    position: new THREE.Vector3(0, 2.6, 22),
    target: new THREE.Vector3(0, 1.4, 8),
  },
];

interface ShowroomModel {
  id: string;
  name: string;
  source: string;
  z: number;
}

const showroomModels: ShowroomModel[] = [
  { id: "range-rover", name: "Range Rover Sport", source: "/models/range-rover-sport.glb", z: -10 },
  { id: "taycan", name: "Porsche Taycan Turbo S", source: "/models/porsche-taycan-turbo-s.glb", z: -20 },
  { id: "bmw-m5", name: "BMW M5", source: "/models/bmw-m5.glb", z: -30 },
];

function createGate(x: number): THREE.Group {
  const group = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({
    color: 0x111315,
    metalness: 0.8,
    roughness: 0.3,
  });
  const pillarGeometry = new THREE.BoxGeometry(0.25, 8, 0.25);
  const leftPillar = new THREE.Mesh(pillarGeometry, material);
  const rightPillar = new THREE.Mesh(pillarGeometry, material);
  leftPillar.position.set(-3, 4, 0);
  rightPillar.position.set(3, 4, 0);

  const lintel = new THREE.Mesh(
    new THREE.BoxGeometry(6.5, 0.25, 0.25),
    material,
  );
  lintel.position.set(0, 8, 0);
  group.add(leftPillar, rightPillar, lintel);
  group.position.set(x, 0, 8);
  return group;
}

function createShowroomArchitecture(scene: THREE.Scene): void {
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(60, 100),
    new THREE.MeshStandardMaterial({
      color: 0xf8f9fa,
      metalness: 0.85,
      roughness: 0.12,
      envMapIntensity: 1.2,
    }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.01;
  floor.position.z = -10;
  floor.receiveShadow = true;
  scene.add(floor);

  const grid = new THREE.GridHelper(60, 60, 0xc0c7cc, 0xe9ecef);
  grid.position.y = 0.002;
  grid.position.z = -10;
  grid.material.transparent = true;
  grid.material.opacity = 0.35;
  scene.add(grid);

  const wall = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 10),
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.4,
      metalness: 0.1,
    }),
  );
  wall.position.set(0, 5, -40);
  scene.add(wall);

  const accent = new THREE.Mesh(
    new THREE.PlaneGeometry(0.35, 8),
    new THREE.MeshStandardMaterial({
      color: 0xd90429,
      emissive: 0xd90429,
      emissiveIntensity: 0.7,
      roughness: 0.3,
    }),
  );
  accent.position.set(0, 4, -39.9);
  scene.add(accent, createGate(-7), createGate(7));
}

function createFallbackCar(): THREE.Group {
  const car = new THREE.Group();
  const redPaint = new THREE.MeshStandardMaterial({
    color: 0xd90429,
    metalness: 0.55,
    roughness: 0.24,
  });
  const glass = new THREE.MeshStandardMaterial({
    color: 0x202a32,
    metalness: 0.65,
    roughness: 0.16,
  });
  const tire = new THREE.MeshStandardMaterial({
    color: 0x17191b,
    roughness: 0.85,
  });
  const wheelMetal = new THREE.MeshStandardMaterial({
    color: 0xc0c7cc,
    metalness: 0.9,
    roughness: 0.25,
  });

  const bodyShape = new THREE.Shape();
  bodyShape.moveTo(-2.2, 0.15);
  bodyShape.lineTo(1.95, 0.15);
  bodyShape.lineTo(2.2, 0.38);
  bodyShape.lineTo(2.05, 0.65);
  bodyShape.lineTo(1.42, 0.73);
  bodyShape.lineTo(0.92, 1.22);
  bodyShape.lineTo(-0.55, 1.2);
  bodyShape.lineTo(-1.16, 0.72);
  bodyShape.lineTo(-2.02, 0.62);
  bodyShape.closePath();

  const bodyGeometry = new THREE.ExtrudeGeometry(bodyShape, {
    depth: 1.68,
    bevelEnabled: true,
    bevelSegments: 3,
    bevelSize: 0.055,
    bevelThickness: 0.055,
  });
  bodyGeometry.translate(0, 0, -0.84);
  car.add(new THREE.Mesh(bodyGeometry, redPaint));

  const canopyShape = new THREE.Shape();
  canopyShape.moveTo(-0.98, 0.76);
  canopyShape.lineTo(-0.45, 1.12);
  canopyShape.lineTo(0.78, 1.14);
  canopyShape.lineTo(1.16, 0.76);
  canopyShape.closePath();
  const canopyGeometry = new THREE.ExtrudeGeometry(canopyShape, {
    depth: 1.13,
    bevelEnabled: true,
    bevelSegments: 2,
    bevelSize: 0.018,
    bevelThickness: 0.02,
  });
  canopyGeometry.translate(0, 0, -0.565);
  car.add(new THREE.Mesh(canopyGeometry, glass));

  const tireGeometry = new THREE.CylinderGeometry(0.41, 0.41, 0.24, 24);
  const hubGeometry = new THREE.CylinderGeometry(0.23, 0.23, 0.255, 24);
  for (const x of [-1.32, 1.35]) {
    for (const z of [-0.86, 0.86]) {
      const wheel = new THREE.Mesh(tireGeometry, tire);
      wheel.rotation.x = Math.PI / 2;
      wheel.position.set(x, 0.43, z);
      car.add(wheel);

      const hub = new THREE.Mesh(hubGeometry, wheelMetal);
      hub.rotation.x = Math.PI / 2;
      hub.position.set(x, 0.43, z);
      car.add(hub);
    }
  }

  const headlightMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xffe6ca,
    emissiveIntensity: 1.5,
  });
  for (const z of [-0.52, 0.52]) {
    const headlight = new THREE.Mesh(
      new THREE.BoxGeometry(0.11, 0.13, 0.36),
      headlightMaterial,
    );
    headlight.position.set(2.17, 0.52, z);
    car.add(headlight);
  }

  car.position.y = 0.03;
  return car;
}

export async function initializeShowroomScene(
  canvas: HTMLCanvasElement,
  status: HTMLElement,
): Promise<void> {
  const isMobile = window.matchMedia("(max-width: 720px)").matches;
  const cameraPath = cameraKeyframes.map((frame, index) =>
    isMobile && index >= 2 && index <= 4
      ? {
          ...frame,
          target: frame.target.clone().add(new THREE.Vector3(0, -2, 0)),
        }
      : frame,
  );
  const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let renderer: THREE.WebGLRenderer;

  status.hidden = false;
  status.textContent = "Preparing the interactive showroom.";

  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !isMobile,
      alpha: false,
      powerPreference: "high-performance",
    });
  } catch (error) {
    console.error("WebGL is not available for the showroom scene.", error);
    canvas.hidden = true;
    status.textContent = "This device cannot display the 3D showroom. You can still explore every showroom story by scrolling.";
    return;
  }

  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobile ? 1.25 : 1.75));
  renderer.shadowMap.enabled = !isMobile;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xffffff);
  const camera = new THREE.PerspectiveCamera(
    isMobile ? 60 : 45,
    window.innerWidth / window.innerHeight,
    0.1,
    120,
  );
  camera.position.copy(cameraPath[0].position);
  const lookAtTarget = cameraPath[0].target.clone();

  const pmrem = new THREE.PMREMGenerator(renderer);
  const roomEnvironment = new RoomEnvironment();
  const environment = pmrem.fromScene(roomEnvironment, 0.06);
  scene.environment = environment.texture;
  roomEnvironment.dispose();
  pmrem.dispose();

  scene.add(new THREE.AmbientLight(0xffffff, 0.5));

  const keyLight = new THREE.SpotLight(0xffffff, 260, 70, Math.PI / 5, 0.35, 1.4);
  keyLight.position.set(5, 11, 6);
  keyLight.target.position.set(0, 0.5, -15);
  keyLight.castShadow = !isMobile;
  keyLight.shadow.mapSize.set(isMobile ? 512 : 1536, isMobile ? 512 : 1536);
  keyLight.shadow.bias = -0.0001;
  scene.add(keyLight, keyLight.target);

  const rimLight = new THREE.SpotLight(0xd90429, 180, 70, Math.PI / 4, 0.5, 1.6);
  rimLight.position.set(-7, 5, 4);
  rimLight.target.position.set(0, 0.8, -20);
  scene.add(rimLight, rimLight.target);

  const fillLight = new THREE.DirectionalLight(0xe9ecef, 1.2);
  fillLight.position.set(8, 3, 4);
  scene.add(fillLight);
  createShowroomArchitecture(scene);

  const carGroup = new THREE.Group();
  const fallbackCar = createFallbackCar();
  carGroup.add(fallbackCar);
  carGroup.position.z = 0;
  carGroup.rotation.y = -Math.PI / 2;
  scene.add(carGroup);

  const cameraProxy: CameraProxy = {
    px: camera.position.x,
    py: camera.position.y,
    pz: camera.position.z,
    tx: lookAtTarget.x,
    ty: lookAtTarget.y,
    tz: lookAtTarget.z,
  };
  const progressFill = document.querySelector<HTMLElement>("#showroom-progress-fill");
  const progressNumber = document.querySelector<HTMLElement>(".showroom-progress__number");

  const render = (): void => {
    camera.position.set(cameraProxy.px, cameraProxy.py, cameraProxy.pz);
    lookAtTarget.set(cameraProxy.tx, cameraProxy.ty, cameraProxy.tz);
    camera.lookAt(lookAtTarget);
    renderer.render(scene, camera);
  };

  const master = gsap.timeline({
    defaults: { ease: "none" },
    scrollTrigger: {
      trigger: "#scroll-container",
      start: "top top",
      end: "bottom bottom",
      scrub: prefersReducedMotion ? true : 1.1,
      invalidateOnRefresh: true,
      onUpdate: (self) => {
        const progress = self.progress;
        if (progressFill) {
          if (isMobile) {
            progressFill.style.width = `${(progress * 100).toFixed(1)}%`;
          } else {
            progressFill.style.height = `${(progress * 100).toFixed(1)}%`;
          }
        }
        if (progressNumber) {
          const stage = Math.min(
            cameraPath.length,
            Math.floor(progress * (cameraPath.length - 1)) + 1,
          );
          progressNumber.textContent = String(stage).padStart(2, "0");
        }
        if (prefersReducedMotion) {
          render();
        }
      },
    },
  });

  cameraPath.slice(1).forEach((frame, index) => {
    master.to(cameraProxy, {
      px: frame.position.x,
      py: frame.position.y,
      pz: frame.position.z,
      tx: frame.target.x,
      ty: frame.target.y,
      tz: frame.target.z,
      duration: 1,
    }, index);
  });

  if (!prefersReducedMotion) {
    gsap.utils.toArray<HTMLElement>(".panel").forEach((panel) => {
      gsap.fromTo(
        panel,
        { autoAlpha: 0, y: 40 },
        {
          autoAlpha: 1,
          y: 0,
          duration: 0.8,
          ease: "power3.out",
          scrollTrigger: {
            trigger: panel,
            start: "top 85%",
            end: "top 45%",
            toggleActions: "play none none reverse",
          },
        },
      );
    });

    gsap.ticker.add(render);
  } else {
    render();
  }

  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const requestedModels = new Set<string>();
  const loadModel = (vehicle: ShowroomModel): void => {
    if (requestedModels.has(vehicle.id)) {
      return;
    }
    requestedModels.add(vehicle.id);
    status.textContent = `Loading ${vehicle.name} for the showroom.`;
    status.hidden = false;

    loader.load(
      vehicle.source,
      (gltf) => {
        const bounds = new THREE.Box3().setFromObject(gltf.scene);
        const center = bounds.getCenter(new THREE.Vector3());
        gltf.scene.position.add(
          new THREE.Vector3(-center.x, -bounds.min.y, vehicle.z - center.z),
        );
        gltf.scene.traverse((object) => {
          if (object instanceof THREE.Mesh) {
            object.castShadow = !isMobile;
            object.receiveShadow = !isMobile;
            const materials = Array.isArray(object.material) ? object.material : [object.material];
            materials.forEach((material) => {
              if ("envMapIntensity" in material) {
                material.envMapIntensity = 1.2;
              }
            });
          }
        });
        scene.add(gltf.scene);
        status.hidden = true;
        render();
      },
      undefined,
      (error) => {
        console.error(`Could not load the ${vehicle.name} showroom model.`, error);
        status.textContent = `${vehicle.name} could not be loaded. You can still browse its details below.`;
        status.hidden = false;
      },
    );
  };

  gsap.utils.toArray<HTMLElement>(".panel--vehicle").forEach((panel) => {
    const vehicle = showroomModels.find((model) => model.id === panel.dataset.model);
    if (!vehicle) {
      throw new Error(`Unknown showroom model: ${panel.dataset.model ?? "(missing data-model)"}`);
    }
    ScrollTrigger.create({
      trigger: panel,
      start: "top 100%",
      once: true,
      onEnter: () => loadModel(vehicle),
    });
  });

  render();
  status.hidden = true;

  const handleVisibilityChange = (): void => {
    if (document.hidden) {
      gsap.ticker.remove(render);
    } else if (!prefersReducedMotion) {
      gsap.ticker.add(render);
      render();
    } else {
      render();
    }
  };

  const handleResize = (): void => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(Math.min(
      window.devicePixelRatio || 1,
      window.matchMedia("(max-width: 720px)").matches ? 1.25 : 1.75,
    ));
    ScrollTrigger.refresh();
    render();
  };

  document.addEventListener("visibilitychange", handleVisibilityChange);
  window.addEventListener("resize", handleResize, { passive: true });

  window.addEventListener("pagehide", () => {
    document.removeEventListener("visibilitychange", handleVisibilityChange);
    window.removeEventListener("resize", handleResize);
    gsap.ticker.remove(render);
    master.kill();
    ScrollTrigger.getAll().forEach((trigger) => trigger.kill());
    renderer.dispose();
    environment.dispose();
    scene.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        object.geometry.dispose();
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        materials.forEach((material) => material.dispose());
      }
    });
  }, { once: true });
}
