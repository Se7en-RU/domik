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

export function createBedroomFurniture(spec: Spec): THREE.Group {
  const root = new THREE.Group();
  root.name = "Styled bedroom furniture";
  const cloth = texture("cloth");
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
  const fabric = (color: number, bumpScale = 0.004) =>
    new THREE.MeshStandardMaterial({ color, roughness: 0.96, bumpMap: cloth, bumpScale });
  const upholstery = fabric(0xcebba8);
  const upholsteryStitch = fabric(0xbdab96, 0.002);
  const duvet = fabric(0xf2eee6, 0.004);
  const pillow = fabric(0xece7df, 0.0025);
  const olive = fabric(0x6e7454, 0.008);
  const sage = fabric(0x95977b, 0.006);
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
    cloth.dispose();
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
    const geo = new RoundedBoxGeometry(w, h, d, 7, r);
    const p = geo.getAttribute("position");
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) / w + 0.5,
        v = p.getZ(i) / d + 0.5;
      const top = THREE.MathUtils.smoothstep(p.getY(i), -h * 0.25, h * 0.5);
      const edges = Math.pow(Math.max(0, Math.sin(Math.PI * u) * Math.sin(Math.PI * v)), 0.55);
      const crease =
        Math.sin(7 * Math.PI * u + 2.8 * v + phase) +
        0.53 * Math.sin(14 * Math.PI * u - 5.2 * v + phase) +
        0.42 * Math.sin(11 * Math.PI * v + 3.9 * u);
      const drift = Math.sin(5.5 * Math.PI * v + phase) * Math.sin(Math.PI * v);
      const isDuvet = id === "Lofted ivory duvet";
      const isThrow = id === "Olive throw";
      const broad =
        isDuvet || isThrow
          ? 0.62 * Math.sin(4.4 * Math.PI * u + 2.45 * v + phase) +
            0.3 * Math.cos(5.2 * Math.PI * v - 4.1 * u)
          : 0;
      const underThrow = isDuvet ? 1 - 0.82 * THREE.MathUtils.smoothstep(v, 0.55, 0.7) : 1;
      const sag = isThrow ? 0.043 * Math.pow(Math.abs(2 * u - 1), 5) : 0;
      p.setXYZ(
        i,
        p.getX(i) + drift * Math.min(folds, 0.008) * (2 * u - 1),
        p.getY(i) + (crease + broad) * folds * edges * top * underThrow - sag,
        p.getZ(i),
      );
    }
    geo.computeVertexNormals();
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
      0.031,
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
      0.551,
      -d * 0.16,
      0.009,
      0.6,
    );
    for (const x of [-w * 0.235, w * 0.235]) {
      const linens = soft(
        a,
        "Ivory pillow",
        w * 0.414,
        0.174,
        d * 0.223,
        0.085,
        pillow,
        x,
        0.61,
        -d * 0.322,
        0.014,
        x,
      );
      linens.rotation.x = -0.16;
      linens.rotation.y = x * 0.11;
      const accent = soft(
        a,
        "Olive cushion",
        w * 0.252,
        0.13,
        d * 0.159,
        0.06,
        x > 0 ? olive : sage,
        x * 0.83,
        0.65,
        -d * 0.252,
        0.011,
        x + 1,
      );
      accent.rotation.x = -0.33;
      accent.rotation.y = -x * 0.18;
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
      0.616,
      d * 0.326,
      0.026,
      1.3,
    );
    soft(
      a,
      "Throw turned edge",
      w * 0.89,
      0.029,
      d * 0.057,
      0.016,
      sage,
      0,
      0.646,
      d * 0.218,
      0.009,
      2.1,
    );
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
