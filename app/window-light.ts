import * as THREE from "three";
import { RectAreaLightUniformsLib } from "three/addons/lights/RectAreaLightUniformsLib.js";

type Partition = {
  floor: number;
  a: [number, number];
  b: [number, number];
  openings?: { start: number; width: number; sill: number; height: number }[];
};

export type WindowEmitter = {
  floor: number;
  x: number;
  y: number;
  z: number;
  floorY: number;
  ceilingY: number;
  nx: number;
  nz: number;
  width: number;
  height: number;
};

let uniformsReady = false;

// A stationary first-order daylight field. RGB stores the weighted direction
// towards the windows, alpha the total incident energy. One filtered sample
// per surface, independent of the number of apertures and the eye position.
function bakeWindows(
  panes: WindowEmitter[],
  bounds: THREE.Box3,
  full: boolean,
  sun: THREE.Vector3,
  walls: Partition[],
) {
  // Integrate a first diffuse bounce from the footprint of the sunlight.
  // Stop at the first partition, allowing rays through measured openings.
  const emitters = panes.map((p) => {
    const incidence = Math.max(0, -p.nx * sun.x - p.nz * sun.z);
    const reach = (p.y - p.floorY) / sun.y;
    const vx = -sun.x * reach,
      vz = -sun.z * reach;
    let t = 1;
    for (const wall of walls) {
      if (wall.floor !== p.floor) continue;
      const dx = wall.b[0] - wall.a[0],
        dz = wall.b[1] - wall.a[1];
      const det = vx * dz - vz * dx;
      if (Math.abs(det) < 1e-5) continue;
      const ax = wall.a[0] - p.x,
        az = wall.a[1] - p.z;
      const hit = (ax * dz - az * dx) / det,
        u = (ax * vz - az * vx) / det;
      if (hit <= 0 || hit >= t || u < 0 || u > 1) continue;
      const along = u * Math.hypot(dx, dz),
        y = (1 - hit) * (p.y - p.floorY);
      if (
        wall.openings?.some(
          (o) =>
            along > o.start && along < o.start + o.width && y > o.sill && y < o.sill + o.height,
        )
      )
        continue;
      t = hit;
    }
    const area = (p.width * p.height * incidence * t) / sun.y;
    return { ...p, patchX: p.x + vx * t, patchZ: p.z + vz * t, patchArea: area };
  });
  const box = bounds.clone().expandByScalar(0.35);
  const size = box.getSize(new THREE.Vector3());
  const step = full ? 0.16 : 0.26;
  const [w, h, d] = size.toArray().map((s) => Math.max(2, Math.min(128, Math.ceil(s / step))));
  const data = new Uint8Array(w * h * d * 4);
  const bounce = new Uint8Array(w * h * d);
  const square = (x: number) => x * x;
  for (let j = 0; j < h; j++) {
    const y = box.min.y + (size.y * (j + 0.5)) / h;
    const row = emitters.filter((p) => y >= p.floorY - 0.09 && y <= p.ceilingY + 0.09);
    for (let k = 0; k < d; k++) {
      const z = box.min.z + (size.z * (k + 0.5)) / d;
      for (let i = 0; i < w; i++) {
        const x = box.min.x + (size.x * (i + 0.5)) / w;
        let reflected = 0,
          energy = 0,
          dx = 0,
          dy = 0,
          dz = 0;
        for (const p of row) {
          const ax = x - p.x,
            az = z - p.z;
          const forward = ax * p.nx + az * p.nz;
          if (forward <= 0 || forward >= 6) continue;
          if (p.patchArea > 0) {
            // Projected disk form factor, bounded near the patch and faded
            // at the edge of the local field. Unitless irradiance before tint.
            const height = Math.max(y - p.floorY, 0);
            const dist2 = square(x - p.patchX) + square(z - p.patchZ) + square(height);
            const radius2 = p.patchArea / Math.PI;
            reflected +=
              (radius2 / (dist2 + radius2)) *
              (0.48 + (0.52 * height) / Math.sqrt(dist2 + 0.01)) *
              (1 - THREE.MathUtils.smoothstep(dist2, 4, 16));
          }
          // Soft finite aperture, projected area and finite reach. Fade
          // towards grazing angles instead of cutting light at polygon edges.
          const side = ax * p.nz - az * p.nx;
          // More of the visible sky comes through the upper part of a pane.
          const ay = y - (p.y + p.height * 0.19);
          const r2 = square(forward) + square(side) + square(ay);
          if (r2 >= 36) continue;
          const area = p.width * p.height;
          const inv = 1 / Math.sqrt(r2 + 0.12 * area);
          const power =
            (((full ? 3.65 : 5.15) * area * forward * inv) / (r2 + 0.45 * area)) *
            (1.22 - 0.56 * THREE.MathUtils.smoothstep(r2, 1.5, 14)) *
            (1 - THREE.MathUtils.smoothstep(r2, 9, 36));
          energy += power;
          dx -= power * ax * inv;
          dy -= power * ay * inv;
          dz -= power * az * inv;
        }
        const offset = ((k * h + j) * w + i) * 4;
        bounce[offset / 4] = Math.min(255, reflected * 255);
        const weight = 127 / Math.max(0.001, energy);
        data[offset] = 128 + dx * weight;
        data[offset + 1] = 128 + dy * weight;
        data[offset + 2] = 128 + dz * weight;
        data[offset + 3] = Math.min(255, Math.sqrt(energy) * 80);
      }
    }
  }
  const volume = new THREE.Data3DTexture(data, w, h, d);
  volume.minFilter = volume.magFilter = THREE.LinearFilter;
  volume.needsUpdate = true;
  const irradiance = new THREE.Data3DTexture(bounce, w, h, d);
  irradiance.format = THREE.RedFormat;
  irradiance.minFilter = irradiance.magFilter = THREE.LinearFilter;
  irradiance.needsUpdate = true;
  return {
    volume,
    irradiance,
    origin: box.min,
    scale: size.set(1 / size.x, 1 / size.y, 1 / size.z),
  };
}

