import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import type originalSpec from "../lib/house.json";

type Spec = typeof originalSpec;
type XYZ = [number, number, number];

const standard = (color: number, roughness: number, metalness = 0) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness });

function place(
  parent: THREE.Group,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  at: XYZ,
  casts = true,
) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(...at);
  mesh.castShadow = casts;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function box(
  group: THREE.Group,
  material: THREE.Material,
  at: XYZ,
  size: XYZ,
  radius = 0,
  casts = true,
) {
  return place(
    group,
    radius ? new RoundedBoxGeometry(...size, 2, radius) : new THREE.BoxGeometry(...size),
    material,
    at,
    casts,
  );
}

function beam(group: THREE.Group, material: THREE.Material, a: XYZ, b: XYZ, radius: number) {
  const from = new THREE.Vector3(...a);
  const delta = new THREE.Vector3(...b).sub(from);
  const mesh = place(
    group,
    new THREE.CylinderGeometry(radius, radius, delta.length(), 8),
    material,
    from.addScaledVector(delta, 0.5).toArray(),
  );
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize());
  return mesh;
}

/** One mipmapped world-space mesh instead of hundreds of grid bars. */
function ceilingGrid(polygon: number[][], fixture: THREE.Group, y: number) {
  const n = 64;
  const pixels = new Uint8Array(n * n * 4);
  for (let z = 0; z < n; z++) {
    for (let x = 0; x < n; x++) {
      const d = Math.min(x, z, n - x - 1, n - z - 1);
      const value = d === 0 ? 70 : d === 1 ? 49 : d === 2 ? 35 : 21;
      pixels.set([value, value, value + 1, 255], (x + z * n) * 4);
    }
  }
  const map = new THREE.DataTexture(pixels, n, n);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.anisotropy = 8;
  map.needsUpdate = true;

  const shape = new THREE.Shape(polygon.map(([x, z]) => new THREE.Vector2(x, z)));
  const geo = new THREE.ShapeGeometry(shape);
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 0.115, uv.getY(i) / 0.115);
  geo.rotateX(Math.PI / 2);
  const mesh = place(
    fixture,
    geo,
    new THREE.MeshStandardMaterial({ map, roughness: 0.83, metalness: 0.13 }),
    [0, y, 0],
    false,
  );
  mesh.name = "Black micro-grid finish";
}

type Section = [z: number, halfWidth: number, lip: number, crown: number];

