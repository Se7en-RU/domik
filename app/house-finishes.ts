import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { roomWallFaces } from "../lib/dimensions.mjs";
import type model from "../lib/house.json";
import { configureThinGlazing } from "./window-glazing";
import { configureHouseMaterial } from "./realistic-materials";

// Run before room-specific fit-outs. The room meshes double as picking targets.
export function prepareHouseFinishes(root: THREE.Object3D, spec: typeof model) {
  const rooms: THREE.Object3D[] = [];
  const furnitureSpec = new Map(spec.furniture.items.map((f) => [f.id, f]));
  const equipment = new Map<THREE.Material, THREE.Material>();
  root.traverse((o) => {
    if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial) {
      // Radiator tubes share a swatch. Isolate it from furniture paint and
      // from the editable wall finishes, but don't clone it for every tube.
      if (o.userData.kind === "equipment") {
        const source = o.material;
        if (!equipment.has(source)) equipment.set(source, source.clone());
        o.material = equipment.get(source)!;
        return;
      }
      if (o.userData.kind === "room") rooms.push(o);
      // Glazing should admit sunlight; opaque frames still project shadows.
      o.material = o.material.clone();
      if (o.userData.kind === "window" && o.name === o.userData.openingId) configureThinGlazing(o);
      if (o.userData.kind === "room") {
        const id = String(o.userData.roomId);
        // Display materials only. The measured model remains unchanged.
        if (/GARAGE|BOILER/.test(id)) o.material.color.set(0xa6a5a0);
        else if (/BATH|SHOWER/.test(id)) o.material.color.set(0xd2c7b9);
        else o.material.color.set(0xc5ac91);
      } else if (o.userData.kind === "wall") {
        if (o.userData.wallId && !o.userData.join) {
          o.material.side = THREE.FrontSide;
          o.material.shadowSide = THREE.DoubleSide;
        }
        o.material.color.set(String(o.userData.wallId).startsWith("GARAGE-") ? 0xeeeeeb : 0xe4dbce);
      } else if (o.userData.kind === "stairs") {
        o.material.color.set(0xf1ebe2);
      } else if (o.userData.kind === "ceiling") {
        o.material.color.set(0xe8dfd3);
        if (o.userData.floor === 1 && o.userData.roomId !== spec.garage.roomId) {
          // The finish and structural slab share the underside at groundHeight.
          // Bias only the viewport depth buffer; never shift room dimensions.
          o.material.polygonOffset = true;
          o.material.polygonOffsetFactor = -2;
          o.material.polygonOffsetUnits = -4;
          o.userData.slabBackedCeiling = true;
        }
      } else if (o.userData.kind === "slab") {
        o.material.color.set(0xb9b1a6);
      }
      const furnishing = furnitureSpec.get(o.userData.furnitureId);
      // The separate countertop starts at h−0.03. End the cabinet case at
      // that joint instead of drawing two coincident side faces for 10 mm.
      // This is only a viewport correction; the outer extents are unchanged.
      let joinedCarcass = false;
      if (
        furnishing &&
        ["kitchen", "cabinet", "wardrobe", "vanity"].includes(furnishing.kind) &&
        o.geometry instanceof THREE.BoxGeometry
      ) {
        const [w, h, d] = furnishing.size;
        const { width, height, depth } = o.geometry.parameters;
        if (
          h > 0.05 &&
          Math.abs(width - w) < 1e-6 &&
          Math.abs(depth - d) < 1e-6 &&
          Math.abs(height - (h - 0.04)) < 1e-6 &&
          Math.abs(o.position.y - h / 2) < 1e-6 &&
          Math.abs(o.position.x) < 1e-6 &&
          Math.abs(o.position.z) < 1e-6
        ) {
          o.geometry.dispose();
          o.geometry = new THREE.BoxGeometry(w, h - 0.05, d);
          o.position.y -= 0.005;
          joinedCarcass = true;
        }
      }
      const swatch = o.material.color?.getHex();
      const isSoft =
        furnishing &&
        ["sofa", "bed", "chair", "crib", "stool"].includes(furnishing.kind) &&
        (swatch === 0x80978d ||
          swatch === 0xd8d5c9 ||
          (furnishing.kind === "bed" && swatch === 0xf2eee4));
      const isWood = furnishing && swatch === 0xb68c61;
      if (!joinedCarcass && (isSoft || isWood) && o.geometry instanceof THREE.BoxGeometry) {
        const { width, height, depth } = o.geometry.parameters;
        if (width > 0.034 && height > 0.024 && depth > 0.034) {
          const previous = o.geometry;
          const radius = Math.min(isSoft ? 0.047 : 0.006, Math.min(width, height, depth) * 0.27);
          o.geometry = new RoundedBoxGeometry(width, height, depth, isSoft ? 3 : 1, radius);
          previous.dispose();
        }
      }
      configureHouseMaterial(o, undefined, isSoft ? "cloth" : isWood ? "joinery" : undefined);
    }
  });

  return rooms;
}

// Fit after the office replacement and the garage height adjustment. The survey
// records nominal depths, but the back row of tubes stops short of that envelope.
export function fitRadiators(root: THREE.Object3D, spec: typeof model) {
  const faces = roomWallFaces(spec);
  for (const item of spec.furniture.items) {
    if (!item.kind.startsWith("radiator-")) continue;
    const radiator = root.getObjectByName(item.id);
    if (!radiator) continue;
    const { x, z } = radiator.position;
    const yaw = radiator.rotation.y;
    let wall,
      distance = 0.25;
    for (const face of faces) {
      if (face.roomId !== item.roomId) continue;
      const [nx, nz] = face.normal;
      if (Math.abs(nx * Math.sin(yaw) + nz * Math.cos(yaw)) < 0.999) continue;
      const dx = x - face.a[0],
        dz = z - face.a[1];
      const gap = nx * dx + nz * dz;
      const along = dx * (face.b[0] - face.a[0]) + dz * (face.b[1] - face.a[1]);
      if (gap < 0 || gap >= distance || along < 0 || along > face.length ** 2) continue;
      distance = gap;
      wall = face;
    }
    if (!wall) continue;

    const bounds = new THREE.Box3();
    for (const part of radiator.children) {
      if (!(part instanceof THREE.Mesh)) continue;
      part.updateMatrix();
      if (!part.geometry.boundingBox) part.geometry.computeBoundingBox();
      bounds.union(part.geometry.boundingBox.clone().applyMatrix4(part.matrix));
    }
    if (bounds.isEmpty()) continue;
    // Allow for the thin paint meshes. Face the raised ribs into the room.
    const delta = 0.002 - bounds.min.z - distance;
    const [nx, nz] = wall.normal;
    radiator.rotation.y = Math.atan2(nx, nz);
    radiator.position.x += nx * delta;
    radiator.position.z += nz * delta;
  }
}
