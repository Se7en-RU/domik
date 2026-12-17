import * as THREE from "three";

export type ArchitecturalFinish = "oak" | "tile" | "concrete" | "plaster" | "cloth" | "joinery";
const roughness: Record<ArchitecturalFinish, number> = {
  oak: 0.79,
  tile: 0.79,
  concrete: 0.91,
  plaster: 0.96,
  cloth: 0.95,
  joinery: 0.75,
};
const configured = new WeakMap<THREE.MeshStandardMaterial, ArchitecturalFinish>();

export function houseFinish(
  kind: string,
  roomId = "",
  objectId = "",
): ArchitecturalFinish | undefined {
  const garage = /GARAGE/i.test(`${roomId} ${objectId}`);
  const utility = /BOILER/i.test(roomId);
  const wet = /BATH|SHOWER|KITCHEN/i.test(roomId);
  if (kind === "room" || kind === "floor")
    return garage || utility ? "concrete" : wet ? "tile" : "oak";
  if (kind === "slab" || kind === "stairs") return "concrete";
  if (kind === "wall" || kind === "ceiling" || kind === "stair-wall")
    return garage ? "concrete" : "plaster";
  return undefined;
}

const noise = /* glsl */ `
varying vec3 vDomikWorld;

float domikHash(vec2 q) {
  vec3 p = fract(vec3(q.xyx) * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
float domikNoise(vec2 q) {
  vec2 i = floor(q), f = fract(q);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(domikHash(i), domikHash(i + vec2(1.0, 0.0)), u.x),
    mix(domikHash(i + vec2(0.0, 1.0)), domikHash(i + 1.0), u.x),
    u.y
  );
}
// Do not shade detail finer than the projected pixel footprint; distant bumps
// otherwise turn into shifting specular noise, especially on grazing surfaces.
float domikFilteredNoise(vec2 p) {
  vec2 footprint = fwidth(p);
  float aa = max(footprint.x, footprint.y);
  return mix(domikNoise(p), 0.5, smoothstep(0.20, 0.74, aa));
}
float domikSeam(vec2 p, vec2 width) {
  vec2 f = abs(fract(p - 0.5) - 0.5);
  vec2 aa = max(fwidth(p), vec2(0.001));
  vec2 edge = 1.0 - smoothstep(max(width - aa * 0.45, vec2(0.0)), width + aa * 0.55, f);
  return max(edge.x, edge.y) * (1.0 - smoothstep(0.09, 0.38, max(aa.x, aa.y)));
}
vec2 domikSurface(vec3 world) {
  // Select a planar projection from the actual surface normal, independent of UVs and camera.
  vec3 n = abs(cross(dFdx(world), dFdy(world)));
  if (n.y >= max(n.x, n.z)) return world.xz;
  return n.x >= n.z ? world.zy : world.xy;
}
`;

