import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";

const require = createRequire(import.meta.url),
  THREE = require("three");
const { outputFiles } = buildSync({
  stdin: {
    contents: `
  export {createGarageReference,createGarageWallFinish} from "./app/garage-reference";
  export {createReferenceSurfaces} from "./app/bedroom-surfaces";
  export {addGarageSteps} from "./app/garage-steps";
  export {garageStepLayout} from "./app/garage-step-layout.mjs";
  export {createWalkthrough} from "./app/walkthrough";
  export {createFlushDoors} from "./app/flush-doors";
  export {buildHouse} from "./lib/model.mjs";
  export {default as spec} from "./lib/house.json";`,
    resolveDir: fileURLToPath(new URL("../", import.meta.url)),
  },
  platform: "node",
  bundle: true,
  format: "cjs",
  packages: "external",
  write: false,
});
const mod = { exports: {} };
new Function("require", "module", "exports", outputFiles[0].text)(require, mod, mod.exports);
const { addGarageSteps, garageStepLayout, createWalkthrough, createFlushDoors, buildHouse, spec } =
  mod.exports;
const close = (a, b, tol = 1e-5) => assert.ok(Math.abs(a - b) < tol, `${a} vs ${b}`);

test("garage stair uses opening, grade difference and garage-side tile, not room dimensions", () => {
  const layout = garageStepLayout(spec);
  assert.equal(layout.openingId, spec.garage.connectionOpeningId);
  assert.equal(layout.risers, 2);
  close(layout.rise, 0.175);
  close(layout.width, 0.98);
  const [[xa, za], [xb, zb], , [xd, zd]] = layout.steps[0].polygon;
  close(xa, 6.695);
  close(xb, 7.675);
  close(za, 7.895);
  close(zb, za);
  close(xd, xa);
  close(zd, 8.195);
  const fresh = structuredClone(spec);
  fresh.garage.floorOffset = -0.5;
  assert.equal(garageStepLayout(fresh).risers, 3);
  assert.equal(garageStepLayout(fresh).steps.length, 2);
  fresh.garage.floorOffset = 0;
  assert.equal(garageStepLayout(fresh), null);
  const { root, floors } = buildHouse(spec);
  assert.equal(root.getObjectByName("Boiler to garage steps"), undefined);
  const group = addGarageSteps(spec, floors[1]);
  const tread = group.children.find((o) => o.userData.kind === "garage-step");
  const surfaces = mod.exports.createReferenceSurfaces(root, spec);
  surfaces.apply(() => true);
  const floor = root.getObjectByName("Reference finish layer: F1-GARAGE").children[0];
  assert.ok(tread.material.map && tread.material.normalMap);
  for (const part of group.children) assert.equal(part.material, floor.material);
  const { position, normal, uv } = tread.geometry.attributes;
  for (let i = 0; i < position.count; i++) {
    if (normal.getY(i) < 0.9) continue;
    const p = new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(tread.matrix);
    close(uv.getX(i), p.x / 1.5);
    close(uv.getY(i), p.z / 1.5);
  }
  const bounds = new THREE.Box3().setFromObject(tread);
  close(bounds.max.y, -0.164);
  close(bounds.min.y, -0.338);
  close(bounds.max.z, zd);
  close(bounds.min.z, za);
});

test("walk controller crosses open garage door on actual tread both ways; shut door blocks", () => {
  const { root, floors } = buildHouse(spec);
  addGarageSteps(spec, floors[1]);
  const doors = createFlushDoors(spec, floors);
  const id = spec.garage.connectionOpeningId;
  const e = doors.entries.get(id),
    x = e.d.cx;
  globalThis.window = new EventTarget();
  globalThis.document = new EventTarget();
  const canvas = new EventTarget();
  canvas.style = {};
  const camera = new THREE.PerspectiveCamera();
  const walk = createWalkthrough({ camera, canvas, root, doorBlocks: doors.blocks });
  const key = (type, code) =>
    window.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { code }));
  let time = 100;
  const frame = () => {
    doors.advance(1 / 60, camera.position);
    walk.update((time += 1000 / 60));
  };
  const go = (forward, count) => {
    const code = forward ? "KeyW" : "KeyS";
    key("keydown", code);
    const trace = [];
    for (let i = 0; i < count; i++) {
      frame();
      trace.push({ ...walk.player(), eye: camera.position.y });
    }
    key("keyup", code);
    return trace;
  };
  try {
    walk.setActive(true);
    assert.ok(walk.place(x, 6.52));
    walk.lookToward(x, camera.position.y, 9);
    frame();
    go(true, 60);
    assert.ok(camera.position.z > 7 && camera.position.z < e.d.z, "closed from boiler");
    // Open from the garage side, clear of the inward-swinging panel.
    assert.ok(walk.place(x, 8.74));
    walk.lookToward(x, camera.position.y, 6.55);
    frame();
    doors.toggle(id);
    for (let j = 0; j < 40; j++) frame();
    close(e.angle, Math.PI / 2);
    const up = go(true, 92),
      down = go(false, 92);
    assert.ok(down.at(-1).z > 8.6);
    assert.ok(up.at(-1).z < 6.7 && up.at(-1).z > 6.4);
    for (const trace of [down, up]) {
      assert.ok(
        trace.some((p) => Math.abs(p.ground + 0.164) < 0.002),
        "intermediate tread sampled",
      );
      for (let j = 1; j < trace.length; j++) {
        assert.ok(Math.abs(trace[j].z - trace[j - 1].z) < 0.025, "no teleport");
        assert.ok(Math.abs(trace[j].ground - trace[j - 1].ground) < 0.19, "no full floor drop");
        assert.ok(Math.abs(trace[j].eye - trace[j - 1].eye) < 0.055, "continuous eye height");
        assert.ok(Math.abs(trace[j].x - x) < 0.001);
      }
    }
    close(down.at(-1).ground, -0.338, 0.013);
    close(up.at(-1).ground, 0.012, 0.013);
    // Return to garage, close from a safe distance, and walk toward the raised threshold.
    doors.toggle(id);
    for (let j = 0; j < 40; j++) frame();
    close(e.angle, 0);
    const stop = go(true, 125).at(-1);
    assert.ok(stop.z > e.d.z && stop.z < 7.7, "closed from garage");
  } finally {
    walk.dispose();
    delete globalThis.window;
    delete globalThis.document;
  }
});

