import * as THREE from "three";
import { photoSize, type Time } from "./sun";

export type Capture = (
  canvas: HTMLCanvasElement,
  edge: number,
  samples: number,
  signal: AbortSignal,
  progress: (value: number) => void,
) => Promise<void>;
export type PhotoScene = {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  time: Time;
  sun: THREE.Vector3;
  lamps: THREE.RectAreaLight[];
};
export async function nextFrame(signal: AbortSignal) {
  signal.throwIfAborted();
  await new Promise(requestAnimationFrame);
  signal.throwIfAborted();
}

export async function capture(
  source: PhotoScene,
  resize: (w: number, h: number) => void,
  draw: () => void,
  ...args: Parameters<Capture>
) {
  const [canvas, edge, samples, signal, progress] = args;
  const { camera, renderer } = source;
  const [w, h] = photoSize(camera.aspect, edge);
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw Error("canvas");
  ctx.drawImage(renderer.domElement, 0, 0, w, h);
  await nextFrame(signal);
  if (samples) {
    const { trace } = await import("./trace");
    signal.throwIfAborted();
    return trace(source, ctx, samples, signal, progress);
  }
  // Render the actual post-processing chain in overlapping tiles. The border
  // supplies neighbouring depth samples to the AO and antialiasing passes.
  const size = renderer.getSize(new THREE.Vector2()),
    ratio = renderer.getPixelRatio(),
    aspect = camera.aspect;
  const tile = 960,
    pad = 80;
  try {
    renderer.setPixelRatio(1);
    const side = tile + pad * 2;
    renderer.setSize(side, side, false);
    resize(side, side);
    for (let y = 0; y < h; y += tile)
      for (let x = 0; x < w; x += tile) {
        await nextFrame(signal);
        camera.setViewOffset(w, h, x - pad, y - pad, side, side);
        draw();
        if (renderer.getContext().isContextLost()) throw Error("context");
        const tw = Math.min(tile, w - x),
          th = Math.min(tile, h - y);
        ctx.drawImage(renderer.domElement, pad, pad, tw, th, x, y, tw, th);
        progress(
          (Math.floor(y / tile) * Math.ceil(w / tile) + Math.floor(x / tile) + 1) /
            (Math.ceil(w / tile) * Math.ceil(h / tile)),
        );
      }
  } finally {
    camera.aspect = aspect;
    camera.clearViewOffset();
    renderer.setPixelRatio(ratio);
    renderer.setSize(size.x, size.y, false);
    resize(size.x, size.y);
    draw();
  }
}