function loft(parent: THREE.Group, material: THREE.Material, sections: Section[], bottom: number) {
  const vertices: number[] = [];
  const indices: number[] = [];
  const segments = 24;
  for (const [z, w, lip, crown] of sections) {
    for (let j = 0; j < segments; j++) {
      const theta = (j / segments) * Math.PI * 2;
      const v = Math.sin(theta);
      vertices.push(Math.cos(theta) * w, lip + v * (v > 0 ? crown - lip : lip - bottom), z);
    }
  }
  for (let i = 1; i < sections.length; i++) {
    for (let j = 0; j < segments; j++) {
      const a = (i - 1) * segments + j;
      const b = (i - 1) * segments + ((j + 1) % segments);
      const c = a + segments;
      const d = b + segments;
      indices.push(a, b, d, a, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return place(parent, geo, material, [0, 0, 0]);
}

function car(root: THREE.Group, at: XYZ) {
  const car = new THREE.Group();
  car.name = "Silver sports coupé (illustrative)";
  car.position.set(...at);
  root.add(car);
  const paint = new THREE.MeshPhysicalMaterial({
    color: 0x92908a,
    roughness: 0.33,
    metalness: 0.63,
    clearcoat: 0.68,
    clearcoatRoughness: 0.21,
  });
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x242c32,
    roughness: 0.18,
    metalness: 0.39,
    clearcoat: 0.83,
    clearcoatRoughness: 0.15,
  });
  const rubber = standard(0x171719, 0.94);
  const black = standard(0x1b1c1e, 0.72);
  const bright = standard(0xbbbdbf, 0.27, 0.83);
  const lamp = new THREE.MeshPhysicalMaterial({
    color: 0xc3deec,
    roughness: 0.19,
    metalness: 0.38,
    clearcoat: 0.9,
  });
  const red = standard(0x881e25, 0.28, 0.41);
  loft(
    car,
    paint,
    [
      [-2.25, 0.02, 0.52, 0.54],
      [-2.18, 0.65, 0.53, 0.69],
      [-2.02, 0.83, 0.55, 0.76],
      [-1.76, 0.938, 0.57, 0.88],
      [-1.23, 0.96, 0.57, 0.92],
      [-0.62, 0.937, 0.54, 0.88],
      [0.26, 0.91, 0.53, 0.85],
      [0.8, 0.93, 0.51, 0.82],
      [1.32, 0.95, 0.49, 0.79],
      [1.7, 0.9, 0.47, 0.67],
      [1.99, 0.81, 0.45, 0.59],
      [2.16, 0.63, 0.45, 0.54],
      [2.23, 0.02, 0.42, 0.44],
    ],
    0.22,
  );
  loft(
    car,
    glass,
    [
      [-1.65, 0.42, 0.8, 0.82],
      [-1.48, 0.57, 0.82, 0.96],
      [-0.99, 0.71, 0.86, 1.22],
      [-0.6, 0.735, 0.87, 1.34],
      [-0.17, 0.727, 0.87, 1.39],
      [0.23, 0.7, 0.86, 1.35],
      [0.45, 0.675, 0.84, 1.26],
      [0.88, 0.64, 0.8, 0.97],
      [1.05, 0.52, 0.79, 0.8],
    ],
    0.76,
  );
  loft(
    car,
    paint,
    [
      [-0.91, 0.31, 1.194, 1.223],
      [-0.64, 0.46, 1.275, 1.35],
      [-0.2, 0.49, 1.322, 1.404],
      [0.19, 0.45, 1.29, 1.369],
      [0.34, 0.35, 1.255, 1.305],
    ],
    1.22,
  );
  for (const sign of [-1, 1]) {
    const lens = place(car, new THREE.SphereGeometry(1, 16, 9), lamp, [sign * 0.695, 0.675, 1.55]);
    lens.scale.set(0.148, 0.065, 0.22);
    lens.rotation.x = -0.22;
    const lensInner = place(car, new THREE.SphereGeometry(1, 12, 8), glass, [
      sign * 0.692,
      0.703,
      1.583,
    ]);
    lensInner.scale.set(0.106, 0.039, 0.143);
    box(car, red, [sign * 0.647, 0.675, -2.05], [0.385, 0.055, 0.091], 0.021);
    box(car, paint, [sign * 0.855, 0.94, 0.64], [0.225, 0.105, 0.14], 0.045);
    beam(car, black, [sign * 0.698, 0.89, 0.575], [sign * 0.888, 0.92, 0.635], 0.024);

    for (const z of [-1.38, 1.27]) {
      const tire = place(car, new THREE.CylinderGeometry(0.337, 0.337, 0.235, 32), rubber, [
        sign * 0.885,
        0.338,
        z,
      ]);
      tire.rotation.z = Math.PI / 2;
      const wheel = new THREE.Group();
      wheel.position.set(sign * 1.005, 0.338, z);
      wheel.rotation.y = (sign * Math.PI) / 2;
      car.add(wheel);
      place(wheel, new THREE.CircleGeometry(0.253, 28), black, [0, 0, 0]);
      place(wheel, new THREE.TorusGeometry(0.244, 0.019, 7, 28), bright, [0, 0, 0.006]);
      place(wheel, new THREE.CircleGeometry(0.077, 18), bright, [0, 0, 0.016]);
      for (let n = 0; n < 8; n++) {
        const a = (n / 8) * 2 * Math.PI;
        box(
          wheel,
          bright,
          [0.15 * Math.cos(a), 0.15 * Math.sin(a), 0.011],
          [0.191, 0.026, 0.012],
        ).rotation.z = a + 0.08;
      }
    }
  }
  box(car, black, [0, 0.295, 2.081], [1.44, 0.221, 0.16], 0.058);
  for (let k = 0; k < 4; k++)
    box(car, bright, [0, 0.258 + 0.032 * k, 2.162], [1.225, 0.011, 0.018]);
  box(car, black, [0, 0.336, 2.177], [0.37, 0.105, 0.018], 0.008);

  // Local grounding under the parked vehicle, not a directional shadow map.
  const n = 48;
  const data = new Uint8Array(n * n * 4);
  for (let z = 0; z < n; z++)
    for (let x = 0; x < n; x++) {
      const u = Math.abs((x + 0.5) / n - 0.5) * 2;
      const v = Math.abs((z + 0.5) / n - 0.5) * 2;
      const a = 1 - THREE.MathUtils.smoothstep(Math.hypot(u ** 3, v ** 3), 0.06, 0.95);
      data.set([4, 5, 6, Math.round(112 * a)], (z * n + x) * 4);
    }
  const map = new THREE.DataTexture(data, n, n);
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  const shadow = place(
    car,
    new THREE.PlaneGeometry(2.42, 4.65),
    new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }),
    [0, 0.009, 0],
    false,
  );
  shadow.rotation.x = -Math.PI / 2;
}

