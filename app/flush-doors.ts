import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { pointInPolygon } from "../lib/dimensions.mjs";
import { createPorcelainMaterial, mapPorcelainUV } from "./porcelain.ts";
import type spec from "../lib/house.json";

type Spec = typeof spec;
type Wall = Spec["walls"][number];
type Opening = NonNullable<Wall["openings"]>[number];
export type Swing = {
  hinge: "start" | "end";
  toward: "+X" | "-X" | "+Z" | "-Z";
  reverse?: boolean;
  leafWidth?: number;
};
// Схема measurements/step6_ver3.pdf, листы 10–11 (страницы PDF 11–12).
// Петля — относительно a → b стены; X направлена вправо, Z вниз на этих листах.
export const planSwings: Readonly<Record<string, Swing>> = {
  "F1-D01": { hinge: "end", toward: "-X" }, // Д3 · санузел → прихожая
  "F1-D02": { hinge: "start", toward: "+X", reverse: true }, // Д4 · котельная
  "F1-D03": { hinge: "start", toward: "-X", reverse: true, leafWidth: 0.6 }, // Д2 · кладовая
  "F1-D04": { hinge: "start", toward: "-X", reverse: true }, // Д1 · кабинет
  // Owner confirms opening into the boiler room. The eastern hinge leaves
  // the route from the hall unobstructed; handing/finish not survey evidence.
  "F1-EXT02": { hinge: "end", toward: "-Z", leafWidth: 0.9 },
  "F2-D01": { hinge: "end", toward: "+Z", reverse: true }, // Д9 · ванная
  "F2-D02": { hinge: "end", toward: "+X" }, // Д10 · гардероб → спальня
  "F2-D03": { hinge: "end", toward: "-X", reverse: true }, // Д7 · детская
  "F2-D04": { hinge: "end", toward: "+X", reverse: true }, // Д8 · спальня
  "F2-D05": { hinge: "end", toward: "-X" }, // Д6 · душевая → холл
  "F2-D06": { hinge: "end", toward: "+Z", reverse: true }, // Д5 · гостевая
};
const T = 0.04,
  gap = 0.003,
  bottom = 0.022;
const reach = 2.45;
export function layout(w: Wall, o: Opening, swing: Swing) {
  const dx = w.b[0] - w.a[0],
    dz = w.b[1] - w.a[1],
    length = Math.hypot(dx, dz);
  const ux = dx / length,
    uz = dz / length;
  const [sx, sz] = { "+X": [1, 0], "-X": [-1, 0], "+Z": [0, 1], "-Z": [0, -1] }[swing.toward];
  const normal = Math.sign(-uz * sx + ux * sz);
  if (!normal || Math.abs(ux * sx + uz * sz) > 0.001)
    throw new Error("Swing not perpendicular: " + o.id);
  const nx = -uz * normal,
    nz = ux * normal;
  const sign = swing.hinge === "start" ? 1 : -1;
  const width = Math.min(swing.leafWidth ?? 0.8, o.width - 2 * gap);
  const low = o.sill + bottom;
  const high = Math.min(low + 2, o.sill + o.height - gap);
  if (width <= 0.12 || high <= low + 0.1 || w.t < T) return null;
  const edge = (o.width - width) / 2,
    jamb = Math.max(0, edge - gap);
  const u = o.start + (sign > 0 ? edge : o.width - edge);
  // Reversed leaf sits flush on the push side. Its pivot is inside the reveal
  // on the swing-side edge of the leaf, not in the adjoining wall.
  const offset = swing.reverse ? T - w.t / 2 : w.t / 2;
  const center = o.start + o.width / 2;
  return {
    id: o.id,
    floor: w.floor,
    x: w.a[0] + u * ux + offset * nx,
    z: w.a[1] + u * uz + offset * nz,
    ux: sign * ux,
    uz: sign * uz,
    nx,
    nz,
    cx: w.a[0] + center * ux,
    cz: w.a[1] + center * uz,
    width,
    low,
    high,
    jamb,
    header: Math.max(0, o.sill + o.height - high - gap),
  };
}
type Layout = NonNullable<ReturnType<typeof layout>>;
function axis(d: Layout, a: number) {
  return [d.ux * Math.cos(a) + d.nx * Math.sin(a), d.uz * Math.cos(a) + d.nz * Math.sin(a)];
}
export function intersects(d: Layout, a: number, x: number, z: number, radius: number) {
  const [ux, uz] = axis(d, a);
  const dx = x - d.x,
    dz = z - d.z;
  const m = Math.max(0, -(dx * ux + dz * uz), dx * ux + dz * uz - d.width);
  const side = Math.sign(-d.uz * d.nx + d.ux * d.nz);
  const n = Math.max(0, Math.abs(-dx * uz + dz * ux + (side * T) / 2) - T / 2);
  return m * m + n * n < radius * radius;
}
export const doorCasingOverlap = 0.045;
const enamel = 0xf3f1ec;
const silver = 0xd5d9dc;

