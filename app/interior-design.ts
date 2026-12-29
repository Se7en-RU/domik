/** A decoration layer. Room geometry, openings and built-ins never come from a preset. */
export const FURNITURE_CATALOG = {
  sofa: { label: "Диван", width: 2, depth: 0.88, height: 0.85, color: "#A89684" },
  armchair: { label: "Кресло", width: 0.75, depth: 0.76, height: 0.85, color: "#9B745D" },
  table: { label: "Стол", width: 1.4, depth: 0.8, height: 0.75, color: "#98704D" },
  chair: { label: "Стул", width: 0.48, depth: 0.5, height: 0.85, color: "#86715D" },
  bed: { label: "Кровать", width: 1.6, depth: 2.05, height: 0.88, color: "#D5C9B8" },
  cabinet: { label: "Шкаф", width: 1, depth: 0.55, height: 2, color: "#AF8A64" },
  rug: { label: "Ковёр", width: 1.6, depth: 2.3, height: 0.015, color: "#A29A88" },
  lamp: { label: "Торшер", width: 0.35, depth: 0.35, height: 1.55, color: "#D0B185" },
  bench: { label: "Скамья", width: 1.1, depth: 0.42, height: 0.46, color: "#AD8860" },
  custom: { label: "Другой предмет", width: 0.7, depth: 0.5, height: 0.6, color: "#B3A58F" },
} as const;

export type FurnitureKind = keyof typeof FURNITURE_CATALOG;
export type FurnitureItem = {
  id: string;
  kind: FurnitureKind;
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  rotation: number;
  color: string;
};
export type RoomDesign = {
  walls?: string;
  floor?: string;
  ceiling?: string;
  furniture: FurnitureItem[];
};
export type InteriorDesign = { version: 1; rooms: Record<string, RoomDesign> };
export type DesignRoom = { id: string; name?: string; polygon: readonly (readonly number[])[] };
export const OFFICE_GRAY = "#888785";
export const EMPTY_DESIGN: InteriorDesign = { version: 1, rooms: {} };
export const DESIGN_STORAGE_KEY = "domik-interior-v1";
const EPS = 1e-8;

function area(a: readonly number[], b: readonly number[], c: readonly number[]) {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

function contains(polygon: DesignRoom["polygon"], x: number, z: number) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i],
      b = polygon[j];
    if (
      Math.abs(area(a, b, [x, z])) <= EPS &&
      x >= Math.min(a[0], b[0]) - EPS &&
      x <= Math.max(a[0], b[0]) + EPS &&
      z >= Math.min(a[1], b[1]) - EPS &&
      z <= Math.max(a[1], b[1]) + EPS
    )
      return true;
    if (a[1] > z !== b[1] > z && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0])
      inside = !inside;
  }
  return inside;
}

/** Tests the rotated footprint, not just its center. Positive rotation matches Three.js Y. */
export function furnitureFitsRoom(
  item: Pick<FurnitureItem, "x" | "z" | "width" | "depth" | "rotation">,
  room: DesignRoom,
) {
  if (
    room.polygon.length < 3 ||
    ![item.x, item.z, item.width, item.depth, item.rotation].every(Number.isFinite) ||
    item.width <= 0 ||
    item.depth <= 0
  )
    return false;
  const r = (item.rotation * Math.PI) / 180;
  const c = Math.cos(r),
    s = Math.sin(r);
  const corners = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([u, v]) => {
    const x = (u * item.width) / 2,
      z = (v * item.depth) / 2;
    return [item.x + x * c + z * s, item.z - x * s + z * c];
  });
  if (!corners.every(([x, z]) => contains(room.polygon, x, z))) return false;
  // A concave notch can pass through an edge even if all four corners are inside.
  return corners.every((a, i) => {
    const b = corners[(i + 1) % 4];
    if (!contains(room.polygon, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2)) return false;
    return room.polygon.every((p, j) => {
      const q = room.polygon[(j + 1) % room.polygon.length];
      return !(
        area(a, b, p) * area(a, b, q) < -(EPS ** 2) && area(p, q, a) * area(p, q, b) < -(EPS ** 2)
      );
    });
  });
}

function fail(message: string): never {
  throw new Error(message);
}
function record(value: unknown, where: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    fail(`${where}: ожидается объект.`);
  return value as Record<string, unknown>;
}
function keys(value: Record<string, unknown>, allowed: readonly string[], where: string) {
  for (const key of Object.keys(value))
    if (!allowed.includes(key)) fail(`${where}: неизвестное поле «${key}».`);
}
function color(value: unknown, where: string) {
  if (typeof value !== "string" || !/^#[0-9a-f]{6}$/i.test(value))
    fail(`${where}: укажи цвет в формате #RRGGBB.`);
  return value.toUpperCase();
}
function bounded(value: unknown, min: number, max: number, where: string) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max)
    fail(`${where}: ожидается число от ${min} до ${max}.`);
  return value;
}

