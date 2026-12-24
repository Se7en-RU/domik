import { useEffect, useId, useMemo, useRef, useState } from "react";
import { layout as doorLayout, planSwings } from "./flush-doors";
import type house from "../lib/house.json";
import { pointInPolygon, roomInteriorPolygon, roomWallFaces } from "../lib/dimensions.mjs";
import { polygonArea } from "../lib/model.mjs";
import { garageStepLayout } from "./garage-step-layout.mjs";
import { garageWalls, stairLayout } from "../lib/layout.mjs";
import "./technical-plan.css";

type Spec = typeof house;
type Floor = "1" | "2";
type Level = 1 | 2;
type Point = readonly number[];
type Opening = { id: string; kind: string; start: number; width: number };
type Wall = { id: string; a: Point; b: Point; t: number; openings?: Opening[] };
type Face = ReturnType<typeof roomWallFaces>[number];
type Room = ReturnType<typeof drawFloor>["rooms"][number];
type Dim = { id: string; a: Point; b: Point; normal: Point; offset: number; length: number };
type Area = { x: number; z: number; w: number; h: number };

const pointList = (points: readonly Point[]) => points.map(([x, z]) => `${x},${z}`).join(" ");

function wallDrawing(wall: Wall) {
  const [x, z] = wall.a;
  const dx = wall.b[0] - x;
  const dz = wall.b[1] - z;
  const length = Math.hypot(dx, dz);
  if (length < 1e-6) return null;
  const ux = dx / length;
  const uz = dz / length;
  const at = (u: number, normal = 0): Point => [x + ux * u - uz * normal, z + uz * u + ux * normal];
  const face = (start: number, end: number) => [
    at(start, -wall.t / 2),
    at(end, -wall.t / 2),
    at(end, wall.t / 2),
    at(start, wall.t / 2),
  ];
  const openings = [...(wall.openings ?? [])]
    .map((opening) => ({
      ...opening,
      from: Math.max(0, opening.start),
      to: Math.min(length, opening.start + opening.width),
    }))
    .filter(({ from, to }) => to > from)
    .sort((a, b) => a.from - b.from);
  const solids: Point[][] = [];
  let start = 0;
  for (const opening of openings) {
    if (opening.from > start) solids.push(face(start, opening.from));
    start = Math.max(start, opening.to);
  }
  if (start < length) solids.push(face(start, length));
  return { wall, at, face, openings, solids, bounds: face(0, length) };
}

function drawFloor(spec: Spec, floor: Level) {
  const rooms = spec.rooms
    .filter((room) => room.floor === floor)
    .map((room) => ({ ...room, polygon: roomInteriorPolygon(room, spec) as Point[] }));
  const walls: Wall[] = spec.walls.filter((wall) => wall.floor === floor);
  const stairs = stairLayout(spec);
  if (floor === 1) {
    walls.push(...garageWalls(spec));
    const dividerZ = stairs.upperZ - stairs.dividerThickness / 2;
    walls.push({
      id: "F1-W13-DIVIDER",
      a: [stairs.turnX, dividerZ],
      b: [stairs.entryX, dividerZ],
      t: stairs.dividerThickness,
    });
  }
  const swings = new Map<string, NonNullable<ReturnType<typeof doorLayout>>>();
  for (const w of spec.walls) {
    if (w.floor !== floor) continue;
    for (const o of w.openings ?? []) {
      const binding = planSwings[o.id],
        swing = binding && doorLayout(w, o, binding);
      if (swing) swings.set(o.id, swing);
    }
  }
  const drawn = walls.map(wallDrawing).filter((entry) => entry !== null);
  const points = [
    ...rooms.flatMap(({ polygon }) => polygon),
    ...drawn.flatMap(({ bounds }) => bounds),
    [stairs.x, stairs.z],
    [stairs.x + stairs.width, stairs.z + stairs.depth],
  ];
  const xs = points.map(([x]) => x);
  const zs = points.map(([, z]) => z);
  const faces = roomWallFaces(spec).filter((face) => face.floor === floor);
  return {
    rooms,
    drawn,
    swings,
    stairs,
    garageSteps: floor === 1 ? garageStepLayout(spec) : null,
    faces,
    bounds: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)] as const,
  };
}

