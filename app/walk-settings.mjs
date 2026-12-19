// Navigation is expressed in metres; the camera lens never scales the model.
export const WALK_EYE_HEIGHT = 1.57;
export const WALK_SPEED = 1.4;
export const WALK_QUICK_SPEED = 2.15;

// Three takes a vertical FOV. A horizontal field keeps room proportions
// consistent on landscape screens; the vertical limit avoids an ultra-wide
// lens in portrait. There is no breakpoint, movement zoom, roll or head bob.
export function walkVerticalFov(aspect, wide = false) {
  const horizontal = wide ? 90 : 76;
  const verticalLimit = wide ? 86 : 76;
  const radians = Math.PI / 180;
  const tangent = Math.min(
    Math.tan((verticalLimit * radians) / 2),
    Math.tan((horizontal * radians) / 2) / Math.max(0.01, aspect),
  );
  return (2 * Math.atan(tangent)) / radians;
}
