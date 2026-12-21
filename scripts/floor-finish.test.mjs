import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { buildSync } from "esbuild";

const require = createRequire(import.meta.url);
const THREE = require("three");
const { outputFiles } = buildSync({
  stdin: {
    contents: `
      export { createReferenceSurfaces } from "./app/bedroom-surfaces";
      export { createInteriorScene } from "./app/interior-scene";
      export { floorSeams } from "./app/floor-seams";
      export { createFlushDoors } from "./app/flush-doors";
      export { buildHouse } from "./lib/model.mjs";
      export { default as spec } from "./lib/house.json";
    `,
    resolveDir: fileURLToPath(new URL("../", import.meta.url)),
  },
  bundle: true,
  write: false,
  platform: "node",
  packages: "external",
  format: "cjs",
});
const module = { exports: {} };
new Function("require", "module", "exports", outputFiles[0].text)(require, module, module.exports);
const { spec, buildHouse, createReferenceSurfaces, createInteriorScene, floorSeams } =
  module.exports;
const { root, floors } = buildHouse(spec);
const interior = createInteriorScene(root, floors, spec);
const finish = createReferenceSurfaces(root, spec);
const patches = floorSeams(spec);
const openings = patches.filter((p) => p.owners?.length === 2 && p.id.startsWith("F"));
const upper = floors[2].position.y;
const eps = 1e-6;
const ray = new THREE.Raycaster();
const floorRay = (x, z, floor) => {
  const hits = [];
  ray.set(new THREE.Vector3(x, (floor === 2 ? upper : 0) + 1, z), new THREE.Vector3(0, -1, 0));
  root.traverseVisible((mesh) => {
    if (mesh.userData.kind === "floor-finish" && mesh.userData.floor === floor)
      THREE.Mesh.prototype.raycast.call(mesh, ray, hits);
  });
  return [...new Map(hits.map((hit) => [hit.object.uuid, hit])).values()];
};
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const cross = (p, along, across) =>
  mix(mix(p.points[0], p.points[3], along), mix(p.points[1], p.points[2], along), across);
function apply(rooms = {}) {
  interior.apply({ version: 1, rooms });
  finish.apply((roomId, surface) => !rooms[roomId]?.[surface]);
  root.updateMatrixWorld(true);
}

test("all eleven interior openings have a single flush visible surface and continuous world oak UVs", () => {
  apply();
  assert.deepEqual(openings.map(({ id }) => id).sort(), [
    "F1-ARCH",
    "F1-D01",
    "F1-D02",
    "F1-D03",
    "F1-D04",
    "F2-D01",
    "F2-D02",
    "F2-D03",
    "F2-D04",
    "F2-D05",
    "F2-D06",
  ]);
  let oak;
  for (const p of openings)
    for (const u of [0.07, 0.41, 0.68, 0.91])
      for (const t of [-0.08, 0.03, 0.32, 0.68, 0.97, 1.08]) {
        const [x, z] = cross(p, u, t);
        const hits = floorRay(x, z, p.floor);
        assert.equal(hits.length, 1, `${p.id} at ${x},${z}`);
        const [hit] = hits;
        assert.ok(Math.abs(hit.point.y - ((p.floor === 2 ? upper : 0) + 0.0134)) < eps, p.id);
        oak ??= hit.object.material;
        assert.equal(hit.object.material, oak);
        assert.ok(hit.normal.y > 0.999999);
        assert.ok(Math.abs(hit.uv.x - ((x + z) * Math.SQRT1_2) / (0.095 * 16)) < eps);
        assert.ok(Math.abs(hit.uv.y - ((z - x) * Math.SQRT1_2) / (0.095 * 16)) < eps);
      }
  const living = floorRay(3.488, 2.5, 1);
  const kitchen = floorRay(3.492, 2.5, 1);
  assert.equal(living.length, 1);
  assert.equal(kitchen.length, 1);
  assert.ok(Math.abs(living[0].point.y - kitchen[0].point.y) < eps);
  assert.equal(living[0].object.material, kitchen[0].object.material);
});

test("a chosen bedroom floor finish meets oak at the doorway midpoint and resets without a duplicate face", () => {
  const p = openings.find(({ id }) => id === "F2-D04");
  const bedroom = root.getObjectByName("F2-BED");
  const [bedroomSide, hallSide] = p.owners[0] === bedroom.name ? [0.23, 0.77] : [0.77, 0.23];
  const finishAt = (across) => {
    const hits = floorRay(...cross(p, 0.42, across), 2);
    assert.equal(hits.length, 1);
    assert.ok(Math.abs(hits[0].point.y - (upper + 0.0134)) < eps);
    return hits[0].object.material;
  };
  apply({ "F2-BED": { floor: "#346657", furniture: [] } });
  assert.equal(finishAt(bedroomSide), bedroom.material);
  assert.equal(finishAt(bedroomSide).color.getHexString(), "346657");
  assert.notEqual(finishAt(hallSide), bedroom.material);
  apply();
  assert.equal(finishAt(bedroomSide), finishAt(hallSide));
});

