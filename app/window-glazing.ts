import * as THREE from "three";

const surfaceIor = 1.52;
const normalReflection = ((surfaceIor - 1) / (surfaceIor + 1)) ** 2;

/**
 * An unlit transmission layer behind the window's reflected lobe. The house
 * already renders the transmitted view, so we composite it directly instead
 * of rendering the whole scene again into a screen-space refraction buffer.
 */
export function configureThinGlazing(mesh: THREE.Mesh) {
  const material = mesh.material;
  if (!(material instanceof THREE.MeshStandardMaterial))
    throw new TypeError("Expected a standard glass material");
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  material.color.set(0xe4ebe9);
  material.roughness = 0.145;
  // Three's fully metallic lobe supplies *only* reflected radiance in this
  // layer; actual dielectric reflectance is applied at composition below.
  material.metalness = 1;
  material.opacity = 0.082;
  material.transparent = true;
  material.depthWrite = false;
  material.side = THREE.FrontSide;
  material.customProgramCacheKey = () => "domik-thin-dielectric-pane-v1";
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <normal_fragment_begin>",
      `
        #include <normal_fragment_begin>
        float domikPaneCos = clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0);
        float domikPaneFacing = 1.0 - domikPaneCos;
        float domikPaneReflection = ${normalReflection.toFixed(7)} +
          ${(1 - normalReflection).toFixed(7)} * pow(domikPaneFacing, 5.0);
        // Sum the two uncoated interfaces; fade at grazing to account for
        // the missing true local reflections in this inexpensive fallback.
        diffuseColor.a = min(0.27, 2.0 * domikPaneReflection / (1.0 + domikPaneReflection));
      `,
    );
  };
}
