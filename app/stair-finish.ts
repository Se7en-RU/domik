import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { stairDividerTop, stairLayout } from "../lib/layout.mjs";
import type model from "../lib/house.json";
import { configureHouseMaterial } from "./realistic-materials";

type Spec = typeof model;
type Point = [number, number, number];
const lineHeight = 0.021;
const litNormal = (x: number) => new THREE.Vector3(x, 0, 0);
const up = new THREE.Vector3(0, 1, 0);
const skin = 0.0012;
const guardHeight = 0.89;
const woodColor = [194, 152, 102] as const;

export function stairFinishLayout(spec: Spec) {
  const s = stairLayout(spec);
  const lowerEnd = s.lowerZ + s.lowerWidth,
    upperEnd = s.upperZ + s.upperWidth;
  type Step = { index: number; x: number; z0: number; z1: number; y: number; face: 1 | -1 };
  const faces: Step[] = [];
  const covers: {
    index: number;
    x0: number;
    x1: number;
    z0: number;
    z1: number;
    y: number;
    face: 1 | -1;
  }[] = [];
  for (let i = 0; i < s.lowerTreads; i++) {
    const x = s.entryX - i * s.lowerGoing,
      y = (i + 1) * s.rise;
    faces.push({ index: i + 1, x, y, z0: s.lowerZ, z1: lowerEnd, face: 1 });
    covers.push({
      index: i + 1,
      x0: x - s.lowerGoing,
      x1: x,
      y,
      z0: s.lowerZ,
      z1: lowerEnd,
      face: 1,
    });
  }
  faces.push({
    index: s.lowerTreads + 1,
    x: s.turnX,
    y: s.landingLevel,
    z0: s.lowerZ,
    z1: lowerEnd,
    face: 1,
  });
  covers.push({
    index: s.lowerTreads + 1,
    x0: s.x,
    x1: s.turnX,
    y: s.landingLevel,
    z0: s.lowerZ,
    z1: upperEnd,
    face: 1,
  });
  for (let i = 0; i < s.upperTreads; i++) {
    const x = s.turnX + i * s.upperGoing,
      index = s.lowerTreads + 2 + i,
      y = index * s.rise;
    faces.push({ index, x, y, z0: s.upperZ, z1: upperEnd, face: -1 });
    covers.push({ index, x0: x, x1: x + s.upperGoing, y, z0: s.upperZ, z1: upperEnd, face: -1 });
  }
  faces.push({
    index: s.totalRisers,
    x: s.entryX,
    y: s.upperLevel,
    z0: s.upperZ,
    z1: upperEnd,
    face: -1,
  });

  // The straight lower grip ends where the existing divider no longer stands
  // high enough to carry it. Do not invent a wall at the half-turn.
  const railY = (x: number) => ((s.entryX - x) / s.lowerGoing + 1) * s.rise + 0.86;
  const railEnd = s.entryX - 0.034;
  let left = s.turnX,
    right = railEnd;
  for (let i = 0; i < 24; i++) {
    const mid = (left + right) * 0.5;
    if (stairDividerTop(s, mid) > railY(mid) + 0.065) right = mid;
    else left = mid;
  }
  const lowerRail = { start: right + 0.025, end: railEnd, z: lowerEnd, railY };
  const glassX = s.entryX + 0.017,
    glassZ = s.upperZ - 0.02;
  const pitch = s.rise / s.upperGoing;
  const upperRail = {
    start: s.turnX + 0.025,
    end: glassX,
    z: glassZ,
    top: (x: number) => s.upperLevel + guardHeight + (x - glassX) * pitch,
    low: (x: number) => s.landingLevel - 0.025 + (x - s.turnX) * pitch,
  };
  const landingRail = { x: glassX, start: s.lowerZ + 0.014, end: glassZ, y: guardHeight };
  return { s, faces, covers, lowerRail, upperRail, landingRail };
}

