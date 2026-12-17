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
  uniform vec3 uSun;
  uniform vec3 uZenith;
  uniform vec3 uHorizon;
  uniform vec3 uGround;
  void main() {
    vec3 ray = normalize(vDirection);
    float elevation = clamp(ray.y, 0.0, 1.0);
    float towardSun = clamp(dot(ray, uSun), 0.0, 1.0);
    // Airlight gathers at long, near-horizontal sightlines; the near-sun haze is warmer.
    vec3 rgb = mix(uHorizon, uZenith, pow(elevation, 0.43));
    rgb += vec3(0.27, 0.17, 0.075) * pow(towardSun, 13.0) * (1.0 - 0.4 * elevation);
    rgb += vec3(1.0, 0.68, 0.31) * 0.6 * pow(towardSun, 160.0);
    vec3 below = mix(uHorizon * 0.82, uGround, smoothstep(0.0, 0.48, -ray.y));
    rgb = mix(below, rgb, smoothstep(-0.027, 0.025, ray.y));
    // Angular solar diameter is roughly half a degree.
    float disc = smoothstep(0.999982, 0.999990, towardSun);
    rgb += vec3(5.0, 3.8, 2.3) * disc;
    gl_FragColor = vec4(rgb, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

// Low-frequency HDR radiance, not a second sun. A broad sky glow produces
// area-sized reflections on glazing, satin paint and tile, while the actual
// directional light remains the sole source of mapped outdoor shadows.
function daylightEnvironment(renderer: THREE.WebGLRenderer, sun: THREE.Vector3, indoor = false) {
  if (!renderer.extensions.has("EXT_color_buffer_float")) return undefined;
  const w = 256,
    h = 128;
  const data = new Uint16Array(w * h * 4);
  const position = new THREE.Vector3();
  const color = new THREE.Color();
  const sky = new THREE.Color(0x71a1dc).multiplyScalar(1.42);
  const horizon = new THREE.Color(0xe4f0ff).multiplyScalar(1.12);
  const earth = new THREE.Color(0x9d8e74).multiplyScalar(0.61);
  const aureole = new THREE.Color(0xffedcf).multiplyScalar(2.65);
  for (let y = 0; y < h; y++) {
    const latitude = ((y + 0.5) / h - 0.5) * Math.PI;
    const elevation = Math.sin(latitude);
    const radial = Math.cos(latitude);
    for (let x = 0; x < w; x++) {
      const longitude = ((x + 0.5) / w - 0.5) * Math.PI * 2;
      position.set(Math.cos(longitude) * radial, elevation, Math.sin(longitude) * radial);
      if (indoor) {
        // Pre-filtered interior radiance: warm oak below, pale ceiling,
        // a broad vertical skylight lobe around -Z. Rotate once per room.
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
  const pmrem = new THREE.PMREMGenerator(renderer);
  try {
    return pmrem.fromEquirectangular(input);
  } finally {
    pmrem.dispose();
    input.dispose();
  }
}

/** A fixed daylight study, not a geographic/time-of-day simulation. */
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
    rotation: scene.environmentRotation.y,
    environment: scene.environment,
    environmentIntensity: scene.environmentIntensity,
  };
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  renderer.toneMappingExposure = 1.02;

  // An oblique sun reaches the low-Z and west-facing windows; the opposite rooms
  // retain cool skylight instead of receiving equally bright direct light.
  const direction = new THREE.Vector3(-0.49, 0.62, -0.61).normalize();
  let environment: THREE.WebGLRenderTarget | undefined;
  let interior: THREE.WebGLRenderTarget | undefined;
  let useInterior = false;
  try {
    environment = daylightEnvironment(renderer, direction);
    if (quality === "high") interior = daylightEnvironment(renderer, direction, true);
  } catch (error) {
    console.warn("Daylight environment not available", error);
  }
  const skyGeometry = new THREE.SphereGeometry(1, 32, 16);
  const skyMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uSun: { value: direction },
      uZenith: { value: new THREE.Color(0x427fc0) },
      uHorizon: { value: new THREE.Color(0xd3e5ef) },
      uGround: { value: new THREE.Color(0x8d9688) },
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

  const sun = new THREE.DirectionalLight(0xfff0db, 3.05);
  sun.name = "Daylight sun";
  sun.castShadow = true;
  const target = bounds.isEmpty() ? new THREE.Vector3() : bounds.getCenter(new THREE.Vector3());
  const extent = bounds.isEmpty() ? 18 : bounds.getSize(new THREE.Vector3()).length();
  sun.position.copy(target).addScaledVector(direction, extent + 12);
  sun.target.position.copy(target);
  const resolution = quality === "high" ? 2048 : quality === "low" ? 1024 : 1536;
  sun.shadow.mapSize.set(resolution, resolution);
  // Switching the active window must not invalidate the sun atlas.
  sun.shadow.autoUpdate = false;
  sun.shadow.needsUpdate = true;
  sun.shadow.bias = -0.00015;
  sun.shadow.normalBias = 0.019;

  // Fit the shadow atlas to the house, not the distant landscape. Include the
  // viewer's exploded upper story and keep a small apron for exterior shadows.
  const region = bounds.isEmpty()
    ? new THREE.Box3(new THREE.Vector3(-8, -2, -8), new THREE.Vector3(8, 8, 8))
    : bounds.clone().expandByVector(new THREE.Vector3(2.5, 1.5, 2.5));
  region.max.y += 4.8;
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

  // Distinguish cool diffuse skylight from the weaker, warmer ground bounce,
  // leaving room for local window bounce and ambient occlusion in the interiors.
  const skyFill = new THREE.HemisphereLight(0xe0edff, 0xbcaa93, 0.84);
  skyFill.name = "Sky and ground bounce";
  const ambient = new THREE.AmbientLight(0xfff6eb, 0.095);
  ambient.name = "Diffuse interior bounce";
  scene.add(sky, sun, sun.target, skyFill, ambient);
  return {
    sun,
    setAperture(pane?: { nx: number; nz: number }) {
      useInterior = !!pane && !!interior;
      scene.environmentRotation.y = pane && useInterior ? Math.atan2(pane.nx, pane.nz) : 0;
    },
    setView(plan: boolean, inside: boolean) {
      sky.visible = !plan;
      // The global environment supplies material response, not unshadowed
      // full-intensity skylight through roofs. Windows light enclosed rooms.
      const lit = inside && useInterior;
      scene.environment = plan
        ? prior.environment
        : lit
          ? interior!.texture
          : (environment?.texture ?? prior.environment);
      scene.environmentIntensity =
        plan || !environment ? prior.environmentIntensity : lit ? 0.35 : inside ? 0.21 : 0.55;
      skyFill.intensity = !environment || plan ? (inside ? 0.7 : 0.84) : inside ? 0.26 : 0.53;
      ambient.intensity = inside ? 0.105 : 0.095;
    },
    invalidateShadows(geometryChanged = true) {
      if (geometryChanged) sun.shadow.needsUpdate = true;
      renderer.shadowMap.needsUpdate = true;
    },
    dispose() {
      scene.remove(sky, sun, sun.target, skyFill, ambient);
      scene.environmentRotation.y = prior.rotation;
      scene.environment = prior.environment;
      scene.environmentIntensity = prior.environmentIntensity;
      interior?.dispose();
      environment?.dispose();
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
