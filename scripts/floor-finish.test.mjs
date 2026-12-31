import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { buildSync } from "esbuild";

const require = createRequire(import.meta.url);
const THREE = require("three");
const { outputFiles } = buildSync({
  stdin: {
    contents: `
      export {createOfficeWalls,officeDesign,createOfficeReference,finishOfficeRadiator} from "./app/office-reference";
      export { fitRadiators } from "./app/house-finishes";
      export { detailLivingKitchenFurniture } from "./app/furniture-detail";
      export { applyKitchenReference } from "./app/kitchen-reference";
      export { forEachContact } from "./app/static-parts";
      export {finishStairSlabReveal} from "./app/stair-finish";
      export { installCurtainPockets } from "./app/curtain-pockets";
      export { createReferenceSurfaces } from "./app/bedroom-surfaces";
      export { createInteriorScene } from "./app/interior-scene";
      export { floorSeams } from "./app/floor-seams";
      export { roomWallFaces, pointInPolygon } from "./lib/dimensions.mjs";
      export { createFlushDoors } from "./app/flush-doors";
      export { buildHouse } from "./lib/model.mjs";
      export { default as spec } from "./lib/house.json";
    `,
    resolveDir: fileURLToPath(new URL("../", import.meta.url)),
  },
  bundle: true,
  write: false,
  platform: "node",
  packages: "external",
  format: "cjs",
});
const module = { exports: {} };
new Function("require", "module", "exports", outputFiles[0].text)(require, module, module.exports);
const { spec, buildHouse, createReferenceSurfaces, createInteriorScene, floorSeams } =
  module.exports;
const { root, floors } = buildHouse(spec);
const interior = createInteriorScene(root, floors, spec);
const finish = createReferenceSurfaces(root, spec);
const patches = floorSeams(spec);
const openings = patches.filter((p) => p.owners?.length === 2 && p.id.startsWith("F"));
const upper = floors[2].position.y;
const eps = 1e-6;
const ray = new THREE.Raycaster();
const floorRay = (x, z, floor) => {
  const hits = [];
  ray.set(new THREE.Vector3(x, (floor === 2 ? upper : 0) + 1, z), new THREE.Vector3(0, -1, 0));
  root.traverseVisible((mesh) => {
    if (mesh.userData.kind === "floor-finish" && mesh.userData.floor === floor)
      THREE.Mesh.prototype.raycast.call(mesh, ray, hits);
  });
  return [...new Map(hits.map((hit) => [hit.object.uuid, hit])).values()];
};
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const cross = (p, along, across) =>
  mix(mix(p.points[0], p.points[3], along), mix(p.points[1], p.points[2], along), across);
function apply(rooms = {}) {
  interior.apply({ version: 1, rooms });
  finish.apply((roomId, surface) => !rooms[roomId]?.[surface]);
  root.updateMatrixWorld(true);
}

test("every interior opening has one flush finish, with tile stopping at the kitchen face", () => {
  apply();
  assert.deepEqual(openings.map(({ id }) => id).sort(), [
    "F1-ARCH",
    "F1-D01",
    "F1-D02",
    "F1-D03",
    "F1-D04",
    "F2-D01",
    "F2-D02",
    "F2-D03",
    "F2-D04",
    "F2-D05",
    "F2-D06",
  ]);
  const tileRooms = ["F1-HALL", "F1-BOILER", "F1-BATH", "F2-BATH", "F2-SHOWER"];
  for (const p of openings)
    for (const u of [0.07, 0.41, 0.68, 0.91])
      for (const t of [-0.08, 0.03, 0.32, 0.68, 0.97, 1.08]) {
        const [x, z] = cross(p, u, t);
        const hits = floorRay(x, z, p.floor);
        assert.equal(hits.length, 1, `${p.id} at ${x},${z}`);
        const [hit] = hits;
        assert.ok(Math.abs(hit.point.y - ((p.floor === 2 ? upper : 0) + 0.0134)) < eps, p.id);
        const room = p.id === "F1-ARCH" && t > 0 && t < 1 ? "F1-HALL" : p.owners[Number(t > 0.5)];
        const tile = tileRooms.includes(room);
        assert.equal(
          hit.object.material.name,
          "Reference finish " + (tile ? "stone-floor" : "oak"),
          p.id,
        );
        assert.ok(hit.normal.y > 0.999999);
        assert.ok(
          Math.abs(hit.uv.x - (tile ? x / 1.2 : ((x + z) * Math.SQRT1_2) / (0.095 * 16))) < eps,
          p.id,
        );
        assert.ok(
          Math.abs(hit.uv.y - (tile ? z / 1.2 : ((z - x) * Math.SQRT1_2) / (0.095 * 16))) < eps,
          p.id,
        );
      }
  const living = floorRay(3.488, 2.5, 1);
  const kitchen = floorRay(3.492, 2.5, 1);
  assert.equal(living.length, 1);
  assert.equal(kitchen.length, 1);
  assert.ok(Math.abs(living[0].point.y - kitchen[0].point.y) < eps);
  assert.equal(living[0].object.material, kitchen[0].object.material);
});

