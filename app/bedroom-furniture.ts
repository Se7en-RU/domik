import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import type originalSpec from "../lib/house.json";

type Spec = typeof originalSpec;

const tau = 2 * Math.PI;
const fract = (x: number) => x - Math.floor(x);

function materialTexture(data: Uint8Array, size: number, colour = false) {
  const map = new THREE.DataTexture(data, size, size);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.anisotropy = 8;
  map.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  map.needsUpdate = true;
  return map;
}

/** The fabric atlases are parameterised in metres, not fitted to each cushion. */
export function wovenFabric(knitted: boolean) {
  const size = 256;
  const detail = new Uint8Array(size * size * 4);
  const yarn = new Uint8Array(detail.length);
  const pitch = knitted ? [0.105, 0.112] : [0.084, 0.089];
  const count = knitted ? [26, 22] : [48, 56];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = (x + 0.5) / size;
      const py = (y + 0.5) / size;
      const jitter = fract(Math.sin((x + 7) * 112.3 + (y + 3) * 56.9) * 97987.7) - 0.5;
      const warp = tau * (px * count[0] + 0.21 * Math.sin(py * tau * 3 + px * tau));
      const weft = tau * (py * count[1] + 0.18 * Math.sin(px * tau * 2 - py * tau));
      const over = 0.5 + 0.5 * Math.cos(warp / 2) * Math.cos(weft / 2);
      const loop = Math.cos(warp + 0.83 * Math.cos(weft));
      const braid =
        0.58 * loop + 0.22 * Math.cos(warp - 0.64 * Math.cos(weft)) + 0.2 * Math.cos(weft);
      const plain = over * Math.cos(warp) + (1 - over) * Math.cos(weft);
      const profile = knitted ? braid : plain;
      const dye =
        0.59 *
          Math.sin(px * tau * 4 + 0.55 * Math.cos(py * tau * 2)) *
          Math.sin(py * tau * 5 - px * tau * 3) +
        0.41 * Math.cos(px * tau * 7 + py * tau * 3);
      const tone = 244 + profile * (knitted ? 9 : 5) + 1.8 * dye + 1.9 * jitter;
      const rough = 228 + 10 * dye - (knitted ? 3 : 7) * profile;
      const offset = (y * size + x) * 4;
      yarn.set([tone, tone, tone, 255], offset);
      detail.set([128 + 49 * profile + 5 * jitter, rough, 0, 255], offset);
    }
  }
  const map = materialTexture(yarn, size, true);
  const packed = materialTexture(detail, size);
  for (const texture of [map, packed]) texture.repeat.set(1 / pitch[0], 1 / pitch[1]);
  // The bump samples R and roughness samples G, so they share a mip pyramid.
  return { map, bumpMap: packed, roughnessMap: packed };
}

export function nightstandOak() {
  const size = 384;
  const tone = new Uint8Array(size * size * 4);
  const detail = new Uint8Array(tone.length);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      const v = (y + 0.5) / size;
      const flow =
        v + 0.038 * Math.sin(tau * (u + v * 3)) + 0.018 * Math.sin(tau * (u * 2 - v * 5));
      const latewood = 0.5 + 0.5 * Math.cos(tau * (flow * 9 + 0.34 * Math.sin(tau * flow * 4)));
      const pore = Math.max(0, Math.sin(tau * flow * 78) * Math.cos(tau * (u * 7 + v * 11))) ** 5;
      const ray =
        Math.max(0, Math.sin(tau * (v * 53 + u * 11)) * Math.cos(tau * (u * 37 + v * 13))) ** 9;
      const streak =
        0.63 * Math.sin(tau * (flow * 15 + u * 2)) + 0.37 * Math.cos(tau * (flow * 24 - u));
      const light = 238 - 14 * latewood ** 6 + 8 * streak + 9 * ray - 13 * pore;
      const offset = (y * size + x) * 4;
      tone.set([light + 8, light + 1, light - 10, 255], offset);
      detail.set(
        [133 - 23 * pore - 10 * latewood + 7 * ray, 217 + 15 * streak + 12 * pore, 0, 255],
        offset,
      );
    }
  }
  const map = materialTexture(tone, size, true);
  const packed = materialTexture(detail, size);
  for (const texture of [map, packed]) texture.repeat.set(1 / 1.24, 1 / 0.45);
  return { map, bumpMap: packed, roughnessMap: packed };
}

