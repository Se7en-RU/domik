import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { stairLayout } from "../lib/layout.mjs";
import type house from "../lib/house.json";

// Offsets from the canopy centre and drop to the bottom of each opal tube.
// The longest pendants hang over the low flight, away from the rising return.
const drops = [
  [-0.17, 0.12, 0.62],
  [0.035, 0.19, 0.76],
  [0.19, 0.07, 0.91],
  [-0.045, 0.055, 1.04],
  [-0.21, -0.055, 1.18],
  [0.115, -0.04, 1.29],
  [0.015, -0.2, 1.41],
  [-0.12, -0.15, 1.54],
  [0.18, -0.135, 1.68],
  [-0.03, -0.075, 1.83],
  [-0.19, -0.015, 1.98],
  [0.075, -0.145, 2.14],
];
export function stairChandelier(spec: typeof house) {
  const stair = stairLayout(spec);
  const p = spec.parameters;
  const fold =
    ((p.upperHeight - p.leftKneeHeight) * p.leftSlopeRun) /
    (p.technicalUpperHeight - p.leftKneeHeight);
  const fixture = new THREE.Group();
  fixture.name = "Лестница · каскадные подвесы";
  fixture.position.set(fold + 0.49, p.upperHeight, stair.lowerZ + stair.depth / 2);
  const frame: THREE.BufferGeometry[] = [],
    glass: THREE.BufferGeometry[] = [];
  function cylinder(
    parts: THREE.BufferGeometry[],
    x: number,
    z: number,
    r: number,
    start: number,
    end: number,
    sides = 16,
  ) {
    parts.push(
      new THREE.CylinderGeometry(r, r, end - start, sides).translate(x, -(start + end) / 2, z),
    );
  }
  cylinder(frame, 0, 0, 0.278, 0, 0.036, 64);
  for (const [x, z, drop] of drops) {
    const top = drop - 0.41;
    cylinder(frame, x, z, 0.003, 0.036, top, 8);
    cylinder(frame, x, z, 0.009, 0.036, 0.053);
    cylinder(frame, x, z, 0.015, top - 0.014, top);
    cylinder(glass, x, z, 0.014, top, drop);
  }
  function batch(
    parts: THREE.BufferGeometry[],
    material: THREE.MeshStandardMaterial,
    name: string,
  ) {
    const mesh = new THREE.Mesh(mergeGeometries(parts), material);
    mesh.name = name;
    mesh.userData = { floor: 2, kind: "stair-pendant", roomId: "F2-STAIR" };
    mesh.receiveShadow = true;
    fixture.add(mesh);
    for (const geo of parts) geo.dispose();
  }
  batch(
    frame,
    new THREE.MeshStandardMaterial({ color: 0x292827, metalness: 0.43, roughness: 0.36 }),
    "Canopy and cables",
  );
  batch(
    glass,
    new THREE.MeshStandardMaterial({
      color: 0xf7f5ef,
      roughness: 0.32,
      emissive: 0xffe6c6,
      emissiveIntensity: 2.6,
    }),
    "Opal tubes",
  );
  // One shared source for the cascade keeps the number of shader lights bounded.
  const light = new THREE.PointLight(0xffdfbc, 4.2, 2.7, 2);
  light.position.set(0, -1.23, 0);
  fixture.add(light);
  return { fixture, light };
}
