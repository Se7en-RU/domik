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
    export {bathroomDetails} from "./app/bathroom-details";
    export { stairChandelier } from "./app/stair-chandelier";
    export { installWallHungToilets } from "./app/bathroom-fixtures";
    export { createFlushDoors } from "./app/flush-doors";
    export { roomWallFaces } from "./lib/dimensions.mjs";
    export {bathDesign,fitUpstairsBath} from "./app/bathroom-fitout";
    export {detailLivingKitchenFurniture} from "./app/furniture-detail";
    export { buildHouse,upperHeightAt } from "./lib/model.mjs";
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
    assert.ok(
      Math.min(tile.min.x - minX, maxX - tile.max.x) < 0.001,
      "no slot beside the service chase",
    );
    const doors = group.children.filter((part) =>
      part.userData.fixturePart.startsWith("cabinet-door-"),
    );
    assert.equal(doors.length, 2);
    for (const door of doors) assert.ok(new THREE.Box3().setFromObject(door).min.y > button.max.y);
    const chase = group.getObjectByName(item.id + ":service-chase");
    const pos = chase.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const p = new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(chase.matrixWorld);
      if (p.y > floor + 0.01) {
        const roof =
          group.userData.floor === 1
            ? spec.parameters.groundHeight
            : module.exports.upperHeightAt(p.x, p.z, spec.parameters);
        assert.ok(Math.abs(p.y - floor - roof) < 1e-5);
      }
    }
    const back = faces.find((f) => f.roomId === item.roomId && f.normal[1] > 0.99);
    for (const o of back.openings) {
      const doorStart = back.a[0] + o.start,
        doorEnd = doorStart + o.width;
      assert.ok(
        all.max.x <= doorStart + (o.id === "F2-D01" ? 0.00701 : -0.079) ||
          all.min.x >= doorEnd + 0.079,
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
    "fresh source model still has original geometry",
  );
  const entry = readFileSync(new URL("../app/scene.tsx", import.meta.url), "utf8");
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
  assert.equal(casings.length, 1);
  const reveals = door.frame.children.filter((m) => m.name === "TileReveal:F2-D01");
  assert.equal(reveals.length, 3);
  assert.ok(reveals.every((m) => m.material.map && m.material.normalMap));
  const edge = Math.min(...reveals.map((m) => new THREE.Box3().setFromObject(m).max.x));
  assert.ok(Math.abs(edge - chase.max.x) < 0.001);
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

test("upstairs bath keeps the window clear, floats the vanity and directs three heads at the basin", () => {
  const { bathDesign, fitUpstairsBath, detailLivingKitchenFurniture } = module.exports;
  const design = bathDesign(spec);
  assert.deepEqual(
    spec.electrical.items.filter((i) => !design.electrical.items.includes(i)).map((i) => i.id),
    ["EL-F2-BATH-01", "EL-F2-BATH-02"],
  );
  const { root, floors } = buildHouse(design);
  detailLivingKitchenFurniture(root);
  const { lights, group } = fitUpstairsBath(floors[2], design);
  root.updateMatrixWorld(true);
  const bounds = (o) => new THREE.Box3().setFromObject(o);
  const level = floors[2].position.y;
  const vanity = bounds(root.getObjectByName("F2-FUR-BATH-VANITY"));
  for (const item of design.furniture.items.filter((it) => it.kind === "vanity")) {
    const anchor = root.getObjectByName(item.id);
    assert.ok(
      Math.abs(bounds(anchor).min.y - floors[anchor.userData.floor].position.y - 0.285) < 1e-5,
      item.id,
    );
  }
  const rail = bounds(group.getObjectByName("F2-BATH:rail"));
  for (const x of [rail.min.x, rail.max.x]) {
    assert.equal(
      module.exports.upperHeightAt(x, rail.min.z, spec.parameters),
      spec.parameters.upperHeight,
    );
    assert.ok(Math.abs(rail.max.y - level - spec.parameters.upperHeight) < 1e-5);
  }
  assert.ok(Math.abs(root.getObjectByName("F2-FUR-BATH-TOWEL-WARMER").position.y - 0.45) < 1e-5);
  const spots = lights.children.filter((m) => m.isSpotLight);
  assert.equal(spots.length, 3);
  for (const light of spots) {
    assert.ok(vanity.containsPoint(light.target.getWorldPosition(new THREE.Vector3())));
    assert.ok(light.position.distanceTo(light.target.position) < light.distance);
  }
  const bathtub = root.getObjectByName("F2-FUR-BATH-TUB");
  const tub = bounds(bathtub);
  const shell = bathtub.children.find((m) => m.userData.concave);
  const heightAt = (x, z) =>
    new THREE.Raycaster(
      new THREE.Vector3(x, level + 1, z),
      new THREE.Vector3(0, -1, 0),
    ).intersectObject(shell)[0].point.y - level;
  assert.ok(heightAt(7.66, 7.004) < 0.21);
  assert.ok(Math.abs(heightAt(7.66, 6.65) - 0.6) < 1e-5);
  const strips = group.children.filter((m) => m.name.startsWith("F2-BATH:strip"));
  assert.equal(strips.length, 3);
  for (const strip of strips)
    assert.ok(bounds(strip).min.x > tub.max.x && bounds(strip).min.y > tub.max.y);
  const tap = bounds(group.getObjectByName("F2-BATH:spout"));
  assert.ok(tap.min.y > tub.max.y && tap.min.z > tub.min.z && tap.max.x < tub.max.x);
});

test("pendant canopy fits the flat stair ceiling and the tubes clear the stair flights", () => {
  const { root, floors } = buildHouse(spec);
  const { fixture } = module.exports.stairChandelier(spec);
  floors[2].add(fixture);
  root.updateMatrixWorld(true);
  const frame = new THREE.Box3().setFromObject(fixture);
  const level = floors[2].position.y;
  assert.ok(
    Math.abs(
      frame.max.y - level - module.exports.upperHeightAt(frame.min.x, frame.min.z, spec.parameters),
    ) < 1e-5,
  );
  const steps = [];
  root.traverse((o) => {
    if (o.isMesh && o.userData.kind === "stairs") steps.push(new THREE.Box3().setFromObject(o));
  });
  assert.ok(steps.length >= 20);
  const glass = fixture.getObjectByName("Opal tubes");
  const vertices = glass.geometry.attributes.position;
  const point = new THREE.Vector3();
  for (let i = 0; i < vertices.count; i++) {
    point.fromBufferAttribute(vertices, i).applyMatrix4(glass.matrixWorld);
    for (const step of steps) {
      if (
        point.x >= step.min.x &&
        point.x <= step.max.x &&
        point.z >= step.min.z &&
        point.z <= step.max.z
      )
        assert.ok(point.y - step.max.y > 2.1);
    }
  }
});

test("bathroom mirrors, glazed shower, stacked laundry and recessed tub lighting", () => {
  const { root, floors } = buildHouse(spec);
  const camera = new THREE.PerspectiveCamera();
  const { mirrors, groups, update } = module.exports.bathroomDetails(root, floors, spec, camera);
  root.updateMatrixWorld(true);
  assert.equal(mirrors.length, 3);
  for (const m of mirrors) {
    const pos = m.getWorldPosition(new THREE.Vector3());
    const anchor = root.getObjectByName(m.userData.furnitureId);
    assert.equal(m.geometry.type, "CircleGeometry");
    assert.ok(
      Math.abs(
        pos.y -
          floors[m.userData.floor].position.y -
          (m.userData.roomId === "F2-BATH" ? 1.5 : 1.56),
      ) < 0.001,
    );
    assert.ok(
      Math.abs(anchor.rotation.y ? pos.z - anchor.position.z : pos.x - anchor.position.x) < 0.001,
    );
  }
  update(false);
  assert.ok(mirrors.every((m) => !m.visible));
  const parts = (id) => groups.find((g) => g.name.startsWith(id + " ·")).children;
  const laundry = parts("F2-FUR-LAUNDRY"),
    shower = parts("F2-FUR-SHOWER");
  assert.ok(shower.some((m) => m.material.transparent && m.material.opacity < 0.25));
  const bounds = (list) => list.reduce((b, m) => b.expandByObject(m), new THREE.Box3());
  assert.ok(
    Math.abs(
      bounds(laundry.filter((m) => m.name.endsWith("плитка"))).max.y -
        floors[2].position.y -
        spec.parameters.upperHeight,
    ) < 0.001,
  );
  const partition = bounds(laundry.filter((m) => m.name.endsWith("плитка")));
  const shelves = bounds(laundry.filter((m) => m.name.endsWith("полки")));
  const glass = bounds(shower.filter((m) => m.material.transparent));
  const drain = bounds(shower.filter((m) => m.name.endsWith("трап")));
  const near = (a, b) => assert.ok(Math.abs(a - b) < 0.0001, a + " vs " + b);
  near(partition.max.x, bounds(shower).min.x);
  near(shelves.min.x, 5.03);
  near(shelves.max.x, partition.min.x);
  near(shelves.min.z, partition.min.z);
  near(glass.min.z - 0.011, partition.min.z);
  near(glass.max.z - glass.min.z, 0.008);
  const surface = floors[2].position.y + 0.0134;
  near(drain.min.y, surface);
  near(drain.max.y, surface);
  near(glass.min.y, surface + 0.006);
  const ray = new THREE.Raycaster(
    new THREE.Vector3(6.32, surface + 0.3, 6.99),
    new THREE.Vector3(0, -1, 0),
  );
  assert.equal(ray.intersectObjects(shower).length, 0, "no raised tray");
  const strip = parts("F2-FUR-BATH-TUB").find((m) => m.material.emissiveIntensity > 1);
  assert.ok(bounds([strip]).max.y - floors[2].position.y < 0.07);
});
