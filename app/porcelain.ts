import * as THREE from "three";

export type Porcelain = "stone-floor" | "bath-wall" | "boiler-wall";
const profiles = {
  "stone-floor": { size: [0.6, 0.6], tint: 0xc4bcb0, rough: 0.64 },
  "bath-wall": { size: [0.6, 0.3], tint: 0xe1d8cc, rough: 0.49 },
  "boiler-wall": { size: [0.4, 0.4], tint: 0xf3f2ee, rough: 0.39 },
} as const;
export const wetWall = (id: string): Porcelain | undefined =>
  id === "F1-BOILER"
    ? "boiler-wall"
    : /^(F1-BATH|F2-BATH|F2-SHOWER)$/.test(id)
      ? "bath-wall"
      : undefined;
export const tiledFloor = (id: string) => id === "F1-HALL" || Boolean(wetWall(id));

// One module per tile; the atlas contains 2×2 modules. Anchor all planes,
// including opening reveals and WC chases, to the same floor-local grid.
export function porcelainUV(
  finish: Porcelain,
  p: THREE.Vector3,
  n: THREE.Vector3,
): [number, number] {
  const [w, h] = profiles[finish].size;
  if (Math.abs(n.y) > 0.7) return [p.x / (2 * w), p.z / (2 * h)];
  return [(Math.abs(n.x) > Math.abs(n.z) ? p.z : p.x) / (2 * w), p.y / (2 * h)];
}
export function mapPorcelainUV(mesh: THREE.Mesh, floorRoot: THREE.Object3D, finish: Porcelain) {
  mesh.updateWorldMatrix(true, false);
  const local = floorRoot.matrixWorld.clone().invert().multiply(mesh.matrixWorld);
  const nm = new THREE.Matrix3().getNormalMatrix(local),
    geo = mesh.geometry;
  const ps = geo.getAttribute("position"),
    ns = geo.getAttribute("normal");
  const uv = new Float32Array(ps.count * 2),
    p = new THREE.Vector3(),
    n = new THREE.Vector3();
  for (let i = 0; i < ps.count; i++) {
    p.fromBufferAttribute(ps, i).applyMatrix4(local);
    n.fromBufferAttribute(ns, i).applyNormalMatrix(nm);
    uv.set(porcelainUV(finish, p, n), i * 2);
  }
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
}

const atlas = new Map<Porcelain, { maps: ReturnType<typeof makeMaps>; refs: number }>();
// Seamless mineral variation shared by albedo, roughness and normal maps.
// Interpolate a few small periodic lattices once, outside the render loop.
function stoneGrain(size: number, aspect: number) {
  const grain = new Float32Array(size * size);
  let seed = 12379;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2147483648 - 1;
  }
  for (const [cols, gain] of [
    [5, 0.5],
    [12, 0.3],
    [32, 0.19],
    [82, 0.115],
    [190, 0.08],
  ]) {
    const rows = Math.max(2, Math.round(cols * aspect));
    const values = Float32Array.from({ length: cols * rows }, random);
    for (let y = 0; y < size; y++) {
      const v = (y * rows) / size,
        j = Math.floor(v),
        f = v - j,
        dy = f * f * (3 - 2 * f);
      const a = j * cols,
        b = ((j + 1) % rows) * cols;
      for (let x = 0; x < size; x++) {
        const u = (x * cols) / size,
          i = Math.floor(u),
          t = u - i,
          dx = t * t * (3 - 2 * t);
        const next = (i + 1) % cols;
        const lo = values[a + i] + (values[a + next] - values[a + i]) * dx;
        const hi = values[b + i] + (values[b + next] - values[b + i]) * dx;
        grain[y * size + x] += gain * (lo + (hi - lo) * dy);
      }
    }
  }
  return grain;
}

function makeMaps(finish: Porcelain) {
  const size = 512,
    [w, h] = profiles[finish].size,
    px = new Uint8Array(4 * size * size),
    normal = new Uint8Array(px.length),
    rough = new Uint8Array(px.length);
  const glazed = finish === "boiler-wall";
  const grain = stoneGrain(size, h / w);
  const relief = glazed ? 8 : 32;
  const smooth = (x: number) => {
    const a = Math.max(0, Math.min(1, x));
    return a * a * (3 - 2 * a);
  };
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = ((x + 0.5) / size) * 2,
        v = ((y + 0.5) / size) * 2,
        fx = u % 1,
        fz = v % 1;
      const ex = Math.min(fx, 1 - fx) * w,
        ez = Math.min(fz, 1 - fz) * h;
      const edge = Math.min(ex, ez);
      const joint = 1 - smooth((edge - 0.0008) / 0.0018);
      const bevel = (1 - smooth((edge - 0.0013) / 0.0018)) * smooth(edge / 0.0013);
      const index = x + y * size;
      const noise = grain[index];
      const pore = grain[y * size + ((x + 1) % size)] - noise;
      const vertical = grain[((y + 1) % size) * size + x] - noise;
      const k = 4 * index,
        salt = Math.floor(u) + 2 * Math.floor(v);
      const strata = 1 - smooth(Math.abs(noise + 0.21) / 0.063);
      const tone = Math.min(
        255,
        244 + (glazed ? 3 : 19) * noise - (glazed ? 0 : 4) * strata + [0, 2, -1, 1][salt],
      );
      const g = Math.round(THREE.MathUtils.lerp(tone, finish === "boiler-wall" ? 197 : 196, joint));
      px.set([g, g, g, 255], k);
      const dx = ex < ez ? (fx < 0.5 ? -1 : 1) * bevel : 0,
        dy = ez <= ex ? (fz < 0.5 ? -1 : 1) * bevel : 0;
      normal.set([128 + dx * 45 - relief * pore, 128 + dy * 45 - relief * vertical, 254, 255], k);
      rough.set(
        [0, Math.min(255, Math.round(210 + 40 * joint - noise * (glazed ? 5 : 38))), 0, 255],
        k,
      );
    }
  const tex = (data: Uint8Array, color = false) => {
    const t = new THREE.DataTexture(data, size, size);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.anisotropy = 8;
    if (color) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  return { map: tex(px, true), normalMap: tex(normal), roughnessMap: tex(rough) };
}
export function createPorcelainMaterial(finish: Porcelain) {
  let shared = atlas.get(finish);
  if (!shared) {
    shared = { maps: makeMaps(finish), refs: 0 };
    atlas.set(finish, shared);
  }
  shared.refs++;
  const { tint, rough } = profiles[finish];
  const m = new THREE.MeshPhysicalMaterial({
    ...shared.maps,
    color: tint,
    roughness: rough,
    normalScale: new THREE.Vector2(0.48, 0.48),
    clearcoat: finish === "stone-floor" ? 0.08 : 0.18,
    clearcoatRoughness: rough + 0.08,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  const retained = shared;
  const dispose = () => {
    m.removeEventListener("dispose", dispose);
    if (--retained.refs === 0) {
      for (const t of Object.values(retained.maps)) t.dispose();
      atlas.delete(finish);
    }
  };
  m.addEventListener("dispose", dispose);
  m.name = `Reference finish ${finish}`;
  return m;
}
