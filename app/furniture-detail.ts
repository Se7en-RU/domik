import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { configureHouseMaterial } from "./realistic-materials";
import { vanityBowl } from "./vanity";

const sofaIds = new Set(["F1-FUR-SOFA", "F1-FUR-ARMCHAIR"]);
const cabinetIds = new Set([
  "F1-FUR-SIDEBOARD",
  "F1-FUR-ISLAND",
  "F1-FUR-KITCHEN-RUN",
  "F1-FUR-HOB-BASE",
  "F1-FUR-KITCHEN-CORNER",
  "F1-FUR-KITCHEN-RETURN",
  "F1-FUR-KITCHEN-UPPER",
]);

type Finish = "cloth" | "joinery";

function mat(color: number, roughness: number, metalness = 0) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}

function workshop(parent: THREE.Group) {
  const { floor, roomId, furnitureId } = parent.userData;
  let index = 0;
  function put(
    geometry: THREE.BufferGeometry,
    material: THREE.MeshStandardMaterial,
    x = 0,
    y = 0,
    z = 0,
    finish?: Finish,
  ) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = `${furnitureId}-detail-${++index}`;
    mesh.userData = {
      floor,
      roomId,
      furnitureId,
      kind: "furniture",
      baseColor: material.color.clone(),
    };
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if (finish) configureHouseMaterial(mesh, roomId, finish);
    parent.add(mesh);
    return mesh;
  }
  function box(
    material: THREE.MeshStandardMaterial,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    r = 0,
    finish?: Finish,
  ) {
    if (w <= 1e-5 || h <= 1e-5 || d <= 1e-5) return;
    return put(
      r > 0
        ? new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w * 0.47, h * 0.47, d * 0.47))
        : new THREE.BoxGeometry(w, h, d),
      material,
      x,
      y,
      z,
      finish,
    );
  }
  function tube(
    material: THREE.MeshStandardMaterial,
    points: THREE.Vector3[],
    radius: number,
    closed = false,
    segments = 28,
  ) {
    return put(
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3(points, closed),
        segments,
        radius,
        6,
        closed,
      ),
      material,
    );
  }
  return { put, box, tube };
}

function roundedLoop(w: number, d: number, r: number, n = 6): THREE.Vector2[] {
  return Array.from({ length: 4 * (n + 1) }, (_, index) => {
    const quadrant = Math.floor(index / (n + 1));
    const a = ((quadrant + (index % (n + 1)) / n) * Math.PI) / 2;
    const cx = quadrant === 0 || quadrant === 3 ? w / 2 - r : -w / 2 + r;
    const cz = quadrant <= 1 ? d / 2 - r : -d / 2 + r;
    return new THREE.Vector2(cx + r * Math.cos(a), cz + r * Math.sin(a));
  });
}

function softSeam(
  w: number,
  h: number,
  d: number,
  r: number,
  x: number,
  y: number,
  z: number,
  vertical = false,
) {
  return roundedLoop(w, vertical ? h : d, r).map((p) =>
    vertical ? new THREE.Vector3(x + p.x, y + p.y, z) : new THREE.Vector3(x + p.x, y, z + p.y),
  );
}

