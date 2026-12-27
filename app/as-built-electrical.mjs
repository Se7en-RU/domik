import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { electricalMount, MODULE_PITCH } from "../lib/electrical.mjs";
import { pointInPolygon } from "../lib/dimensions.mjs";

// The counts and wall zones are visible on site. Existing project coordinates
// locate the graphic within the zone; they are not as-built measurements.
// In particular, a mounting box does not establish a mechanism or circuit.
const confirmedZones = [
  ["EL-F1-OFF-DESK-MID", 3],
  ["EL-F1-OFF-DESK-LOW", 5],
  ["EL-F1-OFF-03", 2],
  ["EL-F1-KIT-01", 2],
  ["EL-F1-KIT-02", 3],
  ["EL-F1-KIT-06", 2],
  ["EL-F1-KIT-07", 5],
  ["EL-F1-LIV-TV-LOW", 4],
  ["EL-F1-LIV-TV-MID", 4],
  ["EL-F1-LIV-TV-HIGH", 4],
  ["EL-F2-ROOM-DESK-LOW", 5],
  ["EL-F2-ROOM-DESK-MID", 3],
  ["EL-F2-ROOM-02", 3],
  ["EL-F2-ROOM-03", 2],
  ["EL-F2-SHOWER-01", 3],
  ["EL-F2-SHOWER-02", 2],
  ["EL-F2-SW-SHOWER", 1],
  ["EL-F2-HALL-01", 2],
  ["EL-F2-BED-TV-LOW", 4],
  ["EL-F2-BED-TV-MID", 4],
  ["EL-F2-BED-TV-HIGH", 4],
  ["EL-F2-BED-01", 2],
  ["EL-F2-BED-BEDSIDE-LEFT", 4],
  ["EL-F2-BED-BEDSIDE-RIGHT", 4],
  ["EL-F2-CHILD-01", 5],
  ["EL-F2-CHILD-03", 3],
  ["EL-F2-CHILD-TV-LOW", 4],
  ["EL-F2-CHILD-TV-MID", 4],
  ["EL-F2-CHILD-TV-HIGH", 4],
];

// These are two separate findings: the 1+2 at the entrance and the moved
// group next to the narrow window upstairs. Keep design heights as a guide,
// not as surveyed heights. Offsets are centered in the indicated wall return.
const ownerMoves = [
  ["EL-F1-SW-ENTRY", 2, "F1-W06", "F1-ENTRY", "end"],
  ["EL-F1-SW-MASTER", 1, "F1-W06", "F1-ENTRY", "end"],
  ["EL-F2-ROOM-04", 2, "F2-W04", "F2-WIN05", "start"],
];

function movedSwitch(spec, item, wallId, openingId, toward) {
  const room = spec.rooms.find(({ id }) => id === item.roomId);
  const wall = spec.walls.find(({ id }) => id === wallId);
  const opening = wall?.openings?.find(({ id }) => id === openingId);
  if (!room || !wall || !opening || wall.a[1] !== wall.b[1] || wall.a[0] >= wall.b[0]) return;
  const roomEdge = Math[toward === "end" ? "max" : "min"](...room.polygon.map(([x]) => x));
  const openingEdge = opening.start + (toward === "end" ? opening.width : 0);
  return {
    ...item,
    wallId,
    side: -1,
    offset: (roomEdge - wall.a[0] + openingEdge) / 2,
    orientation: "horizontal",
  };
}

/** Observed box groups, never an update to the editable PDF-derived schedule. */
export function observedElectrical(spec) {
  const planned = new Map((spec.electrical?.items ?? []).map((item) => [item.id, item]));
  return [...confirmedZones, ...ownerMoves].flatMap(([id, count, wallId, openingId, toward]) => {
    const source = planned.get(id);
    if (!source) return [];
    const item = wallId ? movedSwitch(spec, source, wallId, openingId, toward) : source;
    if (!item) return [];
    const mounting = { ...item, modules: Array(count).fill("unassigned") };
    const mount = electricalMount(spec, mounting);
    const tangent = new THREE.Vector3(Math.cos(mount.rotation), 0, -Math.sin(mount.rotation));
    const a = item.offset - mount.width / 2;
    const b = item.offset + mount.width / 2;
    if (a < 0 || b > mount.length || item.centerHeight - mount.height / 2 < 0) return [];
    if (
      mount.wall.openings?.some(
        (o) =>
          b > o.start &&
          a < o.start + o.width &&
          item.centerHeight + mount.height / 2 > o.sill &&
          item.centerHeight - mount.height / 2 < o.sill + o.height,
      )
    )
      return [];
    if (
      [-mount.width / 2, mount.width / 2].some((d) => {
        const p = mount.position
          .clone()
          .addScaledVector(tangent, d)
          .addScaledVector(mount.normal, 0.02);
        return !pointInPolygon([p.x, p.z], mount.room.polygon);
      })
    )
      return [];
    return [
      {
        id: "OBS-" + item.id,
        plannedId: item.id,
        roomId: item.roomId,
        wallId: item.wallId,
        count,
        comparison: wallId
          ? "replaced-location"
          : count === source.modules.length
            ? "confirmed-zone"
            : "visible-count-differs",
        placement: wallId ? "opening-relative" : "project-reference",
        provenance: wallId ? "owner" : "observed",
        kind: wallId ? "switch" : "box",
        // Original design placement remains available to compare with the current zone.
        sourcePlacement: source.sourcePlacement,
        vertical: item.orientation === "vertical",
        offset: item.offset,
        mount,
        tangent,
      },
    ];
  });
}