test("a chosen bedroom floor finish meets oak at the doorway midpoint and resets without a duplicate face", () => {
  const p = openings.find(({ id }) => id === "F2-D04");
  const bedroom = root.getObjectByName("F2-BED");
  const [bedroomSide, hallSide] = p.owners[0] === bedroom.name ? [0.23, 0.77] : [0.77, 0.23];
  const finishAt = (across) => {
    const hits = floorRay(...cross(p, 0.42, across), 2);
    assert.equal(hits.length, 1);
    assert.ok(Math.abs(hits[0].point.y - (upper + 0.0134)) < eps);
    return hits[0].object.material;
  };
  apply({ "F2-BED": { floor: "#346657", furniture: [] } });
  assert.equal(finishAt(bedroomSide), bedroom.material);
  assert.equal(finishAt(bedroomSide).color.getHexString(), "346657");
  assert.notEqual(finishAt(hallSide), bedroom.material);
  apply();
  assert.equal(finishAt(bedroomSide), finishAt(hallSide));
});

test("the upper stair void and the external or garage transitions stay open or at their original level", () => {
  apply();
  const v = spec.stairVoid;
  const x = v.x + v.width;
  const z = v.z + v.depth / 2;
  assert.equal(floorRay(x - 0.01, z, 2).length, 0);
  assert.ok(Math.abs(floorRay(x + 0.02, z, 2)[0].point.y - (upper + 0.0134)) < eps);
  const external = patches.find(({ id }) => id === "F1-EXT02");
  assert.ok(Math.abs(floorRay(...cross(external, 0.5, 0.5), 1)[0].point.y - 0.01) < eps);
  const [garage] = floorRay(8.4, 8.84, 1);
  assert.equal(garage.object.material.name, "Reference finish garage-tile");
  assert.ok(Math.abs(garage.point.y - (spec.garage.floorOffset + 0.0134)) < eps);
  assert.equal(floorRay(4.12, 4.3675, 2).length, 1);
  assert.ok(Math.abs(floorRay(3.537, 5.1, 1)[0].point.y - 0.0134) < eps);
  assert.ok(!patches.some(({ id }) => id === "F2-HALLPASS"));
});

