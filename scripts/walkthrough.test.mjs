import test from "node:test";
import assert from "node:assert/strict";
import originalSpec from "../lib/house.json" with { type: "json" };
import * as THREE from "three";
import { buildHouse } from "../lib/model.mjs";
import { stairLayout } from "../lib/layout.mjs";
import { createWalkthrough } from "../app/walkthrough.ts";
import {
  WALK_EYE_HEIGHT,
  WALK_QUICK_SPEED,
  WALK_SPEED,
  walkVerticalFov,
} from "../app/walk-settings.mjs";

const angle = (v, aspect) =>
  THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(v / 2)) * aspect));
const close = (actual, expected, tolerance = 0.00001) =>
  assert.ok(Math.abs(actual - expected) < tolerance, `${actual} ≠ ${expected}`);

test("walk lens is continuous and never exceeds its horizontal and vertical bounds", () => {
  for (const [wide, horizontal, vertical] of [
    [false, 76, 76],
    [true, 90, 86],
  ]) {
    for (const aspect of [0.42, 0.55, 0.89, 0.9, 0.91, 1, 16 / 9, 21 / 9, 3.1]) {
      const field = walkVerticalFov(aspect, wide);
      assert.ok(field > 0 && field <= vertical + 0.00001);
      assert.ok(angle(field, aspect) <= horizontal + 0.00001);
      assert.ok(Math.abs(field - walkVerticalFov(aspect + 0.001, wide)) < 0.15);
    }
    close(angle(walkVerticalFov(16 / 9, wide), 16 / 9), horizontal);
  }
  for (const aspect of [0.42, 0.9, 1, 16 / 9, 21 / 9]) {
    assert.ok(walkVerticalFov(aspect, true) > walkVerticalFov(aspect));
  }
});

function withWalker(root, run, requestFrame) {
  globalThis.window = new EventTarget();
  globalThis.document = new EventTarget();
  const canvas = new EventTarget();
  canvas.style = {};
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 900 });
  canvas.setPointerCapture = () => {};
  const camera = new THREE.PerspectiveCamera();
  const walker = createWalkthrough({ camera, canvas, root, requestFrame });
  const input = (target, type, extras) =>
    target.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), extras));
  let time = 100;
  const advance = (n = 0) => {
    for (let i = 0; i <= n; i++) walker.update(time + i * (1000 / 60));
    time += (n + 1) * (1000 / 60);
  };
  walker.setActive(true);
  try {
    run(walker, camera, canvas, input, advance);
  } finally {
    walker.dispose();
    delete globalThis.window;
    delete globalThis.document;
  }
}

test("on-demand walking wakes on input, advances while held, and sleeps after release", () => {
  const { root } = buildHouse(originalSpec);
  let pending = false;
  withWalker(
    root,
    (walk, camera, canvas, input) => {
      function tick(time) {
        assert.ok(pending, "expected the next frame to be scheduled");
        pending = false;
        walk.update(time);
      }
      tick(100);
      assert.equal(pending, false);
      const start = camera.position.clone();
      input(window, "keydown", { code: "KeyW" });
      tick(10100);
      assert.ok(camera.position.equals(start), "idle time must not become a step");
      tick(10116);
      assert.ok(camera.position.distanceTo(start) > 0);
      input(window, "keyup", { code: "KeyW" });
      tick(10132);
      assert.equal(pending, false);
      const touch = (type, x, y) =>
        input(canvas, type, {
          button: 0,
          pointerType: "touch",
          pointerId: 5,
          clientX: x,
          clientY: y,
        });
      const before = camera.quaternion.clone();
      touch("pointerdown", 300, 300);
      touch("pointermove", 330, 300);
      tick(10200);
      assert.ok(!camera.quaternion.equals(before));
      touch("pointerup", 330, 300);
      tick(10216);
      assert.equal(pending, false);
      touch("pointerdown", 40, 300);
      touch("pointermove", 40, 250);
      tick(10300);
      tick(10316);
      touch("pointercancel", 40, 250);
      tick(10332);
      assert.equal(pending, false);
      walk.lookToward(0, 0, 0);
      tick(10400);
      assert.equal(pending, false);
    },
    () => {
      pending = true;
    },
  );
});

test("keyboard and touch share a natural stride, Shift is faster, and walls still block", () => {
  const root = new THREE.Group();
  function box(w, h, d, x, y, z, kind) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d));
    mesh.position.set(x, y, z);
    mesh.userData = { kind, floor: 1, roomId: "F1-HALL" };
    root.add(mesh);
  }
  box(12, 0.1, 12, 0, -0.05, 0, "room");
  box(8, 2.8, 0.15, 0, 1.4, 3, "wall");
  withWalker(root, (walk, camera, canvas, input, advance) => {
    const direction = () => {
      assert.ok(walk.place(0, 0));
      walk.lookToward(0, WALK_EYE_HEIGHT, 3);
      advance();
    };
    const key = (type, code) => input(window, type, { code });
    direction();
    key("keydown", "KeyW");
    advance(59);
    key("keyup", "KeyW");
    close(camera.position.z, WALK_SPEED);
    close(camera.position.y, WALK_EYE_HEIGHT);
    direction();
    key("keydown", "ShiftLeft");
    key("keydown", "KeyW");
    advance(59);
    key("keyup", "KeyW");
    key("keyup", "ShiftLeft");
    close(camera.position.z, WALK_QUICK_SPEED);
    direction();
    const touch = (type, emitter) =>
      input(canvas, type, {
        button: 0,
        pointerType: "touch",
        pointerId: 4,
        clientX: 72,
        clientY: emitter,
      });
    touch("pointerdown", 300);
    touch("pointermove", 250);
    advance(59);
    touch("pointerup", 250);
    advance(20);
    close(camera.position.z, WALK_SPEED);
    key("keydown", "KeyW");
    advance(90);
    key("keyup", "KeyW");
    assert.ok(camera.position.z > 2.65 && camera.position.z < 2.746);
    assert.deepEqual(camera.up.toArray(), [0, 1, 0]);
  });
});

test("measured stair still supports both flights, landing and return", () => {
  const { root } = buildHouse(originalSpec);
  const stair = stairLayout(originalSpec);
  const lowerZ = stair.lowerZ + stair.lowerWidth / 2;
  const upperZ = stair.upperZ + stair.upperWidth / 2;
  withWalker(root, (walk, camera, _canvas, _input, advance) => {
    const start = stair.entryX + 0.4,
      turn = stair.turnX - 0.5;
    assert.ok(walk.place(start, lowerZ));
    close(camera.position.x, start);
    advance();
    function go(x, z) {
      const meters = Math.hypot(x - camera.position.x, z - camera.position.z);
      walk.lookToward(x, camera.position.y, z);
      walk.setMove(1, 0);
      advance(Math.round((meters / WALK_SPEED) * 60) - 1);
      walk.setMove(0, 0);
      advance(30);
      close(camera.position.x, x, 0.07);
      close(camera.position.z, z, 0.07);
    }
    go(turn, lowerZ);
    close(camera.position.y, stair.landingLevel + WALK_EYE_HEIGHT, 0.01);
    go(turn, upperZ);
    go(start, upperZ);
    close(camera.position.y, stair.upperLevel + WALK_EYE_HEIGHT, 0.012);
    go(turn, upperZ);
    go(turn, lowerZ);
    go(start, lowerZ);
    close(camera.position.y, WALK_EYE_HEIGHT, 0.012);
  });
});
