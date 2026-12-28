import { solarVector, times, type Time } from "./sun";
import * as THREE from "three";

export type DaylightQuality = "low" | "balanced" | "high";

const vertexShader = /* glsl */ `
  varying vec3 vDirection;
  void main() {
    vDirection = position;
    // Remove camera translation: the atmosphere stays infinitely distant.
    vec4 projected = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
    gl_Position = projected.xyww;
  }
`;

const fragmentShader = /* glsl */ `
  varying vec3 vDirection;
  uniform float uGlow;
 uniform vec3 uSun;
  uniform vec3 uZenith;
  uniform vec3 uHorizon;
  uniform vec3 uGround;
  uniform sampler2D uClouds;
  void main() {
    vec3 ray = normalize(vDirection);
    float elevation = clamp(ray.y, 0.0, 1.0);
    float towardSun = clamp(dot(ray, uSun), 0.0, 1.0);
    // Airlight gathers at long, near-horizontal sightlines; the near-sun haze is warmer.
    vec3 rgb = mix(uHorizon, uZenith, pow(elevation, 0.43));
    rgb += uGlow*vec3(0.27, 0.17, 0.075) * pow(towardSun, 13.0) * (1.0 - 0.4 * elevation);
    rgb += uGlow*vec3(1.0, 0.68, 0.31) * 0.6 * pow(towardSun, 160.0);
    // One mip-filtered read of infinitely distant haze; never follows camera
    // position or appears as a plane stuck to the glazing.
    vec2 cloudUv = ray.xz * (0.29 / (elevation + 0.23)) + vec2(0.37, 0.23);
    float vapor = texture2D(uClouds, cloudUv).r;
    float cloud = smoothstep(0.43, 0.71, vapor) * smoothstep(0.005, 0.19, elevation);
    vec3 litVapor = mix(vec3(0.78, 0.85, 0.93), vec3(0.97, 0.91, 0.83), towardSun * 0.42);
    rgb = mix(rgb, litVapor*uHorizon, cloud * (0.34+0.28*towardSun));
    vec3 below = mix(uHorizon * 0.82, uGround, smoothstep(0.0, 0.48, -ray.y));
    rgb = mix(below, rgb, smoothstep(-0.027, 0.025, ray.y));
    // Angular solar diameter is roughly half a degree.
    float disc = smoothstep(0.999982, 0.999990, towardSun);
    rgb += uGlow*vec3(5.0, 3.8, 2.3) * disc;
    gl_FragColor = vec4(rgb, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

// A small periodic value-noise atlas generated once. It contains no photo or
// environmental asset; the shader samples it with hardware mip filtering.
function makeClouds() {
  const size = 128;
  const pixels = new Uint8Array(size * size);
  function hash(x: number, y: number) {
    let n = Math.imul(x + 271, 1597334677) ^ Math.imul(y + 911, 3812015801);
    n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
    return ((n ^ (n >>> 15)) >>> 0) / 4294967296;
  }
  function octave(u: number, v: number, nx: number, ny: number) {
    const x = Math.floor(u * nx),
      y = Math.floor(v * ny);
    const rx = THREE.MathUtils.smoothstep(u * nx - x, 0, 1);
    const ry = THREE.MathUtils.smoothstep(v * ny - y, 0, 1);
    const at = (i: number, j: number) => hash((i % nx) + nx * 3, (j % ny) + ny * 7);
    return THREE.MathUtils.lerp(
      THREE.MathUtils.lerp(at(x, y), at(x + 1, y), rx),
      THREE.MathUtils.lerp(at(x, y + 1), at(x + 1, y + 1), rx),
      ry,
    );
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size,
        v = (y + 0.5) / size;
      pixels[y * size + x] = Math.round(
        255 *
          (0.59 * octave(u, v, 4, 7) + 0.28 * octave(u, v, 8, 14) + 0.13 * octave(u, v, 16, 28)),
      );
    }
  }
  const texture = new THREE.DataTexture(pixels, size, size, THREE.RedFormat);
  texture.name = "Procedural cloud coverage";
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

// Low-frequency HDR radiance, not a second sun. A broad sky glow produces
// area-sized reflections on glazing, satin paint and tile, while the actual
// directional light remains the sole source of mapped outdoor shadows.
export function radiance(sun: THREE.Vector3, time: Time, indoor = false) {
  const t = times[time];
  const w = 256,
    h = 128;
  const data = new Uint16Array(w * h * 4);
  const position = new THREE.Vector3();
  const color = new THREE.Color();
  const sky = new THREE.Color(t.sky).multiplyScalar(1.42);
  const horizon = new THREE.Color(t.horizon).multiplyScalar(1.12);
  const earth = new THREE.Color(0x9d8e74).multiplyScalar(0.61 * t.fill);
  const indoorTint = new THREE.Color(1, 1, 1).lerp(horizon, 1 - t.fill);
  const aureole = new THREE.Color(t.sun).multiplyScalar(2.65 * t.fill);
  for (let y = 0; y < h; y++) {
    const latitude = ((y + 0.5) / h - 0.5) * Math.PI;
    const elevation = Math.sin(latitude);
    const radial = Math.cos(latitude);
    for (let x = 0; x < w; x++) {
      const longitude = ((x + 0.5) / w - 0.5) * Math.PI * 2;
      position.set(Math.cos(longitude) * radial, elevation, Math.sin(longitude) * radial);
      if (indoor) {
        // Pre-filtered interior radiance: warm oak below, pale ceiling,
        // a broad vertical skylight lobe around -Z. Fixed in world space.
        const vertical = THREE.MathUtils.smoothstep(elevation, -0.6, 0.4);
        color.setRGB(0.22 + 0.09 * vertical, 0.145 + 0.15 * vertical, 0.087 + 0.19 * vertical);
        const facing = Math.max(0, -position.z);
        const pane =
          (1 -
            THREE.MathUtils.smoothstep(
              Math.abs(position.x),
              0.26 * facing,
              0.39 * facing + 0.001,
            )) *
          (1 -
            THREE.MathUtils.smoothstep(
              Math.abs(elevation - 0.06),
              0.39 * facing,
              0.52 * facing + 0.001,
            )) *
          (Math.abs(position.x) < 0.015 ? 0.18 : 1);
        color.r += pane * 4.4;
        color.g += pane * 4.8;
        color.b += pane * 5.2;
        color.multiply(indoorTint);
      } else if (elevation > 0) {
        color.copy(horizon).lerp(sky, Math.pow(elevation, 0.48));
        const glow = Math.pow(Math.max(0, position.dot(sun)), 17) * 0.72;
        color.r += aureole.r * glow;
        color.g += aureole.g * glow;
        color.b += aureole.b * glow;
      } else {
        color.copy(horizon).lerp(earth, Math.min(1, -elevation * 3.8));
      }
      const i = (y * w + x) * 4;
      data[i] = THREE.DataUtils.toHalfFloat(color.r);
      data[i + 1] = THREE.DataUtils.toHalfFloat(color.g);
      data[i + 2] = THREE.DataUtils.toHalfFloat(color.b);
      data[i + 3] = 0x3c00;
    }
  }
  const input = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
  input.colorSpace = THREE.LinearSRGBColorSpace;
  input.mapping = THREE.EquirectangularReflectionMapping;
  input.minFilter = input.magFilter = THREE.LinearFilter;
  input.needsUpdate = true;
  return input;
}
function daylightEnvironment(
  pmrem: THREE.PMREMGenerator,
  sun: THREE.Vector3,
  time: Time,
  indoor = false,
) {
  const input = radiance(sun, time, indoor);
  try {
    return pmrem.fromEquirectangular(input);
  } finally {
    input.dispose();
  }
}

/** Illustrative lighting presets, with a single generator per renderer. */
export function createDaylight(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  bounds: THREE.Box3,
  quality: DaylightQuality = "balanced",
) {
  const prior = {
    enabled: renderer.shadowMap.enabled,
    type: renderer.shadowMap.type,
    autoUpdate: renderer.shadowMap.autoUpdate,
    exposure: renderer.toneMappingExposure,
    environment: scene.environment,
    environmentIntensity: scene.environmentIntensity,
  };
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  renderer.toneMappingExposure = 1.02;

  let time: Time = "day";
  const direction = new THREE.Vector3(...solarVector(time));
  let environment: THREE.WebGLRenderTarget | undefined;
  let interior: THREE.WebGLRenderTarget | undefined;
  const environments = new Map<
    Time,
    { outside: THREE.WebGLRenderTarget; inside?: THREE.WebGLRenderTarget }
  >();
  let generator: THREE.PMREMGenerator | undefined;
  function rebuild() {
    if (!renderer.extensions.has("EXT_color_buffer_float")) return;
    const cached = environments.get(time);
    if (cached) {
      environment = cached.outside;
      interior = cached.inside;
      return;
    }
    environment = interior = undefined;
    try {
      generator ??= new THREE.PMREMGenerator(renderer);
      environment = daylightEnvironment(generator, direction, time);
      if (quality === "high") interior = daylightEnvironment(generator, direction, time, true);
      environments.set(time, { outside: environment, inside: interior });
    } catch (error) {
      environment?.dispose();
      environment = undefined;
      console.warn("Daylight environment not available", error);
    }
  }
  rebuild();
  const clouds = makeClouds();
  const skyGeometry = new THREE.SphereGeometry(1, 32, 16);
  const skyMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uSun: { value: direction },
      uGlow: { value: 1 },
      uZenith: { value: new THREE.Color(0x427fc0) },
      uHorizon: { value: new THREE.Color(0xd3e5ef) },
      uGround: { value: new THREE.Color(0x8d9688) },
      uClouds: { value: clouds },
    },
    vertexShader,
    fragmentShader,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
  });
  const sky = new THREE.Mesh(skyGeometry, skyMaterial);
  sky.name = "Daylight sky";
  sky.frustumCulled = false;
  sky.renderOrder = -10000;

  const sun = new THREE.DirectionalLight(0xffefcf, 5.9);
  sun.name = "Daylight sun";
  sun.castShadow = true;
  const target = bounds.isEmpty() ? new THREE.Vector3() : bounds.getCenter(new THREE.Vector3());
  const extent = bounds.isEmpty() ? 18 : bounds.getSize(new THREE.Vector3()).length();
  sun.position.copy(target).addScaledVector(direction, extent + 12);
  sun.target.position.copy(target);
  const resolution = Math.min(
    renderer.capabilities.maxTextureSize,
    quality === "high" ? 3584 : quality === "low" ? 1536 : 2304,
  );
  sun.shadow.mapSize.set(resolution, resolution);
  // The sun only needs a redraw after scene changes.
  sun.shadow.autoUpdate = false;
  sun.shadow.needsUpdate = true;
  sun.shadow.bias = -0.000075;

  // One stable orthographic frustum covers both storeys. Reserve space
  // for the exploded model only while surveying the building.
  let fitted: boolean | undefined;
  function fitSun(inside: boolean) {
    if (fitted === inside) return;
    fitted = inside;
    // The survey shadow covers the exploded floors. Allow for its larger
    // texel footprint on the exposed wall tops at grazing incidence.
    sun.shadow.normalBias = inside ? 0.008 : 0.024;
    const region = bounds.isEmpty()
      ? new THREE.Box3(new THREE.Vector3(-8, -2, -8), new THREE.Vector3(8, 8, 8))
      : bounds.clone().expandByScalar(inside ? 0.12 : 1.6);
    if (!inside) region.max.y += 4.8;
    const camera = sun.shadow.camera;
    camera.position.copy(sun.position);
    camera.lookAt(target);
    camera.updateMatrixWorld(true);
    const shadowBounds = new THREE.Box3();
    for (const x of [region.min.x, region.max.x])
      for (const y of [region.min.y, region.max.y])
        for (const z of [region.min.z, region.max.z])
          shadowBounds.expandByPoint(
            new THREE.Vector3(x, y, z).applyMatrix4(camera.matrixWorldInverse),
          );
    camera.left = shadowBounds.min.x;
    camera.right = shadowBounds.max.x;
    camera.bottom = shadowBounds.min.y;
    camera.top = shadowBounds.max.y;
    camera.near = Math.max(0.25, -shadowBounds.max.z);
    camera.far = Math.max(camera.near + 1, -shadowBounds.min.z);
    camera.updateProjectionMatrix();

    sun.shadow.needsUpdate = renderer.shadowMap.needsUpdate = true;
  }

  // Distinguish cool diffuse skylight from the weaker, warmer ground bounce,
  // leaving room for local window bounce and ambient occlusion in the interiors.
  const skyFill = new THREE.HemisphereLight(0xe0edff, 0xbcaa93, 0.84);
  skyFill.name = "Sky and ground bounce";
  const ambient = new THREE.AmbientLight(0xfff6eb, 0.095);
  ambient.name = "Diffuse interior bounce";
  scene.add(sky, sun, sun.target, skyFill, ambient);
  return {
    sun,
    direction,
    setTime(next: Time) {
      if (next === time) return;
      time = next;
      const t = times[time],
        u = skyMaterial.uniforms;
      direction.set(...solarVector(time));
      u.uGlow.value = t.power / 5.9;
      u.uZenith.value.set(t.sky);
      u.uHorizon.value.set(t.horizon);
      u.uGround.value.set(0x8d9688).multiplyScalar(t.fill);
      sun.position.copy(target).addScaledVector(direction, extent + 12);
      sun.color.set(t.sun);
      skyFill.color.set(0xe0edff).lerp(new THREE.Color(t.horizon), 0.45);
      fitted = undefined;
      rebuild();
    },
    setView(plan: boolean, inside: boolean, studio = false) {
      fitSun(inside);
      const t = times[time];
      sun.intensity = t.power * (inside ? 1 : 0.52);
      sky.visible = !plan && !studio;
      // The global environment supplies material response, not unshadowed
      // full-intensity skylight through roofs. Windows light enclosed rooms.
      const lit = inside && !!interior;
      scene.environment = plan
        ? prior.environment
        : lit
          ? interior!.texture
          : (environment?.texture ?? prior.environment);
      scene.environmentIntensity =
        plan || !environment ? prior.environmentIntensity : lit ? 0.29 : inside ? 0.15 : 0.55;
      skyFill.intensity = !environment || plan ? (inside ? 0.7 : 0.84) : inside ? 0.18 : 0.53;
      skyFill.intensity *= t.fill;
      ambient.intensity = (inside ? 0.058 : 0.095) * Math.sqrt(t.fill);
      scene.environmentIntensity *= 0.2 + 0.8 * t.fill;
    },
    invalidateShadows() {
      sun.shadow.needsUpdate = true;
      renderer.shadowMap.needsUpdate = true;
    },
    dispose() {
      scene.remove(sky, sun, sun.target, skyFill, ambient);
      scene.environment = prior.environment;
      scene.environmentIntensity = prior.environmentIntensity;
      for (const entry of environments.values()) {
        entry.outside.dispose();
        entry.inside?.dispose();
      }
      generator?.dispose();
      clouds.dispose();
      skyGeometry.dispose();
      skyMaterial.dispose();
      sun.shadow.dispose();
      renderer.shadowMap.enabled = prior.enabled;
      renderer.shadowMap.type = prior.type;
      renderer.shadowMap.autoUpdate = prior.autoUpdate;
      renderer.shadowMap.needsUpdate = true;
      renderer.toneMappingExposure = prior.exposure;
    },
  };
}