test("plaster above the bedroom doors keeps the wall material, metric UVs and paint/reset behavior", () => {
  const { root, floors } = buildHouse(spec);
  const doors = module.exports.createFlushDoors(spec, floors);
  const interior = createInteriorScene(root, floors, spec),
    finish = createReferenceSurfaces(root, spec);
  function paint(rooms = {}) {
    const design = { version: 1, rooms };
    interior.apply(design);
    doors.paint(rooms);
    finish.apply((id, surface) => !rooms[id]?.[surface]);
    root.updateMatrixWorld(true);
  }
  paint();
  let wall;
  root.traverseVisible((mesh) => {
    if (mesh.isMesh && mesh.name === "F2-BED plaster") wall = mesh.material;
  });
  assert.ok(wall?.map && wall?.normalMap);
  const paintedLayers = [];
  for (const id of ["F2-D01", "F2-D02", "F2-D04"]) {
    const frame = root.getObjectByName("FlushFrame:" + id);
    for (const body of frame.children.filter((mesh) => mesh.name.startsWith("DoorWallInfill:"))) {
      assert.ok(body.userData.doorFinishRooms.includes("F2-BED"));
      const layer = body.children[0],
        skin = layer.children[0];
      assert.equal(skin.material, wall);
      assert.equal(layer.visible, true);
      paintedLayers.push(layer);
      const positions = skin.geometry.attributes.position,
        uvs = skin.geometry.attributes.uv;
      const normal = new THREE.Vector3()
        .fromBufferAttribute(skin.geometry.attributes.normal, 0)
        .transformDirection(skin.matrixWorld);
      for (let i = 0; i < positions.count; i++) {
        const point = new THREE.Vector3()
          .fromBufferAttribute(positions, i)
          .applyMatrix4(skin.matrixWorld);
        assert.ok(Math.abs(uvs.getX(i) - (point.x * normal.z - point.z * normal.x) / 1.88) < eps);
        assert.ok(Math.abs(uvs.getY(i) - (point.y - floors[2].position.y) / 1.88) < eps);
      }
    }
  }
  paint({
    "F2-BED": { walls: "#425349", furniture: [] },
    "F2-BATH": { walls: "#ae8f85", furniture: [] },
  });
  for (const layer of paintedLayers) assert.equal(layer.visible, false);
  const panel = doors.entries.get("F2-D01").pivot.children[0];
  assert.equal(panel.material.color.getHex(), 0xf3f1ec);
  assert.equal(panel.geometry.attributes.color, undefined);
  const infill = root.getObjectByName("DoorWallInfill:F2-D01");
  const { color } = infill.geometry.attributes;
  const colors = new Set();
  for (let i = 0; i < color.count; i++)
    colors.add(new THREE.Color().fromBufferAttribute(color, i).getHexString());
  assert.ok(colors.has("425349") && colors.has("ae8f85"));
  paint();
  for (const layer of paintedLayers) assert.equal(layer.visible, true);
  finish.dispose();
});

test("jambs and upper infill meet structural faces on one plane at ten doors, on both sides", () => {
  const { root, floors } = buildHouse(spec),
    doors = module.exports.createFlushDoors(spec, floors);
  root.updateMatrixWorld(true);
  for (const w of spec.walls)
    for (const o of w.openings ?? []) {
      const entry = doors.entries.get(o.id);
      if (!entry) continue;
      const d = entry.d,
        frame = root.getObjectByName("FlushFrame:" + d.id);
      const wall = floors[w.floor].children.filter((mesh) => mesh.userData.wallId === w.id);
      const inline = frame.children.filter((mesh) => mesh.userData.kind === "flush-frame");
      const elevations = [o.height / 2, ...(d.header > 0.001 ? [o.height - d.header / 2] : [])];
      for (const side of [1, -1])
        for (const end of [1, -1])
          for (const height of elevations) {
            for (const inset of [-0.001, 0.001]) {
              const tangent = (o.width / 2 + inset) * end;
              const x = d.cx + tangent * d.ux + 0.75 * side * d.nx;
              const z = d.cz + tangent * d.uz + 0.75 * side * d.nz;
              const y = floors[w.floor].position.y + o.sill + height;
              const direction = new THREE.Vector3(-side * d.nx, 0, -side * d.nz);
              const ray = new THREE.Raycaster(new THREE.Vector3(x, y, z), direction, 0, 1.3);
              const hit = ray.intersectObjects([...wall, ...inline], false)[0];
              assert.ok(hit, `${d.id}/${side}/${end}/${height}/${inset}`);
              assert.ok(Math.abs(hit.distance - (0.75 - w.t / 2)) < eps, d.id);
              assert.ok(
                hit.normal.transformDirection(hit.object.matrixWorld).dot(direction) < -0.99999,
                d.id,
              );
            }
          }
    }
});

