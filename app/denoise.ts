import * as THREE from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";

// Cross-bilateral à trous filter. The independent, noiseless colour guide
// keeps small details (hardware, folds, window frames) from blending into
// their neighbours. A progressively tighter radiance weight protects edges
// found only by the path tracer, including indirect shadows and reflections.
const vertexShader = `
varying vec2 coord;
void main(){
 coord=uv;
 gl_Position=vec4(position.xy,0.,1.);
}`;
const fragmentShader = `
varying vec2 coord;
uniform sampler2D signalMap,guideMap;
uniform vec2 texel;
uniform float stride,noise;
vec3 sampleLight(vec2 uv){
 vec3 c=max(texture2D(signalMap,uv).rgb,vec3(0.));
 // Compress unusually energetic samples before local averaging.
 return stride==1.?log(1.+min(c,vec3(32.))*2.):c;
}
void main(){
 vec3 g=texture2D(guideMap,coord).rgb;
 vec3 c=sampleLight(coord);
 vec3 total=vec3(0.);
 float sum=0.;
 for(int y=-2;y<=2;y++)for(int x=-2;x<=2;x++){
  vec2 stepXY=vec2(float(x),float(y));
  vec2 uv=coord+texel*stride*stepXY;
  vec3 dg=texture2D(guideMap,uv).rgb-g;
  vec3 v=sampleLight(uv);
  vec3 delta=(v-c)/(.14+max(v,c));
  float similarity=dot(delta,delta);
  float spatial=dot(stepXY,stepXY)*.34;
  float weight=exp(-spatial-dot(dg,dg)*38.-similarity*noise);
  sum+=weight;
  total+=weight*v;
 }
 vec3 result=total/max(sum,.0001);
 gl_FragColor=vec4(result,1.);
}`;
const composeShader = `
varying vec2 coord;
uniform sampler2D signalMap,guideMap;
uniform float guideWeight;
void main(){
 vec3 radiance=.5*(exp(texture2D(signalMap,coord).rgb)-1.);
 gl_FragColor=vec4(radiance,1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
 // The guide was captured in display space with the same EV. Restore a
 // little of its fine surface detail, especially in undersampled shadows.
 vec3 guide=texture2D(guideMap,coord).rgb;
 float luma=dot(gl_FragColor.rgb,vec3(.2126,.7152,.0722));
 float shadow=1.-smoothstep(.06,.48,luma);
 gl_FragColor.rgb=mix(gl_FragColor.rgb,guide,guideWeight+.15*shadow);
}`;

export function createPhotoFilter(
  renderer: THREE.WebGLRenderer,
  reference: HTMLCanvasElement,
  w: number,
  h: number,
) {
  const tile = document.createElement("canvas");
  tile.width = w;
  tile.height = h;
  const ctx = tile.getContext("2d", { alpha: false })!;
  const guide = new THREE.CanvasTexture(tile);
  guide.generateMipmaps = false;
  guide.minFilter = THREE.LinearFilter;
  const targets = [0, 1].map(
    () => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false }),
  );
  const uniforms = {
    guideMap: { value: guide },
    signalMap: { value: targets[0].texture as THREE.Texture },
    texel: { value: new THREE.Vector2(1 / w, 1 / h) },
    stride: { value: 1 },
    noise: { value: 0 },
    guideWeight: { value: 0 },
  };
  const filter = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms,
    toneMapped: false,
  });
  const compose = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader: composeShader,
    uniforms,
  });
  const quad = new FullScreenQuad(filter);
  return {
    setTile(x: number, y: number) {
      ctx.drawImage(reference, -x, -y);
      guide.needsUpdate = true;
    },
    resolve(input: THREE.Texture, count: number) {
      const confidence = Math.min(1, Math.sqrt(count / 128));
      uniforms.signalMap.value = input;
      quad.material = filter;
      for (let i = 0; i < 3; i++) {
        const destination = targets[i % 2];
        uniforms.stride.value = 1 << i;
        uniforms.noise.value = [0, 0.85, 3.8][i] * confidence;
        renderer.setRenderTarget(destination);
        quad.render(renderer);
        uniforms.signalMap.value = destination.texture;
      }
      renderer.setRenderTarget(null);
      uniforms.guideWeight.value = 0.38 - 0.18 * confidence;
      quad.material = compose;
      quad.render(renderer);
    },
    dispose() {
      for (const target of targets) target.dispose();
      filter.dispose();
      compose.dispose();
      quad.dispose();
      guide.dispose();
      tile.width = tile.height = 0;
    },
  };
}