test("garage panels cover the opening from both sides and ceiling strips clear the mechanism", () => {
  const { gate, fixtures } = mod.exports.createGarageReference(spec);
  gate.updateMatrixWorld(true);
  fixtures.updateMatrixWorld(true);
  const { gateWidth, gateHeight } = spec.garage;
  for (const side of [-1, 1]) {
    for (const x of [-gateWidth / 2 + 0.03, 0.3, gateWidth / 2 - 0.03]) {
      for (const fraction of [0.1, 0.3, 0.5, 0.7, 0.9]) {
        const origin = gate.localToWorld(new THREE.Vector3(x, gateHeight * fraction, side * 0.5));
        const direction = new THREE.Vector3(0, 0, -side).applyQuaternion(gate.quaternion);
        const hit = new THREE.Raycaster(origin, direction, 0, 1).intersectObject(gate)[0];
        assert.equal(hit.object.userData.kind, "garage-gate");
        assert.equal(hit.object.material.color.getHex(), side === 1 ? 0x60666d : 0xf5f5f2);
      }
    }
  }
  const strips = fixtures.children.filter((m) => m.material?.isMeshBasicMaterial);
  const lights = fixtures.children.filter((o) => o.isRectAreaLight);
  assert.equal(lights.length, 6);
  assert.equal(strips.length, 12);
  const pitch = lights[1].position.x - lights[0].position.x;
  assert.ok(pitch > 0.8);
  for (const [i, lamp] of lights.entries()) {
    close(lamp.position.x, gate.position.x + (i - 2.5) * pitch);
    close(lamp.height, lights[0].height);
    close(lamp.position.z, lights[0].position.z);
    const parts = strips.filter((m) => m.position.x === lamp.position.x);
    assert.equal(parts.length, 2);
    for (const [j, part] of parts.entries()) {
      close(part.position.z, strips[j].position.z);
      close(part.geometry.parameters.depth, strips[j].geometry.parameters.depth);
    }
  }
  for (const strip of strips) {
    const zone = new THREE.Box3().setFromObject(strip).expandByScalar(0.04);
    zone.min.y = spec.garage.floorOffset;
    for (const mesh of gate.children) {
      if (mesh.userData.kind !== "garage-fixture") continue;
      const p = mesh.geometry.attributes.position;
      const tri = new THREE.Triangle();
      for (let i = 0; i < p.count; i += 3) {
        tri.setFromAttributeAndIndices(p, i, i + 1, i + 2);
        for (const v of [tri.a, tri.b, tri.c]) v.applyMatrix4(mesh.matrixWorld);
        assert.ok(!zone.intersectsTriangle(tri), "mount projects onto LED strip");
      }
    }
  }
});

test("finished garage returns meet the floor, ceiling grid and boiler door header", () => {
  const { root } = buildHouse(spec);
  const { fixtures } = mod.exports.createGarageReference(spec);
  const finish = mod.exports.createGarageWallFinish(spec);
  assert.equal(finish.material.color.getHex(), 0x606469);
  const probe = new THREE.Raycaster(new THREE.Vector3(8.84, 1, 8.2), new THREE.Vector3(0, -1, 0));
  assert.ok(probe.intersectObject(root.getObjectByName("F1-GARAGE"))[0]);
  fixtures.updateMatrixWorld(true);
  probe.ray.direction.y = 1;
  assert.ok(probe.intersectObject(fixtures.getObjectByName("Black micro-grid finish"))[0]);
  probe.set(new THREE.Vector3(7.2, 2.1, 8.4), new THREE.Vector3(0, 0, -1));

  const hits = [];
  THREE.Mesh.prototype.raycast.call(finish, probe, hits);
  assert.ok(hits.length);
});

test("garage heaters stand five centimetres higher without moving the office heater", () => {
  const { root } = buildHouse(spec);
  for (let i = 0; i < 2; i++) mod.exports.createGarageReference(spec, root);
  for (const id of ["F1-RAD05", "F1-RAD06"])
    close(root.getObjectByName(id).position.y, spec.garage.floorOffset + 0.15);
  close(
    root.getObjectByName("F1-RAD04").position.y,
    spec.furniture.items.find((o) => o.id === "F1-RAD04").elevation,
  );
});
