import * as THREE from "three";
import { pointInPolygon } from "../lib/dimensions.mjs";
import type originalSpec from "../lib/house.json";

type Spec = typeof originalSpec;
type Finish = "oak" | "olive" | "plaster" | "ceiling";
const ROOM = "F2-BED";
const PERIOD = 16;
const BOARD = 0.095;
const ROTATION = Math.SQRT1_2;

function hash(x: number, y: number) {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function texture(data: Uint8Array, size: number, color = false) {
  const result = new THREE.DataTexture(data, size, size);
  result.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  result.wrapS = result.wrapT = THREE.RepeatWrapping;
  result.minFilter = THREE.LinearMipmapLinearFilter;
  result.magFilter = THREE.LinearFilter;
  result.generateMipmaps = true;
  result.anisotropy = 8;
  result.needsUpdate = true;
  return result;
}

function oakTextures() {
  const size = 512;
  const color = new Uint8Array(size * size * 4);
  const relief = new Uint8Array(color.length);
  const modulo = (value: number, period: number) => ((value % period) + period) % period;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const u = ((px + 0.5) * PERIOD) / size;
      const v = ((py + 0.5) * PERIOD) / size;
      const x = Math.floor(u),
        y = Math.floor(v);
      const n = (x + y) % 8;
      const horizontal = n < 4;
      const run = horizontal ? n + u - x : n - 4 + v - y;
      const width = horizontal ? v - y : u - x;
      const i = modulo(horizontal ? x - n : x, PERIOD);
      const j = modulo(horizontal ? y : y - (n - 4), PERIOD);
      const seed = hash(i, j);
      const seam = Math.min(run, 4 - run, width, 1 - width);
      const joint = 1 - THREE.MathUtils.smoothstep(seam, 0.009, 0.038);
      const vary = (seed - 0.5) * 23;
      const twist =
        Math.sin(run * 1.75 + seed * 12) * 0.18 + Math.sin(run * 4.1 + width * 2) * 0.05;
      const along = width * 8 + twist + seed * 17;
      const annual = Math.sin(along * Math.PI * 2);
      const fibres = Math.sin(along * 24 + Math.sin(run * 6 + seed * 4) * 0.45);
      const pores = (hash(px, py) - 0.5) * 3.8;
      const grain = 3.8 * annual + 1.2 * fibres + pores;
      const poreRidge = 121 + 7 * annual + 3 * fibres + pores - 29 * joint;
      const offset = (py * size + px) * 4;
      color.set(
        [
          181 + vary + grain - 31 * joint,
          145 + vary * 0.9 + grain - 27 * joint,
          105 + vary * 0.67 + grain * 0.8 - 21 * joint,
          255,
        ],
        offset,
      );
      relief.set([poreRidge, poreRidge, poreRidge, 255], offset);
    }
  }
  return { map: texture(color, size, true), bumpMap: texture(relief, size) };
}

function plasterTexture() {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const base = 125 + 34 * (hash(i, j) - 0.5) + 10 * (hash(i >> 2, j >> 2) - 0.5);
      data.set([base, base, base, 255], (i + j * size) * 4);
    }
  }
  return texture(data, size);
}

function clipAxis(poly: THREE.Vector3[], axis: "x" | "z", bound: number, lower: boolean) {
  const clipped: THREE.Vector3[] = [];
  for (let i = 0; i < poly.length; i++) {
    const current = poly[i],
      previous = poly[(i + poly.length - 1) % poly.length];
    const inside = lower ? current[axis] >= bound : current[axis] <= bound;
    const wasInside = lower ? previous[axis] >= bound : previous[axis] <= bound;
    if (inside !== wasInside)
      clipped.push(
        previous.clone().lerp(current, (bound - previous[axis]) / (current[axis] - previous[axis])),
      );
    if (inside) clipped.push(current);
  }
  return clipped;
}

