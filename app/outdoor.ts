import * as THREE from "three";

type GroundOptions = { dense?: boolean };

function random(seed: number) {
  let n = seed >>> 0;
  return () => {
    n = (Math.imul(n, 1664525) + 1013904223) >>> 0;
    return n / 4294967296;
  };
}

function noise(x: number, z: number) {
  const xi = Math.floor(x),
    zi = Math.floor(z);
  const sx = THREE.MathUtils.smoothstep(x - xi, 0, 1);
  const sz = THREE.MathUtils.smoothstep(z - zi, 0, 1);
  const at = (u: number, v: number) => random(Math.imul(u, 73856093) ^ Math.imul(v, 19349663))();
  return THREE.MathUtils.lerp(
    THREE.MathUtils.lerp(at(xi, zi), at(xi + 1, zi), sx),
    THREE.MathUtils.lerp(at(xi, zi + 1), at(xi + 1, zi + 1), sx),
    sz,
  );
}

// Fine clippings are texture detail rather than individual geometry, so they
// mipmap cleanly when the house is viewed from a distance.
function createLawnDetail(size: number) {
  const rng = random(317);
  const pixels = new Uint8Array(size * size * 4);
  const gray = new Float32Array(size * size);
  for (let i = 0; i < gray.length; i++) gray[i] = 224 + (rng() - 0.5) * 29;
  const wrap = (n: number) => (n + size) % size;
  for (let blade = 0; blade < size * size * 0.47; blade++) {
    const x = Math.floor(rng() * size),
      y = Math.floor(rng() * size);
    const angle = rng() * Math.PI * 2;
    const length = 2 + rng() * Math.max(2, size / 28);
    const tone = (rng() - 0.54) * 55;
    for (let k = 0; k < length; k++) {
      const px = wrap(Math.round(x + Math.cos(angle) * k));
      const py = wrap(Math.round(y + Math.sin(angle) * k));
      gray[py * size + px] += tone * (1 - (0.55 * k) / length);
    }
  }
  for (let i = 0; i < gray.length; i++) {
    const value = THREE.MathUtils.clamp(gray[i], 145, 255);
    pixels.set([value, value, value, 255], i * 4);
  }
  const texture = new THREE.DataTexture(pixels, size, size);
  texture.name = "Procedural lawn fine detail";
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

const dark = new THREE.Color("#597441");
const light = new THREE.Color("#7e9157");
const dry = new THREE.Color("#928e62");
const green = new THREE.Color();
function lawnTint(x: number, z: number, out: THREE.Color) {
  const broad = noise(x * 0.09 + 73, z * 0.09 + 37);
  const small = noise(x * 0.42 + 17, z * 0.42 + 53);
  const mottling = broad * 0.62 + small * 0.38;
  const dryness = Math.max(0, noise(x * 0.21 + 103, z * 0.21 + 97) - 0.56) * 1.16;
  return out.copy(dark).lerp(light, mottling).lerp(dry, dryness);
}

function bladeGeometry() {
  const vertices: number[] = [];
  const colors: number[] = [];
  for (let blade = 0; blade < 4; blade++) {
    const angle = blade * 2.4;
    const dx = Math.cos(angle),
      dz = Math.sin(angle);
    const x = (blade - 1.5) * 0.035,
      z = ((blade % 2) - 0.5) * 0.058;
    const w = 0.008 + (blade % 2) * 0.003,
      h = 0.042 + blade * 0.01;
    const lx = -dz * w,
      lz = dx * w;
    const a = [x + lx, 0, z + lz],
      b = [x - lx, 0, z - lz];
    const c = [x + lx * 0.56 + dx * 0.015, h * 0.63, z + lz * 0.56 + dz * 0.015];
    const d = [x - lx * 0.56 + dx * 0.015, h * 0.63, z - lz * 0.56 + dz * 0.015];
    const tip = [x + dx * 0.05, h, z + dz * 0.05];
    vertices.push(...a, ...b, ...c, ...c, ...b, ...d, ...c, ...d, ...tip);
    for (const value of [0.87, 0.87, 0.95, 0.95, 0.87, 0.95, 0.95, 0.95, 1.02])
      colors.push(value, value, value);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  // Lawn lighting is mostly broad and diffuse; a tilted-up normal avoids
  // black stripes on the shadow-facing blades without fake emissive glow.
  const normals = [];
  for (let i = 0; i < vertices.length; i += 3) normals.push(0, 1, 0);
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  return geometry;
}

// Generic scenery only: a distant, broken tree line gives glazing a useful
// daylight backdrop without implying a surveyed landscape or filling the yard.
function distantTrees(dense: boolean) {
  const rand = random(10139);
  const canopy = new THREE.IcosahedronGeometry(1, dense ? 2 : 1);
  const position = canopy.attributes.position;
  const rgb = new Float32Array(position.count * 3);
  const up = new THREE.Vector3(-0.49, 0.68, -0.61).normalize();
  const p = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i);
    const variety = noise(p.x * 5.3 + p.y * 1.8 + 34, p.z * 5.9 + p.y * 1.1 + 61);
    const shade = 0.57 + 0.42 * Math.max(0, p.dot(up)) + 0.16 * variety;
    for (let c = 0; c < 3; c++) rgb[i * 3 + c] = shade;
    p.multiplyScalar(0.9 + variety * 0.2);
    position.setXYZ(i, p.x, p.y, p.z);
  }
  canopy.setAttribute("color", new THREE.BufferAttribute(rgb, 3));
  const foliage = new THREE.InstancedMesh(
    canopy,
    new THREE.MeshBasicMaterial({ vertexColors: true, fog: true }),
    dense ? 500 : 240,
  );
  foliage.name = "Distant foliage silhouettes";
  const stems = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.045, 0.105, 1, 5),
    new THREE.MeshBasicMaterial({ color: "#726650", fog: true }),
    dense ? 125 : 60,
  );
  stems.name = "Distant tree silhouettes";
  const group = new THREE.Group();
  group.name = "Placeholder distant landscape";
  group.add(stems, foliage);
  const matrix = new THREE.Object3D();
  const cool = new THREE.Color("#4b674f");
  const warm = new THREE.Color("#7a8a54");
  const hue = new THREE.Color();
  let crowns = 0;
  let trees = 0;
  for (let sector = 0; sector < 36; sector++) {
    // Uneven angular groups, open vistas and different distance layers.
    if (rand() < 0.23) continue;
    const theta = ((sector + rand() * 0.8) * Math.PI) / 18;
    const r = 43 + rand() * 28;
    const groupX = Math.cos(theta) * r;
    const groupZ = Math.sin(theta) * r;
    const count = (dense ? 2 : 1) + Math.floor(rand() * 3);
    for (let i = 0; i < count && trees < stems.count && crowns + 6 <= foliage.count; i++) {
      const x = groupX + (rand() - 0.5) * 13;
      const z = groupZ + (rand() - 0.5) * 13;
      const height = 3.2 + rand() * 5;
      const radius = height * (0.18 + rand() * 0.11);
      matrix.position.set(x, height * 0.38, z);
      matrix.scale.set(1, height * 0.76, 1);
      matrix.rotation.set(0, 0, (rand() - 0.5) * 0.035);
      matrix.updateMatrix();
      stems.setMatrixAt(trees++, matrix.matrix);
      hue.copy(cool).lerp(warm, rand() * 0.75);
      for (let limb = 0; limb < 6; limb++) {
        const angle = limb * 2.4 + rand() * 0.55;
        const offset = limb === 0 ? 0 : radius * (0.38 + rand() * 0.48);
        const size = radius * (limb === 0 ? 1.05 : 0.52 + rand() * 0.28);
        matrix.position.set(
          x + Math.cos(angle) * offset,
          height * (limb === 0 ? 0.8 : 0.54 + rand() * 0.31),
          z + Math.sin(angle) * offset,
        );
        matrix.scale.set(size, size * (1.05 + rand() * 0.38), size);
        matrix.rotation.set((rand() - 0.5) * 0.29, angle, (rand() - 0.5) * 0.29);
        matrix.updateMatrix();
        foliage.setMatrixAt(crowns, matrix.matrix);
        foliage.setColorAt(crowns++, hue.clone().multiplyScalar(0.78 + rand() * 0.42));
      }
    }
  }
  stems.count = trees;
  foliage.count = crowns;
  stems.computeBoundingSphere();
  foliage.computeBoundingSphere();
  return group;
}

