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

const canvas = document.querySelector<HTMLCanvasElement>("#hero-canvas");
if (canvas) import("./landing-hero").then((m) => m.startHero(canvas, reduced)).catch((err) => console.warn("3D hero unavailable, showing still image.", err));

const bar = document.createElement("div");
bar.className = "progress"; bar.setAttribute("aria-hidden", "true"); document.body.append(bar);
const track = () => { bar.style.transform = `scaleX(${scrollY / Math.max(1, document.documentElement.scrollHeight - innerHeight)})`; };
addEventListener("scroll", track, { passive: true }); track();
