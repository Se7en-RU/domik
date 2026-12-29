import * as THREE from "three";
import { roomWallFaces } from "../lib/dimensions.mjs";
import { upperHeightAt } from "../lib/model.mjs";
import type model from "../lib/house.json";
import { clipAxis } from "./bedroom-surfaces";

export const pocketRise = 0.115;
type V = THREE.Vector3;
type Cut = { lo: V; hi: V; room: string };

// Both the ceiling finish and the slab have a visible underside in the viewer.
// Recess only their lower triangles, preserving the walking surface and stair void.
function recess(mesh: THREE.Mesh, cuts: Cut[], bottom: number) {
  const pos = mesh.geometry.attributes.position;
  const out: number[] = [];
  function emit(poly: V[], lift = 0) {
    for (let j = 2; j < poly.length; j++)
      for (const p of [poly[0], poly[j - 1], poly[j]]) out.push(p.x, p.y + lift, p.z);
  }
  for (let i = 0; i < pos.count; i += 3) {
    const tri = [i, i + 1, i + 2].map((j) => new THREE.Vector3().fromBufferAttribute(pos, j));
    if (tri.some((p) => Math.abs(p.y - bottom) > 0.0001)) {
      emit(tri);
      continue;
    }
    let pieces = [tri];
    for (const { lo, hi } of cuts) {
      const next: V[][] = [];
      for (let piece of pieces) {
        if (
          (["x", "z"] as const).some(
            (axis) =>
              piece.every((v) => v[axis] <= lo[axis]) || piece.every((v) => v[axis] >= hi[axis]),
          )
        ) {
          next.push(piece);
          continue;
        }
        for (const axis of ["x", "z"] as const) {
          for (const lower of [true, false]) {
            const edge = (lower ? lo : hi)[axis];
            const outside = clipAxis(piece, axis, edge, !lower);
            if (outside.length >= 3) next.push(outside);
            piece = clipAxis(piece, axis, edge, lower);
          }
        }
        emit(piece, 0.04);
      }
      pieces = next;
    }
    for (const p of pieces) emit(p);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(out, 3));
  geo.computeVertexNormals();
  mesh.geometry.dispose();
  mesh.geometry = geo;
}