function seating(parent: THREE.Group, w: number, h: number, d: number) {
  const { box, tube } = workshop(parent);
  const fabric = mat(0x80978d, 0.88);
  const seat = mat(0xd0cdc0, 0.89);
  const piping = mat(0x768980, 0.93);
  const toss = mat(0x9b947c, 0.93);
  const timber = mat(0x614d39, 0.77);
  const feet = 0.085;
  const arm = Math.min(0.165, w * 0.22);
  for (const x of [-w * 0.4, w * 0.4])
    for (const z of [-d * 0.37, d * 0.37])
      box(timber, x, feet / 2, z, 0.064, feet, 0.064, 0.009, "joinery");
  box(fabric, 0, 0.187, 0, w - 0.024, 0.23, d - 0.029, 0.055, "cloth");
  box(fabric, 0, h * 0.51, -d / 2 + 0.081, w - 0.018, h * 0.95, 0.162, 0.051, "cloth");
  for (const x of [-w / 2 + arm / 2, w / 2 - arm / 2]) {
    box(fabric, x, h * 0.397, 0.015, arm, h * 0.67, d - 0.032, 0.057, "cloth");
  }
  const count = w >= 1.7 ? 3 : 1;
  const pitch = (w - 2 * arm - 0.02) / count;
  const cushionDepth = d - 0.235;
  for (let i = 0; i < count; i++) {
    const x = (i - (count - 1) / 2) * pitch;
    box(seat, x, h * 0.476, 0.069, pitch - 0.014, 0.138, cushionDepth, 0.052, "cloth");
    tube(
      piping,
      softSeam(pitch - 0.037, 0, cushionDepth - 0.025, 0.07, x, h * 0.49, 0.069),
      0.0025,
      true,
      32,
    );
    const back = box(
      seat,
      x,
      h * 0.729,
      -d / 2 + 0.177,
      pitch - 0.019,
      h * 0.294,
      0.152,
      0.059,
      "cloth",
    );
    if (back) back.rotation.x = -0.115;
    tube(
      piping,
      softSeam(pitch - 0.048, h * 0.255, 0, 0.061, x, h * 0.729, -d / 2 + 0.25, true),
      0.0023,
      true,
      28,
    );
  }
  if (count > 1) {
    const pillow = box(toss, w * 0.296, h * 0.665, -d * 0.148, 0.36, 0.295, 0.135, 0.065, "cloth");
    if (pillow) pillow.rotation.set(-0.2, 0.29, -0.19);
  }
}

function slabWithCutout(
  box: ReturnType<typeof workshop>["box"],
  stone: THREE.MeshStandardMaterial,
  w: number,
  d: number,
  y: number,
  height: number,
  outer: { x: number; z: number; w: number; d: number },
) {
  const minX = outer.x - outer.w / 2,
    maxX = outer.x + outer.w / 2;
  const minZ = outer.z - outer.d / 2,
    maxZ = outer.z + outer.d / 2;
  box(stone, (minX - w / 2) / 2, y, 0, minX + w / 2, height, d, 0.003, "joinery");
  box(stone, (maxX + w / 2) / 2, y, 0, w / 2 - maxX, height, d, 0.003, "joinery");
  box(stone, outer.x, y, (minZ - d / 2) / 2, outer.w, height, minZ + d / 2, 0.003, "joinery");
  box(stone, outer.x, y, (maxZ + d / 2) / 2, outer.w, height, d / 2 - maxZ, 0.003, "joinery");
}

function cabinetry(
  parent: THREE.Group,
  w: number,
  h: number,
  d: number,
  sink?: { x: number; z: number; w: number; d: number },
) {
  const { box } = workshop(parent);
  const upper = parent.name.endsWith("-UPPER");
  const island = parent.name.endsWith("-ISLAND");
  const carcass = mat(0xccc6ba, 0.87);
  const recessed = mat(0x665f55, 0.92);
  const front = mat(upper ? 0xe9e3d8 : 0xe4ded2, 0.83);
  const worktop = mat(0xb68c61, 0.78);
  const pull = mat(0x493f36, 0.36, 0.5);
  const toe = upper ? 0.012 : 0.071;
  const top = upper ? 0.01 : 0.037;
  const bodyHigh = h - top - toe;
  if (!upper) box(recessed, 0, toe / 2, 0, w - 0.035, toe, d - 0.11, 0.003);
  if (sink) {
    const below = 0.13;
    box(
      carcass,
      0,
      toe + (bodyHigh - below) / 2,
      -0.009,
      w - 0.018,
      bodyHigh - below,
      d - 0.018,
      0.005,
    );
    slabWithCutout(box, worktop, w, d, h - top / 2, top, sink);
  } else {
    box(carcass, 0, toe + bodyHigh / 2, -0.009, w - 0.016, bodyHigh, d - 0.021, 0.004);
    box(
      upper ? front : worktop,
      0,
      h - top / 2,
      0,
      w,
      top,
      d,
      0.006,
      upper ? undefined : "joinery",
    );
  }
  const modules = Math.max(1, Math.round(w / (island ? 0.42 : 0.6)));
  const pitch = w / modules;
  for (let i = 0; i < modules; i++) {
    const x = -w / 2 + pitch * (i + 0.5);
    const levels = island || (parent.name.endsWith("-RETURN") && i === 1) ? 3 : 1;
    const step = (h - top - toe) / levels;
    for (let j = 0; j < levels; j++) {
      const cy = toe + (j + 0.5) * step;
      box(front, x, cy, d / 2 - 0.022, pitch - 0.009, step - 0.008, 0.026, 0.006, undefined);
      const py = upper ? cy - step * 0.37 : cy + step * 0.32;
      for (const ex of [-0.058, 0.058])
        box(pull, x + ex, py, d / 2 - 0.006, 0.012, 0.009, 0.018, 0.002);
      box(pull, x, py, d / 2 - 0.001, 0.139, 0.009, 0.011, 0.003);
    }
  }
}

