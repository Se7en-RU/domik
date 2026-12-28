import * as THREE from "three";

export type ApertureWall = {
  floor: number;
  a: [number, number];
  b: [number, number];
  t?: number;
  openings?: { start: number; width: number; sill: number; height: number }[];
};

export type WindowEmitter = {
  floor: number;
  x: number;
  y: number;
  z: number;
  floorY: number;
  ceilingY: number;
  nx: number;
  nz: number;
  width: number;
  height: number;
};

type Wall = ReturnType<typeof prepareWall>;
type Lamp = {
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  flux: number;
};

function prepareWall(w: ApertureWall, storyY: number) {
  const len = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]);
  const ux = (w.b[0] - w.a[0]) / len,
    uz = (w.b[1] - w.a[1]) / len;
  const half = (w.t ?? 0.1) / 2;
  return {
    x: w.a[0],
    z: w.a[1],
    len,
    ux,
    uz,
    half,
    storyY,
    xMin: Math.min(w.a[0], w.b[0]) - Math.abs(uz) * half,
    xMax: Math.max(w.a[0], w.b[0]) + Math.abs(uz) * half,
    zMin: Math.min(w.a[1], w.b[1]) - Math.abs(ux) * half,
    zMax: Math.max(w.a[1], w.b[1]) + Math.abs(ux) * half,
    openings: w.openings ?? [],
  };
}

type Strip = { lo: number; hi: number; along0: number; along1: number };

// Intersect the actual XZ strip, not just its centre line.
function clipStrip(w: Wall, x: number, z: number, dx: number, dz: number, end: number, out: Strip) {
  const ax = x - w.x,
    az = z - w.z;
  const s = ax * w.ux + az * w.uz,
    ds = dx * w.ux + dz * w.uz;
  const q = az * w.ux - ax * w.uz,
    dq = dz * w.ux - dx * w.uz;
  let lo = 0.0005,
    hi = end;
  if (Math.abs(dq) < 1e-8) {
    if (Math.abs(q) >= w.half) return false;
  } else {
    const a = (-w.half - q) / dq,
      b = (w.half - q) / dq;
    lo = Math.max(lo, Math.min(a, b));
    hi = Math.min(hi, Math.max(a, b));
    if (lo >= hi) return false;
  }
  if (Math.abs(ds) < 1e-8) {
    if (s <= 0 || s >= w.len) return false;
  } else {
    const a = -s / ds,
      b = (w.len - s) / ds;
    lo = Math.max(lo, Math.min(a, b));
    hi = Math.min(hi, Math.max(a, b));
    if (lo >= hi) return false;
  }
  out.lo = lo;
  out.hi = hi;
  out.along0 = Math.min(s + lo * ds, s + hi * ds);
  out.along1 = Math.max(s + lo * ds, s + hi * ds);
  return true;
}

function portal(w: Wall, span: Strip) {
  return w.openings.find(
    (o) => span.along0 >= o.start + 0.004 && span.along1 <= o.start + o.width - 0.004,
  );
}

function cast(
  walls: Wall[],
  x: number,
  y: number,
  z: number,
  tx: number,
  ty: number,
  tz: number,
  first?: { wall?: Wall },
) {
  const x0 = Math.min(x, tx),
    x1 = Math.max(x, tx);
  const z0 = Math.min(z, tz),
    z1 = Math.max(z, tz);
  let nearest = 1;
  const span = { lo: 0, hi: 0, along0: 0, along1: 0 };
  for (const w of walls) {
    if (w.xMin >= x1 || w.xMax <= x0 || w.zMin >= z1 || w.zMax <= z0) continue;
    if (!clipStrip(w, x, z, tx - x, tz - z, nearest, span)) continue;
    const o = portal(w, span);
    if (o) {
      const y0 = y + span.lo * (ty - y) - w.storyY;
      const y1 = y + span.hi * (ty - y) - w.storyY;
      if (Math.min(y0, y1) >= o.sill + 0.004 && Math.max(y0, y1) <= o.sill + o.height - 0.004)
        continue;
    }
    if (!first) return span.lo;
    first.wall = w;
    nearest = span.lo;
  }
  return nearest;
}

type Probe = {
  lamp: Lamp;
  ax: number;
  az: number;
  r2: number;
  forward: number;
  low: number;
  high: number;
};