test("the upper stair void and the external or garage transitions stay open or at their original level", () => {
  apply();
  const v = spec.stairVoid;
  const x = v.x + v.width;
  const z = v.z + v.depth / 2;
  assert.equal(floorRay(x - 0.01, z, 2).length, 0);
  assert.ok(Math.abs(floorRay(x + 0.02, z, 2)[0].point.y - (upper + 0.0134)) < eps);
  const external = patches.find(({ id }) => id === "F1-EXT02");
  assert.ok(Math.abs(floorRay(...cross(external, 0.5, 0.5), 1)[0].point.y - 0.01) < eps);
  const [garage] = floorRay(8.4, 8.84, 1);
  assert.equal(garage.object.material.name, "Reference finish garage-tile");
  assert.ok(Math.abs(garage.point.y - (spec.garage.floorOffset + 0.0134)) < eps);
  assert.equal(floorRay(4.12, 4.3675, 2).length, 1);
  assert.ok(Math.abs(floorRay(3.537, 5.1, 1)[0].point.y - 0.0134) < eps);
  assert.ok(!patches.some(({ id }) => id === "F2-HALLPASS"));
});

test("bedroom faces keep the wall's exact material, metric UVs and paint/reset behavior", () => {
  const { root, floors } = buildHouse(spec);
  const doors = module.exports.createFlushDoors(spec, floors);
  const interior = createInteriorScene(root, floors, spec),
    finish = createReferenceSurfaces(root, spec);
  function paint(rooms = {}) {
    const design = { version: 1, rooms };
    interior.apply(design);
    doors.paint(rooms);
    finish.apply((id, surface) => !rooms[id]?.[surface]);
    root.updateMatrixWorld(true);
  }
  paint();
  let wall;
  root.traverseVisible((mesh) => {
    if (mesh.isMesh && mesh.name === "F2-BED plaster") wall = mesh.material;
  });
  assert.ok(wall?.map && wall?.normalMap);
  const paintedLayers = [];
  for (const id of ["F2-D01", "F2-D02", "F2-D04"]) {
    const panel = doors.entries.get(id).pivot.children[0];
    const frame = root.getObjectByName("FlushFrame:" + id);
    for (const body of [panel, ...frame.children]) {
      assert.ok(body.userData.doorFinishRooms.includes("F2-BED"));
      const layer = body.children[0],
        skin = layer.children[0];
      assert.equal(skin.material, wall);
      assert.equal(layer.visible, true);
      paintedLayers.push(layer);
      const positions = skin.geometry.attributes.position,
        uvs = skin.geometry.attributes.uv;
      const normal = new THREE.Vector3()
        .fromBufferAttribute(skin.geometry.attributes.normal, 0)
        .transformDirection(skin.matrixWorld);
      for (let i = 0; i < positions.count; i++) {
        const point = new THREE.Vector3()
          .fromBufferAttribute(positions, i)
          .applyMatrix4(skin.matrixWorld);
        assert.ok(Math.abs(uvs.getX(i) - (point.x * normal.z - point.z * normal.x) / 1.88) < eps);
        assert.ok(Math.abs(uvs.getY(i) - (point.y - floors[2].position.y) / 1.88) < eps);
      }
    }
  }
  paint({
    "F2-BED": { walls: "#425349", furniture: [] },
    "F2-BATH": { walls: "#ae8f85", furniture: [] },
  });
  for (const layer of paintedLayers) assert.equal(layer.visible, false);
  const panel = doors.entries.get("F2-D01").pivot.children[0];
  const { normal, color } = panel.geometry.attributes;
  const colors = new Set();
  for (let i = 0; i < normal.count; i++)
    if (Math.abs(normal.getZ(i)) > 0.5)
      colors.add(new THREE.Color().fromBufferAttribute(color, i).getHexString());
  assert.deepEqual([...colors].sort(), ["425349", "ae8f85"]);
  paint();
  for (const layer of paintedLayers) assert.equal(layer.visible, true);
  finish.dispose();
});

test("jambs and upper infill meet structural faces on one plane at ten doors, on both sides", () => {
  const { root, floors } = buildHouse(spec),
    doors = module.exports.createFlushDoors(spec, floors);
  root.updateMatrixWorld(true);
  for (const w of spec.walls)
    for (const o of w.openings ?? []) {
      const entry = doors.entries.get(o.id);
      if (!entry) continue;
      const d = entry.d,
        frame = root.getObjectByName("FlushFrame:" + d.id);
      const wall = floors[w.floor].children.filter((mesh) => mesh.userData.wallId === w.id);
      const elevations = [o.height / 2, ...(d.header > 0.001 ? [o.height - d.header / 2] : [])];
      for (const side of [1, -1])
        for (const end of [1, -1])
          for (const height of elevations) {
            for (const inset of [-0.001, 0.001]) {
              const tangent = (o.width / 2 + inset) * end;
              const x = d.cx + tangent * d.ux + 0.75 * side * d.nx;
              const z = d.cz + tangent * d.uz + 0.75 * side * d.nz;
              const y = floors[w.floor].position.y + o.sill + height;
              const direction = new THREE.Vector3(-side * d.nx, 0, -side * d.nz);
              const ray = new THREE.Raycaster(new THREE.Vector3(x, y, z), direction, 0, 1.3);
              const hit = ray.intersectObjects([...wall, ...frame.children], false)[0];
              assert.ok(hit, `${d.id}/${side}/${end}/${height}/${inset}`);
              assert.ok(Math.abs(hit.distance - (0.75 - w.t / 2)) < eps, d.id);
              assert.ok(
                hit.normal.transformDirection(hit.object.matrixWorld).dot(direction) < -0.99999,
                d.id,
              );
            }
          }
    }
});