const pattern: Record<ArchitecturalFinish, string> = {
  cloth: /* glsl */ `
    vec2 p = domikSurface(vDomikWorld);
    vec2 weave = sin(p * vec2(580.0, 620.0));
    vec2 aa = fwidth(p) * vec2(580.0, 620.0);
    float threads = weave.x * weave.y * (1.0 - smoothstep(0.35, 1.65, max(aa.x, aa.y)));
    float fuzz = domikFilteredNoise(p * 115.0);
    float nap = domikNoise(p * 15.0);
    domikAlbedo = 1.0 + threads * 0.075 + (nap - 0.5) * 0.13 + (fuzz - 0.5) * 0.07;
    domikHeight = threads * 0.00055 + (fuzz - 0.5) * 0.00035;
    domikRough = (nap - 0.5) * 0.10;
  `,
  joinery: /* glsl */ `
    vec2 p = domikSurface(vDomikWorld);
    float flow = domikNoise(vec2(p.x * 23.0, p.y * 1.6));
    float grain = domikNoise(vec2(p.x * 105.0 + flow * 1.8, p.y * 2.0));
    grain = mix(grain, 0.5, smoothstep(0.10, 0.30, fwidth(p.x) * 105.0));
    domikAlbedo = 1.0 + (flow - 0.5) * 0.22 + (grain - 0.5) * 0.17;
    domikHeight = (grain - 0.5) * 0.0012;
    domikRough = (grain - 0.5) * 0.13;
  `,
  oak: /* glsl */ `
    vec2 p = vDomikWorld.xz;
    float row = floor(p.x / 0.19);
    float stagger = domikHash(vec2(row, 2.1));
    vec2 board = vec2(p.x / 0.19, p.y / 1.32 + stagger);
    float seam = domikSeam(board, vec2(0.012, 0.002));
    float tone = domikHash(vec2(row, floor(board.y)));
    float grain = domikNoise(vec2(p.x * 92.0, p.y * 1.55));
    float flow = domikNoise(vec2(p.x * 24.0, p.y * 2.9));
    float pores = domikFilteredNoise(vec2(p.x * 268.0, p.y * 9.0));
    grain = mix(grain, 0.5, smoothstep(0.06, 0.22, fwidth(p.x) * 92.0));
    float join = (tone - 0.5) * 0.16 + (flow - 0.5) * 0.10;
    domikAlbedo = 1.0 + join + (grain - 0.5) * 0.16 - seam * 0.20;
    domikHeight = (grain - 0.5) * 0.0016 + (pores - 0.5) * 0.00055 - seam * 0.00075;
    domikRough = (grain - 0.5) * 0.11 + seam * 0.10;
  `,
  tile: /* glsl */ `
    vec2 p = vDomikWorld.xz;
    vec2 tile = p / vec2(0.60, 0.60);
    float seam = domikSeam(tile, vec2(0.0038));
    float grain = domikFilteredNoise(p * 33.0);
    float mottling = domikNoise(p * 6.9) * 0.09 + domikHash(floor(tile)) * 0.045;
    domikAlbedo = 0.932 + mottling + (grain - 0.5) * 0.052 - seam * 0.20;
    domikHeight = (grain - 0.5) * 0.0007 - seam * 0.00135;
    domikRough = (grain - 0.5) * 0.075 + seam * 0.12;
  `,
  concrete: /* glsl */ `
    vec2 p = domikSurface(vDomikWorld);
    float mottling = domikNoise(p * 4.5);
    float grain = domikFilteredNoise(p * 46.0);
    float aggregate = domikFilteredNoise(p * 128.0);
    domikAlbedo = 1.0 + (mottling - 0.5) * 0.15 + (grain - 0.5) * 0.11 + (aggregate - 0.5) * 0.06;
    domikHeight = (grain - 0.5) * 0.0017 + (aggregate - 0.5) * 0.0007;
    domikRough = (mottling - 0.5) * 0.12 + (grain - 0.5) * 0.07;
  `,
  plaster: /* glsl */ `
    vec2 p = domikSurface(vDomikWorld);
    float wash = domikNoise(p * 3.8);
    float mineral = domikFilteredNoise(p * 37.0);
    float grain = domikFilteredNoise(p * 143.0);
    domikAlbedo = 1.0 + (wash - 0.5) * 0.085 + (mineral - 0.5) * 0.067 + (grain - 0.5) * 0.024;
    domikHeight = (mineral - 0.5) * 0.00105 + (grain - 0.5) * 0.00038;
    domikRough = (wash - 0.5) * 0.055 + (mineral - 0.5) * 0.035;
  `,
};

/** Attach only to viewer-cloned materials. User tint remains the authoritative base color. */
export function configureHouseMaterial(
  mesh: THREE.Mesh,
  roomId?: string,
  override?: ArchitecturalFinish,
): void {
  if (mesh.userData.styledBedroom || mesh.userData.bedroomFinish) return;
  const finish =
    override ?? houseFinish(mesh.userData.kind, roomId ?? mesh.userData.roomId, mesh.name);
  const material = mesh.material;
  if (
    !finish ||
    !(material instanceof THREE.MeshStandardMaterial) ||
    material.map ||
    material.bumpMap ||
    material.normalMap ||
    material.roughnessMap
  )
    return;
  if (configured.get(material) === finish) return;
  configured.set(material, finish);
  material.roughness = roughness[finish];
  material.metalness = 0;
  material.customProgramCacheKey = () => `domik-arch-r180-v2-${finish}`;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vDomikWorld;")
      .replace(
        "#include <project_vertex>",
        /* glsl */ `
        #include <project_vertex>
        vec4 domikPosition = vec4(transformed, 1.0);
        #ifdef USE_BATCHING
          domikPosition = batchingMatrix * domikPosition;
        #endif
        #ifdef USE_INSTANCING
          domikPosition = instanceMatrix * domikPosition;
        #endif
        vDomikWorld = (modelMatrix * domikPosition).xyz;
      `,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${noise}`)
      .replace(
        "#include <color_fragment>",
        /* glsl */ `
        #include <color_fragment>
        float domikAlbedo, domikHeight, domikRough;
        ${pattern[finish]}
        diffuseColor.rgb *= domikAlbedo;
      `,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        /* glsl */ `
        #include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor + domikRough, 0.62, 1.0);
      `,
      )
      .replace(
        "#include <normal_fragment_maps>",
        /* glsl */ `
        #include <normal_fragment_maps>
        // Surface-gradient bump in view space, applied to the current normal.
        vec3 domikDX = dFdx(-vViewPosition), domikDY = dFdy(-vViewPosition);
        vec3 domikR1 = cross(domikDY, normal), domikR2 = cross(normal, domikDX);
        float domikDet = dot(domikDX, domikR1) * faceDirection;
        vec3 domikGradient = (dFdx(domikHeight) * domikR1 + dFdy(domikHeight) * domikR2)
          * sign(domikDet) / max(abs(domikDet), 1.0e-9);
        float domikBump = length(domikGradient);
        normal = normalize(normal - domikGradient * min(1.0, 0.20 / max(domikBump, 1.0e-5)));
      `,
      );
  };
  material.needsUpdate = true;
}