type Rect = [number, number, number, number];
type Point = [number, number, number];

// Model both faces as one solid leaf: the shallow bevels have real highlights
// and occlusion, while the original 40 mm silhouette and pivot stay untouched.
function paneledLeaf(width: number, height: number, centerZ: number) {
  const pos: number[] = [];
  function quad(a: Point, b: Point, c: Point, d: Point, reverse = false) {
    for (const p of reverse ? [a, d, c, a, c, b] : [a, b, c, a, c, d]) pos.push(...p);
  }
  const points = ([x0, y0, x1, y1]: Rect, z: number): [Point, Point, Point, Point] => [
    [x0, y0, z],
    [x1, y0, z],
    [x1, y1, z],
    [x0, y1, z],
  ];
  const stile = Math.min(0.113, width * 0.16);
  const fields: Rect[] = [
    [stile, height * 0.09, width - stile, height * 0.35],
    [stile, height * 0.425, width - stile, height * 0.936],
  ];
  for (const side of [-1, 1]) {
    const z = centerZ + (side * T) / 2;
    const rect = (r: Rect, d = 0) => quad(...points(r, z - side * d), side < 0);
    let at = 0;
    for (const [x0, y0, x1, y1] of fields) {
      rect([0, at, width, y0]);
      rect([0, y0, x0, y1]);
      rect([x1, y0, width, y1]);
      const profiles = [
        [0, 0],
        [0.0045, 0.0014],
        [0.012, 0.006],
        [0.016, 0.007],
      ].map(([w, d]) => points([x0 + w, y0 + w, x1 - w, y1 - w], z - side * d));
      for (let j = 0; j < profiles.length - 1; j++) {
        const [outside, inside] = [profiles[j], profiles[j + 1]];
        for (let k = 0; k < 4; k++) {
          const n = (k + 1) % 4;
          quad(outside[k], outside[n], inside[n], inside[k], side < 0);
        }
      }
      quad(...profiles[profiles.length - 1], side < 0);
      at = y1;
    }
    rect([0, at, width, height]);
  }
  // Close the four outer edges with outward winding. No extra block/collider.
  const [a, b] = [centerZ - T / 2, centerZ + T / 2];
  quad([0, 0, a], [width, 0, a], [width, 0, b], [0, 0, b]);
  quad([0, height, a], [0, height, b], [width, height, b], [width, height, a]);
  quad([0, 0, a], [0, 0, b], [0, height, b], [0, height, a]);
  quad([width, 0, a], [width, height, a], [width, height, b], [width, 0, b]);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function casingProfile(inner: number, outer: number, high: number) {
  const bevel = 0.002;
  const shape = new THREE.Shape(
    [
      [-outer + bevel, bevel],
      [-outer + bevel, high + 0.056 - bevel],
      [outer - bevel, high + 0.056 - bevel],
      [outer - bevel, bevel],
      [inner + bevel, bevel],
      [inner + bevel, high - bevel],
      [-inner - bevel, high - bevel],
      [-inner - bevel, bevel],
    ].map(([x, y]) => new THREE.Vector2(x, y)),
  );
  return new THREE.ExtrudeGeometry(shape, {
    depth: 0.009,
    bevelEnabled: true,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 2,
    steps: 1,
  });
}
type Entry = {
  d: Layout;
  pivot: THREE.Group;
  frame: THREE.Group;
  frameBounds: THREE.Box3[];
  angle: number;
  target: number;
};
type Walker = { x: number; z: number; ground: number; radius: number; height: number };
function occupiesLeaf(e: Entry, a: number, base: number, p: Walker) {
  const { d } = e;
  return (
    base + d.high > p.ground + 0.105 &&
    base + d.low < p.ground + p.height &&
    intersects(d, a, p.x, p.z, p.radius)
  );
}
function occupiesFrame(e: Entry, base: number, p: Walker) {
  return e.frameBounds.some((b) => {
    if (base + b.max.y <= p.ground + 0.105 || base + b.min.y >= p.ground + p.height) return false;
    const dx = p.x - THREE.MathUtils.clamp(p.x, b.min.x, b.max.x);
    const dz = p.z - THREE.MathUtils.clamp(p.z, b.min.z, b.max.z);
    return dx * dx + dz * dz < p.radius * p.radius;
  });
}
// The plaster infill covers the upper part of the reveal. Trim only
// triangles facing into that opening, never the main wall or its bounds.
function trimReveal(floor: THREE.Group, wall: Wall, opening: Opening, header: number) {
  const high = opening.sill + opening.height;
  const dx = wall.b[0] - wall.a[0],
    dz = wall.b[1] - wall.a[1];
  const length = Math.hypot(dx, dz);
  for (const mesh of floor.children) {
    if (!(mesh instanceof THREE.Mesh) || mesh.userData.wallId !== wall.id || mesh.geometry.index)
      continue;
    const pos = mesh.geometry.attributes.position;
    const along = (i: number) =>
      ((pos.getX(i) - wall.a[0]) * dx + (pos.getZ(i) - wall.a[1]) * dz) / length;
    const end = opening.start + opening.width;
    for (let i = 0; i < pos.count; i += 3) {
      const corners = [i, i + 1, i + 2];
      if (
        ![opening.start, end].some((edge) => corners.every((j) => Math.abs(along(j) - edge) < 1e-5))
      )
        continue;
      if (!corners.every((j) => pos.getY(j) <= high + 1e-5)) continue;
      for (const j of corners) if (Math.abs(pos.getY(j) - high) < 1e-5) pos.setY(j, high - header);
    }
  }
}

export function createFlushDoors(spec: Spec, floors: THREE.Group[], bindings = planSwings) {
  const entries = new Map<string, Entry>();
  const leaves: THREE.Mesh[] = [],
    walls: THREE.Mesh[] = [];
  const finishes: {
    panel: THREE.Mesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>;
    sides: (string | undefined)[];
  }[] = [];

  for (const w of spec.walls)
    for (const o of w.openings ?? []) {
      const swing = bindings[o.id];
      const measuredInterior =
        /^F[12]-D\d+$/.test(o.id) || o.id === spec.garage.connectionOpeningId;
      if (!swing || !measuredInterior || o.kind !== "door") continue;
      const fit = layout(w, o, swing);
      if (!fit) continue;
      const d = fit;
      const pivot = new THREE.Group(),
        frame = new THREE.Group(),
        height = d.high - d.low;
      pivot.name = "FlushDoor:" + d.id;
      pivot.position.set(d.x, d.low, d.z);
      frame.name = "FlushFrame:" + d.id;
      const framePose = new THREE.Matrix4().makeRotationY(-Math.atan2(d.uz, d.ux));
      framePose.setPosition(d.cx, o.sill, d.cz);
      const metal = new THREE.MeshStandardMaterial({
        color: silver,
        roughness: 0.28,
        metalness: 0.68,
      });
      const paint = new THREE.MeshStandardMaterial({ color: enamel, roughness: 0.78 });
      function attach(
        geometry: THREE.BufferGeometry,
        mat: THREE.MeshStandardMaterial,
        name: string,
        kind: "flush-door" | "flush-frame" | "door-casing" | "door-lining",
      ) {
        const mesh = new THREE.Mesh(geometry, mat);
        mesh.name = name + ":" + d.id;
        mesh.userData = { kind, floor: d.floor, doorId: d.id };
        mesh.castShadow = mesh.receiveShadow = true;
        (kind === "flush-door" ? pivot : frame).add(mesh);
        if (kind === "flush-door") leaves.push(mesh);
        return mesh;
      }
      function infill(W: number, H: number, x: number, y: number, plaster: boolean) {
        const baked = framePose.clone().multiply(new THREE.Matrix4().makeTranslation(x, y, 0));
        const geometry = new THREE.BoxGeometry(W, H, w.t).applyMatrix4(baked);
        const mesh = attach(
          geometry,
          plaster
            ? new THREE.MeshStandardMaterial({ color: 0xe4dbce, roughness: 0.86 })
            : paint.clone(),
          plaster ? "DoorWallInfill" : "DoorJamb",
          "flush-frame",
        ) as THREE.Mesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>;
        // The brick/plaster header is not part of the lacquered joinery: keep
        // exact wall color and the existing bedroom material / editor integration.
        if (plaster) {
          // Box order is +X, -X, +Y, -Y, +Z, -Z. Only the underside and
          // both room-facing surfaces are exposed below the wall lintel.
          geometry.setDrawRange(18, 18);
          trimReveal(floors[d.floor], w, o, d.header);
          const sides = [1, -1].map(
            (side) =>
              spec.rooms.find(
                (r) =>
                  r.floor === d.floor &&
                  !r.isVoid &&
                  pointInPolygon(
                    [d.cx - side * d.uz * (w.t / 2 + 0.03), d.cz + side * d.ux * (w.t / 2 + 0.03)],
                    r.polygon,
                  ),
              )?.id,
          );
          mesh.userData.bakedFinishPose = baked;
          mesh.userData.doorFinishRooms = sides;
          finishes.push({ panel: mesh, sides });
        }
      }
      const faceCenter = (-Math.sign(-d.uz * d.nx + d.ux * d.nz) * T) / 2;
      attach(paneledLeaf(d.width, height, faceCenter), paint, "PaneledDoor", "flush-door");
      const jambHeight = o.height - d.header;
      if (d.jamb > 0.0005)
        for (const side of [-1, 1])
          infill(d.jamb, jambHeight, (side * (o.width - d.jamb)) / 2, jambHeight / 2, false);
      if (d.header > 0.0005) infill(o.width, d.header, 0, o.height - d.header / 2, true);

      for (const side of [-1, 1]) {
        // The inner bathroom jamb meets the WC chase without a projecting casing.
        if (d.id === "F2-D01" && side === -1) {
          const tile = createPorcelainMaterial("bath-wall");
          const depth = w.t - T - 0.002;
          const half = d.width / 2 + gap;
          for (const j of [-1, 0, 1]) {
            const geo =
              j === 0
                ? new THREE.BoxGeometry(half * 2, 0.002, depth)
                : new THREE.BoxGeometry(0.002, jambHeight, depth);
            geo.translate(
              j * (half + 0.0008),
              j === 0 ? jambHeight + 0.0008 : jambHeight / 2,
              -(T + 0.002) / 2,
            );
            geo.applyMatrix4(framePose);
            const lining = attach(geo, tile, "TileReveal", "door-lining");
            mapPorcelainUV(lining, floors[d.floor], "bath-wall");
          }
        } else {
          const casing = casingProfile(
            Math.max(d.width / 2 + gap, o.width / 2 - 0.017),
            o.width / 2 + doorCasingOverlap,
            d.high - o.sill + gap,
          );
          if (side < 0) casing.rotateY(Math.PI);
          casing.translate(0, 0, side * (w.t / 2 + 0.001));
          casing.applyMatrix4(framePose);
          attach(casing, paint, "DoorCasing", "door-casing");
        }

        const x = d.width - 0.064;
        const y = Math.min(1.025, height * 0.52);
        const z = faceCenter + (side * T) / 2;
        // Turned rim and recessed centre, all part of the same moving leaf.
        const profile = [
          [0, 0],
          [0.021, 0],
          [0.022, 0.001],
          [0.022, 0.0049],
          [0.021, 0.006],
          [0.012, 0.006],
          [0.011, 0.005],
          [0.0095, 0.005],
          [0.0095, 0.007],
          [0, 0.007],
        ];
        const rosette = new THREE.LatheGeometry(
          profile.map(([r, h]) => new THREE.Vector2(r, h)),
          32,
        );
        rosette.rotateX((side * Math.PI) / 2).translate(x, y, z);
        attach(rosette, metal, "DoorRosette", "flush-door");
        const neck = new THREE.CylinderGeometry(0.009, 0.009, 0.036, 16);
        neck.rotateX(Math.PI / 2).translate(x, y, z + side * 0.023);
        attach(neck, metal, "DoorHandleNeck", "flush-door");
        const lever = new RoundedBoxGeometry(0.114, 0.019, 0.016, 2, 0.007);
        lever.translate(x - 0.046, y, z + side * 0.041);
        attach(lever, metal, "DoorHandleLever", "flush-door");
      }
      pivot.rotation.y = -Math.atan2(d.uz, d.ux);
      floors[d.floor].add(pivot, frame);
      // The thin casing sits on top of existing walls and is cosmetic.
      // Keep exactly the measured infill bounds for moving/walk accessibility.
      const frameBounds = frame.children
        .filter((mesh) => mesh.userData.kind === "flush-frame")
        .map((mesh) => {
          const geometry = (mesh as THREE.Mesh).geometry;
          geometry.computeBoundingBox();
          return geometry.boundingBox!.clone();
        });
      entries.set(d.id, { d, pivot, frame, frameBounds, angle: 0, target: 0 });
    }
  // An imported house may omit a mapped opening. Do not invent its position.
  for (const floor of floors)
    floor.traverse((o) => {
      if (
        o instanceof THREE.Mesh &&
        ["wall", "window", "stair-wall", "slab", "ceiling", "flush-frame"].includes(o.userData.kind)
      )
        walls.push(o);
    });
  const ray = new THREE.Raycaster(),
    point = new THREE.Vector2();
  function target(camera: THREE.Camera, nx: number, ny: number) {
    if (!leaves.length) return;
    camera.updateWorldMatrix(true, false);
    ray.setFromCamera(point.set(nx, ny), camera);
    ray.far = reach;
    const hit = ray
      .intersectObjects(leaves, false)
      .find(
        ({ object }) => object.visible && object.parent?.visible && object.parent.parent?.visible,
      );
    if (!hit) return;
    ray.far = hit.distance - 0.001;
    if (
      ray
        .intersectObjects(walls, false)
        .some((h) => h.object.visible && h.object.parent?.visible !== false)
    )
      return;
    return hit.object.userData.doorId as string;
  }
  return {
    entries,
    target,
    paint(rooms: Readonly<Record<string, { walls?: string }>>) {
      const base = new THREE.Color(0xe4dbce),
        color = new THREE.Color();
      for (const { panel, sides } of finishes) {
        const material = panel.material;
        const tints = sides.map((id) => (id ? rooms[id]?.walls : undefined));
        const tinted = tints.some(Boolean);
        if (tinted) {
          const { normal: normals, position: positions } = panel.geometry.attributes;
          const values = new Float32Array(normals.count * 3);
          const faceAxis = new THREE.Vector3(0, 0, 1);
          const center = new THREE.Vector3();
          if (panel.userData.bakedFinishPose) {
            faceAxis.transformDirection(panel.userData.bakedFinishPose);
            center.setFromMatrixPosition(panel.userData.bakedFinishPose);
          }
          const sideColors = tints.map((tint) => (tint ? new THREE.Color(tint) : base));
          const vertex = new THREE.Vector3();
          for (let i = 0; i < normals.count; i++) {
            // Derive edge tint from the two actual faces. An unpainted bevel
            // would leave a bright beige stripe beside a darker painted leaf.
            vertex.fromBufferAttribute(positions, i).sub(center);
            const t = THREE.MathUtils.clamp(
              vertex.dot(faceAxis) / panel.geometry.parameters.depth + 0.5,
              0,
              1,
            );
            color.copy(sideColors[1]).lerp(sideColors[0], t);
            color.toArray(values, 3 * i);
          }
          panel.geometry.setAttribute("color", new THREE.BufferAttribute(values, 3));
          material.color.set(0xffffff);
        } else {
          panel.geometry.deleteAttribute("color");
          material.color.copy(base);
        }
        if (material.vertexColors !== tinted) {
          material.vertexColors = tinted;
          material.needsUpdate = true;
        }
      }
    },
    setShown(show: boolean, player?: Walker) {
      let changed = false;
      for (const e of entries.values()) {
        const base = floors[e.d.floor].position.y;
        // Re-enable each free doorway independently. Keep this one hidden
        // until the walker clears its frame or its saved position.
        const visible =
          show &&
          (e.pivot.visible ||
            !player ||
            (!occupiesLeaf(e, e.angle, base, player) && !occupiesFrame(e, base, player)));
        if (e.pivot.visible !== visible) changed = true;
        e.pivot.visible = e.frame.visible = visible;
      }
      return changed;
    },
    toggle(id: string) {
      const e = entries.get(id);
      if (e?.pivot.visible) e.target = e.target === 0 ? Math.PI / 2 : 0;
    },
    blocks(x: number, z: number, ground: number, r: number) {
      const player = { x, z, ground, radius: r, height: 1.64 };
      for (const e of entries.values()) {
        if (e.pivot.visible && occupiesLeaf(e, e.angle, floors[e.d.floor].position.y, player))
          return true;
      }
      return false;
    },
    advance(seconds: number, player?: THREE.Vector3) {
      let changed = false;
      for (const e of entries.values()) {
        if (!e.pivot.visible) continue;
        const { d, pivot } = e,
          step = THREE.MathUtils.clamp(e.target - e.angle, -seconds * 3.1, seconds * 3.1);
        if (!step) continue;
        const count = Math.ceil(Math.abs(step) / 0.025),
          base = floors[d.floor].position.y;
        for (let i = 0; i < count; i++) {
          const a = e.angle + step / count;
          // Pause before touching the pedestrian; resume after they move away.
          if (
            player &&
            player.y > base + d.low &&
            player.y < base + d.high + 0.3 &&
            intersects(d, a, player.x, player.z, 0.18)
          )
            break;
          e.angle = Math.abs(e.target - a) < 1e-8 ? e.target : a;
          const [ux, uz] = axis(d, e.angle);
          pivot.rotation.y = -Math.atan2(uz, ux);
          pivot.updateWorldMatrix(true, true);
          changed = true;
        }
      }
      return changed;
    },
  };
}
