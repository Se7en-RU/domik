import * as THREE from "three";
import { pointInPolygon } from "../lib/dimensions.mjs";
import { roomFloorOffset } from "../lib/layout.mjs";
import type originalSpec from "../lib/house.json";
import type { FurnitureItem, InteriorDesign } from "./interior-design";

type Spec = typeof originalSpec;
type Body = THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
type Room = Spec["rooms"][number];

/** Room-side face ownership is derived from the unmodified model at floor-local coordinates. */
function wallFaces(body: Body, rooms: Room[]) {
  const pos = body.geometry.getAttribute("position");
  const idx = body.geometry.getIndex();
  if (idx || !pos) return [];
  const a = new THREE.Vector3(),
    b = new THREE.Vector3(),
    c = new THREE.Vector3();
  const normal = new THREE.Vector3(),
    tmp = new THREE.Vector3();
  const faces: { start: number; room: string }[] = [];
  for (let i = 0; i + 2 < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, i + 1);
    c.fromBufferAttribute(pos, i + 2);
    normal.subVectors(b, a).cross(tmp.subVectors(c, a)).normalize();
    if (Math.abs(normal.y) > 0.1 || normal.lengthSq() < 0.9) continue;
    const x = (a.x + b.x + c.x) / 3,
      z = (a.z + b.z + c.z) / 3;
    // Small probe covers the surface tolerance, without reaching across the wall.
    const room = [0.015, 0.035, 0.075]
      .map((d) =>
        rooms.find((r) => pointInPolygon([x + normal.x * d, z + normal.z * d], r.polygon)),
      )
      .find(Boolean);
    if (room) faces.push({ start: i, room: room.id });
  }
  return faces;
}

function furnitureMesh(item: FurnitureItem, room: Room, spec: Spec) {
  const group = new THREE.Group();
  group.position.set(item.x, roomFloorOffset(room, spec) + 0.013, item.z);
  group.rotation.y = THREE.MathUtils.degToRad(item.rotation);
  group.name = item.id;
  const [w, h, d] = [item.width, item.height, item.depth];
  const base = new THREE.Color(item.color);
  const surface = new THREE.MeshStandardMaterial({ color: base, roughness: 0.78 });
  const trim = new THREE.MeshStandardMaterial({
    color: base.clone().multiplyScalar(0.65),
    roughness: 0.72,
  });
  const light = new THREE.MeshStandardMaterial({
    color: base.clone().lerp(new THREE.Color(0xffffff), 0.38),
    roughness: 0.84,
  });
  const used = new Set<THREE.Material>();
  const part = (geo: THREE.BufferGeometry, x: number, y: number, z: number, mat = surface) => {
    used.add(mat);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.userData = {
      kind: "furniture",
      floor: room.floor,
      roomId: room.id,
      furnitureId: item.id,
      designFurniture: true,
    };
    m.castShadow = m.receiveShadow = true;
    group.add(m);
  };
  const box = (x: number, y: number, z: number, a: number, b: number, c: number, mat = surface) =>
    part(new THREE.BoxGeometry(a, b, c), x, y, z, mat);
  const legs = (y: number) => {
    for (const x of [-w * 0.39, w * 0.39])
      for (const z of [-d * 0.39, d * 0.39]) box(x, y / 2, z, w * 0.075, y, d * 0.075, trim);
  };
  switch (item.kind) {
    case "sofa":
    case "armchair":
      box(0, h * 0.26, 0, w, h * 0.4, d, trim);
      box(0, h * 0.49, d * 0.06, w * 0.79, h * 0.15, d * 0.82);
      box(0, h * 0.67, -d * 0.41, w, h * 0.66, d * 0.18);
      for (const x of [-w * 0.445, w * 0.445]) box(x, h * 0.45, 0, w * 0.11, h * 0.45, d);
      break;
    case "bed":
      box(0, h * 0.23, 0, w, h * 0.34, d, trim);
      box(0, h * 0.46, d * 0.035, w * 0.96, h * 0.21, d * 0.91, light);
      box(0, h / 2, -d * 0.47, w, h, d * 0.06);
      box(0, h * 0.58, d * 0.15, w * 0.95, h * 0.08, d * 0.64);
      break;
    case "chair":
    case "table":
    case "bench": {
      const seat = item.kind === "chair" ? h * 0.51 : h;
      legs(seat * 0.88);
      box(0, seat * 0.94, 0, w, seat * 0.12, d);
      if (item.kind === "chair") box(0, h * 0.745, -d * 0.445, w, h * 0.51, d * 0.11);
      break;
    }
    case "lamp":
      part(
        new THREE.CylinderGeometry(Math.min(w, d) * 0.43, Math.min(w, d) * 0.47, h * 0.04, 18),
        0,
        h * 0.02,
        0,
        trim,
      );
      part(
        new THREE.CylinderGeometry(Math.min(w, d) * 0.045, Math.min(w, d) * 0.045, h * 0.83, 10),
        0,
        h * 0.44,
        0,
        trim,
      );
      part(
        new THREE.CylinderGeometry(Math.min(w, d) * 0.28, Math.min(w, d) * 0.49, h * 0.21, 18),
        0,
        h * 0.895,
        0,
        light,
      );
      break;
    case "cabinet":
      box(0, h / 2, 0, w, h, d * 0.96);
      for (const x of [-w * 0.25, w * 0.25])
        box(x, h * 0.51, d * 0.49, w * 0.47, h * 0.93, d * 0.02, light);
      for (const x of [-w * 0.045, w * 0.045])
        box(x, h * 0.52, d * 0.51, w * 0.018, h * 0.1, d * 0.02, trim);
      break;
    default:
      box(0, h / 2, 0, w, h, d);
  }
  for (const mat of [surface, trim, light]) if (!used.has(mat)) mat.dispose();
  return group;
}

