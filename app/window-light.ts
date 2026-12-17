import * as THREE from "three";
import { RectAreaLightUniformsLib } from "three/addons/lights/RectAreaLightUniformsLib.js";

export type WindowEmitter = {
  x: number;
  z: number;
  y: number;
  floorY: number;
  nx: number;
  nz: number;
  width: number;
  height: number;
};

let uniformsReady = false;

/** Approximate indirect daylight using the actual size and direction of each aperture.
 *  WebGL rect lights do not cast shadows; the existing daylight sun keeps that job. */
export function createWindowLighting(
  scene: THREE.Scene,
  byRoom: ReadonlyMap<string, readonly WindowEmitter[]>,
  sunDirection: THREE.Vector3,
) {
  if (!uniformsReady) {
    RectAreaLightUniformsLib.init();
    uniformsReady = true;
  }
  const group = new THREE.Group();
  group.name = "Measured window daylight";
  group.visible = false;
  const windows = [0, 1].map(() => new THREE.RectAreaLight(0xf6f5f0, 0));
  const bounce = new THREE.RectAreaLight(0xffe6ce, 0, 2.2, 1.8);
  bounce.up.set(0, 0, 1);
  group.add(...windows, bounce);
  scene.add(group);

  function setRoom(id: string) {
    group.visible = id !== "";
    const emitters = byRoom.get(id) ?? [];
    const shared = emitters.length > 1 ? 0.85 : 1;
    for (let i = 0; i < windows.length; i++) {
      const emitter = emitters[i];
      const light = windows[i];
      if (!emitter) {
        light.intensity = 0;
        continue;
      }
      const { x, y, z, nx, nz, width, height } = emitter;
      const direct = Math.max(0, -nx * sunDirection.x - nz * sunDirection.z);
      light.color.setHex(0xf5f6ff).lerp(new THREE.Color(0xffedd7), 0.24 + direct * 0.34);
      // True geometric area drives received energy rather than multiplying
      // brightness by pane size a second time.
      light.intensity = (1.43 + 0.53 * direct) * shared;
      light.width = width * 0.94;
      light.height = height * 0.94;
      light.position.set(x, y, z);
      light.lookAt(x + nx, y, z + nz);
    }

    const aperture = emitters[0];
    if (aperture) {
      const { x, z, nx, nz, floorY, width } = aperture;
      bounce.position.set(x + nx * 0.92, floorY + 0.025, z + nz * 0.92);
      bounce.lookAt(bounce.position.x, floorY + 1, bounce.position.z);
      bounce.width = Math.min(2.4, width * 1.15);
      bounce.intensity = Math.min(0.48, 0.22 + aperture.width * aperture.height * 0.055);
    } else {
      bounce.intensity = 0;
    }
  }
  return {
    setRoom,
    dispose: () => group.removeFromParent(),
  };
}
