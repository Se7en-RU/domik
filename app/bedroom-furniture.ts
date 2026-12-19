import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import type originalSpec from "../lib/house.json";

type Spec = typeof originalSpec;

function texture(kind: "oak" | "cloth") {
  const size = 128;
  const pixels = new Uint8Array(size * size * 4);
  const organic = (u: number, v: number) => {
    const grain =
      2 * Math.PI * u + 0.075 * Math.sin(2 * Math.PI * v) + 0.023 * Math.cos(6 * Math.PI * v);
    return (
      0.5 * Math.sin(17 * grain) +
      0.2 * Math.sin(38 * grain + Math.cos(4 * Math.PI * v)) +
      0.17 * Math.cos(8 * grain + 2 * Math.cos(2 * Math.PI * v))
    );
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const o = 4 * (y * size + x);
      const n = Math.sin((x + 1) * 112.3 + (y + 3) * 56.9) * 97987.7;
      const noise = n - Math.floor(n) - 0.5;
      const value =
        kind === "oak"
          ? 210 + 22 * organic(x / size, y / size) + 5 * noise
          : 145 +
            29 *
              Math.sin((2 * Math.PI * x) / 8) *
              (0.65 + 0.35 * Math.cos((2 * Math.PI * y) / 16)) +
            15 * Math.cos((2 * Math.PI * y) / 4) +
            22 * noise;
      pixels[o] = value;
      pixels[o + 1] = kind === "oak" ? value * 0.91 : value;
      pixels[o + 2] = kind === "oak" ? value * 0.79 : value;
      pixels[o + 3] = 255;
    }
  }
  const map = new THREE.DataTexture(pixels, size, size);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  if (kind === "oak") map.colorSpace = THREE.SRGBColorSpace;
  else map.repeat.set(3, 3);
  map.needsUpdate = true;
  return map;
}

/** Repeatable interlaced yarn: a tight linen relief or a larger braided knit. */
function wovenFabric(knitted: boolean) {
  const size = 192;
  const relief = new Uint8Array(size * size * 4);
  const yarn = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = x / size;
      const py = y / size;
      const tau = 2 * Math.PI;
      const pilosity = Math.sin((x + 5.13) * 112.3 + (y + 3.64) * 56.9) * 97987.7;
      const fleck = pilosity - Math.floor(pilosity) - 0.5;
      const warp = tau * (px * (knitted ? 13 : 29));
      const weft = tau * (py * (knitted ? 18 : 37));
      const crossing = Math.cos(warp * 2 + 0.67 * Math.cos(weft)) * Math.cos(weft * 0.5);
      // Crossing yarn tracks create a woven chevron without high-contrast dots.
      const braid =
        Math.cos(2 * warp + Math.sin(weft) * 0.86) * 0.53 +
        0.14 * Math.cos(2 * warp - Math.sin(weft) * 0.86) +
        0.1 * Math.cos(weft);
      const pattern = knitted
        ? braid
        : 0.38 * crossing + 0.28 * Math.cos(warp) + 0.22 * Math.cos(weft);
      const p = (y * size + x) * 4;
      const bump = 142 + 74 * pattern + fleck * 24;
      const nap =
        Math.sin((3 * warp) / (knitted ? 13 : 29) + 1.8 * Math.sin(py * tau * 2)) *
        Math.cos(px * tau * 5 - py * tau * 3);
      const tone = 232 + (knitted ? 17 : 14) * pattern + fleck * 11 + nap * 5;
      relief.set([bump, bump, bump, 255], p);
      yarn.set([tone, tone, tone, 255], p);
    }
  }
  const mapOf = (data: Uint8Array, srgb: boolean) => {
    const map = new THREE.DataTexture(data, size, size);
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.generateMipmaps = true;
    map.minFilter = THREE.LinearMipmapLinearFilter;
    map.magFilter = THREE.LinearFilter;
    map.anisotropy = 4;
    map.repeat.set(knitted ? 4 : 3, knitted ? 4 : 3);
    if (srgb) map.colorSpace = THREE.SRGBColorSpace;
    map.needsUpdate = true;
    return map;
  };
  return { map: mapOf(yarn, true), bumpMap: mapOf(relief, false) };
}