export function createInteriorScene(root: THREE.Object3D, floors: THREE.Group[], spec: Spec) {
  const rooms = new Map(spec.rooms.map((r) => [r.id, r]));
  const walls: { body: Body; faces: ReturnType<typeof wallFaces> }[] = [];
  const finishes: {
    body: Body;
    original: THREE.Color;
    id: string;
    surface: "floor" | "ceiling";
  }[] = [];
  root.traverse((value) => {
    if (!(value instanceof THREE.Mesh) || !(value.material instanceof THREE.MeshStandardMaterial))
      return;
    const body = value as Body;
    const { kind, roomId, floor } = body.userData;
    if (kind === "wall" && body.userData.wallId) {
      const faces = wallFaces(
        body,
        spec.rooms.filter((r) => r.floor === floor),
      );
      if (faces.length) walls.push({ body, faces });
    } else if ((kind === "room" || kind === "ceiling") && rooms.has(roomId)) {
      finishes.push({
        body,
        original: body.material.color.clone(),
        id: roomId,
        surface: kind === "room" ? "floor" : "ceiling",
      });
    }
  });
  const added: THREE.Group[] = [];
  const clearItems = () => {
    for (const group of added.splice(0)) {
      const materials = new Set<THREE.Material>();
      group.removeFromParent();
      group.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          materials.add(o.material);
        }
      });
      for (const m of materials) m.dispose();
    }
  };
  const paint = (design: InteriorDesign) => {
    for (const { body, original, id, surface } of finishes) {
      const color = design.rooms[id]?.[surface];
      body.material.color.copy(original);
      if (color) body.material.color.set(color);
      if (surface === "floor") body.userData.baseColor = body.material.color.clone();
    }
    for (const { body, faces } of walls) {
      const hasColor = faces.some(({ room }) => Boolean(design.rooms[room]?.walls));
      if (body.material.vertexColors !== hasColor) {
        body.material.vertexColors = hasColor;
        body.material.needsUpdate = true;
      }
      if (!hasColor) {
        body.geometry.deleteAttribute("color");
        continue;
      }
      // Three multiplies material color and vertex color. Compensate for the base
      // material so undecorated neighboring and exterior faces remain unchanged.
      const orig = body.material.color;
      const values = new Float32Array(body.geometry.getAttribute("position").count * 3).fill(1);
      const color = new THREE.Color();
      for (const { start, room } of faces) {
        const value = design.rooms[room]?.walls;
        if (!value) continue;
        color.set(value);
        for (let i = start; i < start + 3; i++) {
          values[i * 3] = color.r / Math.max(orig.r, 0.001);
          values[i * 3 + 1] = color.g / Math.max(orig.g, 0.001);
          values[i * 3 + 2] = color.b / Math.max(orig.b, 0.001);
        }
      }
      const attr = body.geometry.getAttribute("color");
      if (attr) {
        (attr.array as Float32Array).set(values);
        attr.needsUpdate = true;
      } else body.geometry.setAttribute("color", new THREE.BufferAttribute(values, 3));
    }
  };
  return {
    apply(design: InteriorDesign) {
      clearItems();
      paint(design);
      for (const [id, preset] of Object.entries(design.rooms)) {
        const room = rooms.get(id);
        if (!room) continue;
        for (const item of preset.furniture) {
          const object = furnitureMesh(item, room, spec);
          added.push(object);
          floors[room.floor].add(object);
        }
      }
    },
    dispose() {
      clearItems();
      paint({ version: 1, rooms: {} });
    },
  };
}