export function createWindowLighting(
  scene: THREE.Scene,
  byRoom: ReadonlyMap<string, WindowEmitter[]>,
  bounds: THREE.Box3,
  full: boolean,
  sun: THREE.Vector3,
  walls: Partition[],
) {
  if (!uniformsReady) {
    RectAreaLightUniformsLib.init();
    uniformsReady = true;
  }
  const { volume, irradiance, origin, scale } = bakeWindows(
    [...byRoom.values()].flat(),
    bounds,
    full,
    sun,
    walls,
  );
  const active = { value: false };

  // Two floors share one RG map. Bake broad penumbrae under furniture
  // and narrow contacts at the base of walls, including off-screen objects.
  const size = full ? 768 : 512;
  const pixels = new Uint8Array(size * size * 2);
  const contacts = new THREE.DataTexture(pixels, size, size, THREE.RGFormat);
  contacts.generateMipmaps = true;
  contacts.minFilter = THREE.LinearMipmapLinearFilter;
  contacts.magFilter = THREE.LinearFilter;
  let dirty = true;
  function bakeContacts(root: THREE.Object3D, upper: number) {
    if (!dirty) return;
    dirty = false;
    pixels.fill(0);
    const box = new THREE.Box3();
    const dx = 1 / (size * scale.x),
      dz = 1 / (size * scale.z);
    root.updateMatrixWorld(true);
    root.traverseVisible((mesh) => {
      if (!(mesh instanceof THREE.Mesh) || !mesh.castShadow) return;
      const { kind, floor } = mesh.userData;
      const wall = kind === "wall";
      if (!wall && kind !== "furniture" && kind !== "equipment") return;
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      box.copy(mesh.geometry.boundingBox!).applyMatrix4(mesh.matrixWorld);
      const { min, max } = box;
      const gap = Math.max(0, min.y - (floor === 2 ? upper : 0));
      if (gap > 0.9 || max.y - min.y < 0.018) return;
      const narrow = Math.min(max.x - min.x, max.z - min.z);
      if (wall && narrow > 0.5) return;
      const blur = wall ? 0.064 : 0.047 + 0.33 * gap;
      const strength = ((wall ? 0.56 : 0.84) * Math.min(1, narrow * 14)) / (1 + 2.6 * gap);
      const x0 = Math.max(0, Math.floor((min.x - blur - origin.x) / dx));
      const z0 = Math.max(0, Math.floor((min.z - blur - origin.z) / dz));
      for (let j = z0; j < size && j * dz + origin.z < max.z + blur; j++) {
        const z = origin.z + (j + 0.5) * dz;
        const az = Math.max(min.z - z, 0, z - max.z);
        for (let i = x0; i < size && i * dx + origin.x < max.x + blur; i++) {
          const x = origin.x + (i + 0.5) * dx;
          const ax = Math.max(min.x - x, 0, x - max.x);
          const fade = 1 - THREE.MathUtils.smoothstep(Math.sqrt(ax * ax + az * az), 0, blur);
          const k = 2 * (j * size + i) + (floor === 2 ? 1 : 0);
          pixels[k] = Math.max(pixels[k], 255 * strength * fade);
        }
      }
    });
    contacts.needsUpdate = true;
  }
  // r180 evaluates the complete BRDF even outside the range of a light.
  // Skip those evaluations and limit finite fixtures in surface space.
  // Falloff depends only on the surface, never the eye or the active room.
  const localLights = THREE.ShaderChunk.lights_fragment_begin
    .replaceAll("RE_Direct( directLight,", "if (directLight.visible) RE_Direct( directLight,")
    .replace(
      "RE_Direct_RectArea( rectAreaLight,",
      `
      rectAreaLight.color *= 1.0 - smoothstep(3.0, 5.0, distance(rectAreaLight.position, geometryPosition));
      if (any(greaterThan(rectAreaLight.color, vec3(0.0))))
        RE_Direct_RectArea( rectAreaLight,`,
    );
  const installed = new WeakSet<THREE.Material>();
  function attach(mat: THREE.MeshStandardMaterial, floor: boolean) {
    if (installed.has(mat)) return;
    installed.add(mat);
    // Chain the original material hook (wood, cloth, plaster, editor tint).
    const prior = mat.onBeforeCompile;
    const key = mat.customProgramCacheKey();
    mat.customProgramCacheKey = () => key + "-window-volume";
    mat.onBeforeCompile = function (shader, renderer) {
      prior.call(this, shader, renderer);
      Object.assign(shader.uniforms, {
        walkLight: active,
        floorContacts: { value: contacts },
        isFloorFinish: { value: floor },
        windowField: { value: volume },
        floorBounce: { value: irradiance },
        fieldOrigin: { value: origin },
        fieldScale: { value: scale },
      });
      shader.fragmentShader =
        `
        uniform bool walkLight, isFloorFinish;
        uniform sampler2D floorContacts;
        uniform highp sampler3D windowField,floorBounce;
        uniform vec3 fieldOrigin,fieldScale;
      ` +
        shader.fragmentShader.replace("#include <lights_fragment_begin>", localLights).replace(
          "#include <lights_fragment_end>",
          `
        #include <lights_fragment_end>
        if(walkLight){
          vec3 worldP=cameraPosition - vViewPosition * mat3(viewMatrix);
          vec3 coord=(worldP-fieldOrigin)*fieldScale;
          vec4 field=texture(windowField,coord);
          vec3 worldN=normal * mat3(viewMatrix);
          float incidence=max(0.0,dot(worldN,field.rgb*2.0-1.0));
          float energy=field.a*field.a*10.16;
          vec3 sky=vec3(.86,.93,1.)*incidence + vec3(.083,.070,.064)*(1.-.64*worldN.y);
          vec3 bounced=vec3(1.,.653,.385) * texture(floorBounce,coord).r * (1.-.85*worldN.y);
          reflectedLight.indirectDiffuse+=BRDF_Lambert(material.diffuseColor)*(sky*energy+bounced);
          if(isFloorFinish){
            vec2 occlusion = texture2D(floorContacts,coord.xz).rg;
            float visibility = 1. - (worldP.y > 1.5 ? occlusion.g : occlusion.r);
            reflectedLight.indirectDiffuse *= visibility;
            reflectedLight.directDiffuse *= visibility;
          }
        }
      `,
        );
    };
    mat.needsUpdate = true;
  }
  // The two main openings retain their furniture shadows. Both maps are
  // populated together, never reassigned to another window while walking.
  const group = new THREE.Group();
  scene.add(group);
  const keys: THREE.SpotLight[] = [];
  if (full)
    for (const id of ["F1-KITCHEN", "F2-BED"]) {
      const aperture = byRoom.get(id)?.[0];
      if (!aperture) continue;
      const { x, y, z, nx, nz, floorY, width, height } = aperture;
      const key = new THREE.SpotLight(
        0xf5f7ff,
        Math.min(width * height, 5) * 1.96,
        9,
        1.03,
        0.78,
        1.75,
      );
      key.position.set(x, y + height * 0.21, z);
      key.target.position.set(x + nx * 3, floorY + 0.83, z + nz * 3);
      key.castShadow = true;
      key.shadow.mapSize.setScalar(1024);
      key.shadow.autoUpdate = false;
      key.shadow.needsUpdate = true;
      key.shadow.camera.near = 0.07;
      key.shadow.bias = -0.00038;
      key.shadow.normalBias = 0.009;
      keys.push(key);
      group.add(key, key.target);
    }
  return {
    attach,
    bakeContacts,
    invalidate() {
      dirty = true;
      for (const key of keys) key.shadow.needsUpdate = true;
    },
    setWalking(walk: boolean) {
      active.value = group.visible = walk;
    },
    dispose() {
      group.removeFromParent();
      keys.forEach((k) => k.dispose());
      contacts.dispose();
      irradiance.dispose();
      volume.dispose();
    },
  };
}