function oakMaterial() {
  const width = 512,
    height = 256,
    buff = new Uint8Array(width * height * 4),
    relief = new Uint8Array(buff.length);
  const hash = (x: number, y: number, n: number) => {
    let a =
      Math.imul(x + 71, 0x1f123bb5) ^ Math.imul(y + 35, 0x731a2847) ^ Math.imul(n, 0x448913ef);
    a = Math.imul(a ^ (a >>> 13), 0x6d2b79f5);
    return ((a ^ (a >>> 16)) >>> 0) / 4294967295;
  };
  function noise(x: number, y: number, sx: number, sy: number, n: number) {
    const ix = Math.floor(x * sx),
      iy = Math.floor(y * sy);
    const u = x * sx - ix,
      v = y * sy - iy;
    return THREE.MathUtils.lerp(
      THREE.MathUtils.lerp(
        hash(ix % sx, iy % sy, n),
        hash((ix + 1) % sx, iy % sy, n),
        u * u * (3 - 2 * u),
      ),
      THREE.MathUtils.lerp(
        hash(ix % sx, (iy + 1) % sy, n),
        hash((ix + 1) % sx, (iy + 1) % sy, n),
        u * u * (3 - 2 * u),
      ),
      v * v * (3 - 2 * v),
    );
  }
  for (let py = 0; py < height; py++)
    for (let px = 0; px < width; px++) {
      const x = (px + 0.5) / width,
        y = (py + 0.5) / height;
      // The thin dense grain runs across the stair width, not diagonally as on the floor.
      const warp = 0.031 * Math.sin(x * 2 * Math.PI) * Math.sin(y * 4 * Math.PI);
      const p = (y + warp + 1) % 1;
      const bands = noise(x, p, 4, 50, 5) - 0.5;
      const pore = noise(x, p, 52, 134, 7);
      const rays = noise(x, p, 26, 82, 12) - 0.5;
      const broad = noise(x, y, 5, 9, 10) - 0.5;
      const grain = bands * 24 + 18 * broad + 7 * rays - 15 * Math.max(0, 0.27 - pore);
      const bump = Math.round(128 + bumpless(bands, rays, pore));
      const offset = 4 * (py * width + px);
      buff.set(
        [woodColor[0] + grain * 1.12, woodColor[1] + grain, woodColor[2] + grain * 0.81, 255],
        offset,
      );
      relief.set([bump, bump, bump, 255], offset);
    }
  function bumpless(annual: number, rays: number, pore: number) {
    return 17 * annual + 13 * rays - 40 * Math.max(0, 0.22 - pore);
  }
  function tex(data: Uint8Array, color = false) {
    const t = new THREE.DataTexture(data, width, height);
    t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.anisotropy = 4;
    t.needsUpdate = true;
    return t;
  }
  const common = {
    map: tex(buff, true),
    bumpMap: tex(relief),
    bumpScale: 0.00125,
    roughness: 0.89,
    clearcoat: 0.06,
    clearcoatRoughness: 0.78,
  };
  return new THREE.MeshPhysicalMaterial(common);
}

class Skin {
  private positions: number[] = [];
  private normals: number[] = [];
  private uv: number[] = [];
  private warm: number[] = [];
  quad(
    points: [Point, Point, Point, Point],
    normal: THREE.Vector3,
    threshold: number[],
    shift = 0,
    vertical = false,
  ) {
    const [a, b, c] = points.map((p) => new THREE.Vector3(...p));
    const winding = b.sub(a).cross(c.sub(a)).dot(normal) > 0;
    for (const i of winding ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) {
      const [x, y, z] = points[i];
      this.positions.push(x, y, z);
      this.normals.push(normal.x, normal.y, normal.z);
      this.uv.push(z / 1.53 + shift, (vertical ? y : x) / 0.42);
      this.warm.push(threshold[i]);
    }
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.positions, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.normals, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute("stairWarmth", new THREE.Float32BufferAttribute(this.warm, 1));
    return g;
  }
}

// A fixed bounce gradient represents under-nose illumination. No new lights,
// shadow maps or glass transmission passes are allocated for the staircase.
function warmFinish(material: THREE.MeshStandardMaterial, wood = false) {
  material.customProgramCacheKey = () => (wood ? "domik-stair-wood-warmth" : "domik-stair-warmth");
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute float stairWarmth; varying float vStairWarmth;",
      )
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvStairWarmth=stairWarmth;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vStairWarmth;")
      .replace(
        "#include <emissivemap_fragment>",
        wood
          ? "#include <emissivemap_fragment>\ntotalEmissiveRadiance+=diffuseColor.rgb*vec3(1.0,0.79,0.56)*vStairWarmth;"
          : "#include <emissivemap_fragment>\ntotalEmissiveRadiance+=vec3(1.0,0.53,0.205)*vStairWarmth;",
      );
  };
}