// Across one vertical voxel column, every ray to this sample crosses each
// wall strip at fixed fractions lo/hi. Solve the portal inequalities once
// for allowed receiver Y; that interval is reused at every voxel height.
function prepareProbe(walls: Wall[], x: number, z: number, lamp: Lamp, span: Strip) {
  const ax = x - lamp.x,
    az = z - lamp.z,
    r2 = ax * ax + az * az;
  const forward = ax * lamp.nx + az * lamp.nz;
  if (r2 >= 33 || (!lamp.ny && forward <= 0.012)) return undefined;
  const x0 = Math.min(x, lamp.x),
    x1 = Math.max(x, lamp.x);
  const z0 = Math.min(z, lamp.z),
    z1 = Math.max(z, lamp.z);
  let low = -Infinity,
    high = Infinity;
  for (const w of walls) {
    if (w.xMin >= x1 || w.xMax <= x0 || w.zMin >= z1 || w.zMax <= z0) continue;
    if (!clipStrip(w, x, z, -ax, -az, 1, span)) continue;
    const o = portal(w, span);
    if (!o) return undefined;
    const bottom = w.storyY + o.sill + 0.004,
      top = w.storyY + o.sill + o.height - 0.004;
    if (span.hi >= 0.99999 && (lamp.y < bottom || lamp.y > top)) return undefined;
    const t0 = span.lo,
      t1 = Math.min(span.hi, 0.99999);
    low = Math.max(low, (bottom - lamp.y * t0) / (1 - t0), (bottom - lamp.y * t1) / (1 - t1));
    high = Math.min(high, (top - lamp.y * t0) / (1 - t0), (top - lamp.y * t1) / (1 - t1));
    if (low >= high) return undefined;
  }
  return { lamp, ax, az, r2, forward, low, high };
}

const horizon = (distance2: number) => 1 - THREE.MathUtils.smoothstep(distance2, 14, 33);

function encode(data: Uint8Array, i: number, energy: number, x: number, y: number, z: number) {
  const f = 126 / Math.max(1e-6, energy);
  data[i] = Math.round(128 + x * f);
  data[i + 1] = Math.round(128 + y * f);
  data[i + 2] = Math.round(128 + z * f);
  data[i + 3] = Math.min(255, Math.round(110 * Math.sqrt(energy)));
}

