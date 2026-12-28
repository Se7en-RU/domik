import * as THREE from "three";
import { tiledFloor } from "./porcelain";

export type ArchitecturalFinish = "oak" | "tile" | "concrete" | "plaster" | "cloth" | "joinery";
const roughness: Record<ArchitecturalFinish, number> = {
  oak: 0.67,
  tile: 0.41,
  concrete: 0.89,
  plaster: 0.91,
  cloth: 0.89,
  joinery: 0.68,
};
const configured = new WeakMap<THREE.MeshStandardMaterial, ArchitecturalFinish>();

export const finishOf = (m: THREE.MeshStandardMaterial) => configured.get(m);
export function houseFinish(
  kind: string,
  roomId = "",
  objectId = "",
): ArchitecturalFinish | undefined {
  const garage = /GARAGE/i.test(`${roomId} ${objectId}`);
  if (kind === "room" || kind === "floor")
    return garage ? "concrete" : tiledFloor(roomId) ? "tile" : "oak";
  if (kind === "slab" || kind === "stairs") return "concrete";
  if (kind === "wall" || kind === "ceiling" || kind === "stair-wall")
    return garage ? "concrete" : "plaster";
  return undefined;
}

// Tiny deterministic microstructure atlas, sampled with WebGL's trilinear mips.
let microAtlas: { texture: THREE.DataTexture; refs: number } | null = null;
function retainMicroAtlas(material: THREE.Material) {
  if (!microAtlas) {
    const size = 128;
    const rgba = new Uint8Array(size ** 2 * 4);
    let seed = 0x32167371;
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const u = (2 * Math.PI * x) / size,
          v = (2 * Math.PI * y) / size;
        const weft = Math.sin(v * 16);
        const warp = Math.cos(u * 18);
        const linen = 128 + (warp * weft * 49 + (warp + weft) * 13 + (random() - 0.5) * 23);
        const stipple = 128 + 105 * (random() - 0.5) + 16 * Math.cos(9 * u + 5 * v);
        const grain =
          128 +
          53 * Math.sin(24 * u + 0.72 * Math.sin(3 * v) + 0.19 * Math.cos(7 * v)) +
          18 * Math.sin(33 * u + 0.8 * Math.cos(7 * v)) +
          37 * (random() - 0.5);
        rgba.set([linen, stipple, grain, 255], 4 * (y * size + x));
      }
    }
    const texture = new THREE.DataTexture(rgba, size, size);
    texture.name = "Domik offline material microtexture";
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.anisotropy = 4;
    texture.needsUpdate = true;
    microAtlas = { texture, refs: 0 };
  }
  const atlas = microAtlas;
  atlas.refs++;
  const release = () => {
    material.removeEventListener("dispose", release);
    if (--atlas.refs === 0) {
      atlas.texture.dispose();
      if (microAtlas === atlas) microAtlas = null;
    }
  };
  material.addEventListener("dispose", release);
  return atlas.texture;
}

