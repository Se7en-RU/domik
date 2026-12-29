import * as THREE from "three";
import { WALK_EYE_HEIGHT as EYE, WALK_SPEED, WALK_QUICK_SPEED } from "./walk-settings.mjs";

const RADIUS = 0.18;
const STEP_UP = 0.24;
const STEP_DOWN = 0.29;
const floors = new Set(["slab", "room", "stairs", "garage-step"]);
const blockers = new Set(["wall", "garage-gate", "stair-wall", "window", "rail", "flush-frame"]);
const keys = new Set([
  "KeyW",
  "KeyA",
  "KeyS",
  "KeyD",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "ShiftLeft",
  "ShiftRight",
]);
type Gesture = { look: boolean; x: number; y: number; startX: number; startY: number };
type Options = {
  camera: THREE.PerspectiveCamera;
  canvas: HTMLCanvasElement;
  root: THREE.Object3D;
  requestFrame?: () => void;
  doorBlocks?: (x: number, z: number, ground: number, radius: number) => boolean;
};

// Use the actual split wall meshes and surfaces, not room rectangles. Doorways
// therefore stay open, and the same staircase treads used by the drawings carry the camera.
export function createWalkthrough({ camera, canvas, root, doorBlocks, requestFrame }: Options) {
  let active = false;
  let previousTime = 0;
  let yaw = Math.PI;
  let pitch = 0;
  let ground = 0;
  let eye = EYE;
  let moveForward = 0;
  let moveSide = 0;
  let previousTouchAction = "";
  let previousCursor = "";
  const pressed = new Set<string>();
  const gestures = new Map<number, Gesture>();
  const walkable: THREE.Mesh[] = [];
  const collisionMeshes: THREE.Mesh[] = [];
  const boxes: THREE.Box3[] = [];
  const ray = new THREE.Raycaster();
  const down = new THREE.Vector3(0, -1, 0);
  const position = new THREE.Vector3();
  const look = new THREE.Euler(0, 0, 0, "YXZ");
  const hits: THREE.Intersection[] = [];

  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    if (floors.has(object.userData.kind)) walkable.push(object);
    if (
      blockers.has(object.userData.kind) ||
      (object.userData.kind === "bathroom-installation" &&
        object.userData.fixturePart === "service-chase")
    ) {
      collisionMeshes.push(object);
      boxes.push(new THREE.Box3());
    }
  });

  function refresh() {
    root.updateWorldMatrix(true, true);
    for (let i = 0; i < boxes.length; i++) boxes[i].setFromObject(collisionMeshes[i]);
  }

  function surface(x: number, z: number, top: number, reach: number, floor?: number) {
    position.set(x, top, z);
    ray.set(position, down);
    ray.far = reach;
    hits.length = 0;
    ray.intersectObjects(walkable, false, hits);
    for (const hit of hits) {
      // Only the top of a stair is support: its sloping underside may sit above
      // the lower flight and must never attract the player upwards.
      if (hit.object.userData.kind === "stairs") {
        const stair = hit.object;
        if (floor === 1 && stair.userData.flight !== "lower") continue;
        position.set(0, stair.userData.treadElevation, 0).applyMatrix4(stair.matrixWorld);
        if (Math.abs(hit.point.y - position.y) > 0.003) continue;
      } else {
        const normal = hit.face?.normal;
        if (normal && normal.y < 0.5) continue;
      }
      if (floor && hit.object.userData.floor !== floor) continue;
      return hit.point.y;
    }
  }

  function blocked(x: number, z: number, y: number) {
    return (
      doorBlocks?.(x, z, y, RADIUS) ||
      boxes.some((box, i) => {
        const mesh = collisionMeshes[i];
        if (mesh.userData.kind === "flush-frame" && !mesh.parent?.visible) return false;
        if (box.max.y <= y + 0.105 || box.min.y >= y + EYE + 0.07) return false;
        const dx = x - THREE.MathUtils.clamp(x, box.min.x, box.max.x);
        const dz = z - THREE.MathUtils.clamp(z, box.min.z, box.max.z);
        return dx * dx + dz * dz < RADIUS * RADIUS;
      })
    );
  }

  function place(x: number, z: number, floor: 1 | 2 = 1) {
    refresh();
    for (const radius of [0, 0.24, 0.5, 0.8]) {
      for (let n = 0; n < (radius ? 8 : 1); n++) {
        const a = (n * Math.PI) / 4;
        const px = x + radius * Math.cos(a),
          pz = z + radius * Math.sin(a);
        const y = surface(px, pz, 20, 30, floor);
        if (y === undefined || blocked(px, pz, y)) continue;
        ground = y;
        eye = y + EYE;
        camera.position.set(px, eye, pz);
        requestFrame?.();
        return true;
      }
    }
    return false;
  }

  function tryStep(x: number, z: number) {
    const y = surface(x, z, ground + STEP_UP, STEP_UP + STEP_DOWN);
    if (y === undefined || blocked(x, z, y)) return false;
    camera.position.x = x;
    camera.position.z = z;
    ground = y;
    return true;
  }

  function turn(dx: number, dy: number, sensitivity = 0.004) {
    yaw -= dx * sensitivity;
    pitch = THREE.MathUtils.clamp(pitch - dy * sensitivity, -1.42, 1.42);
    requestFrame?.();
  }
  const clear = () => {
    pressed.clear();
    gestures.clear();
    moveForward = moveSide = 0;
  };
  const isEditor = (target: EventTarget | null) =>
    Boolean(
      (target as HTMLElement | null)?.closest?.(
        "input,textarea,select,[contenteditable]:not([contenteditable=false]),[role=slider],[role=spinbutton],[role=combobox]",
      ),
    );
  function focusIn(event: FocusEvent) {
    // Drop held keys when the user enters the editor; native controls keep arrow keys.
    // Usually the Walk toggle itself retains focus, so an ordinary button does not
    // disable subsequent WASD input.
    if (isEditor(event.target) || (event.target as HTMLElement | null)?.closest?.("button"))
      clear();
  }
  function keydown(event: KeyboardEvent) {
    if (
      !active ||
      !keys.has(event.code) ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      isEditor(event.target)
    )
      return;
    pressed.add(event.code);
    requestFrame?.();
    if (!event.code.startsWith("Shift")) event.preventDefault();
  }
  function keyup(event: KeyboardEvent) {
    if (pressed.delete(event.code)) requestFrame?.();
  }
  function pointerdown(event: PointerEvent) {
    if (!active || event.button > 0) return;
    const rect = canvas.getBoundingClientRect();
    const isTouch = event.pointerType === "touch";
    const look = !isTouch || event.clientX > rect.left + rect.width * 0.48;
    gestures.set(event.pointerId, {
      look,
      x: event.clientX,
      y: event.clientY,
      startX: event.clientX,
      startY: event.clientY,
    });
    canvas.setPointerCapture(event.pointerId);
    if (!isTouch) canvas.style.cursor = "grabbing";
  }
  function pointermove(event: PointerEvent) {
    const g = gestures.get(event.pointerId);
    if (!active || !g) return;
    if (g.look)
      turn(event.clientX - g.x, event.clientY - g.y, event.pointerType === "touch" ? 0.006 : 0.004);
    g.x = event.clientX;
    g.y = event.clientY;
    if (!g.look) requestFrame?.();
  }
  function pointerup(event: PointerEvent) {
    if (gestures.delete(event.pointerId)) requestFrame?.();
    if (active && event.pointerType !== "touch") canvas.style.cursor = "grab";
  }
  window.addEventListener("keydown", keydown);
  window.addEventListener("keyup", keyup);
  window.addEventListener("blur", clear);
  document.addEventListener("visibilitychange", clear);
  document.addEventListener("focusin", focusIn);
  canvas.addEventListener("pointerdown", pointerdown);
  canvas.addEventListener("pointermove", pointermove);
  canvas.addEventListener("pointerup", pointerup);
  canvas.addEventListener("pointercancel", pointerup);
  canvas.addEventListener("lostpointercapture", pointerup);

  return {
    setActive(next: boolean) {
      if (active === next) return;
      active = next;
      clear();
      previousTime = 0;
      if (active) {
        previousTouchAction = canvas.style.touchAction;
        previousCursor = canvas.style.cursor;
        canvas.style.touchAction = "none";
        canvas.style.cursor = "grab";
        camera.up.set(0, 1, 0);
        yaw = Math.PI;
        pitch = 0;
        // Start on a safe interior surface using actual meshes. The hall is preferred;
        // remaining room meshes only supply fallbacks if their centre is walkable.
        refresh();
        const rooms = walkable.filter(
          (mesh) => mesh.userData.kind === "room" && mesh.userData.floor === 1,
        );
        rooms.sort(
          (a, b) =>
            Number(b.userData.roomId === "F1-HALL") - Number(a.userData.roomId === "F1-HALL"),
        );
        for (const room of rooms) {
          const center = new THREE.Box3().setFromObject(room).getCenter(new THREE.Vector3());
          if (place(center.x, center.z)) break;
        }
      } else {
        canvas.style.touchAction = previousTouchAction;
        canvas.style.cursor = previousCursor;
      }
    },
    place,
    player() {
      return {
        x: camera.position.x,
        z: camera.position.z,
        ground,
        radius: RADIUS,
        height: EYE + 0.07,
      };
    },
    lookToward(x: number, y: number, z: number) {
      const dx = x - camera.position.x;
      const dz = z - camera.position.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.001) return;
      yaw = Math.atan2(-dx, -dz);
      pitch = THREE.MathUtils.clamp(Math.atan2(y - camera.position.y, d), -1.42, 1.42);
      requestFrame?.();
    },
    setMove(forward: number, strafe: number) {
      moveForward = THREE.MathUtils.clamp(forward, -1, 1);
      moveSide = THREE.MathUtils.clamp(strafe, -1, 1);
      requestFrame?.();
    },
    update(now = performance.now()) {
      if (!active) return;
      const dt = previousTime ? Math.min((now - previousTime) / 1000, 0.06) : 0;
      previousTime = now;
      const key = (...codes: string[]) => (codes.some((code) => pressed.has(code)) ? 1 : 0);
      let forward = moveForward + key("KeyW", "ArrowUp") - key("KeyS", "ArrowDown");
      let strafe = moveSide + key("KeyD", "ArrowRight") - key("KeyA", "ArrowLeft");
      for (const g of gestures.values()) {
        if (g.look) continue;
        forward -= THREE.MathUtils.clamp((g.y - g.startY) / 48, -1, 1);
        strafe += THREE.MathUtils.clamp((g.x - g.startX) / 48, -1, 1);
        break;
      }
      const mag = Math.max(1, Math.hypot(forward, strafe));
      const distance = dt * (key("ShiftLeft", "ShiftRight") ? WALK_QUICK_SPEED : WALK_SPEED);
      const dx = ((-Math.sin(yaw) * forward + Math.cos(yaw) * strafe) * distance) / mag;
      const dz = ((-Math.cos(yaw) * forward - Math.sin(yaw) * strafe) * distance) / mag;
      if (dx || dz) {
        const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.045));
        for (let i = 0; i < steps; i++) {
          const x = camera.position.x,
            z = camera.position.z;
          if (!tryStep(x + dx / steps, z + dz / steps)) {
            if (dx) tryStep(x + dx / steps, z);
            if (dz) tryStep(camera.position.x, z + dz / steps);
          }
        }
      }
      const gap = ground + EYE - eye;
      eye = Math.abs(gap) < 0.00001 ? ground + EYE : eye + gap * (1 - Math.exp(-dt * 16));
      camera.position.y = eye;
      look.set(pitch, yaw, 0);
      camera.quaternion.setFromEuler(look);
      if (forward || strafe || eye !== ground + EYE) requestFrame?.();
      else if (requestFrame) previousTime = 0;
    },
    dispose() {
      if (active) {
        canvas.style.touchAction = previousTouchAction;
        canvas.style.cursor = previousCursor;
      }
      active = false;
      clear();
      window.removeEventListener("keydown", keydown);
      window.removeEventListener("keyup", keyup);
      window.removeEventListener("blur", clear);
      document.removeEventListener("visibilitychange", clear);
      document.removeEventListener("focusin", focusIn);
      canvas.removeEventListener("pointerdown", pointerdown);
      canvas.removeEventListener("pointermove", pointermove);
      canvas.removeEventListener("pointerup", pointerup);
      canvas.removeEventListener("pointercancel", pointerup);
      canvas.removeEventListener("lostpointercapture", pointerup);
    },
  };
}
