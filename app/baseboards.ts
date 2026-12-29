import * as THREE from "three";
import { roomWallFaces, type Point, type RoomWallFace } from "../lib/dimensions.mjs";
import { doorCasingOverlap, planSwings } from "./flush-doors";
import type model from "../lib/house.json";
import { OFFICE_GRAY } from "./interior-design";
import { wetWall } from "./porcelain";

type Spec = typeof model;
type Interval = [number, number];
type Run = {
  face: RoomWallFace;
  axis: Point;
  lo: number;
  hi: number;
  // Tangential shift per metre of inward offset at each mitre.
  mitres: [number | null, number | null];
};
const EPS = 0.00001;
const profile = { depth: 0.014, height: 0.084, bevel: 0.003 };
const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1];

function union(pieces: Interval[]) {
  const result: Interval[] = [];
  for (const [lo, hi] of pieces.sort((a, b) => a[0] - b[0])) {
    if (hi <= lo + EPS) continue;
    const tail = result.at(-1);
    if (tail && lo <= tail[1] + EPS) tail[1] = Math.max(tail[1], hi);
    else result.push([lo, hi]);
  }
  return result;
}

// A dimension face may cover several structural segments. Trace their *union*:
// the outline of an open-plan zone or a stair landing is not itself a wall.
export function baseboardRuns(spec: Spec): Run[] {
  const walls = new Map(spec.walls.map((w) => [w.id, w]));
  const runs: Run[] = [];
  for (const face of roomWallFaces(spec)) {
    if (face.roomId === spec.garage.roomId || face.roomId === "F1-STAIR") continue;
    // Full-height wall tile meets the floor directly in the wet/service rooms.
    if (wetWall(face.roomId)) continue;
    const axis: Point = [
      (face.b[0] - face.a[0]) / face.length,
      (face.b[1] - face.a[1]) / face.length,
    ];
    const project = (p: number[], direction: Point) =>
      (p[0] - face.a[0]) * direction[0] + (p[1] - face.a[1]) * direction[1];
    const backed: Interval[] = [];
    for (const id of face.wallIds) {
      const wall = walls.get(id);
      if (!wall) continue;
      const ua = project(wall.a, axis),
        ub = project(wall.b, axis);
      const na = project(wall.a, face.normal),
        nb = project(wall.b, face.normal);
      if (Math.abs(na - nb) < EPS) {
        backed.push([Math.max(0, Math.min(ua, ub)), Math.min(face.length, Math.max(ua, ub))]);
      } else if (Math.abs(ua - ub) < EPS && (Math.abs(na) < EPS || Math.abs(nb) < EPS)) {
        // A wall end at a return can be a short exposed surface in its own right.
        backed.push([Math.max(0, ua - wall.t / 2), Math.min(face.length, ua + wall.t / 2)]);
      }
    }
    const blocked: Interval[] = [];
    for (const o of face.openings) {
      if (o.sill > 0.012 + profile.height || o.sill + o.height <= 0.012) continue;
      const clearance = o.kind === "door" && planSwings[o.id] ? doorCasingOverlap : 0;
      blocked.push([o.start - clearance, o.start + o.width + clearance]);
    }
    const exclusions = union(blocked);
    const add = (lo: number, hi: number) => {
      if (hi - lo > EPS) runs.push({ face, axis, lo, hi, mitres: [null, null] });
    };
    for (const [lo, hi] of union(backed)) {
      let start = lo;
      for (const [left, right] of exclusions) {
        if (right <= start || left >= hi) continue;
        add(start, left);
        start = Math.max(start, right);
      }
      add(start, hi);
    }
  }

  type End = { r: Run; end: 0 | 1 };
  const endpoints = new Map<string, End[]>();
  for (const r of runs) {
    for (const end of [0, 1] as const) {
      const u = end ? r.hi : r.lo;
      const x = r.face.a[0] + u * r.axis[0];
      const z = r.face.a[1] + u * r.axis[1];
      const key = [r.face.floor, Math.round(x / EPS), Math.round(z / EPS)].join(":");
      const bucket = endpoints.get(key) ?? [];
      bucket.push({ r, end });
      endpoints.set(key, bucket);
    }
  }
  for (const bucket of endpoints.values()) {
    for (const { r, end } of bucket) {
      const other =
        bucket.find(({ r: s }) => s !== r && s.face.roomId === r.face.roomId) ??
        bucket.find(({ r: s }) => s !== r && dot(r.face.normal, s.face.normal) > 0.99999);
      if (!other) continue;
      const n = other.r.face.normal;
      const denom = 1 + dot(n, r.face.normal);
      if (denom > EPS) r.mitres[end] = dot(n, r.axis) / denom;
    }
  }
  return runs;
}

