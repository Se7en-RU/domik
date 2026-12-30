import originalSpec from "../lib/house.json";
import { garageWalls, stairLayout, stairDividerTop } from "../lib/layout.mjs";

export type DimensionWall = {
  id: string;
  a: [number, number];
  b: [number, number];
  t: number;
  floor: number;
  component?: string;
  roomId?: string;
  roomName?: string;
  number?: number;
  wallIds?: string[];
  thicknesses?: number[];
  roofZone?: string;
  height?: number;
  openings?: Array<{
    id: string;
    start: number;
    width: number;
    sill: number;
    height: number;
    kind?: string;
    note?: string;
  }>;
};
export const wallLength = (w: DimensionWall) => Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]);
export const wallPoint = (w: DimensionWall, distance: number): [number, number] => {
  const len = wallLength(w),
    t = len ? distance / len : 0;
  return [w.a[0] + (w.b[0] - w.a[0]) * t, w.a[1] + (w.b[1] - w.a[1]) * t];
};
export const wallSet = (spec: typeof originalSpec): DimensionWall[] => {
  const stair = stairLayout(spec);
  const generated: DimensionWall[] = [
    ...garageWalls(spec),
    {
      id: "F1-W13-DIVIDER",
      a: [stair.turnX, stair.z + stair.lowerWidth + stair.dividerThickness / 2],
      b: [stair.entryX, stair.z + stair.lowerWidth + stair.dividerThickness / 2],
      t: stair.dividerThickness,
      floor: 1,
      component: "stair",
      height: stairDividerTop(stair, stair.entryX),
    },
  ];
  const walls: DimensionWall[] = spec.walls.map((wall) => ({
    ...wall,
    a: [wall.a[0], wall.a[1]],
    b: [wall.b[0], wall.b[1]],
  }));
  return [...walls, ...generated];
};