function basin(parent: THREE.Group, w: number, h: number, d: number) {
  const { put, box } = workshop(parent);
  const steel = new THREE.MeshPhysicalMaterial({
    color: 0xb8b8b2,
    roughness: 0.31,
    metalness: 0.72,
    side: THREE.DoubleSide,
  });
  const drain = mat(0x343936, 0.55, 0.38);
  const rings = [
    { w: w * 0.97, d: d * 0.9, r: 0.043, y: h - 0.013 },
    { w: w * 0.87, d: d * 0.76, r: 0.052, y: h - 0.015 },
    { w: w * 0.81, d: d * 0.7, r: 0.067, y: h - 0.076 },
    { w: w * 0.68, d: d * 0.58, r: 0.072, y: h - 0.116 },
  ];
  const offsets = rings.map((r) => roundedLoop(r.w, r.d, r.r));
  const size = offsets[0].length;
  const positions: number[] = [],
    indices: number[] = [];
  rings.forEach((r, row) => {
    offsets[row].forEach((p, i) => {
      positions.push(p.x, r.y, p.y + 0.011);
      if (row < rings.length - 1) {
        const a = row * size + i,
          b = row * size + ((i + 1) % size);
        indices.push(a, b, a + size, a + size, b, b + size);
      }
    });
  });
  const last = (rings.length - 1) * size;
  const center = positions.length / 3;
  positions.push(0, h - 0.119, 0.011);
  for (let i = 0; i < size; i++) indices.push(last + i, last + ((i + 1) % size), center);
  const bowl = new THREE.BufferGeometry();
  bowl.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  bowl.setIndex(indices);
  bowl.computeVertexNormals();
  put(bowl, steel);
  put(new THREE.CylinderGeometry(0.035, 0.035, 0.007, 22), steel, 0, h - 0.114, 0.039);
  put(new THREE.CylinderGeometry(0.023, 0.023, 0.009, 18), drain, 0, h - 0.111, 0.039);
  put(new THREE.CylinderGeometry(0.035, 0.035, 0.04, 20), steel, 0, h, -d * 0.411);
  const faucet = [
    [0, h - 0.005, -d * 0.411],
    [0, h + 0.109, -d * 0.411],
    [0, h + 0.186, -d * 0.386],
    [0, h + 0.208, -d * 0.239],
    [0, h + 0.182, -d * 0.074],
    [0, h + 0.128, -d * 0.036],
  ].map((p) => new THREE.Vector3(...(p as [number, number, number])));
  const satin = new THREE.MeshPhysicalMaterial({
    color: 0xc2c3bd,
    metalness: 0.86,
    roughness: 0.245,
    clearcoat: 0.18,
    clearcoatRoughness: 0.2,
  });
  put(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(faucet), 36, 0.014, 16, false), satin);
  // Machined collar, lever and aerator on the existing mixer.
  const back = -d * 0.411,
    tip = -d * 0.036;
  put(new THREE.CylinderGeometry(0.02, 0.022, 0.052, 28), satin, 0, h + 0.046, back);
  put(new THREE.CylinderGeometry(0.0205, 0.0205, 0.002, 28), drain, 0, h + 0.067, back);
  const spindle = put(
    new THREE.CylinderGeometry(0.013, 0.013, 0.028, 24),
    satin,
    0.025,
    h + 0.045,
    back,
  );
  spindle.rotation.z = Math.PI / 2;
  const lever = box(satin, 0.04, h + 0.075, back + 0.01, 0.008, 0.077, 0.014, 0.003);
  if (lever) lever.rotation.x = 0.28;
  put(new THREE.CylinderGeometry(0.015, 0.016, 0.018, 24), satin, 0, h + 0.125, tip);
  put(new THREE.CylinderGeometry(0.012, 0.012, 0.002, 24), drain, 0, h + 0.116, tip);
  const rim = put(new THREE.TorusGeometry(0.026, 0.002, 6, 36), satin, 0, h - 0.108, 0.039);
  rim.rotation.x = Math.PI / 2;
}

