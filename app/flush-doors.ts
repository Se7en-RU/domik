import * as THREE from "three";
import { pointInPolygon } from "../lib/dimensions.mjs";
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
      if (!swing || !/^F[12]-D\d+$/.test(o.id) || o.kind !== "door") continue;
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
        color: 0x282624,
        roughness: 0.48,
        metalness: 0.48,
      });
      function box(
        W: number,
        H: number,
        D: number,
        x: number,
        y: number,
        z: number,
        mat: THREE.MeshStandardMaterial,
        fixed = false,
      ) {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), mat);
        mesh.position.set(x, y, z);
        mesh.userData = {
          kind: fixed ? "flush-frame" : "flush-door",
          floor: d.floor,
          doorId: d.id,
        };
        mesh.castShadow = mesh.receiveShadow = true;
        if (fixed) {
          // The measured wall's vertices are already in floor coordinates.
          // Bake infill vertices to the same Float32 grid before rasterization:
          // separate GPU transforms at a shared edge can leave a one-pixel crack.
          const local = mesh.matrix.compose(mesh.position, mesh.quaternion, mesh.scale);
          const baked = framePose.clone().multiply(local);
          mesh.geometry.applyMatrix4(baked);
          mesh.userData.bakedFinishPose = baked;
          mesh.position.set(0, 0, 0);
          mesh.updateMatrix();
        }
        (fixed ? frame : pivot).add(mesh);
        if (!fixed) leaves.push(mesh);
        return mesh;
      }
      // Mesh and collision rectangle share this hinge-relative thickness.
      const faceCenter = (-Math.sign(-d.uz * d.nx + d.ux * d.nz) * T) / 2;
      const plaster = () => new THREE.MeshStandardMaterial({ color: 0xe4dbce, roughness: 0.86 });
      const panel = box(d.width, height, T, d.width / 2, height / 2, faceCenter, plaster());
      panel.name = "FlushPanel:" + d.id;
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
      const matchWall = (body: (typeof finishes)[number]["panel"]) => {
        finishes.push({ panel: body, sides });
        body.userData.doorFinishRooms = sides;
      };
      matchWall(panel);
      // A continuous wall plane on both sides. The full-width head has no
      // vertical internal joins above the leaf; keep only the leaf clearances.
      const jambHeight = o.height - d.header;
      if (d.jamb > 0.0005)
        for (const side of [-1, 1]) {
          matchWall(
            box(
              d.jamb,
              jambHeight,
              w.t,
              (side * (o.width - d.jamb)) / 2,
              jambHeight / 2,
              0,
              plaster(),
              true,
            ),
          );
        }
      if (d.header > 0.0005)
        matchWall(box(o.width, d.header, w.t, 0, o.height - d.header / 2, 0, plaster(), true));

      for (const side of [-1, 1]) {
        box(0.022, 0.032, 0.048, d.width - 0.07, 1.025, faceCenter + side * (T / 2 + 0.024), metal);
        box(
          0.112,
          0.019,
          0.019,
          d.width - 0.115,
          1.025,
          faceCenter + side * (T / 2 + 0.049),
          metal,
        );
      }
      pivot.rotation.y = -Math.atan2(d.uz, d.ux);
      floors[d.floor].add(pivot, frame);
      const frameBounds = frame.children.map((mesh) => {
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