test("wet rooms and boiler use metric grout on interior wall faces, never filling openings", () => {
  apply();
  const wallMeshes = [];
  root.traverseVisible((o) => {
    if (o.isMesh && /Reference finish (bath-wall|boiler-wall)/.test(o.material.name))
      wallMeshes.push(o);
  });
  const m = new THREE.Vector3(),
    n = new THREE.Vector3();
  const wet = ["F1-BATH", "F2-BATH", "F2-SHOWER", "F1-BOILER"];
  for (const id of wet) {
    const room = spec.rooms.find((r) => r.id === id);
    const matches = wallMeshes.filter((o) => o.userData.roomId === id);
    assert.ok(matches.length >= 4, id);
    const size = id === "F1-BOILER" ? [0.4, 0.4] : [0.6, 0.3];
    for (const o of matches) {
      const p = o.geometry.getAttribute("position"),
        normals = o.geometry.getAttribute("normal"),
        uv = o.geometry.getAttribute("uv");
      // Main wall meshes are in floor coordinates, clipped to measured vertical faces.
      if (o.userData.kind !== "wall") continue;
      for (let j = 0; j < p.count; j++) {
        m.fromBufferAttribute(p, j);
        n.fromBufferAttribute(normals, j);
        const horizontal = Math.abs(n.x) > Math.abs(n.z) ? m.z : m.x;
        assert.ok(Math.abs(uv.getX(j) * 2 * size[0] - horizontal) < 1e-5, id);
        assert.ok(Math.abs(uv.getY(j) * 2 * size[1] - m.y) < 1e-5, id);
      }
    }
    const faces = module.exports.roomWallFaces(spec).filter((f) => f.roomId === id);
    for (const f of faces) {
      const vx = (f.b[0] - f.a[0]) / f.length,
        vz = (f.b[1] - f.a[1]) / f.length;
      const sample = (along, height) => {
        const localBase = room.floor === 2 ? upper : 0;
        ray.set(
          new THREE.Vector3(
            f.a[0] + vx * along + f.normal[0] * 0.15,
            localBase + height,
            f.a[1] + vz * along + f.normal[1] * 0.15,
          ),
          new THREE.Vector3(-f.normal[0], 0, -f.normal[1]),
        );
        const hits = [];
        for (const o of matches) THREE.Mesh.prototype.raycast.call(o, ray, hits);
        return hits.filter((h) => h.distance < 0.17);
      };
      for (const u of [0.15, 0.45, 0.75]) {
        const along = u * f.length,
          y = 0.82,
          opening = f.openings.some(
            (op) =>
              op.start < along &&
              along < op.start + op.width &&
              op.sill < y &&
              y < op.sill + op.height,
          );
        assert.equal(sample(along, y).length > 0, !opening, f.id);
      }
    }
  }
  assert.equal(
    wallMeshes.some((o) => !wet.includes(o.userData.roomId)),
    false,
  );
});

test("office desk reaches both returns and the window, with the heater behind the grille", () => {
  const { officeDesign, createOfficeReference, finishOfficeRadiator } = module.exports;
  const design = officeDesign(spec);
  const scene = buildHouse(design).root;
  const poster = new THREE.Texture();
  const { furniture } = createOfficeReference(design, poster);
  finishOfficeRadiator(scene);
  scene.updateMatrixWorld(true);
  furniture.updateMatrixWorld(true);
  const bounds = (o) => new THREE.Box3().setFromObject(o);
  const top = furniture.getObjectByName("Кабинет · столешница-подоконник");
  const grille = bounds(furniture.getObjectByName("Кабинет · экран радиатора"));
  const radiator = bounds(scene.getObjectByName("F1-RAD04"));
  for (const part of [bounds(top), grille]) {
    assert.ok(Math.abs(part.min.x - 0.59) < eps && Math.abs(part.max.x - 3.075) < eps);
  }
  assert.ok(grille.max.z < radiator.min.z && radiator.max.z < 10.035);
  assert.ok(grille.min.y < radiator.min.y && grille.max.y > radiator.max.y);
  for (const z of [9.42, 10.03, 10.04, 10.28]) {
    const ray = new THREE.Raycaster(new THREE.Vector3(2, 1.2, z), new THREE.Vector3(0, -1, 0));
    assert.ok(Math.abs(ray.intersectObject(top)[0].point.y - 0.86) < eps);
  }
  const upper = scene.getObjectByName("EL-F1-OFF-DESK-TOP");
  assert.equal(upper.userData.modules.length, 2);
  assert.ok(bounds(upper).min.y > bounds(top).max.y && bounds(upper).max.x < 1.08);
  const print = furniture.getObjectByName("Кабинет · Тренируйся!");
  assert.equal(print.material.map, poster);
  assert.ok(print.geometry.attributes.normal.getX(0) < -0.99);
});

