import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";

const require = createRequire(import.meta.url);
const THREE = require("three");
const { outputFiles } = buildSync({
  stdin: {
    contents: `
      export { createStairFinish, stairFinishLayout, finishStairSlabReveal, finishStairInterfloorWall, applyStairWallWash } from "./app/stair-finish";
      export { createWalkthrough } from "./app/walkthrough";
      export { stairDividerTop } from "./lib/layout.mjs";
      export { buildHouse } from "./lib/model.mjs";
      export { default as spec } from "./lib/house.json";
    `,
    resolveDir: fileURLToPath(new URL("../", import.meta.url)),
  },
  bundle: true,
  platform: "node",
  format: "cjs",
  write: false,
  packages: "external",
});
const module = { exports: {} };
new Function("require", "module", "exports", outputFiles[0].text)(require, module, module.exports);
const {
  spec,
  buildHouse,
  createStairFinish,
  finishStairSlabReveal,
  finishStairInterfloorWall,
  applyStairWallWash,
  stairFinishLayout,
  createWalkthrough,
  stairDividerTop,
} = module.exports;
const eps = 1e-6;

test("finishes follow 21 measured risers and 20 tread/landing levels without adding lights or transmission", () => {
  const { s, covers, faces, lowerRail } = stairFinishLayout(spec);
  assert.equal(covers.length, 20);
  assert.equal(faces.length, 21);
  assert.deepEqual(
    faces.map((d) => d.index),
    Array.from({ length: 21 }, (_, i) => i + 1),
  );
  assert.equal(faces[10].x, s.turnX);
  assert.equal(faces[20].x, s.entryX);
  assert.ok(faces.slice(0, 11).every((p) => p.face === 1));
  assert.ok(faces.slice(11).every((p) => p.face === -1));
  assert.ok(faces.every((p) => Math.abs(p.y - p.index * s.rise) < eps));
  const { march, deck } = createStairFinish(spec);
  const lensA = march.getObjectByName("Continuous LED ribbon"),
    lensB = deck.getObjectByName("Continuous LED ribbon");
  assert.equal(lensA.geometry.attributes.position.count, 20 * 6);
  assert.equal(lensB.geometry.attributes.position.count, 1 * 6);
  for (const [index, face] of faces.entries()) {
    const l = index < 20 ? lensA : lensB,
      p = l.geometry.attributes.position,
      i = (index % 20) * 6;
    assert.ok(Math.abs(p.getX(i) - face.x) < 0.003);
    assert.ok(Math.abs(p.getY(i) + (index < 20 ? 0 : s.upperLevel) - face.y + 0.022) < 0.0025);
    const zs = Array.from({ length: 6 }, (_, j) => p.getZ(i + j));
    assert.ok(Math.abs(Math.max(...zs) - Math.min(...zs) - (face.z1 - face.z0 - 0.016)) < eps);
  }
  for (const x of [lowerRail.start, lowerRail.end])
    assert.ok(stairDividerTop(s, x) > lowerRail.railY(x) + 0.065);
  for (const group of [march, deck])
    group.traverse((o) => {
      assert.ok(!o.isLight);
      if (o.isMesh) assert.ok(!o.material.transmission);
    });
});

test("glass guards the open flank and short upper edge, never the existing upper route", () => {
  const { s, upperRail, landingRail } = stairFinishLayout(spec);
  const { march, deck } = createStairFinish(spec);
  const slope = march.children.filter((o) => /^Upper flight glass [123]$/.test(o.name));
  const slab = deck.getObjectByName("Upper slab glass");
  assert.equal(slope.length, 3);
  assert.ok(slab?.material.transparent);
  for (const g of slope) {
    g.geometry.computeBoundingBox();
    assert.ok(g.geometry.boundingBox.max.z < s.upperZ);
    assert.ok(g.geometry.boundingBox.min.x > s.turnX);
  }
  slab.geometry.computeBoundingBox();
  assert.ok(slab.geometry.boundingBox.max.z < s.upperZ);
  assert.ok(Math.abs(slab.geometry.boundingBox.min.x - landingRail.x) < eps);
  assert.ok(Math.abs(upperRail.top(upperRail.end) - (s.upperLevel + landingRail.y)) < eps);
  for (const o of [
    ...march.children.filter((m) => m.name === "Oak upper flight handrail"),
    ...deck.children,
  ]) {
    if (o.userData.kind !== "rail") continue;
    assert.ok(new THREE.Box3().setFromObject(o).max.z <= s.upperZ + 0.0005);
  }
});

