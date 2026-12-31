import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type model from "../lib/house.json";
import { configureHouseMaterial } from "./realistic-materials";
import { roomWallFaces } from "../lib/dimensions.mjs";
import { rememberContactParts } from "./static-parts";
import { OFFICE_GRAY } from "./interior-design";

const OFFICE = "F1-OFFICE";

// A section through the bookcase: horizontal UV is depth into the shelf,
// vertical UV is floor-relative height. Bake all five strips once so that
// the glow is distributed across every bay without adding lights per shelf.
function shelfLighting(depth: number, top: number, lower: number, pitch: number, rows: number) {
  const width = 64,
    height = 384;
  const pixels = new Uint8Array(width * height * 4);
  for (let j = 0; j < height; j++) {
    const y = ((j + 0.5) * top) / height - lower;
    if (y < 0 || y >= rows * pitch) continue;
    const dy = pitch - (y % pitch);
    for (let i = 1; i < width; i++) {
      const x = (depth * (i + 0.5)) / width;
      const dx = x - 0.132;
      const spread = 0.1 + 0.72 * dy;
      const light = (0.2 + 0.8 / (1 + (dx * dx) / (spread * spread))) / (1 + dy * dy * 27);
      const power = 255 * light * THREE.MathUtils.smoothstep(x, 0, 0.08);
      pixels.set([power, power * 0.58, power * 0.28, 255], (j * width + i) * 4);
    }
  }
  const map = new THREE.DataTexture(pixels, width, height);
  map.channel = 1;
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

// Structural triangles can span multiple rooms. Use the measured inside
// perimeter instead, with local X along each face and +Z into the office.
export function createOfficeWalls(spec: typeof model) {
  const accent = "#29354a";
  // Stay behind the shallow socket boxes and meet the returns at the corners.
  const coat = 0.001;
  const parts = new Map<string, THREE.BufferGeometry[]>();
  const top = spec.parameters.groundHeight;
  for (const face of roomWallFaces(spec)) {
    if (face.roomId !== OFFICE) continue;
    const tint = face.wallIds.includes("F1-W15") ? accent : OFFICE_GRAY;
    const batch = parts.get(tint) ?? [];
    parts.set(tint, batch);
    const yaw = Math.atan2(...face.normal);
    const add = (plane: THREE.PlaneGeometry) =>
      batch.push(plane.rotateY(yaw).translate(face.a[0], 0, face.a[1]));
    function panel(left: number, right: number, bottom: number, heightLimit: number) {
      if (right <= left || heightLimit <= bottom) return;
      add(
        new THREE.PlaneGeometry(right - left, heightLimit - bottom).translate(
          (left + right) / 2,
          (bottom + heightLimit) / 2,
          coat,
        ),
      );
    }
    let cursor = -coat;
    for (const { start, width, sill, height, id } of face.openings) {
      const end = start + width;
      panel(cursor, start + coat, 0, top);
      if (sill > 0) panel(start, end, 0, sill + coat);
      panel(start, end, sill + height - coat, top);
      cursor = end - coat;
      if (id !== "F1-WIN06") continue;
      // Finish the reveals up to the frame at the wall centre.
      const depth = face.t / 2 + coat;
      const z = coat - depth / 2;
      for (const sign of [1, -1]) {
        const x = sign === 1 ? start + coat : end - coat;
        const y = sign === 1 ? sill + coat : sill + height - coat;
        add(
          new THREE.PlaneGeometry(depth, height)
            .rotateY((sign * Math.PI) / 2)
            .translate(x, sill + height / 2, z),
        );
        add(
          new THREE.PlaneGeometry(width, depth)
            .rotateX((-sign * Math.PI) / 2)
            .translate(start + width / 2, y, z),
        );
      }
    }
    panel(cursor, face.length + coat, 0, top);
  }
  const meshes = Array.from(parts, ([color, batch]) => {
    const mesh = new THREE.Mesh(mergeGeometries(batch), new THREE.MeshStandardMaterial({ color }));
    mesh.userData = { kind: "office-wall-finish", floor: 1, roomId: OFFICE };
    mesh.receiveShadow = true;
    configureHouseMaterial(mesh, OFFICE, "plaster");
    return { mesh, color };
  });
  return {
    walls: meshes.map(({ mesh }) => mesh),
    paint(override?: string) {
      for (const { mesh, color } of meshes) mesh.material.color.set(override ?? color);
    },
  };
}

// The site photo shows two sockets beside the reveal. Preserve the source
// schedule for export, including the original USB module and height.
export function officeDesign(spec: typeof model) {
  const desk = spec.furniture.items.find((i) => i.id === "F1-FUR-OFFICE-DESK");
  const opening = spec.walls
    .find((w) => w.id === "F1-W04")
    ?.openings?.find((o) => o.id === "F1-WIN06");
  if (!desk || !opening) return spec;
  return {
    ...spec,
    electrical: {
      ...spec.electrical,
      items: spec.electrical.items.map((item) =>
        item.id === "EL-F1-OFF-DESK-TOP"
          ? {
              ...item,
              modules: ["power", "power"],
              centerHeight: desk.size[1] + 0.16,
              offset: opening.start - 0.16,
            }
          : item,
      ),
    },
  };
}

// Reuse the equipment anchor. Batch the enamelled sections and valves together
// so the radiator remains independent of the wooden furniture layer.
export function finishOfficeRadiator(root: THREE.Object3D) {
  const radiator = root.getObjectByName("F1-RAD04");
  if (!radiator || radiator.userData.finished) return;
  const {
    size: [w, h, d],
    sections,
  } = radiator.userData;
  const parts: THREE.BufferGeometry[] = [];
  const pitch = w / sections;
  for (let i = 0; i < sections; i++) {
    const x = (i + 0.5) * pitch - w / 2;
    parts.push(new RoundedBoxGeometry(pitch - 0.004, h, d, 2, 0.009).translate(x, h / 2, 0));
    for (const side of [-1, 1])
      parts.push(
        new RoundedBoxGeometry(0.005, 0.007, d * 0.6, 1, 0.002).translate(
          x + side * 0.019,
          h - 0.005,
          0,
        ),
      );
  }
  for (const [side, y] of [
    [1, h - 0.035],
    [-1, 0.035],
  ]) {
    parts.push(
      new THREE.CylinderGeometry(0.014, 0.014, 0.052, 16)
        .rotateZ(Math.PI / 2)
        .translate(side * (w / 2 + 0.024), y, 0)
        .toNonIndexed(),
    );
    parts.push(
      new THREE.CylinderGeometry(0.021, 0.021, 0.036, 16)
        .rotateZ(Math.PI / 2)
        .translate(side * (w / 2 + 0.061), y, 0)
        .toNonIndexed(),
    );
  }
  const combined = new THREE.Mesh(
    mergeGeometries(parts),
    new THREE.MeshStandardMaterial({ color: 0xf3f2ef, roughness: 0.43 }),
  );
  for (const g of parts) g.dispose();
  for (const part of [...radiator.children]) {
    if (!(part instanceof THREE.Mesh)) continue;
    part.removeFromParent();
    part.geometry.dispose();
    part.material.dispose();
  }
  combined.name = "F1-RAD04 · секции и арматура";
  combined.userData = { kind: "equipment", roomId: OFFICE, floor: 1, furnitureId: radiator.name };
  combined.castShadow = combined.receiveShadow = true;
  radiator.add(combined);
  radiator.userData.finished = true;
}

export function createOfficeReference(spec: typeof model, poster: THREE.Texture) {
  const furniture = new THREE.Group();
  const finishes = new THREE.Group();
  const lights = new THREE.Group();
  const furnitureLights = new THREE.Group();
  lights.add(furnitureLights);
  const taskLight = new THREE.SpotLight(0xffe3c2, 0.68, 0.78, 1.02, 0.8, 2);
  furniture.name = "Кабинет · мебель по референсу";
  finishes.name = "Кабинет · отделка и светильники";
  lights.name = "Кабинет · локальный свет";
  const replacedIds = new Set<string>();
  const ceilingLights = new THREE.Group();
  lights.add(ceilingLights);
  const room = spec.rooms.find((r) => r.id === OFFICE);
  const wall = spec.walls.find((w) => w.id === "F1-W04");
  const window = wall?.openings?.find((o) => o.id === "F1-WIN06");
  const wardrobe = spec.furniture.items.find((i) => i.id === "F1-FUR-OFFICE-WARDROBE");
  const desk = spec.furniture.items.find((i) => i.id === "F1-FUR-OFFICE-DESK");
  const chair = spec.furniture.items.find((i) => i.id === "F1-FUR-OFFICE-CHAIR");
  if (!room || !wall || !window || !wardrobe || !desk || !chair)
    return { furniture, finishes, lights, replacedIds, ceilingLights, furnitureLights };

  const paint = (color: number, roughness = 0.77, metalness = 0) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness });
  const graphite = paint(0x3a3936);
  const carcass = paint(0x302a26);
  const deskMat = paint(0x484441);
  const black = paint(0x20201f, 0.56, 0.23);
  const slat = paint(0x6d4c30);
  const shell = paint(0x171719, 0.48, 0.21);
  const blinds = paint(0x17181a, 0.55);
  const hardware = paint(0x92908a, 0.44, 0.62);
  const leather = new THREE.MeshPhysicalMaterial({
    color: 0xa2643f,
    roughness: 0.65,
    sheen: 0.18,
    sheenRoughness: 0.82,
    sheenColor: new THREE.Color(0x8d573b),
    clearcoat: 0.13,
    clearcoatRoughness: 0.69,
  });
  const stitch = paint(0x754228);
  const ivory = paint(0xa9a092);
  const matte = paint(0x6f6556);
  const bookColors = [0x6f6661, 0x746d54, 0x57595b, 0xb0a18a, 0x393e3d, 0x87796b].map((color) =>
    paint(color),
  );
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x514b44,
    roughness: 0.26,
    metalness: 0.28,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    envMapIntensity: 0.67,
  });
  const ember = new THREE.MeshBasicMaterial({ color: 0xffc28a, toneMapped: false });
  ember.userData.diffuser = true;
  const warmWhite = new THREE.MeshBasicMaterial({ color: 0xffe6c6, toneMapped: false });
  const screen = new THREE.MeshPhysicalMaterial({
    color: 0x17202b,
    roughness: 0.38,
    clearcoat: 0.4,
    clearcoatRoughness: 0.25,
  });

  // Merge opaque mouldings and shelf contents by finish; leave glass panes separate for sorting.
  const batches = new Map<THREE.Group, Map<THREE.Material, THREE.BufferGeometry[]>>();
  function add(
    group: THREE.Group,
    mat: THREE.Material,
    geom: THREE.BufferGeometry,
    x: number,
    y: number,
    z: number,
    angleX = 0,
    angleY = 0,
    angleZ = 0,
    independent = false,
  ) {
    geom.rotateX(angleX).rotateY(angleY).rotateZ(angleZ).translate(x, y, z);
    if (independent || mat.transparent) return emit(group, mat, geom);
    // Normalize indexed primitives to the RoundedBoxGeometry attribute layout.
    if (geom.index) {
      const input = geom;
      geom = input.toNonIndexed();
      input.dispose();
    }
    const groupBatch = batches.get(group) ?? new Map<THREE.Material, THREE.BufferGeometry[]>();
    const matBatch = groupBatch.get(mat) ?? [];
    matBatch.push(geom);
    groupBatch.set(mat, matBatch);
    batches.set(group, groupBatch);
  }

  function emit(group: THREE.Group, mat: THREE.Material, geom: THREE.BufferGeometry) {
    if (mat instanceof THREE.MeshStandardMaterial && mat.lightMap) {
      const p = geom.getAttribute("position");
      const uv = new THREE.BufferAttribute(new Float32Array(p.count * 2), 2);
      for (let i = 0; i < p.count; i++) {
        uv.setXY(i, (xFront - p.getX(i)) / (xFront - xBack), p.getY(i) / top);
      }
      geom.setAttribute("uv1", uv);
    }
    const mesh = new THREE.Mesh(geom, mat);
    const kind = group === furniture ? "furniture" : "office-reference-finish";
    mesh.userData = { floor: 1, roomId: OFFICE, kind, officeReference: true };
    mesh.name = `Кабинет · ${kind}`;
    mesh.castShadow =
      group === furniture && !mat.transparent && !(mat instanceof THREE.MeshBasicMaterial);
    mesh.receiveShadow = !mat.transparent;
    if (mat === blinds) mesh.name = "Кабинет · чёрные жалюзи";
    if (mat === shell || mat === warmWhite) mesh.userData.kind = "office-ceiling-fixture";
    if (mat === slat) mesh.name = "Кабинет · экран радиатора";
    if (mat === deskMat || mat === slat) configureHouseMaterial(mesh, OFFICE, "joinery");
    group.add(mesh);
    return mesh;
  }

  function box(
    group: THREE.Group,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    r = 0,
    angleX = 0,
  ) {
    return add(
      group,
      mat,
      r > 0 ? new RoundedBoxGeometry(w, h, d, 2, r) : new THREE.BoxGeometry(w, h, d),
      x,
      y,
      z,
      angleX,
    );
  }
  function rod(
    group: THREE.Group,
    mat: THREE.Material,
    a: THREE.Vector3,
    b: THREE.Vector3,
    radius: number,
  ) {
    const axis = b.clone().sub(a);
    const geo = new THREE.CylinderGeometry(radius, radius, axis.length(), 8);
    geo.applyQuaternion(
      new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.normalize()),
    );
    const m = a.clone().lerp(b, 0.5);
    add(group, mat, geo, m.x, m.y, m.z);
  }
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

  const xFront = wardrobe.position[0] + wardrobe.size[2] / 2;
  const xBack = wardrobe.position[0] - wardrobe.size[2] / 2;
  const [bookcaseWidth] = wardrobe.size;
  const zStart = wardrobe.position[1] - bookcaseWidth / 2;
  const top = spec.parameters.groundHeight - 0.031;
  const lower = 0.735;
  const displayTop = top - 0.05;
  const bayCount = 5;
  const [dx, dz] = desk.position;
  const [dw, dh, dd] = desk.size;
  const deskFront = dz - dd / 2;
  const windowFace = wall.a[1] - wall.t / 2;
  const end = windowFace;
  // Stop the moving fronts before the worktop, leaving a fixed end panel.
  const panelStart = deskFront - 0.06;
  const bay = (panelStart - zStart) / bayCount;
  const shelfCount = 5;
  const pitchY = (displayTop - lower) / shelfCount;
  const shelfMap = shelfLighting(xFront - xBack, top, lower, pitchY, shelfCount);
  for (const mat of [carcass, graphite, matte, ivory, ...bookColors]) {
    mat.lightMap = shelfMap;
    mat.lightMapIntensity = 6.2;
  }
  const panel = add(
    furniture,
    graphite,
    new RoundedBoxGeometry(0.026, top - 0.08, end - panelStart, 2, 0.002),
    xFront - 0.013,
    (top + 0.08) / 2,
    (end + panelStart) / 2,
    0,
    0,
    0,
    true,
  );
  if (panel) panel.name = "Кабинет · глухая секция у стола";
  box(
    furniture,
    graphite,
    (xFront + xBack) / 2,
    top - 0.022,
    wardrobe.position[1],
    xFront - xBack,
    0.044,
    bookcaseWidth,
  );
  box(furniture, carcass, xBack + 0.028, top / 2, wardrobe.position[1], 0.045, top, bookcaseWidth);
  box(furniture, black, xFront - 0.047, 0.038, wardrobe.position[1], 0.038, 0.076, bookcaseWidth);
  for (let b = 0; b <= bayCount; b++) {
    const z = THREE.MathUtils.clamp(zStart + b * bay, zStart + 0.01, panelStart - 0.01);
    box(furniture, graphite, (xFront + xBack) / 2, top / 2, z, xFront - xBack, top, 0.02);
  }

  box(
    furniture,
    graphite,
    (xFront + xBack) / 2,
    top / 2,
    end - 0.01,
    xFront - xBack - 0.054,
    top,
    0.02,
  );
  for (let b = 0; b < bayCount; b++) {
    const z = zStart + (b + 0.5) * bay;
    for (let d = 0; d < 2; d++) {
      const height = (lower - 0.088) / 2;
      const y = 0.088 + (d + 0.5) * height;
      box(furniture, graphite, xFront - 0.014, y, z, 0.026, height - 0.006, bay - 0.013, 0.0025);
      box(furniture, black, xFront, y + height / 2 - 0.027, z, 0.003, 0.01, 0.126);
    }
    for (const edge of [-1, 1]) {
      box(
        furniture,
        black,
        xFront - 0.012,
        (lower + displayTop) / 2,
        z + edge * (bay / 2 - 0.025),
        0.027,
        displayTop - lower,
        0.021,
      );
    }
    for (const y of [lower, displayTop])
      box(furniture, black, xFront - 0.012, y, z, 0.028, 0.032, bay - 0.04);
    box(
      furniture,
      glass,
      xFront - 0.014,
      (lower + displayTop) / 2,
      z,
      0.004,
      displayTop - lower - 0.03,
      bay - 0.062,
    );

    for (let s = 0; s < shelfCount; s++) {
      const y = lower + s * pitchY;
      box(furniture, carcass, xBack + 0.258, y + 0.012, z, 0.465, 0.025, bay - 0.024);
      box(furniture, ember, xFront - 0.132, y + pitchY - 0.022, z, 0.012, 0.005, bay - 0.068);
      if ((s + b) % 4 === 2) {
        const height = 0.16 + 0.018 * (b % 3);
        const jar = [
          v(0, 0, 0),
          v(0.054, 0.003, 0),
          v(0.068, height * 0.42, 0),
          v(0.036, height * 0.67, 0),
          v(0.02, height * 0.83, 0),
          v(0.026, height, 0),
          v(0.018, height, 0),
          v(0, height * 0.91, 0),
        ].map((p) => new THREE.Vector2(p.x, p.y));
        add(
          furniture,
          (s + b) % 3 ? ivory : matte,
          new THREE.LatheGeometry(jar, 20),
          xFront - 0.218,
          y + 0.025,
          z,
        );
      } else if ((s + b) % 3 === 1) {
        for (let j = 0; j < 4; j++) {
          const yBook = y + 0.041 + j * 0.025;
          box(
            furniture,
            bookColors[(j * 2 + b + s) % bookColors.length],
            xFront - 0.225 + j * 0.005,
            yBook,
            z + j * 0.007,
            0.19 - j * 0.009,
            0.024,
            0.28 - j * 0.013,
            0.0025,
          );
          box(
            furniture,
            ivory,
            xFront - 0.137 + j * 0.0005,
            yBook,
            z + j * 0.007,
            0.006,
            0.015,
            0.26 - j * 0.013,
          );
        }
      } else {
        for (let j = 0; j < 7; j++) {
          const zBook = z - 0.165 + j * 0.046;
          const h = 0.118 + ((j * 11 + b * 13 + s * 17) % 7) * 0.019;
          const xBook = xFront - 0.225 + ((j * 7) % 4) * 0.008;
          box(
            furniture,
            bookColors[(j + b * 2 + s) % bookColors.length],
            xBook,
            y + 0.025 + h / 2,
            zBook,
            0.15,
            h,
            0.037,
            0.002,
          );
          for (const stripe of [0.27, 0.78])
            box(
              furniture,
              j % 3 ? matte : ivory,
              xBook + 0.076,
              y + 0.025 + h * stripe,
              zBook,
              0.0015,
              0.007,
              0.026,
            );
        }
      }
    }
  }

  const [left, right] = [wall.a[0] + window.start, wall.a[0] + window.start + window.width];
  const sideWall = Math.max(
    ...room.polygon.filter(([, z]) => Math.abs(z - windowFace) < 0.001).map(([x]) => x),
  );
  const screenW = sideWall - xFront;
  const centre = (xFront + sideWall) / 2;
  // A single continuous top. The return fills the reveal up to the inner
  // face of the 100 mm window frame, with its underside on the sill.
  const back = wall.a[1] - 0.05,
    bevel = 0.002;
  const outline = new THREE.Shape();
  outline.moveTo(xFront + bevel, -deskFront - bevel);
  outline.lineTo(sideWall - bevel, -deskFront - bevel);
  outline.lineTo(sideWall - bevel, -windowFace + bevel);
  outline.lineTo(right - bevel, -windowFace + bevel);
  outline.lineTo(right - bevel, -back + bevel);
  outline.lineTo(left + bevel, -back + bevel);
  outline.lineTo(left + bevel, -windowFace + bevel);
  outline.lineTo(xFront + bevel, -windowFace + bevel);
  outline.closePath();
  const topGeo = new THREE.ExtrudeGeometry(outline, {
    depth: dh - window.sill - 2 * bevel,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 2,
  });
  const worktop = add(
    furniture,
    deskMat,
    topGeo,
    0,
    window.sill + bevel,
    0,
    -Math.PI / 2,
    0,
    0,
    true,
  );
  if (worktop) worktop.name = "Кабинет · столешница-подоконник";

  const screenZ = windowFace - 0.2;
  const screenBottom = 0.065,
    screenTop = window.sill;
  for (const y of [screenBottom + 0.025, screenTop - 0.025])
    box(furniture, carcass, centre, y, screenZ + 0.025, screenW, 0.036, 0.016);
  const slatCount = Math.round(screenW / 0.032);
  const pitch = (screenW - 0.019) / (slatCount - 1);
  for (let j = 0; j < slatCount; j++) {
    const x = xFront + 0.0095 + j * pitch;
    box(
      furniture,
      slat,
      x,
      (screenBottom + screenTop) / 2,
      screenZ,
      0.019,
      screenTop - screenBottom,
      0.034,
      0.002,
    );
  }
  box(furniture, black, centre, screenBottom / 2, screenZ, screenW, screenBottom, 0.039);
  box(furniture, ember, centre, screenTop - 0.003, screenZ - 0.027, screenW - 0.025, 0.004, 0.012);

  // The left side as seen from the chair faces -X. The plane's local +X
  // points along +Z, keeping the lettering readable.
  const artZ = deskFront - 0.41,
    artY = 1.62,
    artHeight = 0.83,
    artWidth = 0.623;
  const frame = paint(0x121212, 0.42);
  box(
    furniture,
    frame,
    sideWall - 0.019,
    artY,
    artZ,
    0.036,
    artHeight + 0.04,
    artWidth + 0.04,
    0.003,
  );
  const print = add(
    furniture,
    new THREE.MeshStandardMaterial({ map: poster, roughness: 0.83 }),
    new THREE.PlaneGeometry(artWidth, artHeight),
    sideWall - 0.038,
    artY,
    artZ,
    0,
    -Math.PI / 2,
    0,
    true,
  );
  if (print) print.name = "Кабинет · Тренируйся!";

  const monitorX = dx - 0.15;
  const monitorZ = dz + 0.08;
  box(furniture, black, monitorX, dh + 0.013, monitorZ, 0.28, 0.026, 0.19, 0.006);
  box(furniture, black, monitorX, dh + 0.13, monitorZ + 0.029, 0.063, 0.24, 0.045, 0.004);
  box(furniture, black, monitorX, dh + 0.302, monitorZ, 0.621, 0.347, 0.039, 0.012);
  box(furniture, screen, monitorX, dh + 0.303, monitorZ - 0.022, 0.592, 0.317, 0.003);
  const keyX = monitorX + 0.023;
  const keyZ = deskFront + 0.119;
  box(furniture, black, keyX + 0.047, dh + 0.003, keyZ + 0.006, 0.63, 0.006, 0.205);
  box(furniture, ivory, keyX, dh + 0.011, keyZ, 0.408, 0.014, 0.124, 0.006);
  // Vary key widths inside the original keyboard footprint. Keep all keycaps
  // in the existing opaque batch, including the space bar and modifiers.
  for (let row = 0; row < 5; row++) {
    const widths = [
      [1.5, 1.5, 1, 6, 1, 1.5, 1, 1.5],
      [2, ...Array(11).fill(1), 2],
      [1.75, ...Array(11).fill(1), 2.25],
      [1.5, ...Array(12).fill(1), 1.5],
      [...Array(13).fill(1), 2],
    ][row];
    let offset = -7.5;
    for (const units of widths) {
      box(
        furniture,
        matte,
        keyX + (offset + units / 2) * 0.025,
        dh + 0.02,
        keyZ + (row - 2) * 0.022,
        units * 0.025 - 0.003,
        0.006,
        0.019,
      );
      offset += units;
    }
  }
  box(furniture, ivory, keyX + 0.294, dh + 0.019, keyZ + 0.003, 0.062, 0.025, 0.103, 0.012);

  box(furniture, black, keyX + 0.294, dh + 0.03, keyZ + 0.029, 0.0018, 0.002, 0.042);
  add(
    furniture,
    hardware,
    new THREE.CylinderGeometry(0.008, 0.008, 0.006, 14),
    keyX + 0.294,
    dh + 0.029,
    keyZ + 0.018,
    0,
    0,
    Math.PI / 2,
  );
  const pcX = dx + dw / 2 - 0.2;
  const pcZ = dz + 0.026;
  box(furniture, ivory, pcX, dh + 0.193, pcZ + 0.133, 0.228, 0.382, 0.042, 0.008);
  for (const offset of [-0.111, 0.111])
    box(furniture, ivory, pcX + offset, dh + 0.193, pcZ, 0.017, 0.388, 0.283, 0.004);
  for (const y of [dh + 0.018, dh + 0.374])
    box(furniture, ivory, pcX, y, pcZ, 0.237, 0.028, 0.292, 0.008);
  const fanGlow = new THREE.MeshBasicMaterial({ color: 0xe7d9d4 });
  for (let j = 0; j < 3; j++) {
    const y = dh + 0.081 + j * 0.112;
    add(
      furniture,
      black,
      new THREE.CylinderGeometry(0.051, 0.051, 0.012, 22),
      pcX,
      y,
      pcZ - 0.082,
      Math.PI / 2,
    );
    add(furniture, fanGlow, new THREE.TorusGeometry(0.044, 0.003, 6, 24), pcX, y, pcZ - 0.09);
  }
  box(furniture, glass, pcX, dh + 0.193, pcZ - 0.146, 0.214, 0.332, 0.005);
  const lampX = dx - dw / 2 + 0.29;
  const lampZ = dz + 0.078;
  add(
    furniture,
    black,
    new THREE.CylinderGeometry(0.059, 0.063, 0.012, 24),
    lampX,
    dh + 0.008,
    lampZ,
  );
  rod(furniture, black, v(lampX, dh + 0.014, lampZ), v(lampX, dh + 0.374, lampZ), 0.006);
  rod(
    furniture,
    black,
    v(lampX, dh + 0.374, lampZ),
    v(lampX + 0.125, dh + 0.374, lampZ - 0.043),
    0.005,
  );
  add(
    furniture,
    black,
    new THREE.CylinderGeometry(0.038, 0.055, 0.036, 20),
    lampX + 0.135,
    dh + 0.367,
    lampZ - 0.046,
  );

  const head = v(lampX + 0.135, dh + 0.349, lampZ - 0.046);
  add(
    furniture,
    ember,
    new THREE.CylinderGeometry(0.048, 0.048, 0.002, 24),
    head.x,
    head.y - 0.001,
    head.z,
  );
  add(
    furniture,
    hardware,
    new THREE.TorusGeometry(0.051, 0.0018, 6, 32),
    head.x,
    head.y,
    head.z,
    Math.PI / 2,
  );
  taskLight.position.copy(head).y -= 0.007;
  taskLight.target.position.set(head.x + 0.035, dh, head.z - 0.07);
  furnitureLights.add(taskLight, taskLight.target);
  const [cx, cz] = chair.position;
  const [cw, ch, cd] = chair.size;
  const seatY = 0.457;
  box(furniture, black, cx, seatY - 0.044, cz, cw * 0.81, 0.038, cd * 0.81, 0.011);
  box(furniture, leather, cx, seatY, cz + 0.03, cw * 0.83, 0.093, cd * 0.86, 0.038);
  box(
    furniture,
    leather,
    cx,
    (ch + seatY) / 2 + 0.006,
    cz - cd * 0.368,
    cw * 0.81,
    ch - seatY,
    0.113,
    0.04,
    -0.19,
  );
  for (const sx of [-1, 1]) {
    const x = cx + sx * cw * 0.452;
    const points = [
      v(x, 0.444, cz + 0.132),
      v(x, 0.622, cz + 0.127),
      v(x, 0.654, cz + 0.085),
      v(x, 0.654, cz - 0.173),
      v(x, 0.606, cz - 0.213),
    ];
    add(
      furniture,
      black,
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3(points, false, "centripetal"),
        16,
        0.009,
        7,
        false,
      ),
      0,
      0,
      0,
    );
    rod(
      furniture,
      stitch,
      v(cx + sx * cw * 0.272, seatY + 0.044, cz - 0.118),
      v(cx + sx * cw * 0.272, seatY + 0.044, cz + 0.205),
      0.0018,
    );
    rod(
      furniture,
      stitch,
      v(cx + sx * cw * 0.268, 0.564, cz - cd * 0.255),
      v(cx + sx * cw * 0.268, 0.895, cz - cd * 0.366),
      0.0017,
    );
  }
  add(furniture, hardware, new THREE.CylinderGeometry(0.023, 0.025, 0.315, 14), cx, 0.242, cz);
  add(furniture, black, new THREE.CylinderGeometry(0.04, 0.046, 0.123, 14), cx, 0.155, cz);
  for (let j = 0; j < 5; j++) {
    const a = (j * Math.PI * 2) / 5;
    const x = cx + Math.cos(a) * cw * 0.427;
    const z = cz + Math.sin(a) * cd * 0.427;
    rod(furniture, black, v(cx, 0.11, cz), v(x, 0.059, z), 0.017);
    add(
      furniture,
      black,
      new THREE.CylinderGeometry(0.023, 0.023, 0.035, 12),
      x,
      0.035,
      z,
      0,
      0,
      Math.PI / 2,
    );
  }

  const rug = paint(0x38312a, 0.96);
  const rugRadius = Math.min(0.67, deskFront - cz - 0.031, 3.075 - cx - 0.02);
  add(furniture, rug, new THREE.CylinderGeometry(rugRadius, rugRadius, 0.014, 88), cx, 0.009, cz);
  for (let j = 1; j <= 22; j++) {
    const fiber = j % 3 === 0 ? carcass : rug;
    add(
      furniture,
      fiber,
      new THREE.TorusGeometry((rugRadius * j) / 22 - 0.004, 0.0031, 4, 88),
      cx,
      0.016,
      cz,
      -Math.PI / 2,
    );
  }

  const headY = window.sill + window.height - 0.041;
  const blindW = right - left - 0.071;
  const blindX = (left + right) / 2;
  box(finishes, blinds, blindX, headY, windowFace + 0.017, blindW, 0.048, 0.068, 0.005);
  for (let j = 1; j <= 23; j++)
    box(
      finishes,
      blinds,
      blindX,
      headY - 0.028 - j * 0.039,
      windowFace + 0.014,
      blindW - 0.008,
      0.006,
      0.052,
      0,
      0.26,
    );
  box(finishes, blinds, blindX, headY - 0.944, windowFace + 0.009, blindW, 0.029, 0.058, 0.004);
  for (const x of [blindX, left + 0.16, right - 0.16])
    rod(
      finishes,
      blinds,
      v(x, headY - 0.02, windowFace - 0.01),
      v(x, headY - 0.94, windowFace - 0.01),
      0.0018,
    );

  // Centre the two columns in the clear span from the wardrobe to the side wall.
  const lampY = spec.parameters.groundHeight - 0.08;
  const midZ = (windowFace + Math.min(...room.polygon.map(([, z]) => z))) / 2;

  for (const x of [centre - 0.4, centre + 0.4]) {
    for (const z of [midZ - 1.115, midZ, midZ + 1.115]) {
      add(finishes, shell, new THREE.CylinderGeometry(0.045, 0.045, 0.16, 32), x, lampY, z);
      add(
        finishes,
        warmWhite,
        new THREE.CylinderGeometry(0.033, 0.033, 0.004, 32),
        x,
        lampY - 0.079,
        z,
      );
      const spot = new THREE.SpotLight(0xffe6ce, 3.8, 3.6, 0.47, 0.77, 2);
      spot.position.set(x, lampY - 0.082, z);
      spot.target.position.set(x, 0, z);
      ceilingLights.add(spot, spot.target);
    }
  }
  const deskLight = new THREE.PointLight(0xffc081, 0.36, 0.68, 2);
  deskLight.position.set(centre, dh - 0.111, screenZ - 0.12);
  furnitureLights.add(deskLight);

  for (const [group, byMaterial] of batches)
    for (const [material, geometries] of byMaterial) {
      const merged = mergeGeometries(geometries);
      if (!merged) {
        for (const geometry of geometries) emit(group, material, geometry);
        continue;
      }
      const mesh = emit(group, material, merged);
      if (mesh.castShadow) rememberContactParts(mesh, geometries);
      for (const geometry of geometries) geometry.dispose();
    }
  for (const item of [wardrobe, desk, chair]) replacedIds.add(item.id);
  return { furniture, finishes, lights, replacedIds, ceilingLights, furnitureLights };
}
