import * as THREE from "three";
import { pointInPolygon } from "../lib/dimensions.mjs";
import type originalSpec from "../lib/house.json";
import { sconceWallIrradiance, wallChart } from "./bedroom-fixtures";
import { floorSeams } from "./floor-seams";
import {
  createPorcelainMaterial,
  porcelainUV,
  tiledFloor,
  wetWall,
  type Porcelain,
} from "./porcelain";

type Spec = typeof originalSpec;
type Finish = Porcelain | "oak" | "garage-tile" | "olive" | "plaster" | "ceiling";
const ROOM = "F2-BED";
const PERIOD = 16;
const BOARD = 0.095;
const ROTATION = Math.SQRT1_2;
const FINISH_LIFT = 0.0014;
const oakUV = (x: number, z: number) => [
  ((x + z) * ROTATION) / (BOARD * PERIOD),
  ((z - x) * ROTATION) / (BOARD * PERIOD),
];
const tileUV = (x: number, z: number) => [x / 1.5, z / 1.5];
const plasterWallUV = (p: THREE.Vector3, normal: THREE.Vector3) => [
  (p.x * normal.z - p.z * normal.x) / 1.88,
  p.y / 1.88,
];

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

const mod = (value: number, period: number) => ((value % period) + period) % period;

function noise(x: number, y: number, salt: number, period = 0) {
  const xi = Math.floor(x),
    yi = Math.floor(y);
  const a = x - xi,
    b = y - yi;
  const u = a * a * (3 - 2 * a),
    v = b * b * (3 - 2 * b);
  // Wrap the four lattice corners once. Most board samples do not wrap.
  const x0 = (period ? mod(xi, period) : xi) + salt;
  const x1 = (period ? mod(xi + 1, period) : xi + 1) + salt;
  const y0 = (period ? mod(yi, period) : yi) + salt * 13;
  const y1 = (period ? mod(yi + 1, period) : yi + 1) + salt * 13;
  const lo = THREE.MathUtils.lerp(hash(x0, y0), hash(x1, y0), u);
  const hi = THREE.MathUtils.lerp(hash(x0, y1), hash(x1, y1), u);
  return THREE.MathUtils.lerp(lo, hi, v);
}

// Central differences from a wrapped heightfield are tangent-space slopes,
// so the grain turns with each herringbone board and the bevel responds to light.
function normalTexture(height: Float32Array, size: number, gain: number) {
  const pixels = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    const previous = ((y + size - 1) % size) * size,
      next = ((y + 1) % size) * size;
    const row = y * size;
    for (let x = 0; x < size; x++) {
      const dx =
        (height[row + (x === 0 ? size - 1 : x - 1)] - height[row + (x === size - 1 ? 0 : x + 1)]) *
        gain;
      const dy = (height[previous + x] - height[next + x]) * gain;
      const len = Math.hypot(dx, dy, 1);
      const offset = (y * size + x) * 4;
      pixels[offset] = 128 + (dx / len) * 127;
      pixels[offset + 1] = 128 + (dy / len) * 127;
      pixels[offset + 2] = 128 + (1 / len) * 127;
      pixels[offset + 3] = 255;
    }
  }
  return texture(pixels, size);
}

