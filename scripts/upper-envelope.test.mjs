import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import spec from "../lib/house.json" with { type: "json" };
import { buildHouse } from "../lib/model.mjs";
import { createUpperEnvelope } from "../app/upper-envelope.mjs";

const { root, floors } = buildHouse(spec);
const closure = createUpperEnvelope(spec, floors[2]);
floors[2].add(closure);
root.updateMatrixWorld(true);
const original = floors[2].children.filter((mesh) =>
  ["wall", "ceiling", "window", "slab"].includes(mesh.userData.kind),
);
const seals = closure.children;
const upperY = floors[2].position.y;
// The runtime intentionally excludes the patches from picking. Re-enable
// raycasts on the isolated test model solely to audit its visual cover.
for (const mesh of seals) mesh.raycast = THREE.Mesh.prototype.raycast;
function shoot(objects, xyz, direction, far = 20) {
  const ray = new THREE.Raycaster(
    new THREE.Vector3(...xyz),
    new THREE.Vector3(...direction).normalize(),
    0.0001,
    far,
  );
  return ray.intersectObjects(objects, false);
}

test("only previously open roof positions receive ceiling geometry", () => {
  for (const [x, z] of [
    [3.56, 6.2],
    [4.12, 6.69],
    [5.01, 6.83],
  ]) {
    assert.equal(
      shoot(original, [x, upperY + 2.85, z], [0, 1, 0]).length,
      0,
      `baseline sky at ${x},${z}`,
    );
    assert.ok(shoot(seals, [x, upperY + 2.85, z], [0, 1, 0]).length, `patched roof at ${x},${z}`);
  }
  // Existing measured surfaces in all eight spaces must not gain an
  // overlapping coplanar plate. They still carry the original profile.
  for (const room of spec.rooms.filter((r) => r.floor === 2)) {
    const [x, z] = room.label;
    assert.ok(shoot(original, [x, upperY + 1.6, z], [0, 1, 0]).length, room.id);
    assert.equal(shoot(seals, [x, upperY + 1.6, z], [0, 1, 0]).length, 0, room.id);
  }
  assert.equal(closure.visible, false);
});

test("roof cannot be seen through the high face above D06 or beside the shower", () => {
  for (const [from, to] of [
    [
      [4.25, 4.82, 5.7],
      [4.25, 6.14, 6.72],
    ],
    [
      [4.55, 4.82, 5.7],
      [4.55, 6.06, 6.72],
    ],
    [
      [5.6, 4.82, 7.02],
      [5.03, 6.02, 7.02],
    ],
  ]) {
    const vector = to.map((v, i) => v - from[i]);
    assert.equal(shoot(original, from, vector).length, 0);
    assert.ok(shoot(seals, from, vector).length);
  }
});

test("all 14 upper doors, windows and passages remain open; the stairwell stays open below", () => {
  let count = 0;
  for (const w of spec.walls.filter((w) => w.floor === 2)) {
    const dx = w.b[0] - w.a[0],
      dz = w.b[1] - w.a[1],
      length = Math.hypot(dx, dz);
    for (const o of w.openings ?? []) {
      count++;
      const nx = -dz / length,
        nz = dx / length;
      const t = o.start + o.width * 0.32;
      for (const sign of [-1, 1]) {
        const probe = [
          w.a[0] + (t * dx) / length + sign * 0.5 * nx,
          upperY + o.sill + 0.52 * o.height,
          w.a[1] + (t * dz) / length + sign * 0.5 * nz,
        ];
        assert.equal(shoot(seals, probe, [-sign * nx, 0, -sign * nz], 1).length, 0, o.id);
        const old = shoot(original, probe, [-sign * nx, 0, -sign * nz], 1);
        assert.ok(
          old.every((hit) => hit.object.userData.openingId === o.id),
          o.id,
        );
        assert.equal(old.length > 0, o.kind === "window", o.id);
      }
    }
  }
  assert.equal(count, 14);
  assert.equal(
    shoot([...original, ...seals], [1.9, upperY + 0.01, 5.5], [0, -1, 0], 0.4).length,
    0,
  );
});
