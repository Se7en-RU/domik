import React, { useEffect, useRef, useState } from "react";
import { Copy, Download, ImagePlus, Paintbrush, Plus, Trash2, Upload, X } from "lucide-react";
import {
  FURNITURE_CATALOG,
  furnitureFitsRoom,
  interiorPrompt,
  parseInteriorDesign,
  type DesignRoom,
  type FurnitureItem,
  type FurnitureKind,
  type InteriorDesign,
  type RoomDesign,
} from "./interior-design";

type Room = DesignRoom & { floor: number; name: string; label: readonly number[] };
type Surface = "walls" | "floor" | "ceiling";
const fields: [Surface, string, string][] = [
  ["walls", "Стены", "#e8edf0"],
  ["floor", "Пол", "#b6c9d3"],
  ["ceiling", "Потолок", "#b2c9d8"],
];
const numberFields = [
  ["x", "X, м"],
  ["z", "Z, м"],
  ["width", "Ширина, м"],
  ["depth", "Глубина, м"],
  ["height", "Высота, м"],
  ["rotation", "Поворот, °"],
] as const;
const fallback: RoomDesign = { furniture: [] };
const round = (n: number) => Math.round(n * 1000) / 1000;

function paletteFrom(img: HTMLImageElement) {
  const c = document.createElement("canvas");
  c.width = c.height = 40;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) return [];
  ctx.drawImage(img, 0, 0, 40, 40);
  const bytes = ctx.getImageData(0, 0, 40, 40).data;
  const bins = new Map<number, [number, number, number, number]>();
  for (let i = 0; i < bytes.length; i += 4) {
    if (bytes[i + 3] < 128) continue;
    const [r, g, b] = [bytes[i], bytes[i + 1], bytes[i + 2]];
    const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
    const bin = bins.get(key) ?? [0, 0, 0, 0];
    bin[0] += r;
    bin[1] += g;
    bin[2] += b;
    bin[3]++;
    bins.set(key, bin);
  }
  const picked: number[][] = [];
  for (const [r, g, b, count] of [...bins.values()].sort((a, b) => b[3] - a[3])) {
    const color = [r, g, b].map((v) => Math.round(v / count));
    if (picked.some((v) => Math.hypot(...v.map((x, i) => x - color[i])) < 38)) continue;
    picked.push(color);
    if (picked.length === 5) break;
  }
  return picked.map((c) => "#" + c.map((v) => v.toString(16).padStart(2, "0")).join(""));
}

