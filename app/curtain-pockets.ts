import * as THREE from "three";
import { roomWallFaces } from "../lib/dimensions.mjs";
import { upperHeightAt } from "../lib/model.mjs";
import type model from "../lib/house.json";
import { clipAxis } from "./bedroom-surfaces";

export const pocketRise = 0.065;
export const upperRails = [0.122, 0.18] as const;
type V = THREE.Vector3;
type Cut = { lo: V; hi: V; room: string };

// Both the ceiling finish and the slab have a visible underside in the viewer.
// Recess only their lower triangles, preserving the walking surface and stair void.
function recess(mesh: THREE.Mesh, cuts: Cut[], bottom: number) {
  // The stair reveal has already been split off via the slab index.
  // Iterating raw positions here would bring the concrete faces back.
  const {
    index,
    attributes: { position: pos },
  } = mesh.geometry;
  const out: number[] = [];
  function emit(poly: V[], lift = 0) {
    for (let j = 2; j < poly.length; j++)
      for (const p of [poly[0], poly[j - 1], poly[j]]) out.push(p.x, p.y + lift, p.z);
  }
  for (let i = 0; i < (index?.count ?? pos.count); i += 3) {
    const tri = [i, i + 1, i + 2].map((j) =>
      new THREE.Vector3().fromBufferAttribute(pos, index ? index.getX(j) : j),
    );
    if (tri.some((p) => Math.abs(p.y - bottom) > 0.0001)) {
      emit(tri);
      continue;
    }
    let pieces = [tri];
    for (const { lo, hi } of cuts) {
      const next: V[][] = [];
      for (let piece of pieces) {
        if (
          (["x", "z"] as const).some(
            (axis) =>
              piece.every((v) => v[axis] <= lo[axis]) || piece.every((v) => v[axis] >= hi[axis]),
          )
        ) {
          next.push(piece);
          continue;
        }
        for (const axis of ["x", "z"] as const) {
          for (const lower of [true, false]) {
            const edge = (lower ? lo : hi)[axis];
            const outside = clipAxis(piece, axis, edge, !lower);
            if (outside.length >= 3) next.push(outside);
            piece = clipAxis(piece, axis, edge, lower);
          }
        }
        emit(piece, 0.04);
      }
      pieces = next;
    }
    for (const p of pieces) emit(p);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(out, 3));
  geo.computeVertexNormals();
  mesh.geometry.dispose();
  mesh.geometry = geo;
}

