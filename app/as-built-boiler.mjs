import * as THREE from "three";

/**
 * Approximate visual inventory of exposed equipment. The mounting wall is identified
 * by the doorway sightline; proportions and offsets are not measured. No labels,
 * concealed services or complete hydraulic / electrical paths are inferred.
 */
export function createAsBuiltBoiler(spec) {
  const group = new THREE.Group();
  group.name = "F1-BOILER-OBSERVED";
  group.userData = { kind: "observed-equipment", floor: 1, roomId: "F1-BOILER" };
  const room = spec.rooms.find(({ id }) => id === group.userData.roomId);
  const wall = spec.walls.find(({ id }) => id === "F1-W03");
  const window = wall?.openings?.find(({ id }) => id === "F1-WIN05");
  if (!room || !wall || !window) return group;

  // Local x runs toward the garage wall, local +z points into the room.
  const windowEnd = wall.a[1] + window.start + window.width;
  const roomEnd = Math.max(...room.polygon.map(([, z]) => z));
  if (roomEnd - windowEnd < 1.65) return group;
  group.position.set(wall.a[0] - wall.t / 2 - 0.008, 0, (windowEnd + roomEnd) / 2);
  group.rotation.y = -Math.PI / 2;

  const coating = (color, roughness = 0.63, metalness = 0) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness });
  const enamel = coating(0xecebe6);
  const pale = coating(0xdedfdc);
  const plastic = coating(0x333637);
  const red = coating(0xb72d32, 0.49);
  const blue = coating(0x365877);
  const pipe = coating(0xc4c5be);
  const metal = coating(0x90918a, 0.5, 0.25);

  function mesh(name, geometry, material, x, y, z) {
    const part = new THREE.Mesh(geometry, material);
    part.name = `F1-BOILER-${name}`;
    part.position.set(x, y, z);
    part.userData = { ...group.userData };
    part.castShadow = true;
    part.receiveShadow = true;
    group.add(part);
    return part;
  }
  const box = (name, x, y, z, w, h, d, material) =>
    mesh(name, new THREE.BoxGeometry(w, h, d), material, x, y, z);
  const vertical = (name, x, y, z, length, radius, material) =>
    mesh(name, new THREE.CylinderGeometry(radius, radius, length, 14), material, x, y, z);
  const lateral = (name, x, y, z, length, radius, material) => {
    const piece = vertical(name, x, y, z, length, radius, material);
    piece.rotation.z = Math.PI / 2;
    return piece;
  };

  box("CASE-LEFT", -0.46, 1.57, 0.14, 0.41, 0.72, 0.25, enamel);
  box("LEFT-FASCIA", -0.46, 1.28, 0.269, 0.32, 0.064, 0.012, plastic);
  box("CASE-RIGHT", 0.29, 1.52, 0.105, 0.25, 0.61, 0.18, pale);
  box("RIGHT-FASCIA", 0.357, 1.36, 0.197, 0.031, 0.104, 0.009, plastic);
  mesh("VESSEL", new THREE.CapsuleGeometry(0.103, 0.106, 6, 20), red, -0.055, 1.44, 0.126);

  // Exposed straight segments only: no inferred connections behind cases or walls.
  const lightRuns = [
    [-0.59, 1.06, 0.29],
    [-0.41, 1.11, 0.19],
    [-0.05, 1.17, 0.23],
    [0.26, 1.06, 0.29],
  ];
  lightRuns.forEach(([x, y, span], i) =>
    vertical(`EXPOSED-DROP-${i}`, x, y, 0.063, span, 0.012, pipe),
  );
  lateral("EXPOSED-UPPER-RUN", -0.29, 0.914, 0.063, 0.6, 0.012, pipe);
  lateral("EXPOSED-LOWER-RUN", -0.105, 0.77, 0.059, 0.95, 0.012, pipe);
  vertical("RIGHT-SHORT-DROP", 0.37, 1.111, 0.055, 0.19, 0.014, plastic);
  lateral("RIGHT-SHORT-TURN", 0.435, 1.022, 0.055, 0.14, 0.014, plastic);

  // A small exposed distribution assembly: individual outlets are representative.
  box("MANIFOLD-BACKPLATE", -0.005, 0.36, 0.027, 1.22, 0.4, 0.042, pale);
  lateral("HEADER-LEFT", -0.44, 0.42, 0.09, 0.29, 0.023, metal);
  lateral("HEADER-RIGHT", 0.305, 0.41, 0.09, 0.54, 0.024, metal);
  [-0.55, -0.45, -0.35].forEach((x, i) => {
    vertical(`LEFT-SUPPLY-${i}`, x, 0.31, 0.096, 0.16, 0.017, red);
    vertical(`LEFT-RETURN-${i}`, x, 0.15, 0.096, 0.115, 0.016, blue);
  });
  [0.105, 0.19, 0.275, 0.36, 0.445, 0.53].forEach((x, i) => {
    vertical(`RIGHT-DROP-${i}`, x, 0.24, 0.096, 0.27, 0.014, red);
    vertical(`RIGHT-HEADER-END-${i}`, x, 0.45, 0.096, 0.069, 0.016, blue);
  });

  return group;
}
