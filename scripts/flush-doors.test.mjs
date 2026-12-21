import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import model from "../lib/house.json" with { type: "json" };
import { buildHouse } from "../lib/model.mjs";
import { createFlushDoors, layout, planSwings } from "../app/flush-doors.ts";

// Independent transcription from sheets 10/11: [hinge, axis, reverse, leaf width].
const verified = {
  "F1-D01": ["end", "-X", false, 0.8],
  "F1-D02": ["start", "+X", true, 0.8],
  "F1-D03": ["start", "-X", true, 0.6],
  "F1-D04": ["start", "-X", true, 0.8],
  "F2-D01": ["end", "+Z", true, 0.8],
  "F2-D02": ["end", "+X", false, 0.8],
  "F2-D03": ["end", "-X", true, 0.8],
  "F2-D04": ["end", "+X", true, 0.8],
  "F2-D05": ["end", "-X", false, 0.8],
  "F2-D06": ["end", "+Z", true, 0.8],
};
const near = (x, y) => assert.ok(Math.abs(x - y) < 1e-8, x + " != " + y);
function setup() {
  const { root, floors } = buildHouse(model);
  const c = createFlushDoors(model, floors);
  root.updateMatrixWorld(true);
  return { c, floors };
}
test("all ten verified leaves preserve openings and mount flush on the specified side", () => {
  const { c, floors } = setup();
  assert.deepEqual([...c.entries.keys()].sort(), Object.keys(verified).sort());
  for (const [id, [hinge, toward, reverse, width]] of Object.entries(verified)) {
    const w = model.walls.find((w) => w.openings?.some((o) => o.id === id)),
      o = w.openings.find((o) => o.id === id);
    const binding = planSwings[id],
      { d, pivot } = c.entries.get(id);
    assert.deepEqual(
      [binding.hinge, binding.toward, !!binding.reverse, binding.leafWidth ?? 0.8],
      verified[id],
    );
    const [sx, sz] = { "+X": [1, 0], "-X": [-1, 0], "+Z": [0, 1], "-Z": [0, -1] }[toward];
    near(d.nx, sx);
    near(d.nz, sz);
    near(d.width, width);
    const at = (d.x - d.cx) * d.ux + (d.z - d.cz) * d.uz;
    near(at, -width / 2);
    const normal = (d.x - d.cx) * d.nx + (d.z - d.cz) * d.nz;
    near(normal, reverse ? 0.04 - w.t / 2 : w.t / 2);
    assert.ok(d.high - d.low <= 2 + 0.00000001 && d.high < o.sill + o.height);
    const frame = floors[w.floor].getObjectByName("FlushFrame:" + id);
    for (const mesh of frame.children) {
      const extents = mesh.geometry.parameters;
      assert.ok(Math.abs(mesh.position.x) + extents.width / 2 <= o.width / 2 + 1e-8);
      assert.ok(mesh.position.y + extents.height / 2 <= o.height + 1e-8);
      near(extents.depth, w.t);
    }
    const before = pivot.rotation.y;
    c.toggle(id);
    c.advance(1);
    const cross = d.ux * d.nz - d.uz * d.nx;
    near(Math.sin(pivot.rotation.y - before), -cross);
    c.toggle(id);
    c.advance(1);
    near(Math.cos(pivot.rotation.y - before), 1);
  }
  assert.throws(() =>
    layout(
      model.walls.find((w) => w.id === "F2-W12"),
      model.walls.find((w) => w.id === "F2-W12").openings[0],
      { hinge: "start", toward: "+Z" },
    ),
  );
  assert.equal(c.entries.has("F2-HALLPASS"), false);
});
test("standing player blocks sweep, halfway collisions follow leaf, and toggle reverses without snapping", () => {
  const { c, floors } = setup(),
    e = c.entries.get("F2-D05"),
    d = e.d,
    y = floors[2].position.y;
  const x = d.x + (d.ux * d.width) / 2,
    z = d.z + (d.uz * d.width) / 2;
  assert.ok(c.blocks(x, z, y, 0.18));
  assert.equal(c.blocks(x, z, -3, 0.18), false);
  c.toggle(d.id);
  const player = new THREE.Vector3(d.x - 0.45, y + 1.57, d.z - 0.45);
  c.advance(1, player);
  assert.ok(e.angle > 0 && e.angle < Math.PI / 2);
  const a = e.angle;
  c.advance(1, player);
  near(a, e.angle);
  c.advance(1);
  near(e.angle, Math.PI / 2);
  assert.equal(c.blocks(x, z, y, 0.18), false);
  assert.ok(c.blocks(d.x + d.nx * 0.45, d.z + d.nz * 0.45, y, 0.18));
  c.toggle(d.id);
  c.advance(0.09);
  const halfway = e.angle;
  c.toggle(d.id);
  near(e.angle, halfway);
  c.advance(1);
  near(e.angle, Math.PI / 2);
  c.toggle(d.id);
  c.advance(1);
  near(e.angle, 0);
  assert.ok(c.blocks(x, z, y, 0.18));
});
test("both sides can pick the panel in reach; opaque walls and distance prevent selection", () => {
  const { c, floors } = setup(),
    d = c.entries.get("F2-D06").d,
    y = floors[2].position.y + 1.55;
  const camera = new THREE.PerspectiveCamera(60, 1, 0.05, 30);
  const at = new THREE.Vector3(d.x + (d.ux * d.width) / 2, y, d.z + (d.uz * d.width) / 2);
  function pick(offset) {
    camera.position.set(at.x + d.nx * offset, y, at.z + d.nz * offset);
    camera.lookAt(at);
    camera.updateMatrixWorld();
    return c.target(camera, 0, 0);
  }
  assert.equal(pick(-0.61), d.id);
  assert.equal(pick(0.61), d.id);
  assert.equal(pick(3.5), undefined);
  // From the flank of F2-W14 the ray intersects the adjacent jamb before reaching the panel.
  camera.position.set(d.x + 0.7, y, d.z - 0.01);
  camera.lookAt(at);
  camera.updateMatrixWorld();
  assert.notEqual(c.target(camera, 0, 0), d.id);
});

