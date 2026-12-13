import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import test from "node:test";

const dist = new URL("../dist/", import.meta.url);
const readOutput = (path) => readFileSync(new URL(path, dist), "utf8");

test("the marketplace is static, API-backed and has no demo disclaimers", () => {
  const html = readOutput("marketplace/index.html");
  assert.match(html, /Browse inventory/);
  assert.match(html, /Arrange a viewing/);
  for (const id of ["car-search", "body-filter", "fuel-filter", "sort-cars"]) assert.match(html, new RegExp(`id="${id}"`));
  assert.doesNotMatch(html, /Demo only|not real authentication/i);
  assert.match(html, /name="website"/, "honeypot field for spam");
});

test("real sign-in, sign-up and recovery pages are built", () => {
  assert.match(readOutput("signin/index.html"), /data-auth="signin"/);
  const signup = readOutput("signup/index.html");
  assert.match(signup, /data-auth="signup"/);
  assert.match(signup, /value="vendor"/);
  assert.match(signup, /name="acceptTerms"/);
  assert.match(readOutput("forgot-password/index.html"), /data-auth="forgot"/);
  assert.match(readOutput("reset-password/index.html"), /data-auth="reset"/);
  assert.match(readOutput("auth/index.html"), /\/signin\//);
});

test("nav uses the account icon instead of a Sign in / vendor link", () => {
  for (const page of ["index.html", "showroom/index.html", "marketplace/index.html"]) {
    const html = readOutput(page);
    assert.match(html, /class="acct-btn"/, `${page} has the account menu`);
    assert.doesNotMatch(html, />\s*Sign in \/ vendor\s*</, `${page} has no Sign in / vendor link`);
  }
});

test("dealer, admin and account consoles are built with every section", () => {
  const vendor = readOutput("vendor/index.html");
  for (const id of ["overview", "inventory", "leads", "appointments", "sales", "invoices", "expenses", "reports", "agent", "settings"]) assert.match(vendor, new RegExp(`id="${id}"`));
  const admin = readOutput("admin/index.html");
  for (const id of ["overview", "approvals", "dealers", "listings", "leads", "users", "finance", "agent", "audit", "settings"]) assert.match(admin, new RegExp(`id="${id}"`));
  assert.match(readOutput("account/index.html"), /id="security"/);
  assert.match(readOutput("dashboard/index.html"), /Opening your workspace/);
});

test("Vercel proxies /api to the backend so auth cookies stay first-party", () => {
  const cfg = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8"));
  assert.ok(cfg.rewrites.some((r) => r.source === "/api/:path*" && /^https:\/\//.test(r.destination)));
});

test("the original landing and 3D showroom journeys remain available", () => {
  assert.match(readOutput("index.html"), /href="\/marketplace\/"/);
  assert.match(readOutput("index.html"), /href="\/showroom\/"/);
  assert.ok(existsSync(new URL("showroom/index.html", dist)));
});

test("every page ships the theme switch and sets the theme before first paint", () => {
  const pages = ["index.html", "showroom/index.html", "marketplace/index.html", "signin/index.html", "admin/index.html", "vendor/index.html", "account/index.html"];
  for (const page of pages) {
    const html = readOutput(page);
    assert.match(html, /data-theme-switch/, `${page} has a light/dark switch`);
    assert.match(html, /role="switch"/, `${page} exposes it as a switch`);
    // The inline head script must run before any stylesheet-driven paint.
    const inline = html.indexOf("localStorage.getItem(\"xauto-theme\")");
    assert.ok(inline > -1, `${page} sets the theme inline`);
    assert.ok(inline < html.indexOf("<body"), `${page} sets the theme before <body>`);
  }
});

test("the light-theme landing hero is a working search bar", () => {
  const html = readOutput("index.html");
  // A real GET form, so it still searches with scripting unavailable.
  assert.match(html, /<form class="omni"[^>]*action="\/marketplace\/"[^>]*method="get"/);
  assert.match(html, /id="omni-input"[\s\S]*?name="q"/);
  assert.match(html, /role="combobox"/);
  assert.match(html, /id="omni-panel"[^>]*role="listbox"/);
  // Chips deep-link into the marketplace. Assert the contract (a /marketplace/ link whose
  // filters the marketplace actually reads), not the exact set, so retuning them is free.
  const chips = [...html.matchAll(/class="omni-chip" href="([^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, "&"));
  assert.ok(chips.length >= 4, `expected a row of category chips, found ${chips.length}`);
  const READS = new Set(["type", "body", "fuel", "q", "sort", "maxPrice", "minPrice", "condition"]);
  for (const href of chips) {
    assert.ok(href.startsWith("/marketplace/"), `chip points into the marketplace: ${href}`);
    for (const key of new URLSearchParams(href.split("?")[1] ?? "").keys()) {
      assert.ok(READS.has(key), `marketplace reads the "${key}" filter used by ${href}`);
    }
  }
  // Both heroes ship in the markup; CSS decides which one is in the layout, so neither
  // is removed with a hidden attribute that assistive tech would also have to honour.
  assert.match(html, /class="search-hero"/);
  assert.match(html, /class="hero-sticky"/);
  assert.doesNotMatch(html, /class="search-hero"[^>]*hidden/);
});

test("the light theme is plain CSS, so it costs nothing until it is selected", () => {
  const cssFiles = readdirSync(new URL("_astro/", dist)).filter((f) => f.endsWith(".css"));
  const css = cssFiles.map((f) => readOutput(`_astro/${f}`)).join("\n");
  assert.match(css, /\[data-theme=light\]/, "light overrides are compiled in");
  assert.match(css, /\.search-hero\{display:none\}/, "the search hero is out of the layout in dark");
  // Each theme gets its own validated chart pair instead of reusing the dark one.
  assert.match(css, /--series-1:#d81b3c/);
  assert.match(css, /--series-2:#1f6fd0/);
});
