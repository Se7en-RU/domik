import * as THREE from "three";

// Broad contact shadows in world space. GTAO supplies the fine contacts, but
// cannot see an overhang just outside the image. Keep distances in metres until
// the last step, using the same normalized coordinates as the daylight field.
const reach = 0.46;

export function createOcclusionField(origin: THREE.Vector3, scale: THREE.Vector3, full: boolean) {
  const pitch = full ? 0.085 : 0.12;
  const axis = (start: number, inverseExtent: number) => {
    const count = Math.ceil(1 / (pitch * inverseExtent));
    const step = 1 / (count * inverseExtent);
    const squared = new Float32Array(count);
    function project(lo: number, hi: number) {
      const first = Math.max(0, Math.floor((lo - reach - start) / step));
      const last = Math.min(count, Math.ceil((hi + reach - start) / step));
      for (let i = first; i < last; i++) {
        const p = start + (i + 0.5) * step;
        const d = Math.max(lo - p, p - hi, 0);
        squared[i] = d * d;
      }
      return { first, last };
    }
    return { count, squared, project };
  };
  const x = axis(origin.x, scale.x),
    y = axis(origin.y, scale.y),
    z = axis(origin.z, scale.z);
  const bytes = new Uint8Array(x.count * y.count * z.count);
  const texture = new THREE.Data3DTexture(bytes, x.count, y.count, z.count);
  texture.format = THREE.RedFormat;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.unpackAlignment = 1;
  texture.name = "Indirect light clearance";
  function add({ min, max }: THREE.Box3) {
    // Only sizeable faces influence the broad lobe. Small fittings and chair
    // legs retain their precise screen and floor contacts.
    const w = max.x - min.x,
      h = max.y - min.y,
      d = max.z - min.z;
    if (Math.max(w * h, w * d, h * d) < 0.065 || Math.min(w, h, d) < 0.012) return;
    const xs = x.project(min.x, max.x),
      ys = y.project(min.y, max.y),
      zs = z.project(min.z, max.z);
    for (let k = zs.first; k < zs.last; k++) {
      for (let j = ys.first; j < ys.last; j++) {
        const yz = y.squared[j] + z.squared[k];
        if (yz >= reach * reach) continue;
        const row = (k * y.count + j) * x.count;
        for (let i = xs.first; i < xs.last; i++) {
          const squared = yz + x.squared[i];
          if (squared < reach * reach)
            bytes[row + i] = Math.min(
              bytes[row + i],
              Math.round(Math.sqrt(squared) * (255 / reach)),
            );
        }
      }
    }
  }
  return {
    texture,
    add,
    clear() {
      bytes.fill(255);
    },
  };
}

export const indirectVisibility = /* glsl */ `
  // An isolated plane is exactly r away from a probe displaced by r along
  // its geometric normal. Any shorter distance signals a nearby occluder.
  float domikVisibility(vec3 coord, vec3 normal) {
    vec3 stride = normal * fieldScale;
    float nearD = texture(indirectClearance, coord + stride * .17).r * ${reach};
    float farD = texture(indirectClearance, coord + stride * .40).r * ${reach};
    return .59 + .26 * smoothstep(.0,.16,nearD) + .15 * smoothstep(.0,.39,farD);
  }
`;
