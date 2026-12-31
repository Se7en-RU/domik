import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { batchStaticParts, forEachContact } from "../app/static-parts.ts";
import { createOcclusionField } from "../app/indirect-occlusion.ts";
import { buildHouse } from "../lib/model.mjs";
import spec from "../lib/house.json" with { type: "json" };

test("batching a rotated chair preserves individual leg shadows, layers and shared buffers", () => {
  const chair = new THREE.Group();
  chair.rotation.y = Math.PI / 5;
  chair.position.set(1, 3.25, 2);
  const wood = new THREE.MeshStandardMaterial();
  const geometry = new THREE.BoxGeometry(0.04, 0.42, 0.05);
  function add(x, kind = "furniture", material = wood) {
    const part = new THREE.Mesh(geometry, material);
    part.position.set(x, 0.21, 0);
    part.rotation.x = 0.1;
    part.userData = { kind, floor: 2, roomId: "F2-BED", furnitureId: "chair" };
    chair.add(part);
    return part;
  }
  const legs = [add(-0.2), add(0.2)];
  const other = [
    add(0, "equipment"),
    add(0, "furniture", new THREE.MeshStandardMaterial({ transparent: true })),
    add(0),
  ];
  other[2].castShadow = true;
  chair.updateMatrixWorld(true);
  const expected = legs.map((m) => new THREE.Box3().setFromObject(m));
  batchStaticParts(chair);
  batchStaticParts(chair);
  chair.updateMatrixWorld(true);
  assert.equal(chair.children.length, 4);
  for (const m of other) assert.equal(m.parent, chair);
  const batch = chair.children.find((m) => !other.includes(m));
  assert.equal(batch.geometry.index.count, 2 * geometry.index.count);
  const contacts = [];
  forEachContact(batch, (b) => contacts.push(b.clone()));
  assert.deepEqual(contacts, expected);
});

test("hall jambs have one surface each and the opening retains the surveyed width", () => {
  const { floors } = buildHouse(spec);
  const w = spec.walls.find((w) => w.id === "F2-W07");
  const gap = w.openings.find((o) => o.kind === "passage");
  const walls = floors[2].children.filter((o) => o.userData.kind === "wall");
  for (const sign of [-1, 1]) {
    const from = new THREE.Vector3(
      w.a[0] + gap.start + gap.width / 2,
      floors[2].position.y + 1.25,
      w.a[1] + 0.024,
    );
    const ray = new THREE.Raycaster(from, new THREE.Vector3(sign, 0, 0), 0, gap.width / 2 + 0.002);
    const hits = ray.intersectObjects(walls, false);
    assert.equal(hits.length, 1);
    assert.ok(Math.abs(hits[0].distance - gap.width / 2) < 1e-5);
  }
});

test("indirect clearance follows the nearest solid and clears when the layer is hidden", () => {
  for (const full of [true, false]) {
    const field = createOcclusionField(
      new THREE.Vector3(-1, 0, -1),
      new THREE.Vector3(0.5, 0.5, 0.5),
      full,
    );
    field.clear();
    const { width, height, depth, data } = field.texture.image;
    const at = (x, y, z) => data[(z * height + y) * width + x];
    const mid = Math.floor(width / 2);
    const wall = new THREE.Box3(new THREE.Vector3(-0.1, 0, -1), new THREE.Vector3(0.1, 2, 1));
    field.add(wall);
    assert.equal(at(mid, mid, mid), 0);
    assert.equal(at(0, mid, mid), 255);
    assert.ok(at(mid + 2, mid, mid) > 0 && at(mid + 2, mid, mid) < 255);
    const shelf = new THREE.Box3(new THREE.Vector3(-1, 0.94, -1), new THREE.Vector3(1, 1.06, 1));
    field.add(shelf);
    const forward = data.slice();
    field.clear();
    field.add(shelf);
    field.add(wall);
    assert.deepEqual(data, forward);
    assert.equal(at(0, mid, mid), 0);
    assert.equal(at(0, 0, depth - 1), 255);
    field.clear();
    assert.ok(data.every((value) => value === 255));
    field.texture.dispose();
  }
});
