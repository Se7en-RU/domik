import * as THREE from "three";
import { garageStepLayout } from "./garage-step-layout.mjs";
import { createPorcelainMaterial, mapPorcelainUV } from "./porcelain";
import type model from "../lib/house.json";

// The same stone and metric grout grid as the boiler floor. Only the intermediate
// treads are walking supports: the model already supplies both landings.
export function addGarageSteps(spec: typeof model, floorRoot: THREE.Object3D) {
  const layout = garageStepLayout(spec);
  if (!layout) return null;
  const group = new THREE.Group();
  group.name = "Boiler to garage steps";
  floorRoot.add(group);
  const tile = createPorcelainMaterial("stone-floor");
  const metadata = { floor: 1, roomId: spec.garage.roomId, openingId: layout.openingId };
  // F1 room finishes are at +12 mm and the existing reveal finish at +10 mm.
  const revealFinish = 0.01,
    roomFinish = 0.012;
  const low = layout.bottom + roomFinish;
  for (const [i, step] of layout.steps.entries()) {
    const [a, b, , d] = step.polygon;
    const top =
      step.elevation + THREE.MathUtils.lerp(revealFinish, roomFinish, (i + 1) / layout.risers);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(layout.width, top - low, layout.going), tile);
    mesh.position.set((b[0] + d[0]) / 2, (top + low) / 2, (b[1] + d[1]) / 2);
    mesh.rotation.y = -Math.atan2(b[1] - a[1], b[0] - a[0]);
    mesh.name = `Garage tread ${i + 1}`;
    mesh.userData = { ...metadata, kind: "garage-step" };
    mesh.receiveShadow = mesh.castShadow = true;
    group.add(mesh);
    mapPorcelainUV(mesh, floorRoot, "stone-floor");
  }
  // Cover the exposed house slab edge, not its horizontal top (already tiled).
  // Meet the existing 2 mm reveal finish overhang without coplanar faces.
  const [a, b] = layout.edge,
    upper = layout.top + revealFinish;
  const first = layout.steps[0]
    ? upper - layout.rise + (roomFinish - revealFinish) / layout.risers
    : low;
  const fascia = new THREE.Mesh(new THREE.PlaneGeometry(layout.width, upper - first), tile);
  const [nx, nz] = layout.outward;
  fascia.position.set(
    (a[0] + b[0]) / 2 + nx * 0.002,
    (upper + first) / 2,
    (a[1] + b[1]) / 2 + nz * 0.002,
  );
  fascia.rotation.y = Math.atan2(nx, nz);
  fascia.name = "Garage upper riser";
  fascia.userData = { ...metadata, kind: "garage-riser" };
  fascia.castShadow = fascia.receiveShadow = true;
  group.add(fascia);
  mapPorcelainUV(fascia, floorRoot, "stone-floor");
  return group;
}
