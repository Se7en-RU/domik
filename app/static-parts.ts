import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

type Part = { bounds: THREE.Box3; local?: THREE.Matrix4 };
const parts = new WeakMap<THREE.Mesh, Part[]>();

// The office builder has already transformed each piece into parent space.
// Preserve the individual boxes before discarding the merged source buffers.
export function rememberContactParts(mesh: THREE.Mesh, geometries: THREE.BufferGeometry[]) {
  parts.set(
    mesh,
    geometries.map((geometry) => {
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      return { bounds: geometry.boundingBox! };
    }),
  );
}

// An armchair's legs must cast four separate contacts, even after batching.
// Use the original local boxes rather than inflating a rotated aggregate.
export function forEachContact(mesh: THREE.Mesh, visit: (box: THREE.Box3) => void) {
  const box = new THREE.Box3();
  const sources = parts.get(mesh);
  if (!sources) {
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    visit(box.copy(mesh.geometry.boundingBox!).applyMatrix4(mesh.matrixWorld));
    return;
  }
  const world = new THREE.Matrix4();
  for (const { bounds, local } of sources)
    visit(
      box
        .copy(bounds)
        .applyMatrix4(local ? world.multiplyMatrices(mesh.matrixWorld, local) : mesh.matrixWorld),
    );
}

const layers = new Set([
  "equipment",
  "furniture",
  "observed-equipment",
  "reference-decoration",
  "bedroom-decoration",
  "bath-track",
  "bedroom-ceiling-fixture",
]);

// Run once, after room builders have finished replacing and painting parts.
// Never combine rooms, articulated objects, transparent surfaces or lights.
export function batchStaticParts(root: THREE.Object3D) {
  const batches = new Map<string, THREE.Mesh[]>();
  root.traverse((mesh) => {
    if (
      !(mesh instanceof THREE.Mesh) ||
      mesh.constructor !== THREE.Mesh ||
      !mesh.parent ||
      !layers.has(mesh.userData.kind) ||
      !mesh.visible ||
      mesh.children.length ||
      mesh.onBeforeRender !== THREE.Mesh.prototype.onBeforeRender ||
      mesh.onAfterRender !== THREE.Mesh.prototype.onAfterRender ||
      mesh.morphTargetInfluences ||
      mesh.userData.concave ||
      parts.has(mesh)
    )
      return;
    const { material, geometry, userData } = mesh;
    if (
      !(material instanceof THREE.MeshStandardMaterial) ||
      material.transparent ||
      material.emissive.getHex() ||
      material.lightMap ||
      material.alphaTest ||
      geometry.drawRange.count !== Infinity ||
      Object.keys(geometry.morphAttributes).length
    )
      return;
    if (mesh.matrixAutoUpdate) mesh.updateMatrix();
    if (mesh.matrix.determinant() <= 0) return;
    const { kind, floor, roomId, furnitureId, styledBedroom, officeReference, fixturePart } =
      userData;
    const key = [
      mesh.parent.id,
      kind,
      floor,
      roomId,
      furnitureId,
      styledBedroom,
      officeReference,
      fixturePart,
      material.uuid,
      mesh.castShadow,
      mesh.receiveShadow,
      mesh.renderOrder,
      mesh.layers.mask,
      !!geometry.index,
      Object.keys(geometry.attributes).sort().join(","),
    ].join("|");
    const list = batches.get(key);
    if (list) list.push(mesh);
    else batches.set(key, [mesh]);
  });
  for (const group of batches.values()) {
    if (group.length < 2) continue;
    const [first] = group;
    const local = group.map((m) => m.geometry.clone().applyMatrix4(m.matrix));
    const geometry = mergeGeometries(local);
    for (const copy of local) copy.dispose();
    if (!geometry) continue;
    const merged = new THREE.Mesh(geometry, first.material);
    merged.name = first.name;
    merged.userData = { ...first.userData };
    merged.castShadow = first.castShadow;
    merged.receiveShadow = first.receiveShadow;
    merged.renderOrder = first.renderOrder;
    merged.layers.mask = first.layers.mask;
    if (["equipment", "furniture"].includes(first.userData.kind))
      parts.set(
        merged,
        group.map((m) => {
          if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
          return { bounds: m.geometry.boundingBox!, local: m.matrix };
        }),
      );
    first.parent!.add(merged);
    // Sources never reached the GPU. Shared geometries may still be in use.
    for (const mesh of group) mesh.removeFromParent();
  }
}
