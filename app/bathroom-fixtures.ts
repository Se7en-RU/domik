import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { roomWallFaces, type RoomWallFace } from "../lib/dimensions.mjs";

import { createPorcelainMaterial, mapPorcelainUV } from "./porcelain";

import { upperHeightAt } from "../lib/model.mjs";
import type house from "../lib/house.json";
type Toilet = {
  id: string;
  kind: string;
  roomId: string;
  size: number[];
  position: number[];
  rotation?: number;
};
type Spec = { parameters: typeof house.parameters; furniture: { items: Toilet[] } };

// Design finishes only: use the measured back wall and the original nose position,
// not a nominal WC footprint. Allow trim beside door openings and keep the window clear.
function installation(item: Toilet, faces: RoomWallFace[]) {
  const a = THREE.MathUtils.degToRad(item.rotation ?? 0);
  const nx = -Math.sin(a),
    nz = Math.cos(a),
    rx = nz,
    rz = -nx;
  for (const f of faces) {
    if (f.roomId !== item.roomId || f.normal[0] * nx + f.normal[1] * nz < 0.99999) continue;
    const dx = item.position[0] - f.a[0],
      dz = item.position[1] - f.a[1];
    const dist = dx * nx + dz * nz;
    if (dist < 0 || dist > item.size[2] / 2 + 0.12) continue;
    const axis = ((f.b[0] - f.a[0]) * rx + (f.b[1] - f.a[1]) * rz) / f.length;
    const center = (dx * rx + dz * rz) * axis;
    let left = Math.max(0.002, center - 0.34),
      right = Math.min(f.length - 0.002, center + 0.34);
    for (const opening of f.openings) {
      if (opening.sill > 1.16) continue;
      if (opening.start > center)
        right =
          opening.id === "F2-D01" ? opening.start + 0.007 : Math.min(right, opening.start - 0.08);
      else left = Math.max(left, opening.start + opening.width + 0.08);
    }
    // Close narrow returns against the side wall without widening across a doorway.
    if (left <= 0.125 && !f.openings.some((o) => o.start < left)) left = 0.0001;
    if (f.length - right <= 0.125 && !f.openings.some((o) => o.start + o.width > right))
      right = f.length - 0.0001;
    const bowlWidth = Math.min(
      0.385,
      item.size[0],
      2 * Math.min(center - left, right - center) - 0.008,
    );
    if (bowlWidth < 0.32) continue;
    return {
      centerX: ((right + left) / 2 - center) * axis,
      width: right - left,
      wallZ: -dist,
      faceZ: 0.18 - dist,
      noseZ: item.size[2] / 2,
      bowlWidth,
    };
  }
}