function cooktop(parent: THREE.Group, w: number, h: number, d: number) {
  const { box, put } = workshop(parent);
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x171718,
    roughness: 0.23,
    metalness: 0.23,
    clearcoat: 1,
    clearcoatRoughness: 0.21,
  });
  const print = mat(0x62615d, 0.75);
  const brushed = mat(0x666765, 0.31, 0.65);
  box(brushed, 0, h - 0.009, 0, w, 0.014, d, 0.004);
  box(glass, 0, h, 0, w - 0.011, 0.008, d - 0.011, 0.003);
  for (const [x, z, r] of [
    [-w * 0.24, -d * 0.24, 0.071],
    [w * 0.24, -d * 0.24, 0.091],
    [-w * 0.24, d * 0.16, 0.096],
    [w * 0.24, d * 0.16, 0.068],
  ]) {
    const ring = put(new THREE.RingGeometry(r - 0.001, r + 0.001, 64), print, x, h + 0.0041, z);
    ring.rotation.x = -Math.PI / 2;
    ring.castShadow = false;
    ring.material.polygonOffset = true;
    ring.material.polygonOffsetFactor = -1;
    ring.material.polygonOffsetUnits = -1;
  }
  for (const x of [-w * 0.23, -w * 0.14, 0, w * 0.11, w * 0.23]) {
    const key = put(new THREE.CircleGeometry(0.0045, 10), print, x, h + 0.0041, d * 0.39);
    key.rotation.x = -Math.PI / 2;
    key.castShadow = false;
  }
}

function floorLamp(parent: THREE.Group, w: number, h: number) {
  const { put } = workshop(parent);
  const bronze = mat(0x584b3c, 0.34, 0.68);
  const trim = mat(0xb59662, 0.32, 0.6);
  const radius = w / 2;
  const bottom = h - 0.3;
  const profile = [
    [0, 0],
    [radius - 0.008, 0],
    [radius, 0.006],
    [radius, 0.021],
    [radius - 0.006, 0.028],
    [0.024, 0.033],
    [0.012, 0.052],
    [0.012, bottom + 0.036],
    [0, bottom + 0.036],
  ];
  put(
    new THREE.LatheGeometry(
      profile.map(([r, y]) => new THREE.Vector2(r, y)),
      40,
    ),
    bronze,
  );
  const linen = mat(0xe5d6b9, 0.86);
  linen.side = THREE.DoubleSide;
  linen.emissive.set(0xffbf79);
  // Light from the bulb reaches the ends of the shade at a grazing angle.
  // Bake the axial falloff once instead of adding another light to the scene.
  const profilePixels = new Uint8Array(64 * 4);
  for (let i = 0; i < 64; i++) {
    const height = (i / 63 - 0.5) * 0.28;
    const value = Math.round(255 / Math.pow(1 + (height / radius) ** 2, 1.5));
    profilePixels.set([value, value, value, 255], i * 4);
  }
  linen.emissiveMap = new THREE.DataTexture(profilePixels, 1, 64);
  linen.emissiveMap.magFilter = THREE.LinearFilter;
  linen.emissiveMap.needsUpdate = true;
  linen.emissiveIntensity = 1.6;
  const shade = put(
    new THREE.CylinderGeometry(radius * 0.81, radius - 0.003, 0.28, 64, 1, true),
    linen,
    0,
    bottom + 0.14,
    0,
    "cloth",
  );
  shade.castShadow = false;
  for (const [r, y] of [
    [radius - 0.003, bottom],
    [radius * 0.81, bottom + 0.28],
  ]) {
    put(new THREE.TorusGeometry(r, 0.0025, 6, 56), trim, 0, y, 0).rotation.x = Math.PI / 2;
  }
  const diffuser = mat(0xf4deba, 0.74);
  diffuser.emissive.set(0xffdbac);
  diffuser.emissiveIntensity = 1.9;
  put(
    new THREE.CylinderGeometry(radius - 0.008, radius - 0.008, 0.005, 40),
    diffuser,
    0,
    bottom + 0.014,
  ).castShadow = false;
  const light = new THREE.SpotLight(0xffd69f, 3.8, 1.77, 1.22, 0.84, 2);
  light.position.set(0, bottom + 0.01, 0);
  light.target.position.set(0, 0.52, -0.34);
  parent.add(light, light.target);
}

