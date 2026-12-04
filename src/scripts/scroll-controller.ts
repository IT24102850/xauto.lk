// src/scripts/scroll-controller.ts
import * as THREE from "three";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { cameraKeyframes, stations } from "../data/vehicles";
import type { SceneHandle } from "./showroom-scene";

gsap.registerPlugin(ScrollTrigger);

export interface ScrollHandle {
  update: (dt: number) => void;
  jumpToStation: (index: number) => void;
  getActiveStation: () => number;
  dispose: () => void;
}

export function createScrollController(
  sceneHandle: SceneHandle,
  container: HTMLElement,
): ScrollHandle {
  const { camera } = sceneHandle;

  /* Build spline through camera positions */
  const posPoints = cameraKeyframes.map((kf) => new THREE.Vector3(...kf.position));
  const targetPoints = cameraKeyframes.map((kf) => new THREE.Vector3(...kf.target));

  const posCurve = new THREE.CatmullRomCurve3(posPoints, false, "catmullrom", 0.5);
  const targetCurve = new THREE.CatmullRomCurve3(targetPoints, false, "catmullrom", 0.5);

  /* State */
  let rawProgress = 0;      // 0 → 1 from ScrollTrigger
  let smoothProgress = 0;   // damped
  let activeStation = 0;

  const lookAt = new THREE.Vector3();

  /* Damped spring parameters */
  const snapThreshold = 0.0001;

  /* ScrollTrigger drives rawProgress */
  const st = ScrollTrigger.create({
    trigger: container,
    start: "top top",
    end: "bottom bottom",
    scrub: false,
    onUpdate: (self) => {
      rawProgress = self.progress;
      const stationFloat = rawProgress * (stations.length - 1);
      activeStation = Math.round(stationFloat);
    },
  });

  /* Jump helper */
  const jumpToStation = (index: number) => {
    const clamped = Math.max(0, Math.min(stations.length - 1, index));
    const targetProgress = clamped / (stations.length - 1);
    gsap.to({ p: rawProgress }, {
      p: targetProgress,
      duration: 1.1,
      ease: "power3.inOut",
      onUpdate() {
        rawProgress = this.targets()[0].p;
      },
    });
    // Also scroll the window to the corresponding section
    const section = container.children[clamped] as HTMLElement;
    if (section) {
      section.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  /* Per‑frame update */
  const damping = 0.1; // smaller = smoother / more cinematic lag
  const update = (_dt: number) => {
    // Damp progress
    const diff = rawProgress - smoothProgress;
    if (Math.abs(diff) > snapThreshold) {
      smoothProgress += diff * damping;
    } else {
      smoothProgress = rawProgress;
    }

    // Clamp for spline sampling
    const t = Math.max(0, Math.min(1, smoothProgress));

    // Sample spline. Use getPoint (uniform per-segment parameterisation) so
    // keyframe i lands exactly at progress i/(n-1) — this keeps each HUD panel
    // aligned with its camera bay. (getPointAt uses arc-length and drifts.)
    const pos = posCurve.getPoint(t);
    const tgt = targetCurve.getPoint(t);

    // Apply to camera
    camera.position.copy(pos);
    lookAt.lerp(tgt, 0.18); // secondary smoothing on target
    camera.lookAt(lookAt);

    // Optional: subtle FOV depth cue
    camera.fov = 48 + Math.sin(t * Math.PI) * 5; // widens mid‑corridor
    camera.updateProjectionMatrix();
  };

  const getActiveStation = () => activeStation;

  const dispose = () => {
    st.kill();
  };

  return { update, jumpToStation, getActiveStation, dispose };
}