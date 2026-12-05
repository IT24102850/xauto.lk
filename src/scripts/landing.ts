const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
document.documentElement.classList.add("js");

const observer = new IntersectionObserver((entries) => entries.forEach((e) => {
  if (e.isIntersecting) { e.target.classList.add("in"); observer.unobserve(e.target); }
}), { threshold: 0.12 });
document.querySelectorAll(".reveal").forEach((el) => observer.observe(el));

const header = document.querySelector(".site-header");
addEventListener("scroll", () => header?.classList.toggle("scrolled", scrollY > 30), { passive: true });

if (!reduced && matchMedia("(hover: hover)").matches) {
  document.querySelectorAll<HTMLElement>(".vehicle-card, .benefit-card").forEach((card) => {
    card.addEventListener("pointermove", (e) => {
      const r = card.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
      card.style.setProperty("--rx", `${-y * 9}deg`); card.style.setProperty("--ry", `${x * 11}deg`);
      card.style.setProperty("--mx", `${(x + 0.5) * 100}%`); card.style.setProperty("--my", `${(y + 0.5) * 100}%`);
    });
    card.addEventListener("pointerleave", () => { card.style.removeProperty("--rx"); card.style.removeProperty("--ry"); });
  });
}

const viewer = document.querySelector<HTMLElement>("#viewer");
if (viewer) {
  // Load the 3D studio only when the visitor gets close to it
  const near = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    near.disconnect();
    import("./configurator").then((m) => m.startConfigurator(viewer, reduced)).catch((err) => {
      console.warn(err); viewer.querySelector(".viewer-status")!.textContent = "3D is not available on this device.";
    });
  }, { rootMargin: "500px" });
  near.observe(viewer);
}

// ── Live hero ──
// The hero always plays (it's the brand moment); the dock's pause button stops it and is remembered.
const MOTION_KEY = "xauto-hero-motion";
const savedMotion = (() => { try { return localStorage.getItem(MOTION_KEY); } catch { return null; } })();
const motion = { playing: savedMotion !== "off", spin: false, focus: false };
const sticky = document.querySelector<HTMLElement>(".hero-sticky");
const dock = [...document.querySelectorAll<HTMLButtonElement>("[data-hero]")];
const syncDock = () => {
  dock.forEach((b) => b.setAttribute("aria-pressed", String(motion[b.dataset.hero as keyof typeof motion])));
  sticky?.setAttribute("data-motion", motion.playing ? "on" : "off");
};
dock.forEach((b) => b.addEventListener("click", () => {
  const key = b.dataset.hero as keyof typeof motion;
  motion[key] = !motion[key];
  if (key !== "playing" && motion[key]) motion.playing = true; // orbit/focus need the scene running
  try { localStorage.setItem(MOTION_KEY, motion.playing ? "on" : "off"); } catch { /* private mode */ }
  syncDock();
}));
syncDock();

// The 3D hero belongs to the dark skin; the light skin shows the search hero instead, so
// don't pay for three.js until the dark hero is actually on screen.
const canvas = document.querySelector<HTMLCanvasElement>("#hero-canvas");
let heroStarted = false;
function startHeroOnce() {
  if (heroStarted || !canvas || document.documentElement.dataset.theme === "light") return;
  heroStarted = true;
  import("./landing-hero").then((m) => m.startHero(canvas!, motion)).catch((err) => console.warn("3D hero unavailable, showing still image.", err));
}
startHeroOnce();
addEventListener("xauto:theme", startHeroOnce);

document.querySelectorAll<HTMLElement>(".float[role=button]").forEach((card) => card.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") { e.preventDefault(); card.click(); }
}));
// Both heroes carry a "see the collection" cue.
document.querySelectorAll("[data-scroll-cue]").forEach((el) => el.addEventListener("click", () => document.querySelector("#inventory")?.scrollIntoView({ behavior: reduced ? "auto" : "smooth" })));

// Cards take turns catching the light, like the showroom spotlight moving between them
const floatCards = [...document.querySelectorAll<HTMLElement>(".float")];
let litCard = 0;
setInterval(() => {
  if (!motion.playing || document.hidden) return;
  floatCards.forEach((f, i) => f.classList.toggle("lit", i === litCard));
  litCard = (litCard + 1) % floatCards.length;
}, 2600);

// Spec numbers count up once the cards have landed
if (motion.playing) document.querySelectorAll<HTMLElement>("[data-count]").forEach((el) => {
  const to = Number(el.dataset.count), start = performance.now() + 1100;
  el.textContent = "0";
  const tick = (now: number) => {
    const p = Math.min(1, Math.max(0, (now - start) / 1500));
    el.textContent = String(Math.round(to * (1 - Math.pow(1 - p, 3))));
    if (p < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
});

const bar = document.createElement("div");
bar.className = "progress"; bar.setAttribute("aria-hidden", "true"); document.body.append(bar);
const track = () => { bar.style.transform = `scaleX(${scrollY / Math.max(1, document.documentElement.scrollHeight - innerHeight)})`; };
addEventListener("scroll", track, { passive: true }); track();
