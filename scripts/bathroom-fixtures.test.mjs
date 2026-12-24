import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { buildSync } from "esbuild";

const require = createRequire(import.meta.url);
const THREE = require("three");
const { outputFiles } = buildSync({
  stdin: {
    contents: `
    export { installWallHungToilets } from "./app/bathroom-fixtures";
    export { createFlushDoors } from "./app/flush-doors";
    export { roomWallFaces } from "./lib/dimensions.mjs";
    export { buildHouse } from "./lib/model.mjs";
    export { default as spec } from "./lib/house.json";`,
    resolveDir: fileURLToPath(new URL("../", import.meta.url)),
  },
  platform: "node",
  bundle: true,
  format: "cjs",
  packages: "external",
  write: false,
});
const module = { exports: {} };
new Function("require", "module", "exports", outputFiles[0].text)(require, module, module.exports);
const { installWallHungToilets, roomWallFaces, buildHouse, spec, createFlushDoors } =
  module.exports;

test("three original WC anchors become suspended fixtures with tiled installation chases only in the viewer", () => {
  const { root } = buildHouse(spec);
  const items = spec.furniture.items.filter((it) => it.kind === "toilet");
  assert.deepEqual(items.map((it) => it.roomId).sort(), ["F1-BATH", "F2-BATH", "F2-SHOWER"]);
  const faces = roomWallFaces(spec);
  for (const item of items) assert.equal(root.getObjectByName(item.id).children.length, 4);
  installWallHungToilets(root, spec);
  root.updateMatrixWorld(true);
  for (const item of items) {
    const group = root.getObjectByName(item.id);
    assert.deepEqual([group.position.x, group.position.z], item.position);
    assert.equal(group.rotation.y, -THREE.MathUtils.degToRad(item.rotation ?? 0));
    const area = spec.rooms.find((r) => r.id === item.roomId).polygon;
    const minX = Math.min(...area.map((p) => p[0])),
      maxX = Math.max(...area.map((p) => p[0])),
      minZ = Math.min(...area.map((p) => p[1])),
      maxZ = Math.max(...area.map((p) => p[1]));
    const all = new THREE.Box3().setFromObject(group);
    assert.ok(all.min.x >= minX && all.max.x <= maxX && all.min.z >= minZ && all.max.z <= maxZ);
    assert.ok(
      all.max.z <= item.position[1] + item.size[2] / 2 + 1e-5,
      "not deeper into the room than the measured fixture",
    );
    const floor = group.getWorldPosition(new THREE.Vector3()).y;
    const partBounds = (id) =>
      new THREE.Box3().setFromObject(group.getObjectByName(item.id + ":" + id));
    const bowl = partBounds("ceramic"),
      lid = partBounds("lid"),
      tile = partBounds("service-chase"),
      button = partBounds("flush-plate");
    assert.ok(Math.abs(tile.min.z - minZ - 0.001) < 1e-5 && Math.abs(tile.min.y - floor) < 0.002);
    assert.ok(
      bowl.min.y > floor + 0.12 && bowl.min.z < tile.max.z && bowl.max.z > tile.max.z + 0.45,
    );
    assert.ok(lid.min.y > bowl.max.y && lid.max.y < floor + 0.46 && button.min.y > floor + 0.85);
    for (const part of group.children) {
      const movingWithFurniture = ["ceramic", "seat", "lid"].includes(part.userData.fixturePart);
      assert.equal(part.userData.kind, movingWithFurniture ? "furniture" : "bathroom-installation");
      assert.equal(part.userData.roomId, item.roomId);
    }
    const back = faces.find((f) => f.roomId === item.roomId && f.normal[1] > 0.99);
    for (const o of back.openings) {
      const doorStart = back.a[0] + o.start,
        doorEnd = doorStart + o.width;
      assert.ok(
        all.max.x <= doorStart - 0.079 || all.min.x >= doorEnd + 0.079,
        "doorway & casing unobstructed",
      );
    }
    for (const other of spec.furniture.items.filter(
      (it) => it.roomId === item.roomId && it.id !== item.id,
    )) {
      const otherBox = new THREE.Box3().setFromObject(root.getObjectByName(other.id));
      for (const part of group.children)
        assert.ok(
          !new THREE.Box3().setFromObject(part).intersectsBox(otherBox),
          item.id + " intersects " + other.id,
        );
    }
    const before = group.children.slice();
    installWallHungToilets(root, spec);
    assert.deepEqual(before, group.children);
  }
  const fresh = buildHouse(spec).root;
  assert.ok(
    items.every((i) => fresh.getObjectByName(i.id).children.length === 4),
    "fresh exported source model still has original geometry",
  );
  const entry = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
  assert.ok(
    entry.includes("installWallHungToilets(root, spec)"),
    "interactive scene installs the new fixtures",
  );
});

test("upstairs WC chase clears both sides of the actual F2-D01 frame and its complete inward swing", () => {
  const { root, floors } = buildHouse(spec);
  installWallHungToilets(root, spec);
  const control = createFlushDoors(spec, floors);
  const door = control.entries.get("F2-D01"),
    fixture = root.getObjectByName("F2-FUR-BATH-WC");
  const bounds = new THREE.Box3().setFromObject(fixture),
    chase = new THREE.Box3().setFromObject(fixture.getObjectByName("F2-FUR-BATH-WC:service-chase"));
  const casings = door.frame.children.filter((m) => m.userData.kind === "door-casing");
  assert.equal(casings.length, 2);
  for (const casing of casings)
    assert.ok(new THREE.Box3().setFromObject(casing).min.x - chase.max.x > 0.034);
  const check = () =>
    door.pivot.children.forEach((m) =>
      assert.ok(!new THREE.Box3().setFromObject(m).intersectsBox(bounds)),
    );
  check();
  control.toggle("F2-D01");
  for (let n = 0; n < 100; n++) {
    control.advance(0.01);
    root.updateMatrixWorld(true);
    check();
  }
  assert.ok(Math.abs(door.angle - Math.PI / 2) < 1e-6);
});