test("all three handrails share the tread oak maps with lengthwise grain and no LED bake", () => {
  const { march, deck } = createStairFinish(spec);
  const low = march.getObjectByName("Oak wall handrail");
  const upper = march.getObjectByName("Oak upper flight handrail");
  const landing = deck.getObjectByName("Oak upper landing handrail");
  assert.equal(upper.material, low.material);
  assert.equal(landing.material, low.material);
  const tread = march.getObjectByName("Straight oak");
  assert.equal(low.material.map, tread.material.map);
  assert.equal(low.material.bumpMap, tread.material.bumpMap);
  assert.equal(low.material.roughness, tread.material.roughness);
  assert.notEqual(low.material.customProgramCacheKey(), tread.material.customProgramCacheKey());
  for (const rail of [low, upper, landing]) {
    const p = rail.geometry.attributes.position,
      uv = rail.geometry.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      assert.ok(Math.abs(uv.getX(i) - (p.getX(i) / 1.53 + 0.5)) < eps);
    }
  }
  assert.equal(march.getObjectByName("Handrail wall bracket").material.color.getHex(), 0x20201f);
});

test("only the four existing stair slab reveals use matching wall plaster", () => {
  const { root } = buildHouse(spec);
  const slab = root.getObjectByName("F2-SLAB");
  const original = slab.geometry.attributes.position.array.slice();
  const wall = root.getObjectByName("F2-W02-0");
  wall.material = new THREE.MeshStandardMaterial({ color: 0xe4dbce, side: THREE.DoubleSide });
  const reveal = finishStairSlabReveal(root, spec);
  const normal = reveal.geometry.attributes.normal;
  const pos = reveal.geometry.attributes.position;
  const applied = Array.from(reveal.geometry.index.array);
  const remaining = Array.from(slab.geometry.index.array);
  assert.equal(applied.length, 24);
  assert.deepEqual(
    [...applied, ...remaining].sort((a, b) => a - b),
    [...original.keys()].filter((i) => i % 3 === 0).map((i) => i / 3),
  );
  assert.deepEqual(pos.array, original);
  assert.deepEqual(slab.geometry.attributes.position.array, original);
  assert.equal(reveal.material.color.getHex(), wall.material.color.getHex());
  assert.match(reveal.material.customProgramCacheKey(), /plaster/);
  assert.equal(reveal.castShadow, slab.castShadow);
  assert.equal(reveal.receiveShadow, slab.receiveShadow);
  assert.equal(reveal.userData.kind, "slab");
  const { x, z, width, depth } = spec.stairVoid;
  for (const k of applied) {
    assert.ok(Math.abs(normal.getY(k)) < eps);
    const px = pos.getX(k),
      pz = pos.getZ(k);
    assert.ok(px >= x - eps && px <= x + width + eps && pz >= z - eps && pz <= z + depth + eps);
  }
  for (const [a, b] of [
    [x, z + depth / 2],
    [x + width, z + depth / 2],
    [x + width / 2, z],
    [x + width / 2, z + depth],
  ]) {
    const hits = new THREE.Raycaster(
      new THREE.Vector3(x + width / 2, spec.parameters.groundHeight + 0.1, z + depth / 2),
      new THREE.Vector3(a - x - width / 2, 0, b - z - depth / 2).normalize(),
    );
    root.updateMatrixWorld(true);
    assert.equal(hits.intersectObjects([reveal, slab], false)[0].object, reveal);
  }
});

