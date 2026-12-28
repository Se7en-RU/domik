// Approximate from the supplied map. +Z points towards the entrance, -Z towards the kitchen.
export const entranceBearing = 33;
export const times = {
  morning: {
    name: "Утро",
    az: 95,
    el: 17,
    sun: 0xffce95,
    power: 4.7,
    sky: 0x6498cc,
    horizon: 0xffe6ca,
    fill: 0.78,
  },
  day: {
    name: "День",
    az: 180,
    el: 31,
    sun: 0xffefcf,
    power: 5.9,
    sky: 0x427fc0,
    horizon: 0xd3e5ef,
    fill: 1,
  },
  sunset: {
    name: "Закат",
    az: 259,
    el: 9,
    sun: 0xff974d,
    power: 3.85,
    sky: 0x626fa9,
    horizon: 0xffb079,
    fill: 0.46,
  },
  evening: {
    name: "Вечер",
    az: 277,
    el: 3,
    sun: 0xff8664,
    power: 0,
    sky: 0x25335e,
    horizon: 0x9484a1,
    fill: 0.16,
  },
  night: {
    name: "Ночь",
    az: 295,
    el: 24,
    sun: 0xa1baff,
    power: 0.085,
    sky: 0x09112a,
    horizon: 0x263855,
    fill: 0.033,
  },
};
export type Time = keyof typeof times;
export function solarVector(time: Time): [number, number, number] {
  const { az, el } = times[time],
    a = ((az - entranceBearing) * Math.PI) / 180,
    e = (el * Math.PI) / 180;
  return [-Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)];
}
export type Lighting = { time: Time; switches: Record<string, boolean> };
export function lit({ time, switches }: Lighting, id: string) {
  return (
    switches[id] ??
    (time === "evening" ||
      time === "night" ||
      ["F1-OFFICE", "F1-GARAGE", "F1-KITCHEN", "F2-BED"].includes(id))
  );
}
export function photoSize(aspect: number, edge: number) {
  return [
    Math.max(1, Math.round(edge * Math.min(1, aspect))),
    Math.max(1, Math.round(edge * Math.min(1, 1 / aspect))),
  ];
}

// Fixed-size render buffers keep the GPU allocations stable on the last row.
// The halo covers three 5×5 passes at steps 1, 2 and 4 (radius 14).
export function traceLayout(width: number, height: number) {
  const pad = 16;
  const columns = Math.ceil(width / 1280),
    rows = Math.ceil(height / 1280);
  const strideX = Math.ceil(width / columns),
    strideY = Math.ceil(height / rows);
  const tiles = Array.from({ length: columns * rows }, (_, i) => {
    const x = (i % columns) * strideX,
      y = Math.floor(i / columns) * strideY;
    return { x, y, width: Math.min(strideX, width - x), height: Math.min(strideY, height - y) };
  });
  return { tiles, pad, bufferWidth: strideX + 2 * pad, bufferHeight: strideY + 2 * pad };
}
