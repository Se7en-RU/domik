import { createOcclusionField, indirectVisibility } from "./indirect-occlusion";
import { forEachContact } from "./static-parts";
import { pointInPolygon } from "../lib/dimensions.mjs";
import { lit, times, type Lighting } from "./sun";
import * as THREE from "three";
import { RectAreaLightUniformsLib } from "three/addons/lights/RectAreaLightUniformsLib.js";

import { bakeApertureField, type ApertureWall, type WindowEmitter } from "./aperture-field";
export type { WindowEmitter } from "./aperture-field";

let uniformsReady = false;

export function createWindowLighting(
  scene: THREE.Scene,
  byRoom: ReadonlyMap<string, WindowEmitter[]>,
  bounds: THREE.Box3,
  full: boolean,
  sun: THREE.Vector3,
  walls: ApertureWall[],
  rooms: { id: string; floor: number; polygon: number[][]; label: number[] }[],
  upper: number,
) {
  if (!uniformsReady) {
    RectAreaLightUniformsLib.init();
    uniformsReady = true;
  }
  const panes = [...byRoom.values()].flat();
  const bake = (sky?: THREE.Data3DTexture) =>
    bakeApertureField(panes, bounds, full, sun, walls, sky);
  const field = bake();
  const { origin, scale } = field,
    volume = { value: field.volume },
    irradiance = { value: field.irradiance };
  const tint = new THREE.Color(),
    bounceColor = new THREE.Color();
  const active = { value: false };

  // Bake one soft pool of light per room, clipped to its measured outline.
  // Stack the storeys vertically. RG encodes a horizontal light vector,
  // B the pool strength. Switching only changes B, with one sampler for both floors.
  const n = 256,
    lampPixels = new Uint8Array(n * n * 8),
    lampMap = new THREE.DataTexture(lampPixels, n, 2 * n, THREE.RGBAFormat);
  for (let i = 0; i < lampPixels.length; i += 4) lampPixels[i] = lampPixels[i + 1] = 128;
  lampMap.minFilter = lampMap.magFilter = THREE.LinearFilter;
  const masks = rooms.map((room) => {
    const xs = room.polygon.map((p) => p[0]),
      zs = room.polygon.map((p) => p[1]);
    const x0 = Math.min(...xs),
      x1 = Math.max(...xs),
      z0 = Math.min(...zs),
      z1 = Math.max(...zs);
    const indices: number[] = [],
      values: number[] = [];
    for (let j = 0; j < n; j++) {
      const z = origin.z + (j + 0.5) / (n * scale.z);
      if (z < z0 || z > z1) continue;
      for (let i = 0; i < n; i++) {
        const x = origin.x + (i + 0.5) / (n * scale.x);
        if (x < x0 || x > x1 || !pointInPolygon([x, z], room.polygon)) continue;
        const d = ((x - room.label[0]) / (x1 - x0)) ** 2 + ((z - room.label[1]) / (z1 - z0)) ** 2;
        const offset = 4 * ((j + (room.floor - 1) * n) * n + i);
        const dx = room.label[0] - x,
          dz = room.label[1] - z;
        const inv = 127 / Math.sqrt(1.9 ** 2 + dx * dx + dz * dz);
        lampPixels[offset] = Math.round(128 + dx * inv);
        lampPixels[offset + 1] = Math.round(128 + dz * inv);
        indices.push(offset + 2);
        values.push(Math.round(100 + 155 / (1 + 4 * d)));
      }
    }
    return { id: room.id, indices, values };
  });
  // Five fixed presets share the same skylight. Keep each small bounce
  // volume once per scene so returning to a preset needs no voxel traversal.
  const bounces = new Map<Lighting["time"], THREE.Data3DTexture>([["day", field.irradiance]]);
  // Two floors share one RG map. Bake broad penumbrae under furniture
  // and narrow contacts at the base of walls, including off-screen objects.
  const size = full ? 768 : 512;
  const pixels = new Uint8Array(size * size * 2);
  const contacts = new THREE.DataTexture(pixels, size, size, THREE.RGFormat);
  contacts.generateMipmaps = true;
  contacts.minFilter = THREE.LinearMipmapLinearFilter;
  contacts.magFilter = THREE.LinearFilter;
  // No volume allocation or upload until the first walkthrough.
  const clearance: { value: THREE.Data3DTexture | null } = { value: null };
  let fieldAO: ReturnType<typeof createOcclusionField> | undefined;
  let dirty = true;
  function bakeContacts(root: THREE.Object3D, upper: number) {
    if (!dirty) return;
    dirty = false;
    pixels.fill(0);
    const ao = (fieldAO ??= createOcclusionField(origin, scale, full));
    ao.clear();
    const dx = 1 / (size * scale.x),
      dz = 1 / (size * scale.z);
    root.updateMatrixWorld(true);
    root.traverseVisible((mesh) => {
      if (!(mesh instanceof THREE.Mesh) || !mesh.castShadow) return;
      const { kind, floor } = mesh.userData;
      const wall = kind === "wall";
      if (!wall && kind !== "furniture" && kind !== "equipment" && kind !== "bathroom-installation")
        return;
      forEachContact(mesh, (box) => {
        const { min, max } = box;
        const gap = Math.max(0, min.y - (floor === 2 ? upper : 0));
        // A solid bounding box would also shade the walkable corner inside
        // the L-shaped worktop. Only keep the floor footprint of a tub.
        if (mesh.userData.concave) {
          if (gap > 0.02) return;
        } else if (!mesh.material.transparent) ao.add(box);
        if (gap > 0.9 || max.y - min.y < 0.018) return;
        const narrow = Math.min(max.x - min.x, max.z - min.z);
        if (wall && narrow > 0.5) return;
        const blur = wall ? 0.085 : 0.052 + 0.38 * gap;
        const strength = ((wall ? 0.48 : 0.78) * Math.min(1, narrow * 14)) / (1 + 2.6 * gap);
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
    });
    contacts.needsUpdate = true;
    clearance.value = ao.texture;
    ao.texture.needsUpdate = true;
  }
  // r180 evaluates the complete BRDF even outside the range of a light.
  // Skip those evaluations and limit finite fixtures in surface space.
  // Falloff depends only on the surface, never the eye or the active room.
  // Keep the LTC calculation in a loop. Expanding it once per area light
  // multiplies shader compilation work for every material in walk mode.
  const localLights = THREE.ShaderChunk.lights_fragment_begin
    .replace(
      /#pragma unroll_loop_start\s*(for \( int i = 0; i < NUM_RECT_AREA_LIGHTS;[\s\S]*?)#pragma unroll_loop_end/,
      "$1",
    )
    .replaceAll("RE_Direct( directLight,", "if (directLight.visible) RE_Direct( directLight,")
    .replace(
      "RE_Direct_RectArea( rectAreaLight,",
      `
      if (!any(greaterThan(rectAreaLight.color, vec3(0.0)))) continue;
      rectAreaLight.color *= 1.0 - smoothstep(3.0, 5.0, distance(rectAreaLight.position, geometryPosition));
      if (any(greaterThan(rectAreaLight.color, vec3(0.0))))
        RE_Direct_RectArea( rectAreaLight,`,
    );
  // Three sorts shadow casters first. Only their sampler indices need
  // compile-time constants. Preserve the stock path for projected light maps.
  const compactLights = localLights.replace(
    /#pragma unroll_loop_start\s+for \( int i = 0; i < NUM_(SPOT|POINT)_LIGHTS;[\s\S]*?#pragma unroll_loop_end/g,
    (loop, type: string) => {
      const count = "NUM_" + type + "_LIGHTS",
        shadows = "NUM_" + type + "_LIGHT_SHADOWS";
      const light = type === "POINT" ? "pointLight" : "spotLight";
      const getInfo = type === "POINT" ? "getPointLightInfo" : "getSpotLightInfo";
      return (
        loop.replace(count, shadows) +
        `
      for(int i=${shadows}; i<${count}; ++i){
        // Uniform across the draw. Keep the shader stable when switches change.
        if (!any(greaterThan(${light}s[i].color,vec3(0.0)))) continue;
        ${getInfo}(${light}s[i],geometryPosition,directLight);
        if(directLight.visible) RE_Direct(directLight,geometryPosition,geometryNormal,geometryViewDir,geometryClearcoatNormal,material,reflectedLight);
      }
      `
      );
    },
  );
  const installed = new WeakSet<THREE.Material>();
  function attach(mat: THREE.MeshStandardMaterial, floor: boolean) {
    if (installed.has(mat)) return;
    installed.add(mat);
    // Chain the original material hook (wood, cloth, plaster, editor tint).
    const prior = mat.onBeforeCompile;
    const key = mat.customProgramCacheKey();
    mat.customProgramCacheKey = () => key + "-aperture-field";
    mat.onBeforeCompile = function (shader, renderer) {
      prior.call(this, shader, renderer);
      Object.assign(shader.uniforms, {
        walkLight: active,
        indirectClearance: clearance,
        floorContacts: { value: contacts },
        isFloorFinish: { value: floor },
        windowField: volume,
        lampMap: { value: lampMap },
        skyTint: { value: tint },
        bounceColor: { value: bounceColor },
        floorBounce: irradiance,
        fieldOrigin: { value: origin },
        fieldScale: { value: scale },
      });
      shader.fragmentShader =
        `
        uniform bool walkLight, isFloorFinish;
        uniform sampler2D floorContacts,lampMap;
        uniform vec3 skyTint,bounceColor;
        uniform highp sampler3D windowField,floorBounce,indirectClearance;
        uniform vec3 fieldOrigin,fieldScale;
        ${indirectVisibility}
      ` +
        shader.fragmentShader
          .replace(
            "#include <lights_fragment_begin>",
            shader.numSpotLightMaps ? localLights : compactLights,
          )
          .replace(
            "#include <lights_fragment_end>",
            `
        #include <lights_fragment_end>
        {
          vec3 worldP=cameraPosition - vViewPosition * mat3(viewMatrix);
          vec3 coord=(worldP-fieldOrigin)*fieldScale;
          vec3 worldN=normal * mat3(viewMatrix);
          // Sample from the visible face of a partition, not inside its masonry.
          vec3 sampleCoord=coord+worldN*.095*fieldScale;
          float level=step(${upper.toFixed(3)}-.03,worldP.y);
          vec3 pool=texture2D(lampMap,vec2(sampleCoord.x,.5*(sampleCoord.z+level))).rgb;
          vec2 horizontal=(pool.rg-128./255.)*2.;
          vec3 toLamp=vec3(horizontal.x,sqrt(max(.01,1.-dot(horizontal,horizontal))),horizontal.y);
          // Keep the broad wall bounce while letting the side facing a
          // fixture catch more light than the underside of a shelf.
          float facing=clamp(dot(worldN,toLamp),-1.,1.);
          vec3 warmth=vec3(1.,.693,.415)*pool.b*(1.17+.46*facing+.40*worldN.y);
          reflectedLight.indirectDiffuse+=BRDF_Lambert(material.diffuseColor)*warmth;
          // A broad ceiling reflection keeps polished hardware readable in a
          // lit room even when the outdoor environment has faded to night.
          vec3 toEye=normalize(cameraPosition-worldP);
          vec3 reflectedView=reflect(-toEye,worldN);
          float specY=clamp(dot(reflectedView,toLamp),0.,1.);
          float highlight=pow(specY,mix(18.,2.,material.roughness));
          reflectedLight.indirectSpecular+=material.specularColor*warmth*(.014+.14*highlight);
          if(walkLight){
            vec4 field=texture(windowField,sampleCoord);
            vec4 bounce=texture(floorBounce,sampleCoord);
            vec3 skyDir=(field.rgb-vec3(128./255.))*2.02;
            vec3 bounceDir=(bounce.rgb-vec3(128./255.))*2.02;
            // The lobe broadens only where the visible aperture subtends a wide
            // solid angle. Never add a uniform unoccluded wash to the room.
            float skyCos=max(0.0,dot(worldN,skyDir))+.27*max(0.,1.-length(skyDir));
            float bounceCos=max(0.0,dot(worldN,bounceDir))+.37*max(0.,1.-length(bounceDir));
            // A single averaged direction misses softer lateral transfer between
            // interior walls. Use a bounded wrap of the visible fields for that
            // lobe, so masonry can still bring every window contribution to zero.
            // Use the aperture field's lobe for a local reflection on
            // satin and polished finishes. Blocked windows contribute zero.
            float coherence=clamp(length(skyDir),0.,1.);
            float alignment=clamp(dot(reflectedView,skyDir)/max(.15,coherence),0.,1.);
            float gloss=1.-material.roughness;
            float pane=pow(alignment,3.+gloss*gloss*26.);
            reflectedLight.indirectSpecular+=material.specularColor*skyTint*
              (pane*field.a*field.a*coherence*gloss*6.);
            float lateral = 1. - abs(worldN.y);
            vec3 sky=vec3(.87,.94,1.)*skyCos*field.a*field.a*18.6;
            float fill=lateral*min(.92,7.8*field.a*field.a+31.*bounce.a*bounce.a);
            vec3 bounced=vec3(1.,.88,.75)*bounceCos*bounce.a*bounce.a*17.0
              +vec3(1.,.95,.87)*fill;
            reflectedLight.indirectDiffuse+=BRDF_Lambert(material.diffuseColor)*(sky*skyTint+bounced*bounceColor);
            float shelter = domikVisibility(coord, nonPerturbedNormal * mat3(viewMatrix));
            reflectedLight.indirectDiffuse *= shelter;
            reflectedLight.indirectSpecular *= sqrt(shelter);
            if(isFloorFinish){
              vec2 occlusion = texture2D(floorContacts,coord.xz).rg;
              float visibility = 1. - (worldP.y > 1.5 ? occlusion.g : occlusion.r);
              reflectedLight.indirectDiffuse *= visibility;
              reflectedLight.directDiffuse *= visibility;
              reflectedLight.indirectSpecular*=sqrt(visibility);
            }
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
        Math.min(width * height, 5) * 0.85,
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
      key.userData.basePower = key.intensity;
      keys.push(key);
      group.add(key, key.target);
    }
  return {
    setLighting(settings: Lighting) {
      const t = times[settings.time];
      let bounce = bounces.get(settings.time);
      if (!bounce) {
        bounce = bake(volume.value).irradiance;
        bounces.set(settings.time, bounce);
      }
      irradiance.value = bounce;
      tint.set(0xffffff).lerp(new THREE.Color(t.horizon), 0.35).multiplyScalar(t.fill);
      bounceColor
        .set(0xffffff)
        .lerp(new THREE.Color(t.sun), 0.62)
        .multiplyScalar(0.45 * t.fill + (0.55 * t.power) / 5.9);
      for (const key of keys) key.intensity = key.userData.basePower * t.fill;
      const power = settings.time === "day" || settings.time === "morning" ? 0.33 : 1;
      for (const m of masks) {
        const intensity = lit(settings, m.id) ? power : 0;
        m.indices.forEach((index, i) => {
          lampPixels[index] = m.values[i] * intensity;
        });
      }
      lampMap.needsUpdate = true;
    },
    attach,
    bakeContacts,
    invalidate() {
      dirty = true;
      for (const key of keys) key.shadow.needsUpdate = true;
    },
    invalidateDirectShadows() {
      for (const key of keys) key.shadow.needsUpdate = true;
    },
    setWalking(walk: boolean) {
      active.value = group.visible = walk;
    },
    dispose() {
      group.removeFromParent();
      keys.forEach((k) => k.dispose());
      fieldAO?.texture.dispose();
      contacts.dispose();
      lampMap.dispose();
      for (const bounce of bounces.values()) bounce.dispose();
      volume.value.dispose();
    },
  };
}
