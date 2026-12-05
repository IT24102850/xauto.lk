/**
 * Site-wide light/dark theme.
 *
 * The attribute is written pre-paint by ThemeHead.astro so there is never a flash of the
 * wrong theme; this module owns every change after that. Dark is the default — the brand
 * hero is a dark room, so light is an opt-in choice rather than an OS-driven one.
 */
export type Theme = "light" | "dark";

const KEY = "xauto-theme";
const root = document.documentElement;

export function currentTheme(): Theme {
  return root.dataset.theme === "light" ? "light" : "dark";
}

export function setTheme(theme: Theme, persist = true): void {
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "light" ? "#ffffff" : "#0b0c0f");
  if (persist) { try { localStorage.setItem(KEY, theme); } catch { /* private mode */ } }

  for (const el of document.querySelectorAll<HTMLElement>("[data-theme-switch]")) {
    el.setAttribute("aria-checked", String(theme === "light"));
    el.title = theme === "light" ? "Switch to dark theme" : "Switch to light theme";
  }
  dispatchEvent(new CustomEvent<Theme>("xauto:theme", { detail: theme }));
}

export function toggleTheme(): void {
  setTheme(currentTheme() === "light" ? "dark" : "light");
}

for (const el of document.querySelectorAll<HTMLButtonElement>("[data-theme-switch]")) {
  el.addEventListener("click", toggleTheme);
  // A switch should also answer the arrow keys, not just Space/Enter.
  el.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft" || e.key === "ArrowDown") { e.preventDefault(); setTheme("dark"); }
    if (e.key === "ArrowRight" || e.key === "ArrowUp") { e.preventDefault(); setTheme("light"); }
  });
}

// Reflect the pre-paint choice onto the switches, without re-persisting it.
setTheme(currentTheme(), false);

// Keep other tabs of the site in step.
addEventListener("storage", (e) => {
  if (e.key === KEY && (e.newValue === "light" || e.newValue === "dark")) setTheme(e.newValue, false);
});