function oakTextures() {
  const size = 768;
  const color = new Uint8Array(size * size * 4);
  const rough = new Uint8Array(color.length);
  const height = new Float32Array(size * size);
  const directionSize = 384;
  const direction = new Uint8Array(directionSize * directionSize * 4);
  // The atlas repeats a fixed grid of board starts. Compute their colour
  // and knot parameters once, not for each of the 589,824 texels.
  const boards = Array.from({ length: PERIOD * PERIOD }, (_, index) => {
    const i = index % PERIOD,
      j = Math.floor(index / PERIOD);
    return {
      salt: 39 + i * 19 + j * 57,
      seed: hash(i, j),
      boardColor: (noise(i * 5, j * 5, 517) - 0.5) * 19,
      warm: (hash(i + 73, j - 13) - 0.5) * 18,
      knotX: 0.38 + hash(i, j + 141) * 3.2,
      knotY: 0.18 + hash(i + 111, j) * 0.64,
    };
  });
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const u = ((px + 0.5) * PERIOD) / size,
        v = ((py + 0.5) * PERIOD) / size;
      const x = Math.floor(u),
        y = Math.floor(v);
      const n = (x + y) % 8;
      const horizontal = n < 4;
      const run = horizontal ? n + u - x : n - 4 + v - y;
      const width = horizontal ? v - y : u - x;
      const i = mod(horizontal ? x - n : x, PERIOD);
      const j = mod(horizontal ? y : y - (n - 4), PERIOD);
      const { salt, seed, boardColor, warm, knotX, knotY } = boards[j * PERIOD + i];
      const seam = Math.min(run, 4 - run, width, 1 - width);
      const joint = 1 - THREE.MathUtils.smoothstep(seam, 0.006, 0.032);
      const bevel = 1 - THREE.MathUtils.smoothstep(seam, 0.015, 0.057);
      const kink = (noise(run * 0.78, width * 2.8, salt) - 0.5) * 0.15;
      let knotAmount = 0,
        rings = 0;
      if (seed > 0.68) {
        const dist = Math.hypot((run - knotX) * 2.2, (width - knotY) * 8.6);
        knotAmount = Math.exp(-dist * 1.15);
        rings = Math.sin(dist * 16 + seed * 8) * knotAmount;
      }
      const annual = noise(run * 0.64, (width + kink + rings * 0.04) * 21, salt + 19);
      const vessels = noise(run * 4.8, (width + kink * 0.75) * 56, salt + 27);
      const fibre = noise(run * 1.3, (width + kink) * 84, salt + 3);
      const rayFleck = Math.max(0, noise(run * 16, width * 29, salt + 11) - 0.74) * 17;
      const pore = Math.max(0, 0.28 - vessels);
      const grain =
        (annual - 0.5) * 16 +
        (fibre - 0.5) * 11 -
        pore * 21 +
        rayFleck -
        14 * knotAmount +
        4 * rings;
      const k = py * size + px,
        offset = k * 4;
      const joinDark = 12 * joint + 4 * bevel;
      color.set(
        [
          194 + boardColor * 1.28 + warm * 0.35 + grain * 1.22 - joinDark,
          152 + boardColor + grain * 1.22 - joinDark,
          102 + boardColor * 0.85 - warm * 0.73 + grain - joinDark * 0.82,
          255,
        ],
        offset,
      );
      const roughness = Math.round(175 + 31 * seed + 17 * (annual - 0.5) + 38 * joint);
      rough.set([roughness, roughness, roughness, 255], offset);
      height[k] =
        (annual - 0.5) * 0.047 +
        (fibre - 0.5) * 0.029 -
        pore * 0.115 -
        bevel * 0.134 -
        joint * 0.064;
    }
  }
  // Three encodes the anisotropy direction in RG. Derive it from the same
  // herringbone cell as the grain; reduce the strength around each board edge.
  for (let y = 0; y < directionSize; y++) {
    for (let x = 0; x < directionSize; x++) {
      const u = ((x + 0.5) * PERIOD) / directionSize;
      const v = ((y + 0.5) * PERIOD) / directionSize;
      const i = Math.floor(u),
        j = Math.floor(v);
      const n = (i + j) % 8;
      const horizontal = n < 4;
      const run = horizontal ? n + u - i : n - 4 + v - j;
      const width = horizontal ? v - j : u - i;
      const seam = Math.min(run, 4 - run, width, 1 - width);
      const strength = THREE.MathUtils.smoothstep(seam, 0.012, 0.11) * 224;
      direction.set(
        [horizontal ? 255 : 128, horizontal ? 128 : 255, strength, 255],
        (x + y * directionSize) * 4,
      );
    }
  }
  return {
    map: texture(color, size, true),
    roughnessMap: texture(rough, size),
    normalMap: normalTexture(height, size, 3.7),
    anisotropyMap: texture(direction, directionSize),
  };
}