// Rings taper toward the underside, flat at the rear against the finished wall,
// broad and rounded at the nose. A separate closed lid sits above a narrow seat reveal.
type Ring = [
  y: number,
  width: number,
  back: number,
  nose: number,
  frontRadius: number,
  rearRadius: number,
];
function shell(rings: Ring[]) {
  const positions: number[] = [],
    indices: number[] = [];
  const count = 4 * 9;
  for (const [y, w, back, nose, frontRadius, rearRadius] of rings) {
    for (let q = 0; q < 4; q++) {
      const r = Math.min(q < 2 ? frontRadius : rearRadius, w * 0.48, (nose - back) * 0.48);
      const cx = (q === 0 || q === 3 ? 1 : -1) * (w / 2 - r);
      const cz = q < 2 ? nose - r : back + r;
      for (let k = 0; k < 9; k++) {
        const angle = ((q + k / 8) * Math.PI) / 2;
        positions.push(cx + r * Math.cos(angle), y, cz + r * Math.sin(angle));
      }
    }
  }
  for (let j = 0; j < rings.length - 1; j++)
    for (let i = 0; i < count; i++) {
      const low = j * count + i,
        next = j * count + ((i + 1) % count);
      indices.push(low, low + count, next, next, low + count, next + count);
    }
  for (const j of [0, rings.length - 1]) {
    const [y, , back, nose] = rings[j],
      center = positions.length / 3;
    positions.push(0, y, (back + nose) / 2);
    for (let i = 0; i < count; i++) {
      const p = j * count + i,
        q = j * count + ((i + 1) % count);
      indices.push(center, j ? q : p, j ? p : q);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function installWallHungToilets(root: THREE.Object3D, spec: Spec) {
  const faces = roomWallFaces(spec);
  for (const item of spec.furniture.items.filter((item) => item.kind === "toilet")) {
    const g = root.getObjectByName(item.id);
    if (!(g instanceof THREE.Group) || g.userData.wallHungToilet) continue;
    const fit = installation(item, faces);
    if (!fit) continue; // An unsupported future layout keeps its measured fixture.
    const { centerX, width, wallZ, faceZ, noseZ } = fit;
    const floor = g.userData.floor;
    // The viewer cloned the original materials before this pass; source/export stays unchanged.
    for (const part of [...g.children]) {
      g.remove(part);
      if (part instanceof THREE.Mesh) {
        part.geometry.dispose();
        for (const m of Array.isArray(part.material) ? part.material : [part.material]) m.dispose();
      }
    }
    g.userData.wallHungToilet = true;
    const ceramic = new THREE.MeshPhysicalMaterial({
      color: 0xf8f7f3,
      roughness: 0.23,
      clearcoat: 0.55,
      clearcoatRoughness: 0.16,
    });
    const seat = new THREE.MeshStandardMaterial({ color: 0xf3f2ef, roughness: 0.28 });
    const tile = createPorcelainMaterial("bath-wall");
    const nickel = new THREE.MeshStandardMaterial({
      color: 0x9fa4a5,
      metalness: 0.68,
      roughness: 0.28,
    });
    const key = new THREE.MeshStandardMaterial({
      color: 0xbcc0c0,
      metalness: 0.6,
      roughness: 0.32,
    });
    const recess = new THREE.MeshStandardMaterial({ color: 0x4c5050, roughness: 0.55 });
    const mesh = (
      name: string,
      geo: THREE.BufferGeometry,
      mat: THREE.MeshStandardMaterial,
      x = 0,
      y = 0,
      z = 0,
    ) => {
      const m = new THREE.Mesh(geo, mat);
      m.name = item.id + ":" + name;
      m.position.set(x, y, z);
      m.castShadow = m.receiveShadow = true;
      const fixed = !["ceramic", "lid", "seat"].includes(name);
      m.userData = {
        kind: fixed ? "bathroom-installation" : "furniture",
        roomId: item.roomId,
        furnitureId: item.id,
        floor,
        baseColor: mat.color.clone(),
        fixturePart: name,
      };
      g.add(m);
      return m;
    };
    const box = (
      name: string,
      mat: THREE.MeshStandardMaterial,
      x: number,
      y: number,
      z: number,
      w: number,
      h: number,
      d: number,
      r = 0,
    ) =>
      mesh(
        name,
        r
          ? new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2, h / 2, d / 2))
          : new THREE.BoxGeometry(w, h, d),
        mat,
        x,
        y,
        z,
      );
    const depth = faceZ - wallZ - 0.001,
      midZ = faceZ - depth / 2,
      heightAt = (x: number) =>
        floor === 1
          ? spec.parameters.groundHeight
          : upperHeightAt(item.position[0] + x, item.position[1], spec.parameters);
    const left = heightAt(centerX - width / 2),
      right = heightAt(centerX + width / 2);
    const height = Math.min(left, right);
    const chase = box("service-chase", tile, centerX, height / 2, midZ, width, height, depth);
    // Trim the top to the actual roof plane. Keep both cabinet leaves rectangular.
    const pos = chase.geometry.getAttribute("position");
    for (let i = 0; i < pos.count; i++)
      if (pos.getY(i) > 0) pos.setY(i, (pos.getX(i) < 0 ? left : right) - height / 2);
    chase.geometry.computeVertexNormals();
    const floorRoot = root.getObjectByName("Floor_" + floor);
    if (floorRoot) mapPorcelainUV(chase, floorRoot, "bath-wall");
    const bottom = 1.16,
      top = Math.min(2.35, height - 0.08),
      cy = (bottom + top) / 2;
    const span = width - 0.048;
    box("cabinet-reveal", recess, centerX, cy, faceZ + 0.001, span, top - bottom, 0.002);
    const lacquer = new THREE.MeshStandardMaterial({ color: 0xe4ddce, roughness: 0.48 });
    for (const side of [-1, 1]) {
      box(
        "cabinet-door-" + side,
        lacquer,
        centerX + (side * span) / 4,
        cy,
        faceZ + 0.011,
        span / 2 - 0.004,
        top - bottom - 0.008,
        0.018,
        0.002,
      );
      box(
        "cabinet-pull-" + side,
        nickel,
        centerX + side * 0.022,
        bottom + 0.135,
        faceZ + 0.027,
        0.009,
        0.145,
        0.016,
        0.002,
      );
    }
    const widthWC = fit.bowlWidth;
    const b = faceZ - 0.001,
      n = noseZ - 0.003;
    mesh(
      "ceramic",
      shell([
        [0.135, widthWC * 0.68, b + 0.012, n - 0.081, 0.118, 0.033],
        [0.145, widthWC * 0.77, b + 0.002, n - 0.061, 0.125, 0.028],
        [0.177, widthWC * 0.86, b, n - 0.036, 0.132, 0.025],
        [0.246, widthWC * 0.94, b, n - 0.013, 0.136, 0.023],
        [0.376, widthWC, b, n, 0.139, 0.021],
        [0.397, widthWC, b, n, 0.139, 0.021],
        [0.405, widthWC - 0.007, b + 0.003, n - 0.003, 0.137, 0.02],
      ]),
      ceramic,
    );
    mesh(
      "seat",
      shell([
        [0.408, widthWC - 0.019, b + 0.016, n - 0.012, 0.129, 0.021],
        [0.411, widthWC - 0.014, b + 0.013, n - 0.009, 0.13, 0.02],
        [0.425, widthWC - 0.014, b + 0.013, n - 0.009, 0.13, 0.02],
        [0.427, widthWC - 0.019, b + 0.016, n - 0.012, 0.129, 0.02],
      ]),
      seat,
    );
    mesh(
      "lid",
      shell([
        [0.429, widthWC - 0.01, b + 0.014, n - 0.005, 0.134, 0.02],
        [0.432, widthWC - 0.005, b + 0.011, n - 0.002, 0.136, 0.02],
        [0.444, widthWC - 0.006, b + 0.012, n - 0.002, 0.135, 0.02],
        [0.448, widthWC - 0.014, b + 0.016, n - 0.006, 0.132, 0.02],
      ]),
      seat,
    );
    box("flush-plate", nickel, 0, 0.981, faceZ + 0.003, 0.22, 0.145, 0.006, 0.0025);
    box("flush-key-reveal", recess, 0, 0.971, faceZ + 0.0065, 0.165, 0.04, 0.002, 0.0009);
    box("flush-key-large", key, -0.032, 0.971, faceZ + 0.0078, 0.096, 0.035, 0.003, 0.0014);
    box("flush-key-small", key, 0.05, 0.971, faceZ + 0.0078, 0.061, 0.035, 0.003, 0.0014);
  }
}