function StairDrawing({
  stairs: s,
  floor,
}: {
  stairs: ReturnType<typeof stairLayout>;
  floor: Level;
}) {
  const low = s.lowerZ + s.lowerWidth / 2;
  const high = s.upperZ + s.upperWidth / 2;
  const arrowEnd = s.entryX - 0.14;
  const landingX = (s.x + s.turnX) / 2;
  return (
    <g className="technical-stairs">
      <rect x={s.x} y={s.z} width={s.width} height={s.depth} className="technical-stair-base" />
      <g className={floor === 2 ? "technical-stair-obscured" : undefined}>
        {Array.from({ length: s.lowerTreads }, (_, i) => {
          const x = s.entryX - i * s.lowerGoing;
          return <line key={i} x1={x} y1={s.lowerZ} x2={x} y2={s.lowerZ + s.lowerWidth} />;
        })}
      </g>
      <g className={floor === 1 ? "technical-stair-obscured" : undefined}>
        {Array.from({ length: s.upperTreads }, (_, i) => {
          const x = s.turnX + i * s.upperGoing;
          return <line key={i} x1={x} y1={s.upperZ} x2={x} y2={s.upperZ + s.upperWidth} />;
        })}
      </g>
      <line x1={s.turnX} y1={s.z} x2={s.turnX} y2={s.z + s.depth} />
      <path
        className="technical-stair-arrow"
        d={`M${arrowEnd},${low} H${landingX} V${high} H${arrowEnd}
           m-0.18,-0.13 l0.18,0.13 -0.18,0.13`}
      />
    </g>
  );
}

