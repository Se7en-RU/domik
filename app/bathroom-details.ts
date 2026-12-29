import * as THREE from "three";
import { Reflector } from "three/addons/objects/Reflector.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { createPorcelainMaterial, mapPorcelainUV } from "./porcelain";
import { upperHeightAt } from "../lib/model.mjs";
import type house from "../lib/house.json";

function finish(color: number, roughness = 0.48, metalness = 0) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}

// The halo follows the tiled surface. Its falloff is local to the fitting,
// so it cannot shine through the partition into the next room.
function wash(round: boolean) {
  const n = 128,
    data = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    const u = ((i % n) + 0.5) / n,
      v = (Math.floor(i / n) + 0.5) / n;
    const dist = round ? Math.max(0, Math.hypot(u - 0.5, v - 0.5) - 0.364) * 32 : v * 6;
    const fade = round ? 1 : Math.min(1, Math.min(u, 1 - u) * 30);
    data.set([255, 255, 255, Math.round(255 * Math.exp(-dist) * fade)], i * 4);
  }
  const map = new THREE.DataTexture(data, n, n);
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  const m = new THREE.MeshBasicMaterial({
    map,
    color: 0xffbc72,
    transparent: true,
    opacity: round ? 0.88 : 1,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  m.userData.diffuser = true;
  return m;
}

export function bathroomDetails(
  root: THREE.Object3D,
  floors: THREE.Group[],
  spec: typeof house,
  camera: THREE.Camera,
) {
  const mirrors: Reflector[] = [];
  const groups: THREE.Group[] = [];
  const black = finish(0x242326, 0.34, 0.44),
    chrome = finish(0xc1c5c6, 0.2, 0.7),
    white = finish(0xf8f7f3, 0.29),
    oak = finish(0xa9825d, 0.58);
  const tile = createPorcelainMaterial("bath-wall");
  for (const item of spec.furniture.items) {
    if (!["vanity", "bath", "shower", "laundry"].includes(item.kind)) continue;
    const anchor = root.getObjectByName(item.id);
    if (!anchor) continue;
    const floor = floors[anchor.userData.floor];
    const group = new THREE.Group();
    group.name = item.id + " · отделка";
    group.userData.roomId = item.roomId;
    groups.push(group);
    floor.add(group);
    const [x, z] = item.position,
      [w, h, d] = item.size;
    const led = new THREE.MeshStandardMaterial({
      color: 0xffe6cc,
      emissive: 0xffbb70,
      emissiveIntensity: 2,
    });
    const meta = { ...anchor.userData, kind: "furniture" };
    const parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
    function add(mat: THREE.Material, geo: THREE.BufferGeometry, a: number, b: number, c: number) {
      geo.translate(a, b, c);
      const list = parts.get(mat) ?? [];
      list.push(geo);
      parts.set(mat, list);
    }
    function box(
      mat: THREE.Material,
      a: number,
      b: number,
      c: number,
      sx: number,
      sy: number,
      sz: number,
      r = 0,
    ) {
      add(
        mat,
        r ? new RoundedBoxGeometry(sx, sy, sz, 2, r) : new THREE.BoxGeometry(sx, sy, sz),
        a,
        b,
        c,
      );
    }
    function disc(
      mat: THREE.Material,
      a: number,
      b: number,
      c: number,
      r: number,
      depth: number,
      vertical = false,
    ) {
      const geo = new THREE.CylinderGeometry(r, r, depth, 48);
      if (!vertical) geo.rotateX(Math.PI / 2);
      add(mat, geo, a, b, c);
    }
    function ring(
      mat: THREE.Material,
      a: number,
      b: number,
      c: number,
      r: number,
      thickness: number,
    ) {
      add(mat, new THREE.TorusGeometry(r, thickness, 10, 72), a, b, c);
    }
    if (item.kind === "vanity") {
      const room = spec.rooms.find((r) => r.id === item.roomId)!;
      const east = item.rotation === 90;
      group.position.set(
        east ? Math.max(...room.polygon.map((p) => p[0])) : x,
        item.roomId === "F2-BATH" ? 1.5 : 1.56,
        east ? z : Math.min(...room.polygon.map((p) => p[1])),
      );
      group.rotation.y = east ? -Math.PI / 2 : 0;
      const radius = w * 0.46;
      disc(black, 0, 0, 0.033, radius, 0.026);
      ring(led, 0, 0, 0.023, radius - 0.003, 0.009);
      ring(black, 0, 0, 0.046, radius - 0.003, 0.005);
      add(wash(true), new THREE.PlaneGeometry(radius * 2.7, radius * 2.7), 0, 0, 0.008);
      const mirror = new Reflector(new THREE.CircleGeometry(radius - 0.007, 96), {
        textureWidth: 512,
        textureHeight: 512,
        multisample: 0,
        color: 0x858585,
        clipBias: 0.001,
      });
      mirror.position.z = 0.047;
      mirror.name = item.id + " · зеркало";
      mirror.userData = { ...meta };
      const reflect = mirror.onBeforeRender;
      // Only a nearby mirror in the main view can request a reflection.
      // Virtual cameras must never launch a second mirror pass.
      mirror.onBeforeRender = function (...args) {
        if (args[2] === camera && !args[1].overrideMaterial) reflect.apply(this, args);
      };
      mirrors.push(mirror);
      group.add(mirror);
    } else if (item.kind === "bath") {
      const front = z - w / 2;
      // Project the apron beyond the original shell and recess the toe kick.
      const mid = x,
        length = d + 0.004;
      box(tile, mid, 0.324, front - 0.033, length, 0.53, 0.068);
      box(white, mid, 0.595, front - 0.035, length, 0.014, 0.078, 0.004);
      box(led, mid, 0.055, front - 0.048, length - 0.024, 0.009, 0.012);
      box(tile, mid, 0.031, front - 0.005, length, 0.062, 0.012);
      add(
        wash(false),
        new THREE.PlaneGeometry(length, 0.39).rotateX(-Math.PI / 2),
        mid,
        0.015,
        front - 0.244,
      );
    } else {
      // Keep the original plan anchors and their collision footprints.
      for (const old of [...anchor.children]) {
        if (!(old instanceof THREE.Mesh)) continue;
        anchor.remove(old);
        old.geometry.dispose();
        old.material.dispose();
      }
      if (item.kind === "shower") {
        const left = x - w / 2,
          right = x + w / 2,
          front = z - d / 2,
          rear = z + d / 2;
        const glass = new THREE.MeshPhysicalMaterial({
          color: 0xadced3,
          transparent: true,
          opacity: 0.16,
          roughness: 0.08,
          metalness: 0.18,
          depthWrite: false,
          side: THREE.DoubleSide,
          forceSinglePass: true,
        });
        const top = 2.12;
        box(white, x, 0.047, z, w, 0.094, d, 0.012);
        box(black, x, 0.095, rear - 0.1, 0.52, 0.004, 0.046);
        for (const y of [0.105, top]) {
          box(black, x, y, front + 0.015, w, 0.026, 0.03);
          box(black, left + 0.014, y, z, 0.028, 0.026, d);
        }
        for (const [a, c] of [
          [left + 0.014, front + 0.015],
          [right - 0.014, front + 0.015],
          [left + 0.014, rear - 0.014],
          [left + 0.262, front + 0.015],
        ])
          box(black, a, 1.11, c, 0.024, 2.025, 0.025);
        box(glass, left + 0.014, 1.11, z, 0.008, 1.995, d - 0.045);
        box(glass, left + 0.137, 1.11, front + 0.015, 0.225, 1.995, 0.008);
        box(glass, (left + 0.28 + right - 0.03) / 2, 1.11, front + 0.015, w - 0.31, 1.995, 0.008);
        for (const y of [0.39, 1.78])
          box(black, right - 0.043, y, front + 0.015, 0.066, 0.075, 0.038, 0.004);
        for (const sign of [-1, 1]) {
          box(black, left + 0.333, 1.1, front + 0.015 + sign * 0.046, 0.018, 0.28, 0.018, 0.004);
          for (const y of [0.98, 1.22])
            box(black, left + 0.333, y, front + 0.015 + sign * 0.023, 0.018, 0.017, 0.05);
        }
        const pipe = rear - 0.044;
        for (const y of [1, 1.9]) disc(black, x, y, pipe + 0.032, 0.031, 0.083);
        disc(black, x, 1.535, pipe, 0.014, 1.08, true);
        disc(black, x, 2.067, pipe - 0.17, 0.014, 0.36);
        disc(black, x, 2.046, pipe - 0.345, 0.129, 0.024, true);
        box(black, x, 1, pipe, 0.265, 0.044, 0.061, 0.015);
        disc(black, x - 0.145, 1.435, pipe - 0.045, 0.021, 0.24, true);
        box(black, x - 0.076, 1.39, pipe - 0.024, 0.15, 0.023, 0.05);
        const hose = new THREE.CatmullRomCurve3(
          [
            [0, 1],
            [-0.04, 0.55],
            [-0.19, 0.53],
            [-0.145, 1.32],
          ].map(([dx, y]) => new THREE.Vector3(x + dx, y, pipe - 0.05)),
        );
        add(black, new THREE.TubeGeometry(hose, 28, 0.008, 8, false), 0, 0, 0);
      } else {
        const front = z - d / 2,
          divider = x + w / 2 + 0.05;
        const ceiling = upperHeightAt(divider, z, spec.parameters, "main");
        box(tile, divider, ceiling / 2, z - 0.015, 0.085, ceiling, d + 0.098);
        const dark = finish(0x161b22, 0.15, 0.32);
        const drum = finish(0x34404a, 0.11, 0.62);
        const panel = finish(0xebeae6, 0.36);
        for (const base of [0.025, 0.905]) {
          const dryer = base > 0.5,
            cy = base + 0.43;
          box(white, x, base + 0.42, z + 0.018, 0.603, 0.84, 0.603, 0.014);
          box(panel, x, base + 0.761, front + 0.036, 0.596, 0.145, 0.024, 0.004);
          box(black, x - 0.168, base + 0.76, front + 0.021, 0.213, 0.086, 0.009, 0.004);
          for (let j = 0; j < 4; j++)
            box(chrome, x - 0.24 + j * 0.043, base + 0.744, front + 0.015, 0.024, 0.004, 0.003);
          disc(chrome, x, base + 0.76, front + 0.01, 0.046, 0.039);
          disc(white, x, base + 0.76, front - 0.011, 0.038, 0.006);
          box(chrome, x + 0.174, base + 0.776, front + 0.022, 0.166, 0.012, 0.014);
          disc(black, x, cy, front + 0.017, 0.23, 0.053);
          ring(chrome, x, cy, front - 0.01, 0.22, 0.012);
          ring(black, x, cy, front - 0.019, 0.193, 0.022);
          disc(drum, x, cy, front - 0.016, 0.174, 0.008);
          ring(dark, x, cy, front - 0.023, 0.151, 0.013);
          disc(dark, x, cy, front - 0.026, 0.14, 0.006);
          if (dryer) {
            box(panel, x, base + 0.096, front + 0.036, 0.59, 0.155, 0.024);
            for (let j = 0; j < 9; j++)
              box(black, x - 0.19, base + 0.052 + j * 0.011, front + 0.022, 0.134, 0.003, 0.004);
          } else box(panel, x - 0.2, base + 0.092, front + 0.035, 0.126, 0.112, 0.02, 0.005);
        }
        box(black, x, 0.014, z, 0.577, 0.028, 0.55);
        box(oak, x, 0.885, z, 0.626, 0.039, d);
        box(oak, x, 1.785, z, 0.673, 0.045, d + 0.01);
        box(led, x, 1.758, front + 0.048, 0.595, 0.009, 0.012);
        box(oak, x, 1.997, z + 0.29, 0.66, 0.39, 0.025);
        for (let i = 0; i < 3; i++)
          box(i === 1 ? panel : white, x - 0.135, 1.84 + i * 0.069, z, 0.297, 0.068, 0.37, 0.03);
        box(oak, x, (ceiling + 2.18) / 2, z, 0.66, ceiling - 2.18, d - 0.01, 0.008);
        box(led, x, 2.174, front + 0.06, 0.601, 0.009, 0.016);
      }
    }
    for (const [material, geos] of parts) {
      const buffers = geos.map((g) => (g.index ? g.toNonIndexed() : g));
      const geo = mergeGeometries(buffers);
      const m = new THREE.Mesh(geo, material);
      m.userData = { ...meta };
      m.name =
        item.id +
        " · " +
        (material === tile ? "плитка" : material === led ? "подсветка" : "деталь");
      m.castShadow = !material.transparent && material !== led;
      m.receiveShadow = !material.transparent;
      group.add(m);
      if (material === tile) mapPorcelainUV(m, floor, "bath-wall");
      for (const g of new Set([...geos, ...buffers])) g.dispose();
    }
  }
  const center = new THREE.Vector3();
  const bounds = mirrors.map((mirror) => {
    const room = spec.rooms.find((r) => r.id === mirror.userData.roomId)!;
    return new THREE.Box2()
      .setFromPoints(room.polygon.map(([x, z]) => new THREE.Vector2(x, z)))
      .expandByScalar(0.12);
  });
  const eye = new THREE.Vector2();
  return {
    groups,
    mirrors,
    update(walk: boolean) {
      eye.set(camera.position.x, camera.position.z);
      mirrors.forEach((mirror, index) => {
        mirror.visible =
          walk &&
          bounds[index].containsPoint(eye) &&
          Math.abs(camera.position.y - mirror.getWorldPosition(center).y) < 1.9;
      });
    },
  };
}