export function createBedroomFurniture(spec: Spec): THREE.Group {
  const root = new THREE.Group();
  root.name = "Styled bedroom furniture";
  const linen = wovenFabric(false);
  const knit = wovenFabric(true);
  const grain = texture("oak");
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
  const fabric = (color: number, bumpScale = 0.004, knitted = false) =>
    new THREE.MeshPhysicalMaterial({
      color,
      roughness: 0.93,
      ...(knitted ? knit : linen),
      bumpScale,
      sheen: knitted ? 0.16 : 0.12,
      sheenRoughness: 0.97,
      sheenColor: new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.32),
    });
  const upholstery = fabric(0xcebba8);
  const upholsteryStitch = fabric(0xbdab96, 0.002);
  const duvet = fabric(0xf4e5d1, 0.0022);
  const pillow = fabric(0xf1e3cd, 0.0017);
  const olive = fabric(0x737552, 0.002, true);
  const sage = fabric(0x979972, 0.002, true);
  const oak = new THREE.MeshStandardMaterial({ color: 0xd7b88c, map: grain, roughness: 0.67 });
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
    grain.dispose();
    for (const map of [linen.map, linen.bumpMap, knit.map, knit.bumpMap]) map.dispose();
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
  ) => add(anchor, id, new RoundedBoxGeometry(w, h, d, 4, radius), mat, x, y, z);

  // Tapered creases in bed coordinates. The cover and the throw share
  // the same support surface, including the drop beside the mattress.
  const bell = (t: number) => Math.exp(-t * t);
  function drape(u: number, v: number) {
    const edge = Math.abs(2 * u - 1);
    const t = v + 0.025 * Math.sin(10 * u + 5 * v) + 0.014 * Math.sin(23 * u - 8 * v);
    const gather = (line: number, width: number) =>
      bell((t - line) / width) - 0.48 * bell((t - line - width * 1.3) / (0.65 * width));
    const roll =
      0.036 * gather(0.23 + 0.32 * u, 0.043) * bell((u - 0.23) / 0.27) +
      0.038 * gather(0.68 - 0.5 * u, 0.032) * bell((u - 0.82) / 0.23) +
      0.026 * gather(0.68 - 0.22 * u, 0.048) * bell((u - 0.45) / 0.39) +
      0.019 * gather(0.16 + 0.16 * u, 0.027) * bell((u - 0.62) / 0.3);
    const ripple =
      0.007 * Math.sin(u * 27 + 8 * t + Math.sin(t * 18)) +
      0.004 * Math.sin(u * 52 - 17 * t + Math.sin(u * 12 + 8 * t));
    const drop = (0.12 + 0.025 * Math.sin(14 * v + 3 * u)) * edge ** 9;
    return (roll + ripple) * (1 - 0.7 * THREE.MathUtils.smoothstep(v, 0.55, 0.74)) - drop;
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
    // Keep the yarn pitch consistent on sheets, small cushions and hems.
    const uv = geo.getAttribute("uv");
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, uv.getX(i) * w * 1.65, uv.getY(i) * d * 1.65);
    }
    const half = new THREE.Vector3(w / 2, h / 2, d / 2);
    const epsilon = 0.00001;
    const radius = Math.max(epsilon, Math.min(r, half.x, half.y, half.z) - epsilon);
    const inner = half.clone().addScalar(-radius);
    const vtx = new THREE.Vector3();
    const core = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      vtx.fromBufferAttribute(p, i);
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
        lift += 0.012 * Math.sin(19 * u + 3 * v) * bell((v - 0.13) / 0.09) * top;
        vtx.x += 0.014 * Math.sin(22 * v + 2 * u) * (2 * centerU) ** 6;
      } else if (isThrow) {
        // Express the throw in the same coordinates as the underlying duvet.
        const t = v + 0.11 * Math.sin(7 * u + 1.9) + 0.05 * Math.sin(15 * u + v);
        lift = drape(
          0.5 + (centerU * 0.955) / 0.986,
          0.5 + (0.326 + 0.261 * centerV - 0.137) / 0.693,
        );
        lift +=
          top *
          (folds * (0.84 * bell((t - 0.13) / 0.09) + 0.53 * bell((t - 0.49) / 0.14)) +
            0.01 * Math.sin(29 * u + 5 * t) -
            0.012 * bell((t - 0.29) / 0.06));
        vtx.z += 0.062 * Math.sin(7 * u + 1.2) + 0.013 * Math.sin(17 * u + 2 * v);
        lift -= 0.045 * THREE.MathUtils.smoothstep(v, 0.84, 1);
      } else if (isPillow) {
        const squish =
          0.26 +
          0.97 * Math.pow(Math.max(0, (1 - 4 * centerU ** 2) * (1 - 4 * centerV ** 2)), 0.33);
        const edge = Math.max(Math.abs(2 * centerU), Math.abs(2 * centerV));
        const pinch =
          Math.pow(edge, 3) *
          (0.043 * Math.sin(27 * u + v * 11 + phase) + 0.045 * Math.sin(21 * v + 12 * u + phase));
        const seam = bell((edge - 0.9) / 0.06);
        vtx.y *= squish + pinch - 0.14 * seam;
        vtx.y += 0.005 * Math.sin(24 * u + 13 * v + phase) * edge ** 3;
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
    for (let i = 0; i < p.count; i++) {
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
    rounded(a, "Floating oak case", w, 0.185, d, 0.012, oak, 0, y - 0.093, 0);
    rounded(
      a,
      "Recessed drawer reveal",
      w * 0.935,
      0.138,
      0.01,
      0.004,
      dark,
      0,
      y - 0.098,
      d / 2 - 0.0005,
    );
    rounded(a, "Oak drawer", w * 0.915, 0.119, 0.017, 0.007, oak, 0, y - 0.091, d / 2 + 0.007);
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