test("office spots centre on the clear span and worktop meets the fixed panel beyond the glass", () => {
  const { furniture, ceilingLights, finishes } = module.exports.createOfficeReference(
    spec,
    new THREE.Texture(),
  );
  const spots = ceilingLights.children.filter((o) => o.isSpotLight);
  assert.equal(spots.length, 6);
  const centres = new Set(
    spots.map(({ position: p }) => [p.x, p.z].map((x) => x.toFixed(4)).join("/")),
  );
  for (const x of [1.4325, 2.2325])
    for (const z of [7.3725, 8.4875, 9.6025])
      assert.ok(centres.has(x.toFixed(4) + "/" + z.toFixed(4)));
  const bounds = (mesh) => new THREE.Box3().setFromObject(mesh);
  const panel = bounds(furniture.getObjectByName("Кабинет · глухая секция у стола"));
  const desk = bounds(furniture.getObjectByName("Кабинет · столешница-подоконник"));
  assert.ok(Math.abs(panel.max.x - desk.min.x) < eps && panel.min.z < desk.min.z - 0.05);
  const doors = furniture.children.filter((m) => m.material.transparent && bounds(m).max.x < 0.6);
  assert.equal(doors.length, 5);
  assert.ok(doors.every((m) => bounds(m).max.z < panel.min.z));
  const blinds = finishes.getObjectByName("Кабинет · чёрные жалюзи");
  assert.equal(blinds.material.color.getHex(), 0x17181a);
});

test("office paint covers both ends of each wall, leaving the door and window clear", () => {
  const { walls, paint } = module.exports.createOfficeWalls(spec);
  const sample = (x, y, z, dx, dy, dz) => {
    const probe = new THREE.Raycaster(
      new THREE.Vector3(x, y, z),
      new THREE.Vector3(dx, dy, dz),
      0,
      0.15,
    );
    return probe.intersectObjects(walls)[0]?.object.material.color.getHexString();
  };
  for (const face of module.exports.roomWallFaces(spec).filter((f) => f.roomId === "F1-OFFICE")) {
    const [nx, nz] = face.normal;
    for (let d = 0.015; d < face.length; d += 0.03) {
      for (const y of [0.15, 1.5, 2.25, 2.95]) {
        const opening = face.openings.some(
          (o) => d > o.start && d < o.start + o.width && y > o.sill && y < o.sill + o.height,
        );
        const hit = sample(
          face.a[0] + nz * d + nx * 0.01,
          y,
          face.a[1] - nx * d + nz * 0.01,
          -nx,
          0,
          -nz,
        );
        assert.equal(
          hit,
          opening ? undefined : face.number === 1 ? "29354a" : "888785",
          face.id + " " + d + " " + y,
        );
      }
    }
  }
  assert.equal(sample(1.15, 1.5, 10.15, -1, 0, 0), "888785");
  assert.equal(sample(2.8, 1.5, 10.15, 1, 0, 0), "888785");
  assert.equal(sample(2, 2.55, 10.15, 0, 1, 0), "888785");
  assert.equal(sample(2, 0.9, 10.15, 0, -1, 0), "888785");
  paint("#456789");
  assert.equal(sample(1, 1, 7, 0, 0, -1), "456789");
  paint();
  assert.equal(sample(1, 1, 7, 0, 0, -1), "29354a");
});

