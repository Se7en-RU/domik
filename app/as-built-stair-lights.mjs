import * as THREE from "three";
import { stairLayout } from "../lib/layout.mjs";

const label = "Вывод под подсветку ступени";

/** Observed leads only. Riser numbers include the half-landing and upper floor. */
export function stairLightAnchors(spec) {
  const stair = stairLayout(spec);
  if (stair.lowerTreads !== 10 || stair.upperTreads !== 9) return [];
  const lower = [3, 4, 5, 6, 7, 8, 9, 11];
  const upper = [14, 15, 16, 17, 18, 19, 20, 21];
  return [
    ...lower.map((riser) => ({
      riser,
      flight: "lower",
      approach: 1,
      inward: 1,
      x: stair.entryX - (riser - 1) * stair.lowerGoing,
      y: riser * stair.rise,
      z: stair.lowerZ,
    })),
    ...upper.map((riser) => ({
      riser,
      flight: "upper",
      approach: -1,
      inward: -1,
      x: stair.turnX + (riser - 12) * stair.upperGoing,
      y: riser * stair.rise,
      z: stair.upperZ + stair.upperWidth,
    })),
  ];
}

export function createAsBuiltStairLights(spec) {
  const group = new THREE.Group();
  group.name = "STAIR-OBSERVED-LIGHT-LEADS";
  const anchors = stairLightAnchors(spec);
  if (!anchors.length) return group;
  const cable = new THREE.MeshStandardMaterial({ color: 0xe7dec8, roughness: 0.88 });
  for (const { riser, flight, approach, inward, x, y, z } of anchors) {
    // At the right concrete riser edge, immediately below the existing nose.
    // The short curve is a visual annotation: not a measured cable length.
    const curve = new THREE.CatmullRomCurve3(
      [
        [0.002, -0.02, 0.012],
        [0.014, -0.034, 0.018],
        [0.023, -0.065, 0.034],
        [0.016, -0.076, 0.05],
      ].map(([dx, dy, dz]) => new THREE.Vector3(dx * approach, dy, dz * inward)),
      false,
    );
    const lead = new THREE.Mesh(new THREE.TubeGeometry(curve, 9, 0.003, 5, false), cable);
    const info = { floor: 1, roomId: "F1-STAIR", riser, flight, label };
    lead.position.set(x, y, z);
    lead.name = "OBS-STAIR-LIGHT-" + riser;
    lead.userData = { ...info, kind: "observed-stair-lead" };
    group.add(lead);
  }
  return group;
}