// Only reassign the existing vertical triangles of the stair opening. Keep the
// slab deck, underside, exterior, depth/shadows and support rays unchanged.
export function finishStairSlabReveal(root: THREE.Object3D, spec: Spec) {
  const slab = root.getObjectByName("F2-SLAB");
  const wall = root.getObjectByName("F2-W02-0"); // Existing plaster on the stairway's window wall.
  if (
    !(slab instanceof THREE.Mesh) ||
    !slab.parent ||
    slab.geometry.index ||
    !(wall instanceof THREE.Mesh) ||
    !(wall.material instanceof THREE.MeshStandardMaterial)
  )
    return;
  const g = slab.geometry;
  const p = g.getAttribute("position");
  const n = g.getAttribute("normal");
  const { x, z, width, depth } = spec.stairVoid;
  const eps = 1e-5;
  const close = (a: number, b: number) => Math.abs(a - b) < eps;
  const within = (value: number, min: number, max: number) =>
    value >= min - eps && value <= max + eps;
  const structural: number[] = [];
  const plaster: number[] = [];
  for (let i = 0; i < p.count; i += 3) {
    const tri = [i, i + 1, i + 2];
    const side =
      Math.abs(n.getY(i)) < eps &&
      tri.every((j) => within(p.getX(j), x, x + width) && within(p.getZ(j), z, z + depth)) &&
      ([x, x + width].some((edge) => tri.every((j) => close(p.getX(j), edge))) ||
        [z, z + depth].some((edge) => tri.every((j) => close(p.getZ(j), edge))));
    (side ? plaster : structural).push(...tri);
  }
  if (!plaster.length || !structural.length) return;
  const finish = g.clone();
  // Preserve the model's back-facing winding at the void; both materials are
  // double-sided and light the visible face with its inward-facing normal.
  g.clearGroups();
  g.setIndex(structural);
  finish.clearGroups();
  finish.setIndex(plaster);
  const reveal = new THREE.Mesh(
    finish,
    new THREE.MeshStandardMaterial({ color: wall.material.color, side: wall.material.side }),
  );
  reveal.name = "F2-SLAB stair plaster reveal";
  reveal.userData = { ...slab.userData, id: reveal.name, stairSlabReveal: true };
  reveal.position.copy(slab.position);
  reveal.quaternion.copy(slab.quaternion);
  reveal.scale.copy(slab.scale);
  reveal.castShadow = slab.castShadow;
  reveal.receiveShadow = slab.receiveShadow;
  configureHouseMaterial(reveal, undefined, "plaster");
  slab.parent.add(reveal);
  return reveal;
}

// A single skim coat on the stair-facing side of the south wall. The measured
// lower wall sits 20 mm behind the upper wall; coloring only the slab still
// leaves a visible ledge and an AO line. Do not edit the source walls or cast a
// new shadow. Match the upper wall plane, spanning both slab seams in one face.
export function finishStairInterfloorWall(root: THREE.Object3D, spec: Spec) {
  const lower = spec.walls.find(({ id }) => id === "F1-W15");
  const upper = spec.walls.find(({ id }) => id === "F2-W14");
  const source = root.getObjectByName("F1-W15-0");
  if (
    !lower ||
    !upper ||
    !(source instanceof THREE.Mesh) ||
    !source.parent ||
    !(source.material instanceof THREE.MeshStandardMaterial) ||
    lower.a[1] !== lower.b[1] ||
    upper.a[1] !== upper.b[1] ||
    (lower.openings?.length ?? 0) > 0
  )
    return;
  const { x, z, width, depth } = spec.stairVoid;
  const x0 = Math.max(x, Math.min(lower.a[0], lower.b[0]), Math.min(upper.a[0], upper.b[0]));
  const x1 = Math.min(
    x + width,
    Math.max(lower.a[0], lower.b[0]),
    Math.max(upper.a[0], upper.b[0]),
  );
  const finishZ = upper.a[1] - upper.t / 2;
  const setback = lower.a[1] - lower.t / 2 - finishZ;
  // Only bridge this known solid stretch, never a new/changed opening or a
  // survey layout whose upper wall does not meet the stair well edge.
  const y1 = spec.parameters.groundHeight + spec.parameters.slabThickness + 0.14;
  if (
    x1 <= x0 ||
    setback <= 0.0001 ||
    setback > 0.03 ||
    Math.abs(finishZ - (z + depth)) > 1e-5 ||
    (upper.openings ?? []).some(({ start, width: w }) => {
      const o0 = upper.a[0] + Math.sign(upper.b[0] - upper.a[0]) * start;
      const o1 = o0 + Math.sign(upper.b[0] - upper.a[0]) * w;
      return Math.min(o0, o1) < x1 && Math.max(o0, o1) > x0;
    })
  )
    return;
  const g = new THREE.PlaneGeometry(x1 - x0, y1);
  g.rotateY(Math.PI);
  const finish = new THREE.Mesh(
    g,
    new THREE.MeshStandardMaterial({
      color: source.material.color,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
    }),
  );
  finish.name = "Continuous stairwell plaster";
  finish.position.set((x0 + x1) / 2, y1 / 2, finishZ);
  finish.userData = { floor: 1, kind: "stair-wall-plaster", wallId: lower.id };
  finish.receiveShadow = source.receiveShadow;
  finish.raycast = () => {}; // Finish only, not a new walk collider or room selection.
  configureHouseMaterial(finish, undefined, "plaster");
  source.parent.add(finish);
  return finish;
}