test("Curtain tracks reach the radiators downstairs and cover three complete walls upstairs", () => {
  const { root, floors } = buildHouse(spec);
  const lights = module.exports.installCurtainPockets(spec, floors);
  assert.deepEqual(lights.map((g) => g.userData.roomId).sort(), ["F2-BED", "F2-CHILD", "F2-ROOM"]);
  for (const strip of lights) {
    assert.ok(strip.children.some((m) => m.isMesh && m.material.emissiveIntensity > 0));
    assert.equal(
      strip.children.filter((m) => m.isRectAreaLight).length,
      strip.children.filter((m) => m.isMesh).length,
    );
  }
  root.updateMatrixWorld(true);
  const surfaces = floors
    .slice(1)
    .flatMap((f) => f.children)
    .filter((m) => m.name === "F2-SLAB" || ["ceiling", "curtain-pocket"].includes(m.userData.kind));
  const pairs = floors
    .slice(1)
    .flatMap((f) => f.children)
    .filter((m) => m.userData.kind === "curtain");
  assert.deepEqual(pairs.map((m) => m.userData.roomId).sort(), [
    "F1-KITCHEN",
    "F1-LIVING",
    "F1-LIVING",
    "F2-BATH",
    "F2-CHILD",
    "F2-ROOM",
  ]);
  for (const pair of pairs) {
    if (pair.userData.roomId === "F2-BATH") {
      assert.ok(pair.isInstancedMesh && pair.count > 40);
      const bounds = new THREE.Box3().setFromObject(pair);
      assert.ok(bounds.min.x > 6.82 && bounds.max.x < 7.695);
      assert.ok(
        bounds.min.y >= floors[2].position.y + 0.84 && bounds.max.y < floors[2].position.y + 2.51,
      );
      continue;
    }
    const pos = pair.geometry.attributes.position;
    const panelWidth = (offset) => {
      const box = new THREE.Box3();
      for (let i = offset; i < offset + pos.count / 2; i++)
        box.expandByPoint(new THREE.Vector3().fromBufferAttribute(pos, i));
      const size = box.getSize(new THREE.Vector3());
      return Math.max(size.x, size.z);
    };
    assert.ok(Math.abs(panelWidth(0) - panelWidth(pos.count / 2)) < 0.00001, pair.name);
    pair.geometry.computeBoundingBox();
    const { min, max } = pair.geometry.boundingBox;
    assert.ok(min.y > 0 && max.y > 2);
    if (pair.userData.roomId === "F1-KITCHEN") assert.ok(max.x < 8.1);
    if (pair.userData.floor === 2)
      assert.ok(min.x < 0.01 && max.x > (pair.userData.roomId === "F2-ROOM" ? 5.1 : 3.22));
  }
  const pockets = surfaces.filter((m) => m.userData.kind === "curtain-pocket");
  assert.deepEqual(pockets.map((m) => m.userData.roomId).sort(), [
    "F1-KITCHEN",
    "F1-LIVING",
    "F1-LIVING",
    "F2-BED",
    "F2-CHILD",
    "F2-ROOM",
  ]);
  for (const face of module.exports.roomWallFaces(spec)) {
    const windows = face.openings.filter((o) => o.kind === "window");
    if (!windows.length || !pockets.some((m) => m.userData.roomId === face.roomId)) continue;
    const [nx, nz] = face.normal;
    for (let s = 0.031; s < face.length; s += 0.06) {
      const expected =
        face.floor === 2 ||
        windows.some((o) => {
          if (o.id === "F1-WIN01") return s > 0.09;
          if (o.id === "F1-WIN02") return s > 1.625 && s < 4.595;
          // The long perpendicular track also crosses this ray near the corner.
          if (o.id === "F1-WIN03") return (s > 0.175 && s < 1.885) || (s > 3.917 && s < 4.033);
          return false;
        });
      const origin = new THREE.Vector3(
        face.a[0] + nz * s + nx * 0.18,
        floors[face.floor].position.y + 1,
        face.a[1] - nx * s + nz * 0.18,
      );
      const [hit] = new THREE.Raycaster(origin, new THREE.Vector3(0, 1, 0)).intersectObjects(
        surfaces,
        false,
      );
      assert.equal(
        hit?.object.userData.kind,
        expected ? "curtain-pocket" : "ceiling",
        face.roomId + " at " + s,
      );
    }
  }
});

