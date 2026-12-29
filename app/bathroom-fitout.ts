import * as THREE from "three";
import { upperHeightAt } from "../lib/model.mjs";
import type house from "../lib/house.json";
import { createPorcelainMaterial, mapPorcelainUV } from "./porcelain";

const roomId = "F2-BATH";
// Design overrides are applied before batching, leaving the measured electrical
// ledger and source model intact for export.
export function bathDesign(spec: typeof house) {
  return {
    ...spec,
    furniture: {
      ...spec.furniture,
      items: spec.furniture.items.map((item) =>
        item.id === "F2-FUR-BATH-TOWEL-WARMER" ? { ...item, elevation: 0.45 } : item,
      ),
    },
    electrical: {
      ...spec.electrical,
      items: spec.electrical.items.filter(
        (item) => item.id !== "EL-F2-BATH-01" && item.id !== "EL-F2-BATH-02",
      ),
    },
  };
}
export function fitUpstairsBath(floor: THREE.Object3D, spec: typeof house) {
  const group = new THREE.Group(),
    lights = new THREE.Group();
  group.name = "Ванная · ниши и трек";
  floor.add(group);
  group.add(lights);
  const tub = spec.furniture.items.find((i) => i.id === "F2-FUR-BATH-TUB")!;
  const vanity = spec.furniture.items.find((i) => i.id === "F2-FUR-BATH-VANITY")!;
  const room = spec.rooms.find((r) => r.id === roomId)!;
  const wall = Math.max(...room.polygon.map((p) => p[0]));
  const rear = Math.max(...room.polygon.map((p) => p[1]));
  const front = tub.position[0] + tub.size[2] / 2;
  const z = tub.position[1],
    width = tub.size[0],
    depth = wall - front;
  const ceiling = (x: number) => upperHeightAt(x, z, spec.parameters);
  const tile = createPorcelainMaterial("bath-wall"),
    wash = createPorcelainMaterial("bath-wall");
  const metal = new THREE.MeshStandardMaterial({
    color: 0xc2c6c7,
    metalness: 0.59,
    roughness: 0.23,
  });
  const black = new THREE.MeshStandardMaterial({
    color: 0x292827,
    metalness: 0.42,
    roughness: 0.39,
  });
  const led = new THREE.MeshStandardMaterial({
    color: 0xffe6c6,
    emissive: 0xffcf94,
    emissiveIntensity: 2,
  });
  const up = new THREE.Vector3(0, 1, 0);
  function put(
    name: string,
    geo: THREE.BufferGeometry,
    mat: THREE.MeshStandardMaterial,
    x: number,
    y: number,
    z: number,
    track = false,
  ) {
    const m = new THREE.Mesh(geo, mat);
    m.name = "F2-BATH:" + name;
    m.position.set(x, y, z);
    m.userData = { floor: 2, roomId, kind: track ? "bath-track" : "bathroom-installation" };
    m.castShadow = mat !== led;
    m.receiveShadow = true;
    group.add(m);
    return m;
  }
  function slab(
    name: string,
    x: number,
    y: number,
    center: number,
    w: number,
    h: number,
    d: number,
    roof = false,
    lit = false,
  ) {
    const geo = new THREE.BoxGeometry(w, h, d);
    if (roof) {
      const ps = geo.attributes.position;
      for (let i = 0; i < ps.count; i++)
        if (ps.getY(i) > 0) ps.setY(i, ceiling(x + ps.getX(i)) - y);
      geo.computeVertexNormals();
    }
    const mesh = put(name, geo, lit ? wash : tile, x, y, center);
    if (lit) geo.setAttribute("uv1", geo.attributes.uv.clone());
    mapPorcelainUV(mesh, floor, "bath-wall");
  }
  // The tub runs under the window. Only fill the measured gap at its east end.
  const x = front + depth / 2,
    bottom = tub.size[1] + 0.117,
    pitch = 0.374,
    opening = 0.304;
  const inner = width - 0.144;
  slab("plinth", x, bottom / 2, z, depth, bottom, width);
  const top = bottom + 2 * pitch + opening;
  // The side returns stop under the cap, leaving three open recesses.
  for (const s of [-1, 1])
    slab(
      "side" + s,
      x,
      (top + bottom) / 2,
      z + (s * (width - 0.072)) / 2,
      depth,
      top - bottom,
      0.072,
    );
  const cap = ceiling(wall) - top;
  slab("cap", x, top + cap / 2, z, depth, cap, width, true);
  // One shared irradiance profile for all three LED strips, no per-shelf lights.
  const pixels = new Uint8Array(64 * 4);
  for (let i = 0; i < 64; i++) {
    const v = Math.round(255 * Math.exp(-3.2 * (1 - i / 63)));
    pixels.set([v, Math.round(v * 0.69), Math.round(v * 0.4), 255], i * 4);
  }
  wash.lightMap = new THREE.DataTexture(pixels, 1, 64);
  wash.lightMap.magFilter = THREE.LinearFilter;
  wash.lightMap.channel = 1;
  wash.lightMap.needsUpdate = true;
  wash.lightMapIntensity = 7;
  for (let i = 0; i < 3; i++) {
    const y = bottom + pitch * i;
    slab("recess" + i, wall - 0.013, y + opening / 2, z, 0.026, opening, inner, false, true);
    if (i < 2) slab("shelf" + i, x, y + (opening + pitch) / 2, z, depth, pitch - opening, inner);
    put(
      "strip" + i,
      new THREE.BoxGeometry(0.012, 0.005, inner - 0.032),
      led,
      front + 0.046,
      y + opening - 0.003,
      z,
    );
  }
  const tapX = front - 0.32,
    tapY = tub.size[1] + 0.205;
  function cylinder(
    name: string,
    mat: THREE.MeshStandardMaterial,
    r: number,
    a: THREE.Vector3,
    b: THREE.Vector3,
    track = false,
  ) {
    const axis = b.clone().sub(a);
    const mid = a.clone().lerp(b, 0.5);
    const m = put(
      name,
      new THREE.CylinderGeometry(r, r, axis.length(), 28),
      mat,
      mid.x,
      mid.y,
      mid.z,
      track,
    );
    m.quaternion.setFromUnitVectors(up, axis.normalize());
  }
  const at = (x: number, d: number, y = tapY) => new THREE.Vector3(x, y, rear - d);
  for (const px of [tapX, tapX + 0.145])
    cylinder("escutcheon", metal, 0.042, at(px, 0), at(px, 0.009));
  cylinder("mixer", metal, 0.027, at(tapX + 0.145, 0.009), at(tapX + 0.145, 0.066));
  cylinder("lever", metal, 0.006, at(tapX + 0.145, 0.055), at(tapX + 0.145, 0.055, tapY + 0.089));
  const path = new THREE.CatmullRomCurve3([
    at(tapX, 0.008),
    at(tapX, 0.17),
    at(tapX, 0.21),
    at(tapX, 0.237, tapY - 0.013),
    at(tapX, 0.24, tapY - 0.051),
  ]);
  put("spout", new THREE.TubeGeometry(path, 24, 0.014, 16), metal, 0, 0, 0);
  cylinder("aerator", black, 0.011, at(tapX, 0.24, tapY - 0.052), at(tapX, 0.24, tapY - 0.055));

  // Put the rail on the flat strip between the partition and the roof break.
  const p = spec.parameters;
  const fold =
    p.upperMainWidth -
    ((p.upperHeight - p.rightKneeHeight) * p.rightSlopeRun) /
      (p.technicalUpperHeight - p.rightKneeHeight);
  const partition = Math.min(...room.polygon.map((pt) => pt[0]));
  const railX = fold - (fold - partition) * 0.28;
  // Clear the full-height WC enclosure by 6 cm.
  const start = Math.min(...room.polygon.map((pt) => pt[1])) + 0.24,
    end = rear - 0.08;
  const railY = p.upperHeight - 0.019;
  put(
    "rail",
    new THREE.BoxGeometry(0.045, 0.038, end - start),
    black,
    railX,
    railY,
    (start + end) / 2,
    true,
  );
  for (const s of [-1, 0, 1]) {
    const mount = new THREE.Vector3(railX, railY, vanity.position[1] + s * 0.69);
    const head = mount.clone().addScaledVector(up, -0.096);
    const target = new THREE.Vector3(
      vanity.position[0],
      vanity.size[1],
      vanity.position[1] + s * 0.25,
    );
    const dir = target.clone().sub(head).normalize();
    const lens = head.clone().addScaledVector(dir, 0.124);
    cylinder("stem", black, 0.013, mount, head, true);
    cylinder("spot", black, 0.041, head, lens, true);
    cylinder("lens", led, 0.034, lens, lens.clone().addScaledVector(dir, 0.002), true);
    const spot = new THREE.SpotLight(0xffe4c4, 6.8, 3.55, 0.32, 0.76, 2);
    spot.position.copy(lens);
    spot.target.position.copy(target);
    lights.add(spot, spot.target);
  }
  return { group, lights };
}
