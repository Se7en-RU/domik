import * as THREE from "three";
import { pointInPolygon } from "../lib/dimensions.mjs";
import { upperHeightAt } from "../lib/model.mjs";

const epsilon = 1e-6;
const sorted = (values) =>
  [...new Set(values.map((value) => Math.round(value * 1e6) / 1e6))].sort((a, b) => a - b);

// The surveyed room ceilings end at their room polygons. They intentionally
// do not extend into partitions when exported. Close those strips only in
// the walk view; never extend the exported mesh or create a horizontal lid.
export function createUpperEnvelope(spec, sourceFloor) {
  const { parameters: p } = spec;
  const rooms = spec.rooms.filter((room) => room.floor === 2);
  const corners = rooms.flatMap(({ polygon }) => polygon);
  const southDoor = spec.walls.find(({ id }) => id === "F2-W14");
  const southSide = spec.walls.find(({ id }) => id === "F2-W15");
  const group = new THREE.Group();
  group.name = "Walk-only upper roof junctions";
  group.visible = false;
  if (!corners.length || !southDoor || !southSide) return group;

  // The main and secondary roof planes come from the very same height
  // function as the existing ceilings. Only the previously uncovered
  // strips use their nearest partition centre line as a join.
  const west = Math.min(...corners.map(([x]) => x));
  const north = Math.min(...corners.map(([, z]) => z));
  const south = Math.max(...corners.map(([, z]) => z));
  const mainWidth = p.upperMainWidth ?? 8.82;
  const southWidth = p.upperSouthWidth ?? 5.19;
  const recess = p.upperSouthStart ?? 7.5;
  const joinZ = southDoor.a[1];
  const joinX = southSide.a[0];
  const sourceWalls = sourceFloor.children.filter((mesh) => mesh.userData.kind === "wall");
  const wallCorners = spec.walls
    .filter((wall) => wall.floor === 2)
    .flatMap((wall) => {
      const dx = wall.b[0] - wall.a[0],
        dz = wall.b[1] - wall.a[1];
      const length = Math.hypot(dx, dz);
      if (!length) return [];
      const nx = (-dz * wall.t) / (2 * length),
        nz = (dx * wall.t) / (2 * length);
      return [wall.a, wall.b].flatMap(([x, z]) => [
        [x + nx, z + nz],
        [x - nx, z - nz],
      ]);
    });
  const floorX = sorted([
    ...corners.map(([x]) => x),
    ...wallCorners.map(([x]) => x),
    joinX,
    west,
    mainWidth,
    southWidth,
    ((p.upperHeight - p.leftKneeHeight) * p.leftSlopeRun) /
      (p.technicalUpperHeight - p.leftKneeHeight),
    mainWidth -
      ((p.upperHeight - p.rightKneeHeight) * p.rightSlopeRun) /
        (p.technicalUpperHeight - p.rightKneeHeight),
    southWidth -
      ((p.upperHeight - p.southRightKneeHeight) * (p.southRightSlopeRun ?? p.rightSlopeRun)) /
        (p.technicalUpperHeight - p.southRightKneeHeight),
  ]).filter((x) => x >= west && x <= mainWidth);
  const floorZ = sorted([
    ...corners.map(([, z]) => z),
    ...wallCorners.map(([, z]) => z),
    joinZ,
    recess,
  ]);
  const zoneAt = (x, z) => (z >= joinZ && (x <= joinX || z >= recess) ? "south" : "main");
  const height = (x, z, zone) => upperHeightAt(x, z, p, zone);
  const elevations = (x, z, zone) => [x, height(x, z, zone), z];
  const inside = (x, z) =>
    x >= west && z >= north && z < south && x < (z < recess ? mainWidth : southWidth);
  function quad(out, a, b, c, d) {
    // At a roof knee, one of the transition triangles can collapse to a line.
    function triangle(a, b, c) {
      const ab = new THREE.Vector3().fromArray(b).sub(new THREE.Vector3().fromArray(a));
      const ac = new THREE.Vector3().fromArray(c).sub(new THREE.Vector3().fromArray(a));
      if (ab.cross(ac).lengthSq() > epsilon ** 4) out.push(...a, ...b, ...c);
    }
    triangle(a, b, c);
    triangle(a, c, d);
  }
  function finish(name, positions, color) {
    if (!positions.length) return;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.computeVertexNormals();
    const material = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.96,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.userData = { floor: 2, kind: "walk-roof-junction" };
    mesh.receiveShadow = mesh.castShadow = true;
    mesh.raycast = () => {}; // No selection/collision changes.
    group.add(mesh);
  }
  sourceFloor.updateWorldMatrix(true, true);
  const ceiling = [];
  const ray = new THREE.Raycaster();
  ray.ray.direction.set(0, -1, 0);
  const floorY = sourceFloor.getWorldPosition(new THREE.Vector3()).y;
  const hits = [];
  const hasExistingTop = (x, z, zone) => {
    const y = floorY + height(x, z, zone);
    ray.ray.origin.set(x, y + 0.0003, z);
    ray.far = 0.0006;
    hits.length = 0;
    ray.intersectObjects(sourceWalls, false, hits);
    return hits.some((hit) => hit.face.normal.y > 0.05);
  };
  const zones = [];
  for (let i = 0; i + 1 < floorX.length; i++) {
    zones[i] = [];
    const a = floorX[i],
      b = floorX[i + 1],
      x = (a + b) / 2;
    for (let j = 0; j + 1 < floorZ.length; j++) {
      const c = floorZ[j],
        d = floorZ[j + 1],
        z = (c + d) / 2;
      if (!inside(x, z)) continue;
      const room = rooms.find(({ polygon }) => pointInPolygon([x, z], polygon));
      const zone = room ? (room.id === "F2-ROOM" ? "south" : "main") : zoneAt(x, z);
      zones[i][j] = zone;
      // Matching roof/wall planes meet at an edge; never put another
      // coplanar face over a solid wall's existing top.
      const covered =
        !room &&
        [
          [0.14, 0.14],
          [0.86, 0.14],
          [0.14, 0.86],
          [0.86, 0.86],
        ].every(([u, v]) => hasExistingTop(a + (b - a) * u, c + (d - c) * v, zone));
      if (!room && !covered)
        quad(
          ceiling,
          elevations(a, c, zone),
          elevations(b, c, zone),
          elevations(b, d, zone),
          elevations(a, d, zone),
        );
    }
  }
  // The two roof pitches meet in a step, not an overlapping coplanar plate.
  // This recessed flashing sits inside the partition and blocks diagonal rays.
  const reveal = [];
  function join(x0, z0, x1, z1, a, b) {
    if (!a || !b || a === b) return;
    quad(
      reveal,
      elevations(x0, z0, a),
      elevations(x1, z1, a),
      elevations(x1, z1, b),
      elevations(x0, z0, b),
    );
  }
  for (let i = 0; i + 1 < floorX.length; i++)
    for (let j = 0; j + 1 < floorZ.length; j++) {
      const zone = zones[i][j];
      join(floorX[i + 1], floorZ[j], floorX[i + 1], floorZ[j + 1], zone, zones[i + 1]?.[j]);
      join(floorX[i], floorZ[j + 1], floorX[i + 1], floorZ[j + 1], zone, zones[i][j + 1]);
    }
  finish("Ceiling seams across partitions and stair/hall joint", ceiling, 0xe8dfd3);
  finish("Recessed step between the two roof pitches", reveal, 0xe8dfd3);

  // The north face of W14 and the east face of W15 are in rooms with the
  // main ceiling, but the measured wall meshes terminate at the south roof.
  // Add only the plaster from their current upper edge to that room ceiling.
  // The measured lintel remains the absolute minimum in each door interval.
  const cap = [];
  function addCap(wall, axis, face) {
    const wallStart = wall.a[axis],
      wallEnd = wall.b[axis];
    const breaks = sorted([
      wallStart,
      wallEnd,
      ...(axis === 0 ? floorX : floorZ),
      ...(wall.openings ?? []).flatMap(({ start, width }) => [
        wallStart + start,
        wallStart + start + width,
      ]),
    ]).filter((v) => v >= wallStart && v <= wallEnd);
    for (let i = 0; i + 1 < breaks.length; i++) {
      const a = breaks[i],
        b = breaks[i + 1];
      const position = (v, offset = 0) => (axis === 0 ? [v, face + offset] : [face + offset, v]);
      const midpoint = position((a + b) / 2, axis === 0 ? -0.003 : 0.003);
      const room = rooms.find(({ polygon }) => pointInPolygon(midpoint, polygon));
      if (!room || room.id === "F2-ROOM") continue;
      const opening = (wall.openings ?? []).find(
        (o) => (a + b) / 2 - wallStart > o.start && (a + b) / 2 - wallStart < o.start + o.width,
      );
      const minimum = opening ? opening.sill + opening.height : 0;
      const edge = (v) => {
        const [x, z] = position(v);
        const y = Math.max(minimum, Math.min(wall.height ?? Infinity, height(x, z, "south")));
        return [
          [x, y, z],
          [x, Math.max(y, height(x, z, "main")), z],
        ];
      };
      const [a0, a1] = edge(a),
        [b0, b1] = edge(b);
      quad(cap, a0, b0, b1, a1);
    }
  }
  addCap(southDoor, 0, joinZ - southDoor.t / 2);
  addCap(southSide, 1, joinX + southSide.t / 2);
  finish("Junction infill above south room door and beside shower", cap, 0xe4dbce);
  return group;
}
