import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import model from "../lib/house.json" with { type: "json" };
import { buildHouse } from "../lib/model.mjs";
import { createAsBuiltBoiler } from "../app/as-built-boiler.mjs";
import { pointInPolygon } from "../lib/dimensions.mjs";
import { createFlushDoors, doorCasingOverlap, layout, planSwings } from "../app/flush-doors.ts";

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
test("all ten verified leaves keep their original apertures, handing and stop position", () => {
  const { c, floors } = setup();
  assert.deepEqual(
    [...c.entries.keys()].sort(),
    [...Object.keys(verified), model.garage.connectionOpeningId].sort(),
  );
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
    for (const mesh of frame.children.filter((m) => m.userData.kind === "flush-frame")) {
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
test("the boiler–garage leaf occupies the measured aperture and swings inside, clear of equipment", () => {
  const { c } = setup();
  const id = "F1-EXT02";
  assert.equal(model.garage.connectionOpeningId, id);
  const w = model.walls.find((w) => w.openings?.some((o) => o.id === id));
  const o = w.openings.find((o) => o.id === id);
  assert.deepEqual(o.connects, ["F1-BOILER", "F1-GARAGE"]);
  const { d, pivot } = c.entries.get(id);
  const equipment = new THREE.Box3().setFromObject(createAsBuiltBoiler(model));
  const boiler = model.rooms.find((room) => room.id === "F1-BOILER");
  near(d.width, 0.9);
  near(d.nx, 0);
  near(d.nz, -1);
  near(d.x, w.a[0] + o.start + (o.width + d.width) / 2);
  near(d.z, w.a[1] - w.t / 2);
  near(d.low, 0.022);
  assert.ok(d.high <= o.height && d.width < o.width);
  const pane = pivot.getObjectByName("PaneledDoor:" + id);
  assert.equal(pane.material.color.getHex(), 0xf3f1ec);
  c.toggle(id);
  for (let i = 0; i < 13; i++) {
    c.advance(0.04);
    pivot.updateWorldMatrix(true, true);
    assert.ok(
      !new THREE.Box3().setFromObject(pivot).intersectsBox(equipment),
      "swing meets equipment",
    );
    const a = i === 12 ? Math.PI / 2 : c.entries.get(id).angle;
    for (const distance of [0.05, 0.55, 0.85]) {
      const px = d.x + (d.ux * Math.cos(a) + d.nx * Math.sin(a)) * distance;
      const pz = d.z + (d.uz * Math.cos(a) + d.nz * Math.sin(a)) * distance;
      assert.ok(pointInPolygon([px, pz], boiler.polygon), "swing must stay inside boiler");
    }
  }
  near(c.entries.get(id).angle, Math.PI / 2);
  const camera = new THREE.PerspectiveCamera();
  const pick = (x, z, ground, tx, tz) => {
    camera.position.set(x, ground + 1.57, z);
    camera.lookAt(tx, ground + 1.57, tz);
    camera.updateMatrixWorld(true);
    return c.target(camera, 0, 0);
  };
  assert.equal(pick(d.x - 0.5, d.z - 0.45, 0, d.x, d.z - 0.45), id);
  assert.equal(pick(d.cx - 0.12, d.z + 1.05, model.garage.floorOffset, d.x, d.z - 0.4), id);
  c.toggle(id);
  c.advance(1);
  near(c.entries.get(id).angle, 0);
  assert.equal(pick(d.cx, d.z - 1.0, 0, d.cx, d.z), id);
  assert.equal(pick(d.cx, d.z + 1.15, model.garage.floorOffset, d.cx, d.z), id);
  assert.ok(c.blocks(d.cx, d.z, 0, 0.18));
  c.setShown(false);
  assert.equal(pick(d.cx, d.z + 1.15, model.garage.floorOffset, d.cx, d.z), undefined);
  assert.ok(!c.blocks(d.cx, d.z, 0, 0.18));
  c.setShown(true);
  assert.ok(c.blocks(d.cx, d.z, 0, 0.18));
  assert.equal(c.entries.has("F1-ENTRY"), false);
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

test("both door faces have shallow rectangular panels with a shorter lower field and a longer upper field", () => {
  const { c } = setup();
  for (const { d, pivot, frame, frameBounds } of c.entries.values()) {
    const panel = pivot.getObjectByName("PaneledDoor:" + d.id);
    assert.ok(panel, d.id);
    assert.equal(panel.material.color.getHex(), 0xf3f1ec);
    assert.ok(panel.material.roughness >= 0.75);
    panel.geometry.computeBoundingBox();
    const bound = panel.geometry.boundingBox;
    assert.ok(Math.abs(bound.max.x - d.width) < 1e-6);
    assert.ok(Math.abs(bound.max.z - bound.min.z - 0.04) < 1e-6);
    const probe = new THREE.Mesh(panel.geometry, panel.material);
    const measured = [];
    for (const side of [-1, 1]) {
      const hits = [];
      const ray = new THREE.Raycaster();
      for (let j = 0; j < 200; j++) {
        const y = ((j + 0.5) * (d.high - d.low)) / 200;
        ray.set(new THREE.Vector3(d.width / 2, y, side), new THREE.Vector3(0, 0, -side));
        const hit = ray.intersectObject(probe)[0];
        assert.ok(hit, d.id);
        const outer = side > 0 ? bound.max.z : bound.min.z;
        if (Math.abs(hit.point.z - outer) > 0.003) hits.push(j);
      }
      const breaks = hits.filter((j, i) => i === 0 || j !== hits[i - 1] + 1);
      assert.equal(breaks.length, 2);
      const n = hits.indexOf(breaks[1]);
      assert.ok(hits.length - n > 1.65 * n, "upper panel should be longer");
      measured.push(hits);
    }
    assert.deepEqual(measured[0], measured[1]);
    const handles = pivot.children.filter((m) => m.name.startsWith("DoorHandleLever:"));
    assert.equal(handles.length, 2);
    assert.ok(
      handles.every((m) => m.material.color.getHex() === 0xd5d9dc && m.material.metalness > 0.38),
    );
    const trims = frame.children.filter((m) => m.userData.kind === "door-casing");
    assert.equal(trims.length, d.id === "F2-D01" ? 1 : 2);
    assert.equal(
      frameBounds.length,
      frame.children.length - trims.length - (d.id === "F2-D01" ? 3 : 0),
      "casing must not reduce the walkable opening",
    );
    const wall = model.walls.find((w) => w.openings?.some((o) => o.id === d.id));
    const opening = wall.openings.find((o) => o.id === d.id);
    for (const trim of trims) {
      assert.equal(trim.material.color.getHex(), 0xf3f1ec);
      const p = trim.geometry.getAttribute("position");
      const across = Array.from(
        { length: p.count },
        (_, i) => (p.getX(i) - d.cx) * d.ux + (p.getZ(i) - d.cz) * d.uz,
      );
      const overhang = opening.width / 2 + doorCasingOverlap;
      assert.ok(Math.abs(Math.max(...across) - overhang) < 1e-6);
      assert.ok(Math.abs(Math.min(...across) + overhang) < 1e-6);
    }
  }
});

test("wall edits tint only the plaster infill; white enamel and satin hardware stay unchanged", () => {
  const { c } = setup(),
    e = c.entries.get("F2-D05");
  const infill = e.frame.getObjectByName("DoorWallInfill:" + e.d.id);
  const paintable = { "F2-SHOWER": { walls: "#102030" }, "F2-HALL": { walls: "#abcdef" } };
  c.paint(paintable);
  const colors = infill.geometry.attributes.color;
  const seen = new Set();
  for (let i = 0; i < colors.count; i++)
    seen.add(new THREE.Color().fromBufferAttribute(colors, i).getHexString());
  assert.ok(seen.has("102030") && seen.has("abcdef"));
  const finish = [...e.pivot.children, ...e.frame.children].filter((m) => m !== infill);
  assert.ok(finish.every(({ geometry }) => !geometry.attributes.color));
  assert.equal(e.pivot.children[0].material.color.getHex(), 0xf3f1ec);
  assert.equal(e.frame.getObjectByName("DoorCasing:" + e.d.id).material.color.getHex(), 0xf3f1ec);
  c.paint({});
  assert.equal(infill.geometry.attributes.color, undefined);
  assert.equal(infill.material.color.getHex(), 0xe4dbce);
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