export function createBedroomSurfaces(root: THREE.Object3D, spec: Spec) {
  const room = spec.rooms.find(({ id }) => id === ROOM);
  if (!room) return { apply(_active: boolean) {}, dispose() {} };
  const accentX = Math.max(...room.polygon.map(([x]) => x));
  const overlays: THREE.Group[] = [];
  const mats = new Map<Finish, THREE.MeshStandardMaterial>();
  let plaster: THREE.DataTexture | undefined;
  const owned = new Set<THREE.Texture>();
  const sources: THREE.Mesh[] = [];
  const upward = new THREE.Vector3(0, 1, 0);
  root.traverse((object) => {
    if (
      object instanceof THREE.Mesh &&
      object.userData.floor === room.floor &&
      ((object.userData.roomId === ROOM && ["room", "ceiling"].includes(object.userData.kind)) ||
        (object.userData.kind === "wall" && object.userData.wallId))
    )
      sources.push(object);
  });
  const a = new THREE.Vector3(),
    b = new THREE.Vector3(),
    c = new THREE.Vector3();
  const normal = new THREE.Vector3(),
    scratch = new THREE.Vector3();

  function material(finish: Finish) {
    let source = mats.get(finish);
    if (source) return source;
    if (finish === "oak") {
      const maps = oakTextures();
      owned.add(maps.map);
      owned.add(maps.bumpMap);
      source = new THREE.MeshStandardMaterial({
        ...maps,
        color: 0xffffff,
        metalness: 0,
        roughness: 0.74,
        bumpScale: 0.012,
        side: THREE.DoubleSide,
      });
    } else {
      if (!plaster) {
        plaster = plasterTexture();
        owned.add(plaster);
      }
      source = new THREE.MeshStandardMaterial({
        color: finish === "olive" ? 0x777d5d : finish === "ceiling" ? 0xf3efe4 : 0xe9dfce,
        roughness: 0.97,
        bumpMap: plaster,
        bumpScale: finish === "ceiling" ? 0.003 : 0.009,
        side: THREE.DoubleSide,
      });
    }
    source.name = `Bedroom ${finish}`;
    mats.set(finish, source);
    return source;
  }

  for (const body of sources) {
    const { kind } = body.userData;
    const pos = body.geometry.getAttribute("position");
    if (!pos || body.geometry.getIndex()) continue;
    const limits = new Map<string, [number, number]>();
    const pointKey = (x: number, z: number) => `${x.toFixed(5)}:${z.toFixed(5)}`;
    if (kind !== "wall") {
      for (let i = 0; i < pos.count; i++) {
        const key = pointKey(pos.getX(i), pos.getZ(i)),
          y = pos.getY(i);
        const entry = limits.get(key) ?? [Infinity, -Infinity];
        limits.set(key, [Math.min(entry[0], y), Math.max(entry[1], y)]);
      }
    }
    const byFinish = new Map<Finish, { positions: number[]; normals: number[]; uvs: number[] }>();
    for (let i = 0; i + 2 < pos.count; i += 3) {
      a.fromBufferAttribute(pos, i);
      b.fromBufferAttribute(pos, i + 1);
      c.fromBufferAttribute(pos, i + 2);
      normal.subVectors(b, a).cross(scratch.subVectors(c, a)).normalize();
      if (normal.lengthSq() < 0.99) continue;
      const x = (a.x + b.x + c.x) / 3,
        z = (a.z + b.z + c.z) / 3;
      let triangles: THREE.Vector3[] = [a, b, c];
      let finish: Finish;
      let direction: THREE.Vector3;
      if (kind === "wall") {
        if (Math.abs(normal.y) > 0.1) continue;
        // A structural triangle can span several rooms. Clip against the
        // bedroom's edge coordinates before marking the inward-facing portion.
        const axis = Math.abs(normal.x) > Math.abs(normal.z) ? "z" : "x";
        const along = [a[axis], b[axis], c[axis]];
        const min = Math.min(...along),
          max = Math.max(...along);
        const breakpoints = [
          min,
          ...new Set(
            room.polygon
              .map(([rx, rz]) => (axis === "x" ? rx : rz))
              .filter((value) => value > min && value < max),
          ),
          max,
        ].sort((a, b) => a - b);
        triangles = [];
        for (let edge = 0; edge + 1 < breakpoints.length; edge++) {
          const lo = breakpoints[edge],
            hi = breakpoints[edge + 1];
          if (hi - lo < 0.0001) continue;
          const middle = (lo + hi) / 2;
          const px = axis === "x" ? middle : x;
          const pz = axis === "z" ? middle : z;
          if (
            ![0.012, 0.028, 0.055].some((d) =>
              pointInPolygon([px + normal.x * d, pz + normal.z * d], room.polygon),
            )
          )
            continue;
          const clipped = clipAxis(clipAxis([a, b, c], axis, lo, true), axis, hi, false);
          for (let k = 1; k + 1 < clipped.length; k++)
            triangles.push(clipped[0], clipped[k], clipped[k + 1]);
        }
        if (!triangles.length) continue;
        finish = Math.abs(x - accentX) < 0.08 && normal.x < -0.8 ? "olive" : "plaster";
        direction = normal;
      } else {
        const isFloor = kind === "room";
        if (
          Math.abs(normal.y) < 0.3 ||
          [a, b, c].some(
            (p) => Math.abs(p.y - limits.get(pointKey(p.x, p.z))![isFloor ? 1 : 0]) > 0.002,
          )
        )
          continue;
        finish = isFloor ? "oak" : "ceiling";
        if (normal.y > 0 !== isFloor) normal.negate();
        direction = isFloor ? upward : normal;
      }
      const attrs = byFinish.get(finish) ?? { positions: [], normals: [], uvs: [] };
      byFinish.set(finish, attrs);
      const originalCross = scratch.subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
      if (originalCross.dot(normal) < 0) triangles.reverse();
      for (const p of triangles) {
        attrs.positions.push(
          p.x + direction.x * 0.0014,
          p.y + direction.y * 0.0014,
          p.z + direction.z * 0.0014,
        );
        attrs.normals.push(normal.x, normal.y, normal.z);
        if (finish === "oak") {
          const tile = BOARD * PERIOD;
          attrs.uvs.push(((p.x + p.z) * ROTATION) / tile, ((p.z - p.x) * ROTATION) / tile);
        } else if (kind === "wall") {
          attrs.uvs.push((p.x * normal.z - p.z * normal.x) / 0.7, p.y / 0.7);
        } else {
          attrs.uvs.push(p.x / 0.7, p.z / 0.7);
        }
      }
    }
    if (!byFinish.size) continue;
    const layer = new THREE.Group();
    layer.name = "Bedroom finish layer";
    layer.userData = { bedroomFinish: true };
    layer.visible = false;
    for (const [finish, { positions, normals, uvs }] of byFinish) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
      geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
      geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
      const overlay = new THREE.Mesh(geometry, material(finish));
      overlay.name = `F2-BED ${finish}`;
      overlay.userData = {
        floor: room.floor,
        roomId: ROOM,
        kind: kind === "room" ? "floor-finish" : kind,
        bedroomFinish: true,
      };
      overlay.receiveShadow = true;
      overlay.raycast = () => {};
      layer.add(overlay);
    }
    body.add(layer);
    overlays.push(layer);
  }

  return {
    apply(active: boolean) {
      for (const layer of overlays) layer.visible = active;
    },
    dispose() {
      for (const layer of overlays) {
        layer.removeFromParent();
        layer.traverse((object) => {
          if (object instanceof THREE.Mesh) object.geometry.dispose();
        });
      }
      for (const mat of mats.values()) mat.dispose();
      for (const map of owned) map.dispose();
    },
  };
}