export function electricalLayerVisible(kind, enabled, superseded = false) {
  if (kind === "electrical") return enabled && !superseded;
  if (kind === "observed-electrical") return enabled;
  return undefined;
}

// Viewer only. Group the static parts of outlets and switches while they
// still share their original materials. Keep room-level frustum culling,
// floor-local coordinates (exploded view), and the source of each face.
export function batchElectrical(floors, observations) {
  const replaced = new Set(observations.map(({ plannedId }) => plannedId));
  for (const floor of [floors[1], floors[2]]) {
    const groups = new Map(),
      retired = [];
    floor.updateWorldMatrix(true, true);
    const inverse = floor.matrixWorld.clone().invert();
    floor.traverse((part) => {
      if (!part.isMesh) return;
      const { kind, roomId, electricalId } = part.userData;
      const visible = electricalLayerVisible(kind, true, replaced.has(electricalId));
      if (visible === undefined) return;
      if (!visible) {
        retired.push(part);
        return;
      }
      const key = [kind, roomId, part.material.id, part.castShadow, part.receiveShadow].join("/");
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(part);
    });
    for (const part of retired) part.removeFromParent();
    for (const parts of groups.values()) {
      if (parts.length < 2) continue;
      const geometries = parts.map((part) =>
        part.geometry
          .clone()
          .applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse, part.matrixWorld)),
      );
      const geometry = mergeGeometries(geometries);
      if (!geometry) continue;
      const first = parts[0];
      const { kind, roomId, floor: level } = first.userData;
      const mesh = new THREE.Mesh(geometry, first.material);
      mesh.name = `${roomId} ${kind}`;
      mesh.castShadow = first.castShadow;
      mesh.receiveShadow = first.receiveShadow;
      let end = 0;
      const sources = parts.map((part) => {
        end += (part.geometry.index?.count ?? part.geometry.attributes.position.count) / 3;
        part.removeFromParent();
        return { name: part.name, data: part.userData, end };
      });
      mesh.userData = { kind, floor: level, roomId, sources };
      floor.add(mesh);
    }
  }
}

export function addAsBuiltElectrical(spec, floors) {
  const observations = observedElectrical(spec);
  if (!observations.length) return observations;
  const materials = new Map(
    [...new Set(observations.map(({ mount }) => mount.room.floor))].map((floor) => [
      floor,
      {
        surround: new THREE.MeshStandardMaterial({ color: 0x564f4b, roughness: 0.9 }),
        opening: new THREE.MeshStandardMaterial({ color: 0x272429, roughness: 0.95 }),
      },
    ]),
  );
  const ring = new THREE.RingGeometry(0.022, 0.032, 18);
  const hole = new THREE.CircleGeometry(0.023, 18);
  for (const { mount, id, count, vertical, roomId, wallId, provenance } of observations) {
    const floor = mount.room.floor;
    const { opening, surround } = materials.get(floor);
    const points = new THREE.Group();
    points.name = id;
    points.position.copy(mount.position);
    points.rotation.y = mount.rotation;
    points.userData = { kind: "observed-electrical-group", floor, roomId, wallId, provenance };
    floors[floor].add(points);
    for (let j = 0; j < count; j++) {
      const along = (j - (count - 1) / 2) * MODULE_PITCH;
      for (const [geometry, material, depth] of [
        [hole, opening, 0.0015],
        [ring, surround, 0.003],
      ]) {
        const mark = new THREE.Mesh(geometry, material);
        mark.name = id + "-" + j;
        mark.userData = { kind: "observed-electrical", floor, roomId, wallId, provenance };
        mark.position.set(vertical ? 0 : along, vertical ? -along : 0, depth);
        points.add(mark);
      }
    }
  }
  return observations;
}
