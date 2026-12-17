import * as THREE from "three";
import { GTAOPass } from "three/addons/postprocessing/GTAOPass.js";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";

// Reuse the depth from the colour render: no second draw of the whole house.
// A smaller AO buffer keeps fine surfaces and anti-aliasing in the colour pass.
export function createAmbientOcclusion(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  desktop: boolean,
) {
  if (!renderer.extensions.has("EXT_color_buffer_float")) return null;
  const depth = new THREE.DepthTexture(2, 2, THREE.UnsignedIntType);
  depth.minFilter = depth.magFilter = THREE.NearestFilter;
  const buffer = new THREE.WebGLRenderTarget(2, 2, {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthTexture: depth,
    depthBuffer: true,
    // Preserve the single-sample depth texture in the same pass on all drivers.
    samples: 0,
  });
  const ao = new GTAOPass(scene, camera, 2, 2);
  ao.setGBuffer(depth);
  ao.output = GTAOPass.OUTPUT.Off;
  ao.updateGtaoMaterial({
    radius: 0.47,
    thickness: 0.42,
    distanceFallOff: 0.7,
    distanceExponent: 1.65,
    scale: 1.45,
    samples: desktop ? 16 : 8,
    screenSpaceRadius: false,
  });
  ao.updatePdMaterial({
    samples: desktop ? 12 : 8,
    rings: 2,
    radius: desktop ? 4.5 : 3.5,
    radiusExponent: 1.25,
    depthPhi: 1.5,
    normalPhi: 2.8,
    lumaPhi: 5.5,
  });
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      tColor: { value: buffer.texture },
      tOcclusion: { value: ao.gtaoMap },
      amount: { value: desktop ? 0.72 : 0.56 },
      invSize: { value: new THREE.Vector2(0.5, 0.5) },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform sampler2D tColor;
      uniform sampler2D tOcclusion;
      uniform float amount;
      uniform vec2 invSize;
      void main() {
        vec3 base = texture2D(tColor, vUv).rgb;
        float contact = texture2D(tOcclusion, vUv).r;
        // Feather subpixel edges of the lower-resolution colour pass without
        // blurring broad texture or the contact term.
        vec3 dx = texture2D(tColor, vUv + vec2(invSize.x, 0.0)).rgb
                + texture2D(tColor, vUv - vec2(invSize.x, 0.0)).rgb;
        vec3 dy = texture2D(tColor, vUv + vec2(0.0, invSize.y)).rgb
                + texture2D(tColor, vUv - vec2(0.0, invSize.y)).rgb;
        float edge = min(0.20, length(base * 4.0 - dx - dy) * 0.16);
        base = mix(base, (dx + dy) * 0.25, edge);
        float attenuation = mix(1.0, max(0.28, contact), amount);
        gl_FragColor = vec4(base * attenuation, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    depthTest: false,
    depthWrite: false,
    toneMapped: true,
  });
  const composite = new FullScreenQuad(mat);

  function resize(w: number, h: number) {
    const pixelRatio = renderer.getPixelRatio();
    const scale = Math.min(pixelRatio, (desktop ? 1550 : 930) / Math.max(w, h));
    const width = Math.max(2, Math.round(w * scale));
    const height = Math.max(2, Math.round(h * scale));
    buffer.setSize(width, height);
    mat.uniforms.invSize.value.set(1 / width, 1 / height);
    const aoScale = Math.min(
      desktop ? 0.66 : 0.55,
      (desktop ? 820 : 450) / Math.max(width, height),
    );
    ao.setSize(Math.max(2, Math.round(width * aoScale)), Math.max(2, Math.round(height * aoScale)));
  }

  return {
    resize,
    render() {
      renderer.setRenderTarget(buffer);
      renderer.render(scene, camera);
      // The G-buffer is already filled above. Off suppresses the built-in
      // blend; we composite the denoised result in linear light ourselves.
      ao.render(renderer, buffer, buffer, 0, false);
      renderer.setRenderTarget(null);
      composite.render(renderer);
    },
    dispose() {
      ao.dispose();
      // This release of GTAOPass doesn't dispose two public materials.
      ao.gtaoMaterial.dispose();
      ao.blendMaterial.dispose();
      buffer.dispose();
      depth.dispose();
      composite.dispose();
      mat.dispose();
    },
  };
}
