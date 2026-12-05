import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const dist = new URL("../dist/", import.meta.url);
const readOutput = (path) => readFileSync(new URL(path, dist), "utf8");

test("the showroom journey is server-rendered and search-indexable", () => {
  const html = readOutput("showroom/index.html");
  assert.match(html, /<html lang="en-LK">/);
  assert.match(html, /<title>3D Luxury Car Showroom \| xauto\.lk Colombo<\/title>/);
  assert.match(html, /<meta name="description" content="Scroll through a cinematic red-and-white 3D showroom/);
  assert.match(html, /<link rel="canonical" href="https:\/\/xauto\.lk\/showroom\/">/);
  assert.match(html, /<h1>Discover the<br\s*\/?><span class="accent">future of driving\.<\/span><\/h1>/);
  assert.match(html, /procedural placeholder, not a Porsche 911 model/);
  assert.match(html, /Range Rover Sport/);
  assert.match(html, /Porsche Taycan Turbo S/);
  assert.match(html, /BMW M5/);
  assert.equal((html.match(/class="panel(?: panel--[^"]*)?(?: panel--vehicle)?[^"]*" data-camera=/g) ?? []).length, 6);

  const structuredData = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(structuredData, "Showroom should include JSON-LD structured data");
  assert.equal(JSON.parse(structuredData[1])["@graph"][1]["@type"], "WebPage");
});

test("the existing homepage links visitors and search engines to the showroom", () => {
  const html = readOutput("index.html");
  assert.match(html, /<a href="\/showroom\/">3D showroom<\/a>/);
  assert.match(html, /href="\/showroom\/"[^>]*>Enter the 3D showroom/);
  assert.match(readOutput("sitemap.xml"), /<loc>https:\/\/xauto\.lk\/showroom\/<\/loc>/);
});

test("the showroom delivers its logo and favicon as static assets", () => {
  const html = readOutput("showroom/index.html");
  assert.match(html, /src="\/xauto-logo\.png"/);
  assert.match(html, /href="\/favicon\.png"/);
  assert.ok(readFileSync(new URL("xauto-logo.png", dist)).byteLength > 0);
  assert.ok(readFileSync(new URL("favicon.png", dist)).byteLength > 0);
});

test("the scene code, model decoder, and optimized vehicle models are bundled locally", () => {
  const assetsDirectory = new URL("_astro/", dist);
  const assetsPath = fileURLToPath(assetsDirectory);
  const scripts = readdirSync(assetsDirectory)
    .filter((name) => name.endsWith(".js"))
    .map((name) => readFileSync(join(assetsPath, name), "utf8"));
  const bundledJavaScript = scripts.join("\n");
  assert.match(bundledJavaScript, /WebGLRenderer/);
  assert.match(bundledJavaScript, /ScrollTrigger/);
  assert.match(bundledJavaScript, /MeshoptDecoder/);
  const sceneSource = readFileSync(new URL("../src/scripts/showroom-scene.ts", import.meta.url), "utf8");
  assert.match(sceneSource, /function createProceduralCar/);
  assert.match(sceneSource, /new THREE\.BoxGeometry\(bodyW, bodyH, bodyL\)/);
  assert.doesNotMatch(bundledJavaScript, /cdn\.jsdelivr\.net\/npm\/three/);
  assert.doesNotMatch(bundledJavaScript, /threejs\.org\/examples\/models\/gltf\/ferrari\.glb/);

  for (const model of ["range-rover-sport.glb", "porsche-taycan-turbo-s.glb", "bmw-m5.glb"]) {
    const modelFile = new URL(`models/${model}`, dist);
    assert.ok(existsSync(modelFile), `${model} should be included in the static build`);
    assert.ok(readFileSync(modelFile).byteLength < 12 * 1024 * 1024, `${model} should stay optimized`);
  }
  assert.equal(existsSync(new URL("Porsche911CarreraGTS_Blend.zip", dist)), false);
});