export function installCurtainPockets(
  spec: typeof model,
  floors: THREE.Group[],
  map: THREE.Texture | null = null,
) {
  const linen = new THREE.MeshStandardMaterial({
    map,
    color: 0xfffdf8,
    side: THREE.DoubleSide,
    roughness: 1,
    vertexColors: true,
  });
  const depth = 0.26;
  const cuts: Cut[] = [];
  const p = spec.parameters;
  for (const face of roomWallFaces(spec)) {
    const windows = face.openings.filter((o) => o.kind === "window" && o.id !== "F1-WIN04");
    if (!windows.length) continue;
    const upper = face.floor === 2;
    const rooms = upper ? ["F2-CHILD", "F2-BED", "F2-ROOM"] : ["F1-LIVING", "F1-KITCHEN"];
    if (!rooms.includes(face.roomId)) continue;
    const [nx, nz] = face.normal;

    const origin = new THREE.Vector3(face.a[0], 0, face.a[1]);
    const point = (s: number, d: number, h: number) => {
      const v = origin.clone().add(new THREE.Vector3(nz * s + nx * d, 0, -nx * s + nz * d));
      v.y =
        h +
        (upper
          ? upperHeightAt(v.x, v.z, p, face.roomId === "F2-ROOM" ? "south" : "main")
          : p.groundHeight);
      return v;
    };
    const positions: number[] = [],
      colors: number[] = [];
    function quad(a: V, b: V, c: V, d: V, tint: number) {
      const color = new THREE.Color(tint);
      for (const v of [a, b, c, a, c, d]) {
        positions.push(v.x, v.y, v.z);
        colors.push(color.r, color.g, color.b);
      }
    }
    const spans: [number, number][] = [];
    if (upper) {
      // Each roof panel already ends at a pitch change. Shorten it at the
      // window wall, then continue its exact slope inside the pocket.
      for (const mesh of floors[2].children) {
        if (
          !(mesh instanceof THREE.Mesh) ||
          mesh.userData.kind !== "ceiling" ||
          mesh.userData.roomId !== face.roomId
        )
          continue;
        const pos = mesh.geometry.attributes.position;
        const edges: number[] = [];
        for (let i = 0; i < pos.count; i++) {
          if (Math.abs(pos.getZ(i) - face.a[1]) > 0.0001) continue;
          edges.push((pos.getX(i) - face.a[0]) * nz);
          pos.setZ(i, face.a[1] + nz * depth);
        }
        if (!edges.length) continue;
        mesh.geometry.computeBoundingBox();
        mesh.geometry.computeBoundingSphere();
        spans.push([Math.min(...edges), Math.max(...edges)]);
      }
    } else {
      for (const o of windows) {
        const end = o.start + o.width;
        spans.push([o.start, end]);
        const a = point(o.start, 0.122, 0),
          b = point(end, 0.238, 0);
        cuts.push({ room: face.roomId, lo: a.clone().min(b), hi: a.clone().max(b) });
      }
    }
    for (const [a, b] of spans) {
      const A = (d: number, h: number) => point(a, d, h),
        B = (d: number, h: number) => point(b, d, h);
      function faceStrip(d: number, h: number, e: number, k: number, tint: number) {
        quad(A(d, h), B(d, h), B(e, k), A(e, k), tint);
      }
      const start = upper ? 0.003 : 0.122,
        end = upper ? depth - 0.002 : 0.238,
        rise = upper ? pocketRise : 0.033;
      const shade = upper ? 0x9c9489 : 0x151619;
      // Overlap the wall tops slightly to seal the offset lining against daylight.
      const sill = upper ? -0.008 : 0;
      faceStrip(start, sill, start, rise, shade);
      faceStrip(start, rise, end, rise, upper ? 0xaaa49c : 0x101114);
      faceStrip(end, rise, end, 0, upper ? 0xded7cd : 0x222326);
      if (upper) faceStrip(end, 0, depth, 0, 0xded7cd);
      for (const raw of [a, b]) {
        const s = upper ? Math.max(0.002, Math.min(face.length - 0.002, raw)) : raw;
        if (upper && Math.min(Math.abs(raw), Math.abs(raw - face.length)) > 0.001) continue;
        quad(
          point(s, start, sill),
          point(s, end, sill),
          point(s, end, rise),
          point(s, start, rise),
          shade,
        );
      }
      // Two channels with recessed slots and narrow retaining lips.
      const finish = upper ? 0xd9d5cf : 0x33363b;
      const lip = upper ? rise - 0.026 : 0.002;
      for (const center of upper ? [0.15, 0.207] : [0.154, 0.206]) {
        faceStrip(center - 0.007, rise - 0.002, center + 0.007, rise - 0.002, 0x101114);
        for (const sign of [-1, 1]) {
          const edge = center + sign * 0.019,
            slot = center + sign * 0.005;
          faceStrip(edge, rise, edge, lip + 0.002, finish);
          faceStrip(edge, lip + 0.002, edge - sign * 0.002, lip, upper ? 0xeeeae3 : 0x63666b);
          faceStrip(edge - sign * 0.002, lip, slot, lip, finish);
          faceStrip(slot, lip, slot, rise, 0x242529);
        }
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(
      geometry,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        side: THREE.DoubleSide,
        roughness: upper ? 0.82 : 0.48,
        metalness: upper ? 0 : 0.23,
      }),
    );
    mesh.name = "Ниша карниза · " + face.roomId;
    mesh.userData = { floor: face.floor, roomId: face.roomId, kind: "curtain-pocket" };
    mesh.receiveShadow = mesh.castShadow = true;
    floors[face.floor].add(mesh);
    if (face.roomId === "F2-BED") continue; // Existing linen and sheers share the curtain layer.
    const left = Math.min(...windows.map((w) => w.start));
    const right = Math.max(...windows.map((w) => w.start + w.width));
    const child = face.roomId === "F2-CHILD";
    const guest = face.roomId === "F2-ROOM";
    // Use the inner rail behind the changing table. Gather the guest panels
    // between the wardrobe and desk, and clear of the standing lamp.
    const rail = child ? 0.15 : upper ? 0.207 : 0.206;
    const width = Math.min(0.51, (right - left) * 0.21);
    const folds = Math.max(3, Math.round(width / 0.08));
    const cols = folds * 12,
      rows = 12;
    const xyz: number[] = [],
      uv: number[] = [],
      tints: number[] = [],
      indices: number[] = [];
    for (const side of [1, -1]) {
      const edge =
        side === 1
          ? Math.max(0.02, left + (child ? -0.11 : guest ? -0.29 : 0.018))
          : Math.min(face.length - 0.02, right + (guest ? -0.11 : child ? 0.14 : -0.018));
      const first = xyz.length / 3;
      for (let j = 0; j <= rows; j++) {
        const t = j / rows;
        for (let i = 0; i <= cols; i++) {
          const u = i / cols;
          const phase =
            u * folds * 2 * Math.PI + 0.35 * Math.sin(7 * u + side) + 0.25 * t * Math.sin(14 * u);
          const fold = Math.cos(phase);
          const x = edge + side * u * width * (0.94 + 0.06 * t);
          const v = point(
            x,
            rail + fold * (0.016 + 0.015 * t) + 0.006 * Math.sin(Math.PI * t),
            upper ? pocketRise - 0.026 : 0.003,
          );
          const top = v.y;
          const bottom = 0.045 + 0.007 * Math.sin(phase + 0.3);
          xyz.push(v.x, THREE.MathUtils.lerp(top, bottom, t), v.z);
          uv.push(u * width * 1.6, (1 - t) * (top - bottom));
          const value = (0.83 + 0.17 * fold) * (i < 2 || i > cols - 2 || j === rows ? 0.91 : 1);
          tints.push(value, value, value);
          if (i < cols && j < rows) {
            const a = first + j * (cols + 1) + i,
              b = a + cols + 1;
            indices.push(a, b, a + 1, b, b + 1, a + 1);
          }
        }
      }
    }
    const cloth = new THREE.BufferGeometry();
    cloth.setAttribute("position", new THREE.Float32BufferAttribute(xyz, 3));
    cloth.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    cloth.setAttribute("color", new THREE.Float32BufferAttribute(tints, 3));
    cloth.setIndex(indices);
    cloth.computeVertexNormals();
    const pair = new THREE.Mesh(cloth, linen);
    pair.name = "Белые шторы · " + face.roomId;
    pair.userData = { ...mesh.userData, kind: "curtain" };
    pair.castShadow = pair.receiveShadow = true;
    floors[face.floor].add(pair);
  }
  for (const mesh of floors[1].children) {
    if (!(mesh instanceof THREE.Mesh) || mesh.userData.kind !== "ceiling") continue;
    const local = cuts.filter((c) => c.room === mesh.userData.roomId);
    if (local.length) recess(mesh, local, p.groundHeight);
  }
  const slab = floors[2].getObjectByName("F2-SLAB");
  if (slab instanceof THREE.Mesh) recess(slab, cuts, -p.slabThickness);
}
