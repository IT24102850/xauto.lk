// src/scripts/bootstrap-showroom.ts
import { createShowroomScene, type Quality } from "./showroom-scene";
import { createScrollController } from "./scroll-controller";
import { stations, vehicles } from "../data/vehicles";

const canvas = document.querySelector<HTMLCanvasElement>("#showroom-canvas")!;
const status = document.querySelector<HTMLElement>("#status")!;
const intro = document.querySelector<HTMLElement>("#intro")!;
const container = document.querySelector<HTMLElement>("#scroll-container")!;

const nameById = new Map(vehicles.map((v) => [v.id, v.name]));

const sceneHandle = createShowroomScene(canvas, "high");
const scrollHandle = createScrollController(sceneHandle, container);

/* Reveal the room once the real models have arrived (with a safety cap) */
let revealed = false;
const reveal = () => {
  if (revealed) return;
  revealed = true;
  intro.classList.add("is-hidden");
  document.body.classList.add("is-ready");
};
sceneHandle.onLoaded(() => setTimeout(reveal, 300));
setTimeout(reveal, 6000); // never hang on a slow/failed asset

/* Render loop */
let last = performance.now();
function loop(now: number) {
  const dt = (now - last) / 1000;
  last = now;
  scrollHandle.update(dt);
  sceneHandle.render();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

/* ── Depth rail & station pills ─────────────────────────────── */
document.querySelectorAll<HTMLButtonElement>("[data-station]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const index = Number(btn.dataset.station);
    sceneHandle.clearFocus();
    hideStatus();
    scrollHandle.jumpToStation(index);
    setActiveStation(index);
  });
});

function setActiveStation(index: number) {
  document.querySelectorAll<HTMLElement>("[data-station]").forEach((el) => {
    el.classList.toggle("is-active", Number(el.dataset.station) === index);
  });
  const fill = document.querySelector<HTMLElement>("#depth-fill");
  if (fill) fill.style.height = `${(index / (stations.length - 1)) * 100}%`;
}

/* ── Direction indicator ────────────────────────────────────── */
let lastStation = 0;
setInterval(() => {
  const p = scrollHandle.getActiveStation();
  const dir = p > lastStation ? "INWARD →" : p < lastStation ? "← OUTWARD" : "HOLD";
  const dirEl = document.querySelector("#depth-direction");
  if (dirEl) dirEl.textContent = dir;
  if (p !== lastStation) setActiveStation(p);
  lastStation = p;
}, 350);

/* ── Resume tour when the user scrolls away from an inspection ── */
window.addEventListener("wheel", () => sceneHandle.clearFocus(), { passive: true });
window.addEventListener("touchmove", () => sceneHandle.clearFocus(), { passive: true });

/* ── Start journey button ──────────────────────────────────── */
document.querySelector<HTMLButtonElement>("#start-journey")?.addEventListener("click", () => {
  sceneHandle.clearFocus();
  scrollHandle.jumpToStation(1);
  setActiveStation(1);
});

/* ── Inventory filters ─────────────────────────────────────── */
document.querySelectorAll<HTMLButtonElement>(".filter-pill").forEach((pill) => {
  pill.addEventListener("click", () => {
    document.querySelectorAll(".filter-pill").forEach((p) => p.classList.remove("is-active"));
    pill.classList.add("is-active");
    const filter = pill.dataset.filter;
    document.querySelectorAll<HTMLElement>(".catalog-card").forEach((card) => {
      card.style.display = filter === "all" || card.dataset.body === filter ? "" : "none";
    });
  });
});

/* ── Inspect 360° ──────────────────────────────────────────── */
const status_show = (msg: string) => {
  status.hidden = false;
  status.textContent = msg;
};
const hideStatus = () => { status.hidden = true; };

document.querySelectorAll<HTMLButtonElement>(".inspect-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const id = btn.dataset.vehicle!;
    sceneHandle.focusVehicle(id);
    status_show(`Orbiting the ${nameById.get(id) ?? "vehicle"}. Scroll to resume the tour.`);
  });
});

/* ── Inquiry modal ─────────────────────────────────────────── */
const modal = document.querySelector<HTMLDialogElement>("#inquiry-modal")!;
const modalVehicle = document.querySelector<HTMLElement>("#modal-vehicle")!;
const modalVehicleInput = document.querySelector<HTMLInputElement>("#modal-vehicle-input")!;

document.querySelectorAll<HTMLButtonElement>(".inquire-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const id = btn.dataset.vehicle!;
    modalVehicle.textContent = nameById.get(id) ?? "Selected vehicle";
    modalVehicleInput.value = id;
    modal.showModal();
  });
});

/* ── Quality toggle ────────────────────────────────────────── */
let quality: Quality = "high";
const qualityBtn = document.querySelector<HTMLButtonElement>("#quality-toggle")!;
qualityBtn.addEventListener("click", () => {
  quality = quality === "high" ? "balanced" : "high";
  sceneHandle.setQuality(quality);
  qualityBtn.textContent = `Quality: ${quality === "high" ? "High" : "Balanced"}`;
  qualityBtn.setAttribute("aria-pressed", String(quality === "balanced"));
});

/* ── Keyboard navigation ───────────────────────────────────── */
window.addEventListener("keydown", (e) => {
  const active = scrollHandle.getActiveStation();
  if (e.key === "ArrowDown" || e.key === " " || e.key === "PageDown") {
    e.preventDefault();
    sceneHandle.clearFocus();
    scrollHandle.jumpToStation(Math.min(active + 1, stations.length - 1));
  } else if (e.key === "ArrowUp" || e.key === "PageUp") {
    e.preventDefault();
    sceneHandle.clearFocus();
    scrollHandle.jumpToStation(Math.max(active - 1, 0));
  }
});

/* ── Cleanup ───────────────────────────────────────────────── */
window.addEventListener("pagehide", () => {
  scrollHandle.dispose();
  sceneHandle.dispose();
}, { once: true });
