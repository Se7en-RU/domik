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
  const swath = noise(0.38 * x + 0.15 * z, 0.09 * z + 0.05 * x);
  const mottling = broad * 0.53 + small * 0.3 + swath * 0.17;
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

// A shallow procedural landform for parallax, not a reconstruction of the lot.
// Keep the full house apron and the grass-detail band at their existing level.
function backdropHeight(x: number, z: number) {
  const distance = Math.hypot(x, z);
  const falloff = THREE.MathUtils.smoothstep(distance, 18, 64);
  const rise = noise(x * 0.022 + 44, z * 0.024 + 31);
  const roll = noise(x * 0.045 + 25, z * 0.039 + 81);
  return falloff * (0.25 + 4.1 * rise + 1.15 * roll);
}

// Generic scenery only: a distant, broken tree line gives glazing a useful
// daylight backdrop without implying a surveyed landscape or filling the yard.
function distantTrees(dense: boolean, shade: (x: number, z: number, radius: number) => void) {
  const rand = random(10139);
  // A fixed, mipmapped cluster of twigs and leaves shared by every crown.
  // These planes face the property and stay still when the camera turns.
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 384;
  const ink = canvas.getContext("2d")!;
  const scatter = random(57);
  // Branch tips, rather than a filled disk: patches of sky remain visible
  // through the crown. Everything is baked into one shared RGBA sprite.
  ink.lineCap = "round";
  function twig(x: number, y: number, angle: number, span: number, depth: number) {
    const next = angle + (scatter() - 0.5) * 0.39;
    const ex = x + Math.cos(next) * span,
      ey = y + Math.sin(next) * span;
    ink.lineWidth = Math.max(0.7, depth * 0.76);
    ink.strokeStyle = depth > 3 ? "#77806e" : "#899476";
    ink.beginPath();
    ink.moveTo(x, y);
    ink.quadraticCurveTo(
      x + Math.cos(angle) * span * 0.53,
      y + Math.sin(angle) * span * 0.53,
      ex,
      ey,
    );
    ink.stroke();
    if (depth < 4) {
      const n = depth === 1 ? 17 : 10;
      const base = 100 + 50 * scatter() + 55 * (1 - ey / 384);
      for (let j = 0; j < n; j++) {
        const a = scatter() * Math.PI * 2;
        const rad = Math.sqrt(scatter()) * (depth === 1 ? 10 : 17);
        const value = Math.max(
          68,
          Math.min(255, base + 64 * (scatter() - 0.45) - Math.sin(a) * rad * 1.1),
        );
        ink.fillStyle = `rgb(${value},${value},${value})`;
        ink.beginPath();
        ink.ellipse(
          ex + Math.cos(a) * rad,
          ey + Math.sin(a) * rad,
          2 + scatter() * 3,
          1.3 + scatter() * 2,
          a,
          0,
          Math.PI * 2,
        );
        ink.fill();
      }
    }
    if (depth <= 1) return;
    const spread = 0.29 + 0.38 * scatter();
    twig(ex, ey, next - spread, span * (0.62 + 0.16 * scatter()), depth - 1);
    twig(ex, ey, next + spread, span * (0.6 + 0.23 * scatter()), depth - 1);
    if (depth >= 4 && scatter() > 0.33)
      twig(
        x + (ex - x) * 0.63,
        y + (ey - y) * 0.63,
        next + (scatter() - 0.5) * 1.95,
        span * 0.71,
        depth - 1,
      );
  }
  const rootX = 187,
    rootY = 342;
  for (const [angle, span] of [
    [-1.6, 88],
    [-2.08, 70],
    [-1.02, 65],
  ])
    twig(rootX, rootY, angle, span, 6);
  const canopy = new THREE.CanvasTexture(canvas);
  canopy.colorSpace = THREE.SRGBColorSpace;
  canopy.generateMipmaps = true;
  canopy.minFilter = THREE.LinearMipmapLinearFilter;
  const foliage = new THREE.InstancedMesh(
    // Place the pivot at the first inked twig, not at the image centre.
    new THREE.PlaneGeometry(3.2, 3.2).translate(
      3.2 * (0.5 - rootX / canvas.width),
      3.2 * (rootY / canvas.height - 0.5),
      0,
    ),
    new THREE.MeshBasicMaterial({
      map: canopy,
      side: THREE.DoubleSide,
      alphaTest: 0.27,
      alphaToCoverage: true,
    }),
    dense ? 990 : 735,
  );
  foliage.name = "Distant foliage silhouettes";
  const stems = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.045, 0.105, 1, 5),
    new THREE.MeshBasicMaterial({ color: "#594b39", fog: true }),
    dense ? 178 : 135,
  );
  stems.name = "Distant tree silhouettes";
  const group = new THREE.Group();
  group.name = "Placeholder distant landscape";
  group.add(stems, foliage);
  const matrix = new THREE.Object3D();
  const cool = new THREE.Color("#4b694c");
  const warm = new THREE.Color("#92936c");
  const distant = new THREE.Color("#657c78");
  const hue = new THREE.Color();
  const trunk = new THREE.Matrix4();
  let crowns = 0;
  let trees = 0;
  // The near belt has deliberate openings; more continuous woodland sits
  // behind it at a different parallax depth. Both belts share the original
  // instanced draw calls and caps. The far layer inherits the scene's haze.
  for (const [layer, sectors, inner, outer] of [
    [0, 24, 23, 36],
    [1, 46, 39, 61],
  ]) {
    for (let sector = 0; sector < sectors; sector++) {
      const theta = ((sector + rand() * 0.62) * Math.PI * 2) / sectors;
      const groupDensity = Math.sin(theta * 3 + 0.43) * 0.19 + 0.72;
      if (layer === 0 && rand() > groupDensity) continue;
      const distance = THREE.MathUtils.lerp(inner, outer, rand());
      const groupX = Math.cos(theta) * distance;
      const groupZ = Math.sin(theta) * distance;
      const count = (dense || layer === 1 ? 2 : 1) + Math.floor(rand() * 2);
      const sprays = layer === 0 ? 6 : 5;
      for (let i = 0; i < count && trees < stems.count && crowns + sprays <= foliage.count; i++) {
        const x = groupX + (rand() - 0.5) * 9;
        const z = groupZ + (rand() - 0.5) * 9;
        const foot = backdropHeight(x, z) - 0.07;
        const height = layer === 0 ? 3.2 + rand() * 4.7 : 4.1 + rand() * 5.3;
        const radius = height * (0.23 + rand() * 0.13);
        shade(x, z, radius);
        const heading = Math.atan2(x, z);
        matrix.position.set(x, foot + height * 0.38, z);
        matrix.scale.set(1, height * 0.76, 1);
        matrix.rotation.set(0, 0, (rand() - 0.5) * 0.035);
        matrix.updateMatrix();
        trunk.copy(matrix.matrix);
        stems.setMatrixAt(trees++, trunk);
        hue
          .copy(cool)
          .lerp(warm, rand() * 0.68)
          .lerp(distant, layer * 0.41);
        for (let limb = 0; limb < sprays; limb++) {
          // Branches always start on the tilted stem, even in a side view.
          // Keep the original random sequence so other trees stay in place.
          const angle = limb * 2.4 + rand() * 0.63;
          const lean = limb === 0 ? 0 : Math.cos(angle) * (0.52 + rand() * 0.46);
          const size = radius * (limb === 0 ? 1.04 : 0.52 + rand() * 0.27);
          const joint = limb === 0 ? 0.43 : 0.23 + rand() * 0.45;
          matrix.position.set(0, joint / 0.76 - 0.5, 0).applyMatrix4(trunk);
          matrix.scale.set(size, size * (0.87 + rand() * 0.24), size);
          matrix.rotation.set(
            0,
            heading + (rand() - 0.5) * 0.65,
            lean + (rand() - 0.5) * 0.23,
            "YXZ",
          );
          matrix.updateMatrix();
          foliage.setMatrixAt(crowns, matrix.matrix);
          foliage.setColorAt(
            crowns++,
            hue.clone().multiplyScalar((limb === 0 ? 1.12 : 0.74) + rand() * 0.24),
          );
        }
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
    const x = coords.getX(i),
      z = coords.getZ(i);
    coords.setY(i, backdropHeight(x, z));
    lawnTint(x + center.x, z + center.z, green);
    // More muted distant grass separates the foreground blades from the trees.
    const distance = THREE.MathUtils.smoothstep(Math.hypot(x, z), 17, 65);
    const average = green.r * 0.25 + green.g * 0.65 + green.b * 0.1;
    green.r = THREE.MathUtils.lerp(green.r, average * 0.92, distance * 0.22);
    green.b = THREE.MathUtils.lerp(green.b, average * 0.92, distance * 0.37);
    green.toArray(colors, i * 3);
  }
  baseGeometry.computeVertexNormals();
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
  // Bake canopy occlusion into the existing terrain grid. The distant
  // trees lie beyond the house shadow camera, so no extra shadow pass is needed.
  const step = extent / segments;
  const trees = distantTrees(dense, (x, z, radius) => {
    const r = Math.max(step * 1.35, radius * 1.85);
    const cx = (x + extent / 2) / step,
      cz = (z + extent / 2) / step;
    for (
      let j = Math.max(0, Math.ceil(cz - r / step));
      j <= Math.min(segments, cz + r / step);
      j++
    ) {
      for (
        let i = Math.max(0, Math.ceil(cx - r / step));
        i <= Math.min(segments, cx + r / step);
        i++
      ) {
        const idx = j * (segments + 1) + i;
        const d = Math.hypot(coords.getX(idx) - x, coords.getZ(idx) - z);
        const shade = 1 - 0.56 * (1 - THREE.MathUtils.smoothstep(d, 0, r));
        for (let k = 0; k < 3; k++) colors[idx * 3 + k] *= shade;
      }
    }
  });
  ground.add(base, trees);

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
  // Grass is outdoors even when viewed through a window. Supply diffuse
  // skylight missing from the dim indoor environment, preserving grass detail.
  const skylight = { value: new THREE.Color(0) };
  ground.userData.skyIrradiance = skylight.value;
  for (const mat of [base.material, field.material]) {
    mat.customProgramCacheKey = () => (mat === field.material ? "grass-blades" : "grass-base");
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.lawnSky = skylight;
      shader.fragmentShader =
        "uniform vec3 lawnSky;\n" +
        shader.fragmentShader.replace(
          "#include <lights_fragment_end>",
          `#include <lights_fragment_end>
     reflectedLight.indirectDiffuse+=diffuseColor.rgb*lawnSky;`,
        );
      if (mat !== field.material) return;
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <normal_fragment_begin>",
        "#include <normal_fragment_begin>\nif (!gl_FrontFacing) normal = -normal;",
      );
    };
  }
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