const metres = new Intl.NumberFormat("ru-RU", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 3,
});
const areaText = (m: number) =>
  m.toLocaleString("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const shortName = (name: string) => name.replace(/ · [12] этаж$/, "");
const dimText = (m: number) => metres.format(Math.round(m * 1000) / 1000);
const pair = ([x, z]: Point) => `${x},${z}`;
const offsetPoint = ([x, z]: Point, [nx, nz]: Point, d: number): Point => [x + nx * d, z + nz * d];
const along = (face: Face, d: number): Point => [
  face.a[0] + ((face.b[0] - face.a[0]) * d) / face.length,
  face.a[1] + ((face.b[1] - face.a[1]) * d) / face.length,
];
const verticalFace = (f: Face) => Math.abs(f.b[1] - f.a[1]) > Math.abs(f.b[0] - f.a[0]);
const overlaps = (a: Area, b: Area) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.z < b.z + b.h && b.z < a.z + a.h;
const staysInside = (area: Area, polygon: Point[]) =>
  [
    [area.x, area.z],
    [area.x + area.w, area.z],
    [area.x + area.w, area.z + area.h],
    [area.x, area.z + area.h],
  ].every((p) => pointInPolygon(p, polygon));
const textArea = (at: Point, length: number, size: number, vertical = false): Area => {
  const long = (length * 0.6 + 0.4) * size;
  const short = 1.18 * size;
  const [w, h] = vertical ? [short, long] : [long, short];
  return { x: at[0] - w / 2, z: at[1] - h / 2, w, h };
};

function dimensionMid(dim: Dim) {
  return offsetPoint(
    [(dim.a[0] + dim.b[0]) / 2, (dim.a[1] + dim.b[1]) / 2],
    dim.normal,
    dim.offset,
  );
}

function Dimension({ dim, size, kind }: { dim: Dim; size: number; kind: string }) {
  const { a, b, normal, offset, length } = dim;
  const a2 = offsetPoint(a, normal, offset);
  const b2 = offsetPoint(b, normal, offset);
  const [x, z] = dimensionMid(dim);
  const tick = size * 0.24;
  const tickD = (p: Point) => `M${p[0] - tick},${p[1] + tick} l${2 * tick},${-2 * tick}`;
  const vertical = Math.abs(b[1] - a[1]) > Math.abs(b[0] - a[0]);
  return (
    <g
      className={`technical-dimension technical-dimension-${kind}`}
      data-dimension={dim.id}
      data-dimension-kind={kind}
      data-dimension-meters={length.toFixed(3)}
    >
      <path
        className="technical-extension"
        d={`M${pair(offsetPoint(a, normal, 0.045))} L${pair(offsetPoint(a2, normal, tick))} M${pair(offsetPoint(b, normal, 0.045))} L${pair(offsetPoint(b2, normal, tick))}`}
      />
      <path d={`M${pair(a2)} L${pair(b2)} ${tickD(a2)} ${tickD(b2)}`} />
      <text
        x={x}
        y={z}
        fontSize={size}
        strokeWidth={size * 0.22}
        transform={vertical ? `rotate(-90 ${x} ${z})` : undefined}
      >
        {dimText(length)}
      </text>
    </g>
  );
}

function roomAnnotations(rooms: Room[], faces: Face[], font: number) {
  return rooms
    .filter((room) => !room.isVoid)
    .map((room) => {
      const walls = faces.filter((face) => face.roomId === room.id);
      const name = shortName(room.name);
      const areaValue = polygonArea(room.polygon);
      const badge = areaText(areaValue) + " м²";
      const labelBox = (at: Point, size: number, vertical: boolean) => {
        const box = textArea(at, Math.max(name.length, badge.length), size, vertical);
        if (vertical) {
          box.x -= size * 0.6;
          box.w += size * 1.2;
        } else {
          box.z -= size * 0.6;
          box.h += size * 1.2;
        }
        return box;
      };
      const [x0, z0] = room.label;
      const xs = room.polygon.map(([x]) => x);
      const zs = room.polygon.map(([, z]) => z);
      const [left, right, top, bottom] = [
        Math.min(...xs),
        Math.max(...xs),
        Math.min(...zs),
        Math.max(...zs),
      ];
      const points = [
        room.label,
        ...[0.5, 0.24, 0.76, 0.36, 0.64].flatMap((u) =>
          [0.5, 0.25, 0.75].map((v) => [left + u * (right - left), top + v * (bottom - top)]),
        ),
      ];
      const place = [1, 0.92, 0.84]
        .flatMap((factor) =>
          [false, true].flatMap((vertical) =>
            points.map((at) => ({
              at,
              vertical,
              size: font * factor,
              area: labelBox(at, font * factor, vertical),
            })),
          ),
        )
        .find(({ area }) => staysInside(area, room.polygon)) ?? {
        at: room.label,
        vertical: false,
        size: font * 0.8,
        area: textArea([x0, z0], name.length, font * 0.8),
      };
      const major = [walls.filter((f) => !verticalFace(f)), walls.filter(verticalFace)].map(
        (sameAxis) => sameAxis.sort((a, b) => b.length - a.length),
      );
      const occupied: Area[] = [place.area];
      const dimensions: Dim[] = [];
      for (const axis of major) {
        let found = false;
        for (const face of axis) {
          const label = dimText(face.length);
          const size = font * 0.89;
          if (face.length < textArea([0, 0], label.length, size).w + 0.24) continue;
          for (const offset of [Math.max(0.31, size * 0.8), Math.max(0.48, size * 1.18)]) {
            const dim = { ...face, offset };
            const box = textArea(dimensionMid(dim), label.length, size, verticalFace(face));
            if (!staysInside(box, room.polygon) || occupied.some((area) => overlaps(area, box)))
              continue;
            occupied.push(box);
            dimensions.push(dim);
            found = true;
            break;
          }
          if (found) break;
        }
      }
      return { room, name, place, dimensions, badge, areaValue };
    });
}

function openingDimensions(
  faces: Face[],
  drawn: ReturnType<typeof drawFloor>["drawn"],
  rooms: Room[],
  font: number,
) {
  const unique = new Map<string, { face: Face; opening: Face["openings"][number] }>();
  const keyDoors = new Set(["F1-ENTRY", "GARAGE-GATE"]);
  for (const face of faces)
    for (const opening of face.openings) {
      if (opening.kind !== "window" && !keyDoors.has(opening.id)) continue;
      const prior = unique.get(opening.id);
      if (!prior || opening.width > prior.opening.width) unique.set(opening.id, { face, opening });
    }
  const dimensions = [...unique.values()].map(
    ({ face, opening }): Dim => ({
      id: opening.id,
      a: along(face, opening.start),
      b: along(face, opening.start + opening.width),
      normal: face.normal.map((component) => -component),
      offset: Math.max(...face.thicknesses, 0) + font * 0.59,
      length: opening.width,
    }),
  );
  // The upstairs stair opening is a void, so roomWallFaces does not return
  // its facade face. Its original structural opening still describes the window.
  for (const { wall, at, openings } of drawn) {
    const dx = wall.b[0] - wall.a[0];
    const dz = wall.b[1] - wall.a[1];
    const len = Math.hypot(dx, dz);
    if (!len) continue;
    for (const opening of openings) {
      if (opening.kind !== "window" || unique.has(opening.id)) continue;
      const mid = (opening.from + opening.to) / 2;
      const near = wall.t / 2 + 0.06;
      const roomAt = (side: number) =>
        rooms.some((room) => pointInPolygon(at(mid, near * side), room.polygon));
      const plus = roomAt(1);
      if (plus === roomAt(-1)) continue;
      const outward = plus ? -1 : 1;
      dimensions.push({
        id: opening.id,
        a: at(opening.from, (-outward * wall.t) / 2),
        b: at(opening.to, (-outward * wall.t) / 2),
        normal: [(-dz * outward) / len, (dx * outward) / len],
        offset: wall.t + font * 0.59,
        length: opening.to - opening.from,
      });
    }
  }
  return dimensions;
}

function FloorPlan({
  floor,
  drawing,
  selected,
  onSelect,
}: {
  floor: Level;
  drawing: ReturnType<typeof drawFloor>;
  selected: string;
  onSelect: (id: string) => void;
}) {
  const id = useId();
  const svgRef = useRef<SVGSVGElement>(null);
  const inspector = useRef<HTMLElement>(null);
  const sheet = useRef<HTMLElement>(null);
  const showSheet = () => sheet.current?.scrollIntoView({ block: "start" });
  const [pixels, setPixels] = useState(590);
  const {
    rooms,
    drawn,
    swings,
    stairs,
    faces,
    bounds: [left, top, right, bottom],
  } = drawing;
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      const { width: w, height: h } = entry.contentRect;
      const { width: vw, height: vh } = svg.viewBox.baseVal;
      // The SVG may be letterboxed. Size lettering to the drawn sheet, not its outer container.
      if (w > 0 && h > 0 && vh > 0) setPixels(Math.max(1, Math.round(Math.min(w, (h * vw) / vh))));
    });
    observer.observe(svg);
    return () => observer.disconnect();
  }, []);
  const [pickedFace, setPickedFace] = useState("");
  const active = rooms.find((r) => !r.isVoid && r.id === selected);
  const activeFaces = active ? faces.filter((f) => f.roomId === active.id) : [];
  const selectedFace = activeFaces.find((f) => f.id === pickedFace);
  const pickRoom = (roomId: string) => {
    setPickedFace("");
    onSelect(roomId);
  };
  const pickFace = (f: Face) => {
    onSelect(f.roomId);
    setPickedFace(f.id);
  };
  const [camera, setCamera] = useState({ zoom: 1, cx: 0, cz: 0 });
  const dragging = useRef<{
    sx: number;
    sy: number;
    cx: number;
    cz: number;
    units: number;
    moved: boolean;
  } | null>(null);
  const dragged = useRef(false);
  const width = right - left + 2.78;
  const height = bottom - top + 3.05;
  const x = left - 1.45;
  const y = top - 1.59;
  const bound = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  const boxAt = (zoom: number, cx: number, cz: number) => {
    const w = width / zoom,
      h = height / zoom;
    return {
      zoom,
      cx: bound(cx, x + w / 2, x + width - w / 2),
      cz: bound(cz, y + h / 2, y + height - h / 2),
    };
  };
  const zoom = camera.zoom,
    vw = width / zoom,
    vh = height / zoom;
  const { cx, cz } = boxAt(zoom, camera.cx, camera.cz);
  const changeZoom = (value: number) => setCamera(boxAt(bound(value, 1, 6), cx, cz));
  const fitRoom = () => {
    if (!active) return;
    const xs = active.polygon.map((p) => p[0]),
      zs = active.polygon.map((p) => p[1]);
    const l = Math.min(...xs),
      r = Math.max(...xs),
      t = Math.min(...zs),
      b = Math.max(...zs);
    const scale = bound(Math.min(width / (r - l + 1.6), height / (b - t + 1.6)), 1, 6);
    setCamera(boxAt(scale, (l + r) / 2, (t + b) / 2));
    if (
      sheet.current &&
      inspector.current &&
      inspector.current.offsetTop > sheet.current.offsetTop + 50
    )
      showSheet();
  };
  const scaleY = bottom + 1.12;
  const font = Math.max(0.19, Math.min(0.54, (12.0 * vw) / pixels));
  const groups = useMemo(() => roomAnnotations(rooms, faces, font), [rooms, faces, font]);
  const openings = useMemo(
    () => openingDimensions(faces, drawn, rooms, font),
    [faces, drawn, rooms, font],
  );
  const outer: Dim[] = [
    {
      id: "overall-width",
      a: [left, top],
      b: [right, top],
      normal: [0, -1],
      offset: 1.11,
      length: right - left,
    },
    {
      id: "overall-depth",
      a: [left, top],
      b: [left, bottom],
      normal: [-1, 0],
      offset: 1.01,
      length: bottom - top,
    },
  ];
  return (
    <div className="technical-workbench">
      <section ref={sheet} className="technical-drawing" aria-label="Чертёж этажа">
        <div className="technical-map-tools">
          <span>
            Чертёж <b>{floor.toString().padStart(2, "0")}</b>
          </span>
          <button
            type="button"
            className="technical-jump"
            onClick={() => inspector.current?.scrollIntoView({ block: "start" })}
          >
            К обмерам ↓
          </button>
          <div role="group" aria-label="Масштаб плана">
            <button
              type="button"
              aria-label="Уменьшить план"
              disabled={zoom <= 1}
              onClick={() => changeZoom(zoom / 1.45)}
            >
              −
            </button>
            <button
              type="button"
              title="Показать весь этаж"
              aria-label="Показать весь этаж"
              onClick={() => changeZoom(1)}
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              aria-label="Увеличить план"
              disabled={zoom >= 6}
              onClick={() => changeZoom(zoom * 1.45)}
            >
              +
            </button>
          </div>
        </div>
        <article className="technical-plan-sheet" data-floor={floor}>
          <svg
            ref={svgRef}
            role="group"
            aria-labelledby={id}
            className="technical-plan-svg"
            width={width * 100}
            height={height * 100}
            style={{
              touchAction: zoom > 1 ? "none" : "pan-y",
              cursor: zoom > 1 ? "grab" : undefined,
            }}
            tabIndex={0}
            viewBox={`${cx - vw / 2} ${cz - vh / 2} ${vw} ${vh}`}
            onPointerDown={(e) => {
              dragged.current = false;
              const ctm = e.currentTarget.getScreenCTM();
              if (zoom <= 1 || !ctm || e.button !== 0) return;
              dragging.current = {
                sx: e.clientX,
                sy: e.clientY,
                cx,
                cz,
                units: 1 / ctm.a,
                moved: false,
              };
            }}
            onPointerMove={(e) => {
              const d = dragging.current;
              if (!d || !e.buttons) return;
              const dx = e.clientX - d.sx,
                dy = e.clientY - d.sy;
              if (!d.moved && Math.hypot(dx, dy) < 5) return;
              d.moved = true;
              dragged.current = true;
              e.currentTarget.setPointerCapture(e.pointerId);
              setCamera(boxAt(zoom, d.cx - dx * d.units, d.cz - dy * d.units));
            }}
            onPointerUp={() => {
              dragging.current = null;
            }}
            onPointerCancel={() => {
              dragging.current = null;
            }}
            onClickCapture={(e) => {
              if (dragged.current) {
                e.stopPropagation();
                dragged.current = false;
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "+" || e.key === "=") changeZoom(zoom * 1.45);
              else if (e.key === "-") changeZoom(zoom / 1.45);
              else if (e.key === "Home") changeZoom(1);
              else if (
                zoom > 1 &&
                ["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown"].includes(e.key)
              )
                setCamera(
                  boxAt(
                    zoom,
                    cx + ({ ArrowRight: 1, ArrowLeft: -1 }[e.key] || 0) * vw * 0.15,
                    cz + ({ ArrowDown: 1, ArrowUp: -1 }[e.key] || 0) * vh * 0.15,
                  ),
                );
              else return;
              e.preventDefault();
            }}
          >
            <title id={id}>{`План: ${floor}-й этаж. Все размеры в метрах`}</title>
            <g aria-hidden="true">
              {rooms
                .filter((room) => !room.isVoid)
                .map((room) => (
                  <polygon
                    key={room.id}
                    points={pointList(room.polygon)}
                    onClick={() => pickRoom(room.id)}
                    data-room-target={room.id}
                    className={`technical-room ${active?.id === room.id ? "is-picked" : ""}`}
                  />
                ))}
              <StairDrawing stairs={stairs} floor={floor} />
              {drawing.garageSteps?.steps.map(
                (s: { polygon: number[][]; elevation: number }, i: number) => (
                  <polygon
                    key={i}
                    data-garage-step={i + 1}
                    className="technical-garage-step"
                    points={pointList(s.polygon)}
                  >
                    <title>{`Ступень, отметка ${dimText(s.elevation)} м`}</title>
                  </polygon>
                ),
              )}
              <g className="technical-wall">
                {drawn.flatMap(({ wall, solids }) =>
                  solids.map((points, index) => (
                    <polygon key={`${wall.id}:${index}`} points={pointList(points)} />
                  )),
                )}
              </g>
              {drawn.flatMap(({ at, wall, openings }) =>
                openings.map((opening) => {
                  const { id: openingId, from, to, kind } = opening;
                  if (kind === "window") {
                    const half = Math.min(0.038, wall.t / 3);
                    return (
                      <polygon
                        key={openingId}
                        points={pointList([
                          at(from, -half),
                          at(to, -half),
                          at(to, half),
                          at(from, half),
                        ])}
                        className="technical-window"
                      />
                    );
                  }
                  if (kind === "passage") return null;
                  const door = swings.get(openingId);
                  if (door) {
                    const { x, z, ux, uz, nx, nz, width: r } = door;
                    const endX = x + nx * r,
                      endZ = z + nz * r;
                    const sweep = ux * nz - uz * nx > 0 ? 1 : 0;
                    return (
                      <g key={openingId} className="technical-swing" data-opening={openingId}>
                        <path d={`M${x} ${z} L${endX} ${endZ}`} />
                        <path
                          className="technical-swing-arc"
                          d={`M${x + ux * r} ${z + uz * r} A${r} ${r} 0 0 ${sweep} ${endX} ${endZ}`}
                        />
                      </g>
                    );
                  }
                  const [x1, y1] = at(from);
                  const [x2, y2] = at(to);
                  return (
                    <line
                      key={openingId}
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      className={kind === "garage-door" ? "technical-gate" : "technical-door"}
                    />
                  );
                }),
              )}
              <g className="technical-scale" transform={`translate(${left},${scaleY})`}>
                <path d="M0,-.064 V.064 M0,0 H1 M1,-.064 V.064" />
                <text x="1.11" y="0" fontSize={font * 0.78}>
                  1 м
                </text>
              </g>
            </g>
            <g aria-hidden="true" className="technical-wall-picks">
              {faces.map((f) => (
                <line
                  key={f.id}
                  data-face-target={f.id}
                  x1={f.a[0]}
                  y1={f.a[1]}
                  x2={f.b[0]}
                  y2={f.b[1]}
                  onClick={() => pickFace(f)}
                />
              ))}
            </g>
            {selectedFace && (
              <line
                className="technical-picked-face"
                data-active-face={selectedFace.id}
                x1={selectedFace.a[0]}
                y1={selectedFace.a[1]}
                x2={selectedFace.b[0]}
                y2={selectedFace.b[1]}
              />
            )}
            <g role="group" aria-label="Габариты этажа">
              {outer.map((dim) => (
                <Dimension key={dim.id} dim={dim} size={font * 1.04} kind="overall" />
              ))}
            </g>
            <g role="group" aria-label="Ширина основных проёмов">
              {openings.map((dim) => (
                <Dimension key={dim.id} dim={dim} size={font * 0.88} kind="opening" />
              ))}
            </g>
            {groups.map(({ room, name, place, dimensions, badge, areaValue }) => {
              const [labelX, labelZ] = place.at;
              return (
                <g
                  key={room.id}
                  aria-label={name}
                  data-room={room.id}
                  data-area-m2={areaValue.toFixed(3)}
                >
                  {(pixels > 460 || zoom > 1.3 || room.id === active?.id ? dimensions : []).map(
                    (dim) => (
                      <Dimension key={dim.id} dim={dim} size={font * 0.89} kind="room" />
                    ),
                  )}
                  <text
                    x={labelX}
                    y={labelZ}
                    fontSize={place.size}
                    transform={place.vertical ? `rotate(-90 ${labelX} ${labelZ})` : undefined}
                    onClick={() => pickRoom(room.id)}
                    className="technical-room-label"
                  >
                    <tspan x={labelX} dy={-place.size * 0.49}>
                      {name}
                    </tspan>
                    <tspan x={labelX} dy={place.size * 1.18} className="technical-area-label">
                      {badge}
                    </tspan>
                  </text>
                </g>
              );
            })}
          </svg>
        </article>
      </section>
      <aside ref={inspector} className="technical-inspector" aria-label="Обмеры помещений">
        <div className="technical-inspector-heading">
          <div className="technical-kicker">Экспликация · {floor} этаж</div>
          <button type="button" className="technical-jump" onClick={showSheet}>
            К чертежу ↑
          </button>
        </div>
        <label htmlFor={id + "-room"}>Помещение</label>
        <select
          id={id + "-room"}
          value={active?.id ?? ""}
          onChange={(e) => pickRoom(e.target.value)}
        >
          <option value="">Выберите на плане или из списка</option>
          {rooms
            .filter((r) => !r.isVoid)
            .map((r) => (
              <option key={r.id} value={r.id}>
                {shortName(r.name)} · {areaText(polygonArea(r.polygon))} м²
              </option>
            ))}
        </select>
        {active ? (
          <>
            <div className="technical-metrics">
              <div>
                <small>Площадь по контуру</small>
                <strong>{areaText(polygonArea(active.polygon))} м²</strong>
              </div>
              <div>
                <small>Габарит по осям X × Z</small>
                <b>
                  {dimText(
                    Math.max(...active.polygon.map((p) => p[0])) -
                      Math.min(...active.polygon.map((p) => p[0])),
                  )}{" "}
                  ×{" "}
                  {dimText(
                    Math.max(...active.polygon.map((p) => p[1])) -
                      Math.min(...active.polygon.map((p) => p[1])),
                  )}{" "}
                  м
                </b>
              </div>
            </div>
            <button type="button" className="technical-fit-room" onClick={fitRoom}>
              Приблизить помещение
            </button>
            <h3>Внутренние грани стен</h3>
            <div className="technical-face-list">
              {activeFaces.map((f) => (
                <button
                  type="button"
                  key={f.id}
                  data-face={f.id}
                  aria-current={selectedFace?.id === f.id ? "true" : undefined}
                  onClick={() => pickFace(f)}
                >
                  <span>Стена {f.number}</span>
                  <b>{dimText(f.length)} м</b>
                </button>
              ))}
            </div>
            {!selectedFace && <p>Выберите стену, чтобы увидеть её толщину и размеры проёмов.</p>}
            {selectedFace && (
              <section className="technical-face-detail" aria-live="polite">
                <h3>Стена {selectedFace.number}</h3>
                <dl>
                  <dt>Длина внутри</dt>
                  <dd>{dimText(selectedFace.length)} м</dd>
                  <dt>Толщина</dt>
                  <dd>
                    {selectedFace.thicknesses.length
                      ? selectedFace.thicknesses.map((t) => Math.round(t * 1000)).join(" / ") +
                        " мм"
                      : "Не указана"}
                  </dd>
                </dl>
                <h4>Проёмы · ширина × высота</h4>
                {!selectedFace.openings.length ? (
                  <p>На этой грани проёмов нет.</p>
                ) : (
                  <ul>
                    {selectedFace.openings.map((o) => (
                      <li key={o.id}>
                        <b>
                          {{
                            window: "Окно",
                            door: "Дверь",
                            "garage-door": "Ворота",
                            passage: "Проход",
                          }[o.kind ?? ""] ?? "Проём"}
                        </b>{" "}
                        {dimText(o.width)} × {dimText(o.height)} м
                        {Number.isFinite(o.sill) && o.sill > 0.001 && (
                          <small>Низ от пола: {dimText(o.sill)} м</small>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}
          </>
        ) : (
          <>
            <p>
              Нажмите на комнату или стену. Площадь подписана на чертеже; короткие участки и проёмы
              приведены в карточке стены.
            </p>
            <dl className="technical-schedule">
              {rooms
                .filter((r) => !r.isVoid)
                .map((r) => (
                  <div key={r.id}>
                    <dt>
                      <button type="button" onClick={() => pickRoom(r.id)}>
                        {shortName(r.name)}
                      </button>
                    </dt>
                    <dd>{areaText(polygonArea(r.polygon))} м²</dd>
                  </div>
                ))}
            </dl>
          </>
        )}
        {(active?.id === "F1-GARAGE" || active?.id === "F1-BOILER") && drawing.garageSteps && (
          <p className="technical-step-note">
            Выход в гараж: {drawing.garageSteps.risers} подъёма по{" "}
            {Math.round(drawing.garageSteps.rise * 1000)} мм. Отметка пола гаража{" "}
            {dimText(drawing.garageSteps.bottom)} м относительно первого этажа (принята в модели).
          </p>
        )}
        <p className="technical-note">
          По внутреннему контуру модели, без вычета мебели. Габарит не заменяет длины отдельных
          стен. Проезд, дверь и окно входят в длину грани.
        </p>
      </aside>
    </div>
  );
}

export function TechnicalPlan({
  spec,
  floor,
  onFloor,
  selected,
  onSelect,
}: {
  spec: Spec;
  floor: Floor;
  onFloor: (floor: Floor) => void;
  selected?: string | null;
  onSelect?: (roomId: string) => void;
}) {
  const [localRoom, setLocalRoom] = useState("");
  const level = floor === "2" ? 2 : 1;
  const drawing = useMemo(() => drawFloor(spec, level), [spec, level]);
  return (
    <section className="technical-plan" aria-label="Технический план дома">
      <div className="technical-plan-inner">
        <header className="technical-plan-heading">
          <div>
            <h2>План дома</h2>
            <p>Длины — м · площади — м² · толщина стен — мм</p>
          </div>
          <div className="technical-floor-select" role="group" aria-label="Этаж плана">
            {(["1", "2"] as const).map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={floor === option}
                onClick={() => onFloor(option)}
              >
                {option}-й этаж
              </button>
            ))}
          </div>
        </header>
        <ul className="technical-plan-legend" aria-label="Условные обозначения">
          <li>
            <span className="technical-legend-wall" />
            Стена
          </li>
          <li>
            <span className="technical-legend-window" />
            Окно
          </li>
          <li>
            <span className="technical-legend-door" />
            Дверь / ворота
          </li>
        </ul>
        <FloorPlan
          key={level}
          floor={level}
          drawing={drawing}
          selected={selected ?? localRoom}
          onSelect={onSelect ?? setLocalRoom}
        />
      </div>
    </section>
  );
}