// A soft static reflection on only the staircase-facing halves of adjoining
// walls. The window light and all hardware/observed circuits stay independent.
export function applyStairWallWash(root: THREE.Object3D, spec: Spec) {
  const s = stairLayout(spec);
  const walls = new Set(["F1-W02", "F1-W09", "F1-W13", "F1-W15", "F2-W02", "F2-W11", "F2-W14"]);
  const number = (x: number) => x.toFixed(5);
  root.traverse((o) => {
    if (
      !(o instanceof THREE.Mesh) ||
      (!walls.has(o.userData.wallId) && !o.userData.stairSlabReveal) ||
      !(o.material instanceof THREE.MeshStandardMaterial)
    )
      return;
    const m = o.material,
      prior = m.onBeforeCompile,
      key = m.customProgramCacheKey();
    m.customProgramCacheKey = () => key + "-stair-reflected-fill";
    m.onBeforeCompile = (shader, renderer) => {
      prior.call(m, shader, renderer);
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vStairWorld;")
        .replace(
          "#include <project_vertex>",
          "#include <project_vertex>\nvStairWorld=(modelMatrix*vec4(transformed,1.0)).xyz;",
        );
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vStairWorld;")
        .replace(
          "#include <emissivemap_fragment>",
          `#include <emissivemap_fragment>
          vec3 swPos=vStairWorld;
          const float stairX0=${number(s.x)}, stairX1=${number(s.entryX)};
          const float stairZ0=${number(s.lowerZ)}, stairZ1=${number(s.lowerZ + s.depth)};
          bool swUpper=swPos.z>${number((s.lowerZ + s.lowerWidth + s.upperZ) / 2)};
          float swCentreZ=swUpper?${number(s.upperZ + s.upperWidth / 2)}:${number(s.lowerZ + s.lowerWidth / 2)};
          float swLevel=swUpper
            ? ${number(s.landingLevel)}+clamp((swPos.x-${number(s.turnX)})/${number(s.upperGoing)},0.0,${number(s.upperTreads)})*${number(s.rise)}
            : min(${number(s.landingLevel)},max(0.0,(stairX1-swPos.x)/${number(s.lowerGoing)})*${number(s.rise)});
          vec3 swNormal=inverseTransformDirection(normal,viewMatrix);
          vec3 swIn=normalize(vec3((stairX0+stairX1)*0.5-swPos.x,0.0,swCentreZ-swPos.z));
          float swFace=smoothstep(0.15,0.45,dot(swNormal,swIn));
          float swMask=smoothstep(stairX0-0.085,stairX0-0.004,swPos.x)*(1.0-smoothstep(stairX1-0.30,stairX1+0.12,swPos.x))*
            smoothstep(stairZ0-0.06,stairZ0-0.006,swPos.z)*(1.0-smoothstep(stairZ1+0.008,stairZ1+0.065,swPos.z));
          float swHeight=swPos.y-swLevel;
          float swGlow=smoothstep(-0.15,0.045,swHeight)*exp(-max(swHeight,0.0)*1.32);
          totalEmissiveRadiance+=vec3(1.0,0.68,0.40)*swFace*swMask*swGlow*0.105;
        `,
        );
    };
    m.needsUpdate = true;
  });
}

