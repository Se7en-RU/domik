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

/** Aperture and floor bounce stay fixed while the camera moves. */
export function createWindowLighting(
  scene: THREE.Scene,
  byRoom: ReadonlyMap<string, readonly WindowEmitter[]>,
  sunDirection: THREE.Vector3,
  full: boolean,
) {
  if (!uniformsReady) {
    RectAreaLightUniformsLib.init();
    uniformsReady = true;
  }
  const group = new THREE.Group();
  group.name = "Measured window daylight";
  group.visible = false;
  const windows = [0, 1].map(() => new THREE.RectAreaLight(0xf6f5f0, 0));
  const bounce = new THREE.RectAreaLight(0xffdfbb, 0, 2.2, 1.8);
  bounce.up.set(0, 0, 1);
  group.add(...windows, bounce);
  // One directional component for the largest opening. Three reuses the shadow
  // map until the room or the set of occluders changes (see page.tsx).
  const key = new THREE.SpotLight(0xf5f7ff, 0, 9, 1.27, 0.78, 1.75);
  key.castShadow = full;
  key.shadow.mapSize.setScalar(1024);
  key.shadow.camera.near = 0.07;
  key.shadow.bias = -0.00038;
  key.shadow.normalBias = 0.025;
  if (full) group.add(key, key.target);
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
      light.intensity = ((full ? 2.2 : 3.6) + 0.85 * direct) * shared;
      light.width = width * 0.94;
      light.height = height * 0.94;
      light.position.set(x, y, z);
      light.lookAt(x + nx, y, z + nz);
    }

    const aperture = emitters[0];
    key.visible = !!aperture;
    if (aperture) {
      const { x, z, nx, nz, floorY, width } = aperture;
      key.position.set(x, aperture.y + aperture.height * 0.21, z);
      key.target.position.set(x + nx * 3, floorY + 0.83, z + nz * 3);
      key.intensity = Math.min(width * aperture.height, 5) * 1.96;
      bounce.position.set(x + nx * 0.92, floorY + 0.025, z + nz * 0.92);
      bounce.lookAt(bounce.position.x, floorY + 1, bounce.position.z);
      bounce.width = Math.min(2.4, width * 1.15);
      bounce.intensity = Math.min(1.05, 0.35 + width * aperture.height * 0.14);
    } else {
      key.intensity = bounce.intensity = 0;
    }
  }
  return {
    setRoom,
    dispose() {
      key.dispose();
      group.removeFromParent();
    },
  };
}