export function installCurtainPockets(
  spec: typeof model,
  floors: THREE.Group[],
  map: THREE.Texture | null = null,
) {
  const linen = new THREE.MeshStandardMaterial({
    map,
    color: 0xfffdf8,
    side: THREE.DoubleSide,
    roughness: 1,
    vertexColors: true,
  });
  const depth = 0.21;
  const lighting: THREE.Object3D[] = [];
  const cuts: Cut[] = [];
  const p = spec.parameters;
  for (const face of roomWallFaces(spec)) {
    const windows = face.openings.filter((o) => o.kind === "window" && o.id !== "F1-WIN04");
    if (!windows.length) continue;
    if (face.roomId === "F2-BATH") {
      const o = windows[0];
      addBathBlind(
        floors[2],
        face.a[0] - o.start - o.width / 2,
        face.a[1],
        o.width,
        o.sill,
        o.height,
      );
      continue;
    }
    const upper = face.floor === 2;
    const rooms = upper ? ["F2-CHILD", "F2-BED", "F2-ROOM"] : ["F1-LIVING", "F1-KITCHEN"];
    if (!rooms.includes(face.roomId)) continue;
    const [nx, nz] = face.normal;

    const origin = new THREE.Vector3(face.a[0], 0, face.a[1]);
    const point = (s: number, d: number, h: number) => {
      const v = origin.clone().add(new THREE.Vector3(nz * s + nx * d, 0, -nx * s + nz * d));
      v.y =
        h +
        (upper
          ? upperHeightAt(v.x, v.z, p, face.roomId === "F2-ROOM" ? "south" : "main")
          : p.groundHeight);
      return v;
    };
    const positions: number[] = [],
      colors: number[] = [];
    function quad(a: V, b: V, c: V, d: V, tint: number) {
      const color = new THREE.Color(tint);
      for (const v of [a, b, c, a, c, d]) {
        positions.push(v.x, v.y, v.z);
        colors.push(color.r, color.g, color.b);
      }
    }
    const spans: [number, number][] = [];
    if (upper) {
      // Each roof panel already ends at a pitch change. Shorten it at the
      // window wall, then continue its exact slope inside the pocket.
      for (const mesh of floors[2].children) {
        if (
          !(mesh instanceof THREE.Mesh) ||
          mesh.userData.kind !== "ceiling" ||
          mesh.userData.roomId !== face.roomId
        )
          continue;
        const pos = mesh.geometry.attributes.position;
        const edges: number[] = [];
        for (let i = 0; i < pos.count; i++) {
          if (Math.abs(pos.getZ(i) - face.a[1]) > 0.0001) continue;
          edges.push((pos.getX(i) - face.a[0]) * nz);
          pos.setZ(i, face.a[1] + nz * depth);
        }
        if (!edges.length) continue;
        mesh.geometry.computeBoundingBox();
        mesh.geometry.computeBoundingSphere();
        spans.push([Math.min(...edges), Math.max(...edges)]);
      }
    } else {
      for (const o of windows) {
        // Project the far edge of the adjacent radiator onto this wall.
        const heater = spec.furniture.items.find(
          (i) =>
            i.id === (nx ? "F1-RAD03" : face.roomId === "F1-KITCHEN" ? "F1-RAD02" : "F1-RAD01"),
        );
        const start = heater
          ? Math.max(
              0,
              (heater.position[0] - face.a[0]) * nz -
                (heater.position[1] - face.a[1]) * nx -
                heater.size[0] / 2,
            )
          : o.start;
        // Leave the kitchen cabinets and the TV clear.
        const end = Math.min(
          face.length,
          o.start + o.width + (nx ? 0.15 : face.roomId === "F1-KITCHEN" ? 0.05 : 0.41),
        );
        spans.push([start, end]);
        const a = point(start, 0.122, 0),
          b = point(end, 0.238, 0);
        cuts.push({ room: face.roomId, lo: a.clone().min(b), hi: a.clone().max(b) });
      }
    }
    for (const [a, b] of spans) {
      const A = (d: number, h: number) => point(a, d, h),
        B = (d: number, h: number) => point(b, d, h);
      function faceStrip(d: number, h: number, e: number, k: number, tint: number) {
        quad(A(d, h), B(d, h), B(e, k), A(e, k), tint);
      }
      const start = upper ? 0.003 : 0.122,
        end = upper ? depth - 0.002 : 0.238,
        rise = upper ? pocketRise : 0.033;
      const shade = upper ? 0x9c9489 : 0x151619;
      // Overlap the wall tops slightly to seal the offset lining against daylight.
      const sill = upper ? -0.008 : 0;
      faceStrip(start, sill, start, rise, shade);
      faceStrip(start, rise, end, rise, upper ? 0xaaa49c : 0x101114);
      faceStrip(end, rise, end, 0, upper ? 0xded7cd : 0x222326);
      if (upper) faceStrip(end, 0, depth, 0, 0xded7cd);
      for (const raw of [a, b]) {
        const s = upper ? Math.max(0.002, Math.min(face.length - 0.002, raw)) : raw;
        if (upper && Math.min(Math.abs(raw), Math.abs(raw - face.length)) > 0.001) continue;
        quad(
          point(s, start, sill),
          point(s, end, sill),
          point(s, end, rise),
          point(s, start, rise),
          shade,
        );
      }
      // Two channels with recessed slots and narrow retaining lips.
      const finish = upper ? 0xd9d5cf : 0x33363b;
      const lip = upper ? rise - 0.026 : 0.002;
      for (const center of upper ? upperRails : [0.154, 0.206]) {
        faceStrip(center - 0.007, rise - 0.002, center + 0.007, rise - 0.002, 0x101114);
        for (const sign of [-1, 1]) {
          const edge = center + sign * 0.019,
            slot = center + sign * 0.005;
          faceStrip(edge, rise, edge, lip + 0.002, finish);
          faceStrip(edge, lip + 0.002, edge - sign * 0.002, lip, upper ? 0xeeeae3 : 0x63666b);
          faceStrip(edge - sign * 0.002, lip, slot, lip, finish);
          faceStrip(slot, lip, slot, rise, 0x242529);
        }
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(
      geometry,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        side: THREE.DoubleSide,
        roughness: upper ? 0.82 : 0.48,
        metalness: upper ? 0 : 0.23,
      }),
    );
    mesh.name = "Ниша карниза · " + face.roomId;
    mesh.userData = { floor: face.floor, roomId: face.roomId, kind: "curtain-pocket" };
    mesh.receiveShadow = mesh.castShadow = true;
    floors[face.floor].add(mesh);
    if (upper) {
      // Follow each change of pitch with the diffuser and its light source.
      const strip = new THREE.Group();
      strip.userData.roomId = face.roomId;
      strip.name = "Подсветка карниза · " + face.roomId;
      const diffuser = new THREE.MeshStandardMaterial({
        color: 0xfff1dc,
        emissive: 0xffbd77,
        emissiveIntensity: 2,
      });
      for (const [a, b] of spans) {
        const from = point(a, 0.201, 0.02),
          to = point(b, 0.201, 0.02);
        const bar = new THREE.Mesh(
          new THREE.BoxGeometry(from.distanceTo(to), 0.009, 0.01),
          diffuser,
        );
        bar.position.lerpVectors(from, to, 0.5);
        bar.rotation.z = Math.atan2(to.y - from.y, to.x - from.x);
        bar.userData = { ...mesh.userData };
        strip.add(bar);
        const light = new THREE.RectAreaLight(0xffbd77, 7.5, from.distanceTo(to), 0.055);
        light.position.copy(point((a + b) / 2, 0.22, 0.004));
        // Orient the long axis along the rail, aiming down and towards the window.
        light.rotation.z = bar.rotation.z;
        light.rotateX(0.25 - (nz * Math.PI) / 2);
        strip.add(light);
      }
      floors[2].add(strip);
      lighting.push(strip);
    }
    if (face.roomId === "F2-BED") continue; // Existing linen and sheers share the curtain layer.
    const left = Math.min(...windows.map((w) => w.start));
    const right = Math.max(...windows.map((w) => w.start + w.width));
    const child = face.roomId === "F2-CHILD";
    const guest = face.roomId === "F2-ROOM";
    const rail = upper ? upperRails[1] : 0.206;
    const xyz: number[] = [],
      uv: number[] = [],
      tints: number[] = [],
      indices: number[] = [];
    const start = upper ? 0.006 : Math.max(spans[0][0] + 0.012, nx ? 0.33 : 0);
    const end = upper ? face.length - 0.006 : spans[0][1] - 0.012;
    // Keep both outside hems at the ends of the rail, even for off-centre windows.
    const overlap = Math.min((right - left) * 0.21, upper ? 0.25 : 0.49);
    const width = Math.min((end - start) * 0.34, (end - start - (right - left)) / 2 + overlap);
    const folds = Math.max(3, Math.round(width / 0.09));
    // Reuse the same number of rows, concentrating detail at the heading and hem.
    const levels = [
      0, 0.012, 0.02, 0.027, 0.08, 0.15, 0.25, 0.36, 0.48, 0.61, 0.74, 0.85, 0.94, 0.978, 0.982,
      0.986, 1,
    ];
    const cols = folds * 12,
      rows = levels.length - 1;
    for (const side of [1, -1]) {
      const edge = side === 1 ? start : end;
      const first = xyz.length / 3;
      for (let j = 0; j <= rows; j++) {
        const t = levels[j];
        const seam = j === 2 || j === rows - 2;
        const gather = THREE.MathUtils.smoothstep(t, 0, 0.24);
        for (let i = 0; i <= cols; i++) {
          const u = i / cols;
          const phase =
            u * folds * 2 * Math.PI +
            0.54 * Math.sin(9 * u + side + 1.3 * t) +
            0.25 * Math.sin(16 * u - 2 * t) +
            0.66 * t * Math.sin(10 * u + side);
          const wave = Math.cos(phase);
          const fold = wave + 0.13 * Math.sin(phase * 2);
          const x = edge + side * u * width * (0.94 + 0.06 * t);
          // Draw the cloth into the gap behind the lamp, and
          // behind the nursery changing table. Keep it ahead of radiators.
          let d =
            rail +
            fold * (upper ? 0.016 : 0.026) * (0.82 + 0.18 * t) +
            0.005 * Math.sin(11 * u + side) * Math.sin(t * Math.PI);
          if (guest)
            d = THREE.MathUtils.lerp(
              d,
              0.017 + 0.009 * fold,
              gather * THREE.MathUtils.smoothstep(x, 3.82, 3.97),
            );
          if (child) {
            const tuck =
              1 - THREE.MathUtils.smoothstep(x, 0.85, 1) + THREE.MathUtils.smoothstep(x, 2.55, 2.7);
            d = THREE.MathUtils.lerp(d, 0.14 + 0.018 * fold, gather * tuck);
          }
          if (seam) d -= 0.0015;
          const v = point(x, d, upper ? pocketRise - 0.026 : 0.003);
          const top = v.y;
          const bottom = 0.045 + 0.007 * Math.sin(phase + 0.3);
          xyz.push(v.x, THREE.MathUtils.lerp(top, bottom, t), v.z);
          uv.push(u * width * 1.6, (1 - t) * (top - bottom));
          const value =
            (0.81 + 0.19 * wave) * (i < 2 || i > cols - 2 || seam || j === rows ? 0.91 : 1);
          tints.push(value, value, value);
          if (i < cols && j < rows) {
            const a = first + j * (cols + 1) + i,
              b = a + cols + 1;
            indices.push(a, b, a + 1, b, b + 1, a + 1);
          }
        }
      }
    }
    const cloth = new THREE.BufferGeometry();
    cloth.setAttribute("position", new THREE.Float32BufferAttribute(xyz, 3));
    cloth.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    cloth.setAttribute("color", new THREE.Float32BufferAttribute(tints, 3));
    cloth.setIndex(indices);
    cloth.computeVertexNormals();
    const pair = new THREE.Mesh(cloth, linen);
    pair.name = "Белые шторы · " + face.roomId;
    pair.userData = { ...mesh.userData, kind: "curtain" };
    pair.castShadow = pair.receiveShadow = true;
    floors[face.floor].add(pair);
  }
  for (const mesh of floors[1].children) {
    if (!(mesh instanceof THREE.Mesh) || mesh.userData.kind !== "ceiling") continue;
    const local = cuts.filter((c) => c.room === mesh.userData.roomId);
    if (local.length) recess(mesh, local, p.groundHeight);
  }
  const slab = floors[2].getObjectByName("F2-SLAB");
  if (slab instanceof THREE.Mesh) recess(slab, cuts, -p.slabThickness);
  return lighting;
}

