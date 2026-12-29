"use client";
import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { buildHouse, polygonArea, upperHeightAt } from "../lib/model.mjs";
import originalSpec from "../lib/house.json";
import { createFlushDoors } from "./flush-doors";
import { installCurtainPockets } from "./curtain-pockets";
import { addGarageSteps } from "./garage-steps";
import { createWalkthrough } from "./walkthrough";
import {
  applyStairWallWash,
  createStairFinish,
  finishStairInterfloorWall,
  finishStairSlabReveal,
} from "./stair-finish";
import { walkVerticalFov } from "./walk-settings.mjs";
import { createUpperEnvelope } from "./upper-envelope.mjs";
import { createInteriorScene } from "./interior-scene";
import { detailLivingKitchenFurniture } from "./furniture-detail";
import { stairChandelier } from "./stair-chandelier";
import { bathroomDetails } from "./bathroom-details";
import { bathDesign, fitUpstairsBath } from "./bathroom-fitout";
import { installWallHungToilets } from "./bathroom-fixtures";
import { addBaseboards } from "./baseboards";
import { createDaylight } from "./daylight";
import { createWindowLighting, type WindowEmitter } from "./window-light";
import { configureThinGlazing } from "./window-glazing";
import { createAmbientOcclusion } from "./ambient-occlusion";
import { configureHouseMaterial } from "./realistic-materials";
import { createOutdoorGround } from "./outdoor";
import { createBedroomFurniture, wovenFabric, nightstandOak } from "./bedroom-furniture";
import { createReferenceSurfaces } from "./bedroom-surfaces";
import { createBedroomDetails } from "./bedroom-details";
import { applyKitchenReference } from "./kitchen-reference";
import {
  createOfficeReference,
  createOfficeWalls,
  officeDesign,
  finishOfficeRadiator,
} from "./office-reference";
import { createGarageReference, createGarageWallFinish, GARAGE_GRAPHITE } from "./garage-reference";
import {
  addAsBuiltElectrical,
  batchElectrical,
  electricalLayerVisible,
} from "./as-built-electrical.mjs";
import { applyAsBuiltWindows } from "./as-built-windows.mjs";
import { createAsBuiltBoiler } from "./as-built-boiler.mjs";
import { TechnicalPlan } from "./technical-plan";
import { PhotoDialog, LightPanel } from "./exposure";
import { capture, type Capture } from "./photo";
import { lit, times, type Lighting } from "./sun";
import {
  DESIGN_STORAGE_KEY,
  EMPTY_DESIGN,
  OFFICE_GRAY,
  parseInteriorDesign,
  type InteriorDesign,
} from "./interior-design";
import {
  roomWallFaces,
  roomInteriorPolygon,
  placeDimensionLabels,
  pointInPolygon,
} from "../lib/dimensions.mjs";
import {
  garageWalls,
  roomFloorOffset,
  roomHeight,
  stairLayout,
  stairDividerTop,
} from "../lib/layout.mjs";
import {
  Blinds,
  Box,
  Layers3,
  ChevronRight,
  Maximize,
  Download,
  DoorClosed,
  Ruler,
  Info,
  PanelLeftClose,
  PanelLeftOpen,
  ArrowUpRight,
  Camera,
  Home as HomeIcon,
  Check,
  X,
  Settings2,
  MousePointer2,
  Square,
  Scissors,
  Footprints,
  Scan,
  Zap,
  Sun,
  Trees,
  Sofa,
  CookingPot,
  Bath,
  Flame,
  Armchair,
  Package,
  CarFront,
  BedDouble,
  ShowerHead,
  Shirt,
  Blocks,
  LayoutDashboard,
  Building2,
  MoveUpRight,
  MapPin,
  Mouse,
  MousePointerClick,
} from "lucide-react";
const roomIcons: Record<string, typeof Box> = {
  LIVING: Sofa,
  KITCHEN: CookingPot,
  HALL: DoorClosed,
  BATH: Bath,
  BOILER: Flame,
  OFFICE: Armchair,
  STORE: Package,
  STAIR: MoveUpRight,
  GARAGE: CarFront,
  CHILD: Blocks,
  DRESS: Shirt,
  BED: BedDouble,
  SHOWER: ShowerHead,
  ROOM: Square,
};
type Floor = "all" | "1" | "2";
type View = "orbit" | "walk" | "plan" | "front" | "dimensions";
type BedroomShot = "bed" | "tv";
const BEDROOM = "F2-BED";
const floorPlans = ["./plans/floor-1.jpg", "./plans/floor-2.jpg"];
const referenceViews = {
  "F1-KITCHEN": { label: "Кухня", from: [4.23, 2.48], toward: [8.52, 1.33, 1.93] },
  "F1-OFFICE": { label: "Кабинет", from: [2.91, 7.53], toward: [0.98, 1.44, 9.0] },
  "F1-BOILER": { label: "Бойлерная", from: [5.92, 6.83], toward: [8.68, 1.08, 6.2] },
  "F1-GARAGE": { label: "Гараж", from: [9.28, 13.94], toward: [9.78, 0.9, 8.35] },
} as const;
type ReferenceView = keyof typeof referenceViews;
const isReferenceView = (id: string): id is ReferenceView => Object.hasOwn(referenceViews, id);
type SceneAPI = {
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
const ru = (n: number, d = 2) =>
  n.toLocaleString("ru-RU", { maximumFractionDigits: d, minimumFractionDigits: d });
const save = (data: Blob, name: string) => {
  const u = URL.createObjectURL(data),
    a = document.createElement("a");
  a.href = u;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(u), 5000);
};

