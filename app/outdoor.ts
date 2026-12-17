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

const dark = new THREE.Color("#516e32");
const light = new THREE.Color("#82924b");
const dry = new THREE.Color("#9b9863");
const green = new THREE.Color();
function lawnTint(x: number, z: number, out: THREE.Color) {
  const broad = noise(x * 0.09 + 73, z * 0.09 + 37);
  const small = noise(x * 0.53 + 17, z * 0.53 + 53);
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
    const w = 0.011 + (blade % 2) * 0.005,
      h = 0.064 + blade * 0.012;
    const lx = -dz * w,
      lz = dx * w;
    const a = [x + lx, 0, z + lz],
      b = [x - lx, 0, z - lz];
    const c = [x + lx * 0.56 + dx * 0.015, h * 0.63, z + lz * 0.56 + dz * 0.015];
    const d = [x - lx * 0.56 + dx * 0.015, h * 0.63, z - lz * 0.56 + dz * 0.015];
    const tip = [x + dx * 0.05, h, z + dz * 0.05];
    vertices.push(...a, ...b, ...c, ...c, ...b, ...d, ...c, ...d, ...tip);
    for (const value of [0.64, 0.64, 0.86, 0.86, 0.64, 0.86, 0.86, 0.86, 1])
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

export function createOutdoorGround(bounds: THREE.Box3, options: GroundOptions = {}) {
  const dense = options.dense ?? true;
  const center = bounds.getCenter(new THREE.Vector3());
  const dimension = bounds.getSize(new THREE.Vector3());
  const extent = Math.max(170, Math.max(dimension.x, dimension.z) * 9);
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
  ground.add(base);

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
    dense ? 6500 : 1250,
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
    lawnTint(x + center.x, z + center.z, green).multiplyScalar(0.82 + rng() * 0.42);
    field.setColorAt(placed++, green);
  }
  field.count = placed;
  field.computeBoundingSphere();
  ground.add(field);
  return ground;
}