function sideTable(parent: THREE.Group, w: number, h: number) {
  const { put } = workshop(parent);
  const edge = w / 2;
  const section = [
    [0, h - 0.039],
    [edge - 0.02, h - 0.039],
    [edge - 0.004, h - 0.025],
    [edge, h - 0.019],
    [edge, h - 0.006],
    [edge - 0.005, h],
    [0, h],
  ];
  put(
    new THREE.LatheGeometry(
      section.map(([x, y]) => new THREE.Vector2(x, y)),
      48,
    ),
    mat(0xb68c61, 0.65),
    0,
    0,
    0,
    "joinery",
  );
  const foot = [
    [0, 0],
    [w * 0.28, 0],
    [w * 0.28, 0.016],
    [w * 0.26, 0.023],
    [0.038, 0.036],
    [0.022, 0.056],
    [0.022, h - 0.068],
    [0.053, h - 0.039],
    [0, h - 0.039],
  ];
  put(
    new THREE.LatheGeometry(
      foot.map(([x, y]) => new THREE.Vector2(x, y)),
      40,
    ),
    mat(0x53463c, 0.37, 0.55),
  );
}

function mediaConsole(parent: THREE.Group, w: number, h: number, d: number) {
  const { box } = workshop(parent);
  const dark = mat(0x292623, 0.39, 0.45);
  const oak = mat(0xb78a60, 0.68);
  box(dark, 0, 0.039, 0, w - 0.14, 0.078, d - 0.1, 0.008);
  box(oak, 0, 0.288, -0.014, w, 0.424, d - 0.028, 0.009, "joinery");
  box(dark, 0, 0.284, d / 2 - 0.025, w - 0.012, 0.393, 0.008);
  for (const x of [-w / 3, 0, w / 3]) {
    box(oak, x, 0.278, d / 2 - 0.011, w / 3 - 0.006, 0.372, 0.022, 0.004, "joinery");
  }
  const z = -d * 0.2;
  box(dark, 0, 0.508, z + 0.04, 0.49, 0.016, 0.196, 0.007);
  box(dark, 0, 0.59, z, 0.112, 0.16, 0.036, 0.006);
  box(dark, 0, h - 0.36, z, 0.9 * w, 0.7, 0.045, 0.009);
  box(mat(0x20252c, 0.19, 0.14), 0, h - 0.358, z + 0.023, 0.9 * w - 0.022, 0.675, 0.004, 0.0015);
}