function texture(data: Uint8Array, w: number, h: number, d: number) {
  const t = new THREE.Data3DTexture(data, w, h, d);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/**
 * Two stationary RGB-direction/A-energy fields. Skylight is an integral over
 * visible points on each finite pane. Warm bounce originates on the first wall
 * or floor actually hit by sunlight rather than at a fake light by the camera.
 * The two stages use the same portal blocker test and never cross storeys.
 */
export function bakeApertureField(
  panes: WindowEmitter[],
  bounds: THREE.Box3,
  full: boolean,
  sun: THREE.Vector3,
  walls: ApertureWall[],
  // Reuse only within a fixed model, bounds and quality setting.
  sky?: THREE.Data3DTexture,
) {
  const stories = new Map<
    number,
    { y0: number; y1: number; wall: Wall[]; sky: Lamp[]; bounce: Lamp[] }
  >();
  for (const p of panes) {
    const story = stories.get(p.floor);
    if (story) {
      story.y0 = Math.min(story.y0, p.floorY);
      story.y1 = Math.max(story.y1, p.ceilingY);
    } else {
      stories.set(p.floor, { y0: p.floorY, y1: p.ceilingY, wall: [], sky: [], bounce: [] });
    }
  }
  for (const wall of walls) {
    const story = stories.get(wall.floor);
    if (story && Math.hypot(wall.a[0] - wall.b[0], wall.a[1] - wall.b[1]) > 1e-6)
      story.wall.push(prepareWall(wall, story.y0));
  }
  for (const p of panes) {
    const story = stories.get(p.floor)!;
    const cols = full ? 3 : 2,
      rows = 2;
    const flux = (p.width * p.height) / (cols * rows);
    const incidence = Math.max(0, -p.nx * sun.x - p.nz * sun.z);
    for (let col = 0; col < cols; col++)
      for (let row = 0; row < rows; row++) {
        const along = ((col + 0.5) / cols - 0.5) * p.width;
        const x = p.x - p.nz * along - p.nx * 0.19;
        const y = p.y + ((row + 0.5) / rows - 0.5) * p.height;
        const z = p.z + p.nx * along - p.nz * 0.19;
        // Sky luminance rises toward the upper part of the window.
        if (!sky)
          story.sky.push({ x, y, z, nx: p.nx, ny: 0, nz: p.nz, flux: flux * (0.8 + 0.4 * row) });

        // A broad overcast component strikes a floor or wall even when
        // direct sun reaches a different part of the room. Estimate its first
        // diffuse bounce with two incoming directions per aperture sample.
        function reflect(dx: number, dy: number, dz: number, power: number) {
          const reach = (y - p.floorY - 0.009) / dy;
          if (reach <= 0.08) return;
          const tx = x + dx * reach,
            ty = y - dy * reach,
            tz = z + dz * reach;
          const first: { wall?: Wall } = {};
          const t = cast(story.wall, x, y, z, tx, ty, tz, first);
          // A ray intercepted on the reveal does not form an interior patch.
          if (reach * t < 0.63) return;
          const wall = first.wall;
          const sign = wall && wall.uz * dx - wall.ux * dz < 0 ? -1 : 1;
          const nx = wall ? -wall.uz * sign : 0;
          const ny = wall ? 0 : 1;
          const nz = wall ? wall.ux * sign : 0;
          story.bounce.push({
            x: x + (tx - x) * t + nx * 0.045,
            y: y + (ty - y) * t + ny * 0.045,
            z: z + (tz - z) * t + nz * 0.045,
            nx,
            ny,
            nz,
            flux: flux * power * (wall ? 0.43 : 0.58),
          });
        }
        if (incidence > 0.05 && sun.y > 0.04) reflect(-sun.x, sun.y, -sun.z, incidence);
        const skew = ((col + 0.5) / cols - 0.5) * 0.68;
        reflect(p.nx - p.nz * skew, 0.52, p.nz + p.nx * skew, 0.52);
        reflect(p.nx + p.nz * skew, 0.27, p.nz - p.nx * skew, 0.41);
      }
  }

  const box = bounds.clone().expandByScalar(0.35);
  const size = box.getSize(new THREE.Vector3());
  const step = full ? 0.235 : 0.32;
  const [w, h, d] = size.toArray().map((s) => Math.max(2, Math.min(128, Math.ceil(s / step))));
  const reflected = new Uint8Array(w * h * d * 4);
  const diffuse = sky ? null : new Uint8Array(reflected.length);
  const levels = [...stories.values()].map((story) => ({
    ...story,
    rows: Array.from({ length: h }, (_, j) => ({
      j,
      y: box.min.y + (size.y * (j + 0.5)) / h,
    })).filter(({ y }) => y >= story.y0 - 0.09 && y <= story.y1 + 0.12),
    fields: [
      [diffuse, story.sky],
      [reflected, story.bounce],
    ] as const,
  }));
  const span = { lo: 0, hi: 0, along0: 0, along1: 0 };
  const probes: Probe[] = [];
  for (let k = 0; k < d; k++) {
    const z = box.min.z + (size.z * (k + 0.5)) / d;
    for (let i = 0; i < w; i++) {
      const x = box.min.x + (size.x * (i + 0.5)) / w;
      for (const story of levels)
        for (const [out, lamps] of story.fields) {
          if (!out) continue;
          probes.length = 0;
          for (const lamp of lamps) {
            const probe = prepareProbe(story.wall, x, z, lamp, span);
            if (probe) probes.push(probe);
          }
          for (const { j, y } of story.rows) {
            const offset = ((k * h + j) * w + i) * 4;
            let energy = 0,
              dx = 0,
              dy = 0,
              dz = 0;
            for (const q of probes) {
              if (y < q.low || y > q.high) continue;
              const ay = y - q.lamp.y;
              const r2 = q.r2 + ay * ay;
              const forward = q.forward + ay * q.lamp.ny;
              if (r2 >= 33 || forward <= 0.012) continue;
              const inv = 1 / Math.sqrt(r2 + 0.24 * q.lamp.flux);
              const power =
                ((q.lamp.flux * forward * inv) / (r2 + 0.55 * q.lamp.flux)) * horizon(r2);
              energy += power;
              dx -= power * q.ax * inv;
              dy -= power * ay * inv;
              dz -= power * q.az * inv;
            }
            encode(out, offset, energy, dx, dy, dz);
          }
        }
    }
  }
  // Neutral angular coefficients in the gaps above/between floors.
  for (let j = 0; j < h; j++)
    if (!levels.some((story) => story.rows.some((row) => row.j === j)))
      for (let k = 0; k < d; k++)
        for (let i = 0; i < w; i++) {
          const offset = ((k * h + j) * w + i) * 4;
          for (const out of [diffuse, reflected])
            if (out) out[offset] = out[offset + 1] = out[offset + 2] = 128;
        }
  return {
    volume: sky ?? texture(diffuse!, w, h, d),
    irradiance: texture(reflected, w, h, d),
    origin: box.min,
    scale: size.set(1 / size.x, 1 / size.y, 1 / size.z),
  };
}