const noise = /* glsl */ `
varying vec3 vDomikWorld;
uniform sampler2D uDomikMicro;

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
    float threads = texture2D(uDomikMicro, p * vec2(4.0, 3.65)).r - 0.5;
    float nap = domikFilteredNoise(p * 18.0) - 0.5;
    float fuzz = domikFilteredNoise(p * 89.0) - 0.5;
    domikAlbedo = 1.0 + threads * 0.11 + nap * 0.12 + fuzz * 0.058;
    domikHeight = threads * 0.00052 + fuzz * 0.00033;
    domikRough = nap * 0.14 + threads * 0.11 + fuzz*.065;
    // Fade the twill diagonal before it becomes subpixel.
    float weave = dot(p,vec2(273.,-216.));
    float twill = sin(6.283185*weave)*(1.-smoothstep(.16,.45,fwidth(weave)));
    domikAlbedo+=.035*threads*nap+.021*twill;
    domikHeight+=.00010*twill;
  `,
  joinery: /* glsl */ `
    vec2 p = domikSurface(vDomikWorld);
    float flow = domikFilteredNoise(vec2(p.x * 23.0, p.y * 1.6));
    float sweep = domikFilteredNoise(vec2(p.x*5.,p.y*2.7));
    float path = p.x * 104.0 + flow * 1.8 + (sweep-.5)*2.1;
    float ringCoord = path*.32;
    float late = smoothstep(.60,.97,sin(ringCoord*6.283185))*(1.-smoothstep(.14,.46,fwidth(ringCoord)));
    float grain = domikFilteredNoise(vec2(path, p.y * 2.0)) - 0.5;
    float pores = texture2D(uDomikMicro, vec2(p.x * 4.7 + flow * 0.05, p.y * 0.34)).b - 0.5;
    float rays = domikFilteredNoise(vec2(p.x * 14.0, p.y * 39.0)) - 0.5;
    domikAlbedo = 1.0 + (flow - 0.5) * 0.21 + grain * 0.24 + pores * 0.11 + rays * 0.045 - .065*late;
    domikHeight = grain * 0.00075 + pores * 0.00028;
    domikRough = grain * 0.14 + pores * 0.22 + .042*late;
    domikCoatRough = pores * 0.13;
  `,
  oak: /* glsl */ `
    vec2 p = vDomikWorld.xz;
    float row = floor(p.x / 0.19);
    float stagger = domikHash(vec2(row, 2.1));
    vec2 board = vec2(p.x / 0.19, p.y / 1.32 + stagger);
    float seam = domikSeam(board, vec2(0.012, 0.002));
    float plank = domikHash(vec2(row, floor(board.y)));
    float flow = domikFilteredNoise(vec2(p.x * 24.0, p.y * 2.9));
    float path = p.x * 91.0 + flow * 3.5 + plank * 8.0;
    float grain = domikFilteredNoise(vec2(path, p.y * 1.55)) - 0.5;
    float latewood = 0.5 - abs(domikFilteredNoise(vec2(path * 0.48, p.y * 2.9)) - 0.5);
    float micro = texture2D(uDomikMicro, vec2(p.x * 4.2 + flow * 0.08 + plank, p.y * 0.48)).b - 0.5;
    float join = (plank - 0.5) * 0.15 + (flow - 0.5) * 0.12;
    domikAlbedo = 1.0 + join + grain * 0.14 - latewood * latewood * 0.11 + micro * 0.08 - seam * 0.18;
    domikHeight = grain * 0.0012 + micro * 0.00042 - seam * 0.00075;
    domikRough = grain * 0.10 + micro * 0.15 + seam * 0.21;
    domikCoat = 1.0 - seam;
    domikCoatRough = micro * 0.15;
  `,
  tile: /* glsl */ `
    vec2 p = vDomikWorld.xz;
    vec2 tile = p / 0.60;
    float grout = domikSeam(tile, vec2(0.0040));
    float chamfer = domikSeam(tile, vec2(0.0085)) - grout;
    float panel = domikHash(floor(tile));
    vec2 stone = p + vec2(panel * 0.29, panel * 0.57);
    float wash = domikNoise(stone * 7.2);
    float stratum = domikFilteredNoise(vec2((stone.x + stone.y * 0.25) * 9.0,
      (stone.y - stone.x * 0.45) * 3.6));
    float veins = smoothstep(0.31, 0.47, abs(stratum - 0.51));
    float specks = texture2D(uDomikMicro, p * 3.8).g - 0.5;
    float mineral = domikFilteredNoise(stone*vec2(23.,17.)+stratum*2.);
    float hairline = 1.-smoothstep(.005,.023,abs(stratum-.37+.08*mineral));
    float body = -.042*hairline + mix(0.97, 1.04, panel) + (wash - 0.5) * 0.081 + (stratum - 0.5) * 0.059
      - veins * 0.061 + specks * 0.022;
    domikAlbedo = mix(body + chamfer * 0.045, body * 0.79 + specks * 0.09, grout);
    domikHeight = -grout * 0.0018 - chamfer * 0.00035 + specks * mix(0.00006, 0.00043, grout);
    domikRough = (wash - 0.5) * 0.083 + grout * 0.55 + hairline*.06 + chamfer * 0.10;
    domikCoat = 1.0 - grout;
    domikCoatRough = (wash - 0.5) * 0.067 + chamfer * 0.13;
  `,
  concrete: /* glsl */ `
    vec2 p = domikSurface(vDomikWorld);
    float mottling = domikNoise(p * 4.5);
    float grain = domikFilteredNoise(p * 46.0);
    float aggregate = domikFilteredNoise(p * 112.0);
    float micro = texture2D(uDomikMicro, p * 3.0).g - 0.5;
    domikAlbedo = 1.0 + (mottling - 0.5) * 0.13 + (grain - 0.5) * 0.09 + (aggregate - 0.5) * 0.044;
    domikHeight = (grain - 0.5) * 0.00122 + (aggregate - 0.5) * 0.00065 + micro * 0.00072;
    domikRough = (mottling - 0.5) * 0.12 + (grain - 0.5) * 0.07 + micro * 0.10;
  `,
  plaster: /* glsl */ `
    vec2 p = domikSurface(vDomikWorld);
    // Subtle 25–40 cm trowel variation over a much finer painted mineral grain.
    // Less than a millimetre of relief; do not make a smooth wall read as stucco.
    float trowel = domikNoise(vec2(p.x * 2.8, p.y * 4.1 + 0.16 * sin(p.x)));
    float relief = domikFilteredNoise(vec2(p.x * 31.0, p.y * 41.0));
    float stipple = texture2D(uDomikMicro, p * vec2(5.1, 5.3)).g - 0.5;
    domikAlbedo = 1.0 + (trowel - 0.5) * 0.041 + (relief - 0.5) * 0.023 + stipple * 0.015;
    domikHeight = (relief - 0.5) * 0.00031 + stipple * 0.00022;
    domikRough = (trowel - 0.5) * 0.056 + (relief - 0.5) * 0.028 + stipple * 0.13 + .025*(trowel-.5);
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
  const current = mesh.material;
  if (
    !finish ||
    !(current instanceof THREE.MeshStandardMaterial) ||
    current.map ||
    current.bumpMap ||
    current.normalMap ||
    current.roughnessMap
  )
    return;
  if (configured.has(current)) return;
  const spec = new THREE.MeshPhysicalMaterial();
  // Copy common material state (tint, side, clipping, depth bias), without
  // invoking the derived .copy() with missing physical-only fields.
  THREE.MeshStandardMaterial.prototype.copy.call(spec, current);
  Object.assign(spec, { defines: { STANDARD: "", PHYSICAL: "" } });
  const material = spec;
  mesh.material = material;
  current.dispose();
  configured.set(material, finish);
  const micro = retainMicroAtlas(material);
  material.roughness = roughness[finish];
  material.metalness = 0;
  material.ior = finish === "tile" ? 1.52 : 1.46;
  material.specularIntensity = finish === "plaster" || finish === "concrete" ? 0.52 : 0.83;
  if (finish === "cloth") {
    material.sheen = 0.24;
    material.sheenRoughness = 0.93;
    material.sheenColor.setRGB(0.83, 0.83, 0.83);
  }
  if (finish === "tile") {
    const isBath = /BATH|SHOWER/.test(roomId ?? mesh.userData.roomId ?? "");
    material.roughness = isBath ? 0.32 : 0.49;
    material.clearcoat = isBath ? 0.65 : 0.29;
    material.clearcoatRoughness = isBath ? 0.23 : 0.4;
  } else if (finish === "oak" || finish === "joinery") {
    material.clearcoat = finish === "oak" ? 0.15 : 0.1;
    material.clearcoatRoughness = finish === "oak" ? 0.43 : 0.37;
  }
  material.customProgramCacheKey = () => `domik-arch-r180-v3-${finish}`;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uDomikMicro = { value: micro };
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
        float domikCoat = 1.0, domikCoatRough = 0.0;
        ${pattern[finish]}
        diffuseColor.rgb *= domikAlbedo;
      `,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        /* glsl */ `
        #include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor + domikRough, 0.22, 1.0);
      `,
      )
      .replace(
        "#include <lights_physical_fragment>",
        /* glsl */ `
        #include <lights_physical_fragment>
        #ifdef USE_CLEARCOAT
          material.clearcoat *= domikCoat;
          material.clearcoatRoughness = clamp(material.clearcoatRoughness + domikCoatRough, 0.16, 1.0);
        #endif
        #ifdef USE_SHEEN
          material.sheenColor *= mix(vec3(0.40), min(vec3(1.0), diffuseColor.rgb * 1.4), 0.58);
        #endif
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