export function parseInteriorDesign(text: string, rooms: readonly DesignRoom[]): InteriorDesign {
  if (text.length > 200_000) fail("Файл дизайна слишком большой (максимум 200 000 символов).");
  // Also accept a single fenced JSON block copied directly from a chat.
  const source = text.trim();
  const fenced = /^\x60{3}(?:json)?[\t ]*\r?\n([\s\S]*?)\r?\n\x60{3}$/i.exec(source);
  let raw: unknown;
  try {
    raw = JSON.parse(fenced?.[1] ?? source);
  } catch {
    fail("Не удалось прочитать JSON дизайна. Проверьте формат файла.");
  }
  const doc = record(raw, "Дизайн");
  keys(doc, ["version", "rooms"], "Дизайн");
  if (doc.version !== 1) fail("Поддерживается только версия дизайна 1.");
  const roomIndex = new Map(rooms.map((room) => [room.id, room]));
  const result: InteriorDesign = { version: 1, rooms: {} };
  const entryMap = record(doc.rooms, "rooms");
  for (const [id, value] of Object.entries(entryMap)) {
    const room = roomIndex.get(id);
    if (!room || ["__proto__", "constructor", "prototype"].includes(id))
      fail(`Неизвестная комната «${id}».`);
    const style = record(value, id);
    keys(style, ["walls", "floor", "ceiling", "furniture"], id);
    if (!Array.isArray(style.furniture) || style.furniture.length > 80)
      fail(`${id}: ожидается список до 80 предметов мебели.`);
    const seen = new Set<string>();
    const roomDesign: RoomDesign = {
      furniture: style.furniture.map((entry, i) => {
        const name = `${id}, предмет ${i + 1}`;
        const item = record(entry, name);
        keys(item, ["id", "kind", "x", "z", "width", "depth", "height", "rotation", "color"], name);
        const itemId = item.id,
          kind = item.kind;
        if (typeof itemId !== "string" || !/^[a-z0-9_-]{1,60}$/i.test(itemId) || seen.has(itemId))
          fail(`${name}: нужен уникальный ID латиницей (буквы, цифры, дефис или подчёркивание).`);
        if (typeof kind !== "string" || !Object.hasOwn(FURNITURE_CATALOG, kind))
          fail(`${name}: неизвестный тип мебели.`);
        seen.add(itemId);
        const validated: FurnitureItem = {
          id: itemId,
          kind: kind as FurnitureKind,
          x: bounded(item.x, -100, 100, `${name}, x`),
          z: bounded(item.z, -100, 100, `${name}, z`),
          width: bounded(item.width, 0.01, 12, `${name}, ширина`),
          depth: bounded(item.depth, 0.01, 12, `${name}, глубина`),
          height: bounded(item.height, 0.005, 5, `${name}, высота`),
          rotation: (bounded(item.rotation, -360, 360, `${name}, поворот`) + 360) % 360,
          color: color(item.color, `${name}, цвет`),
        };
        if (!furnitureFitsRoom(validated, room)) fail(`${name} выходит за границы комнаты.`);
        return validated;
      }),
    };
    for (const surface of ["walls", "floor", "ceiling"] as const) {
      if (style[surface] !== undefined)
        roomDesign[surface] = color(style[surface], `${id}, ${surface}`);
    }
    result.rooms[id] = roomDesign;
  }
  return result;
}

export function serializeInteriorDesign(design: InteriorDesign) {
  return JSON.stringify(design, null, 2) + "\n";
}

export function interiorPrompt(room: DesignRoom) {
  return [
    `Возьми прикреплённый рендер как референс для комнаты ${room.name ?? room.id} (${room.id}).`,
    "Верни только JSON версии 1 для просмотрщика «Домик». Рендер не является источником обмеров: не меняй стены, проёмы, пол или высоту помещения. Не угадывай точное положение по одному кадру.",
    `Контур комнаты в глобальных метрах [x,z]: ${JSON.stringify(room.polygon)}. X направлен вправо, Z вниз на плане.`,
    "Поля walls/floor/ceiling необязательные, только цвета #RRGGBB. Предметы задаются центром x,z, размерами width/depth/height в метрах и поворотом вокруг Y rotation в градусах. Полный прямоугольник каждого предмета должен оказаться внутри контура; оставь свободными проходы и двери. Если положение неясно, лучше не включай такой предмет.",
    `Допустимые kind: ${Object.keys(FURNITURE_CATALOG).join(", ")}. Каждый предмет содержит id (уникальный латинский), kind, x, z, width, depth, height, rotation, color. Оттенки и габариты предметов приблизительные, их проверит человек.`,
    `Пример структуры (добавь предметы при достаточной уверенности): ${JSON.stringify({ version: 1, rooms: { [room.id]: { walls: "#E8E1D8", floor: "#AD8C68", ceiling: "#F6F4EF", furniture: [] } } })}`,
  ].join("\n\n");
}
