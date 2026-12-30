import React, { useState, useEffect, useRef, useCallback } from "react";
import { polygonArea } from "../lib/model.mjs";
import originalSpec from "../lib/house.json";

import { PhotoDialog, LightPanel } from "./exposure";
import { type Lighting } from "./sun";
import {
  DESIGN_STORAGE_KEY,
  EMPTY_DESIGN,
  parseInteriorDesign,
  type InteriorDesign,
} from "./interior-design";
import { roomHeight } from "../lib/layout.mjs";
import {
  Blinds,
  Box,
  Layers3,
  ChevronRight,
  Maximize,
  DoorClosed,
  Ruler,
  Info,
  PanelLeftClose,
  PanelLeftOpen,
  ArrowUpRight,
  Camera,
  Home as HomeIcon,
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
import {
  type Floor,
  type View,
  type BedroomShot,
  BEDROOM,
  referenceViews,
  type ReferenceView,
  isReferenceView,
  type SceneAPI,
  ru,
  save,
} from "./viewer";
import { Scene } from "./scene";
import "./technical-plan.css";
const DimensionView = React.lazy(() => import("./dimensions-view"));
const TechnicalPlan = React.lazy(async () => ({
  default: (await import("./technical-plan")).TechnicalPlan,
}));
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

const floorPlans = ["./plans/floor-1.jpg", "./plans/floor-2.jpg"];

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
    [measure, setMeasure] = useState(""),
    [error, setError] = useState("");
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
          {view === "dimensions" || view === "plan" ? (
            <React.Suspense
              fallback={
                <div role="status" className="viewer-loading">
                  Открываем чертёж…
                </div>
              }
            >
              {view === "dimensions" ? (
                <DimensionView
                  spec={spec}
                  floor={floor}
                  selected={selected}
                  onSelect={handleSelect}
                />
              ) : (
                <TechnicalPlan
                  spec={spec}
                  floor={floor === "2" ? "2" : "1"}
                  onFloor={setFloor}
                  selected={selected}
                  onSelect={handleSelect}
                />
              )}
            </React.Suspense>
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
                <a key={i} href={src} target="_blank" rel="noreferrer">
                  <img src={src} alt={`Обмерный план, ${i + 1} этаж`} />
                  <span>
                    {i === 0 ? "Первый этаж" : "Второй этаж"}
                    <ArrowUpRight size={16} />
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
          </section>
        </div>
      )}{" "}
    </main>
  );
}
