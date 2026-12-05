import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

const dist = new URL("../dist/", import.meta.url);
const readOutput = (path) => readFileSync(new URL(path, dist), "utf8");

test("the public marketplace is statically available and discloses demo-only state", () => {
  const html = readOutput("marketplace/index.html");
  assert.match(html, /Browse inventory/);
  assert.match(html, /This is not real authentication or authorization/);
  assert.match(html, /Arrange a viewing/);
  assert.match(html, /id="car-search"/);
  assert.match(html, /id="body-filter"/);
  assert.match(html, /id="sort-cars"/);
});

test("auth and role workspaces are built with vendor-only public signup", () => {
  const auth = readOutput("auth/index.html");
  assert.match(auth, /admin@xauto\.lk/);
  assert.match(auth, /owner-demo/);
  assert.match(auth, /Public registration only creates a vendor profile/);
  assert.match(readOutput("vendor/index.html"), /data-required-role="vendor"/);
  assert.match(readOutput("admin/index.html"), /data-required-role="admin"/);
  assert.match(readOutput("dashboard/index.html"), /Checking your local demo session/);
});

test("the original landing and 3D showroom journeys remain available", () => {
  assert.match(readOutput("index.html"), /href="\/marketplace\/"/);
  assert.match(readOutput("index.html"), /href="\/showroom\/"/);
  assert.ok(existsSync(new URL("showroom/index.html", dist)));
});
