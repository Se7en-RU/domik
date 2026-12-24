import { pointInPolygon } from "../lib/dimensions.mjs";

// Viewer proposal, not an as-built survey. floorOffset is still provisional.
// The existing reveal is the upper landing; no new platform within the door swing.
export function garageStepLayout(spec) {
  const { connectionOpeningId, floorOffset, roomId } = spec.garage;
  const room = spec.rooms.find((r) => r.id === roomId);
  const wall = spec.walls.find((w) => w.openings?.some((o) => o.id === connectionOpeningId));
  const opening = wall?.openings?.find((o) => o.id === connectionOpeningId);
  if (!wall || !opening || !room || !Number.isFinite(floorOffset)) return null;
  const top = opening.sill,
    bottom = floorOffset,
    drop = top - bottom;
  if (drop <= 0) return null;
  const dx = wall.b[0] - wall.a[0],
    dz = wall.b[1] - wall.a[1];
  const length = Math.hypot(dx, dz);
  if (!length) return null;
  const ux = dx / length,
    uz = dz / length;
  const point = (along, across) => [
    wall.a[0] + ux * along - uz * across,
    wall.a[1] + uz * along + ux * across,
  ];
  const half = wall.t / 2,
    mid = opening.start + opening.width / 2;
  const side = [1, -1].find((s) => pointInPolygon(point(mid, s * (half + 0.05)), room.polygon));
  if (!side) return null;
  const left = opening.start,
    right = left + opening.width;
  const edge = (depth) => [point(left, side * (half + depth)), point(right, side * (half + depth))];
  const risers = Math.max(1, Math.ceil(drop / 0.18)),
    rise = drop / risers;
  const going = 0.3;
  const steps = Array.from({ length: risers - 1 }, (_, i) => {
    const [a, b] = edge(i * going),
      [d, c] = edge((i + 1) * going);
    return { polygon: [a, b, c, d], elevation: top - (i + 1) * rise };
  });
  return {
    openingId: connectionOpeningId,
    top,
    bottom,
    risers,
    rise,
    steps,
    edge: edge(0),
    outward: [-uz * side, ux * side],
    width: opening.width,
    going,
  };
}
