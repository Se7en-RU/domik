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
      export { addBaseboards, baseboardRuns } from "./app/baseboards";
      export { doorCasingOverlap, planSwings } from "./app/flush-doors";
      export { roomWallFaces } from "./lib/dimensions.mjs";
      export { buildHouse } from "./lib/model.mjs";
      export { default as spec } from "./lib/house.json";`,
    resolveDir: fileURLToPath(new URL("../", import.meta.url)),
  },
  bundle: true,
  platform: "node",
  packages: "external",
  format: "cjs",
  write: false,
});
const module = { exports: {} };
new Function("require", "module", "exports", outputFiles[0].text)(require, module, module.exports);
const {
  addBaseboards,
  baseboardRuns,
  doorCasingOverlap,
  planSwings,
  roomWallFaces,
  buildHouse,
  spec,
} = module.exports;
const runs = baseboardRuns(spec),
  { root, floors } = buildHouse(spec);
const baseMeshes = () =>
  floors.flatMap((f) => f.children.filter((m) => m.userData.kind === "baseboard"));
const eps = 1e-6;
assert.equal(baseMeshes().length, 0, "source model/export must be unmodified");
addBaseboards(spec, floors);
root.updateMatrixWorld(true);
const meshes = baseMeshes();
const dir = (f) => [(f.b[0] - f.a[0]) / f.length, (f.b[1] - f.a[1]) / f.length];
const point = (f, u, n) => [
  f.a[0] + dir(f)[0] * u + f.normal[0] * n,
  f.a[1] + dir(f)[1] * u + f.normal[1] * n,
];
function visibleRunAt(face, u) {
  const [x, z] = point(face, u, 0.045);
  const ray = new THREE.Raycaster(
    new THREE.Vector3(x, floors[face.floor].position.y + 0.045, z),
    new THREE.Vector3(-face.normal[0], 0, -face.normal[1]),
    0,
    0.0445,
  );
  return ray.intersectObjects(meshes, false);
}

test("skirting is present at the actual floor level in dry rooms only, not over full-height tile, garage or stairs", () => {
  assert.deepEqual(
    [...new Set(runs.map((r) => r.face.roomId))].sort(),
    spec.rooms
      .filter(
        (r) =>
          !r.isVoid &&
          !["F1-GARAGE", "F1-STAIR", "F1-BATH", "F2-BATH", "F2-SHOWER", "F1-BOILER"].includes(r.id),
      )
      .map((r) => r.id)
      .sort(),
  );
  assert.equal(meshes.length, 2);
  for (const r of runs) {
    assert.ok(r.hi > r.lo && r.lo >= -eps && r.hi <= r.face.length + eps);
    if (r.hi - r.lo < 0.04) continue;
    const hits = visibleRunAt(r.face, (r.lo + r.hi) / 2);
    assert.ok(hits.length, r.face.id + " must have an outward-facing profile");
    const { object, face } = hits[0];
    const colour = new THREE.Color().fromBufferAttribute(object.geometry.attributes.color, face.a);
    assert.equal(
      colour.multiply(object.material.color).getHex(),
      r.face.roomId === "F1-OFFICE" ? 0x888785 : 0xf3f1ec,
    );
  }
  for (const m of meshes) assert.ok(!m.castShadow && m.receiveShadow && !m.material.transparent);
});

test("jambs, walk-throughs and floor glazing are clear; no open-plan or stair-edge strips", () => {
  const checkedDoors = new Set(),
    checkedWindows = new Set();
  for (const f of roomWallFaces(spec)) {
    if (["F1-GARAGE", "F1-STAIR"].includes(f.roomId)) continue;
    for (const o of f.openings) {
      if (o.sill > 0.09) continue;
      const margin = planSwings[o.id] ? doorCasingOverlap : 0;
      const lo = o.start - margin,
        hi = o.start + o.width + margin;
      const faceRuns = runs.filter((r) => r.face.id === f.id);
      for (const r of faceRuns) {
        assert.ok(r.hi <= lo + eps || r.lo >= hi - eps, f.id + ": " + o.id);
      }
      assert.equal(visibleRunAt(f, o.start + o.width / 2).length, 0, o.id);
      if (planSwings[o.id]) checkedDoors.add(o.id);
      if (o.kind === "window") checkedWindows.add(o.id);
    }
  }
  assert.deepEqual([...checkedDoors].sort(), Object.keys(planSwings).sort());
  assert.ok(checkedDoors.has("F1-EXT02"));
  assert.ok(checkedWindows.size >= 5);
  assert.ok(
    !runs.some(
      (r) =>
        r.face.roomId === "F1-LIVING" &&
        Math.abs(r.face.a[0] - 3.49) < eps &&
        Math.abs(r.face.b[0] - 3.49) < eps,
    ),
  );
  assert.ok(
    !runs.some(
      (r) =>
        r.face.roomId === "F2-HALL" &&
        r.face.normal[0] > 0.99 &&
        point(r.face, r.hi, 0)[1] > 4.57 + eps,
    ),
  );
});

test("neighbouring inside and outside returns share mitred endpoints instead of overlapping top faces", () => {
  const ends = [];
  for (const r of runs) {
    for (const end of [0, 1]) {
      const m = r.mitres[end];
      if (m === null) continue;
      const t = end ? r.hi : r.lo;
      const depth = 0.014;
      ends.push({ r, p: point(r.face, t, 0), tip: point(r.face, t + m * depth, depth) });
    }
  }
  assert.ok(ends.length > 50);
  const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < eps;
  for (const e of ends) {
    assert.ok(
      ends.some(
        (f) =>
          e.r !== f.r && e.r.face.floor === f.r.face.floor && near(e.p, f.p) && near(e.tip, f.tip),
      ),
      e.r.face.id,
    );
  }
});
