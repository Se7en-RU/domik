import * as THREE from "three";

// One continuous cover from the face to the underside. Keeping the welt in
// this profile prevents a separate spline from lifting away from a corner.
// Each row gives the fractional width, height above centre and fabric tint.
const profile = [
  [0.29, 1, 0.995],
  [0.56, 0.992, 1],
  [0.75, 0.965, 1],
  [0.85, 0.92, 0.99],
  [0.915, 0.86, 0.98],
  [0.955, 0.765, 0.96],
  [0.978, 0.65, 0.95],
  [0.985, 0.56, 0.84],
  [0.994, 0.535, 0.99],
  [0.996, 0.48, 0.96],
  [0.991, 0.45, 0.78],
  [1, 0.23, 0.91],
  [1, -0.28, 0.88],
  [0.984, -0.64, 0.85],
  [0.95, -0.86, 0.8],
  [0.88, -0.97, 0.78],
  [0.66, -1, 0.78],
] as const;

export function cushionGeometry(
  width: number,
  height: number,
  thickness: number,
  kind: "seat" | "back" | "pillow",
  phase: number,
) {
  const count = 64,
    half = thickness / 2;
  const pillow = kind === "pillow";
  const exponent = pillow ? 4.5 : kind === "seat" ? 10 : 7;
  const vertices = [0, 0, half],
    colors = [1, 1, 1],
    indices: number[] = [];
  // Sample a rounded rectangle radially so the four corners share normals.
  const contour = Array.from({ length: count }, (_, i) => {
    const angle = (Math.PI * 2 * i) / count;
    const c = Math.cos(angle),
      s = Math.sin(angle);
    const length = (Math.abs(c) ** exponent + Math.abs(s) ** exponent) ** (1 / exponent);
    return { x: c / length, y: s / length, angle };
  });
  for (const [row, [radius, loft, tint]] of profile.entries()) {
    for (const [i, { x, y, angle }] of contour.entries()) {
      // Short gathers taper away from the seam. Vary their location on
      // adjacent cushions, keeping the support face level.
      const ripple = Math.sin(6 * angle + phase + radius) * Math.sin(11 * angle + 2 * radius);
      const tuck = Math.exp(-(((radius - 0.89) / 0.13) ** 2)) * Math.max(0, ripple) ** 2;
      const pinch = pillow ? 0.12 * radius ** 3 * (1 - Math.abs(x * y)) : 0;
      const rise =
        loft > 0
          ? loft * (1 - (pillow ? 0.45 : 0.1) * radius ** 3) - (pillow ? 0.14 : 0.067) * tuck
          : loft;
      vertices.push(
        (x * radius * (1 - pinch) * width) / 2,
        (y * radius * (1 - pinch) * height) / 2,
        rise * half,
      );
      const shade = tint * (1 - 0.09 * tuck);
      colors.push(shade, shade, shade);
      const start = 1 + row * count;
      const a = start + i,
        b = start + ((i + 1) % count);
      if (row === 0) indices.push(0, a, b);
      else indices.push(a - count, a, b, a - count, b, b - count);
    }
  }
  const center = vertices.length / 3;
  vertices.push(0, 0, -half);
  colors.push(0.78, 0.78, 0.78);
  const last = center - count;
  for (let i = 0; i < count; i++) indices.push(last + i, center, last + ((i + 1) % count));
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}
