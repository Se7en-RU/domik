import * as THREE from "three";
import { RectAreaLightUniformsLib } from "three/addons/lights/RectAreaLightUniformsLib.js";

export type WindowEmitter = {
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
function bakeWindows(panes: WindowEmitter[], bounds: THREE.Box3, full: boolean) {
  const box = bounds.clone().expandByScalar(0.35);
  const size = box.getSize(new THREE.Vector3());
  const step = full ? 0.16 : 0.26;
  const [w, h, d] = size.toArray().map((s) => Math.max(2, Math.min(128, Math.ceil(s / step))));
  const data = new Uint8Array(w * h * d * 4);
  const square = (x: number) => x * x;
  for (let j = 0; j < h; j++) {
    const y = box.min.y + (size.y * (j + 0.5)) / h;
    const row = panes.filter((p) => y >= p.floorY - 0.09 && y <= p.ceilingY + 0.09);
    for (let k = 0; k < d; k++) {
      const z = box.min.z + (size.z * (k + 0.5)) / d;
      for (let i = 0; i < w; i++) {
        const x = box.min.x + (size.x * (i + 0.5)) / w;
        let energy = 0,
          dx = 0,
          dy = 0,
          dz = 0;
        for (const p of row) {
          const ax = x - p.x,
            az = z - p.z;
          const forward = ax * p.nx + az * p.nz;
          if (forward <= 0 || forward >= 6) continue;
          // Soft finite aperture, projected area and finite reach. Fade
          // towards grazing angles instead of cutting light at polygon edges.
          const side = ax * p.nz - az * p.nx;
          const ay = y - p.y;
          const r2 = square(forward) + square(side) + square(ay);
          if (r2 >= 36) continue;
          const area = p.width * p.height;
          const inv = 1 / Math.sqrt(r2 + 0.12 * area);
          const power =
            (((full ? 3.0 : 4.45) * area * forward * inv) / (r2 + 0.45 * area)) *
            (1 - THREE.MathUtils.smoothstep(r2, 9, 36));
          energy += power;
          dx -= power * ax * inv;
          dy -= power * ay * inv;
          dz -= power * az * inv;
        }
        const offset = ((k * h + j) * w + i) * 4;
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
  return { volume, origin: box.min, scale: size.set(1 / size.x, 1 / size.y, 1 / size.z) };
}

export function createWindowLighting(
  scene: THREE.Scene,
  byRoom: ReadonlyMap<string, WindowEmitter[]>,
  bounds: THREE.Box3,
  full: boolean,
) {
  if (!uniformsReady) {
    RectAreaLightUniformsLib.init();
    uniformsReady = true;
  }
  const { volume, origin, scale } = bakeWindows([...byRoom.values()].flat(), bounds, full);
  const active = { value: false };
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
  function attach(mat: THREE.MeshStandardMaterial) {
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
        windowField: { value: volume },
        fieldOrigin: { value: origin },
        fieldScale: { value: scale },
      });
      shader.fragmentShader =
        `
        uniform bool walkLight;
        uniform highp sampler3D windowField;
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
          vec3 daylight=vec3(1.,0.98,0.95)*incidence + vec3(.129,.094,.065)*(1.-.6*worldN.y);
          reflectedLight.indirectDiffuse+=BRDF_Lambert(material.diffuseColor)*daylight*energy;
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
        1.27,
        0.78,
        1.75,
      );
      key.position.set(x, y + height * 0.21, z);
      key.target.position.set(x + nx * 3, floorY + 0.83, z + nz * 3);
      key.castShadow = true;
      key.shadow.mapSize.setScalar(704);
      key.shadow.autoUpdate = false;
      key.shadow.needsUpdate = true;
      key.shadow.camera.near = 0.07;
      key.shadow.bias = -0.00038;
      key.shadow.normalBias = 0.025;
      keys.push(key);
      group.add(key, key.target);
    }
  return {
    attach,
    invalidate() {
      for (const key of keys) key.shadow.needsUpdate = true;
    },
    setWalking(walk: boolean) {
      active.value = group.visible = walk;
    },
    dispose() {
      group.removeFromParent();
      keys.forEach((k) => k.dispose());
      volume.dispose();
    },
  };
}