/** Viewer finish only. Two opaque draw calls for the whole house, no light or collider. */
export function addBaseboards(spec: Spec, floors: THREE.Group[]) {
  const batches = new Map<number, number[]>();
  const colors = new Map<number, number[]>();
  const enamel = new THREE.Color(0xf3f1ec);
  const office = new THREE.Color(OFFICE_GRAY);
  for (const r of baseboardRuns(spec)) {
    const floor = r.face.floor;
    const vertices = batches.get(floor) ?? [];
    batches.set(floor, vertices);
    const tints = colors.get(floor) ?? [];
    colors.set(floor, tints);
    const tint = r.face.roomId === "F1-OFFICE" ? office : enamel;
    const { height, depth, bevel } = profile;
    // Bottom slips under the render-only 12 mm floor skin, not on top of it.
    // The top rear edge slips just into the wall so it also meets thin paint overlays.
    const bottom = 0.009,
      top = 0.012 + height;
    type V = [number, number, number];
    const vertex = (end: 0 | 1, inward: number, y: number): V => {
      const u = (end ? r.hi : r.lo) + (r.mitres[end] ?? 0) * inward;
      return [
        r.face.a[0] + r.axis[0] * u + r.face.normal[0] * inward,
        y,
        r.face.a[1] + r.axis[1] * u + r.face.normal[1] * inward,
      ];
    };
    const contour: Point[] = [
      [depth, bottom],
      [depth, top - bevel],
      [depth - bevel, top],
      [-0.0004, top],
      [-0.0004, bottom],
    ];
    const rings = ([0, 1] as const).map((end) => contour.map(([n, y]) => vertex(end, n, y)));
    const ccw = r.axis[0] * r.face.normal[1] - r.axis[1] * r.face.normal[0] > 0;
    const tri = (a: V, b: V, c: V) => {
      vertices.push(...a, ...(ccw ? b : c), ...(ccw ? c : b));
      for (let i = 0; i < 3; i++) tints.push(tint.r, tint.g, tint.b);
    };
    // Sweep only visible surfaces: painted face, eased arris and top return.
    for (let i = 0; i < 3; i++) {
      tri(rings[0][i], rings[1][i], rings[1][i + 1]);
      tri(rings[0][i], rings[1][i + 1], rings[0][i + 1]);
    }
    // Closed terminations at jambs and open ends; no coincident caps at mitres.
    for (const end of [0, 1] as const) {
      if (r.mitres[end] !== null) continue;
      for (let i = 1; i < contour.length - 1; i++)
        tri(rings[end][0], rings[end][end ? i + 1 : i], rings[end][end ? i : i + 1]);
    }
  }

  for (const [floor, vertices] of batches) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(colors.get(floor)!, 3));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.76,
      metalness: 0,
    });
    const m = new THREE.Mesh(geo, material);
    m.name = `Плинтус · ${floor} этаж · матовая эмаль`;
    m.userData = { kind: "baseboard", floor };
    m.receiveShadow = true;
    floors[floor].add(m);
  }
}
