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
  assert.ok(tread.material.map && tread.material.normalMap);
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
