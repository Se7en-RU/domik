import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import type originalSpec from "../lib/house.json";
import { wovenFabric, nightstandOak } from "./bedroom-furniture";
import { sconces, tvLightMap, tvStrips, wallChart } from "./bedroom-fixtures";
import { pocketRise, upperRails } from "./curtain-pockets";
import { upperHeightAt } from "../lib/model.mjs";

type Part = "curtain" | "bedroom-decoration" | "bedroom-ceiling-fixture";
const textureColors = [0x987052, 0x9f7756, 0xab7e58, 0x8e674a, 0xa17351] as const;

export function createBedroomDetails(
  spec: typeof originalSpec,
  linen = wovenFabric(false),
  grain = nightstandOak(),
): {
  group: THREE.Group;
  lights: THREE.Group;
} {
  const group = new THREE.Group();
  group.name = "F2-BED · отделка и свет";
  const lights = new THREE.Group();
  lights.name = "F2-BED · светильники без карт теней";
  const bedroom = spec.rooms.find((room) => room.id === "F2-BED");
  const west = spec.walls.find((wall) => wall.id === "F2-W09");
  const east = spec.walls.find((wall) => wall.id === "F2-W03");
  const north = spec.walls.find((wall) => wall.id === "F2-W01");
  const door = west?.openings?.find((opening) => opening.id === "F2-D02");
  const window = north?.openings?.find((opening) => opening.id === "F2-WIN03");
  if (!bedroom || !west || !east || !north || !door || !window) return { group, lights };

  const westFace = west.a[0] + west.t / 2;
  const eastFace = east.a[0] - east.t / 2;
  const northFace = north.a[1] + north.t / 2;
  const westExtent = west.b[1];
  const windowL = north.a[0] + window.start;
  const windowR = windowL + window.width;
  const tvZ = (west.a[1] + door.start + door.width + westExtent) / 2;
  const ceiling = (x: number, z: number) => upperHeightAt(x, z, spec.parameters);
  const metal = new THREE.MeshStandardMaterial({
    color: 0x201e1c,
    roughness: 0.55,
    metalness: 0.26,
  });
  const carbon = new THREE.MeshStandardMaterial({ color: 0x251d18, roughness: 0.8 });
  const consoleOak = new THREE.MeshStandardMaterial({
    ...grain,
    color: 0x9d7355,
    roughness: 0.65,
    bumpScale: 0.0004,
  });
  function oakBox(
    name: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    mat: THREE.Material,
  ) {
    const geometry = new RoundedBoxGeometry(w, h, d, 1, 0.002);
    const { position, uv, normal } = geometry.attributes;
    for (let i = 0; i < position.count; i++) {
      const side = Math.abs(normal.getZ(i)) > 0.7;
      const top = Math.abs(normal.getY(i)) > 0.7;
      uv.setXY(
        i,
        side ? position.getX(i) : position.getZ(i) + z,
        top ? position.getX(i) : position.getY(i) + y,
      );
    }
    const panel = mesh(name, geometry, mat);
    panel.position.set(x, y, z);
  }
  const screen = new THREE.MeshPhysicalMaterial({
    color: 0x13181c,
    roughness: 0.41,
    metalness: 0,
    specularIntensity: 0.44,
    clearcoat: 0.14,
    clearcoatRoughness: 0.46,
  });
  const glow = new THREE.MeshStandardMaterial({
    color: 0xffe6af,
    emissive: 0xffb56b,
    emissiveIntensity: 2.2,
    roughness: 0.65,
  });
  const trackGlow = new THREE.MeshBasicMaterial({ color: 0xffe6bf });
  const quieter = new THREE.MeshStandardMaterial({
    color: 0xe7be86,
    emissive: 0xffaa5d,
    emissiveIntensity: 1.15,
    roughness: 0.76,
  });

  function mesh(
    name: string,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    kind: Part = "bedroom-decoration",
    shadow = true,
  ) {
    const m = new THREE.Mesh(geo, mat);
    m.name = `F2-BED · ${name}`;
    m.userData = { kind, floor: 2, roomId: "F2-BED", styledBedroom: true };
    m.castShadow = shadow;
    m.receiveShadow = true;
    group.add(m);
    return m;
  }
  function box(
    name: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    mat: THREE.Material,
    kind: Part = "bedroom-decoration",
    shadow = true,
  ) {
    const m = mesh(name, new THREE.BoxGeometry(w, h, d), mat, kind, shadow);
    m.position.set(x, y, z);
    return m;
  }
  const slatStart = west.a[1] + door.start + door.width + 0.095;
  const slatEnd = westExtent - 0.075;
  const slatTop = Math.min(2.77, ceiling(westFace + 0.04, tvZ) - 0.065);
  const slatBottom = 0.09;
  const slatHeight = slatTop - slatBottom;
  const slatMiddle = (slatStart + slatEnd) / 2;
  box(
    "подложка из тёмного войлока",
    westFace + 0.012,
    (slatTop + slatBottom) / 2,
    slatMiddle,
    0.012,
    slatHeight,
    slatEnd - slatStart,
    carbon,
  );
  // One draw for the whole timber screen, with a different cut and tint per slat.
  const slats: THREE.BufferGeometry[] = [];
  const material = new THREE.MeshStandardMaterial({
    ...grain,
    vertexColors: true,
    bumpScale: 0.00045,
    roughness: 0.7,
    lightMap: tvLightMap(),
    lightMapIntensity: 3.2,
  });
  for (let z = slatStart + 0.014, i = 0; z < slatEnd - 0.018; z += 0.043, i++) {
    const g = new RoundedBoxGeometry(0.022, slatHeight, 0.025, 1, 0.0018);
    const { position, uv, normal } = g.attributes;
    const tint = new THREE.Color(textureColors[(i * 3 + Math.floor(i / 6)) % textureColors.length]);
    const rgb = new THREE.BufferAttribute(new Float32Array(position.count * 3), 3);
    const chart = new THREE.BufferAttribute(new Float32Array(position.count * 2), 2);
    for (let j = 0; j < position.count; j++) {
      const y = position.getY(j) + (slatTop + slatBottom) / 2;
      const across = Math.abs(normal.getZ(j)) > 0.7 ? position.getX(j) : position.getZ(j);
      uv.setXY(j, y + i * 0.197, across + i * 0.071);
      chart.setXY(j, 0.5 + (z + position.getZ(j) - tvZ) / wallChart.width, y / wallChart.height);
      const shade = 0.73 + 0.27 * Math.max(0, normal.getX(j));
      rgb.setXYZ(j, tint.r * shade, tint.g * shade, tint.b * shade);
    }
    g.setAttribute("color", rgb);
    g.setAttribute("uv1", chart);
    slats.push(g.translate(westFace + 0.03, (slatTop + slatBottom) / 2, z));
  }
  if (slats.length) {
    const joined = mergeGeometries(slats);
    if (joined) mesh("дубовые рейки", joined, material);
    for (const g of slats) g.dispose();
  }
  box("ТВ · рама", westFace + 0.071, 1.46, tvZ, 0.044, 0.73, 1.3, metal);
  box("ТВ · стекло экрана", westFace + 0.095, 1.46, tvZ, 0.007, 0.708, 1.278, screen);
  box(
    "ТВ · нижняя подсветка",
    westFace + 0.049,
    tvStrips.height[0],
    tvZ,
    0.013,
    0.012,
    tvStrips.length,
    quieter,
    undefined,
    false,
  );
  box(
    "ТВ · верхняя подсветка",
    westFace + 0.049,
    tvStrips.height[1],
    tvZ,
    0.013,
    0.012,
    tvStrips.length,
    quieter,
    undefined,
    false,
  );
  oakBox("подвесная ТВ-тумба", westFace + 0.197, 0.53, tvZ, 0.307, 0.26, 1.55, consoleOak);
  [-0.52, 0, 0.52].forEach((z, i) => {
    oakBox(
      `фасад тумбы ${i + 1}`,
      westFace + 0.356,
      0.527,
      tvZ + z,
      0.021,
      0.226,
      0.498,
      consoleOak,
    );
    box(`утопленная ручка ${i + 1}`, westFace + 0.368, 0.594, tvZ + z, 0.007, 0.016, 0.27, carbon);
  });

  // Fabric has thin, continuous folds with a sculpted hem, not stacked strips.
  function curtain(
    name: string,
    start: number,
    end: number,
    top: number,
    bottom: number,
    base: number,
    waves: number,
    amplitude: number,
    fabric: THREE.Material,
    phase = 0,
  ) {
    const cols = Math.max(68, Math.ceil(waves * 12));
    const height = top - bottom;
    // Extra rows at the heading and hem define the doubled cloth edges.
    const levels = [
      0,
      0.012,
      0.018,
      0.024,
      0.09,
      0.19,
      0.32,
      0.45,
      0.59,
      0.72,
      0.83,
      0.94,
      1 - 0.046 / height,
      1 - 0.039 / height,
      1 - 0.032 / height,
      1,
    ];
    const rows = levels.length - 1;
    const uv: number[] = [],
      colors: number[] = [];
    const positions: number[] = [];
    const indices: number[] = [];
    for (let j = 0; j <= rows; j++) {
      const t = levels[j];
      for (let i = 0; i <= cols; i++) {
        const u = i / cols;
        const wave =
          u * Math.PI * 2 * waves +
          phase +
          t * 0.41 +
          0.56 * Math.sin(u * 11 + phase + t) +
          0.28 * Math.sin(u * 18 - t * 2);
        const fold = Math.sin(wave) + Math.sin(wave * 2 + 0.2) * 0.16;
        const stitch = j === 2 || j === rows - 2;
        const hem = j < 3 || j > rows - 2 || i === 0 || i === cols;
        const shade = (stitch ? 0.78 : hem ? 0.9 : 1) * (0.94 + 0.06 * Math.sin(wave));
        colors.push(shade, shade, shade);
        uv.push(u * (end - start) * 1.32, (1 - t) * height);
        positions.push(
          THREE.MathUtils.lerp(start, end, u) + Math.sin(u * 15 + phase) * t * 0.012,
          THREE.MathUtils.lerp(
            Math.min(top, ceiling(THREE.MathUtils.lerp(start, end, u), base) + pocketRise - 0.026),
            bottom,
            t,
          ) +
            Math.sin(u * 25 + phase) * t * 0.024,
          base +
            fold * amplitude * (0.65 + t * 0.37) +
            0.012 * Math.sin(Math.PI * t) +
            (hem ? 0.002 : 0),
        );
        if (j < rows && i < cols) {
          const a = j * (cols + 1) + i,
            b = a + cols + 1;
          indices.push(a, b, a + 1, a + 1, b, b + 1);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return mesh(name, geo, fabric, "curtain", !fabric.transparent);
  }
  const olive = new THREE.MeshPhysicalMaterial({
    ...linen,
    bumpScale: 0.00043,
    vertexColors: true,
    sheen: 0.22,
    sheenColor: 0xaba993,
    sheenRoughness: 0.91,
    color: 0x676650,
    roughness: 1,
    side: THREE.DoubleSide,
  });
  const sheer = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: linen.map,
    color: 0xf3eddf,
    roughness: 0.93,
    side: THREE.DoubleSide,
    transparent: true,
    // Keep the fabric visibly in front of the window without replacing the
    // view with a uniformly glowing veil. Its pleats are a single thin sheet.
    opacity: 0.34,
    emissive: 0xfff6e4,
    emissiveIntensity: 0.16,
    depthWrite: false,
    forceSinglePass: true,
  });
  const curtainTop = ceiling(windowL, northFace) + pocketRise - 0.026;
  curtain(
    "льняная штора слева",
    Math.max(westFace + 0.015, windowL - 0.24),
    windowL + 0.13,
    curtainTop,
    0.09,
    northFace + upperRails[1],
    4.5,
    0.023,
    olive,
  );
  curtain(
    "льняная штора справа",
    windowR - 0.1,
    eastFace - 0.014,
    curtainTop,
    0.09,
    northFace + upperRails[1],
    (eastFace - windowR + 0.1) / 0.095,
    0.019,
    olive,
    0.4,
  );
  curtain(
    "тюль слева",
    windowL + 0.02,
    windowL + window.width * 0.5,
    curtainTop,
    0.13,
    northFace + upperRails[0],
    6,
    0.019,
    sheer,
  );
  curtain(
    "тюль справа",
    windowR - window.width * 0.5,
    windowR - 0.02,
    curtainTop,
    0.13,
    northFace + upperRails[0],
    6,
    0.019,
    sheer,
    0.9,
  );
  box(
    "линия света у окна",
    (windowL + windowR) / 2,
    curtainTop - 0.02,
    northFace + 0.2,
    window.width + 0.1,
    0.011,
    0.012,
    quieter,
    "bedroom-ceiling-fixture",
    false,
  );

  // The shared architectural skirting now covers both of these walls.
  const wallSconceZ = sconces.z;
  wallSconceZ.forEach((z, i) => {
    const mount = mesh(
      `бра ${i + 1} · настенное основание`,
      new THREE.CylinderGeometry(sconces.mountingRadius, sconces.mountingRadius, 0.016, 24),
      metal,
    );
    mount.rotation.z = Math.PI / 2;
    mount.position.set(eastFace - 0.011, sconces.y, z);
    box(
      `бра ${i + 1} · скрытый крепёж`,
      eastFace - 0.048,
      sconces.y,
      z,
      0.063,
      0.028,
      0.021,
      metal,
    );
    const profile = mesh(
      `бра ${i + 1} · профиль`,
      new RoundedBoxGeometry(0.026, sconces.length, 0.022, 1, 0.0025),
      metal,
    );
    profile.position.set(eastFace - 0.093, sconces.y, z);
    box(
      `бра ${i + 1} · задний рассеиватель`,
      eastFace - sconces.setback,
      sconces.y,
      z,
      0.004,
      sconces.length - 0.014,
      0.016,
      glow,
      undefined,
      false,
    );
  });

  // Flush tracks follow the actual sloping piecewise roof profile.
  const ceilingKind = "bedroom-ceiling-fixture";
  function withSlope(
    name: string,
    a: THREE.Vector3,
    b: THREE.Vector3,
    width: number,
    thickness: number,
    material: THREE.Material,
    shadow = false,
  ) {
    const direction = b.clone().sub(a);
    const m = mesh(
      name,
      new THREE.BoxGeometry(width, thickness, direction.length()),
      material,
      ceilingKind,
      shadow,
    );
    m.position.copy(a).lerp(b, 0.5);
    const axisZ = direction.normalize();
    const axisX = new THREE.Vector3(0, 1, 0).cross(axisZ).normalize();
    const axisY = axisZ.clone().cross(axisX);
    m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(axisX, axisY, axisZ));
    return m;
  }
  function track(x: number, z: number, drop: number) {
    return new THREE.Vector3(x, ceiling(x, z) - drop, z);
  }
  const slopeKnee =
    (spec.parameters.upperMainWidth ?? eastFace) -
    ((spec.parameters.upperHeight - spec.parameters.rightKneeHeight) *
      spec.parameters.rightSlopeRun) /
      (spec.parameters.technicalUpperHeight - spec.parameters.rightKneeHeight);
  const railX = [6.19, slopeKnee, 8.44].filter(
    (x, i, all) => i === 0 || i === all.length - 1 || (x > all[0] && x < all[all.length - 1]),
  );
  for (const z of [1.32, 2.89]) {
    for (let i = 1; i < railX.length; i++) {
      const a = railX[i - 1],
        b = railX[i];
      withSlope("чёрный трек", track(a, z, 0.038), track(b, z, 0.038), 0.046, 0.032, metal);
      const width = (b - a) * 0.28;
      const mid = (a + b) / 2 + (b - a) * 0.09;
      withSlope(
        "вставка тёплого света",
        track(mid - width / 2, z, 0.061),
        track(mid + width / 2, z, 0.061),
        0.024,
        0.014,
        trackGlow,
      );
    }
  }
  for (const x of [railX[0], railX[railX.length - 1]]) {
    withSlope(
      "перемычка утопленного трека",
      track(x, 1.32, 0.038),
      track(x, 2.89, 0.038),
      0.046,
      0.032,
      metal,
    );
  }
  // Broad task light and soft backlighting use the fixture anchors above.
  function area(
    color: number,
    power: number,
    w: number,
    h: number,
    at: THREE.Vector3,
    target: THREE.Vector3,
  ) {
    const light = new THREE.RectAreaLight(color, power, w, h);
    light.position.copy(at);
    light.lookAt(target);
    lights.add(light);
  }
  const centre = (windowL + windowR) / 2;
  area(
    0xffbd77,
    17,
    window.width + 0.1,
    0.08,
    new THREE.Vector3(centre, curtainTop - 0.11, northFace + 0.2),
    new THREE.Vector3(centre, curtainTop - 0.46, northFace + 0.11),
  );
  // The receiving wall uses an irradiance atlas from the same finite strips.
  // Fixtures face the wall; only a faint reflected fill should reach furniture.
  for (const z of wallSconceZ) {
    point("F2-BED · отражённый свет бра", eastFace - 0.21, sconces.y, z, 0xffc283, 0.16, 1.2);
  }
  function point(
    name: string,
    x: number,
    y: number,
    z: number,
    color: number,
    power: number,
    range: number,
  ) {
    const light = new THREE.PointLight(color, power, range, 2);
    light.name = name;
    light.position.set(x, y, z);
    light.castShadow = false;
    lights.add(light);
  }
  point("F2-BED · рассеянный свет треков", 7.08, 2.15, 2.08, 0xffedda, 1.95, 4);
  return { group, lights };
}
