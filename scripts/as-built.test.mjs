import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as THREE from "three";
import {
  addAsBuiltElectrical,
  batchElectrical,
  electricalLayerVisible,
  observedElectrical,
} from "../app/as-built-electrical.mjs";
import { createAsBuiltBoiler } from "../app/as-built-boiler.mjs";
import { stairLightAnchors } from "../app/as-built-stair-lights.mjs";
import { applyAsBuiltWindows } from "../app/as-built-windows.mjs";
import { buildHouse } from "../lib/model.mjs";
import { mergedElectrical } from "../app/unified-electrical.mjs";

const spec = JSON.parse(readFileSync(new URL("../lib/house.json", import.meta.url)));

test("observed counts never overwrite the project, even when they differ", () => {
  const snapshot = structuredClone(spec.electrical);
  const groups = observedElectrical(spec);
  assert.equal(new Set(groups.map((item) => item.id)).size, groups.length);
  assert.equal(snapshot.items.length, 73);
  assert.equal(
    snapshot.items.reduce((sum, item) => sum + item.modules.length, 0),
    178,
  );
  const tv = groups.find(({ plannedId }) => plannedId === "EL-F1-LIV-TV-HIGH");
  assert.equal(tv?.count, 4);
  assert.equal(tv?.placement, "project-reference");
  assert.equal(tv?.comparison, "confirmed-zone");
  const bedside = groups.find(({ plannedId }) => plannedId === "EL-F2-BED-BEDSIDE-LEFT");
  assert.equal(bedside?.count, 4);
  assert.equal(bedside?.comparison, "visible-count-differs");
  assert.equal(snapshot.items.find(({ id }) => id === bedside.plannedId).modules.length, 5);
  assert.deepEqual(spec.electrical, snapshot);
  const { root, floors } = buildHouse(spec);
  addAsBuiltElectrical(spec, floors);
  root.updateMatrixWorld(true);
  for (const observation of groups) {
    const { id, count } = observation;
    assert.equal(root.getObjectByName(id).children.length, count * 2);
  }
});

test("viewer electrical batches preserve visible triangles, materials and both floor transforms", () => {
  const { root, floors } = buildHouse(spec);
  const observations = addAsBuiltElectrical(spec, floors);
  const replaced = new Set(observations.map((item) => item.plannedId));
  function snapshot() {
    const data = new Map();
    let meshes = 0;
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      const { kind, roomId, floor, electricalId } = o.userData;
      if (!o.isMesh || !electricalLayerVisible(kind, true, replaced.has(electricalId))) return;
      meshes++;
      const key = [kind, roomId, floor, o.material.uuid, o.castShadow, o.receiveShadow].join("/");
      if (!data.has(key)) data.set(key, []);
      const { index, attributes } = o.geometry;
      for (let i = 0; i < index.count; i++) {
        const vertex = new THREE.Vector3().fromBufferAttribute(attributes.position, index.getX(i));
        data.get(key).push(vertex.applyMatrix4(o.matrixWorld));
      }
    });
    return { meshes, data };
  }
  const before = snapshot();
  batchElectrical(floors, observations);
  floors[2].position.y += 4.8;
  const after = snapshot();
  assert.ok(after.meshes < before.meshes / 4);
  assert.equal(after.data.size, before.data.size);
  for (const [key, vertices] of before.data) {
    const current = after.data.get(key);
    assert.equal(current.length, vertices.length);
    for (const [i, v] of vertices.entries()) {
      if (key.split("/")[2] === "2") v.y += 4.8;
      assert.ok(v.distanceTo(current[i]) < 0.000002, key);
    }
  }
});