function addBathBlind(
  floor: THREE.Group,
  x: number,
  z: number,
  width: number,
  sill: number,
  height: number,
) {
  const count = Math.ceil((height - 0.09) / 0.035);
  const blind = new THREE.InstancedMesh(
    new THREE.BoxGeometry(),
    new THREE.MeshStandardMaterial({ color: 0xf7f6f1, roughness: 0.6 }),
    count + 4,
  );
  const part = new THREE.Object3D();
  const top = sill + height - 0.015;
  let index = 0;
  function bar(dx: number, y: number, d: number, w: number, h: number, b: number, tilt = 0) {
    part.position.set(dx, y, d);
    part.scale.set(w, h, b);
    part.rotation.x = tilt;
    part.updateMatrix();
    blind.setMatrixAt(index++, part.matrix);
  }
  bar(0, top - 0.021, 0, width - 0.026, 0.042, 0.054);
  const pitch = (height - 0.09) / count;
  for (let i = 0; i < count; i++)
    bar(0, top - 0.042 - (i + 0.5) * pitch, 0, width - 0.032, 0.003, 0.049, -0.76);
  bar(0, sill + 0.022, 0, width - 0.028, 0.022, 0.048);
  for (const sign of [-1, 1])
    bar(sign * (width / 2 - 0.117), sill + height / 2, -0.019, 0.005, height - 0.05, 0.003);
  blind.position.set(x, 0, z + 0.045);
  blind.name = "Ванная · белые горизонтальные жалюзи";
  blind.userData = { floor: 2, roomId: "F2-BATH", kind: "curtain" };
  blind.castShadow = blind.receiveShadow = true;
  floor.add(blind);
}