export function createOutdoorGround(bounds: THREE.Box3, options: GroundOptions = {}) {
  const dense = options.dense ?? true;
  const center = bounds.getCenter(new THREE.Vector3());
  const dimension = bounds.getSize(new THREE.Vector3());
  const extent = Math.max(260, Math.max(dimension.x, dimension.z) * 9);
  const ground = new THREE.Group();
  ground.name = "Lawn and grass";
  ground.position.set(center.x, Math.min(bounds.min.y, 0) - 0.027, center.z);

  const segments = dense ? 128 : 64;
  const baseGeometry = new THREE.PlaneGeometry(extent, extent, segments, segments);
  baseGeometry.rotateX(-Math.PI / 2);
  const coords = baseGeometry.attributes.position;
  const colors = new Float32Array(coords.count * 3);
  for (let i = 0; i < coords.count; i++) {
    lawnTint(coords.getX(i) + center.x, coords.getZ(i) + center.z, green);
    green.toArray(colors, i * 3);
  }
  baseGeometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  const map = createLawnDetail(dense ? 128 : 64);
  map.repeat.set(extent / 2.9, extent / 2.9);
  const base = new THREE.Mesh(
    baseGeometry,
    new THREE.MeshStandardMaterial({
      map,
      roughness: 1,
      metalness: 0,
      vertexColors: true,
      fog: true,
    }),
  );
  base.name = "Shadow-receiving ground";
  base.receiveShadow = true;
  ground.add(base, distantTrees(dense));

  // The actual lot outline isn't known. Detail only the nearby grass, and keep
  // blades out of the known structure bounds without inventing borders, paths or planting.
  const field = new THREE.InstancedMesh(
    bladeGeometry(),
    new THREE.MeshStandardMaterial({
      side: THREE.DoubleSide,
      roughness: 1,
      vertexColors: true,
      fog: true,
    }),
    dense ? 7600 : 1550,
  );
  field.name = "Near-field grass tufts";
  field.receiveShadow = true;
  const rng = random(1701);
  const transform = new THREE.Object3D();
  const near = 8,
    spanX = dimension.x * 0.5,
    spanZ = dimension.z * 0.5;
  let placed = 0;
  for (let attempt = 0; attempt < field.count * 5 && placed < field.count; attempt++) {
    const x = (rng() * 2 - 1) * (spanX + near);
    const z = (rng() * 2 - 1) * (spanZ + near);
    const dx = Math.max(0, Math.abs(x) - spanX);
    const dz = Math.max(0, Math.abs(z) - spanZ);
    const distance = Math.hypot(dx, dz);
    if (distance < 0.15 || distance >= near || rng() > 1 - (distance / near) ** 2) continue;
    const scale = 0.62 + rng() * 0.7;
    transform.position.set(x, 0.003, z);
    transform.rotation.y = rng() * Math.PI * 2;
    transform.scale.set(scale, scale * THREE.MathUtils.lerp(1.05, 0.54, distance / near), scale);
    transform.updateMatrix();
    field.setMatrixAt(placed, transform.matrix);
    lawnTint(x + center.x, z + center.z, green).multiplyScalar(0.92 + rng() * 0.2);
    field.setColorAt(placed++, green);
  }
  field.count = placed;
  field.computeBoundingSphere();
  ground.add(field);
  return ground;
}