// A repeating two-by-two modular porcelain tile. Keep the grout and slate
// relief at real scale, softly filtered at oblique angles.
function garageTextures() {
  const size = 256;
  const color = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (2 * (x + 0.5)) / size,
        v = (2 * (y + 0.5)) / size;
      const fx = u % 1,
        fy = v % 1;
      const edge = Math.min(fx, 1 - fx, fy, 1 - fy);
      const grout = 1 - THREE.MathUtils.smoothstep(edge, 0.002, 0.008);
      const slate =
        69 +
        (noise(u * 3, v * 3, 73, 6) - 0.5) * 13 +
        (noise(u * 17, v * 13, 69) - 0.5) * 5 +
        (hash(x, y) - 0.5) * 4;
      const tint = (hash(Math.floor(u), Math.floor(v)) - 0.5) * 7;
      const t = THREE.MathUtils.lerp(slate + tint, 47, grout);
      const k = x + y * size;
      color.set([t, t + 1, t + 2, 255], k * 4);
      height[k] = (slate - 68) * 0.006 - grout * 0.11;
    }
  }
  return { map: texture(color, size, true), normalMap: normalTexture(height, size, 2.5) };
}

function limewashTextures() {
  const size = 256;
  const cloud = new Uint8Array(size * size * 4);
  const scatter = new Uint8Array(cloud.length);
  const height = new Float32Array(size * size);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const u = i / size;
      const v = j / size;
      const mineral = noise(u * 5, v * 5, 13, 5);
      const pass = noise(
        u * 16 + (mineral - 0.5) * 0.75,
        v * 16 + 0.4 * Math.sin(u * Math.PI * 2),
        63,
        16,
      );
      const dust = noise(u * 68, v * 68, 26, 68);
      const k = i + j * size;
      // Variation from material and trowel density is mostly in the broad
      // rough lobe, not dark, high-contrast procedural stains on the wall.
      const tone = 244 + (mineral - 0.5) * 3.5 + (dust - 0.5) * 3.0;
      const matte = 241 + (pass - 0.5) * 11 + (mineral - 0.5) * 7;
      cloud.set([tone + 1, tone, tone - 1.8, 255], k * 4);
      scatter.set([0, matte, 0, 255], k * 4);
      height[k] = (pass - 0.5) * 0.015 + (dust - 0.5) * 0.019;
    }
  }
  return {
    map: texture(cloud, size, true),
    roughnessMap: texture(scatter, size),
    normalMap: normalTexture(height, size, 1.75),
  };
}

