import * as THREE from "three";
import { GTAOPass } from "three/addons/postprocessing/GTAOPass.js";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";

const fadeDistance = 10;

// Reuse the depth from the colour render: no second draw of the whole house.
// A smaller AO buffer leaves enough budget to multisample the colour pass.
export function createAmbientOcclusion(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  desktop: boolean,
) {
  if (!renderer.extensions.has("EXT_color_buffer_float")) return null;
  const gl = renderer.getContext() as WebGL2RenderingContext;
  // MAX_SAMPLES alone reports only a device limit. The HDR and depth
  // attachments must support the same sample count for a complete framebuffer.
  const hdrSamples = gl.getInternalformatParameter(
    gl.RENDERBUFFER,
    gl.RGBA16F,
    gl.SAMPLES,
  ) as Int32Array;
  const depthSamples = gl.getInternalformatParameter(
    gl.RENDERBUFFER,
    gl.DEPTH_COMPONENT24,
    gl.SAMPLES,
  ) as Int32Array;
  const supported = Array.from(hdrSamples).filter(
    (n) => n > 1 && n <= 4 && depthSamples.includes(n),
  );
  // Match the actual HDR and depth attachments, not the default canvas.
  const samples = supported.length ? Math.max(...supported) : 0;
  const depth = new THREE.DepthTexture(2, 2, THREE.UnsignedIntType);
  depth.minFilter = depth.magFilter = THREE.NearestFilter;
  const buffer = new THREE.WebGLRenderTarget(2, 2, {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthTexture: depth,
    depthBuffer: true,
    samples,
    resolveDepthBuffer: true,
  });
  // r180 still uses its own (unrendered) normal target in setSize/dispose.
  const ao = new GTAOPass(scene, camera, 2, 2);
  ao.setGBuffer(depth);
  ao.output = GTAOPass.OUTPUT.Off;
  ao.updateGtaoMaterial({
    radius: 0.19,
    thickness: 0.14,
    distanceFallOff: 0.7,
    distanceExponent: 1.65,
    scale: 1.08,
    samples: desktop ? 16 : 12,
    screenSpaceRadius: false,
  });
  ao.updatePdMaterial({
    samples: desktop ? 16 : 12,
    rings: 2,
    radius: desktop ? 3.2 : 2.8,
    radiusExponent: 1.25,
    depthPhi: 0.55,
    normalPhi: 2.8,
    lumaPhi: 5.5,
  });
  const mat = new THREE.ShaderMaterial({
    defines: { DOMIK_POST_AA: samples === 0 ? 1 : 0 },
    uniforms: {
      tDepth: { value: depth },
      cameraNear: { value: camera.near },
      cameraFar: { value: camera.far },
      aoSize: { value: new THREE.Vector2(2, 2) },
      tColor: { value: buffer.texture },
      tOcclusion: { value: ao.gtaoMap },
      amount: { value: desktop ? 0.58 : 0.47 },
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
      uniform sampler2D tDepth;
      uniform float cameraNear;
      uniform float cameraFar;
      uniform vec2 aoSize;
      uniform float amount;
      uniform vec2 invSize;

      float viewDistance(vec2 uv) {
        float depth = texture2D(tDepth, uv).x;
        return (cameraFar * cameraNear) / (cameraFar - depth * (cameraFar - cameraNear));
      }

      // Preserve silhouettes and thin geometry when mapping low-res AO onto
      // full-res colour. Ordinary linear interpolation leaks the occlusion
      // from behind a radiator or window mullion onto its visible front.
      vec2 aoTap(vec2 texel, vec2 offset, float centerDepth, float blend) {
        vec2 uv = clamp((texel + offset + 0.5) / aoSize, 0.5 / aoSize, 1.0 - 0.5 / aoSize);
        float depthDelta = abs(viewDistance(uv) - centerDepth);
        float limit = 0.025 + centerDepth * 0.016;
        float weight = blend * (1.0 - smoothstep(limit * 0.3, limit, depthDelta));
        return vec2(texture2D(tOcclusion, uv).r * weight, weight);
      }

      float sampleOcclusion(vec2 uv) {
        float depth = viewDistance(uv);
        float slope = fwidth(depth);
        if (depth >= cameraFar * 0.999) return 1.0;
        vec2 grid = uv * aoSize - 0.5;
        vec2 texel = floor(grid);
        vec2 f = fract(grid);
        vec2 taps = aoTap(texel, vec2(0, 0), depth, (1.0 - f.x) * (1.0 - f.y))
                  + aoTap(texel, vec2(0, 1), depth, (1.0 - f.x) * f.y)
                  + aoTap(texel, vec2(1, 0), depth, f.x * (1.0 - f.y))
                  + aoTap(texel, vec2(1, 1), depth, f.x * f.y);
        float contact = (taps.x + max(0.0, 0.10 - taps.y)) / max(0.10, taps.y);
        // Detail eventually becomes smaller than the low-res AO samples.
        // Fade that unreliable distant contribution instead of letting it
        // crawl across objects as the camera moves.
        // Reject unreliable dark dots at thin silhouettes. Neighbouring
        // pixels on the same surface still retain the contact shadow.
        float silhouette = smoothstep(0.03, 0.17, slope / max(depth,0.1));
        return mix(contact, 1.0, max(0.62*silhouette,smoothstep(3.0, ${fadeDistance.toFixed(1)}, depth)));
      }
      void main() {
        vec3 base = texture2D(tColor, vUv).rgb;
        float contact = amount > 0.0 ? sampleOcclusion(vUv) : 1.0;
        #if DOMIK_POST_AA == 1
        // Area resolve for the single-sample fallback. No frame history.
        vec2 o = invSize * 0.375;
        base = 0.25 * (texture2D(tColor, vUv+o).rgb + texture2D(tColor, vUv-o).rgb
          + texture2D(tColor, vUv+vec2(o.x,-o.y)).rgb + texture2D(tColor, vUv+vec2(-o.x,o.y)).rgb);
        #endif
        // Ambient occlusion must not cut a black line into a sunlit reveal.
        // Leave direct highlights intact while grounding recessed surfaces.
        float lightness = dot(base, vec3(0.2126, 0.7152, 0.0722));
        float indirectFraction = 1.0 - 0.45 * smoothstep(0.27, 1.3, lightness);
        float attenuation = mix(1.0, max(0.45, contact), amount * indirectFraction);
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

  let renderable = false;
  function resize(w: number, h: number) {
    // Match the physical canvas even on wide viewports. Limit total pixels
    // to bound HDR + depth memory on phones. Supersample if MSAA is missing.
    const pixels = desktop ? 2_700_000 : 1_400_000;
    function sizeTarget() {
      const scale = Math.min(
        renderer.getPixelRatio() * (buffer.samples ? 1 : 1.5),
        Math.sqrt(pixels / (w * h)),
        renderer.capabilities.maxTextureSize / Math.max(w, h),
      );
      buffer.setSize(Math.max(2, Math.round(w * scale)), Math.max(2, Math.round(h * scale)));
    }
    sizeTarget();
    // Guard against driver-specific attachment combinations. Degrade the
    // filter, then fall back to the ordinary canvas rather than a black view.
    const previousTarget = renderer.getRenderTarget();
    renderer.setRenderTarget(buffer);
    renderable = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    renderer.setRenderTarget(previousTarget);
    if (!renderable && buffer.samples) {
      buffer.dispose();
      buffer.samples = 0;
      mat.defines.DOMIK_POST_AA = 1;
      mat.needsUpdate = true;
      sizeTarget();
      renderer.setRenderTarget(buffer);
      renderable = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      renderer.setRenderTarget(previousTarget);
    }
    const { width, height } = buffer;
    mat.uniforms.invSize.value.set(1 / width, 1 / height);
    const aoScale = Math.min(
      desktop ? 0.8 : 0.68,
      (desktop ? 1152 : 730) / Math.max(width, height),
    );
    const aoWidth = Math.max(2, Math.round(width * aoScale));
    const aoHeight = Math.max(2, Math.round(height * aoScale));
    ao.setSize(aoWidth, aoHeight);
    mat.uniforms.aoSize.value.set(aoWidth, aoHeight);
  }

  return {
    resize,
    get target() {
      return renderable ? buffer : null;
    },
    render(walk: boolean, closestDepth = 0) {
      // When all geometry is past the existing fade, the shader produces
      // exactly 1.0 everywhere. Keep HDR, MSAA and the colour resolve.
      const useAO = closestDepth < fadeDistance;
      mat.uniforms.cameraNear.value = camera.near;
      mat.uniforms.amount.value = !useAO
        ? 0
        : walk
          ? desktop
            ? 0.84
            : 0.76
          : desktop
            ? 0.58
            : 0.47;
      ao.gtaoMaterial.uniforms.scale.value = walk ? 1.48 : 1.08;
      if (!renderable) {
        renderer.render(scene, camera);
        return;
      }
      renderer.setRenderTarget(buffer);
      renderer.render(scene, camera);
      // The G-buffer is already filled above. Off suppresses the built-in
      // blend; we composite the denoised result in linear light ourselves.
      if (useAO) ao.render(renderer, buffer, buffer, 0, false);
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
