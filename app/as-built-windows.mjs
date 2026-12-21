import * as THREE from "three";

// Viewer-only joinery. The fractions describe the visible sash profiles, not
// survey dimensions. Glazing, wall openings and the exported model stay intact.
const layouts = new Map([
  ["F1-WIN01", { wall: "F1-W01", inside: 1, vertical: [1 / 3, 2 / 3], rails: [0.18, 0.81] }],
  ["F1-WIN02", { wall: "F1-W01", inside: 1, vertical: [1 / 3, 2 / 3], rails: [0.18, 0.81] }],
  ["F1-WIN03", { wall: "F1-W02", inside: 1, rails: [0.18] }],
  ["F1-WIN04", { wall: "F1-W03", inside: -1, vertical: [1 / 3, 2 / 3] }],
  ["F1-WIN06", { wall: "F1-W04", inside: -1 }],
  ["F2-WIN01", { wall: "F2-W01", inside: 1, rails: [0.81] }],
  ["F2-WIN02", { wall: "F2-W01", inside: 1 }],
  ["F2-WIN03", { wall: "F2-W01", inside: 1, rails: [0.18, 0.81] }],
  ["F2-WIN04", { wall: "F2-W02", inside: 1 }],
  ["F2-WIN05", { wall: "F2-W04", inside: -1, vertical: [], rails: [0.28] }],
  ["F2-WIN06", { wall: "F2-W04", inside: -1 }],
  ["F2-WIN07", { wall: "F2-W06", inside: -1, vertical: [] }],
]);
const white = new THREE.Color(0xf0eee8);

function profile(width, height, depth, isAlongX, inside, outside) {
  // Subdivide along the wall normal. Vertices on the exterior half retain the
  // exact preexisting color; interior returns transition to the white face.
  const box = new THREE.BoxGeometry(width, height, depth, isAlongX ? 1 : 2, 1, isAlongX ? 2 : 1);
  const position = box.getAttribute("position");
  const color = new Float32Array(position.count * 3);
  const whiteEdge = (isAlongX ? depth : width) / 2;
  for (let i = 0; i < position.count; i++) {
    const normalCoordinate = isAlongX ? position.getZ(i) : position.getX(i);
    const t = THREE.MathUtils.clamp((normalCoordinate * inside) / whiteEdge, 0, 1);
    color[i * 3] = THREE.MathUtils.lerp(outside.r, white.r, t);
    color[i * 3 + 1] = THREE.MathUtils.lerp(outside.g, white.g, t);
    color[i * 3 + 2] = THREE.MathUtils.lerp(outside.b, white.b, t);
  }
  box.setAttribute("color", new THREE.BufferAttribute(color, 3));
  return box;
}

