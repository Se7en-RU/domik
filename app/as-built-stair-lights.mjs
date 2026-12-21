import { stairLayout } from "../lib/layout.mjs";

/** Historical rough-in positions only. The finished LED strips supersede exposed wire markers.
 *  Riser numbers include the half-landing and upper floor. */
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