export function clipAxis(poly: THREE.Vector3[], axis: "x" | "z", bound: number, lower: boolean) {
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

export function createReferenceSurfaces(root: THREE.Object3D, spec: Spec) {
  const room = spec.rooms.find(({ id }) => id === ROOM);
  const accentX = room ? Math.max(...room.polygon.map(([x]) => x)) : Infinity;
  const overlays: { layer: THREE.Group; roomId: string; kind: string }[] = [];
  const floorFaces = new Map<
    string,
    {
      height: number;
      overlay: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
      standard: THREE.MeshStandardMaterial;
      proposed: THREE.MeshStandardMaterial;
    }
  >();
  const mats = new Map<string, THREE.MeshStandardMaterial>();
  let plaster: ReturnType<typeof limewashTextures> | undefined;
  const owned = new Set<THREE.Texture>();
  const decoratedRooms = spec.rooms.filter((r) => r.id === ROOM || wetWall(r.id));
  const sources: { body: THREE.Mesh; roomId: string }[] = [];
  const floorFinish = (id: string): Finish =>
    id === spec.garage.roomId ? "garage-tile" : tiledFloor(id) ? "stone-floor" : "oak";
  const porcelain = (finish: Finish): finish is Porcelain =>
    finish === "stone-floor" || finish === "bath-wall" || finish === "boiler-wall";
  const floorUV = (finish: Finish, x: number, z: number) =>
    finish === "garage-tile"
      ? tileUV(x, z)
      : finish === "stone-floor"
        ? porcelainUV(finish, new THREE.Vector3(x, 0, z), upward)
        : oakUV(x, z);

  const singleFinishes: { mesh: THREE.Mesh; owner: string }[] = [];
  const doorSurfaces: THREE.Mesh<THREE.BoxGeometry>[] = [];
  const upward = new THREE.Vector3(0, 1, 0);
  root.traverse((object) => {
    if (
      object instanceof THREE.Mesh &&
      object.geometry instanceof THREE.BoxGeometry &&
      object.userData.doorFinishRooms?.some((id: string) => id === ROOM || wetWall(id))
    )
      doorSurfaces.push(object);
    if (!(object instanceof THREE.Mesh)) return;
    const { kind, floor, roomId, wallId } = object.userData;
    if (kind === "garage-step" || kind === "garage-riser") {
      // Continue the garage tile grid over the tread and down its vertical faces.
      object.updateMatrix();
      const { position, normal, uv } = object.geometry.attributes;
      const p = new THREE.Vector3(),
        n = new THREE.Vector3();
      for (let i = 0; i < position.count; i++) {
        p.fromBufferAttribute(position, i).applyMatrix4(object.matrix);
        n.fromBufferAttribute(normal, i).transformDirection(object.matrix);
        const [u, v] =
          Math.abs(n.y) > 0.7 ? tileUV(p.x, p.z) : tileUV(Math.abs(n.x) > 0.7 ? p.z : p.x, p.y);
        uv.setXY(i, u, v);
      }
      singleFinishes.push({ mesh: object, owner: roomId });
    } else if (kind === "wall" && wallId) {
      for (const r of decoratedRooms)
        if (r.floor === floor) sources.push({ body: object, roomId: r.id });
    } else if (kind === "room" || (kind === "ceiling" && roomId === ROOM)) {
      sources.push({ body: object, roomId });
    }
  });
  const a = new THREE.Vector3(),
    b = new THREE.Vector3(),
    c = new THREE.Vector3();
  const normal = new THREE.Vector3(),
    scratch = new THREE.Vector3();

  function material(finish: Finish, floor = 0) {
    // Wall clipping planes differ by storey in a cutaway. Floor skins don't clip.
    const key = finish === "bath-wall" || finish === "boiler-wall" ? finish + floor : finish;
    let source = mats.get(key);
    if (source) return source;
    if (porcelain(finish)) {
      source = createPorcelainMaterial(finish);
    } else if (finish === "oak") {
      const maps = oakTextures();
      for (const map of Object.values(maps)) owned.add(map);
      source = new THREE.MeshPhysicalMaterial({
        ...maps,
        color: 0xffffff,
        metalness: 0,
        roughness: 0.91,
        anisotropy: 0.32,
        clearcoat: 0.12,
        clearcoatRoughness: 0.69,
        normalScale: new THREE.Vector2(0.54, 0.54),
        side: THREE.DoubleSide,
      });
    } else if (finish === "garage-tile") {
      const maps = garageTextures();
      for (const map of Object.values(maps)) owned.add(map);
      source = new THREE.MeshStandardMaterial({
        ...maps,
        roughness: 0.78,
        normalScale: new THREE.Vector2(0.45, 0.45),
        side: THREE.DoubleSide,
      });
    } else {
      if (!plaster) {
        plaster = limewashTextures();
        for (const map of Object.values(plaster)) owned.add(map);
      }
      source = new THREE.MeshStandardMaterial({
        ...plaster,
        color: finish === "olive" ? 0x70775a : finish === "ceiling" ? 0xfffff5 : 0xfff7eb,
        roughness: 0.98,
        normalScale: new THREE.Vector2().setScalar(finish === "ceiling" ? 0.09 : 0.27),
        side: THREE.DoubleSide,
      });
    }
    if (finish === "olive") {
      source.lightMap = sconceWallIrradiance();
      owned.add(source.lightMap);
      source.lightMapIntensity = 9.0;
    }
    source.name = `Reference finish ${finish}`;
    mats.set(key, source);
    return source;
  }

  for (const { body, roomId } of sources) {
    const { kind, floor } = body.userData;
    const owner = kind === "wall" ? decoratedRooms.find((r) => r.id === roomId) : undefined;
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
        if (!owner) continue;
        if (Math.abs(normal.y) > 0.1) continue;
        // A structural triangle can span several rooms. Clip against the
        // room's edge coordinates before marking the inward-facing portion.
        const axis = Math.abs(normal.x) > Math.abs(normal.z) ? "z" : "x";
        const along = [a[axis], b[axis], c[axis]];
        const min = Math.min(...along),
          max = Math.max(...along);
        const breakpoints = [
          min,
          ...new Set(
            owner.polygon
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
              pointInPolygon([px + normal.x * d, pz + normal.z * d], owner.polygon),
            )
          )
            continue;
          const clipped = clipAxis(clipAxis([a, b, c], axis, lo, true), axis, hi, false);
          for (let k = 1; k + 1 < clipped.length; k++)
            triangles.push(clipped[0], clipped[k], clipped[k + 1]);
        }
        if (!triangles.length) continue;
        finish =
          wetWall(roomId) ??
          (Math.abs(x - accentX) < 0.08 && normal.x < -0.8 ? "olive" : "plaster");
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
        finish = isFloor ? floorFinish(roomId) : "ceiling";
        if (normal.y > 0 !== isFloor) normal.negate();
        direction = isFloor ? upward : normal;
      }
      const attrs = byFinish.get(finish) ?? { positions: [], normals: [], uvs: [] };
      byFinish.set(finish, attrs);
      const originalCross = scratch.subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
      if (originalCross.dot(normal) < 0) triangles.reverse();
      for (const p of triangles) {
        attrs.positions.push(
          p.x + direction.x * FINISH_LIFT,
          p.y + direction.y * FINISH_LIFT,
          p.z + direction.z * FINISH_LIFT,
        );
        attrs.normals.push(normal.x, normal.y, normal.z);
        if (porcelain(finish)) {
          attrs.uvs.push(...porcelainUV(finish, p, normal));
        } else if (finish === "oak") {
          attrs.uvs.push(...oakUV(p.x, p.z));
        } else if (finish === "garage-tile") {
          attrs.uvs.push(...tileUV(p.x, p.z));
        } else if (kind === "wall") {
          attrs.uvs.push(...plasterWallUV(p, normal));
        } else {
          attrs.uvs.push(p.x / 1.88, p.z / 1.88);
        }
      }
    }
    if (!byFinish.size) continue;
    const layer = new THREE.Group();
    layer.name = `Reference finish layer: ${roomId}`;
    layer.visible = false;
    for (const [finish, { positions, normals, uvs }] of byFinish) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
      geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
      geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
      if (finish === "olive") {
        const lightUV: number[] = [];
        for (let i = 0; i < positions.length; i += 3)
          lightUV.push(positions[i + 2] / wallChart.width, positions[i + 1] / wallChart.height);
        geometry.setAttribute("uv1", new THREE.Float32BufferAttribute(lightUV, 2));
      }
      const proposed = material(finish, floor);
      const overlay = new THREE.Mesh(geometry, proposed);
      if (kind === "room" && body.material instanceof THREE.MeshStandardMaterial) {
        floorFaces.set(roomId, {
          height: Math.max(...Array.from(limits.values(), (entry) => entry[1])) + FINISH_LIFT,
          overlay,
          standard: body.material,
          proposed,
        });
      }
      overlay.name = `${roomId} ${finish}`;
      overlay.userData = {
        floor,
        roomId,
        kind: kind === "room" ? "floor-finish" : kind,
        bedroomFinish: kind === "ceiling",
      };
      overlay.receiveShadow = true;
      overlay.raycast = () => {};
      layer.add(overlay);
    }
    body.add(layer);
    overlays.push({ layer, roomId, kind });
  }

  // The wall-facing skin of each leaf/frame uses the very same material
  // instance and metric UVs as the adjoining wall; not a similar RGB swatch.
  // Compute UVs in the closed pose, then let the skin follow the moving leaf.
  for (const body of doorSurfaces) {
    const { width, height, depth } = body.geometry.parameters;
    const floor = body.parent!.parent!;
    body.updateWorldMatrix(true, false);
    const closed = floor.matrixWorld.clone().invert().multiply(body.matrixWorld);
    const baked = body.userData.bakedFinishPose as THREE.Matrix4 | undefined;
    if (baked) closed.multiply(baked);
    for (const [i, side] of [1, -1].entries()) {
      const roomId = body.userData.doorFinishRooms[i];
      if (roomId !== ROOM && !wetWall(roomId)) continue;
      const direction = new THREE.Vector3(0, 0, side).transformDirection(closed);
      const center = new THREE.Vector3(0, 0, (side * depth) / 2).applyMatrix4(closed);
      const finish =
        wetWall(roomId) ??
        (Math.abs(center.x - accentX) < 0.08 && direction.x < -0.8 ? "olive" : "plaster");
      const geometry = new THREE.PlaneGeometry(width, height);
      if (side < 0) geometry.rotateY(Math.PI);
      geometry.translate(0, 0, side * (depth / 2 + FINISH_LIFT));
      const position = geometry.getAttribute("position");
      const uv = geometry.getAttribute("uv");
      const uv1 = [];
      for (let j = 0; j < position.count; j++) {
        const point = new THREE.Vector3().fromBufferAttribute(position, j).applyMatrix4(closed);
        const [u, v] = porcelain(finish)
          ? porcelainUV(finish, point, direction)
          : plasterWallUV(point, direction);
        uv.setXY(j, u, v);
        if (finish === "olive") uv1.push(point.z / wallChart.width, point.y / wallChart.height);
      }
      if (finish === "olive")
        geometry.setAttribute("uv1", new THREE.Float32BufferAttribute(uv1, 2));
      if (baked) geometry.applyMatrix4(baked);
      const overlay = new THREE.Mesh(geometry, material(finish, body.userData.floor));
      overlay.name = `${body.parent!.name} bedroom wall finish`;
      overlay.userData = { floor: body.userData.floor, roomId, kind: body.userData.kind };
      overlay.receiveShadow = true;
      overlay.raycast = () => {};
      const layer = new THREE.Group();
      layer.visible = false;
      layer.add(overlay);
      body.add(layer);
      overlays.push({ layer, roomId, kind: "wall" });
    }
  }

  const seams: THREE.Mesh[] = [];
  const transitions: { common: THREE.Group; edited: THREE.Group; owners: [string, string] }[] = [];
  const groups: THREE.Group[] = [];
  type Point = [number, number];
  function makeSeam(
    points: Point[],
    y: number,
    id: string,
    floor: number,
    finish: Finish,
    parent: THREE.Object3D,
  ) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(
        points.flatMap(([x, z]) => [x, y, z]),
        3,
      ),
    );
    geometry.setAttribute(
      "uv",
      new THREE.Float32BufferAttribute(
        points.flatMap(([x, z]) => floorUV(finish, x, z)),
        2,
      ),
    );
    geometry.setAttribute(
      "normal",
      new THREE.Float32BufferAttribute(
        points.flatMap(() => [0, 1, 0]),
        3,
      ),
    );
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    const mesh = new THREE.Mesh(geometry, material(finish));
    mesh.name = `Floor finish at ${id}`;
    mesh.userData = { floor, kind: "floor-finish" };
    mesh.receiveShadow = true;
    mesh.raycast = () => {};
    parent.add(mesh);
    seams.push(mesh);
    return mesh;
  }
  for (const patch of floorSeams(spec)) {
    const slab = root.getObjectByName(patch.garage ? "GARAGE-SLAB" : `F${patch.floor}-SLAB`);
    if (!slab) continue;
    const owners = patch.owners;
    const legacyY = (patch.garage ? spec.garage.floorOffset : 0) + 0.01;
    const near = owners && floorFaces.get(owners[0]);
    const far = owners?.length === 2 ? floorFaces.get(owners[1]) : undefined;
    if (
      !owners ||
      !near ||
      (owners.length === 2 && (!far || Math.abs(near.height - far.height) > 1e-6))
    ) {
      // Existing external reveals, garage step and garage gate keep their real level/coverage.
      makeSeam(
        patch.points,
        legacyY,
        patch.id,
        patch.floor,
        patch.garage ? "garage-tile" : floorFinish(patch.thresholdOwner ?? ""),
        slab,
      );
      continue;
    }
    const y = near.height;
    // The entire open arch is the end of the tiled entrance hall: cross to
    // timber at the kitchen-side jamb, not on an arbitrary strip inside it.
    if (owners.length !== 2 || (patch.id === "F1-ARCH" && owners.includes("F1-HALL"))) {
      const owner = patch.id === "F1-ARCH" ? "F1-HALL" : owners[0];
      singleFinishes.push({
        mesh: makeSeam(patch.points, y, patch.id, patch.floor, floorFinish(owner), slab),
        owner,
      });
      continue;
    }
    const common = new THREE.Group();
    const edited = new THREE.Group();
    edited.visible = false;
    slab.add(common, edited);
    groups.push(common, edited);
    const shared = makeSeam(patch.points, y, patch.id, patch.floor, floorFinish(owners[0]), common);
    shared.userData.finishPart = "continuous";
    // A real design choice gets a straight material boundary at the centre of
    // the opening, with no lip or uncovered strip. Default oak uses one face.
    const [a, b, c, d] = patch.points;
    const midpoint = (p: Point, q: Point): Point => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    const m = midpoint(a, b),
      n = midpoint(d, c);
    for (const [i, points] of [
      [a, m, n, d],
      [m, b, c, n],
    ].entries()) {
      const strip = makeSeam(
        points,
        y,
        patch.id + ":" + owners[i],
        patch.floor,
        floorFinish(owners[i]),
        edited,
      );
      strip.userData.finishPart = "edited";
    }
    transitions.push({ common, edited, owners });
  }

  return {
    setSconces(lit: boolean) {
      const wall = mats.get("olive");
      if (wall) wall.lightMapIntensity = lit ? 9.0 : 0;
    },
    apply(show: (roomId: string, surface: "floor" | "walls" | "ceiling") => boolean) {
      for (const { layer, roomId, kind } of overlays) {
        const face = kind === "room" ? floorFaces.get(roomId) : undefined;
        if (face) {
          // Keep the viewport floor plane flush if a design colour or the
          // 3D selection is visible; re-use the actual edited base material.
          layer.visible = true;
          face.overlay.material = show(roomId, "floor") ? face.proposed : face.standard;
        } else {
          layer.visible = show(
            roomId,
            kind === "wall" ? "walls" : kind === "room" ? "floor" : "ceiling",
          );
        }
      }
      for (const { mesh, owner } of singleFinishes)
        mesh.material = floorFaces.get(owner)!.overlay.material;
      for (const { common, edited, owners } of transitions) {
        const [near, far] = owners.map((id) => floorFaces.get(id)!.overlay.material);
        common.visible = near === far;
        (common.children[0] as THREE.Mesh).material = near;
        edited.visible = !common.visible;
        edited.children.forEach((face, i) => {
          (face as THREE.Mesh).material = floorFaces.get(owners[i])!.overlay.material;
        });
      }
    },
    dispose() {
      for (const seam of seams) {
        seam.removeFromParent();
        seam.geometry.dispose();
      }
      for (const group of groups) group.removeFromParent();
      for (const { layer } of overlays) {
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