export function createGarageReference(
  spec: Spec,
  sceneRoot?: THREE.Object3D,
): {
  furniture: THREE.Group;
  fixtures: THREE.Group;
} {
  const furniture = new THREE.Group();
  const fixtures = new THREE.Group();
  furniture.name = "Garage reference props";
  fixtures.name = "Garage reference finish and lights";
  const config = spec.garage;
  const room = spec.rooms.find((r) => r.id === config.roomId);
  if (!room) return { furniture, fixtures };
  const poly = room.polygon;
  const y = config.floorOffset;
  const top = y + config.ceilingHeight;
  const [left, right] = [Math.min(...poly.map((p) => p[0])), Math.max(...poly.map((p) => p[0]))];
  const front = Math.min(
    poly[config.outlineVertices.frontLeft][1],
    poly[config.outlineVertices.frontRight][1],
  );
  const shortBack = poly[config.outlineVertices.backLeft][1];
  const longBack = poly[config.outlineVertices.backRight][1];
  if (right - left < 5.2 || front - shortBack < 5.5) return { furniture, fixtures };

  ceilingGrid(poly, fixtures, top - 0.003);
  const black = standard(0x202126, 0.74, 0.26);
  const warmWhite = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.7, 1.63, 1.47) });
  const ledStart = shortBack + 0.29;
  const ledEnd = front - 0.45;
  for (const f of [0.19, 0.5, 0.82]) {
    const x = THREE.MathUtils.lerp(left, right, f);
    const z = (ledStart + ledEnd) / 2;
    const len = ledEnd - ledStart;
    box(fixtures, black, [x, top - 0.028, z], [0.059, 0.049, len + 0.025], 0, false);
    box(fixtures, warmWhite, [x, top - 0.054, z], [0.033, 0.009, len], 0, false);
    const fill = new THREE.RectAreaLight(0xffefd8, 5.7, 0.21, len);
    fill.position.set(x, top - 0.067, z);
    fill.rotation.x = -Math.PI / 2;
    fixtures.add(fill);
  }
  const bounce = new THREE.PointLight(0xd4e1f4, 10.5, 5.5, 2);
  bounce.position.set((left + right) / 2, y + 1.05, (ledStart + ledEnd) / 2);
  fixtures.add(bounce);

  // Skirting follows the solid right wall; no new material over door or gate.
  const skirt = standard(0x949498, 0.86);
  box(
    fixtures,
    skirt,
    [right - 0.012, y + 0.066, (front + longBack) / 2],
    [0.021, 0.132, front - longBack - 0.03],
    0,
    false,
  );
  const rack = spec.furniture.items.find((item) => item.id === "F1-GARAGE-TOOL-RACK");
  const tool = standard(0x3e4148, 0.78);
  const grips = standard(0x6a6e71, 0.54, 0.4);
  const boxLight = standard(0x76706a, 0.76);
  // Add small items to the existing measured rack, without replacing it.
  if (rack) {
    const shelf = standard(0x44464a, 0.68, 0.23);
    const uprights = standard(0x292b2e, 0.63, 0.36);
    sceneRoot?.getObjectByName(rack.id)?.traverse((object) => {
      if (!(object instanceof THREE.Mesh) || !(object.material instanceof THREE.Material)) return;
      object.material.dispose();
      const p = object.geometry.parameters as { width?: number; height?: number } | undefined;
      object.material = (p?.height ?? 0) > (p?.width ?? 0) ? uprights : shelf;
    });
    const [x, z] = rack.position;
    for (const [dx, dy, dz, w, h, d, handle] of [
      [-0.78, 0.685, 0.02, 0.66, 0.13, 0.38, 1],
      [0.45, 0.705, 0.06, 0.52, 0.17, 0.3, 0],
      [-0.65, 1.135, 0.03, 0.45, 0.19, 0.27, 0],
      [0.7, 1.1, 0.02, 0.68, 0.12, 0.35, 1],
      [0.55, 1.535, 0.05, 0.56, 0.15, 0.33, 1],
    ]) {
      box(furniture, handle ? tool : boxLight, [x + dx, y + dy, z + dz], [w, h, d], 0.019);
      if (handle)
        box(
          furniture,
          grips,
          [x + dx, y + dy + 0.015, z + dz + d / 2 + 0.009],
          [0.12, 0.028, 0.024],
          0.006,
        );
    }
  }

  const bike = new THREE.Group();
  bike.name = "Wall-hung bicycle";
  bike.position.set(right - 0.205, y + 1.69, longBack + 1.7);
  bike.rotation.y = -Math.PI / 2;
  furniture.add(bike);
  const rim = standard(0x818283, 0.5, 0.6);
  for (const x of [-0.55, 0.55]) {
    place(bike, new THREE.TorusGeometry(0.338, 0.022, 8, 32), black, [x, 0, 0]);
    place(bike, new THREE.TorusGeometry(0.303, 0.011, 6, 28), rim, [x, 0, 0]);
    place(bike, new THREE.SphereGeometry(0.034, 8, 6), rim, [x, 0, 0]);
    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI) / 5;
      beam(bike, rim, [x, 0, 0], [x + Math.cos(a) * 0.303, Math.sin(a) * 0.303, 0], 0.0024);
    }
  }
  const frame = standard(0x393e43, 0.32, 0.4);
  const joints: XYZ[] = [
    [-0.55, 0, 0],
    [-0.04, 0.015, 0],
    [-0.24, 0.44, 0],
    [0.378, 0.397, 0],
    [0.55, 0, 0],
    [0.446, 0.569, 0],
    [-0.287, 0.555, 0],
  ];
  for (const [a, b] of [
    [0, 1],
    [0, 2],
    [1, 2],
    [1, 3],
    [2, 3],
    [3, 4],
    [3, 5],
    [2, 6],
  ])
    beam(bike, frame, joints[a], joints[b], a === 0 ? 0.012 : 0.018);
  box(bike, black, [-0.299, 0.561, 0], [0.195, 0.048, 0.109], 0.02);
  beam(bike, black, [0.443, 0.565, -0.17], [0.443, 0.565, 0.17], 0.016);
  box(bike, black, [0.215, 0.656, 0.188], [0.46, 0.058, 0.065], 0.01);
  const parkingX = right - 1.67;
  const parkingZ = front - 3.8;
  car(furniture, [parkingX, y + 0.008, parkingZ]);

  // Decorative drain cover sits on the floor; there is no opening in the slab.
  const drain = standard(0x898d92, 0.52, 0.44);
  const drainX = left + (right - left) * 0.43;
  const drainZ = front - 2.56;
  box(furniture, drain, [drainX, y + 0.016, drainZ], [0.51, 0.017, 0.38], 0.005, false);
  const holeGeo = new THREE.BoxGeometry(0.021, 0.004, 0.022);
  const slots = new THREE.InstancedMesh(holeGeo, black, 72);
  const matrix = new THREE.Matrix4();
  for (let idx = 0; idx < 72; idx++)
    slots.setMatrixAt(
      idx,
      matrix.makeTranslation(
        drainX + ((idx % 12) - 5.5) * 0.036,
        y + 0.027,
        drainZ + (Math.floor(idx / 12) - 2.5) * 0.047,
      ),
    );
  furniture.add(slots);
  return { furniture, fixtures };
}
