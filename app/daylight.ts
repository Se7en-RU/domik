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
  };
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  renderer.toneMappingExposure = 1.02;

  // An oblique sun reaches the low-Z and west-facing windows; the opposite rooms
  // retain cool skylight instead of receiving equally bright direct light.
  const direction = new THREE.Vector3(-0.49, 0.62, -0.61).normalize();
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
  // Keep the penumbra width roughly constant between map sizes. One baked
  // directional shadow atlas; no additional shadow maps or per-frame updates.
  sun.shadow.radius = resolution / 660;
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
  const skyFill = new THREE.HemisphereLight(0xd8eaff, 0xa39a85, 0.84);
  skyFill.name = "Sky and ground bounce";
  const ambient = new THREE.AmbientLight(0xfff6eb, 0.095);
  ambient.name = "Diffuse interior bounce";
  scene.add(sky, sun, sun.target, skyFill, ambient);
  return {
    sun,
    setPlanMode(on: boolean) {
      sky.visible = !on;
    },
    invalidateShadows() {
      renderer.shadowMap.needsUpdate = true;
    },
    dispose() {
      scene.remove(sky, sun, sun.target, skyFill, ambient);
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