type DimensionWall = {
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
const wallLength = (w: DimensionWall) => Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]);
const wallPoint = (w: DimensionWall, distance: number): [number, number] => {
  const len = wallLength(w),
    t = len ? distance / len : 0;
  return [w.a[0] + (w.b[0] - w.a[0]) * t, w.a[1] + (w.b[1] - w.a[1]) * t];
};
const wallSet = (spec: typeof originalSpec): DimensionWall[] => {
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
const wallTop = (wall: DimensionWall, spec: typeof originalSpec, distance = 0) => {
  if (wall.roomId === spec.garage.roomId || wall.component === "garage")
    return spec.garage.ceilingHeight;
  if (wall.component === "stair")
    return stairDividerTop(stairLayout(spec), wallPoint(wall, distance)[0]);
  if (wall.floor === 1) return wall.height ?? spec.parameters.groundHeight;
  const [x, z] = wallPoint(wall, distance);
  return upperHeightAt(
    x,
    z,
    spec.parameters,
    wall.roofZone ??
      (["F2-W04", "F2-W05", "F2-W14", "F2-W15"].includes(wall.id) ? "south" : "main"),
  );
};
const dimensionNumber = (value: number, unit: "mm" | "m") =>
  unit === "mm" ? `${Math.round(value * 1000)} мм` : `${ru(value, 3)} м`;
const openingKind = (kind?: string) =>
  kind === "window"
    ? "Окно"
    : kind === "passage"
      ? "Проход"
      : kind === "garage-door"
        ? "Ворота"
        : "Дверь";

function DimensionView({
  spec,
  floor,
  selected,
  onSelect,
}: {
  spec: typeof originalSpec;
  floor: Floor;
  selected: string;
  onSelect: (id: string) => void;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [unit, setUnit] = useState<"mm" | "m">("mm");
  const [allFloor, setAllFloor] = useState(1);
  const visibleFloor = floor === "all" ? allFloor : Number(floor);
  const [layers, setLayers] = useState({
    walls: true,
    openings: true,
    heights: true,
    thickness: false,
    stairs: true,
  });
  const [selectedWall, setSelectedWall] = useState("");
  const [viewBox, setViewBox] = useState<[number, number, number, number]>([-1, -1, 15, 18]);
  const [viewport, setViewport] = useState({ width: 800, height: 700 });
  const drag = useRef<{
    x: number;
    y: number;
    box: [number, number, number, number];
    moved: boolean;
  } | null>(null);
  const suppressClick = useRef(false);
  const rooms = useMemo(
    () =>
      spec.rooms
        .filter((r) => r.floor === visibleFloor)
        .map((r) => ({ ...r, polygon: roomInteriorPolygon(r, spec) })),
    [spec, visibleFloor],
  );
  const walls = useMemo(
    () => wallSet(spec).filter((w) => w.floor === visibleFloor),
    [spec, visibleFloor],
  );
  const faces = useMemo(
    () => roomWallFaces(spec).filter((f) => f.floor === visibleFloor),
    [spec, visibleFloor],
  );
  const selectedFace = faces.find((f) => f.id === selectedWall);
  const selectedRoom = rooms.find((r) => r.id === (selectedFace?.roomId ?? selected));
  const visibleFaces = selectedRoom ? faces.filter((f) => f.roomId === selectedRoom.id) : faces;
  const unitsPerPixel = Math.max(viewBox[2] / viewport.width, viewBox[3] / viewport.height);
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const observer = new ResizeObserver(([entry]) =>
      setViewport((previous) => {
        const next = {
          width: Math.max(1, entry.contentRect.width),
          height: Math.max(1, entry.contentRect.height),
        };
        return previous.width === next.width && previous.height === next.height ? previous : next;
      }),
    );
    observer.observe(svg);
    return () => observer.disconnect();
  }, []);
  const fit = useCallback(
    (roomId = "") => {
      const target = rooms.find((r) => r.id === roomId),
        points = target ? target.polygon : rooms.flatMap((r) => r.polygon);
      if (!points.length) return;
      const xs = points.map((p) => p[0]),
        ys = points.map((p) => p[1]),
        pad = target ? 0.65 : 1;
      setViewBox([
        Math.min(...xs) - pad,
        Math.min(...ys) - pad,
        Math.max(...xs) - Math.min(...xs) + 2 * pad,
        Math.max(...ys) - Math.min(...ys) + 2 * pad,
      ]);
    },
    [rooms],
  );
  useEffect(() => {
    setSelectedWall("");
    fit();
  }, [fit]);
  const zoom = (factor: number) =>
    setViewBox(([x, y, w, h]) => [
      x + (w * (1 - factor)) / 2,
      y + (h * (1 - factor)) / 2,
      w * factor,
      h * factor,
    ]);
  const selectRoom = (id: string) => {
    if (suppressClick.current) return;
    setSelectedWall("");
    onSelect(id);
    fit(id);
  };
  const roomLabels = rooms.flatMap((room) => {
    const text = room.name.replace(/ · [12] этаж/, "");
    const font = Math.min(0.18, 12 * unitsPerPixel),
      width = text.length * font * 0.65;
    const box = { x: room.label[0] - width / 2, y: room.label[1] - font, w: width, h: font * 1.5 };
    if (
      ![
        [box.x, box.y],
        [box.x + box.w, box.y],
        [box.x, box.y + box.h],
        [box.x + box.w, box.y + box.h],
      ].every((p) => pointInPolygon(p, room.polygon))
    )
      return [];
    return [{ room, text, font, box }];
  });
  const candidates = visibleFaces.flatMap((face) => {
    const room = rooms.find((r) => r.id === face.roomId)!;
    const text =
      dimensionNumber(face.length, unit) +
      (layers.thickness
        ? ` · t ${face.thicknesses.map((t) => dimensionNumber(t, unit)).join(" / ")}`
        : "");
    const labels = layers.walls
      ? [
          {
            id: face.id,
            faceId: face.id,
            a: face.a,
            b: face.b,
            normal: face.normal,
            polygon: room.polygon,
            text,
            kind: "wall",
            priority: face.id === selectedWall ? 100 : 10 + face.length,
          },
        ]
      : [];
    if (layers.openings)
      for (const o of face.openings) {
        const a = wallPoint(face as DimensionWall, o.start),
          b = wallPoint(face as DimensionWall, o.start + o.width);
        labels.push({
          id: `${face.id}:${o.id}`,
          faceId: face.id,
          a,
          b,
          normal: face.normal,
          polygon: room.polygon,
          text: dimensionNumber(o.width, unit),
          kind: "opening",
          priority: 5 + o.width,
        });
      }
    return labels;
  });
  const labelObstacles = roomLabels.map((r) => ({
    ...r.box,
    h: r.box.h + (layers.heights ? 24 * unitsPerPixel : 0),
  }));
  const labels = placeDimensionLabels(candidates, labelObstacles, unitsPerPixel);
  const exportSvg = () => {
    const svg = svgRef.current;
    if (!svg) return;
    const clone = svg.cloneNode(true) as SVGSVGElement;
    const originals = [svg, ...svg.querySelectorAll("*")],
      copies = [clone, ...clone.querySelectorAll("*")];
    originals.forEach((node, i) => {
      const computed = getComputedStyle(node);
      for (const property of [
        "fill",
        "stroke",
        "stroke-width",
        "stroke-dasharray",
        "font-size",
        "font-family",
        "font-weight",
        "paint-order",
        "opacity",
        "display",
        "text-anchor",
        "dominant-baseline",
      ]) {
        (copies[i] as SVGElement).style.setProperty(property, computed.getPropertyValue(property));
      }
    });
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    clone.setAttribute("width", String(viewport.width));
    clone.setAttribute("height", String(viewport.height));
    save(
      new Blob([`<?xml version="1.0" encoding="UTF-8"?>\n${clone.outerHTML}`], {
        type: "image/svg+xml",
      }),
      `внутренние-размеры-${visibleFloor}-этаж.svg`,
    );
  };
  const stair = stairLayout(spec);
  return (
    <div className="dimensions-view">
      <div className="dimensions-toolbar">
        <div>
          <span className="eyebrow">ОБМЕРНЫЙ РЕЖИМ</span>
          <h2>Внутренние размеры</h2>
        </div>
        <div className="dimensions-actions">
          {floor === "all" && (
            <div className="unit-switch" aria-label="Этаж чертежа">
              {[1, 2].map((n) => (
                <button
                  key={n}
                  className={allFloor === n ? "active" : ""}
                  onClick={() => setAllFloor(n)}
                >
                  {n} этаж
                </button>
              ))}
            </div>
          )}
          <button
            className="dimension-action"
            onClick={() => {
              onSelect("");
              setSelectedWall("");
              fit();
            }}
          >
            <Maximize size={16} /> Весь план
          </button>
          <button className="dimension-action" onClick={exportSvg}>
            <Download size={16} /> SVG
          </button>
          <div className="unit-switch" aria-label="Единицы">
            {(["mm", "m"] as const).map((u) => (
              <button key={u} className={unit === u ? "active" : ""} onClick={() => setUnit(u)}>
                {u === "mm" ? "мм" : "м"}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="dimensions-content">
        <div className="dimensions-canvas-wrap">
          <div className="dimensions-note">
            <Ruler size={15} /> Размеры между внутренними углами. Выберите комнату или сторону
            стены.
          </div>
          <svg
            ref={svgRef}
            className="dimension-plan"
            viewBox={viewBox.join(" ")}
            role="img"
            aria-label="План внутренних размеров комнат"
            onPointerDown={(e) => {
              drag.current = { x: e.clientX, y: e.clientY, box: viewBox, moved: false };
              suppressClick.current = false;
            }}
            onPointerMove={(e) => {
              if (!drag.current) return;
              const d = drag.current,
                dx = e.clientX - d.x,
                dy = e.clientY - d.y;
              d.moved ||= Math.hypot(dx, dy) > 4;
              if (!d.moved) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              const scale = Math.max(d.box[2] / viewport.width, d.box[3] / viewport.height);
              setViewBox([d.box[0] - dx * scale, d.box[1] - dy * scale, d.box[2], d.box[3]]);
            }}
            onPointerUp={() => {
              suppressClick.current = drag.current?.moved ?? false;
              drag.current = null;
            }}
            onPointerCancel={() => {
              drag.current = null;
            }}
            onWheel={(e) => {
              e.preventDefault();
              zoom(e.deltaY > 0 ? 1.12 : 0.89);
            }}
          >
            <defs>
              <pattern id="dim-grid" width="1" height="1" patternUnits="userSpaceOnUse">
                <path d="M1 0 L0 0 0 1" fill="none" stroke="#dbe7eb" strokeWidth=".012" />
              </pattern>
            </defs>
            <rect
              x={viewBox[0] - 30}
              y={viewBox[1] - 30}
              width={viewBox[2] + 60}
              height={viewBox[3] + 60}
              fill="url(#dim-grid)"
            />
            {rooms.map((room) => (
              <polygon
                key={room.id}
                className="dimension-room"
                data-room-id={room.id}
                points={room.polygon.map((p) => p.join(",")).join(" ")}
                fill={room.id === selectedRoom?.id ? "#d4eaf0" : "#edf3f5"}
                stroke="#a0b7c0"
                strokeWidth=".018"
                onClick={() => selectRoom(room.id)}
              />
            ))}
            {/* Structural segments form the background; no axis lengths or labels. */}
            {walls.map((w) => (
              <g key={w.id} className="structural-wall" pointerEvents="none">
                <line
                  x1={w.a[0]}
                  y1={w.a[1]}
                  x2={w.b[0]}
                  y2={w.b[1]}
                  stroke="#355c6b"
                  strokeWidth={w.t}
                />
                {layers.openings &&
                  (w.openings ?? []).map((o) => {
                    const a = wallPoint(w, o.start),
                      b = wallPoint(w, o.start + o.width);
                    return (
                      <line
                        key={o.id}
                        x1={a[0]}
                        y1={a[1]}
                        x2={b[0]}
                        y2={b[1]}
                        stroke="#d37b42"
                        strokeWidth=".12"
                      />
                    );
                  })}
              </g>
            ))}
            {layers.stairs && (
              <g className="stair-dimension" pointerEvents="none">
                <rect x={stair.x} y={stair.z} width={stair.width} height={stair.depth} />
                {Array.from({ length: stair.lowerTreads }, (_, i) => (
                  <line
                    key={`lo${i}`}
                    x1={stair.entryX - i * stair.lowerGoing}
                    x2={stair.entryX - i * stair.lowerGoing}
                    y1={stair.lowerZ}
                    y2={stair.lowerZ + stair.lowerWidth}
                  />
                ))}
                {Array.from({ length: stair.upperTreads }, (_, i) => (
                  <line
                    key={`up${i}`}
                    x1={stair.turnX + i * stair.upperGoing}
                    x2={stair.turnX + i * stair.upperGoing}
                    y1={stair.upperZ}
                    y2={stair.upperZ + stair.upperWidth}
                  />
                ))}
              </g>
            )}
            {faces.map((face) => {
              const n = face.normal,
                centerA = face.a.map((v, i) => v - (n[i] * face.t) / 2),
                centerB = face.b.map((v, i) => v - (n[i] * face.t) / 2);
              const active = selectedWall === face.id;
              return (
                <g
                  key={face.id}
                  className={`dimension-wall room-wall-face ${active ? "selected" : ""}`}
                  role="button"
                  tabIndex={0}
                  aria-pressed={active}
                  aria-label={`${face.roomName}, стена ${face.number}, внутренний размер ${dimensionNumber(face.length, unit)}`}
                  data-face-id={face.id}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => setSelectedWall(face.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setSelectedWall(face.id);
                    }
                  }}
                >
                  <line
                    className="face-selection-band"
                    x1={centerA[0]}
                    y1={centerA[1]}
                    x2={centerB[0]}
                    y2={centerB[1]}
                    strokeWidth={face.t}
                    style={{ stroke: active ? "#127c9f" : "transparent" }}
                  />
                  <line
                    className="face-hit"
                    x1={face.a[0]}
                    y1={face.a[1]}
                    x2={face.b[0]}
                    y2={face.b[1]}
                    stroke="transparent"
                    strokeWidth="12"
                    vectorEffect="non-scaling-stroke"
                  />
                  <line
                    className="wall-focus-ring"
                    x1={face.a[0]}
                    y1={face.a[1]}
                    x2={face.b[0]}
                    y2={face.b[1]}
                    vectorEffect="non-scaling-stroke"
                  />
                  <title>
                    {face.roomName} · стена {face.number}: {dimensionNumber(face.length, unit)} по
                    внутренней грани
                  </title>
                </g>
              );
            })}
            {/* All annotations are drawn last, above wall geometry. */}
            <g className="dimension-annotations" pointerEvents="none">
              {roomLabels.map(({ room, text, font }) => (
                <g key={room.id}>
                  <text
                    x={room.label[0]}
                    y={room.label[1]}
                    textAnchor="middle"
                    fill="#315b6c"
                    fontSize={font}
                    fontWeight="650"
                  >
                    {text}
                  </text>
                  {layers.heights && room.id === selectedRoom?.id && (
                    <text
                      x={room.label[0]}
                      y={room.label[1] + font * 1.5}
                      textAnchor="middle"
                      fontSize={font * 0.8}
                      fill="#5d7c89"
                    >
                      H {dimensionNumber(roomHeight(room, spec), unit)}
                    </text>
                  )}
                </g>
              ))}
              {labels.map((label) => (
                <g
                  key={label.id}
                  data-dimension-label={label.id}
                  data-label-box={[label.box.x, label.box.y, label.box.w, label.box.h].join(",")}
                >
                  {label.kind === "wall" && (
                    <line
                      x1={label.a[0] + label.normal[0] * 10 * unitsPerPixel}
                      y1={label.a[1] + label.normal[1] * 10 * unitsPerPixel}
                      x2={label.b[0] + label.normal[0] * 10 * unitsPerPixel}
                      y2={label.b[1] + label.normal[1] * 10 * unitsPerPixel}
                      stroke="#91adb9"
                      strokeWidth="1"
                      vectorEffect="non-scaling-stroke"
                    />
                  )}
                  <g
                    transform={`translate(${label.x} ${label.y}) rotate(${label.vertical ? -90 : 0})`}
                  >
                    <rect
                      x={-label.width / 2}
                      y={-label.height / 2}
                      width={label.width}
                      height={label.height}
                      rx={3 * unitsPerPixel}
                      fill="#fff"
                      fillOpacity=".96"
                    />
                    <text
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontFamily="system-ui, sans-serif"
                      fontSize={12 * unitsPerPixel}
                      fontWeight={label.faceId === selectedWall ? 700 : 550}
                      fill={label.kind === "opening" ? "#a65e2d" : "#24576b"}
                    >
                      {label.text}
                    </text>
                  </g>
                </g>
              ))}
            </g>
          </svg>
          <div className="dimension-zoom">
            <button onClick={() => zoom(0.82)} aria-label="Увеличить">
              +
            </button>
            <button onClick={() => zoom(1.22)} aria-label="Уменьшить">
              −
            </button>
          </div>
        </div>
        <aside className="dimensions-panel">
          <span className="eyebrow">СЛОИ</span>
          {(
            [
              ["walls", "Внутренние длины"],
              ["openings", "Размеры проёмов"],
              ["heights", "Высота помещения"],
              ["thickness", "Толщина стен"],
              ["stairs", "Лестница"],
            ] as const
          ).map(([key, label]) => (
            <label className="dimension-check" key={key}>
              <input
                type="checkbox"
                checked={layers[key]}
                onChange={() => setLayers((v) => ({ ...v, [key]: !v[key] }))}
              />
              <span>{label}</span>
            </label>
          ))}
          <div className="dimension-legend">
            <i className="legend-wall" /> внутренняя грань <i className="legend-opening" /> проём
          </div>
          <div className="dimension-summary">
            <strong>{visibleFloor} этаж</strong>
            <span>{rooms.length} помещений · размеры между внутренними углами</span>
          </div>
          {selectedRoom ? (
            <div className="dimension-selection">
              <span className="eyebrow">{selectedRoom.name}</span>
              <span>Площадь {ru(polygonArea(selectedRoom.polygon), 1)} м²</span>
              <button onClick={() => fit(selectedRoom.id)}>Приблизить к комнате</button>
              <div className="room-face-list" aria-label="Стены помещения">
                {faces
                  .filter((f) => f.roomId === selectedRoom.id)
                  .map((f) => (
                    <button
                      key={f.id}
                      className={selectedWall === f.id ? "active" : ""}
                      onClick={() => setSelectedWall(f.id)}
                    >
                      <span>Стена {f.number}</span>
                      <strong>{dimensionNumber(f.length, unit)}</strong>
                    </button>
                  ))}
              </div>
            </div>
          ) : (
            <p className="dimension-footnote">
              Выберите комнату: её стены и все короткие участки появятся в списке.
            </p>
          )}
          {selectedFace ? (
            <WallElevation
              wall={selectedFace as DimensionWall}
              spec={spec}
              unit={unit}
              onClose={() => setSelectedWall("")}
            />
          ) : (
            <div className="dimension-empty">
              <Ruler size={19} />
              <span>Выберите сторону стены для развёртки всей внутренней поверхности.</span>
            </div>
          )}
          <p className="dimension-footnote">
            Одна сторона комнаты — один размер, включая проёмы. Короткие подписи появляются при
            увеличении; все значения доступны в списке стен.
          </p>
        </aside>
      </div>
    </div>
  );
}

function WallElevation({
  wall,
  spec,
  unit,
  onClose,
}: {
  wall: DimensionWall;
  spec: typeof originalSpec;
  unit: "mm" | "m";
  onClose: () => void;
}) {
  const len = wallLength(wall);
  const samples = Array.from({ length: Math.ceil(len / 0.04) + 1 }, (_, i) => {
    const x = (len * i) / Math.ceil(len / 0.04);
    return [x, wallTop(wall, spec, x)];
  });
  const maxTop = Math.max(...samples.map((p) => p[1])),
    base = maxTop;
  const openings = wall.openings ?? [];
  const thicknesses = wall.thicknesses ?? [wall.t];
  return (
    <section className="wall-elevation">
      <div className="wall-elevation-head">
        <div>
          <span className="eyebrow">ВНУТРЕННЯЯ ПОВЕРХНОСТЬ</span>
          <strong>
            {wall.roomName} · стена {wall.number}
          </strong>
        </div>
        <button onClick={onClose} aria-label="Закрыть развёртку">
          <X size={16} />
        </button>
      </div>
      <div className="face-measurements">
        <strong>Длина {dimensionNumber(len, unit)}</strong>
        <span>
          Высота {dimensionNumber(Math.min(...samples.map((p) => p[1])), unit)}
          {Math.max(...samples.map((p) => p[1])) - Math.min(...samples.map((p) => p[1])) > 0.005
            ? `–${dimensionNumber(maxTop, unit)}`
            : ""}
        </span>
        {thicknesses.length > 0 && (
          <span>Толщина {thicknesses.map((t) => dimensionNumber(t, unit)).join(" / ")}</span>
        )}
      </div>
      <svg
        viewBox={`-.1 -.1 ${len + 0.2} ${maxTop + 0.2}`}
        role="img"
        aria-label={`Внутренняя развёртка: ${wall.roomName}, стена ${wall.number}`}
      >
        <polygon
          className="elevation-wall"
          points={[
            ...samples.map(([x, h]) => `${x},${base - h}`),
            `${len},${base}`,
            `0,${base}`,
          ].join(" ")}
        />
        {openings.map((o, i) => (
          <g className="elevation-opening" key={o.id}>
            <rect x={o.start} y={base - o.sill - o.height} width={o.width} height={o.height} />
            <text x={o.start + o.width / 2} y={base - o.sill - o.height / 2} textAnchor="middle">
              {i + 1}
            </text>
          </g>
        ))}
      </svg>
      {openings.length > 0 && (
        <div className="face-opening-list">
          {openings.map((o, i) => (
            <div key={o.id}>
              <strong>
                {i + 1}. {openingKind(o.kind)} · {dimensionNumber(o.width, unit)} ×{" "}
                {dimensionNumber(o.height, unit)}
              </strong>
              <span>
                От начала стены {dimensionNumber(o.start, unit)} · низ{" "}
                {dimensionNumber(o.sill, unit)}
              </span>
            </div>
          ))}
        </div>
      )}
      <p className="wall-elevation-note">
        Длина между внутренними углами комнаты. Высоты — от её пола. Проёмы входят в общую длину.
      </p>
    </section>
  );
}

const Scene = React.memo(function Scene({
  spec,
  design,
  deepShadows,
  wideWalk,
  floor,
  view,
  split,
  ceilings,
  furniture,
  curtains,
  lighting,
  equipment,
  electrical,
  cut,
  labels,
  landscape,
  windows,
  showDoors,
  selected,
  onSelect,
  onReady,
  onMeasure,
  onError,
}: {
  spec: typeof originalSpec;
  design: InteriorDesign;
  deepShadows: boolean;
  wideWalk: boolean;
  floor: Floor;
  view: View;
  split: boolean;
  ceilings: boolean;
  furniture: boolean;
  curtains: boolean;
  lighting: Lighting;
  equipment: boolean;
  electrical: boolean;
  cut: boolean;
  labels: boolean;
  landscape: boolean;
  windows: boolean;
  showDoors: boolean;
  selected: string;
  onSelect: (id: string) => void;
  onReady: (api: SceneAPI | null) => void;
  onMeasure: (v: string) => void;
  onError: (s: string) => void;
}) {
  const host = useRef<HTMLDivElement>(null),
    state = useRef<{
      home: () => void;
      resetMeasurement: () => void;
      requestFrame: () => void;
    } | null>(null);
  const props = {
    design,
    deepShadows,
    wideWalk,
    floor,
    view,
    split,
    ceilings,
    furniture,
    curtains,
    lighting,
    equipment,
    electrical,
    cut,
    labels,
    landscape,
    windows,
    showDoors,
    selected,
    onSelect,
    onMeasure,
  };
  const latest = useRef(props);
  React.useLayoutEffect(() => {
    latest.current = props;
    state.current?.requestFrame();
  });
  useEffect(() => {
    const el = host.current!;
    let frame = 0,
      live = true;
    // At most one outstanding frame, including when several inputs arrive
    // between paints. Motion schedules its own continuation until settled.
    function requestFrame() {
      if (!live || frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        renderFrame();
      });
    }
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        preserveDrawingBuffer: true,
      });
    } catch {
      el.classList.add("ready");
      onError(
        "Для 3D нужен WebGL. Включите аппаратное ускорение или откройте просмотрщик в другом браузере.",
      );
      return () => el.classList.remove("ready");
    }
    // A software rasterizer can report many CPU cores and full WebGL support.
    // Choose once, before creating any lighting resources or warming programs.
    const gl = renderer.getContext();
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const softwareRenderer =
      info &&
      /swiftshader|llvmpipe|softpipe|microsoft basic render driver/i.test(
        gl.getParameter(info.UNMASKED_RENDERER_WEBGL),
      );
    const fullLighting =
      !softwareRenderer &&
      matchMedia("(pointer: fine)").matches &&
      (navigator.hardwareConcurrency || 8) > 4 &&
      renderer.capabilities.maxTextures >= 16 &&
      renderer.extensions.has("EXT_color_buffer_float");
    renderer.setPixelRatio(Math.min(devicePixelRatio, fullLighting ? 2 : 1.5));
    renderer.setClearColor(0xe9eef2);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.localClippingEnabled = true;
    el.appendChild(renderer.domElement);
    renderer.domElement.tabIndex = 0;
    renderer.domElement.setAttribute("aria-label", "3D-вид дома");
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, 1, 0.05, 150);
    let shading: ReturnType<typeof createAmbientOcclusion>;
    try {
      shading = createAmbientOcclusion(renderer, scene, camera, fullLighting);
    } catch (error) {
      console.warn("Ambient occlusion not available", error);
      shading = null;
    }
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.09;
    controls.maxPolarAngle = Math.PI * 0.495;
    controls.minDistance = 2;
    controls.maxDistance = 110;
    controls.screenSpacePanning = true;
    controls.addEventListener("change", requestFrame);
    const viewerSpec = bathDesign(officeDesign(spec));
    // Temporarily omit the wardrobe in the viewer only, preserving the source model.
    viewerSpec.furniture.items = viewerSpec.furniture.items.filter(
      (item) => item.id !== "F2-FUR-GUEST-WARDROBE",
    );
    const { root, floors, materials } = buildHouse(viewerSpec);
    batchElectrical(floors, addAsBuiltElectrical(viewerSpec, floors));
    scene.add(root);
    const modelBounds = new THREE.Box3().setFromObject(root);
    // Keep the millimetre-thick finishes in separate depth samples even
    // when the entire house is framed on a narrow phone. Leave clearance
    // for the exploded floor, open doors and movable furnishings.
    const overviewBounds = new THREE.Box3();
    const viewBounds = new THREE.Box3();
    const draw = () => {
      const { view, deepShadows, landscape } = latest.current;
      const near =
        view === "orbit"
          ? THREE.MathUtils.clamp(overviewBounds.distanceToPoint(camera.position) * 0.1, 0.05, 3)
          : 0.05;
      if (camera.near !== near) {
        camera.near = near;
        camera.updateProjectionMatrix();
      }
      details.update(view === "walk" && latest.current.furniture);
      if (shading && deepShadows) {
        camera.updateMatrixWorld();
        // The studio's shadow catcher doesn't write depth. The outdoor
        // terrain may be closer than the building, so never cull AO there.
        const closest =
          view === "orbit" && !landscape
            ? -viewBounds.copy(overviewBounds).applyMatrix4(camera.matrixWorldInverse).max.z
            : 0;
        shading.render(view === "walk", closest);
      } else renderer.render(scene, camera);
    };
    const modelCenter = modelBounds.getCenter(new THREE.Vector3());
    const daylight = createDaylight(
      scene,
      renderer,
      modelBounds,
      fullLighting ? "high" : "balanced",
    );
    const horizonFog = new THREE.Fog(0xc3d0da, 35, 91);
    const lawn = createOutdoorGround(modelBounds, { dense: fullLighting });
    scene.add(lawn);
    const backdrop = new THREE.Color(0xe4e9e6);
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(200, 200),
      new THREE.ShadowMaterial({ color: 0x203833, opacity: 0.19, depthWrite: false }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(modelCenter.x, modelBounds.min.y - 0.03, modelCenter.z);
    ground.receiveShadow = true;
    scene.add(ground);
    const labelNodes = spec.rooms
      .map((r) => {
        const div = document.createElement("button");
        div.type = "button";
        div.className = "room-label";
        div.textContent = r.name.replace(/ · [12] этаж$/, "");
        const area = polygonArea(r.polygon);
        div.title = `${r.name} · ${ru(area)} м²`;
        div.setAttribute("aria-label", `Выбрать помещение ${r.name}`);
        div.onclick = () => latest.current.onSelect(r.id);
        el.appendChild(div);
        return { r, div, area, w: 0, h: 0 };
      })
      .sort((a, b) => b.area - a.area);
    const ray = new THREE.Raycaster(),
      pointer = new THREE.Vector2();
    const rooms: THREE.Object3D[] = [];
    const furnitureSpec = new Map(spec.furniture.items.map((f) => [f.id, f]));
    root.traverse((o: any) => {
      if (o.isMesh) {
        if (o.userData.kind === "room") rooms.push(o);
        // Glazing should admit sunlight; opaque frames still project shadows.
        o.material = o.material.clone();
        if (o.userData.kind === "window" && o.name === o.userData.openingId)
          configureThinGlazing(o);
        if (o.userData.kind === "room") {
          const id = String(o.userData.roomId);
          // Display materials only. The measured JSON and GLB remain unchanged.
          if (/GARAGE|BOILER/.test(id)) o.material.color.set(0xa6a5a0);
          else if (/BATH|SHOWER/.test(id)) o.material.color.set(0xd2c7b9);
          else o.material.color.set(0xc5ac91);
        } else if (o.userData.kind === "wall") {
          o.material.color.set(
            String(o.userData.wallId).startsWith("GARAGE-") ? 0xeeeeeb : 0xe4dbce,
          );
        } else if (o.userData.kind === "stairs") {
          o.material.color.set(0xf1ebe2);
        } else if (o.userData.kind === "ceiling") {
          o.material.color.set(0xe8dfd3);
          if (o.userData.floor === 1 && o.userData.roomId !== spec.garage.roomId) {
            // The finish and structural slab share the underside at groundHeight.
            // Bias only the viewport depth buffer; never shift room dimensions.
            o.material.polygonOffset = true;
            o.material.polygonOffsetFactor = -2;
            o.material.polygonOffsetUnits = -4;
            o.userData.slabBackedCeiling = true;
          }
        } else if (o.userData.kind === "slab") {
          o.material.color.set(0xb9b1a6);
        }
        const furnishing = furnitureSpec.get(o.userData.furnitureId);
        // The separate countertop starts at h−0.03. End the cabinet case at
        // that joint instead of drawing two coincident side faces for 10 mm.
        // This is only a viewport correction; the outer extents are unchanged.
        let joinedCarcass = false;
        if (
          furnishing &&
          ["kitchen", "cabinet", "wardrobe", "vanity"].includes(furnishing.kind) &&
          o.geometry instanceof THREE.BoxGeometry
        ) {
          const [w, h, d] = furnishing.size;
          const { width, height, depth } = o.geometry.parameters;
          if (
            h > 0.05 &&
            Math.abs(width - w) < 1e-6 &&
            Math.abs(depth - d) < 1e-6 &&
            Math.abs(height - (h - 0.04)) < 1e-6 &&
            Math.abs(o.position.y - h / 2) < 1e-6 &&
            Math.abs(o.position.x) < 1e-6 &&
            Math.abs(o.position.z) < 1e-6
          ) {
            o.geometry.dispose();
            o.geometry = new THREE.BoxGeometry(w, h - 0.05, d);
            o.position.y -= 0.005;
            joinedCarcass = true;
          }
        }
        const swatch = o.material.color?.getHex();
        const isSoft =
          furnishing &&
          ["sofa", "bed", "chair", "crib", "stool"].includes(furnishing.kind) &&
          (swatch === 0x80978d ||
            swatch === 0xd8d5c9 ||
            (furnishing.kind === "bed" && swatch === 0xf2eee4));
        const isWood = furnishing && swatch === 0xb68c61;
        if (!joinedCarcass && (isSoft || isWood) && o.geometry instanceof THREE.BoxGeometry) {
          const { width, height, depth } = o.geometry.parameters;
          if (width > 0.034 && height > 0.024 && depth > 0.034) {
            const previous = o.geometry;
            const radius = Math.min(isSoft ? 0.047 : 0.006, Math.min(width, height, depth) * 0.27);
            o.geometry = new RoundedBoxGeometry(width, height, depth, isSoft ? 3 : 1, radius);
            previous.dispose();
          }
        }
        configureHouseMaterial(o, undefined, isSoft ? "cloth" : isWood ? "joinery" : undefined);
      }
    });
    finishStairSlabReveal(root, spec);
    finishStairInterfloorWall(root, spec);
    applyStairWallWash(root, spec);
    detailLivingKitchenFurniture(root);
    installWallHungToilets(root, spec);
    const chandelier = stairChandelier(spec);
    floors[2].add(chandelier.fixture);
    const details = bathroomDetails(root, floors, spec, camera);
    const bath = fitUpstairsBath(floors[2], spec);
    const kitchenLights = applyKitchenReference(root, spec);
    applyAsBuiltWindows(root, spec);
    floors[1].add(createAsBuiltBoiler(spec));
    finishOfficeRadiator(root);
    const poster = new THREE.TextureLoader().load("./office-poster.webp", requestFrame);
    poster.colorSpace = THREE.SRGBColorSpace;
    poster.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const office = createOfficeReference(spec, poster);
    const garage = createGarageReference(spec, root);
    const garageWallsFinish = createGarageWallFinish(spec);
    floors[1].add(garageWallsFinish, garage.gate);
    garage.furniture.traverse((object) => {
      if (object instanceof THREE.Mesh)
        object.userData = { floor: 1, roomId: spec.garage.roomId, kind: "reference-decoration" };
    });
    garage.fixtures.traverse((object) => {
      if (object instanceof THREE.Mesh)
        object.userData = { floor: 1, roomId: spec.garage.roomId, kind: "garage-fixture" };
    });
    const garageLights = garage.fixtures.children.filter((object) => object instanceof THREE.Light);
    floors[1].add(
      office.furniture,
      office.finishes,
      office.lights,
      garage.furniture,
      garage.fixtures,
    );
    const doors = createFlushDoors(spec, floors);
    addBaseboards(spec, floors);
    root.traverse((mesh) => {
      if (mesh instanceof THREE.Mesh && mesh.name.startsWith("DoorWallInfill:"))
        configureHouseMaterial(mesh, undefined, "plaster");
    });
    const stairFinish = createStairFinish(spec);
    floors[1].add(stairFinish.march);
    floors[2].add(stairFinish.deck);
    addGarageSteps(spec, floors[1]);
    const walk = createWalkthrough({
      requestFrame,
      camera,
      canvas: renderer.domElement,
      root,
      doorBlocks: doors.blocks,
    });
    const doorAction = document.createElement("button");
    doorAction.className = "door-action";
    doorAction.type = "button";
    doorAction.hidden = true;
    el.appendChild(doorAction);
    let lastDoorTime = 0,
      lastDoorShadow = 0,
      doorShadowPending = false;
    function doorAt(x: number, y: number) {
      if (latest.current.view !== "walk" || !latest.current.showDoors) return;
      return doors.target(camera, x, y);
    }
    function operateDoor(x = 0, y = 0) {
      const id = doorAt(x, y);
      if (id) {
        doors.toggle(id);
        needsDraw = true;
        requestFrame();
        return true;
      }
      return false;
    }
    doorAction.onclick = () => operateDoor();
    const doorKey = (event: KeyboardEvent) => {
      if (
        event.code !== "KeyE" ||
        event.repeat ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey ||
        (event.target instanceof HTMLElement &&
          event.target.closest("input,textarea,select,[contenteditable=true]"))
      )
        return;
      if (operateDoor()) event.preventDefault();
    };
    window.addEventListener("keydown", doorKey);
    const upperEnvelope = createUpperEnvelope(spec, floors[2]);
    upperEnvelope.traverse((object) => {
      if (object instanceof THREE.Mesh) configureHouseMaterial(object, undefined, "plaster");
    });
    floors[2].add(upperEnvelope);
    const linen = wovenFabric(false);
    const curtainLights = installCurtainPockets(spec, floors, linen.map);
    const interior = createInteriorScene(root, floors, spec);
    const officeWalls = createOfficeWalls(spec);
    floors[1].add(...officeWalls.walls);
    const referenceSurfaces = createReferenceSurfaces(root, spec);
    const grain = nightstandOak();
    const bedroomFurniture = createBedroomFurniture(spec, linen, grain);
    const bedroomDetails = createBedroomDetails(spec, linen, grain);
    floors[2].add(bedroomFurniture, bedroomDetails.group, bedroomDetails.lights);
    // Emitters are positioned from measured openings, never from the camera.
    const levelTwo = spec.parameters.groundHeight + spec.parameters.slabThickness;
    const windowByRoom = new Map<string, WindowEmitter[]>();
    const lightWalls = wallSet(spec);
    for (const wall of lightWalls) {
      const len = wallLength(wall);
      if (len <= 0.0001) continue;
      const ux = (wall.b[0] - wall.a[0]) / len,
        uz = (wall.b[1] - wall.a[1]) / len;
      for (const opening of wall.openings ?? []) {
        if (opening.kind !== "window") continue;
        const [x, z] = wallPoint(wall, opening.start + opening.width / 2);
        for (const sign of [-1, 1]) {
          const nx = -uz * sign,
            nz = ux * sign;
          const inset = wall.t / 2 + 0.12;
          const point: [number, number] = [x + nx * inset, z + nz * inset];
          const room = spec.rooms.find(
            (r) => r.floor === wall.floor && pointInPolygon(point, r.polygon),
          );
          if (!room) continue;
          const storyY = room.floor === 2 ? levelTwo : 0;
          const floorY = storyY + roomFloorOffset(room, spec);
          const windows = windowByRoom.get(room.id) ?? [];
          windows.push({
            floor: room.floor,
            x: point[0],
            z: point[1],
            y: storyY + opening.sill + opening.height * 0.5,
            floorY,
            ceilingY: floorY + roomHeight(room, spec),
            nx,
            nz,
            width: opening.width,
            height: opening.height,
          });
          windows.sort((a, b) => b.width * b.height - a.width * a.height);
          windowByRoom.set(room.id, windows);
        }
      }
    }
    const windowLighting = createWindowLighting(
      scene,
      windowByRoom,
      modelBounds,
      fullLighting,
      daylight.direction,
      lightWalls,
      spec.rooms,
      levelTwo,
    );
    let queuedBedroomShot: BedroomShot | undefined;
    let queuedReferenceShot: ReferenceView | undefined;
    let shownDesign: InteriorDesign | undefined;
    let walking = false;
    let visibleMeshes: THREE.Mesh[] = [];
    let lastVisibility: typeof latest.current | undefined;
    let needsAppearance = true;
    const labelPoint = new THREE.Vector3();
    const upperSlab = root.getObjectByName("F2-SLAB");
    const labelRay = new THREE.Raycaster();
    const labelDirection = new THREE.Vector3();
    const lastCameraPosition = new THREE.Vector3(Infinity, Infinity, Infinity);
    const lastCameraRotation = new THREE.Quaternion();
    let needsDraw = true;
    const lowerCut = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0);
    const upperCut = lowerCut.clone();
    const lowerPlanes = [lowerCut],
      upperPlanes = [upperCut];
    const noPlanes: THREE.Plane[] = [];
    let measureFloor: number | null = null;
    let measureMode = false,
      points: THREE.Vector3[] = [],
      measureGroup = new THREE.Group();
    scene.add(measureGroup);
    let down = [0, 0];
    const resetMeasurement = () => {
      measureMode = false;
      measureFloor = null;
      points = [];
      el.style.cursor = "grab";
      measureGroup.traverse((o: any) => {
        o.geometry?.dispose();
        o.material?.dispose();
      });
      measureGroup.clear();
      needsDraw = true;
      requestFrame();
      latest.current.onMeasure("");
    };
    const pick = (event: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.set(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        (-(event.clientY - rect.top) / rect.height) * 2 + 1,
      );
      ray.setFromCamera(pointer, camera);
      return ray.intersectObjects(rooms).find((h) => {
        let par: any = h.object;
        while (par) {
          if (!par.visible) return false;
          par = par.parent;
        }
        return true;
      });
    };
    let tap: number | null = null;
    const pointerDown = (e: PointerEvent) => {
      down = [e.clientX, e.clientY];
      tap = e.isPrimary && e.button === 0 ? e.pointerId : null;
    };
    const cancelDoorTap = () => {
      tap = null;
    };
    const trackDoorTap = (e: PointerEvent) => {
      if (tap === e.pointerId && Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5)
        cancelDoorTap();
    };
    const pointerUp = (e: PointerEvent) => {
      const tapped = tap === e.pointerId;
      tap = null;
      if (latest.current.view === "walk") {
        if (tapped && e.button === 0 && Math.hypot(e.clientX - down[0], e.clientY - down[1]) <= 5) {
          const rect = renderer.domElement.getBoundingClientRect();
          operateDoor(
            ((e.clientX - rect.left) * 2) / rect.width - 1,
            1 - ((e.clientY - rect.top) * 2) / rect.height,
          );
        }
        return;
      }
      if (e.button !== 0 || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
      const hit = pick(e);
      if (!hit) return;
      if (!measureMode) {
        latest.current.onSelect(hit.object.userData.roomId);
        return;
      }
      if (points.length === 2) resetMeasurement();
      if (measureFloor !== null && hit.object.userData.floor !== measureFloor) {
        latest.current.onMeasure("Вторая точка должна быть на том же этаже");
        return;
      }
      measureFloor = hit.object.userData.floor;
      measureMode = true;
      points.push(hit.point.clone().add(new THREE.Vector3(0, 0.055, 0)));
      const dot = new THREE.Mesh(
        new THREE.SphereGeometry(0.065, 12, 8),
        new THREE.MeshBasicMaterial({ color: 0x0c749d, depthTest: false }),
      );
      dot.position.copy(points.at(-1)!);
      dot.renderOrder = 20;
      measureGroup.add(dot);
      needsDraw = true;
      requestFrame();
      if (points.length === 2) {
        const line = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(points),
          new THREE.LineBasicMaterial({ color: 0x0c749d, depthTest: false }),
        );
        line.renderOrder = 20;
        measureGroup.add(line);
        latest.current.onMeasure(ru(points[0].distanceTo(points[1]), 3) + " м");
        measureMode = false;
        el.style.cursor = "grab";
      } else latest.current.onMeasure("Укажите вторую точку на полу");
    };
    renderer.domElement.addEventListener("pointermove", trackDoorTap);
    renderer.domElement.addEventListener("pointercancel", cancelDoorTap);
    renderer.domElement.addEventListener("pointerdown", pointerDown);
    renderer.domElement.addEventListener("pointerup", pointerUp);
    const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
    const fromPosition = new THREE.Vector3(),
      fromTarget = new THREE.Vector3();
    const transitionDuration = 420;
    let transitionStart = 0;
    let framedRooms: typeof spec.rooms | null = null;
    let desiredPos: THREE.Vector3 | null = null,
      desiredTarget: THREE.Vector3 | null = null;
    // A manual gesture takes over from floor changes, room focus and Home.
    const stopCameraTransition = () => {
      desiredPos = null;
      desiredTarget = null;
    };
    const takeControl = () => {
      framedRooms = null;
      stopCameraTransition();
    };
    controls.addEventListener("start", takeControl);
    const frameRooms = (list: typeof spec.rooms) => {
      const corners: THREE.Vector3[] = [];
      const pad = spec.parameters.outerWallThickness;
      for (const r of list) {
        const base =
          (r.floor === 2
            ? spec.parameters.groundHeight +
              spec.parameters.slabThickness +
              (latest.current.floor === "all" && latest.current.split ? 4.8 : 0)
            : 0) + roomFloorOffset(r, spec);
        const top = base + roomHeight(r, spec);
        for (const [x, z] of r.polygon)
          for (const dx of [-pad, pad])
            for (const dz of [-pad, pad]) {
              corners.push(
                new THREE.Vector3(x + dx, base, z + dz),
                new THREE.Vector3(x + dx, top, z + dz),
              );
            }
      }
      if (!corners.length) return;
      const mode = latest.current.view;
      const direction = (
        mode === "front"
          ? new THREE.Vector3(0, 0.12, 1)
          : camera.aspect < 0.9
            ? new THREE.Vector3(2, 38, 12)
            : new THREE.Vector3(-16, 29, 17)
      ).normalize();
      const right = new THREE.Vector3().crossVectors(camera.up, direction).normalize();
      const up = new THREE.Vector3().crossVectors(direction, right).normalize();
      const center = new THREE.Box3().setFromPoints(corners).getCenter(new THREE.Vector3());
      const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)),
        tanH = tanV * camera.aspect;
      const verticalPadding = matchMedia("(max-width: 760px) and (min-height: 541px)").matches
        ? Math.max(1.23, height / Math.max(height - 220, 200))
        : 1.23;
      let distance = 3;
      // Fit the L-shaped footprint, including the garage, instead of
      // reserving space for the absent corner of a rectangular box.
      for (const point of corners) {
        point.sub(center);
        distance = Math.max(
          distance,
          (Math.abs(point.dot(right)) * 1.16) / tanH + point.dot(direction),
          (Math.abs(point.dot(up)) * verticalPadding) / tanV + point.dot(direction),
        );
      }
      desiredTarget = center;
      desiredPos = center.clone().addScaledVector(direction, distance);
      framedRooms = list;
      fromPosition.copy(camera.position);
      fromTarget.copy(controls.target);
      transitionStart = performance.now();
      requestFrame();
    };
    const placeOnFloor = (level: Floor) => {
      const room = spec.rooms.find((r) => r.id === (level === "2" ? "F2-HALL" : "F1-HALL"));
      if (room) walk.place(room.label[0], room.label[1], room.floor === 2 ? 2 : 1);
    };
    const bedroomShot = (shot: BedroomShot) => {
      const room = spec.rooms.find((r) => r.id === BEDROOM);
      if (!room) return;
      // Use locations inside the measured bedroom; do not rebuild geometry from the references.
      const [x, z] = shot === "bed" ? [5.66, 2.05] : [8.44, 3.64];
      const y = floors[2].position.y;
      if (walk.place(x, z, 2)) {
        if (shot === "bed") walk.lookToward(8.35, y + 1.19, 2.03);
        else walk.lookToward(5.43, y + 1.37, 1.93);
      }
    };
    const home = () => {
      if (latest.current.view === "walk") {
        if (walking) placeOnFloor(latest.current.floor);
        return;
      }
      const list = spec.rooms.filter(
        (r) => latest.current.floor === "all" || r.floor === Number(latest.current.floor),
      );
      frameRooms(list);
    };
    const focus = (id: string) => {
      const room = spec.rooms.find((r) => r.id === id);
      if (!room) return;
      if (latest.current.view === "walk") {
        if (!walking) return;
        if (isReferenceView(id)) {
          const { from, toward } = referenceViews[id];
          if (walk.place(from[0], from[1], 1)) {
            walk.lookToward(toward[0], toward[1], toward[2]);
            return;
          }
        }
        const isUpper = room.floor === 2;
        if (room.id === "F2-STAIR") {
          placeOnFloor("2");
          return;
        }
        // Look across the room from an interior vantage point.
        if (room.id !== BEDROOM && !room.id.endsWith("STAIR")) {
          const [cx, cz] = room.label;
          const corners = room.polygon
            .map(([x, z]) => [cx + (x - cx) * 0.63, cz + (z - cz) * 0.63] as [number, number])
            .filter((point) => pointInPolygon(point, room.polygon))
            .sort(
              ([ax, az], [bx, bz]) => Math.hypot(bx - cx, bz - cz) - Math.hypot(ax - cx, az - cz),
            );
          for (const [x, z] of corners) {
            if (walk.place(x, z, isUpper ? 2 : 1)) {
              walk.lookToward(cx, camera.position.y - 0.37, cz);
              return;
            }
          }
        }
        if (!walk.place(room.label[0], room.label[1], isUpper ? 2 : 1))
          placeOnFloor(isUpper ? "2" : "1");
      } else frameRooms([room]);
    };
    state.current = { home, resetMeasurement, requestFrame };
    let shooting = false;
    const api: SceneAPI = {
      canTrace:
        !softwareRenderer &&
        renderer.extensions.has("EXT_color_buffer_float") &&
        renderer.capabilities.maxTextures >= 16,
      capture: async (...args) => {
        if (shooting) throw Error("busy");
        shooting = true;
        try {
          const s = latest.current;
          const lamps = spec.rooms
            .filter(
              (r) =>
                (s.view === "walk" || s.floor === "all" || String(r.floor) === s.floor) &&
                lit(s.lighting, r.id),
            )
            .map((r) => {
              const lamp = new THREE.RectAreaLight(
                0xffdaae,
                times[s.lighting.time].fill > 0.65 ? 3 : 12,
                0.65,
                0.65,
              );
              lamp.position.set(
                r.label[0],
                floors[r.floor as 1 | 2].position.y +
                  roomFloorOffset(r, spec) +
                  roomHeight(r, spec) -
                  0.12,
                r.label[1],
              );
              lamp.rotation.x = -Math.PI / 2;
              return lamp;
            });
          await capture(
            {
              renderer,
              scene,
              camera,
              lamps,
              indoor: s.view === "walk",
              time: s.lighting.time,
              sun: daylight.direction,
            },
            (w, h) => shading?.resize(w, h),
            draw,
            ...args,
          );
        } finally {
          shooting = false;
          resize();
          needsDraw = true;
          requestFrame();
        }
      },
      home,
      focus,
      floor: (level: Floor) => {
        if (walking) placeOnFloor(level);
      },
      bedroomShot: (shot: BedroomShot) => {
        queuedBedroomShot = shot;
        requestFrame();
      },
      referenceShot: (id: ReferenceView) => {
        queuedReferenceShot = id;
        requestFrame();
      },
      preview: (canvas, ev) => {
        if (shooting) return;
        const original = renderer.toneMappingExposure;
        try {
          // A viewport resize can leave the drawing buffer empty until the next frame.
          renderer.toneMappingExposure = original * 2 ** ev;
          draw();
          const source = renderer.domElement;
          canvas.width = source.width;
          canvas.height = source.height;
          canvas.getContext("2d", { alpha: false })?.drawImage(source, 0, 0);
        } finally {
          renderer.toneMappingExposure = original;
          if (ev !== 0) draw();
        }
      },
      measure: () => {
        resetMeasurement();
        measureMode = true;
        el.style.cursor = "crosshair";
        latest.current.onMeasure("Укажите первую точку на полу");
      },
      clearMeasure: resetMeasurement,
    };
    let width = 0,
      height = 0;
    const resize = () => {
      if (shooting) return;
      const w = el.clientWidth,
        h = el.clientHeight;
      if (!w || !h || (width === w && height === h)) return;
      const initial = !width;
      width = w;
      height = h;
      // Read sizes together. Moving labels later only changes transforms.
      for (const label of labelNodes) {
        label.w = label.div.offsetWidth;
        label.h = label.div.offsetHeight;
      }
      renderer.setSize(w, h);
      shading?.resize(w, h);
      needsDraw = true;
      camera.aspect = w / h;
      if (latest.current.view === "walk")
        camera.fov = walkVerticalFov(camera.aspect, latest.current.wideWalk);
      camera.updateProjectionMatrix();
      // Refit on rotation only while the camera is still automatically framed.
      // A manual gesture owns its position across subsequent resizes.
      if (latest.current.view !== "walk" && (initial || framedRooms)) {
        if (framedRooms) frameRooms(framedRooms);
        else home();
        if (desiredPos && desiredTarget) {
          camera.position.copy(desiredPos);
          controls.target.copy(desiredTarget);
          stopCameraTransition();
          controls.update();
        }
      }
      requestFrame();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();
    const dimmers: ((setting: Lighting) => void)[] = [];
    function fixtures(parent: THREE.Object3D, id: string) {
      const seen = new Set<THREE.Material>();
      parent.traverse((o) => {
        if (o instanceof THREE.Light) {
          const power = o.intensity;
          dimmers.push((setting) => {
            o.intensity = lit(setting, id) ? power : 0;
          });
        }
        if (!(o instanceof THREE.Mesh)) return;
        const m = o.material;
        if (seen.has(m)) return;
        seen.add(m);
        if (m instanceof THREE.MeshStandardMaterial && m.lightMap) {
          const intensity = m.lightMapIntensity;
          dimmers.push((setting) => {
            m.lightMapIntensity = lit(setting, id) ? intensity : 0;
          });
        }
        if (m instanceof THREE.MeshStandardMaterial && m.emissive.getHex() !== 0) {
          const base = m.emissiveIntensity;
          dimmers.push((setting) => {
            m.emissiveIntensity =
              base * (m.transparent ? times[setting.time].fill : lit(setting, id) ? 1 : 0);
          });
        } else if (
          m instanceof THREE.MeshBasicMaterial &&
          ((m.color.r > 0.9 && m.color.g > 0.55) || m.userData.diffuser === true)
        ) {
          const color = m.color.clone();
          dimmers.push((setting) => {
            m.color.copy(color).multiplyScalar(lit(setting, id) ? 1 : 0.12);
          });
        }
      });
    }
    for (const strip of curtainLights) fixtures(strip, strip.userData.roomId);
    fixtures(bedroomDetails.lights, BEDROOM);
    const floorLamp = root.getObjectByName("F1-FUR-LAMP");
    const readingLight = floorLamp?.getObjectByProperty("isSpotLight", true);
    if (floorLamp) fixtures(floorLamp, "F1-LIVING");
    fixtures(chandelier.fixture, "F2-STAIR");
    for (const group of details.groups) fixtures(group, group.userData.roomId);
    fixtures(bath.group, "F2-BATH");
    fixtures(office.lights, "F1-OFFICE");
    fixtures(kitchenLights, "F1-KITCHEN");
    fixtures(bedroomDetails.group, BEDROOM);
    fixtures(garage.fixtures, spec.garage.roomId);
    fixtures(office.furniture, "F1-OFFICE");
    fixtures(office.finishes, "F1-OFFICE");
    root.traverse((o) => {
      if (
        o instanceof THREE.Mesh &&
        o.userData.roomId === "F1-KITCHEN" &&
        o.material.emissiveIntensity > 1
      )
        fixtures(o, "F1-KITCHEN");
    });
    let illumination: Lighting | undefined;
    function renderFrame() {
      if (shooting) return;
      const s = latest.current;
      const isWalk = s.view === "walk";
      const floor = isWalk ? "all" : s.floor;
      const split = !isWalk && floor === "all" && s.split;
      floors[1].visible = true;
      floors[2].visible = floor !== "1";
      floors[2].position.y =
        spec.parameters.groundHeight + spec.parameters.slabThickness + (split ? 4.8 : 0);
      if (doors.setShown(s.showDoors, isWalk && walking ? walk.player() : undefined)) {
        daylight.invalidateShadows();
        windowLighting.invalidateDirectShadows();
        needsDraw = true;
      }
      if (shownDesign !== s.design) {
        const officeRoom = s.design.rooms["F1-OFFICE"] ?? { furniture: [] };
        const garageColor = s.design.rooms[spec.garage.roomId]?.walls ?? GARAGE_GRAPHITE;
        const rooms = {
          ...s.design.rooms,
          [spec.garage.roomId]: { walls: garageColor },
          "F1-OFFICE": { ...officeRoom, walls: officeRoom.walls ?? OFFICE_GRAY },
        };
        interior.apply(s.design);
        officeWalls.paint(officeRoom.walls);
        garageWallsFinish.material.color.set(garageColor);
        doors.paint(rooms);
        shownDesign = s.design;
        // Include user-added furniture, also when the second floor is
        // currently at its normal elevation rather than exploded.
        overviewBounds.setFromObject(root).expandByScalar(1);
        if (!split) overviewBounds.max.y += 4.8;
        else overviewBounds.min.y -= 4.8;
        visibleMeshes = [];
        root.traverse((o) => {
          if (o instanceof THREE.Mesh) {
            // Local transforms are fixed once finishes have been applied. Moving
            // parents (door hinges and storeys) still propagate world matrices.
            if (o.matrixAutoUpdate) {
              o.updateMatrix();
              o.matrixAutoUpdate = false;
            }
            visibleMeshes.push(o);
          }
        });
        needsAppearance = true;
      }
      if (walking !== isWalk) {
        walking = isWalk;
        stopCameraTransition();
        controls.enabled = !isWalk;
        camera.up.set(0, 1, 0);
        camera.fov = isWalk ? walkVerticalFov(camera.aspect, s.wideWalk) : 38;
        camera.updateProjectionMatrix();
        walk.setActive(isWalk);
        const initialRoom = s.selected || (s.floor === "2" ? "F2-HALL" : "F1-HALL");
        if (isWalk) focus(initialRoom);
        else home();
      }
      if (queuedBedroomShot && isWalk) {
        bedroomShot(queuedBedroomShot);
        queuedBedroomShot = undefined;
      }
      if (queuedReferenceShot && isWalk) {
        focus(queuedReferenceShot);
        queuedReferenceShot = undefined;
        // Return WASD and the arrows to the scene after using the native select.
        renderer.domElement.focus({ preventScroll: true });
      }
      const isPlan = s.view === "plan";
      const studio = !isWalk && s.view === "orbit" && !s.landscape;
      ground.visible = studio;
      lawn.visible = !studio;
      scene.background = studio ? backdrop : null;
      scene.fog = studio ? null : horizonFog;
      lowerCut.constant = 1.15;
      upperCut.constant = floors[2].position.y + 1.15;
      if (isWalk) {
        walk.update();
        // Never switch lens, exposure or lighting at a room boundary.
        const framing = walkVerticalFov(camera.aspect, s.wideWalk);
        if (camera.fov !== framing) {
          camera.fov = framing;
          camera.updateProjectionMatrix();
          needsDraw = true;
        }
        renderer.toneMappingExposure = 1.12;
      } else {
        renderer.toneMappingExposure = 1.02;
        if (desiredPos && desiredTarget) {
          const progress = (performance.now() - transitionStart) / transitionDuration;
          if (
            camera.position.distanceTo(desiredPos) < 0.01 ||
            reducedMotion.matches ||
            progress >= 1
          ) {
            camera.position.copy(desiredPos);
            controls.target.copy(desiredTarget);
            stopCameraTransition();
          } else {
            // Ease out over a fixed duration, including on slow GPUs.
            const blend = 1 - (1 - progress) ** 3;
            camera.position.lerpVectors(fromPosition, desiredPos, blend);
            controls.target.lerpVectors(fromTarget, desiredTarget, blend);
            requestFrame();
          }
        }
        controls.update();
      }
      if (illumination !== s.lighting) {
        illumination = s.lighting;
        daylight.setTime(illumination.time);
        horizonFog.color.set(times[illumination.time].horizon);
        const sky = lawn.userData.skyIrradiance as THREE.Color;
        sky
          .set(0xa6c8ff)
          .multiplyScalar(
            { morning: 0.14, day: 0.075, sunset: 0.19, evening: 0.12, night: 0.032 }[
              illumination.time
            ],
          );
        windowLighting.setLighting(illumination);
        for (const dim of dimmers) dim(illumination);
        lawn.traverse((o) => {
          if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshBasicMaterial) {
            const mat = o.material;
            mat.userData.base ??= mat.color.clone();
            mat.color.copy(mat.userData.base).multiplyScalar(times[s.lighting.time].fill);
          }
        });
        needsDraw = true;
      }
      daylight.setView(isPlan, isWalk, studio);
      // The display-only closures don't appear in plans, exposed 3D views,
      // elevations, colliders, measurement surfaces or the model export.
      upperEnvelope.visible = isWalk && s.ceilings;
      windowLighting.setWalking(isWalk);
      // Switch room fixtures with their layers.
      bedroomDetails.lights.visible = isWalk || (!isPlan && floor !== "1" && !split);
      for (const strip of curtainLights)
        strip.visible = bedroomDetails.lights.visible && s.ceilings;
      referenceSurfaces.setSconces(bedroomDetails.lights.visible && lit(s.lighting, BEDROOM));
      kitchenLights.visible =
        isWalk && s.furniture && !s.design.rooms["F1-KITCHEN"]?.furniture.length;
      if (readingLight)
        readingLight.visible =
          isWalk && s.furniture && !s.design.rooms["F1-LIVING"]?.furniture.length;
      chandelier.light.visible = isWalk && s.ceilings;
      bath.lights.visible = isWalk && s.ceilings && floor !== "1";
      office.lights.visible = isWalk;
      office.ceilingLights.visible = s.ceilings;
      office.furnitureLights.visible =
        isWalk && s.furniture && !s.design.rooms["F1-OFFICE"]?.furniture.length;
      for (const light of garageLights) light.visible = isWalk;
      const previous = lastVisibility;
      if (previous?.deepShadows !== s.deepShadows || previous.landscape !== s.landscape)
        needsDraw = true;
      lastVisibility = s;
      const materialsChanged =
        needsAppearance ||
        !previous ||
        previous.curtains !== s.curtains ||
        previous.furniture !== s.furniture ||
        previous.equipment !== s.equipment ||
        previous.ceilings !== s.ceilings ||
        previous.windows !== s.windows;
      const shadowsChanged =
        materialsChanged ||
        previous?.view !== s.view ||
        previous.electrical !== s.electrical ||
        (!isWalk &&
          (previous.floor !== s.floor || previous.split !== s.split || previous.cut !== s.cut));
      if (shadowsChanged) {
        needsDraw = true;
        needsAppearance = false;
        daylight.invalidateShadows();
        if (materialsChanged && previous) windowLighting.invalidate();
        referenceSurfaces.apply(
          (id, surface) => !s.design.rooms[id]?.[surface] && (surface !== "ceiling" || s.ceilings),
        );
        const customBedroomFurniture = !!s.design.rooms[BEDROOM]?.furniture.length;
        bedroomFurniture.visible = s.furniture && !customBedroomFurniture;
        office.furniture.visible = s.furniture && !s.design.rooms["F1-OFFICE"]?.furniture.length;
        office.finishes.visible = isWalk;
        garage.furniture.visible =
          s.furniture && !s.design.rooms[spec.garage.roomId]?.furniture.length;
        garage.fixtures.visible = !isPlan;
        bedroomDetails.group.visible = !isPlan;
        for (const o of visibleMeshes) {
          const k = o.userData.kind;
          const showElectrical = electricalLayerVisible(k, s.electrical);
          const bedroom = o.userData.roomId === BEDROOM;
          const obsolete =
            (bedroom && !o.userData.styledBedroom && !o.userData.designFurniture) ||
            (!o.userData.officeReference && office.replacedIds.has(o.userData.furnitureId));
          const onFloor =
            floor === "all" ||
            String(o.userData.floor) === floor ||
            (floor === "2" &&
              o.userData.floor === 1 &&
              ["stairs", "rail", "stair-wall", "stair-finish"].includes(k));
          o.visible =
            onFloor &&
            (k === "stair-wall-plaster"
              ? isWalk || (floor === "all" && !split && !s.cut)
              : k === "curtain"
                ? s.curtains && !isPlan
                : k === "furniture"
                  ? s.furniture && !obsolete
                  : k === "curtain-pocket" ||
                      k === "office-ceiling-fixture" ||
                      k === "stair-pendant" ||
                      k === "bath-track" ||
                      k === "bedroom-ceiling-fixture" ||
                      k === "garage-fixture"
                    ? s.ceilings
                    : k === "bedroom-decoration" || k === "reference-decoration"
                      ? s.furniture
                      : k === "equipment" || k === "observed-equipment"
                        ? s.equipment
                        : (showElectrical ??
                          (k === "ceiling" ? s.ceilings : k === "window" ? s.windows : true)));
          const mat = o.material;
          if (!(mat instanceof THREE.MeshStandardMaterial)) continue;
          windowLighting.attach(mat, k === "room" || k === "floor-finish");
          // Atmospheric haze softens the distant lawn, not the house during a tall mobile orbit.
          if (mat.fog) {
            mat.fog = false;
            mat.needsUpdate = true;
          }
          mat.clippingPlanes =
            !isWalk &&
            s.cut &&
            [
              "wall",
              "office-wall-finish",
              "garage-gate",
              "garage-wall-finish",
              "flush-door",
              "flush-frame",
              "door-casing",
              "bathroom-installation",
              "window",
              "stair-wall",
              "electrical",
              "observed-electrical",
            ].includes(k)
              ? o.userData.floor === 2 || (k === "stair-wall" && floor === "2")
                ? upperPlanes
                : lowerPlanes
              : noPlanes;
          mat.clipShadows = mat.clippingPlanes.length > 0;
          if (k === "ceiling") {
            o.castShadow = isWalk && !o.userData.bedroomFinish && !o.userData.slabBackedCeiling;
            mat.transparent = !isWalk;
            mat.opacity = isWalk ? 1 : 0.4;
            mat.depthWrite = isWalk;
          }
        }
      }
      {
        const now = performance.now() / 1000;
        const moving = doors.advance(
          Math.max(0, Math.min(0.06, now - lastDoorTime)),
          isWalk ? camera.position : undefined,
        );
        if (moving) {
          needsDraw = true;
          doorShadowPending = true;
          requestFrame();
        }
        // Do not rebuild static irradiance or contact textures as the leaf moves.
        // Refresh direct shadows at a bounded cadence and once at the final angle.
        if (doorShadowPending && (!moving || now - lastDoorShadow >= 0.1)) {
          daylight.invalidateShadows();
          windowLighting.invalidateDirectShadows();
          lastDoorShadow = now;
          doorShadowPending = false;
          needsDraw = true;
        }
        lastDoorTime = now;
        if (!isWalk) doorAction.hidden = true;
      }
      if (isWalk) windowLighting.bakeContacts(root, levelTwo);
      if (!programsReady(isWalk)) return;
      const redraw =
        needsDraw ||
        camera.position.distanceToSquared(lastCameraPosition) > 1e-14 ||
        1 - Math.abs(camera.quaternion.dot(lastCameraRotation)) > 1e-12;
      if (redraw && isWalk) {
        const id = doorAt(0, 0);
        const door = id ? doors.entries.get(id) : undefined;
        doorAction.hidden = !door;
        if (door) {
          doorAction.dataset.door = door.d.id;
          doorAction.textContent = door.target === 0 ? "Открыть дверь" : "Закрыть дверь";
        }
      }
      if (redraw) {
        needsDraw = false;
        lastCameraPosition.copy(camera.position);
        lastCameraRotation.copy(camera.quaternion);
        draw();
        if (!painted || !el.classList.contains("ready") || el.classList.contains("preparing")) {
          painted = true;
          el.classList.remove("preparing");
          el.classList.add("ready");
        }
      } else if (previous?.labels === s.labels && previous.selected === s.selected) return;
      if (isWalk || !s.labels) {
        for (const { div } of labelNodes) div.style.visibility = "hidden";
        return;
      }
      // Prioritize the selected room, then the largest rooms. Keep each
      // marker anchored to its own polygon and reveal more as we zoom in.
      const placed: { x: number; y: number; w: number; h: number }[] = [];
      const place = ({ r, div, w, h }: (typeof labelNodes)[number]) => {
        const selected = s.selected === r.id;
        div.classList.toggle("selected", selected);
        const level = floors[r.floor].position.y + roomFloorOffset(r, spec) + 0.35;
        labelPoint.set(r.label[0], level, r.label[1]);
        // A lower room must not appear to belong to the upper floor.
        if (s.floor === "all" && r.floor === 1 && upperSlab) {
          labelDirection.subVectors(labelPoint, camera.position);
          labelRay.far = labelDirection.length();
          labelRay.set(camera.position, labelDirection.normalize());
          if (labelRay.intersectObject(upperSlab, false).length) {
            div.style.visibility = "hidden";
            return;
          }
        }
        const v = labelPoint.project(camera);
        const x = Math.round((v.x * 0.5 + 0.5) * width - w / 2);
        const y = Math.round((-v.y * 0.5 + 0.5) * height - h / 2);
        if (
          (s.floor !== "all" && String(r.floor) !== s.floor) ||
          v.z > 1 ||
          v.z < -1 ||
          x < 0 ||
          y < 0 ||
          x + w > width ||
          y + h > height ||
          placed.some(
            (b) => x < b.x + b.w + 5 && x + w + 5 > b.x && y < b.y + b.h + 5 && y + h + 5 > b.y,
          )
        ) {
          div.style.visibility = "hidden";
          return;
        }
        placed.push({ x, y, w, h });
        div.style.transform = `translate(${x}px,${y}px)`;
        div.style.visibility = "visible";
      };
      const activeLabel = labelNodes.find(({ r }) => r.id === s.selected);
      if (activeLabel) place(activeLabel);
      for (const label of labelNodes) if (label !== activeLabel) place(label);
    }
    // Prepare only the current view. Never draw the entire house offscreen
    // on startup. Poll parallel links across frames without blocking input.
    const parallel = gl.getExtension("KHR_parallel_shader_compile");
    const prepared = new Set<boolean>();
    let pending: WebGLProgram[] = [];
    let painted = false;
    const loading = el.querySelector<HTMLElement>(".viewer-loading")!;
    function programsReady(inside: boolean) {
      if (!prepared.has(inside)) {
        prepared.add(inside);
        camera.updateMatrixWorld();
        scene.updateMatrixWorld();
        const frustum = new THREE.Frustum().setFromProjectionMatrix(
          new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
        );
        const batch = new THREE.Group();
        scene.traverseVisible((o) => {
          if (o instanceof THREE.Mesh && (!o.frustumCulled || frustum.intersectsObject(o)))
            batch.children.push(o);
        });
        const prior = renderer.getRenderTarget();
        try {
          if (latest.current.deepShadows && shading?.target)
            renderer.setRenderTarget(shading.target);
          const known = new Set(renderer.info.programs);
          renderer.compile(batch, camera, scene);
          pending = [
            ...pending,
            ...(renderer.info.programs ?? []).filter((p) => !known.has(p)).map((p) => p.program),
          ];
          gl.flush();
          if (pending.length) {
            if (painted) {
              loading.textContent = inside ? "Готовим прогулку…" : "Готовим обзор…";
              el.classList.add("preparing");
            }
            needsDraw = true;
            requestFrame();
            return false;
          }
        } finally {
          renderer.setRenderTarget(prior);
        }
      }
      if (!pending.length) return true;
      // Older drivers link on the first status query. Limit synchronous
      // queries to a single frame budget instead of waiting for every shader.
      const deadline = performance.now() + 6;
      while (pending.length) {
        const p = pending[0];
        if (parallel) {
          if (gl.getProgramParameter(p, parallel.COMPLETION_STATUS_KHR) === false) break;
        } else gl.getProgramParameter(p, gl.LINK_STATUS);
        pending.shift();
        if (performance.now() >= deadline) break;
      }
      if (!pending.length) return true;

      needsDraw = true;
      requestFrame();
      return false;
    }
    onReady(api);
    requestFrame();
    return () => {
      live = false;
      el.classList.remove("ready", "preparing");
      cancelAnimationFrame(frame);
      ro.disconnect();
      renderer.domElement.removeEventListener("pointerdown", pointerDown);
      renderer.domElement.removeEventListener("pointerup", pointerUp);
      controls.removeEventListener("start", takeControl);
      controls.removeEventListener("change", requestFrame);
      controls.dispose();
      walk.dispose();
      window.removeEventListener("keydown", doorKey);
      renderer.domElement.removeEventListener("pointermove", trackDoorTap);
      renderer.domElement.removeEventListener("pointercancel", cancelDoorTap);
      doorAction.remove();
      interior.dispose();
      referenceSurfaces.dispose();
      windowLighting.dispose();
      daylight.dispose();
      shading?.dispose();
      for (const mirror of details.mirrors) mirror.getRenderTarget().dispose();
      const textures = new Set<THREE.Texture>();
      const resourceMaterials = new Set<THREE.Material>();
      const geometries = new Set<THREE.BufferGeometry>();
      scene.traverse((object: any) => {
        if (object.geometry) geometries.add(object.geometry);
        if (object.material) {
          const list = Array.isArray(object.material) ? object.material : [object.material];
          for (const material of list) {
            resourceMaterials.add(material);
            for (const value of Object.values(material)) {
              if (value instanceof THREE.Texture) textures.add(value);
            }
          }
        }
      });
      geometries.forEach((g) => g.dispose());
      resourceMaterials.forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
      for (const material of Object.values(materials)) (material as THREE.Material).dispose();
      renderer.dispose();
      renderer.domElement.remove();
      labelNodes.forEach((x) => x.div.remove());
      state.current = null;
      onReady(null);
    };
  }, [spec]);
  useEffect(() => {
    state.current?.home();
    state.current?.resetMeasurement();
  }, [floor, view, split]);
  return (
    <div
      className={`scene-host${view === "walk" ? " scene-host-walking" : ""}`}
      ref={host}
      aria-label="Интерактивная 3D-модель дома"
    >
      <div className="viewer-loading" role="status">
        Готовим 3D-модель…
      </div>
    </div>
  );
});
export default function Home() {
  const spec = originalSpec,
    [floor, setFloor] = useState<Floor>("1"),
    [view, setView] = useState<View>("orbit"),
    [split, setSplit] = useState(true),
    [ceilingPreference, setCeilings] = useState<boolean | null>(null),
    [curtains, setCurtains] = useState(true),
    [furniture, setFurniture] = useState(true),
    [equipment, setEquipment] = useState(true),
    [electrical, setElectrical] = useState(true),
    [cut, setCut] = useState(false),
    [labels, setLabels] = useState(true),
    [landscape, setLandscape] = useState(false),
    [windows, setWindows] = useState(true),
    [showDoors, setShowDoors] = useState(true),
    [layersOpen, setLayersOpen] = useState(false),
    [selected, setSelected] = useState(""),
    [side, setSide] = useState(() => !matchMedia("(max-width: 760px)").matches),
    [info, setInfo] = useState(false),
    [photo, setPhoto] = useState(false),
    [lighting, setLighting] = useState<Lighting>({ time: "day", switches: {} }),
    [exporting, setExporting] = useState(false),
    [measure, setMeasure] = useState(""),
    [error, setError] = useState(""),
    [toast, setToast] = useState("");
  const [design] = useState<InteriorDesign>(() => {
    try {
      return parseInteriorDesign(
        localStorage.getItem(DESIGN_STORAGE_KEY) ?? "{}",
        originalSpec.rooms,
      );
    } catch {
      return EMPTY_DESIGN;
    }
  });
  const [deepShadows, setDeepShadows] = useState(true);
  const [wideWalk, setWideWalk] = useState(false);

  const api = useRef<SceneAPI | null>(null);

  const ceilings = ceilingPreference ?? view === "walk";
  const layerPopup = useRef<HTMLDivElement>(null);
  const layerButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!layersOpen) return;
    const closeOutside = (event: PointerEvent) => {
      const target = event.target;
      if (
        target instanceof Node &&
        !layerPopup.current?.contains(target) &&
        !layerButton.current?.contains(target)
      )
        setLayersOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      setLayersOpen(false);
      if (layerPopup.current?.contains(document.activeElement)) layerButton.current?.focus();
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [layersOpen]);
  const currentRoom = spec.rooms.find((r) => r.id === selected);
  const visibleRooms = spec.rooms.filter((r) => floor === "all" || r.floor === Number(floor));
  const handleSelect = useCallback((id: string) => setSelected(id), []);
  const onReady = useCallback((a: SceneAPI | null) => {
    api.current = a;
  }, []);
  const notify = (s: string) => {
    setToast(s);
    setTimeout(() => setToast(""), 3500);
  };
  const exportJSON = () => {
    save(
      new Blob([JSON.stringify(spec, null, 2)], { type: "application/json" }),
      "house-model.json",
    );
    notify("Параметры модели сохранены");
  };
  const exportGLB = async () => {
    setExporting(true);
    try {
      const { GLTFExporter } = await import("three/examples/jsm/exporters/GLTFExporter.js");
      const { root } = buildHouse(spec);
      const result = await new GLTFExporter().parseAsync(root, {
        binary: true,
        onlyVisible: false,
      });
      save(new Blob([result as ArrayBuffer], { type: "model/gltf-binary" }), "house-model.glb");
      root.traverse((o: any) => {
        o.geometry?.dispose();
        o.material?.dispose();
      });
      notify("Полная модель GLB сохранена");
    } catch (e) {
      setError("Не удалось экспортировать GLB. " + (e instanceof Error ? e.message : String(e)));
    } finally {
      setExporting(false);
    }
  };
  useEffect(() => {
    const context = (document as any).modelContext;
    if (!context?.registerTool) return;
    const life = new AbortController();
    const register = (tool: any) => {
      try {
        Promise.resolve(context.registerTool(tool, { signal: life.signal })).catch(() => {});
      } catch {}
    };
    register({
      name: "read_house_model",
      description:
        "Read the editable house specification, dimensions, source page references and assumptions.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: true },
      execute: () => spec,
    });
    register({
      name: "set_house_view",
      description:
        "Change the visible floor, 3D/plan/dimensions mode and ceiling/cutaway state in the house viewer.",
      inputSchema: {
        type: "object",
        properties: {
          floor: { type: "string", enum: ["all", "1", "2"] },
          view: { type: "string", enum: ["orbit", "walk", "plan", "front", "dimensions"] },
          ceilings: { type: "boolean" },
          cutWalls: { type: "boolean" },
        },
        required: ["floor"],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false },
      execute: async (input: any) => {
        if (
          !["all", "1", "2"].includes(input?.floor) ||
          ("view" in input &&
            !["orbit", "walk", "plan", "front", "dimensions"].includes(input.view)) ||
          ("ceilings" in input && typeof input.ceilings !== "boolean") ||
          ("cutWalls" in input && typeof input.cutWalls !== "boolean")
        )
          throw Error("Invalid view");
        setFloor(input.floor);
        if ("view" in input) setView(input.view);
        if ("ceilings" in input) setCeilings(input.ceilings);
        if ("cutWalls" in input) setCut(input.cutWalls);
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        return { floor: input.floor, view: input.view ?? view };
      },
    });
    return () => life.abort();
  }, [spec]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest("input, textarea, select, [contenteditable]")) return;
      if (e.key === "Escape") {
        setInfo(false);

        setView((mode) => (mode === "walk" ? "orbit" : mode));
        api.current?.clearMeasure();
      }
      if (e.key === "1") {
        setSelected("");
        setFloor("1");
        api.current?.floor("1");
      }
      if (e.key === "2") {
        setSelected("");
        setFloor("2");
        api.current?.floor("2");
      }
      if (e.key === "0") {
        setFloor("all");
        setSelected("");
      }
      if (e.key.toLowerCase() === "r") api.current?.home();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  const showBedroomShot = (shot: BedroomShot) => {
    setFloor("2");
    setSelected(BEDROOM);
    setSide(false);

    setView("walk");
    api.current?.bedroomShot(shot);
  };
  const showReferenceShot = (id: ReferenceView) => {
    setFloor("1");
    setSelected(id);
    setSide(false);

    setView("walk");
    api.current?.referenceShot(id);
  };
  const toggle = (
    value: boolean,
    fn: (v: boolean) => void,
    icon: React.ReactNode,
    label: string,
  ) => (
    <button
      type="button"
      className={"toggle-row " + (value ? "active" : "")}
      onClick={() => fn(!value)}
      aria-pressed={value}
    >
      {icon}
      <span>{label}</span>
      <span className="switch">
        <i />
      </span>
    </button>
  );
  return (
    <main className="workspace">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">
            <HomeIcon size={22} />
          </span>
          <div>
            <h1>Домик</h1>
            <p>3D-модель дома</p>
          </div>
        </div>
        {view !== "plan" && (
          <div className="floor-tabs" role="group" aria-label="Этаж">
            {[
              ["1", "1 этаж"],
              ["2", "2 этаж"],
              ["all", "Весь дом"],
            ].map(([id, label]) => (
              <button
                key={id}
                className={floor === id ? "active" : ""}
                aria-pressed={floor === id}
                onClick={() => {
                  setFloor(id as Floor);
                  api.current?.floor(id as Floor);
                  setSelected("");
                }}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        <div className="top-actions">
          <button
            className="icon-button"
            title="Источники и допущения"
            onClick={() => setInfo(true)}
          >
            <Info size={19} />
          </button>
          {view !== "dimensions" && view !== "plan" && (
            <LightPanel lighting={lighting} change={setLighting} rooms={spec.rooms} />
          )}
          <button
            className="export-button"
            aria-label="Скачать GLB"
            onClick={exportGLB}
            disabled={exporting}
          >
            <Download size={17} />
            <span>{exporting ? "Сохранение…" : "Скачать GLB"}</span>
          </button>
        </div>
      </header>
      <div className="work-area">
        {side && view !== "dimensions" && view !== "plan" && (
          <aside className="sidebar">
            <div className="sidebar-heading">
              <div>
                <span className="eyebrow">ПОМЕЩЕНИЯ</span>
                <h2>
                  {floor === "all" ? "Два этажа" : floor === "1" ? "Первый этаж" : "Второй этаж"}
                </h2>
              </div>
              <button className="icon-button" title="Скрыть панель" onClick={() => setSide(false)}>
                <PanelLeftClose size={18} />
              </button>
            </div>
            <div className="rooms-list">
              {visibleRooms.map((r) => {
                const Icon = roomIcons[r.id.split("-")[1]] ?? Square;
                return (
                  <button
                    key={r.id}
                    className={"room-row " + (selected === r.id ? "selected" : "")}
                    aria-pressed={selected === r.id}
                    title={r.dimensions}
                    onClick={() => {
                      setSelected(r.id);
                      api.current?.focus(r.id);
                      if (matchMedia("(max-width: 760px)").matches) setSide(false);
                    }}
                  >
                    <span className="room-icon">
                      <Icon size={18} />
                    </span>
                    <span>
                      <strong>{r.name.replace(/ · [12] этаж$/, "")}</strong>
                      <small>
                        {floor === "all" && `${r.floor} эт. · `}
                        {r.dimensions.split(";")[0]}
                      </small>
                    </span>
                    <b>
                      {ru(polygonArea(r.polygon), 1)}
                      <small> м²</small>
                    </b>
                  </button>
                );
              })}
            </div>
            {view !== "walk" && (
              <div className="sidebar-bottom">
                <button onClick={() => setInfo(true)}>
                  <Info size={17} />
                  Источники и допущения
                  <ChevronRight size={16} />
                </button>
              </div>
            )}
          </aside>
        )}
        <section
          className={`viewport ${view === "dimensions" ? "dimensions-mode" : view === "plan" ? "technical-plan-mode" : ""}`}
        >
          {view === "dimensions" ? (
            <DimensionView spec={spec} floor={floor} selected={selected} onSelect={handleSelect} />
          ) : view === "plan" ? (
            <TechnicalPlan
              spec={spec}
              floor={floor === "2" ? "2" : "1"}
              onFloor={setFloor}
              selected={selected}
              onSelect={handleSelect}
            />
          ) : (
            <Scene
              spec={spec}
              design={design}
              deepShadows={deepShadows}
              wideWalk={wideWalk}
              floor={floor}
              view={view}
              split={split}
              curtains={curtains}
              furniture={furniture}
              lighting={lighting}
              equipment={equipment}
              electrical={electrical}
              ceilings={ceilings}
              cut={cut}
              labels={labels}
              landscape={landscape}
              windows={windows}
              showDoors={showDoors}
              selected={selected}
              onSelect={handleSelect}
              onReady={onReady}
              onMeasure={setMeasure}
              onError={setError}
            />
          )}
          <div className="viewport-top">
            {!side && view !== "plan" && view !== "dimensions" && (
              <button
                className="floating-icon"
                title="Показать панель"
                onClick={() => setSide(true)}
              >
                <PanelLeftOpen size={19} />
              </button>
            )}
            <div className="view-switch" role="group" aria-label="Режим просмотра">
              <button
                aria-pressed={view === "orbit"}
                className={view === "orbit" ? "active" : ""}
                onClick={() => setView("orbit")}
              >
                <Box size={15} />
                3D
              </button>
              <button
                aria-pressed={view === "walk"}
                className={view === "walk" ? "active" : ""}
                onClick={() => setView("walk")}
              >
                <Footprints size={15} /> Прогулка
              </button>
              <button
                className={view === "plan" ? "active" : ""}
                aria-pressed={view === "plan"}
                onClick={() => {
                  setView("plan");
                  if (floor === "all") setFloor("1");

                  setMeasure("");
                }}
              >
                <LayoutDashboard size={15} /> План
              </button>
              <button
                aria-pressed={view === "front"}
                className={view === "front" ? "active" : ""}
                onClick={() => setView("front")}
              >
                <Building2 size={15} /> Фасад
              </button>
              <button
                className={view === "dimensions" ? "active" : ""}
                aria-pressed={view === "dimensions"}
                onClick={() => {
                  setView("dimensions");
                  setMeasure("");
                }}
              >
                <Ruler size={15} /> Размеры
              </button>
            </div>
          </div>
          {view !== "dimensions" && view !== "plan" && (
            <div className="bedroom-shots" aria-label="Детальные виды комнат">
              {view !== "walk" || selected !== BEDROOM ? (
                <button type="button" onClick={() => showBedroomShot("bed")}>
                  <Camera size={15} /> Детальная спальня
                </button>
              ) : (
                <>
                  <button type="button" onClick={() => showBedroomShot("bed")}>
                    Вид на кровать
                  </button>
                  <button type="button" onClick={() => showBedroomShot("tv")}>
                    Вид на ТВ
                  </button>
                </>
              )}
              <select
                aria-label="Ракурс комнаты"
                value={view === "walk" && selected && isReferenceView(selected) ? selected : ""}
                onChange={(event) => {
                  const id = event.currentTarget.value;
                  if (isReferenceView(id)) showReferenceShot(id);
                }}
              >
                <option value="" disabled>
                  Ракурс комнаты
                </option>
                {Object.entries(referenceViews).map(([id, room]) => (
                  <option value={id} key={id}>
                    {room.label}
                  </option>
                ))}
              </select>
            </div>
          )}
          {view !== "dimensions" && view !== "plan" && (
            <div className="viewport-tools">
              <button
                type="button"
                className={layersOpen ? "layer-trigger active" : "layer-trigger"}
                ref={layerButton}
                aria-label="Слои"
                aria-expanded={layersOpen}
                aria-controls={layersOpen ? "display-layers" : undefined}
                title="Слои отображения"
                onClick={() => setLayersOpen((open) => !open)}
              >
                <Layers3 size={19} />
                <span>Слои</span>
              </button>
              <button
                type="button"
                aria-label="Розетки и выключатели"
                title={electrical ? "Скрыть электрику" : "Показать электрику"}
                aria-pressed={electrical}
                className={electrical ? "active" : ""}
                onClick={() => setElectrical((enabled) => !enabled)}
              >
                <Zap size={18} />
              </button>
              <button title="Весь этаж в кадре · R" onClick={() => api.current?.home()}>
                <Maximize size={19} />
              </button>
              {view !== "walk" && (
                <button
                  title="Измерить расстояние между точками на полу"
                  className={measure ? "active" : ""}
                  onClick={() => (measure ? api.current?.clearMeasure() : api.current?.measure())}
                >
                  <Ruler size={20} />
                </button>
              )}
              {view === "walk" && (
                <button
                  type="button"
                  aria-label="Широкий угол обзора"
                  title={wideWalk ? "Вернуть естественный угол обзора" : "Широкий угол обзора"}
                  aria-pressed={wideWalk}
                  className={wideWalk ? "active" : ""}
                  onClick={() => setWideWalk((wide) => !wide)}
                >
                  <Scan size={19} />
                </button>
              )}
              <button
                title="Контактные тени"
                aria-label="Контактные тени"
                aria-pressed={deepShadows}
                className={deepShadows ? "active" : ""}
                onClick={() => setDeepShadows((v) => !v)}
              >
                <Sun size={19} />
              </button>
              <button title="Фоторежим" aria-label="Фоторежим" onClick={() => setPhoto(true)}>
                <Camera size={19} />
              </button>
            </div>
          )}
          {layersOpen && view !== "dimensions" && view !== "plan" && (
            <div
              id="display-layers"
              className="visibility-panel layer-popover"
              role="group"
              aria-labelledby="display-layers-heading"
              ref={layerPopup}
            >
              <h2 className="eyebrow" id="display-layers-heading">
                Отображение
              </h2>
              {toggle(curtains, setCurtains, <Blinds size={17} />, "Шторы")}
              {toggle(furniture, setFurniture, <Box size={17} />, "Мебель")}
              {toggle(equipment, setEquipment, <Settings2 size={17} />, "Радиаторы и оборудование")}
              {toggle(ceilings, setCeilings, <Layers3 size={17} />, "Потолки и скосы")}
              <section className="visibility-group" aria-labelledby="aperture-layer-heading">
                <h3 id="aperture-layer-heading">Окна и двери</h3>
                {toggle(windows, setWindows, <Square size={17} />, "Окна")}
                {toggle(showDoors, setShowDoors, <DoorClosed size={17} />, "Двери")}
              </section>
              {view !== "walk" && (
                <div className="visibility-group">
                  {toggle(cut, setCut, <Scissors size={17} />, "Стены до 1,15 м")}
                  {toggle(labels, setLabels, <MousePointer2 size={17} />, "Названия комнат")}
                  {view === "orbit" &&
                    toggle(landscape, setLandscape, <Trees size={17} />, "Пейзаж вокруг дома")}
                  {floor === "all" &&
                    toggle(split, setSplit, <Layers3 size={17} />, "Разнести этажи")}
                </div>
              )}
            </div>
          )}
          {view !== "dimensions" && view !== "plan" && measure && (
            <div className="measure-result">
              <Ruler size={18} />
              {measure}
              <button title="Сбросить измерение" onClick={() => api.current?.clearMeasure()}>
                <X size={16} />
              </button>
            </div>
          )}
          {view !== "dimensions" && view !== "plan" && view !== "walk" && currentRoom && (
            <div className="selection-card" key={currentRoom.id}>
              <button
                className="close-selection"
                title="Снять выбор"
                onClick={() => setSelected("")}
              >
                <X size={16} />
              </button>
              <span className="eyebrow">{currentRoom.floor} ЭТАЖ</span>
              <h3>{currentRoom.name}</h3>
              <div className="room-stats">
                <span>
                  <b>{ru(polygonArea(currentRoom.polygon))}</b> м²<small>в модели</small>
                </span>
                <span>
                  <b>{ru(roomHeight(currentRoom, spec), 3)}</b> м
                  <small>{currentRoom.floor === 1 ? "до потолка" : "в высокой части"}</small>
                </span>
              </div>
              <details>
                <summary>Размеры и источник</summary>
                <p>{currentRoom.dimensions}</p>
                <small className="source-ref">
                  {currentRoom.sourceLabel ??
                    `Черновой план · стр. ${currentRoom.sourcePages.join(", ")}`}
                </small>
              </details>
              <button
                className="enter-room"
                onClick={() => {
                  setSide(false);
                  setView("walk");
                }}
              >
                <Footprints size={16} /> Перейти в прогулку
              </button>
            </div>
          )}
          {view === "walk" && (
            <div className="walk-help">
              <Footprints size={17} />
              <span className="walk-desktop">
                WASD или стрелки — идти · Shift — быстрее · мышь — смотреть
                {showDoors && " · E или щелчок — дверь"}
              </span>
              <span className="walk-touch">
                Свайп слева — идти · справа — смотреть
                {showDoors && " · тап по двери — открыть/закрыть"}
              </span>
            </div>
          )}
          {view !== "dimensions" && view !== "plan" && view !== "walk" && (
            <div className="viewport-bottom">
              <span>
                <MapPin size={14} />
                {floor === "all"
                  ? split
                    ? "Этажи разнесены для просмотра"
                    : "Общий объём"
                  : floor === "1"
                    ? "Отметка пола ±0,000"
                    : `Отметка пола +${ru(spec.parameters.groundHeight + spec.parameters.slabThickness, 3)}`}
              </span>
              <span className="mouse-hint">
                <Mouse size={14} /> Вращение · прокрутка для масштаба
                <MousePointerClick size={14} /> Правая кнопка для сдвига
              </span>
            </div>
          )}
          {error && (
            <div className="error-banner">
              {error}
              <button onClick={() => setError("")}>
                <X size={17} />
              </button>
            </div>
          )}
        </section>
      </div>
      {toast && (
        <div className="toast">
          <Check size={18} />
          {toast}
        </div>
      )}
      {photo && api.current && (
        <PhotoDialog
          close={() => setPhoto(false)}
          canTrace={api.current.canTrace && (!cut || view === "walk")}
          previewFrame={api.current.preview}
          capture={api.current.capture}
          save={save}
        />
      )}
      {info && (
        <div
          className="modal-backdrop"
          onClick={() => {
            setInfo(false);
          }}
        >
          <section
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <header>
              <div>
                <span className="eyebrow">ОБМЕРНАЯ ОСНОВА</span>
                <h2 id="modal-title">Источники и допущения</h2>
              </div>
              <button
                className="icon-button"
                title="Закрыть"
                onClick={() => {
                  setInfo(false);
                }}
              >
                <X size={22} />
              </button>
            </header>
            <p className="modal-intro">
              Размеры уточнены по сканам RoomPlan и ручным обмерам. Для проёмов, скосов и лестницы
              также использованы проектные чертежи. Ниже перечислены допущения.
            </p>
            <div className="source-cards">
              {floorPlans.map((src, i) => (
                <a
                  key={i}
                  href={src}
                  target="_blank"
                  rel="noreferrer"
                  download={src.startsWith("data:") ? `floor-${i + 1}.jpg` : undefined}
                >
                  <img src={src} alt={`Обмерный план, ${i + 1} этаж`} />
                  <span>
                    {i === 0 ? "Первый этаж" : "Второй этаж"}
                    {src.startsWith("data:") ? <Download size={16} /> : <ArrowUpRight size={16} />}
                  </span>
                </a>
              ))}
            </div>
            {spec.assumptions.map((a) => (
              <article className="assumption" key={a.id}>
                <h3>{a.title}</h3>
                <p>{a.text}</p>
              </article>
            ))}
            <div className="modal-actions">
              <button onClick={exportJSON}>
                <Download size={16} />
                Параметры JSON
              </button>
              <button className="primary" onClick={exportGLB}>
                <Download size={16} />
                Модель GLB
              </button>
            </div>
          </section>
        </div>
      )}{" "}
    </main>
  );
}