test("recessed curtain tracks do not restore the concrete faces behind stair plaster", () => {
  const { root, floors } = buildHouse(spec);
  const reveal = module.exports.finishStairSlabReveal(root, spec);
  module.exports.installCurtainPockets(spec, floors);
  root.updateMatrixWorld(true);
  const { x, z, width, depth } = spec.stairVoid;
  const ray = new THREE.Raycaster(
    new THREE.Vector3(
      x + width / 2,
      floors[2].position.y - spec.parameters.slabThickness / 2,
      z + depth * 0.42,
    ),
    new THREE.Vector3(-1, 0, 0),
    0,
    width / 2 + 0.01,
  );
  const hits = ray.intersectObjects([reveal, root.getObjectByName("F2-SLAB")], false);
  assert.deepEqual(
    hits.map((h) => h.object.name),
    [reveal.name],
  );
});

test("countertop is continuous across the dishwasher, cooktop and corner but open at the sink", () => {
  const { root } = buildHouse(spec);
  module.exports.detailLivingKitchenFurniture(root);
  module.exports.applyKitchenReference(root, spec);
  root.updateMatrixWorld(true);
  const run = root.getObjectByName("F1-FUR-KITCHEN-RUN");
  const slab = run.children.find((m) => m.geometry?.type === "ExtrudeGeometry");
  assert.ok(slab?.userData.concave);
  const hit = (x, z) =>
    new THREE.Raycaster(new THREE.Vector3(x, 1, z), new THREE.Vector3(0, -1, 0)).intersectObject(
      slab,
    )[0];
  assert.equal(hit(8.41, 2.05), undefined);
  assert.equal(hit(7.5, 2.5), undefined);
  for (const [x, z] of [
    [8.39, 1],
    [8.39, 2.66],
    [8.39, 3.26],
    [8.4, 3.85],
    [7, 3.85],
  ]) {
    assert.ok(Math.abs(hit(x, z).point.y - 0.89) < 1e-5);
  }
  const hob = root.getObjectByName("F1-FUR-HOB");
  assert.equal(hob.children.length, 2);
  assert.ok(hob.children.some((m) => m.material.map?.generateMipmaps));
});

test("office shelf light follows the cabinet and separate shelves leave open space", () => {
  const { furniture } = module.exports.createOfficeReference(spec, new THREE.Texture());
  furniture.updateMatrixWorld(true);
  const lit = furniture.children.filter((m) => m.material.lightMap);
  assert.ok(lit.length > 1);
  assert.equal(new Set(lit.map((m) => m.material.lightMap)).size, 1);
  let shelves = 0;
  for (const mesh of lit) {
    const attrs = mesh.geometry.attributes;
    assert.equal(attrs.uv1.count, attrs.position.count);
    assert.equal(mesh.material.lightMap.channel, 1);
    module.exports.forEachContact(mesh, (b) => {
      const size = b.getSize(new THREE.Vector3());
      if (b.min.y > 0.7 && size.x > 0.4 && size.z > 0.25 && size.y < 0.03) shelves++;
    });
  }
  assert.equal(shelves, 25);
});

test("Radiator backs follow the finished walls without changing height or window alignment", () => {
  const { root } = buildHouse(spec);
  const { fitRadiators, finishOfficeRadiator, roomWallFaces } = module.exports;
  finishOfficeRadiator(root);
  const faces = roomWallFaces(spec);
  const items = spec.furniture.items.filter((item) => item.kind.startsWith("radiator-"));
  const heights = items.map((item) => root.getObjectByName(item.id).position.y);
  fitRadiators(root, spec);
  fitRadiators(root, spec);
  root.updateMatrixWorld(true);
  for (const [i, item] of items.entries()) {
    const radiator = root.getObjectByName(item.id);
    const box = new THREE.Box3().setFromObject(radiator, true);
    const front = radiator.getWorldDirection(new THREE.Vector3());
    const [x, z] = item.position;
    assert.equal(radiator.position.y, heights[i]);
    assert.ok(
      faces.some(({ roomId, a, normal: [nx, nz] }) => {
        if (roomId !== item.roomId || nx * front.x + nz * front.z < 0.999) return false;
        const back = (nx > 0 ? box.min.x : box.max.x) * nx + (nz > 0 ? box.min.z : box.max.z) * nz;
        const gap = back - nx * a[0] - nz * a[1];
        const shift = (radiator.position.x - x) * nz - (radiator.position.z - z) * nx;
        return gap > 0 && gap <= 0.0021 && Math.abs(shift) < eps;
      }),
      item.id,
    );
  }
});
