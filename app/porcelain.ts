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
function makeMaps(finish: Porcelain) {
  const size = 512,
    [w, h] = profiles[finish].size,
    px = new Uint8Array(4 * size * size),
    normal = new Uint8Array(px.length),
    rough = new Uint8Array(px.length);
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
      const noise =
        Math.sin(6 * Math.PI * u + Math.sin(4 * Math.PI * v)) * 0.3 +
        Math.cos(3 * Math.PI * v + Math.sin(2 * Math.PI * u)) * 0.27 +
        Math.sin(19 * Math.PI * u + 8 * Math.PI * v) * 0.13;
      const k = 4 * (x + y * size),
        salt = Math.floor(u) + 2 * Math.floor(v);
      const tone = 245 + (finish === "boiler-wall" ? 1.5 : 5.0) * noise + [0, 2, -1, 1][salt];
      const g = Math.round(THREE.MathUtils.lerp(tone, finish === "boiler-wall" ? 197 : 196, joint));
      px.set([g, g, g, 255], k);
      const dx = ex < ez ? (fx < 0.5 ? -1 : 1) * bevel : 0,
        dy = ez <= ex ? (fz < 0.5 ? -1 : 1) * bevel : 0;
      normal.set([128 + dx * 45, 128 + dy * 45, 247, 255], k);
      rough.set([0, Math.round(209 + 42 * joint + noise * 5), 0, 255], k);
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
