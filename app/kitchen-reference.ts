import { foliage } from "./foliage";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import type house from "../lib/house.json";
import { configureHouseMaterial } from "./realistic-materials";

const ROOM = "F1-KITCHEN";
const blue = 0x5d7180;
const oak = 0xc49b70;
const cloth = 0x7d8f9c;
const quarter = Math.PI / 2;

function finish(color: number, roughness: number, metalness = 0) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}

/** Viewer-only kitchen finishes. Existing measurement, furniture anchors and openings stay put. */
export function applyKitchenReference(root: THREE.Object3D, spec: typeof house) {
  const groups = new Map<string, THREE.Group>();
  const frames: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>[] = [];
  root.traverse((object) => {
    if (
      object instanceof THREE.Group &&
      object.userData.roomId === ROOM &&
      object.userData.furnitureId === object.name
    )
      groups.set(object.name, object);
    if (
      object instanceof THREE.Mesh &&
      object.material instanceof THREE.MeshStandardMaterial &&
      object.userData.kind === "window" &&
      /^F1-WIN(?:02|04)-(?:mullion|frame)-/.test(object.name)
    )
      frames.push(object);
  });
  const lights = new THREE.Group();
  lights.name = "Kitchen task lights";
  const run = groups.get("F1-FUR-KITCHEN-RUN");
  if (!run?.parent || run.userData.kitchenReference) return lights;
  run.userData.kitchenReference = true;
  const furnitureLayer = run.parent;
  const runId = run.name;
  furnitureLayer.add(lights);

  const lacquer = new THREE.MeshPhysicalMaterial({
    color: blue,
    roughness: 0.58,
    clearcoat: 0.19,
    clearcoatRoughness: 0.36,
  });
  const edge = finish(0x4f5656, 0.32, 0.71);
  const carcass = finish(0x465b6a, 0.85);
  const wood = finish(oak, 0.56);
  const fabric = finish(cloth, 0.9);
  const warm = new THREE.MeshStandardMaterial({
    color: 0xffe6bc,
    emissive: 0xffba70,
    emissiveIntensity: 1.65,
    roughness: 0.7,
  });
  const porcelain = new THREE.MeshPhysicalMaterial({
    color: 0xdcd9cc,
    roughness: 0.43,
    clearcoat: 0.32,
    clearcoatRoughness: 0.22,
    side: THREE.DoubleSide,
  });
  const potDark = finish(0x736b55, 0.91);
  const leaf = new THREE.MeshStandardMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    roughness: 0.66,
  });
  const crown = foliage();
  const chrome = finish(0x96948f, 0.29, 0.72);
  const appliance = new THREE.MeshPhysicalMaterial({
    color: 0x1d2123,
    roughness: 0.18,
    metalness: 0.28,
    clearcoat: 0.75,
    clearcoatRoughness: 0.17,
  });

  for (const frame of frames) {
    // Limit this style to the two kitchen openings, not shared house frame materials.
    frame.material.color.setHex(0xe4ded2);
    frame.userData.baseColor = frame.material.color.clone();
  }
  let serial = 0;
  function place(
    group: THREE.Group,
    geometry: THREE.BufferGeometry,
    material: THREE.MeshStandardMaterial,
    x: number,
    y: number,
    z: number,
    grain?: "joinery" | "cloth",
  ) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = `kitchen-reference-${++serial}`;
    mesh.userData = {
      kind: "furniture",
      floor: 1,
      roomId: ROOM,
      furnitureId: group.userData.furnitureId,
      baseColor: material.color.clone(),
    };
    mesh.position.set(x, y, z);
    mesh.castShadow = material !== warm;
    mesh.receiveShadow = material !== warm;
    if (grain) configureHouseMaterial(mesh, ROOM, grain);
    group.add(mesh);
    return mesh;
  }
  function box(
    group: THREE.Group,
    material: THREE.MeshStandardMaterial,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    radius = 0,
    grain?: "joinery" | "cloth",
  ) {
    return place(
      group,
      radius
        ? new RoundedBoxGeometry(w, h, d, 2, Math.min(radius, Math.min(w, h, d) * 0.45))
        : new THREE.BoxGeometry(w, h, d),
      material,
      x,
      y,
      z,
      grain,
    );
  }
  function remove(mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>) {
    mesh.removeFromParent();
    mesh.geometry.dispose();
    mesh.material.dispose();
  }
  function repaint(mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>, c: number) {
    mesh.material.color.setHex(c);
    mesh.userData.baseColor = mesh.material.color.clone();
  }
  const shop = /^F1-FUR-(?:KITCHEN|DISHWASHER|HOB-BASE|ISLAND|FRIDGE|OVEN)/;
  for (const [id, group] of groups) {
    const [w, h, d] = group.userData.size as [number, number, number];
    const children = group.children.filter(
      (o): o is THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> =>
        o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial,
    );
    if (/DINING-CHAIR-|STOOL-/.test(id)) {
      for (const child of children) remove(child);
      // Rounded upholstered shell, tapered oak legs, and a compact stool back.
      // Chair and stool dimensions match their existing viewer footprints.
      const stool = id.includes("STOOL");
      if (stool) group.rotation.y = -quarter;
      const seatY = stool ? h - 0.05 : 0.45;
      box(group, fabric, 0, seatY, 0, w * 0.96, 0.087, d * 0.91, 0.047, "cloth");
      const back = box(
        group,
        fabric,
        0,
        stool ? h + 0.15 : 0.655,
        -d * 0.35,
        w * 0.94,
        stool ? 0.32 : 0.335,
        d * 0.19,
        0.042,
        "cloth",
      );
      back.rotation.x = 0.08;
      for (const side of [-1, 1]) {
        for (const end of [-1, 1]) {
          const foot = new THREE.Vector3(side * w * 0.414, 0.012, end * d * 0.414);
          const joint = new THREE.Vector3(side * w * 0.33, seatY, end * d * 0.32);
          const mid = foot.clone().lerp(joint, 0.5);
          const leg = place(
            group,
            new THREE.CylinderGeometry(0.021, 0.013, foot.distanceTo(joint), 12),
            wood,
            mid.x,
            mid.y,
            mid.z,
            "joinery",
          );
          leg.quaternion.setFromUnitVectors(
            new THREE.Vector3(0, 1, 0),
            joint.sub(foot).normalize(),
          );
        }
      }
      if (stool) box(group, wood, 0, 0.255, d * 0.37, w * 0.75, 0.026, 0.027, 0.003, "joinery");
    }
    if (!shop.test(id)) continue;
    for (const child of children) {
      const color = child.material.color.getHex();
      if ([0x493f36, 0x626968].includes(color) && !id.endsWith("-OVEN")) {
        remove(child);
        continue;
      }
      if (id.endsWith("-UPPER") || id.endsWith("-CORNER-SHELF")) {
        remove(child);
        continue;
      }
      if (color === 0xb68c61) repaint(child, /FRIDGE|OVEN/.test(id) ? blue : oak);
      if ([0xccc6ba, 0x665f55].includes(color)) repaint(child, 0x465b6a);
      if ([0xe4ded2, 0xf2eee4].includes(color)) repaint(child, blue);
      if (id.endsWith("-OVEN") && color === 0x35424b) {
        child.material.dispose();
        child.material = appliance;
        child.userData.baseColor = appliance.color.clone();
        const apHeight = child.position.y < 1 ? 0.48 : 0.32;
        for (const side of [-1, 1]) {
          box(
            group,
            chrome,
            side * w * 0.423,
            child.position.y,
            d / 2 + 0.026,
            0.008,
            apHeight,
            0.007,
          );
          box(
            group,
            chrome,
            0,
            child.position.y + (side * apHeight) / 2,
            d / 2 + 0.026,
            w * 0.85,
            0.007,
            0.007,
          );
        }
      }
    }
    if (id.endsWith("-DISHWASHER") && !group.userData.sharedWorktop) {
      box(group, wood, 0, h - 0.018, 0, w, 0.037, d, 0.004, "joinery");
    }
  }

  function led(group: THREE.Group, width: number, z: number) {
    box(group, warm, 0, 0.008, z, width * 0.94, 0.013, 0.017, 0.002);
    // Match the luminous strip's span. Keep the light under the cabinet.
    group.updateWorldMatrix(true, false);
    lights.updateWorldMatrix(true, false);
    const origin = group.localToWorld(new THREE.Vector3(0, -0.07, z + 0.075));
    lights.worldToLocal(origin);
    const light = new THREE.RectAreaLight(0xffd09f, 20, width * 0.94, 0.068);
    light.rotation.set(-Math.PI / 2, group.rotation.y, 0, "YXZ");
    light.position.copy(origin);
    lights.add(light);
  }

  function row(
    group: THREE.Group,
    width: number,
    height: number,
    depth: number,
    base: number,
    color: THREE.MeshStandardMaterial,
    gap = 0.007,
  ) {
    if (height < 0.035 || width < 0.08) return;
    box(group, carcass, 0, base + height / 2, -0.013, width, height - 0.006, depth - 0.027, 0.003);
    const count = Math.max(1, Math.round(width / 0.57));
    const pitch = width / count;
    for (let i = 0; i < count; i++) {
      const x = (i - (count - 1) / 2) * pitch;
      // Recessed edge pull along the underside of each upper cabinet.
      if (height > 0.24 && pitch > 0.2)
        box(
          group,
          edge,
          x,
          base + gap / 2 + 0.006,
          depth / 2 - 0.0005,
          Math.min(0.19, pitch * 0.45),
          0.012,
          0.009,
          0.002,
        );
      box(
        group,
        color,
        x,
        base + height / 2,
        depth / 2 - 0.01,
        pitch - gap,
        height - gap,
        0.019,
        0.003,
        color === wood ? "joinery" : undefined,
      );
    }
  }

  const ceiling = spec.parameters.groundHeight;
  const upper = groups.get("F1-FUR-KITCHEN-UPPER");
  if (upper) {
    const [w, , d] = upper.userData.size as [number, number, number];
    const split = 2.59 - upper.position.y;
    row(upper, w, split, d, 0, wood);
    row(upper, w, ceiling - 0.055 - upper.position.y - split, d, split, lacquer);
    led(upper, w, d * 0.33);
  }
  const corner = groups.get("F1-FUR-KITCHEN-CORNER-SHELF");
  if (corner) {
    const [w, , d] = corner.userData.size as [number, number, number];
    const base = 1.36 - corner.position.y;
    row(corner, w - 0.006, 2.59 - 1.36, Math.min(0.33, d), base, wood);
    row(
      corner,
      w - 0.006,
      ceiling - 0.055 - 2.59,
      Math.min(0.33, d),
      2.59 - corner.position.y,
      lacquer,
    );
  }
  for (const id of ["F1-FUR-FRIDGE", "F1-FUR-OVEN"]) {
    const tall = groups.get(id);
    if (!tall) continue;
    const [w, h, d] = tall.userData.size as [number, number, number];
    row(tall, w, ceiling - 0.055 - h, d, h + 0.005, lacquer);
  }

  // Fit the oak band and blue top row around the surveyed side glazing,
  // computing the aperture edges from the measured wall rather than a render.
  const wall = spec.walls.find((w) => w.openings?.some((o) => o.id === "F1-WIN04"));
  const opening = wall?.openings?.find((o) => o.id === "F1-WIN04");
  if (wall && opening && corner) {
    const front = Math.min(wall.a[0], wall.b[0]) - wall.t / 2;
    const depth = 0.335;
    const lo = wall.a[1] + opening.start;
    const hi = lo + opening.width;
    const far = corner.position.z - (corner.userData.size[0] as number) / 2 - 0.012;
    function segment(z0: number, z1: number, oakBase: number, task: boolean) {
      if (z1 - z0 < 0.08 || oakBase >= 2.59) return;
      const group = new THREE.Group();
      group.name = "Kitchen window joinery";
      group.position.set(front - depth / 2 - 0.006, oakBase, (z0 + z1) / 2);
      group.rotation.y = -quarter;
      group.userData.furnitureId = runId;
      furnitureLayer.add(group);
      row(group, z1 - z0, 2.59 - oakBase, depth, 0, wood);
      row(group, z1 - z0, ceiling - 0.055 - 2.59, depth, 2.59 - oakBase, lacquer);
      if (task) led(group, z1 - z0, depth * 0.34);
    }
    segment(0.028, lo - 0.027, 1.4, true);
    segment(lo - 0.017, hi + 0.017, opening.sill + opening.height + 0.035, false);
    segment(hi + 0.027, far, 1.4, true);
  }

  function ceramic(profile: number[][]) {
    return new THREE.LatheGeometry(
      profile.map(([r, y]) => new THREE.Vector2(r, y)),
      32,
    );
  }
  function plant(group: THREE.Group, x: number, y: number, z: number, size: number) {
    const pot = ceramic([
      [0, 0],
      [0.195, 0],
      [0.21, 0.014],
      [0.281, 0.515],
      [0.29, 0.523],
      [0.29, 0.552],
      [0.282, 0.56],
      [0.266, 0.56],
      [0.258, 0.546],
      [0.25, 0.48],
    ]);
    place(group, pot, porcelain, x, y, z).scale.setScalar(size);
    place(
      group,
      new THREE.CylinderGeometry(0.257, 0.254, 0.014, 24),
      potDark,
      x,
      y + size * 0.531,
      z,
    ).scale.setScalar(size);
    place(group, crown, leaf, x, y, z).scale.setScalar(size);
  }
  const island = groups.get("F1-FUR-ISLAND");
  if (island) {
    const y = island.userData.size[1] as number;
    place(
      island,
      new THREE.CylinderGeometry(0.15, 0.15, 0.02, 32),
      wood,
      0,
      y + 0.01,
      0,
      "joinery",
    );
    plant(island, -0.058, y + 0.02, 0, 0.21);
    place(
      island,
      ceramic([
        [0, -0.0365],
        [0.026, -0.0365],
        [0.029, -0.033],
        [0.034, 0.035],
        [0.033, 0.0365],
        [0.031, 0.0365],
        [0.026, -0.028],
        [0, -0.028],
      ]),
      porcelain,
      0.072,
      y + 0.057,
      0.04,
    );
  }
  // The reference seats face the kitchen from the living side of the island.
  // Only the two display props move; the measured source furniture stays intact.
  if (island) {
    for (const [i, id] of ["F1-FUR-STOOL-1", "F1-FUR-STOOL-2"].entries()) {
      const stool = groups.get(id);
      if (!stool) continue;
      stool.position.x = island.position.x - 0.67;
      stool.position.z = island.position.z + (i === 0 ? -0.37 : 0.37);
      stool.rotation.y = quarter;
    }
  }
  const table = groups.get("F1-FUR-DINING");
  if (table) plant(table, 0, table.userData.size[1] as number, 0, 0.26);
  const counter = groups.get("F1-FUR-KITCHEN-RETURN");
  if (counter) plant(counter, 0.61, counter.userData.size[1] as number, -0.1, 0.23);
  return lights;
}