test("one electrical switch controls actual boxes and unsuperseded design groups, not retired stair leads", () => {
  for (const enabled of [true, false]) {
    assert.equal(electricalLayerVisible("electrical", enabled, false), enabled);
    assert.equal(electricalLayerVisible("electrical", enabled, true), false);
    assert.equal(electricalLayerVisible("observed-electrical", enabled), enabled);
    assert.equal(electricalLayerVisible("observed-stair-lead", enabled), undefined);
    assert.equal(electricalLayerVisible("window", enabled), undefined);
  }
});

test("merged electrical layer keeps one current version of every project group", () => {
  const planned = structuredClone(spec.electrical.items);
  const merged = mergedElectrical(spec);
  assert.equal(merged.length, planned.length);
  assert.equal(new Set(merged.map((group) => group.plannedId)).size, planned.length);
  assert.deepEqual(planned, spec.electrical.items);
  for (const [id, wall, opening, count] of [
    ["EL-F1-SW-ENTRY", "F1-W06", "F1-ENTRY", 2],
    ["EL-F1-SW-MASTER", "F1-W06", "F1-ENTRY", 1],
    ["EL-F2-ROOM-04", "F2-W04", "F2-WIN05", 2],
  ]) {
    const group = merged.find(({ plannedId }) => plannedId === id);
    assert.equal(group.id, "OBS-" + id);
    assert.equal(group.provenance, "owner");
    assert.equal(group.placement, "opening-relative");
    assert.equal(group.kind, "switch");
    assert.equal(group.count, count);
    assert.equal(group.wallId, wall);
    assert.ok(group.mount.wall.openings.some(({ id }) => id === opening));
    assert.deepEqual(group.sourcePlacement, planned.find((item) => item.id === id).sourcePlacement);
  }
  for (const id of ["EL-F2-SW-ROOM", "EL-F2-SW-HALL", "EL-F1-HALL-01", "EL-F1-SW-ARCH"])
    assert.equal(merged.find(({ plannedId }) => plannedId === id).provenance, "plan");
});

test("observed boiler equipment fits the wall section without reaching doors or window", () => {
  const boiler = createAsBuiltBoiler(spec);
  assert.ok(boiler.children.length > 10);
  const box = new THREE.Box3().setFromObject(boiler);
  const wall = spec.walls.find(({ id }) => id === "F1-W03");
  const room = spec.rooms.find(({ id }) => id === "F1-BOILER");
  const window = wall.openings.find(({ id }) => id === "F1-WIN05");
  const roomFace = wall.a[0] - wall.t / 2;
  assert.ok(box.min.x > roomFace - 0.31 && box.max.x < roomFace);
  assert.ok(box.min.z > wall.a[1] + window.start + window.width);
  assert.ok(box.max.z < Math.max(...room.polygon.map(([, z]) => z)));
  assert.ok(box.min.y >= 0 && box.max.y < spec.parameters.groundHeight);
  assert.ok(boiler.children.every(({ userData }) => userData.kind === "observed-equipment"));
});

