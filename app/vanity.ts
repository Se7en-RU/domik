import * as THREE from "three";

// Continuous ceramic section from the outer apron over the lip and down to
// the waste. Keep a wider ledge at the back for the mixer on shallow units.
export function vanityBowl(width: number, depth: number) {
  const opening = depth - 0.16;
  const span = width * 0.76;
  const rings: [number, number, number, number, number][] = [
    // width, depth, corner radius, height relative to top, offset from centre
    [width, depth, 0.024, -0.045, 0],
    [width, depth, 0.024, -0.008, 0],
    [width - 0.005, depth - 0.005, 0.022, -0.002, 0],
    [width - 0.016, depth - 0.016, 0.018, 0, 0],
    [span + 0.022, opening + 0.022, 0.082, 0, 0.026],
    [span + 0.006, opening + 0.006, 0.074, -0.003, 0.026],
    [span, opening, 0.071, -0.011, 0.026],
    [span - 0.036, opening - 0.038, 0.085, -0.082, 0.026],
    [span - 0.08, opening - 0.082, 0.09, -0.105, 0.026],
    [span - 0.14, opening - 0.12, 0.078, -0.113, 0.026],
    [0.058, 0.058, 0.028, -0.124, 0.026],
    [0.054, 0.054, 0.026, -0.13, 0.026],
  ];
  const positions: number[] = [],
    indices: number[] = [];
  const segments = 10,
    count = 4 * (segments + 1);
  for (const [w, d, r, y, z] of rings) {
    const base = positions.length / 3;
    for (let i = 0; i < count; i++) {
      const q = Math.floor(i / (segments + 1));
      const angle = ((q + (i % (segments + 1)) / segments) * Math.PI) / 2;
      positions.push(
        (q === 0 || q === 3 ? 1 : -1) * (w / 2 - r) + r * Math.cos(angle),
        y,
        z + (q < 2 ? 1 : -1) * (d / 2 - r) + r * Math.sin(angle),
      );
      if (base) {
        const a = base + i,
          b = base + ((i + 1) % count);
        indices.push(a - count, a, b - count, b - count, a, b);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}