test("each painted side follows the adjoining room and returns to matte plaster on reset", () => {
  const { c } = setup(),
    e = c.entries.get("F2-D05");
  const panel = e.pivot.children[0];
  c.paint({ "F2-SHOWER": { walls: "#102030" }, "F2-HALL": { walls: "#abcdef" } });
  const normals = panel.geometry.attributes.normal,
    colors = panel.geometry.attributes.color;
  const seen = new Set();
  for (let i = 0; i < normals.count; i++) {
    if (Math.abs(normals.getZ(i)) > 0.5)
      seen.add(new THREE.Color().fromBufferAttribute(colors, i).getHexString());
  }
  assert.deepEqual([...seen].sort(), ["102030", "abcdef"]);
  c.paint({});
  assert.equal(panel.geometry.attributes.color, undefined);
  assert.equal(panel.material.color.getHex(), 0xe4dbce);
});

test("actual walker stops at a closed upstairs leaf, crosses its open threshold, and the same measured path is blocked after closing", async () => {
  const { createWalkthrough } = await import("../app/walkthrough.ts");
  globalThis.window = new EventTarget();
  globalThis.document = new EventTarget();
  const canvas = new EventTarget();
  canvas.style = {};
  const { root, floors } = buildHouse(model),
    c = createFlushDoors(model, floors);
  const camera = new THREE.PerspectiveCamera(),
    walk = createWalkthrough({ camera, canvas, root, doorBlocks: c.blocks });
  try {
    walk.setActive(true);
    const start = [4.12, 6.04],
      dest = 7.6;
    let now = 100;
    const go = (n) => {
      walk.setMove(1, 0);
      for (let i = 0; i < n; i++) walk.update((now += 1000 / 60));
      walk.setMove(0, 0);
    };
    const position = () => {
      assert.equal(walk.place(...start, 2), true);
      walk.lookToward(4.12, camera.position.y, dest);
    };
    position();
    go(65);
    assert.ok(camera.position.z < 6.6 && camera.position.z > 6.3);
    c.toggle("F2-D06");
    c.advance(1);
    go(55);
    assert.ok(camera.position.z > 7.23);
    position();
    c.toggle("F2-D06");
    c.advance(1);
    go(70);
    assert.ok(camera.position.z < 6.6 && camera.position.z > 6.3);
  } finally {
    walk.dispose();
    delete globalThis.window;
    delete globalThis.document;
  }
});

