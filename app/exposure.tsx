import React, { useEffect, useRef, useState } from "react";
import { Sun, X, Download } from "lucide-react";
import { times, lit, type Lighting, type Time } from "./sun";
import type { Capture } from "./photo";

export function LightPanel({
  lighting,
  change,
  rooms,
}: {
  lighting: Lighting;
  change: (v: Lighting) => void;
  rooms: { id: string; name: string; floor: number }[];
}) {
  const [open, setOpen] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    function outside(e: PointerEvent) {
      if (!host.current?.contains(e.target as Node)) setOpen(false);
    }
    function key(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
        host.current?.querySelector("button")?.focus();
      }
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  return (
    <div ref={host}>
      <button
        className="icon-button light-toggle"
        aria-label="Освещение"
        title="Освещение"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Sun size={19} />
        <span>{times[lighting.time].name}</span>
      </button>
      {open && (
        <section className="light-menu" aria-label="Освещение дома">
          <header>
            <strong>Время суток</strong>
            <button
              className="icon-button"
              aria-label="Закрыть освещение"
              onClick={() => setOpen(false)}
            >
              <X size={18} />
            </button>
          </header>
          <div className="sun-row">
            {(Object.keys(times) as Time[]).map((time) => (
              <button
                key={time}
                aria-pressed={lighting.time === time}
                onClick={() => change({ ...lighting, time })}
              >
                <i
                  style={{
                    background:
                      "linear-gradient(#" +
                      times[time].sky.toString(16).padStart(6, "0") +
                      ",#" +
                      times[time].horizon.toString(16).padStart(6, "0") +
                      ")",
                  }}
                />
                {times[time].name}
              </button>
            ))}
          </div>
          <p>Вход ≈ 33° · кухня ≈ 213° от севера. Положение солнца ориентировочное.</p>
          <header>
            <strong>Свет в комнатах</strong>
            <button className="auto-light" onClick={() => change({ ...lighting, switches: {} })}>
              По времени
            </button>
          </header>
          {[1, 2].map((f) => (
            <details key={f} open={f === 1}>
              <summary>{f} этаж</summary>
              {rooms
                .filter((r) => r.floor === f)
                .map((r) => (
                  <label key={r.id}>
                    {r.name}
                    <input
                      type="checkbox"
                      checked={lit(lighting, r.id)}
                      onChange={(e) =>
                        change({
                          ...lighting,
                          switches: { ...lighting.switches, [r.id]: e.target.checked },
                        })
                      }
                    />
                  </label>
                ))}
            </details>
          ))}
        </section>
      )}
    </div>
  );
}
export function PhotoDialog({
  capture,
  canTrace,
  close,
  previewFrame,
  save,
}: {
  capture: Capture;
  canTrace: boolean;
  close: () => void;
  previewFrame: (canvas: HTMLCanvasElement, ev: number) => void;
  save: (file: Blob, name: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    preview = useRef<HTMLCanvasElement>(null),
    job = useRef<AbortController | null>(null);
  const [edge, setEdge] = useState(1920),
    [ev, setEv] = useState(0),
    [samples, setSamples] = useState(0),
    [progress, setProgress] = useState(0),
    [busy, setBusy] = useState(false),
    [ready, setReady] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => {
      job.current?.abort();
      el.close();
    };
  }, []);
  useEffect(() => {
    if (busy || ready) return;
    const refresh = () => previewFrame(preview.current!, ev);
    let frame = requestAnimationFrame(refresh);
    // ResizeObserver first updates the scene camera, then the next frame draws it.
    const resized = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(refresh);
      });
    };
    window.addEventListener("resize", resized);
    return () => {
      window.removeEventListener("resize", resized);
      cancelAnimationFrame(frame);
    };
  }, [busy, ready, ev, previewFrame]);
  async function start() {
    const controller = new AbortController();
    job.current = controller;
    setBusy(true);
    setError("");
    setReady(false);
    setProgress(0);
    try {
      await capture(preview.current!, edge, samples, ev, controller.signal, setProgress);
      if (!controller.signal.aborted) setReady(true);
    } catch {
      if (!controller.signal.aborted)
        setError(
          samples
            ? "Видеокарта не завершила расчёт. Выберите быстрый режим."
            : "Попробуйте меньшее разрешение.",
        );
    } finally {
      job.current = null;
      setBusy(false);
    }
  }
  return (
    <dialog
      className="photo"
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onKeyDown={(e) => e.stopPropagation()}
      aria-label="Фоторежим"
    >
      <header>
        <strong>Фоторежим</strong>
        <button aria-label="Закрыть фото" className="icon-button" onClick={close}>
          <X size={19} />
        </button>
      </header>
      <div className="photo-controls">
        <label>
          Длинная сторона
          <select
            disabled={busy}
            value={edge}
            onChange={(e) => {
              setReady(false);
              setEdge(+e.target.value);
            }}
          >
            {[1280, 1920, 3840].map((n) => (
              <option key={n} value={n}>
                {n} пикс. {n === 3840 ? "· 4K" : ""}
              </option>
            ))}
          </select>
        </label>
        <label>
          Расчёт
          <select
            disabled={busy}
            value={samples}
            onChange={(e) => {
              setReady(false);
              setSamples(+e.target.value);
            }}
          >
            <option value="0">Быстрый</option>
            {[8, 32, 128].map((n) => (
              <option key={n} value={n} disabled={!canTrace}>
                Трассировка + фильтр · {n} {n === 32 ? "прохода" : "проходов"}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p>
        {!canTrace
          ? "Доступен быстрый расчёт. Для трассировки нужны совместимый GPU и вид без среза стен."
          : samples
            ? "До пяти отражений. Для подавления шума используется чистый кадр из быстрого режима."
            : "Проверьте яркость перед сохранением. Панели и подписи в кадр не попадут."}
      </p>
      <canvas ref={preview} aria-label="Предпросмотр фото" />
      <label className="photo-exposure">
        Экспозиция
        <input
          type="range"
          min="-2"
          max="2"
          step="0.5"
          value={ev}
          disabled={busy}
          onChange={(e) => {
            setEv(+e.target.value);
            setReady(false);
            setError("");
          }}
        />
        <output>
          {ev > 0 ? "+" : ""}
          {ev.toLocaleString("ru-RU")} EV
        </output>
      </label>
      <div role="status">
        {busy ? (
          <>
            <progress value={progress} max="1" /> {Math.floor(progress * 100)}%
          </>
        ) : (
          error || (ready && preview.current?.width + " × " + preview.current?.height + " пикс.")
        )}
      </div>
      <footer>
        {busy ? (
          <button onClick={() => job.current?.abort()}>Отменить расчёт</button>
        ) : (
          <>
            <button
              onClick={() => {
                const canvas = document.createElement("canvas");
                previewFrame(canvas, ev);
                canvas.toBlob((b) => {
                  if (b) {
                    save(b, "house-view.png");
                    close();
                  } else setError("Ошибка сохранения PNG");
                });
              }}
            >
              Быстрый снимок
            </button>
            {ready ? (
              <button
                className="primary"
                onClick={() =>
                  preview.current?.toBlob((b) =>
                    b ? save(b, "domik-" + edge + ".png") : setError("Ошибка сохранения PNG"),
                  )
                }
              >
                <Download size={16} /> Скачать PNG
              </button>
            ) : (
              <button className="primary" onClick={start}>
                Создать фото
              </button>
            )}
          </>
        )}
      </footer>
    </dialog>
  );
}