test("visual window refinements preserve the glazing and wall meshes and keep full frames in the openings", () => {
  const model = buildHouse(spec);
  model.root.updateMatrixWorld(true);
  const original = new Map();
  model.root.traverse((mesh) => {
    if (mesh.isMesh && (mesh.userData.kind === "wall" || mesh.userData.openingId === mesh.name))
      original.set(mesh.name, [mesh.geometry, mesh.material, mesh.matrixWorld.clone()]);
  });
  const window = model.root.getObjectByName("F1-WIN01");
  const pane = new THREE.Box3().setFromObject(window);
  applyAsBuiltWindows(model.root, spec);
  assert.ok(model.root.getObjectByName("F1-WIN01-as-built-mullion-0"));
  assert.ok(model.root.getObjectByName("F1-WIN01-as-built-rail-0-0"));
  assert.ok(!model.root.getObjectByName("F2-WIN05-mullion-0"));
  assert.ok(!model.root.getObjectByName("F2-WIN07-mullion-0"));
  assert.ok(model.root.getObjectByName("F2-WIN03-as-built-rail-0-0"));
  assert.ok(model.root.getObjectByName("F2-WIN03-as-built-rail-1-0"));
  const stairGlazing = model.root.getObjectByName("F2-WIN04");
  const rails = stairGlazing.parent.children.filter((part) =>
    /^F2-WIN04-(mullion|frame)-/.test(part.name),
  );
  assert.equal(rails.length, 5);
  const outsideStair = model.materials.frame.color;
  const insideStair = new THREE.Color(0xf0eee8);
  for (const frame of rails) {
    assert.ok(frame.userData.asBuiltWindow);
    const { position, color } = frame.geometry.attributes;
    const edge = frame.geometry.parameters.width / 2;
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i);
      if (Math.abs(x - edge) <= 1e-6) {
        assert.ok(Math.abs(color.getX(i) - insideStair.r) < 1e-6);
        assert.ok(Math.abs(color.getY(i) - insideStair.g) < 1e-6);
        assert.ok(Math.abs(color.getZ(i) - insideStair.b) < 1e-6);
      }
      if (x <= 1e-6) {
        assert.ok(Math.abs(color.getX(i) - outsideStair.r) < 1e-6);
        assert.ok(Math.abs(color.getY(i) - outsideStair.g) < 1e-6);
        assert.ok(Math.abs(color.getZ(i) - outsideStair.b) < 1e-6);
      }
    }
  }
  for (const [id, [geometry, material, matrix]] of original) {
    const instance = model.root.getObjectByName(id);
    assert.equal(instance.geometry, geometry, id);
    assert.equal(instance.material, material, id);
    assert.ok(instance.matrixWorld.equals(matrix), id);
  }
  model.root.traverse((mesh) => {
    if (!mesh.name.startsWith("F1-WIN01-as-built-")) return;
    const frame = new THREE.Box3().setFromObject(mesh);
    assert.ok(frame.min.x >= pane.min.x && frame.max.x <= pane.max.x);
    assert.ok(frame.min.y >= pane.min.y && frame.max.y <= pane.max.y);
  });
  const jamb = model.root.children[0].children.find(
    (part) => part.name.startsWith("F1-WIN01-mullion-") && part.userData.asBuiltWindow,
  );
  const colors = jamb.geometry.getAttribute("color");
  const positions = jamb.geometry.getAttribute("position");
  const outside = model.materials.frame.color;
  const inside = new THREE.Color(0xf0eee8);
  for (let i = 0; i < positions.count; i++) {
    const z = positions.getZ(i);
    const observed = colors.getX(i);
    if (z < -0.049) assert.ok(Math.abs(observed - outside.r) < 1e-6);
    if (z > 0.049) assert.ok(Math.abs(observed - inside.r) < 1e-6);
  }
});

test("historic stair-light rough-ins retain their measured anchors without exposed wire meshes", () => {
  const anchors = stairLightAnchors(spec);
  assert.deepEqual(
    anchors.map(({ riser }) => riser),
    [3, 4, 5, 6, 7, 8, 9, 11, 14, 15, 16, 17, 18, 19, 20, 21],
  );
  const { root } = buildHouse(spec);
  for (const { riser, flight, x, y, z } of anchors) {
    const tread =
      riser === 11
        ? root.getObjectByName("STAIR-LANDING")
        : riser === 21
          ? root.getObjectByName("F2-SLAB")
          : root.getObjectByName("STAIR-" + String(riser).padStart(2, "0"));
    const bounds = new THREE.Box3().setFromObject(tread);
    assert.ok(Math.abs(y - bounds.max.y) < 0.00001);
    if (riser !== 21) {
      assert.ok(Math.abs(x - (flight === "lower" ? bounds.max.x : bounds.min.x)) < 0.00001);
      if (riser !== 11)
        assert.ok(Math.abs(z - (flight === "lower" ? bounds.min.z : bounds.max.z)) < 0.00001);
    }
  }
});
