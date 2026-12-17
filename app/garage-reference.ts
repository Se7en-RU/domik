import * as THREE from "three";
import { roomWallFaces } from "../lib/dimensions.mjs";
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

// Paint only the measured garage side of each wall. Some continuous sides
// are built from both house and garage meshes with different default finishes.
export function createGarageWallFinish(spec: Spec) {
  const { floorOffset: bottom, ceilingHeight, roomId, connectionOpeningId } = spec.garage;
  const positions: number[] = [];
  const top = bottom + ceilingHeight;
  const inset = 0.0015;
  type Vertex = [number, number, number];
  const quad = (a: Vertex, b: Vertex, c: Vertex, d: Vertex) => {
    positions.push(...a, ...b, ...c, ...a, ...c, ...d);
  };
  for (const face of roomWallFaces(spec).filter((face) => face.roomId === roomId)) {
    const ux = (face.b[0] - face.a[0]) / face.length;
    const uz = (face.b[1] - face.a[1]) / face.length;
    const [nx, nz] = face.normal;
    const point = (s: number, y: number, depth = inset): Vertex => [
      face.a[0] + ux * s + nx * depth,
      y,
      face.a[1] + uz * s + nz * depth,
    ];
    const panel = (a: number, b: number, y0: number, y1: number) => {
      if (b - a < 0.0001 || y1 - y0 < 0.0001) return;
      quad(point(a, y0), point(b, y0), point(b, y1), point(a, y1));
    };
    let end = 0;
    for (const o of [...face.openings].sort((a, b) => a.start - b.start)) {
      panel(end, o.start, bottom, top);
      const later = o.start + o.width,
        sill = bottom + o.sill,
        lintel = sill + o.height;
      panel(o.start, later, bottom, sill);
      panel(o.start, later, lintel, top);
      if (o.id === connectionOpeningId) {
        // The two jambs and underside of the actual lintel face the garage.
        // Paint only the garage half of their existing depth.
        const depth = -face.t / 2;
        const left = o.start + inset,
          right = later - inset,
          ceiling = lintel - inset;
        quad(
          point(left, sill),
          point(left, ceiling),
          point(left, ceiling, depth),
          point(left, sill, depth),
        );
        quad(
          point(right, sill, depth),
          point(right, ceiling, depth),
          point(right, ceiling),
          point(right, sill),
        );
        quad(
          point(left, ceiling, depth),
          point(right, ceiling, depth),
          point(right, ceiling),
          point(left, ceiling),
        );
      }
      end = later;
    }
    panel(end, face.length, bottom, top);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({
    color: 0xeeeeeb,
    roughness: 0.94,
    side: THREE.DoubleSide,
    transparent: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
  });
  const finish = new THREE.Mesh(geo, mat);
  finish.name = "Opaque garage wall finish";
  finish.userData = { floor: 1, roomId, kind: "garage-wall-finish" };
  finish.receiveShadow = true;
  finish.raycast = () => {};
  return finish;
}