export function createStairFinish(spec: Spec) {
  const l = stairFinishLayout(spec),
    { s } = l;
  const march = new THREE.Group(),
    deck = new THREE.Group();
  march.name = "Stair design · both marches and landing";
  deck.name = "Stair design · upper slab edge";
  const oak = oakMaterial();
  const railOak = oak.clone(); // Same wood maps, without the LED bake made for treads.
  warmFinish(oak, true);
  const white = new THREE.MeshStandardMaterial({ color: 0xf4f1e9, roughness: 0.88 });
  warmFinish(white);
  const lens = new THREE.MeshBasicMaterial({
    color: new THREE.Color("#ffca86").multiplyScalar(1.28),
  });
  const black = new THREE.MeshStandardMaterial({
    color: 0x20201f,
    roughness: 0.83,
    metalness: 0.18,
  });
  const edge = new THREE.MeshStandardMaterial({ color: 0x739290, roughness: 0.29, metalness: 0.2 });
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0xcae5e2,
    transparent: true,
    opacity: 0.105,
    depthWrite: false,
    roughness: 0.13,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    ior: 1.48,
    specularIntensity: 0.9,
    envMapIntensity: 0.8,
  });
  const skins = [1, 2].map(() => ({ wood: new Skin(), white: new Skin(), lens: new Skin() }));
  const top = skins[0].wood;
  for (const p of l.covers) {
    const { x0, x1, y, z0, z1, face, index } = p,
      Y = y + skin;
    const point = (t: number, z: number): Point => [
      face > 0 ? THREE.MathUtils.lerp(x1, x0, t) : THREE.MathUtils.lerp(x0, x1, t),
      Y,
      z,
    ];
    const bands = [0, 0.47, 0.68, 0.85, 1];
    // On the landing only its far / turning part remains unlit; no extra fixtures.
    const light =
      index === s.lowerTreads + 1
        ? [0.062, 0.056, 0.049, 0.053, 0.069]
        : [0.052, 0.057, 0.069, 0.105, 0.152];
    for (let i = 0; i < bands.length - 1; i++)
      top.quad(
        [
          point(bands[i], z0),
          point(bands[i + 1], z0),
          point(bands[i + 1], z1),
          point(bands[i], z1),
        ],
        up,
        [light[i], light[i + 1], light[i + 1], light[i]],
        index * 0.127,
      );
  }
  for (const p of l.faces) {
    const deckEdge = p.index === s.totalRisers;
    const skinSet = skins[deckEdge ? 1 : 0];
    const Y = p.y - (deckEdge ? s.upperLevel : 0);
    const normal = litNormal(p.face);
    const faceCut = (
      batch: Skin,
      z0: number,
      z1: number,
      t0: number,
      t1: number,
      v0: number,
      v1: number,
      offset: number,
    ) => {
      const x = p.x + p.face * offset;
      batch.quad(
        [
          [x, Y + t0, z0],
          [x, Y + t0, z1],
          [x, Y + t1, z1],
          [x, Y + t1, z0],
        ],
        normal,
        [v0, v0, v1, v1],
        p.index * 0.127,
        true,
      );
    };
    faceCut(skinSet.wood, p.z0, p.z1, -lineHeight, deckEdge ? 0.0134 : skin, 0, 0, skin);
    const bands = [
      [-s.rise, 0.021],
      [-0.103, 0.052],
      [-0.071, 0.112],
      [-0.038, 0.267],
      [-lineHeight, 0.43],
    ];
    for (let i = 0; i < bands.length - 1; i++) {
      const [a, c] = bands[i],
        [b, d] = bands[i + 1];
      faceCut(skinSet.white, p.z0, p.z1, a, b, c, d, skin);
    }
    faceCut(
      skinSet.lens,
      p.z0 + 0.008,
      p.z1 - 0.008,
      -lineHeight - 0.003,
      -lineHeight - 0.0006,
      0,
      0,
      skin + 0.0006,
    );
  }
  function mesh(
    group: THREE.Group,
    g: THREE.BufferGeometry,
    m: THREE.Material,
    name: string,
    rail = false,
  ) {
    const object = new THREE.Mesh(g, m);
    object.name = name;
    object.userData = { floor: group === deck ? 2 : 1, kind: rail ? "rail" : "stair-finish" };
    group.add(object);
    return object;
  }
  for (const [i, group] of [march, deck].entries()) {
    const skinSet = skins[i];
    for (const [batch, mat, name] of [
      [skinSet.wood, oak, "Straight oak"],
      [skinSet.white, white, "White risers"],
      [skinSet.lens, lens, "Continuous LED ribbon"],
    ] as const) {
      const o = mesh(group, batch.geometry(), mat, name);
      o.receiveShadow = mat !== lens;
      // Preserve the measured walk collision surfaces and the existing ray picks.
      o.raycast = () => {};
    }
  }

  function box(group: THREE.Group, m: THREE.Material, name: string, center: Point, extents: Point) {
    const object = mesh(
      group,
      new RoundedBoxGeometry(...extents, 1, Math.min(...extents) * 0.1),
      m,
      name,
    );
    object.position.set(...center);
    object.castShadow = true;
    object.receiveShadow = true;
    return object;
  }
  function beam(
    group: THREE.Group,
    m: THREE.Material,
    name: string,
    a: Point,
    b: Point,
    h: number,
    d: number,
  ) {
    const va = new THREE.Vector3(...a),
      vb = new THREE.Vector3(...b),
      dir = vb.clone().sub(va);
    const body = box(group, m, name, va.add(vb).multiplyScalar(0.5).toArray(), [
      dir.length(),
      h,
      d,
    ]);
    if (m === railOak) {
      // The texture's long grain follows the local length of all three beams.
      const p = body.geometry.getAttribute("position");
      const n = body.geometry.getAttribute("normal");
      const uv = body.geometry.getAttribute("uv");
      for (let i = 0; i < p.count; i++) {
        const across = Math.abs(n.getY(i)) > Math.abs(n.getZ(i)) ? p.getZ(i) : p.getY(i);
        uv.setXY(i, p.getX(i) / 1.53 + 0.5, across / 0.42 + 0.5);
      }
    }
    body.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir.normalize());
    return body;
  }
  const r = l.lowerRail;
  if (r.end - r.start > 0.2) {
    beam(
      march,
      railOak,
      "Oak wall handrail",
      [r.start, r.railY(r.start), r.z - 0.057],
      [r.end, r.railY(r.end), r.z - 0.057],
      0.033,
      0.036,
    );
    for (const t of [0.09, 0.52, 0.9]) {
      const x = THREE.MathUtils.lerp(r.start, r.end, t),
        y = r.railY(x) - 0.025;
      box(march, black, "Handrail wall plate", [x, y, r.z - 0.002], [0.042, 0.059, 0.006]);
      box(march, black, "Handrail wall bracket", [x, y, r.z - 0.026], [0.02, 0.024, 0.051]);
    }
  }

  function panel(group: THREE.Group, a: Point, b: Point, c: Point, d: Point, label: string) {
    const quads = new Skin();
    const normal = new THREE.Vector3(...b)
      .sub(new THREE.Vector3(...a))
      .cross(new THREE.Vector3(...c).sub(new THREE.Vector3(...a)))
      .normalize();
    quads.quad([a, b, c, d], normal, [0, 0, 0, 0]);
    const g = mesh(group, quads.geometry(), glass, label, true);
    g.renderOrder = 3;
    g.receiveShadow = true;
    beam(group, edge, label + " polished edge", a, b, 0.01, 0.008).castShadow = false;
    beam(group, edge, label + " polished edge", a, d, 0.008, 0.008).castShadow = false;
    beam(group, edge, label + " polished edge", b, c, 0.008, 0.008).castShadow = false;
  }
  const u = l.upperRail;
  for (let i = 0; i < 3; i++) {
    const x0 = THREE.MathUtils.lerp(u.start, u.end, i / 3) + (i > 0 ? 0.003 : 0);
    const x1 = THREE.MathUtils.lerp(u.start, u.end, (i + 1) / 3) - (i < 2 ? 0.003 : 0);
    panel(
      march,
      [x0, u.low(x0), u.z],
      [x1, u.low(x1), u.z],
      [x1, u.top(x1) - 0.012, u.z],
      [x0, u.top(x0) - 0.012, u.z],
      "Upper flight glass " + (i + 1),
    );
  }
  beam(
    march,
    railOak,
    "Oak upper flight handrail",
    [u.start, u.top(u.start), u.z],
    [u.end, u.top(u.end), u.z],
    0.026,
    0.036,
  );
  const t = l.landingRail;
  panel(
    deck,
    [t.x, 0.034, t.start],
    [t.x, 0.034, t.end],
    [t.x, t.y - 0.011, t.end],
    [t.x, t.y - 0.011, t.start],
    "Upper slab glass",
  );
  beam(
    deck,
    railOak,
    "Oak upper landing handrail",
    [t.x, t.y, t.start],
    [t.x, t.y, t.end],
    0.026,
    0.036,
  );
  for (const f of [0.09, 0.9]) {
    const z = THREE.MathUtils.lerp(t.start, t.end, f);
    box(deck, black, "Landing glass shoe", [t.x, 0.038, z], [0.038, 0.052, 0.054]);
  }
  return { march, deck };
}