function meterUV(geo: THREE.BufferGeometry, w: number, h: number, d: number, offset = 0) {
  const uv = geo.getAttribute("uv");
  const index = geo.getIndex();
  // BoxGeometry and RoundedBoxGeometry both retain the six face UV islands.
  // Read each original face once, including its rounded border.
  const scales: [number, number][] = [
    [d, h],
    [d, h],
    [w, d],
    [w, d],
    [w, h],
    [w, h],
  ];
  const seen = new Uint8Array(uv.count);
  for (const { start, count, materialIndex } of geo.groups) {
    const [su, sv] = scales[materialIndex ?? 0];
    for (let i = start; i < start + count; i++) {
      const j = index ? index.getX(i) : i;
      if (seen[j]) continue;
      seen[j] = 1;
      uv.setXY(j, uv.getX(j) * su + offset, uv.getY(j) * sv + offset * 0.43);
    }
  }
}

export function createBedroomFurniture(
  spec: Spec,
  linen = wovenFabric(false),
  grain = nightstandOak(),
): THREE.Group {
  const root = new THREE.Group();
  root.name = "Styled bedroom furniture";
  const knit = wovenFabric(true);

  // A small local contact term keeps low upholstered edges grounded even where
  // the room is lit by broad non-shadowed bounce. No lights or floor geometry move.
  const side = 64;
  const rgba = new Uint8Array(side * side * 4);
  for (let z = 0; z < side; z++)
    for (let x = 0; x < side; x++) {
      const px = Math.abs(((x + 0.5) / side) * 2 - 1);
      const pz = Math.abs(((z + 0.5) / side) * 2 - 1);
      const falloff = Math.hypot(px ** 2, pz ** 2);
      const opacity = 1 - THREE.MathUtils.smoothstep(falloff, 0.1, 0.96);
      rgba.set([27, 21, 14, Math.round(115 * opacity)], (z * side + x) * 4);
    }
  const contactMap = new THREE.DataTexture(rgba, side, side);
  contactMap.colorSpace = THREE.SRGBColorSpace;
  contactMap.magFilter = THREE.LinearFilter;
  contactMap.needsUpdate = true;
  const contact = new THREE.MeshBasicMaterial({
    map: contactMap,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const fabric = (colour: number, roughness: number, bumpScale: number, knitted = false) =>
    new THREE.MeshPhysicalMaterial({
      color: colour,
      roughness,
      ...(knitted ? knit : linen),
      bumpScale,
      sheen: knitted ? 0.24 : colour === 0xeae3d8 ? 0.15 : 0.19,
      sheenRoughness: knitted ? 0.86 : 0.93,
      sheenColor: new THREE.Color(colour).lerp(new THREE.Color(0xffffff), 0.43),
    });
  const upholstery = fabric(0xd0c0af, 0.99, 0.00057);
  const upholsteryStitch = fabric(0xbbaa97, 0.98, 0.00027);
  const duvet = fabric(0xeae3d8, 0.91, 0.00038);
  const pillow = fabric(0xf0e7dc, 0.92, 0.00038);
  const olive = fabric(0x747657, 0.98, 0.00087, true);
  const sage = fabric(0x92966e, 0.98, 0.00071, true);
  const oak = new THREE.MeshPhysicalMaterial({
    ...grain,
    color: 0xc3a477,
    roughness: 0.82,
    bumpScale: 0.0006,
    clearcoat: 0.09,
    clearcoatRoughness: 0.76,
  });
  const neutral = new THREE.MeshStandardMaterial({ color: 0xddd2bb, roughness: 0.69 });
  const pages = new THREE.MeshStandardMaterial({ color: 0xeee4d1, roughness: 0.96 });
  const cover = new THREE.MeshStandardMaterial({ color: 0x897e6b, roughness: 0.83 });
  const stem = new THREE.MeshStandardMaterial({ color: 0x696844, roughness: 0.92 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x5d4630, roughness: 0.75 });
  const allMaterials = [
    upholstery,
    upholsteryStitch,
    duvet,
    pillow,
    olive,
    sage,
    oak,
    neutral,
    pages,
    cover,
    stem,
    dark,
    contact,
  ];
  root.addEventListener("removed", () => {
    for (const mat of allMaterials) mat.dispose();
    for (const set of [linen, knit, grain]) {
      set.map.dispose();
      set.bumpMap.dispose();
    }
    contactMap.dispose();
  });

  function add(
    anchor: THREE.Group,
    id: string,
    geo: THREE.BufferGeometry,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
  ) {
    const body = new THREE.Mesh(geo, material);
    body.name = id;
    body.position.set(x, y, z);
    body.castShadow = body.receiveShadow = true;
    body.userData = {
      id,
      kind: "furniture",
      roomId: "F2-BED",
      floor: 2,
      styledBedroom: true,
      furnitureId: anchor.userData.furnitureId,
    };
    anchor.add(body);
    return body;
  }
  const rounded = (
    anchor: THREE.Group,
    id: string,
    w: number,
    h: number,
    d: number,
    radius: number,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
  ) => {
    const geo = new RoundedBoxGeometry(w, h, d, 4, radius);
    if (mat === oak || mat === upholstery || mat === duvet) {
      meterUV(geo, w, h, d, 0.07 * (anchor.position.x + anchor.position.z) + 0.2 * x);
    }
    return add(anchor, id, geo, mat, x, y, z);
  };

  // Tapered creases in bed coordinates. The cover and the throw share
  // the same support surface, including the drop beside the mattress.
  const bell = (t: number) => Math.exp(-t * t);
  function drape(u: number, v: number) {
    const edge = Math.abs(2 * u - 1);
    // Off-centre compressions from bedding pulled in different directions,
    // interrupted by the tucked, quieter front rather than periodic waves.
    const warp = v + 0.016 * Math.sin(u * 7 + v * 3);
    const fold = (line: number, width: number, center: number, spread: number) => {
      const q = (warp - line) / width;
      return (bell(q) - 0.31 * bell((q - 1.15) / 0.73)) * bell((u - center) / spread);
    };
    const loft = 0.016 * Math.sin(Math.PI * u) ** 2 * bell((v - 0.53) / 0.38);
    const ridges =
      0.038 * fold(0.13 + 0.32 * u + 0.047 * Math.sin(u * 9), 0.04, 0.22, 0.24) +
      0.025 * fold(0.7 - 0.47 * u, 0.046, 0.79, 0.225) +
      0.021 * fold(0.63 - 0.14 * u + 0.05 * Math.sin(u * 8 + 1), 0.057, 0.42, 0.294) +
      0.013 * fold(0.19 + 0.16 * u * u, 0.017, 0.66, 0.21) +
      0.009 * fold(0.41 + 0.23 * u, 0.015, 0.31, 0.28) +
      0.01 * fold(0.3 + 0.32 * u - 0.064 * Math.cos(u * 11), 0.022, 0.14, 0.19);
    const droop = edge ** 9 * (0.117 + 0.016 * Math.sin(v * 11 + u * 4) + 0.009 * Math.sin(v * 19));
    return loft + ridges * (1 - 0.69 * THREE.MathUtils.smoothstep(v, 0.62, 0.87)) - droop;
  }

  function soft(
    anchor: THREE.Group,
    id: string,
    w: number,
    h: number,
    d: number,
    r: number,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
    folds: number,
    phase = 0,
  ) {
    const isDuvet = id === "Lofted ivory duvet";
    const isThrow = id === "Olive throw";
    const isPillow = id.endsWith("pillow") || id.endsWith("cushion");
    // Uniform interior tessellation lets folds exist across the fabric, not only on its bevel.
    const sx = isDuvet || isThrow ? 86 : 36;
    const sz = isDuvet ? 80 : isThrow ? 38 : 32;
    const geo = new THREE.BoxGeometry(w, h, d, sx, 7, sz);
    const p = geo.getAttribute("position");
    // Only vertices along a box face boundary can have a duplicate on
    // another UV island. Record those before rounding and draping.
    const border: number[] = [];
    meterUV(geo, w, h, d, 0.017 * phase);
    const half = new THREE.Vector3(w / 2, h / 2, d / 2);
    const epsilon = 0.00001;
    const radius = Math.max(epsilon, Math.min(r, half.x, half.y, half.z) - epsilon);
    const inner = half.clone().addScalar(-radius);
    const vtx = new THREE.Vector3();
    const core = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      vtx.fromBufferAttribute(p, i);
      const boundaries =
        Number(Math.abs(vtx.x) >= half.x - epsilon) +
        Number(Math.abs(vtx.y) >= half.y - epsilon) +
        Number(Math.abs(vtx.z) >= half.z - epsilon);
      if (boundaries >= 2) border.push(i);
      core.set(
        THREE.MathUtils.clamp(vtx.x, -inner.x, inner.x),
        THREE.MathUtils.clamp(vtx.y, -inner.y, inner.y),
        THREE.MathUtils.clamp(vtx.z, -inner.z, inner.z),
      );
      vtx.sub(core).setLength(radius).add(core);
      const u = vtx.x / w + 0.5;
      const v = vtx.z / d + 0.5;
      const centerU = u - 0.5;
      const centerV = v - 0.5;
      const top = THREE.MathUtils.smoothstep(vtx.y, -h * 0.25, h * 0.5);
      const cloud = Math.pow(Math.max(0, Math.sin(Math.PI * u) * Math.sin(Math.PI * v)), 0.58);
      let lift = 0;
      if (isDuvet) {
        lift = drape(u, v) * (0.7 + 0.3 * top);
        lift += 0.006 * Math.sin(17 * u + 3 * v) * bell((v - 0.1) / 0.072) * top;
        vtx.x +=
          (0.01 * Math.sin(11 * v + 2 * u) + 0.004 * Math.sin(25 * v + u)) * (2 * centerU) ** 6;
      } else if (isThrow) {
        // Four broad, unequal gathers follow the existing support surface.
        // Fine yarn is in the material, never baked into the centimeter folds.
        const t = v + 0.075 * Math.sin(5.4 * u + 1.9) - 0.032 * u + 0.025 * Math.sin(13 * u + v);
        lift = drape(
          0.5 + (centerU * 0.955) / 0.986,
          0.5 + (0.326 + 0.261 * centerV - 0.137) / 0.693,
        );
        lift +=
          top *
          folds *
          (0.72 * bell((t - 0.16) / 0.075) +
            0.54 * bell((t - 0.39) / 0.079) +
            0.57 * bell((t - 0.63) / 0.082) +
            0.43 * bell((t - 0.84) / 0.085) -
            0.18 * bell((t - 0.52) / 0.051));
        vtx.z += 0.032 * Math.sin(6 * u + 1.4) + 0.009 * Math.sin(17 * u + 2 * v);
        // Raised folded border with a compressed stitch line.
        lift += top * (0.004 * bell((v - 0.95) / 0.033) - 0.003 * bell((v - 0.91) / 0.024));
        lift -= (0.025 + 0.011 * Math.sin(7 * u)) * THREE.MathUtils.smoothstep(v, 0.81, 1);
      } else if (isPillow) {
        const squish =
          0.37 +
          0.81 * Math.pow(Math.max(0, (1 - 4 * centerU ** 2) * (1 - 4 * centerV ** 2)), 0.33);
        const edge = Math.max(Math.abs(2 * centerU), Math.abs(2 * centerV));
        const pinch =
          Math.pow(edge, 3) *
          (0.028 * Math.sin(17 * u + v * 8 + phase) + 0.022 * Math.sin(9 * v + 11 * u + phase));
        const seam = bell((edge - 0.9) / 0.06);
        // Tension creases taper into the pillow from its sewn corners.
        const inward = 1 - Math.abs(centerU * 2);
        const crease =
          bell(
            (Math.abs(centerV * 2) - 0.69 + inward * 0.74 + 0.05 * Math.sin(phase + u * 5)) / 0.087,
          ) * bell((inward - 0.15) / 0.21);
        vtx.y *= squish + pinch - 0.095 * seam - 0.1 * crease;
        vtx.y += 0.003 * Math.sin(15 * u + 10 * v + phase) * edge ** 3;
        vtx.z += 0.011 * Math.sin(11 * u + phase * 4) * (2 * centerV) ** 4;
        lift =
          (0.87 * Math.cos(u * 11 + phase) * Math.sin(v * 7) +
            0.37 * Math.sin(v * 24 - u * 18 + phase)) *
          folds *
          cloud *
          top;
        vtx.x *=
          1 - 0.1 * Math.pow(Math.max(0, 1 - 4 * centerV ** 2), 3) * Math.abs(2 * centerU) ** 4;
        vtx.z *=
          1 - 0.1 * Math.pow(Math.max(0, 1 - 4 * centerU ** 2), 3) * Math.abs(2 * centerV) ** 4;
      } else {
        vtx.z += 0.031 * Math.sin(9 * u) + 0.017 * Math.sin(18 * u + v);
        lift =
          drape(u, 0.07) +
          (0.018 * Math.cos(7 * u + 3 * v) + Math.sin(7 * Math.PI * u + 3 * v + phase) * folds) *
            top *
            cloud;
      }
      p.setXYZ(i, vtx.x, vtx.y + lift, vtx.z);
    }
    geo.computeVertexNormals();
    // Share normals along the hard BoxGeometry UV islands without welding the UVs.
    const normals = geo.getAttribute("normal");
    const seams = new Map<string, { sum: THREE.Vector3; indices: number[] }>();
    const normal = new THREE.Vector3();
    for (const i of border) {
      const key = [p.getX(i), p.getY(i), p.getZ(i)]
        .map((value) => Math.round(value * 100000))
        .join("/");
      const item = seams.get(key);
      if (item) {
        item.indices.push(i);
        item.sum.add(normal.fromBufferAttribute(normals, i));
      } else
        seams.set(key, { sum: new THREE.Vector3().fromBufferAttribute(normals, i), indices: [i] });
    }
    for (const { sum, indices } of seams.values()) {
      if (indices.length === 1) continue;
      sum.normalize();
      for (const i of indices) normals.setXYZ(i, sum.x, sum.y, sum.z);
    }
    return add(anchor, id, geo, mat, x, y, z);
  }

  function piping(
    anchor: THREE.Group,
    id: string,
    w: number,
    d: number,
    radius: number,
    y: number,
    z: number,
    mat: THREE.Material,
  ) {
    const curvePoints: THREE.Vector3[] = [];
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2;
      for (let j = 0; j <= 7; j++) {
        const t = a + (j * Math.PI) / 14;
        curvePoints.push(
          new THREE.Vector3(
            (w / 2 - radius) * (k === 0 || k === 3 ? 1 : -1) + radius * Math.cos(t),
            y,
            z + (d / 2 - radius) * (k < 2 ? 1 : -1) + radius * Math.sin(t),
          ),
        );
      }
    }
    add(
      anchor,
      id,
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3(curvePoints, true, "centripetal"),
        56,
        0.003,
        5,
        true,
      ),
      mat,
      0,
      0,
      0,
    );
  }

  function cabinetFront(width: number, height: number, thickness: number, seed: number) {
    // All cuts are within the original front's envelope. A stopped finger
    // recess in the top edge replaces a painted line or stick-on handle.
    const bevel = 0.0016;
    const x = width / 2 - bevel;
    const y = height / 2 - bevel;
    const radius = 0.0025;
    const grip = Math.min(0.073, x * 0.34);
    const scoop = 0.0085;
    const shoulder = 0.017;
    const path = new THREE.Shape();
    path.moveTo(-x + radius, -y);
    path.lineTo(x - radius, -y);
    path.quadraticCurveTo(x, -y, x, -y + radius);
    path.lineTo(x, y - radius);
    path.quadraticCurveTo(x, y, x - radius, y);
    path.lineTo(grip + shoulder, y);
    path.bezierCurveTo(grip + 0.004, y, grip + 0.003, y - scoop, grip - 0.009, y - scoop);
    path.lineTo(-grip + 0.009, y - scoop);
    path.bezierCurveTo(-grip - 0.003, y - scoop, -grip - 0.004, y, -grip - shoulder, y);
    path.lineTo(-x + radius, y);
    path.quadraticCurveTo(-x, y, -x, y - radius);
    path.lineTo(-x, -y + radius);
    path.quadraticCurveTo(-x, -y, -x + radius, -y);
    path.closePath();

    const geometry = new THREE.ExtrudeGeometry(path, {
      depth: thickness - bevel * 2,
      bevelEnabled: true,
      bevelThickness: bevel,
      bevelSize: bevel,
      bevelSegments: 2,
      steps: 1,
      curveSegments: 5,
    });
    geometry.translate(0, 0, bevel - thickness / 2);
    const p = geometry.getAttribute("position");
    const uv = geometry.getAttribute("uv");
    // Match the veneer at the face and the visible chamfer. The texture's
    // metric direction continues across the long edges; no per-piece stretch.
    for (let i = 0; i < p.count; i++) {
      uv.setXY(i, seed + p.getX(i), seed * 0.43 + p.getY(i) + p.getZ(i) * 0.42);
    }
    return geometry;
  }

  function init(id: string) {
    const data = spec.furniture.items.find((item) => item.id === id && item.roomId === "F2-BED");
    if (!data) return;
    const anchor = new THREE.Group();
    anchor.name = id + "-style";
    anchor.userData.furnitureId = id;
    anchor.position.set(data.position[0], 0, data.position[1]);
    root.add(anchor);
    return { data, anchor };
  }
  const bed = init("F2-FUR-BED");
  if (bed) {
    const { anchor: a, data } = bed;
    a.rotation.y = -THREE.MathUtils.degToRad(data.rotation);
    const [w, h, d] = data.size;
    const floorShadow = add(
      a,
      "Soft contact below bed",
      new THREE.PlaneGeometry(w + 0.22, d + 0.11).rotateX(-Math.PI / 2),
      contact,
      0,
      0.017,
      d * 0.025,
    );
    floorShadow.castShadow = floorShadow.receiveShadow = false;
    rounded(a, "Padded platform", w, 0.3, d, 0.085, upholstery, 0, 0.19, 0);
    piping(a, "Platform welt", w - 0.037, d - 0.037, 0.06, 0.27, 0, upholsteryStitch);
    for (const x of [-w * 0.252, w * 0.252]) {
      rounded(
        a,
        "Padded headboard panel",
        w * 0.493,
        h,
        0.147,
        0.071,
        upholstery,
        x,
        h / 2,
        -d / 2 + 0.076,
      );
      rounded(
        a,
        "Headboard edge",
        w * 0.454,
        h * 0.91,
        0.065,
        0.032,
        upholstery,
        x,
        h * 0.516,
        -d / 2 + 0.144,
      );
    }
    rounded(a, "Mattress", w * 0.957, 0.19, d * 0.91, 0.056, duvet, 0, 0.38, 0.077);
    soft(
      a,
      "Lofted ivory duvet",
      w * 0.986,
      0.17,
      d * 0.693,
      0.078,
      duvet,
      0,
      0.484,
      d * 0.137,
      0.032,
    );
    soft(
      a,
      "Duvet folded end",
      w * 0.93,
      0.062,
      d * 0.121,
      0.029,
      pillow,
      0,
      0.572,
      -d * 0.16,
      0.009,
      0.6,
    );
    for (const x of [-w * 0.235, w * 0.235]) {
      const linens = soft(
        a,
        "Ivory pillow",
        w * 0.414,
        0.155,
        d * 0.232,
        0.043,
        pillow,
        x,
        0.73,
        -d * 0.318,
        0.014,
        x,
      );
      linens.rotation.x = -1.1 + x * 0.05;
      linens.rotation.y = x * 0.27;
      linens.rotation.z = -x * 0.19;
      const accent = soft(
        a,
        "Olive cushion",
        w * 0.245,
        0.112,
        d * 0.178,
        0.033,
        x > 0 ? olive : sage,
        x * 0.83,
        0.69,
        -d * 0.233,
        0.011,
        x + 1,
      );
      accent.rotation.x = -1.02 + x * 0.12;
      accent.rotation.y = -x * 0.26;
      accent.rotation.z = x * 0.28;
    }
    soft(
      a,
      "Olive throw",
      w * 0.955,
      0.066,
      d * 0.261,
      0.019,
      olive,
      0,
      0.606,
      d * 0.326,
      0.033,
      1.3,
    );
    const lumbar = soft(
      a,
      "Sage lumbar cushion",
      w * 0.27,
      0.094,
      d * 0.125,
      0.027,
      sage,
      -w * 0.019,
      0.642,
      -d * 0.162,
      0.007,
      0.92,
    );
    lumbar.rotation.x = -0.91;
    lumbar.rotation.y = -0.05;
  }

  for (const n of [1, 2]) {
    const side = init("F2-FUR-NIGHTSTAND-" + n);
    if (!side) continue;
    const { anchor: a, data } = side;
    const w = data.size[0],
      d = data.size[2];
    a.rotation.y = -Math.PI / 2;
    const y = data.size[1];
    // Lower segment count is enough for the fine, finished case edge.
    const carcass = new RoundedBoxGeometry(w, 0.185, d, 3, 0.006);
    meterUV(carcass, w, 0.185, d, 0.07 * (a.position.x + a.position.z));
    add(a, "Floating oak case", carcass, oak, 0, y - 0.093, 0);
    // Keep a deeper narrow shadow behind the inset face. Only the reveal
    // and stopped pull expose it, not a wide flat-painted border.
    const well = new RoundedBoxGeometry(w * 0.927, 0.129, 0.006, 1, 0.0022);
    add(a, "Recessed drawer reveal", well, dark, 0, y - 0.092, d / 2 + 0.0019);
    add(
      a,
      "Oak drawer",
      cabinetFront(w * 0.915, 0.119, 0.017, 0.07 * (a.position.x + a.position.z)),
      oak,
      0,
      y - 0.091,
      d / 2 + 0.007,
    );
    if (n === 1) {
      const profile = [
        [0, 0],
        [0.062, 0],
        [0.067, 0.038],
        [0.061, 0.092],
        [0.036, 0.13],
        [0.029, 0.171],
        [0.024, 0.172],
        [0.024, 0.145],
      ].map(([r, v]) => new THREE.Vector2(r, v));
      add(a, "Ceramic vase", new THREE.LatheGeometry(profile, 24), neutral, 0.02, y + 0.001, -0.01);
      for (let k = 0; k < 4; k++) {
        const path = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0, 0.14, 0),
          new THREE.Vector3((k - 1.6) * 0.024, 0.22, 0.012),
          new THREE.Vector3((k - 1.6) * 0.052, 0.32 - k * 0.017, 0.02 - 0.014 * k),
        ]);
        add(
          a,
          "Dried stem",
          new THREE.TubeGeometry(path, 6, 0.0026, 4, false),
          stem,
          0.02,
          y,
          -0.01,
        );
      }
    } else {
      for (let k = 0; k < 2; k++) {
        rounded(
          a,
          "Book cover",
          0.185,
          0.025,
          0.13,
          0.004,
          k === 0 ? cover : sage,
          0.025,
          y + 0.013 + k * 0.025,
          0,
        );
        rounded(
          a,
          "Book pages",
          0.171,
          0.014,
          0.125,
          0.002,
          pages,
          0.026,
          y + 0.013 + k * 0.025,
          0.003,
        );
      }
    }
  }
  return root;
}
