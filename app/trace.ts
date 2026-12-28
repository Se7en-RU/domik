import * as THREE from "three";
import { createPhotoFilter } from "./denoise";
import { traceLayout } from "./sun";
import { ShapedAreaLight, WebGLPathTracer } from "three-gpu-pathtracer";
import { radiance } from "./daylight";
import { nextFrame, type PhotoScene } from "./photo";
import { finishOf, type ArchitecturalFinish } from "./realistic-materials";

// The ray tracer does not execute onBeforeCompile. Supply a tileable physical
// texture for procedural finishes, retaining original PBR maps when present.
function finishMap(kind: ArchitecturalFinish) {
  const n = 512,
    data = new Uint8Array(n * n * 4);
  let state = 57;
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      state = (Math.imul(state, 1664525) + 1013904223) | 0;
      const x = (i / n) * Math.PI * 2,
        y = (j / n) * Math.PI * 2,
        noise = state / 2147483648;
      const grain = Math.sin(x * 62 + 2 * Math.sin(y * 2 + x * 3) + noise * 0.7);
      const k =
        kind === "tile"
          ? i < 2 || j < 2
            ? -0.22
            : 0.02 * Math.sin(x * 4 + Math.sin(y * 3) + y) + noise * 0.014
          : kind === "cloth"
            ? 0.052 * Math.cos(x * 128) * Math.cos(y * 128) + noise * 0.046
            : kind === "oak" || kind === "joinery"
              ? 0.056 * grain + 0.03 * Math.sin(x * 23 + Math.sin(y)) + 0.041 * noise
              : 0.018 * noise + 0.01 * Math.sin(x * 4 + Math.cos(y * 3));
      const c = Math.min(255, Math.round(239 * (1 + k)));
      data.set([c, c, c, 255], 4 * (j * n + i));
    }
  const map = new THREE.DataTexture(data, n, n);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

function snapshot(source: PhotoScene, env: THREE.DataTexture) {
  const scene = new THREE.Scene();
  scene.environment = env;
  // Enclosed rooms receive the sky through a small solid angle of glazing.
  scene.environmentIntensity = source.indoor ? 2.15 : 1;
  scene.background = source.scene.background instanceof THREE.Color ? source.scene.background : env;
  const maps = new Map<ArchitecturalFinish, THREE.DataTexture>();
  const cache = new Map<THREE.Material, THREE.MeshStandardMaterial>();
  function convert(original: THREE.Material) {
    const cached = cache.get(original);
    if (cached) return cached;
    let m: THREE.MeshStandardMaterial;
    if (original instanceof THREE.MeshStandardMaterial) {
      if (original.transparent && original.opacity < 0.25 && original.metalness === 1) {
        m = new THREE.MeshPhysicalMaterial({
          color: 0xffffff,
          roughness: 0.025,
          transmission: 1,
          ior: 1.52,
          thickness: 0,
          side: THREE.DoubleSide,
        });
        Object.assign(m, { castShadow: false });
      } else {
        m = original.clone();
        const kind = finishOf(original);
        if (kind && !m.map) {
          if (!maps.has(kind)) maps.set(kind, finishMap(kind));
          m.map = maps.get(kind)!;
          m.color.multiplyScalar(255 / 239);
        }
      }
    } else if (original instanceof THREE.MeshBasicMaterial) {
      m = new THREE.MeshStandardMaterial({
        color: original.color,
        map: original.map,
        side: original.side,
        alphaTest: original.alphaTest,
        opacity: original.opacity,
        transparent: original.transparent,
      });
      if (!original.fog || (!original.map && original.color.r > 0.85))
        m.emissive.copy(original.color);
    } else m = new THREE.MeshStandardMaterial({ color: 0xd9dcd5 });
    cache.set(original, m);
    return m;
  }
  source.scene.updateMatrixWorld(true);
  source.scene.traverseVisible((o) => {
    if (o instanceof THREE.DirectionalLight) {
      if (!o.intensity) return;
      // A distant disc gives a contact-hardening penumbra. Divide irradiance by
      // projected solid angle to preserve the brightness of the directional key.
      const distance = 4000,
        radius = 0.006,
        diameter = 2 * distance * radius;
      const sun = new ShapedAreaLight(
        o.color,
        o.intensity / (Math.PI * radius * radius),
        diameter,
        diameter,
      );
      sun.isCircular = true;
      sun.position.copy(o.target.position).addScaledVector(source.sun, distance);
      sun.lookAt(o.target.position);
      scene.add(sun);
    } else if (o instanceof THREE.RectAreaLight || o instanceof THREE.PointLight) {
      if (!o.intensity) return;
      const light = o.clone(false);
      o.matrixWorld.decompose(light.position, light.quaternion, light.scale);
      scene.add(light);
    } else if (o instanceof THREE.Mesh && !(o.material instanceof THREE.ShaderMaterial)) {
      const material = Array.isArray(o.material) ? o.material.map(convert) : convert(o.material);
      let geometry = o.geometry;
      // Project in metres so translating the camera or changing output resolution
      // cannot alter the grain scale. Never write into the walkthrough geometry.
      const finish =
        o.material instanceof THREE.MeshStandardMaterial ? finishOf(o.material) : undefined;
      if (
        finish &&
        !o.material.map &&
        geometry.attributes.normal &&
        !(o instanceof THREE.InstancedMesh)
      ) {
        geometry = geometry.clone();
        const { position, normal } = geometry.attributes;
        const uv = new THREE.BufferAttribute(new Float32Array(position.count * 2), 2);
        const p = new THREE.Vector3(),
          n = new THREE.Vector3(),
          normalMatrix = new THREE.Matrix3().getNormalMatrix(o.matrixWorld);
        const period = finish === "tile" ? 0.6 : finish === "cloth" ? 0.3 : 1;
        for (let i = 0; i < position.count; i++) {
          p.fromBufferAttribute(position, i).applyMatrix4(o.matrixWorld);
          n.fromBufferAttribute(normal, i).applyMatrix3(normalMatrix).normalize();
          const flat = Math.abs(n.y) > 0.65;
          uv.setXY(
            i,
            (flat || Math.abs(n.z) > Math.abs(n.x) ? p.x : p.z) / period,
            (flat ? p.z : p.y) / period,
          );
        }
        geometry.setAttribute("uv", uv);
      }
      function add(matrix: THREE.Matrix4, mat = material) {
        const mesh = new THREE.Mesh(geometry, mat);
        mesh.matrixAutoUpdate = false;
        mesh.matrix.copy(matrix);
        scene.add(mesh);
      }
      if (o instanceof THREE.InstancedMesh) {
        // The lawn base already contains grass texture. Avoid expanding thousands of tiny blades.
        if (o.name === "Near-field grass tufts") return;
        const matrix = new THREE.Matrix4(),
          tints = new Map<number, THREE.MeshStandardMaterial>();
        for (let i = 0; i < o.count; i++) {
          o.getMatrixAt(i, matrix);
          matrix.premultiply(o.matrixWorld);
          if (o.instanceColor && !Array.isArray(material)) {
            const tint = new THREE.Color();
            o.getColorAt(i, tint);
            const key = tint.getHex() & 0xe0e0e0;
            if (!tints.has(key)) {
              const m = material.clone();
              m.color.multiply(tint);
              tints.set(key, m);
            }
            add(matrix, tints.get(key)!);
          } else add(matrix);
        }
      } else add(o.matrixWorld);
    }
  });
  scene.add(...source.lamps);
  return {
    scene,
    dispose() {
      for (const map of maps.values()) map.dispose();
    },
  };
}

