import { type Capture } from "./photo";

export type Floor = "all" | "1" | "2";
export type View = "orbit" | "walk" | "plan" | "front" | "dimensions";
export type BedroomShot = "bed" | "tv";
export const BEDROOM = "F2-BED";
export const referenceViews = {
  "F1-KITCHEN": { label: "Кухня", from: [4.23, 2.48], toward: [8.52, 1.33, 1.93] },
  "F1-OFFICE": { label: "Кабинет", from: [2.91, 7.53], toward: [0.98, 1.44, 9.0] },
  "F1-BOILER": { label: "Бойлерная", from: [5.92, 6.83], toward: [8.68, 1.08, 6.2] },
  "F1-GARAGE": { label: "Гараж", from: [9.28, 13.94], toward: [9.78, 0.9, 8.35] },
} as const;
export type ReferenceView = keyof typeof referenceViews;
export const isReferenceView = (id: string): id is ReferenceView =>
  Object.hasOwn(referenceViews, id);
export type SceneAPI = {
  home: () => void;
  focus: (id: string) => void;
  floor: (floor: Floor) => void;
  bedroomShot: (shot: BedroomShot) => void;
  referenceShot: (id: ReferenceView) => void;
  capture: Capture;
  canTrace: boolean;
  preview: (canvas: HTMLCanvasElement, ev: number) => void;
  measure: () => void;
  clearMeasure: () => void;
};
export const ru = (n: number, d = 2) =>
  n.toLocaleString("ru-RU", { maximumFractionDigits: d, minimumFractionDigits: d });
export const save = (data: Blob, name: string) => {
  const u = URL.createObjectURL(data),
    a = document.createElement("a");
  a.href = u;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(u), 5000);
};