test("the door display layer hides both parts, pauses animations, and restores the exact state when safe", () => {
  const { c, floors } = setup(),
    id = "F2-D06",
    door = c.entries.get(id),
    { d } = door;
  const second = c.entries.get("F2-D04");
  const player = { x: d.cx, z: d.z, ground: floors[2].position.y, radius: 0.18, height: 1.64 };
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(d.cx, player.ground + 1.57, d.cz - 0.65);
  camera.lookAt(d.cx, camera.position.y, d.cz);
  assert.equal(c.target(camera, 0, 0), id);
  assert.equal(c.blocks(player.x, player.z, player.ground, player.radius), true);
  assert.equal(c.setShown(false), true);
  assert.equal(c.setShown(false), false);
  assert.ok([...c.entries.values()].every((e) => !e.pivot.visible && !e.frame.visible));
  assert.equal(c.target(camera, 0, 0), undefined);
  assert.equal(c.blocks(player.x, player.z, player.ground, player.radius), false);
  c.toggle(id);
  assert.equal(door.target, 0);
  c.setShown(true, player);
  assert.ok(!door.pivot.visible && !door.frame.visible);
  assert.ok(second.pivot.visible && second.frame.visible);
  assert.equal(c.blocks(player.x, player.z, player.ground, player.radius), false);
  c.setShown(true, { ...player, z: player.z - 0.55 });
  assert.ok(door.pivot.visible && door.frame.visible);
  assert.equal(c.blocks(player.x, player.z, player.ground, player.radius), true);
  c.toggle(id);
  c.advance(0.09);
  const mid = door.angle;
  c.setShown(false);
  assert.equal(c.advance(1), false);
  near(door.angle, mid);
  near(door.target, Math.PI / 2);
  c.setShown(true);
  near(door.angle, mid);
  c.advance(1);
  near(door.angle, Math.PI / 2);
});

test("hidden infill stops blocking the walker and does not reappear inside their body", async () => {
  const { createWalkthrough } = await import("../app/walkthrough.ts");
  globalThis.window = new EventTarget();
  globalThis.document = new EventTarget();
  const canvas = new EventTarget();
  canvas.style = {};
  const { root, floors } = buildHouse(model),
    c = createFlushDoors(model, floors);
  const camera = new THREE.PerspectiveCamera(),
    walk = createWalkthrough({ camera, canvas, root, doorBlocks: c.blocks });
  const door = c.entries.get("F2-D06");
  const x = 3.866;
  let now = 100;
  const go = (n) => {
    walk.setMove(1, 0);
    for (let i = 0; i < n; i++) walk.update((now += 1000 / 60));
    walk.setMove(0, 0);
  };
  try {
    walk.setActive(true);
    c.toggle(door.d.id);
    c.advance(1);
    assert.ok(walk.place(x, 6.12, 2));
    walk.lookToward(x, camera.position.y, 7.4);
    go(40);
    assert.ok(camera.position.z < 6.57, "visible jamb should block the walker");
    c.setShown(false);
    go(12);
    assert.ok(
      camera.position.z > 6.7 && camera.position.z < 6.85,
      "must walk into the now-empty doorway",
    );
    c.setShown(true, walk.player());
    assert.equal(door.frame.visible, false, "frame must not appear through the player");
    go(33);
    assert.ok(camera.position.z > 7.2);
    c.setShown(true, walk.player());
    assert.equal(door.frame.visible, true);
    near(door.angle, Math.PI / 2);
  } finally {
    walk.dispose();
    delete globalThis.window;
    delete globalThis.document;
  }
});