export function applyAsBuiltWindows(root, spec) {
  const members = new Map();
  root.traverse((object) => {
    if (!object.isMesh || object.userData.kind !== "window") return;
    const match = /^(F[12]-WIN\d+)-(?:mullion|frame)-/.exec(object.name);
    if (!match || !layouts.has(match[1])) return;
    const group = members.get(match[1]) ?? [];
    group.push(object);
    members.set(match[1], group);
  });

  for (const [id, layout] of layouts) {
    const wall = spec.walls.find(({ id }) => id === layout.wall);
    const opening = wall?.openings?.find(
      (opening) => opening.id === id && opening.kind === "window",
    );
    const frames = members.get(id);
    if (!opening || !frames?.length || frames.some((mesh) => mesh.userData.asBuiltWindow)) continue;
    const axisX = wall.b[0] - wall.a[0];
    const axisZ = wall.b[1] - wall.a[1];
    // This small viewer layer is only defined for the aligned, identified openings.
    if (!(Math.abs(axisX) < 1e-6 || Math.abs(axisZ) < 1e-6)) continue;
    const isAlongX = Math.abs(axisX) > Math.abs(axisZ);
    const along = Math.sign(isAlongX ? axisX : axisZ);
    if (!along) continue;

    const jambs = frames
      .filter((mesh) => mesh.name.includes("-mullion-") && !mesh.name.endsWith("-mullion-0"))
      .sort((a, b) => (isAlongX ? a.position.x - b.position.x : a.position.z - b.position.z));
    const edges = frames
      .filter((mesh) => mesh.name.includes("-frame-"))
      .sort((a, b) => a.position.y - b.position.y);
    const center = frames.find((mesh) => mesh.name.endsWith("-mullion-0"));
    if (jambs.length !== 2 || edges.length !== 2 || !center || !center.parent) continue;
    if (frames.some((mesh) => mesh.geometry.type !== "BoxGeometry")) continue;
    const parent = center.parent;
    const depth = isAlongX ? center.geometry.parameters.depth : center.geometry.parameters.width;
    const oldJambWidth = isAlongX
      ? jambs[0].geometry.parameters.width
      : jambs[0].geometry.parameters.depth;
    const centerAxis = isAlongX ? center.position.x : center.position.z;
    const oldY = center.position.y;
    const lowY = edges[0].position.y + edges[0].geometry.parameters.height / 2;
    const highY = edges[1].position.y - edges[1].geometry.parameters.height / 2;
    const original = center.material;
    if (!original.isMeshStandardMaterial || !(highY > lowY)) continue;

    for (const mesh of frames) {
      if (mesh === center && layout.vertical !== undefined) continue;
      const previous = mesh.geometry;
      const { width, height, depth } = previous.parameters;
      const exterior = mesh.material.color.clone();
      mesh.material = profileMaterial(mesh.material);
      mesh.geometry = profile(width, height, depth, isAlongX, layout.inside, exterior);
      previous.dispose();
      mesh.userData.asBuiltWindow = true;
    }

    if (!layout.vertical?.length && !layout.rails?.length) {
      if (layout.vertical !== undefined) {
        center.removeFromParent();
        center.geometry.dispose();
      }
      continue;
    }
    const exterior = original.color.clone();
    const material = profileMaterial(original);
    const profileWidth = 0.055;
    const railHeight = 0.052;
    const mullions =
      layout.vertical === undefined
        ? [
            {
              u: 0,
              w: isAlongX ? center.geometry.parameters.width : center.geometry.parameters.depth,
            },
          ]
        : layout.vertical.map((f) => ({ u: (f - 0.5) * opening.width * along, w: profileWidth }));
    mullions.sort((a, b) => a.u - b.u);

    function addProfile(part, u, y, w, h) {
      if (w <= 0 || h <= 0) return;
      const name = `${id}-as-built-${part}`;
      const geometry = isAlongX
        ? profile(w, h, depth, true, layout.inside, exterior)
        : profile(depth, h, w, false, layout.inside, exterior);
      const frame = new THREE.Mesh(geometry, material);
      frame.position.copy(center.position);
      if (isAlongX) frame.position.x = centerAxis + u;
      else frame.position.z = centerAxis + u;
      frame.position.y = y;
      frame.name = name;
      frame.castShadow = center.castShadow;
      frame.receiveShadow = center.receiveShadow;
      frame.userData = {
        id: name,
        floor: center.userData.floor,
        kind: "window",
        asBuiltWindow: true,
      };
      parent.add(frame);
    }

    if (layout.vertical !== undefined) {
      center.removeFromParent();
      center.geometry.dispose();
      for (const [i, { u, w }] of mullions.entries()) {
        addProfile(`mullion-${i}`, u, (lowY + highY) / 2, w, highY - lowY);
      }
    }

    // Each rail stops at the adjoining stile. No duplicated visible faces at
    // crossings, and no new surface overlaps the threshold or the wall reveal.
    const left = -opening.width / 2 + oldJambWidth;
    const right = opening.width / 2 - oldJambWidth;
    const spans = [];
    let start = left;
    for (const { u, w } of mullions) {
      spans.push([start, u - w / 2]);
      start = u + w / 2;
    }
    spans.push([start, right]);
    for (const [row, fraction] of (layout.rails ?? []).entries()) {
      const y = oldY + (fraction - 0.5) * opening.height;
      if (y - railHeight / 2 < lowY || y + railHeight / 2 > highY) continue;
      for (const [column, [a, b]] of spans.entries()) {
        addProfile(`rail-${row}-${column}`, (a + b) / 2, y, b - a, railHeight);
      }
    }
  }
  root.updateMatrixWorld(true);
}

function profileMaterial(original) {
  const copy = original.clone();
  copy.color.set(0xffffff);
  copy.vertexColors = true;
  return copy;
}