test("the south wall skim spans both slab seams without moving any source mesh", () => {
  const { root } = buildHouse(spec);
  root.updateMatrixWorld(true);
  const low = root.getObjectByName("F1-W15-0"),
    upper = root.getObjectByName("F2-W14-1");
  const original = [low, upper].map((m) => ({
    mesh: m,
    position: m.position.clone(),
    geometry: m.geometry,
  }));
  const finish = finishStairInterfloorWall(root, spec);
  assert.ok(finish);
  const profile = new THREE.Box3().setFromObject(finish);
  const sill = spec.parameters.groundHeight + spec.parameters.slabThickness;
  assert.ok(Math.abs(profile.min.z - (spec.stairVoid.z + spec.stairVoid.depth)) < eps);
  assert.ok(Math.abs(profile.max.z - profile.min.z) < eps);
  assert.ok(profile.min.y < spec.parameters.groundHeight && profile.max.y > sill);
  assert.ok(Math.abs(profile.max.x - 3.44) < eps && Math.abs(profile.min.x) < eps);
  const normal = finish.geometry.getAttribute("normal");
  assert.ok(normal.getZ(0) < -0.999);
  assert.equal(finish.material.color.getHex(), low.material.color.getHex());
  assert.equal(finish.castShadow, false);
  assert.equal(finish.receiveShadow, true);
  assert.equal(
    new THREE.Raycaster(new THREE.Vector3(2, 3.1, 6), new THREE.Vector3(0, 0, 1)).intersectObject(
      finish,
    ).length,
    0,
  );
  for (const { mesh, position, geometry } of original) {
    assert.equal(mesh.geometry, geometry);
    assert.ok(mesh.position.equals(position));
  }
  applyStairWallWash(root, spec);
  assert.match(finish.material.customProgramCacheKey(), /plaster.*stair-reflected-fill/);
  assert.match(upper.material.customProgramCacheKey(), /stair-reflected-fill/);
});

test("ordinary walking keeps 21 elevations and a line near the inner upper guard going both ways", () => {
  const { s } = stairFinishLayout(spec);
  const { root, floors } = buildHouse(spec);
  finishStairSlabReveal(root, spec);
  finishStairInterfloorWall(root, spec);
  const { march, deck } = createStairFinish(spec);
  floors[1].add(march);
  floors[2].add(deck);
  globalThis.window = new EventTarget();
  globalThis.document = new EventTarget();
  const canvas = new EventTarget();
  canvas.style = {};
  const camera = new THREE.PerspectiveCamera();
  const walk = createWalkthrough({ camera, canvas, root });
  const elevations = new Set();
  let time = 100;
  const go = (x, z) => {
    for (let i = 0; i < 500; i++) {
      if (Math.hypot(camera.position.x - x, camera.position.z - z) < 0.038) {
        walk.setMove(0, 0);
        return;
      }
      walk.lookToward(x, camera.position.y, z);
      walk.setMove(1, 0);
      walk.update((time += 1000 / 60));
      elevations.add(Math.round(walk.player().ground * 1000));
    }
    throw new Error(`Blocked en route to ${x}/${z}: ${camera.position.toArray()}`);
  };
  try {
    walk.setActive(true);
    const start = [s.entryX + 0.365, s.lowerZ + s.lowerWidth / 2],
      near = s.upperZ + 0.202,
      turn = s.x + 0.55;
    assert.ok(walk.place(...start, 1));
    go(turn, start[1]);
    go(turn, near);
    go(s.entryX + 0.44, near);
    assert.ok(Math.abs(walk.player().ground - (s.upperLevel + 0.012)) < 0.018);
    assert.ok(elevations.size >= 21, JSON.stringify([...elevations]));
    go(turn, near);
    go(turn, start[1]);
    go(...start);
    assert.ok(walk.player().ground < 0.025);
  } finally {
    walk.dispose();
    delete globalThis.window;
    delete globalThis.document;
  }
});
