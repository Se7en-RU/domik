import { pointInPolygon } from "../lib/dimensions.mjs";
import { garageWalls, stairLayout } from "../lib/layout.mjs";
import type model from "../lib/house.json";

type Spec = typeof model;
type FloorPatch = {
  id: string;
  floor: number;
  garage: boolean;
  points: [number, number][];
};

// Only fill the measured reveals and narrow residual strips on existing slabs.
// In particular, never infer a full polygon over the upstairs stair opening.
export function floorSeams(spec: Spec): FloorPatch[] {
  const patches: FloorPatch[] = [];
  const rooms = spec.rooms.filter((r) => !("isVoid" in r && r.isVoid));
  const garageId = spec.garage.roomId;
  for (const w of [...spec.walls, ...garageWalls(spec)]) {
    const dx = w.b[0] - w.a[0],
      dz = w.b[1] - w.a[1];
    const length = Math.hypot(dx, dz);
    if (!length) continue;
    const ux = dx / length,
      uz = dz / length;
    const point = (along: number, across: number): [number, number] => [
      w.a[0] + ux * along - uz * across,
      w.a[1] + uz * along + ux * across,
    ];
    for (const opening of w.openings ?? []) {
      const isGate = opening.id === "GARAGE-GATE";
      const isConnection = opening.id === spec.garage.connectionOpeningId;
      if (Math.abs(opening.sill - (isGate ? spec.garage.floorOffset : 0)) > 0.0001) continue;
      const half = w.t / 2;
      const at = opening.start + opening.width / 2;
      const side = (sign: number) =>
        rooms.find(
          (r) =>
            r.floor === w.floor &&
            [0.012, 0.035].some((d) => pointInPolygon(point(at, sign * (half + d)), r.polygon)),
        );
      const a = side(-1),
        b = side(1);
      if ((!a && !b) || (a && b && a.id === b.id)) continue;
      const garage = isGate;
      const insideLow = a && a.id !== garageId;
      const insideHigh = b && b.id !== garageId;
      // Coat the existing upper threshold to the garage step, but not the
      // lower garage surface. The actual change of level remains walkable.
      const [lo, hi] =
        isConnection || (insideLow && insideHigh)
          ? [-half - 0.002, half + 0.002]
          : isGate
            ? [a?.id === garageId ? -half - 0.002 : 0, b?.id === garageId ? half + 0.002 : 0]
            : [insideLow ? -half - 0.002 : 0, insideHigh ? half + 0.002 : 0];
      if (hi <= lo) continue;
      const start = opening.start,
        end = start + opening.width;
      patches.push({
        id: opening.id,
        floor: w.floor,
        garage,
        points: [point(start, lo), point(start, hi), point(end, hi), point(end, lo)],
      });
    }
  }

  type Room = (typeof rooms)[number];
  const room = (id: string) => rooms.find((r) => r.id === id);
  const min = (r: Room, axis: 0 | 1) => Math.min(...r.polygon.map((p) => p[axis]));
  const max = (r: Room, axis: 0 | 1) => Math.max(...r.polygon.map((p) => p[axis]));
  const rect = (id: string, floor: number, x1: number, z1: number, x2: number, z2: number) => {
    if (![x1, z1, x2, z2].every(Number.isFinite) || x2 <= x1 || z2 <= z1) return;
    patches.push({
      id,
      floor,
      garage: false,
      points: [
        [x1, z1],
        [x1, z2],
        [x2, z2],
        [x2, z1],
      ],
    });
  };
  const lower = room("F1-STAIR"),
    store = room("F1-STORE"),
    h1 = room("F1-HALL");
  if (lower && store)
    rect(
      "lower stair storage edge",
      1,
      Math.max(min(lower, 0), min(store, 0)),
      max(lower, 1),
      Math.min(max(lower, 0), max(store, 0)),
      min(store, 1),
    );
  if (lower && h1) {
    const stair = stairLayout(spec);
    rect(
      "lower stair hall edge",
      1,
      Math.max(max(lower, 0), stair.entryX),
      min(lower, 1),
      Math.min(
        ...h1.polygon.filter((p) => Math.abs(p[1] - min(lower, 1)) < 0.015).map((p) => p[0]),
      ),
      max(lower, 1),
    );
  }
  const h2 = room("F2-HALL"),
    v = spec.stairVoid;
  if (h2)
    rect(
      "upper stair slab edge",
      2,
      v.x + v.width,
      Math.max(v.z, min(h2, 1)),
      min(h2, 0),
      Math.min(v.z + v.depth, max(h2, 1)),
    );
  return patches;
}