export function DesignPanel({
  rooms,
  selected,
  onRoom,
  design,
  onChange,
  onClose,
  onDownload,
  showOriginal,
  onShowOriginal,
}: {
  rooms: readonly Room[];
  selected: string;
  onRoom: (id: string) => void;
  design: InteriorDesign;
  onChange: (design: InteriorDesign) => void;
  onClose: () => void;
  onDownload: () => void;
  showOriginal: boolean;
  onShowOriginal: (value: boolean) => void;
}) {
  const designs = rooms.filter((r) => !r.id.endsWith("STAIR"));
  const room = designs.find((r) => r.id === selected) ?? designs[0];
  const current = design.rooms[room.id] ?? fallback;
  const [kind, setKind] = useState<FurnitureKind>("sofa");
  const [itemId, setItemId] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [paste, setPaste] = useState("");
  const [manualPrompt, setManualPrompt] = useState(false);
  const [references, setReferences] = useState<Record<string, string>>({});
  const urls = useRef(new Map<string, string>());
  const reference = references[room.id] ?? "";
  const focusHeading = useRef<HTMLHeadingElement>(null);
  const [palette, setPalette] = useState<string[]>([]);
  const [surface, setSurface] = useState<Surface>("walls");
  const item = current.furniture.find((f) => f.id === itemId);
  useEffect(() => {
    focusHeading.current?.focus();
    return () => {
      urls.current.forEach((value) => URL.revokeObjectURL(value));
    };
  }, []);
  useEffect(() => {
    setItemId("");
    setManualPrompt(false);
    setError("");
    setPalette([]);
  }, [room.id]);

  const update = (style: RoomDesign) => {
    onChange({ ...design, rooms: { ...design.rooms, [room.id]: style } });
  };
  const setColor = (k: Surface, v?: string) => {
    const next = { ...current };
    if (v) next[k] = v;
    else delete next[k];
    update(next);
  };
  const commitItem = (next: FurnitureItem) => {
    try {
      const proposed = {
        ...current,
        furniture: current.furniture.map((f) => (f.id === next.id ? next : f)),
      };
      const checked = parseInteriorDesign(
        JSON.stringify({ version: 1, rooms: { [room.id]: proposed } }),
        rooms,
      );
      update(checked.rooms[room.id]);
      setError("");
    } catch (e) {
      setError(String((e as Error).message));
    }
  };
  const add = () => {
    if (current.furniture.length >= 80) {
      setError("В варианте комнаты уже 80 предметов.");
      return;
    }
    const { width, depth, height, color } = FURNITURE_CATALOG[kind];
    const draft: FurnitureItem = {
      id: `item-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      kind,
      width,
      depth,
      height,
      color,
      x: round(room.label[0]),
      z: round(room.label[1]),
      rotation: 0,
    };
    const candidates = [
      room.label,
      ...Array.from({ length: 14 }, (_, i) =>
        room.polygon.map(([x, z]) => [
          room.label[0] + ((x - room.label[0]) * (i + 1)) / 15,
          room.label[1] + ((z - room.label[1]) * (i + 1)) / 15,
        ]),
      ).flat(),
    ];
    const target = candidates.find(([x, z]) =>
      [0, 90].some((rotation) =>
        furnitureFitsRoom({ ...draft, x: round(x), z: round(z), rotation }, room),
      ),
    );
    if (!target) {
      setError("Предмет таких размеров здесь не помещается. Выбери другой.");
      return;
    }
    [draft.x, draft.z] = target.map(round);
    if (!furnitureFitsRoom(draft, room)) draft.rotation = 90;
    update({ ...current, furniture: [...current.furniture, draft] });
    onRoom(room.id);
    setItemId(draft.id);
    setError("");
  };
  const loadDesign = (source: string) => {
    try {
      const imported = parseInteriorDesign(source, rooms);
      onChange({ ...design, rooms: { ...design.rooms, ...imported.rooms } });
      const first = Object.keys(imported.rooms)[0];
      if (first) onRoom(first);
      setMessage(
        first ? "Дизайн применён. Проверь расстановку в 3D." : "В JSON нет вариантов комнат.",
      );
      setError("");
      setItemId("");
    } catch (e) {
      setError((e as Error).message);
      setMessage("");
    }
  };
  const pickReference = (file?: File) => {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp|gif|avif)$/.test(file.type) || file.size > 20 * 1024 * 1024) {
      setError("Выбери изображение JPEG, PNG, WebP, GIF или AVIF до 20 МБ.");
      return;
    }
    const next = URL.createObjectURL(file);
    const old = urls.current.get(room.id);
    if (old) URL.revokeObjectURL(old);
    urls.current.set(room.id, next);
    setPalette([]);
    setReferences((previous) => ({ ...previous, [room.id]: next }));
    setError("");
  };
  const xs = room.polygon.map(([x]) => x),
    zs = room.polygon.map(([, z]) => z);
  const x = Math.min(...xs) - 0.18,
    z = Math.min(...zs) - 0.18;
  const width = Math.max(...xs) - x + 0.18,
    depth = Math.max(...zs) - z + 0.18;

  return (
    <aside className="design-panel" aria-label="Студия интерьера">
      <header className="design-heading">
        <Paintbrush size={19} />
        <div>
          <small>ДОМИК · ПРОЕКТ РЕМОНТА</small>
          <h2 ref={focusHeading} tabIndex={-1}>
            Студия интерьера
          </h2>
        </div>
        <button
          type="button"
          className="icon-button"
          title="Закрыть студию"
          aria-label="Закрыть студию"
          onClick={onClose}
        >
          <X size={20} />
        </button>
      </header>
      <label className="design-room">
        Комната
        <select value={room.id} onChange={(e) => onRoom(e.target.value)}>
          {designs.map((r) => (
            <option key={r.id} value={r.id}>
              {r.floor} этаж · {r.name.replace(/ · [12] этаж$/, "")}
            </option>
          ))}
        </select>
      </label>
      <div className="design-body">
        <section>
          <h3>Отделка</h3>
          <div className="design-surfaces">
            {fields.map(([key, title, initial]) => (
              <div key={key}>
                <label>
                  <input
                    aria-label={title}
                    type="color"
                    value={current[key] ?? initial}
                    onChange={(e) => setColor(key, e.target.value)}
                  />
                  {title}
                </label>
                {current[key] && (
                  <button
                    className="design-clear"
                    type="button"
                    aria-label={`Сбросить цвет: ${title}`}
                    onClick={() => setColor(key)}
                  >
                    Сбросить
                  </button>
                )}
              </div>
            ))}
          </div>
          <small>Цвет потолка виден в прогулке или с включённым потолком.</small>
        </section>
        <section>
          <h3>Мебель</h3>
          <label className="design-original">
            <input
              type="checkbox"
              checked={showOriginal}
              onChange={(e) => onShowOriginal(e.currentTarget.checked)}
            />{" "}
            Показывать исходную мебель
          </label>
          <div className="design-row">
            <select
              aria-label="Тип мебели"
              value={kind}
              onChange={(e) => setKind(e.target.value as FurnitureKind)}
            >
              {Object.entries(FURNITURE_CATALOG).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
            <button type="button" onClick={add}>
              <Plus size={16} /> Добавить
            </button>
          </div>
          {current.furniture.length > 0 && (
            <>
              <select
                className="design-list"
                aria-label="Предмет для редактирования"
                value={itemId}
                onChange={(e) => setItemId(e.target.value)}
              >
                <option value="">Выбери предмет</option>
                {current.furniture.map((f, index) => (
                  <option key={f.id} value={f.id}>
                    {index + 1}. {FURNITURE_CATALOG[f.kind].label}
                  </option>
                ))}
              </select>
              <svg
                className={`design-plan${item ? " is-placement" : ""}`}
                viewBox={`${x} ${z} ${width} ${depth}`}
                aria-label="План размещения мебели"
                onClick={(event) => {
                  if (!item) return;
                  const svg = event.currentTarget,
                    matrix = svg.getScreenCTM();
                  if (!matrix) return;
                  const p = svg.createSVGPoint();
                  p.x = event.clientX;
                  p.y = event.clientY;
                  const q = p.matrixTransform(matrix.inverse());
                  commitItem({ ...item, x: round(q.x), z: round(q.y) });
                }}
              >
                <polygon
                  points={room.polygon.map((p) => p.join(",")).join(" ")}
                  fill={current.floor ?? "#e5edf1"}
                  stroke="#708995"
                  strokeWidth="0.025"
                />
                {current.furniture.map((f) => (
                  <rect
                    key={f.id}
                    x={f.x - f.width / 2}
                    y={f.z - f.depth / 2}
                    width={f.width}
                    height={f.depth}
                    fill={f.color}
                    stroke={f.id === itemId ? "#196583" : "#516779"}
                    strokeWidth={f.id === itemId ? 0.06 : 0.02}
                    transform={`rotate(${-f.rotation} ${f.x} ${f.z})`}
                    onClick={(e) => {
                      if (f.id !== itemId) {
                        e.stopPropagation();
                        setItemId(f.id);
                      }
                    }}
                  />
                ))}
              </svg>
            </>
          )}
          {item && (
            <>
              <small>Нажми на план, чтобы поставить выбранный предмет.</small>
              <div className="design-numbers">
                {numberFields.map(([key, title]) => (
                  <label key={`${item.id}:${key}:${item[key]}`}>
                    {title}
                    <input
                      type="number"
                      step={key === "rotation" ? 5 : 0.05}
                      defaultValue={item[key]}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") e.currentTarget.blur();
                      }}
                      onBlur={(e) => {
                        const value = e.currentTarget.valueAsNumber;
                        if (value !== item[key]) {
                          e.currentTarget.value = String(item[key]);
                          commitItem({ ...item, [key]: value });
                        }
                      }}
                    />
                  </label>
                ))}
              </div>
              <div className="design-row">
                <label className="design-item-color">
                  <input
                    aria-label="Цвет предмета"
                    type="color"
                    value={item.color}
                    onChange={(e) => commitItem({ ...item, color: e.target.value })}
                  />{" "}
                  Цвет предмета
                </label>
                <button
                  type="button"
                  onClick={() => {
                    update({
                      ...current,
                      furniture: current.furniture.filter((f) => f.id !== item.id),
                    });
                    setItemId("");
                    setError("");
                  }}
                >
                  <Trash2 size={15} /> Удалить
                </button>
              </div>
            </>
          )}
        </section>
        <section>
          <h3>Рендер ChatGPT</h3>
          <p>Рендер подсказывает цвета и мебель. Модель и обмеры остаются основой для размеров.</p>
          <label className="design-file">
            <ImagePlus size={17} /> {reference ? "Заменить рендер" : "Выбрать рендер"}
            <input
              type="file"
              accept="image/*"
              onChange={(e) => pickReference(e.target.files?.[0])}
            />
          </label>
          {reference && (
            <img
              key={reference}
              className="design-reference"
              src={reference}
              alt="Рендер-референс"
              onLoad={(e) => setPalette(paletteFrom(e.currentTarget))}
              onError={() => setError("Не удалось открыть выбранное изображение.")}
            />
          )}
          {palette.length > 0 && (
            <div className="design-palette">
              <label>
                Применить к{" "}
                <select value={surface} onChange={(e) => setSurface(e.target.value as Surface)}>
                  {fields.map(([k, t]) => (
                    <option key={k} value={k}>
                      {t}
                    </option>
                  ))}
                </select>
              </label>
              <div>
                {palette.map((color) => (
                  <button
                    key={color}
                    type="button"
                    title={color}
                    aria-label={`Применить оттенок ${color}`}
                    style={{ background: color }}
                    onClick={() => setColor(surface, color)}
                  />
                ))}
              </div>
            </div>
          )}
          <button
            type="button"
            className="design-action"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(interiorPrompt(room));
                setMessage("Запрос скопирован. Приложи рендер в ChatGPT.");
              } catch {
                setManualPrompt(true);
              }
            }}
          >
            <Copy size={16} /> Скопировать запрос для ChatGPT
          </button>
          {manualPrompt && (
            <textarea
              aria-label="Текст запроса для ChatGPT"
              value={interiorPrompt(room)}
              readOnly
              onFocus={(e) => e.currentTarget.select()}
            />
          )}
          <details>
            <summary>Применить ответ ChatGPT</summary>
            <p>Вставь JSON или выбери файл. Совпадающие комнаты заменятся, остальные останутся.</p>
            <textarea
              placeholder="Вставь JSON дизайна"
              aria-label="JSON дизайна"
              value={paste}
              onChange={(e) => setPaste(e.target.value)}
            />
            <div className="design-row">
              <button type="button" disabled={!paste.trim()} onClick={() => loadDesign(paste)}>
                Применить JSON
              </button>
              <label className="design-file">
                <Upload size={15} /> Из файла
                <input
                  type="file"
                  accept=".json,application/json"
                  onChange={async (e) => {
                    const f = e.currentTarget.files?.[0];
                    e.currentTarget.value = "";
                    if (!f) return;
                    if (f.size > 250_000) {
                      setError("Файл дизайна слишком большой.");
                      return;
                    }
                    try {
                      loadDesign(await f.text());
                    } catch {
                      setError("Не удалось открыть файл дизайна.");
                    }
                  }}
                />
              </label>
            </div>
          </details>
        </section>
      </div>
      {(error || message) && (
        <p className={error ? "design-error" : "design-status"} role={error ? "alert" : "status"}>
          {error || message}
        </p>
      )}
      <footer>
        <button type="button" onClick={onDownload}>
          <Download size={16} /> Скачать вариант
        </button>
        <small>Цвета и мебель сохраняются в этом браузере.</small>
      </footer>
    </aside>
  );
}