export async function trace(
  source: PhotoScene,
  ctx: CanvasRenderingContext2D,
  samples: number,
  exposure: number,
  signal: AbortSignal,
  progress: (value: number) => void,
) {
  const { width: w, height: h } = ctx.canvas;
  const camera = source.camera.clone();
  const renderer = new THREE.WebGLRenderer({ preserveDrawingBuffer: true });
  // Keep the clean raster frame immutable while tiles overwrite the output.
  const reference = document.createElement("canvas");
  reference.width = w;
  reference.height = h;
  reference.getContext("2d", { alpha: false })!.drawImage(ctx.canvas, 0, 0);
  let filter: ReturnType<typeof createPhotoFilter> | undefined;
  let tracer: WebGLPathTracer | undefined,
    model: ReturnType<typeof snapshot> | undefined,
    env: THREE.DataTexture | undefined;
  try {
    renderer.toneMapping = source.renderer.toneMapping;
    renderer.toneMappingExposure = exposure;
    const gl = renderer.getContext();
    let failed = false;
    renderer.debug.onShaderError = () => {
      failed = true;
    };
    const { tiles, pad, bufferWidth: tw, bufferHeight: th } = traceLayout(w, h);
    renderer.setSize(tw, th, false);
    tracer = new WebGLPathTracer(renderer);
    tracer.renderDelay = tracer.fadeDuration = 0;
    tracer.minSamples = 1;
    tracer.rasterizeScene = false;
    tracer.renderToCanvas = false;
    tracer.bounces = 5;
    tracer.transmissiveBounces = 8;
    tracer.filterGlossyFactor = 0.45;
    tracer.tiles.set(Math.ceil(tw / 480), Math.ceil(th / 480));
    tracer.textureSize.setScalar(512);
    env = radiance(source.sun, source.time);
    model = snapshot(source, env);
    await nextFrame(signal);
    tracer.setScene(model.scene, camera);
    filter = createPhotoFilter(renderer, reference, tw, th);
    for (const [index, tile] of tiles.entries()) {
      camera.setViewOffset(w, h, tile.x - pad, tile.y - pad, tw, th);
      tracer.updateCamera();
      filter.setTile(tile.x - pad, tile.y - pad);
      let lastPreview = 0;
      let shown = 0,
        last = performance.now();
      while (shown < samples) {
        await nextFrame(signal);
        tracer.renderSample();
        if (
          failed ||
          gl.isContextLost() ||
          gl.getError() !== gl.NO_ERROR ||
          performance.now() - last > 90000
        )
          throw Error("GPU");
        const count = Math.floor(tracer.samples + 0.00001);
        if (count <= shown) continue;
        shown = count;
        last = performance.now();
        progress((index + count / samples) / tiles.length);
        // Avoid a full GPU readback per pass. Always resolve the first and final passes.
        if (count > 1 && count < samples && (last - lastPreview < 650 || count % 4 !== 0)) continue;
        lastPreview = last;
        // Resolve only completed passes. The range filter preserves edges.
        filter.resolve(tracer.target.texture, count);
        if (failed || gl.isContextLost()) throw Error("GPU");
        ctx.drawImage(
          renderer.domElement,
          pad,
          pad,
          tile.width,
          tile.height,
          tile.x,
          tile.y,
          tile.width,
          tile.height,
        );
      }
    }
  } finally {
    filter?.dispose();
    reference.width = reference.height = 0;
    tracer?.dispose();
    model?.dispose();
    env?.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  }
}