function vanity(parent: THREE.Group, w: number, h: number, d: number) {
  const { box, put } = workshop(parent);
  const chrome = mat(0xcdd1d3, 0.24, 0.55);
  const graphite = mat(0x393638, 0.42, 0.48);
  const ceramic = mat(0xf6f5ef, 0.22);
  const oak = mat(0xbf966d, 0.68);
  const suspended = parent.name === "F2-FUR-BATH-VANITY";
  const base = suspended ? 0.285 : 0.075;
  if (!suspended) box(graphite, 0, 0.038, 0, w - 0.09, 0.076, d - 0.1, 0.004);
  box(
    oak,
    0,
    (h - 0.15 + base) / 2,
    -0.014,
    w - 0.032,
    h - 0.15 - base,
    d - 0.046,
    0.005,
    "joinery",
  );
  for (const sign of [-1, 1])
    box(oak, sign * (w / 2 - 0.027), h - 0.097, -0.014, 0.022, 0.106, d - 0.046, 0.002, "joinery");
  const pitch = (h - 0.048 - base) / 2;
  for (const y of [base + 0.5 * pitch, base + 1.5 * pitch]) {
    box(mat(0xece7de, 0.49), 0, y, d / 2 - 0.022, w - 0.034, pitch - 0.009, 0.026, 0.006);
    box(graphite, 0, y + pitch / 2 - 0.04, d / 2 - 0.009, 0.204, 0.01, 0.018, 0.003);
  }
  put(vanityBowl(w, d), ceramic, 0, h, 0);
  put(new THREE.CylinderGeometry(0.032, 0.032, 0.006, 32), graphite, 0, h - 0.126, 0.026);
  put(new THREE.CylinderGeometry(0.028, 0.028, 0.007, 32), chrome, 0, h - 0.121, 0.026);
  const z = -d / 2 + 0.055;
  put(new THREE.CylinderGeometry(0.027, 0.027, 0.009, 32), chrome, 0, h + 0.0045, z);
  put(new THREE.CylinderGeometry(0.021, 0.021, 0.148, 32), chrome, 0, h + 0.08, z);
  box(chrome, 0, h + 0.115, z + 0.068, 0.037, 0.023, 0.144, 0.006);
  put(new THREE.CylinderGeometry(0.012, 0.012, 0.009, 20), graphite, 0, h + 0.101, z + 0.122);
  box(chrome, 0, h + 0.159, z + 0.035, 0.038, 0.012, 0.109, 0.005);
}

const detailBuilders = new Map([
  ["F1-FUR-LAMP", floorLamp],
  ["F1-FUR-TV", mediaConsole],
  ["F1-FUR-SIDE-TABLE", sideTable],
  ["F1-FUR-BATH-VANITY", vanity],
  ["F2-FUR-BATH-VANITY", vanity],
  ["F2-FUR-SHOWER-VANITY", vanity],
  ["F1-FUR-SINK", basin],
  ["F1-FUR-HOB", cooktop],
]);

/** Replaces only viewer meshes inside the original furniture anchors. */
export function detailLivingKitchenFurniture(root: THREE.Object3D): void {
  const groups = new Map<string, THREE.Group>();
  root.traverse((object) => {
    if (object instanceof THREE.Group && object.userData.furnitureId === object.name)
      groups.set(object.name, object);
  });
  for (const [id, group] of groups) {
    const build = detailBuilders.get(id);
    if (!sofaIds.has(id) && !cabinetIds.has(id) && !build) continue;
    if (group.userData.viewerDetail) continue;
    const [w, h, d] = group.userData.size as [number, number, number];
    if (![w, h, d].every((n) => Number.isFinite(n) && n > 0.15)) continue;
    group.userData.viewerDetail = true;
    for (const part of [...group.children]) {
      if (!(part instanceof THREE.Mesh)) continue;
      group.remove(part);
      part.geometry.dispose();
      if (Array.isArray(part.material)) part.material.forEach((m) => m.dispose());
      else part.material.dispose();
    }
    if (sofaIds.has(id)) seating(group, w, h, d);
    else if (build) build(group, w, h, d);
    else {
      const sinkGroup = id === "F1-FUR-KITCHEN-RUN" ? groups.get("F1-FUR-SINK") : undefined;
      let opening;
      if (sinkGroup) {
        root.updateMatrixWorld(true);
        const p = group.worldToLocal(sinkGroup.getWorldPosition(new THREE.Vector3()));
        const [sw, , sd] = sinkGroup.userData.size as [number, number, number];
        opening = { x: p.x, z: p.z + 0.011, w: sw * 0.87, d: sd * 0.76 };
      }
      cabinetry(group, w, h, d, opening);
    }
  }
}
