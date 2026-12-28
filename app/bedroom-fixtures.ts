import * as THREE from "three";

// Metres in the existing F2-BED coordinate system. The same geometry drives
// the two real fixtures and their diffuse irradiance on the receiving wall.
export const sconces = {
  z: [0.86, 3.18],
  y: 1.37,
  length: 0.87,
  setback: 0.079,
  mountingRadius: 0.057,
};
export const wallChart = { width: 4.6, height: 3.2 };

export function sconceWallIrradiance() {
  const size = 256;
  const pixels = new Uint8Array(size * size * 4);
  const { y, z, setback: h, length, mountingRadius } = sconces;
  const half = length / 2;
  const channel = (v: number) =>
    Math.round(255 * (v < 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055));
  for (let j = 0; j < size; j++) {
    const dy = ((j + 0.5) * wallChart.height) / size - y;
    for (let i = 0; i < size; i++) {
      const wallZ = ((i + 0.5) * wallChart.width) / size;
      let irradiance = 0;
      for (const centre of z) {
        const lateral = wallZ - centre;
        function strip(distance: number, excludeMount: boolean) {
          const a2 = distance * distance + lateral * lateral;
          const a = Math.sqrt(a2);
          // Integral of cos(emitter)*cos(receiver)/r² along the finite strip.
          // The central attachment bounds the direct emitter on both sides.
          const integral = (t: number) => t / (a2 + t * t) + Math.atan(t / a) / a;
          const full = integral(dy + half) - integral(dy - half);
          const mount = excludeMount
            ? integral(dy + mountingRadius) - integral(dy - mountingRadius)
            : 0;
          return (distance ** 3 / (Math.PI * a2)) * (full - mount);
        }
        // A low-energy, broader lobe represents scattering in the diffuser
        // and onto the receiving surface rather than a second light source.
        irradiance += 0.52 * strip(h, true) + 0.1 * strip(h + 0.055, false);
      }
      const e = Math.min(1, irradiance);
      // sRGB-encode for extra precision in the dim tail. Decodes to linear
      // before multiplication with the plaster albedo, just like direct light.
      const k = (j * size + i) * 4;
      pixels[k] = channel(e);
      pixels[k + 1] = channel(e * 0.72);
      pixels[k + 2] = channel(e * 0.45);
      pixels[k + 3] = 255;
    }
  }
  const map = new THREE.DataTexture(pixels, size, size);
  map.channel = 1;
  map.colorSpace = THREE.SRGBColorSpace;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

// The strips sit behind the TV. Evaluate their finite extent in the wall
// plane once, including a wider, weaker lobe from the diffuser.
export const tvStrips = { height: [1.09, 1.825], length: 1.22 };
export function tvIrradiance(z: number, y: number) {
  const half = tvStrips.length / 2;
  let sum = 0;
  for (const center of tvStrips.height) {
    const dy = y - center;
    const band = (spread: number) => {
      const d = Math.hypot(dy, spread);
      const end = (t: number) => t / Math.hypot(t, d);
      return 0.5 * (end(z + half) - end(z - half)) * (spread / d) ** 2;
    };
    sum += 0.74 * band(0.037) + 0.26 * band(0.115);
  }
  return Math.min(1, sum);
}

export function tvLightMap() {
  const size = 256;
  const pixels = new Uint8Array(size * size * 4);
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const value = tvIrradiance(
        ((i + 0.5) / size - 0.5) * wallChart.width,
        ((j + 0.5) / size) * wallChart.height,
      );
      pixels.set(
        [Math.round(255 * value), Math.round(183 * value), Math.round(110 * value), 255],
        4 * (j * size + i),
      );
    }
  const map = new THREE.DataTexture(pixels, size, size);
  map.channel = 1;
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}
