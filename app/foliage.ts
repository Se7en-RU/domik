import * as THREE from "three";

// One indexed mesh per planter. Local units follow the pot scale. Each
// narrow stalk widens into a folded blade with a curved midrib.
export function foliage() {
  const positions: number[] = [],
    colors: number[] = [],
    uv: number[] = [],
    indices: number[] = [];
  const steps = 12,
    columns = 7;
  const dark = new THREE.Color(0x405737),
    light = new THREE.Color(0x849054);
  const tint = new THREE.Color();
  for (let i = 0; i < 13; i++) {
    const start = positions.length / 3;
    const angle = i * 2.399963;
    const spread = 0.19 + 0.066 * (i % 5);
    const height = 0.73 - 0.054 * (i % 5) + 0.058 * Math.sin(i * 13.8);
    const width = 0.065 + 0.018 * Math.sin(i * 7.4);
    for (let j = 0; j <= steps; j++) {
      const t = j / steps;
      const blade = Math.max(0, (t - 0.17) / 0.83);
      const taper = Math.sin(Math.PI * blade) ** 0.72;
      const a = angle + 0.24 * Math.sin(t * 3 + i * 1.7);
      const radius = spread * (0.12 + 0.88 * t ** 1.5);
      const y = 0.53 + height * t - 0.13 * (i % 3) * t ** 3;
      for (let k = 0; k < columns; k++) {
        const u = (2 * k) / (columns - 1) - 1;
        const across = u * (0.005 * (1 - t) + width * taper + 0.0008);
        const fold = 0.026 * taper * (Math.abs(u) + 0.45 * u * Math.sin(i + t * 4));
        positions.push(
          radius * Math.cos(a) - across * Math.sin(a),
          y + fold,
          radius * Math.sin(a) + across * Math.cos(a),
        );
        uv.push((u + 1) * 0.5, t);
        tint
          .copy(dark)
          .lerp(light, 0.12 + 0.38 * t + 0.07 * (i % 4))
          .multiplyScalar((k === 3 ? 1.18 : 1) * (0.64 + 0.36 * t));
        colors.push(tint.r, tint.g, tint.b);
        if (k > 0 && j > 0) {
          const d = start + j * columns + k;
          indices.push(d - columns - 1, d - columns, d, d - columns - 1, d, d - 1);
        }
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}
