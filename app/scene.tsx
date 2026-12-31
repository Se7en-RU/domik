import React, { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { fitRadiators, prepareHouseFinishes } from "./house-finishes";
import { buildHouse, polygonArea } from "../lib/model.mjs";
import originalSpec from "../lib/house.json";
import { createFlushDoors } from "./flush-doors";
import { installCurtainPockets } from "./curtain-pockets";
import { addGarageSteps } from "./garage-steps";
import { createWalkthrough } from "./walkthrough";
import {
  applyStairWallWash,
  createStairFinish,
  finishStairInterfloorWall,
  finishStairSlabReveal,
} from "./stair-finish";
import { walkVerticalFov } from "./walk-settings.mjs";
import { createUpperEnvelope } from "./upper-envelope.mjs";
import { createInteriorScene } from "./interior-scene";
import { detailLivingKitchenFurniture } from "./furniture-detail";
import { stairChandelier } from "./stair-chandelier";
import { bathroomDetails } from "./bathroom-details";
import { bathDesign, fitUpstairsBath } from "./bathroom-fitout";
import { installWallHungToilets } from "./bathroom-fixtures";
import { addBaseboards } from "./baseboards";
import { createDaylight } from "./daylight";
import { createWindowLighting, type WindowEmitter } from "./window-light";
import { batchStaticParts } from "./static-parts";
import { createAmbientOcclusion } from "./ambient-occlusion";
import { configureHouseMaterial } from "./realistic-materials";
import { createOutdoorGround } from "./outdoor";
import { createBedroomFurniture, wovenFabric, nightstandOak } from "./bedroom-furniture";
import { createReferenceSurfaces } from "./bedroom-surfaces";
import { createBedroomDetails } from "./bedroom-details";
import { applyKitchenReference } from "./kitchen-reference";
import {
  createOfficeReference,
  createOfficeWalls,
  officeDesign,
  finishOfficeRadiator,
} from "./office-reference";
import { createGarageReference, createGarageWallFinish, GARAGE_GRAPHITE } from "./garage-reference";
import {
  addAsBuiltElectrical,
  batchElectrical,
  electricalLayerVisible,
} from "./as-built-electrical.mjs";
import { applyAsBuiltWindows } from "./as-built-windows.mjs";
import { createAsBuiltBoiler } from "./as-built-boiler.mjs";

import { capture } from "./photo";
import { lit, times, type Lighting } from "./sun";
import { OFFICE_GRAY, type InteriorDesign } from "./interior-design";
import { pointInPolygon } from "../lib/dimensions.mjs";
import { roomFloorOffset, roomHeight } from "../lib/layout.mjs";
import {
  type Floor,
  type View,
  type BedroomShot,
  BEDROOM,
  referenceViews,
  type ReferenceView,
  isReferenceView,
  type SceneAPI,
  ru,
} from "./viewer";
import { wallLength, wallPoint, wallSet } from "./wall-layout";
export const Scene = React.memo(function Scene({
  spec,
  design,
  deepShadows,
  wideWalk,
  floor,
  view,
  split,
  ceilings,
  furniture,
  curtains,
  lighting,
  equipment,
  electrical,
  cut,
  labels,
  landscape,
  windows,
  showDoors,
  selected,
  onSelect,
  onReady,
  onMeasure,
  onError,
}: {
  spec: typeof originalSpec;
  design: InteriorDesign;
  deepShadows: boolean;
  wideWalk: boolean;
  floor: Floor;
  view: View;
  split: boolean;
  ceilings: boolean;
  furniture: boolean;
  curtains: boolean;
  lighting: Lighting;
  equipment: boolean;
  electrical: boolean;
  cut: boolean;
  labels: boolean;
  landscape: boolean;
  windows: boolean;
  showDoors: boolean;
  selected: string;
  onSelect: (id: string) => void;
  onReady: (api: SceneAPI | null) => void;
  onMeasure: (v: string) => void;
  onError: (s: string) => void;
}) {
  const host = useRef<HTMLDivElement>(null),
    state = useRef<{
      home: () => void;
      resetMeasurement: () => void;
      requestFrame: () => void;
    } | null>(null);
  const props = {
    design,
    deepShadows,
    wideWalk,
    floor,
    view,
    split,
    ceilings,
    furniture,
    curtains,
    lighting,
    equipment,
    electrical,
    cut,
    labels,
    landscape,
    windows,
    showDoors,
    selected,
    onSelect,
    onMeasure,
  };
  const latest = useRef(props);
  React.useLayoutEffect(() => {
    latest.current = props;
    state.current?.requestFrame();
  });
  useEffect(() => {
    const el = host.current!;
    let frame = 0,
      live = true;
    // At most one outstanding frame, including when several inputs arrive
    // between paints. Motion schedules its own continuation until settled.
    function requestFrame() {
      if (!live || frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        renderFrame();
      });
    }
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
      });
    } catch {
      el.classList.add("ready");
      onError(
        "Для 3D нужен WebGL. Включите аппаратное ускорение или откройте просмотрщик в другом браузере.",
      );
      return () => el.classList.remove("ready");
    }
    // A software rasterizer can report many CPU cores and full WebGL support.
    // Choose once, before creating any lighting resources or warming programs.
    const gl = renderer.getContext();
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const softwareRenderer =
      info &&
      /swiftshader|llvmpipe|softpipe|microsoft basic render driver/i.test(
        gl.getParameter(info.UNMASKED_RENDERER_WEBGL),
      );
    const fullLighting =
      !softwareRenderer &&
      matchMedia("(pointer: fine)").matches &&
      (navigator.hardwareConcurrency || 8) > 4 &&
      renderer.capabilities.maxTextures >= 16 &&
      renderer.extensions.has("EXT_color_buffer_float");
    renderer.setPixelRatio(Math.min(devicePixelRatio, fullLighting ? 2 : 1.5));
    renderer.setClearColor(0xe9eef2);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.localClippingEnabled = true;
    el.appendChild(renderer.domElement);
    renderer.domElement.tabIndex = 0;
    renderer.domElement.setAttribute("aria-label", "3D-вид дома");
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, 1, 0.05, 150);
    let shading: ReturnType<typeof createAmbientOcclusion>;
    try {
      shading = createAmbientOcclusion(renderer, scene, camera, fullLighting);
    } catch (error) {
      console.warn("Ambient occlusion not available", error);
      shading = null;
    }
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.09;
    controls.maxPolarAngle = Math.PI * 0.495;
    controls.minDistance = 2;
    controls.maxDistance = 110;
    controls.screenSpacePanning = true;
    controls.addEventListener("change", requestFrame);
    const viewerSpec = bathDesign(officeDesign(spec));
    // Temporarily omit the wardrobe in the viewer only, preserving the source model.
    viewerSpec.furniture.items = viewerSpec.furniture.items.filter(
      (item) => item.id !== "F2-FUR-GUEST-WARDROBE",
    );
    const { root, floors, materials } = buildHouse(viewerSpec);
    batchElectrical(floors, addAsBuiltElectrical(viewerSpec, floors));
    scene.add(root);
    const modelBounds = new THREE.Box3().setFromObject(root);
    // Keep the millimetre-thick finishes in separate depth samples even
    // when the entire house is framed on a narrow phone. Leave clearance
    // for the exploded floor, open doors and movable furnishings.
    const overviewBounds = new THREE.Box3();
    const viewBounds = new THREE.Box3();
    const draw = () => {
      const { view, deepShadows, landscape } = latest.current;
      const near =
        view === "orbit"
          ? THREE.MathUtils.clamp(overviewBounds.distanceToPoint(camera.position) * 0.1, 0.05, 3)
          : 0.05;
      if (camera.near !== near) {
        camera.near = near;
        camera.updateProjectionMatrix();
      }
      details.update(view === "walk" && latest.current.furniture);
      if (shading && deepShadows) {
        camera.updateMatrixWorld();
        // The studio's shadow catcher doesn't write depth. The outdoor
        // terrain may be closer than the building, so never cull AO there.
        const closest =
          view === "orbit" && !landscape
            ? -viewBounds.copy(overviewBounds).applyMatrix4(camera.matrixWorldInverse).max.z
            : 0;
        shading.render(view === "walk", closest);
      } else renderer.render(scene, camera);
    };
    const modelCenter = modelBounds.getCenter(new THREE.Vector3());
    const daylight = createDaylight(
      scene,
      renderer,
      modelBounds,
      fullLighting ? "high" : "balanced",
    );
    const horizonFog = new THREE.Fog(0xc3d0da, 35, 91);
    const lawn = createOutdoorGround(modelBounds, { dense: fullLighting });
    scene.add(lawn);
    const backdrop = new THREE.Color(0xe4e9e6);
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(200, 200),
      new THREE.ShadowMaterial({ color: 0x203833, opacity: 0.19, depthWrite: false }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(modelCenter.x, modelBounds.min.y - 0.03, modelCenter.z);
    ground.receiveShadow = true;
    scene.add(ground);
    const labelNodes = spec.rooms
      .map((r) => {
        const div = document.createElement("button");
        div.type = "button";
        div.className = "room-label";
        div.textContent = r.name.replace(/ · [12] этаж$/, "");
        const area = polygonArea(r.polygon);
        div.title = `${r.name} · ${ru(area)} м²`;
        div.setAttribute("aria-label", `Выбрать помещение ${r.name}`);
        div.onclick = () => latest.current.onSelect(r.id);
        el.appendChild(div);
        return { r, div, area, w: 0, h: 0 };
      })
      .sort((a, b) => b.area - a.area);
    const ray = new THREE.Raycaster(),
      pointer = new THREE.Vector2();
    const rooms = prepareHouseFinishes(root, spec);
    finishStairSlabReveal(root, spec);
    finishStairInterfloorWall(root, spec);
    applyStairWallWash(root, spec);
    detailLivingKitchenFurniture(root);
    installWallHungToilets(root, spec);
    const chandelier = stairChandelier(spec);
    floors[2].add(chandelier.fixture);
    const details = bathroomDetails(root, floors, spec, camera);
    const bath = fitUpstairsBath(floors[2], spec);
    const kitchenLights = applyKitchenReference(root, spec);
    applyAsBuiltWindows(root, spec);
    floors[1].add(createAsBuiltBoiler(spec));
    finishOfficeRadiator(root);
    const poster = new THREE.TextureLoader().load("./office-poster.webp", requestFrame);
    poster.colorSpace = THREE.SRGBColorSpace;
    poster.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const office = createOfficeReference(spec, poster);
    const garage = createGarageReference(spec, root);
    fitRadiators(root, spec);
    const garageWallsFinish = createGarageWallFinish(spec);
    floors[1].add(garageWallsFinish, garage.gate);
    garage.furniture.traverse((object) => {
      if (object instanceof THREE.Mesh)
        object.userData = { floor: 1, roomId: spec.garage.roomId, kind: "reference-decoration" };
    });
    garage.fixtures.traverse((object) => {
      if (object instanceof THREE.Mesh)
        object.userData = { floor: 1, roomId: spec.garage.roomId, kind: "garage-fixture" };
    });
    const garageLights = garage.fixtures.children.filter((object) => object instanceof THREE.Light);
    floors[1].add(
      office.furniture,
      office.finishes,
      office.lights,
      garage.furniture,
      garage.fixtures,
    );
    const doors = createFlushDoors(spec, floors);
    addBaseboards(spec, floors);
    root.traverse((mesh) => {
      if (mesh instanceof THREE.Mesh && mesh.name.startsWith("DoorWallInfill:"))
        configureHouseMaterial(mesh, undefined, "plaster");
    });
    const stairFinish = createStairFinish(spec);
    floors[1].add(stairFinish.march);
    floors[2].add(stairFinish.deck);
    addGarageSteps(spec, floors[1]);
    const walk = createWalkthrough({
      requestFrame,
      camera,
      canvas: renderer.domElement,
      root,
      doorBlocks: doors.blocks,
    });
    const doorAction = document.createElement("button");
    doorAction.className = "door-action";
    doorAction.type = "button";
    doorAction.hidden = true;
    el.appendChild(doorAction);
    let lastDoorTime = 0,
      lastDoorShadow = 0,
      doorShadowPending = false;
    function doorAt(x: number, y: number) {
      if (latest.current.view !== "walk" || !latest.current.showDoors) return;
      return doors.target(camera, x, y);
    }
    function operateDoor(x = 0, y = 0) {
      const id = doorAt(x, y);
      if (id) {
        doors.toggle(id);
        needsDraw = true;
        requestFrame();
        return true;
      }
      return false;
    }
    doorAction.onclick = () => operateDoor();
    const doorKey = (event: KeyboardEvent) => {
      if (
        event.code !== "KeyE" ||
        event.repeat ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey ||
        (event.target instanceof HTMLElement &&
          event.target.closest("input,textarea,select,[contenteditable=true]"))
      )
        return;
      if (operateDoor()) event.preventDefault();
    };
    window.addEventListener("keydown", doorKey);
    const upperEnvelope = createUpperEnvelope(spec, floors[2]);
    upperEnvelope.traverse((object) => {
      if (object instanceof THREE.Mesh) configureHouseMaterial(object, undefined, "plaster");
    });
    floors[2].add(upperEnvelope);
    const linen = wovenFabric(false);
    const curtainLights = installCurtainPockets(spec, floors, linen.map);
    const interior = createInteriorScene(root, floors, spec);
    const officeWalls = createOfficeWalls(spec);
    floors[1].add(...officeWalls.walls);
    const referenceSurfaces = createReferenceSurfaces(root, spec);
    const grain = nightstandOak();
    const bedroomFurniture = createBedroomFurniture(spec, linen, grain);
    const bedroomDetails = createBedroomDetails(spec, linen, grain);
    floors[2].add(bedroomFurniture, bedroomDetails.group, bedroomDetails.lights);
    batchStaticParts(root);
    // Emitters are positioned from measured openings, never from the camera.
    const levelTwo = spec.parameters.groundHeight + spec.parameters.slabThickness;
    const windowByRoom = new Map<string, WindowEmitter[]>();
    const lightWalls = wallSet(spec);
    for (const wall of lightWalls) {
      const len = wallLength(wall);
      if (len <= 0.0001) continue;
      const ux = (wall.b[0] - wall.a[0]) / len,
        uz = (wall.b[1] - wall.a[1]) / len;
      for (const opening of wall.openings ?? []) {
        if (opening.kind !== "window") continue;
        const [x, z] = wallPoint(wall, opening.start + opening.width / 2);
        for (const sign of [-1, 1]) {
          const nx = -uz * sign,
            nz = ux * sign;
          const inset = wall.t / 2 + 0.12;
          const point: [number, number] = [x + nx * inset, z + nz * inset];
          const room = spec.rooms.find(
            (r) => r.floor === wall.floor && pointInPolygon(point, r.polygon),
          );
          if (!room) continue;
          const storyY = room.floor === 2 ? levelTwo : 0;
          const floorY = storyY + roomFloorOffset(room, spec);
          const windows = windowByRoom.get(room.id) ?? [];
          windows.push({
            floor: room.floor,
            x: point[0],
            z: point[1],
            y: storyY + opening.sill + opening.height * 0.5,
            floorY,
            ceilingY: floorY + roomHeight(room, spec),
            nx,
            nz,
            width: opening.width,
            height: opening.height,
          });
          windows.sort((a, b) => b.width * b.height - a.width * a.height);
          windowByRoom.set(room.id, windows);
        }
      }
    }
    const windowLighting = createWindowLighting(
      scene,
      windowByRoom,
      modelBounds,
      fullLighting,
      daylight.direction,
      lightWalls,
      spec.rooms,
      levelTwo,
    );
    let queuedBedroomShot: BedroomShot | undefined;
    let queuedReferenceShot: ReferenceView | undefined;
    let shownDesign: InteriorDesign | undefined;
    let walking = false;
    let visibleMeshes: THREE.Mesh[] = [];
    let lastVisibility: typeof latest.current | undefined;
    let needsAppearance = true;
    const labelPoint = new THREE.Vector3();
    const upperSlab = root.getObjectByName("F2-SLAB");
    const labelRay = new THREE.Raycaster();
    const labelDirection = new THREE.Vector3();
    const lastCameraPosition = new THREE.Vector3(Infinity, Infinity, Infinity);
    const lastCameraRotation = new THREE.Quaternion();
    let needsDraw = true;
    const lowerCut = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0);
    const upperCut = lowerCut.clone();
    const lowerPlanes = [lowerCut],
      upperPlanes = [upperCut];
    const noPlanes: THREE.Plane[] = [];
    let measureFloor: number | null = null;
    let measureMode = false,
      points: THREE.Vector3[] = [],
      measureGroup = new THREE.Group();
    scene.add(measureGroup);
    let down = [0, 0];
    const resetMeasurement = () => {
      measureMode = false;
      measureFloor = null;
      points = [];
      el.style.cursor = "grab";
      measureGroup.traverse((o: any) => {
        o.geometry?.dispose();
        o.material?.dispose();
      });
      measureGroup.clear();
      needsDraw = true;
      requestFrame();
      latest.current.onMeasure("");
    };
    const pick = (event: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.set(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        (-(event.clientY - rect.top) / rect.height) * 2 + 1,
      );
      ray.setFromCamera(pointer, camera);
      return ray.intersectObjects(rooms).find((h) => {
        let par: any = h.object;
        while (par) {
          if (!par.visible) return false;
          par = par.parent;
        }
        return true;
      });
    };
    let tap: number | null = null;
    const pointerDown = (e: PointerEvent) => {
      down = [e.clientX, e.clientY];
      tap = e.isPrimary && e.button === 0 ? e.pointerId : null;
    };
    const cancelDoorTap = () => {
      tap = null;
    };
    const trackDoorTap = (e: PointerEvent) => {
      if (tap === e.pointerId && Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5)
        cancelDoorTap();
    };
    const pointerUp = (e: PointerEvent) => {
      const tapped = tap === e.pointerId;
      tap = null;
      if (latest.current.view === "walk") {
        if (tapped && e.button === 0 && Math.hypot(e.clientX - down[0], e.clientY - down[1]) <= 5) {
          const rect = renderer.domElement.getBoundingClientRect();
          operateDoor(
            ((e.clientX - rect.left) * 2) / rect.width - 1,
            1 - ((e.clientY - rect.top) * 2) / rect.height,
          );
        }
        return;
      }
      if (e.button !== 0 || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
      const hit = pick(e);
      if (!hit) return;
      if (!measureMode) {
        latest.current.onSelect(hit.object.userData.roomId);
        return;
      }
      if (points.length === 2) resetMeasurement();
      if (measureFloor !== null && hit.object.userData.floor !== measureFloor) {
        latest.current.onMeasure("Вторая точка должна быть на том же этаже");
        return;
      }
      measureFloor = hit.object.userData.floor;
      measureMode = true;
      points.push(hit.point.clone().add(new THREE.Vector3(0, 0.055, 0)));
      const dot = new THREE.Mesh(
        new THREE.SphereGeometry(0.065, 12, 8),
        new THREE.MeshBasicMaterial({ color: 0x0c749d, depthTest: false }),
      );
      dot.position.copy(points.at(-1)!);
      dot.renderOrder = 20;
      measureGroup.add(dot);
      needsDraw = true;
      requestFrame();
      if (points.length === 2) {
        const line = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(points),
          new THREE.LineBasicMaterial({ color: 0x0c749d, depthTest: false }),
        );
        line.renderOrder = 20;
        measureGroup.add(line);
        latest.current.onMeasure(ru(points[0].distanceTo(points[1]), 3) + " м");
        measureMode = false;
        el.style.cursor = "grab";
      } else latest.current.onMeasure("Укажите вторую точку на полу");
    };
    renderer.domElement.addEventListener("pointermove", trackDoorTap);
    renderer.domElement.addEventListener("pointercancel", cancelDoorTap);
    renderer.domElement.addEventListener("pointerdown", pointerDown);
    renderer.domElement.addEventListener("pointerup", pointerUp);
    const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
    const fromPosition = new THREE.Vector3(),
      fromTarget = new THREE.Vector3();
    const transitionDuration = 420;
    let transitionStart = 0;
    let framedRooms: typeof spec.rooms | null = null;
    let desiredPos: THREE.Vector3 | null = null,
      desiredTarget: THREE.Vector3 | null = null;
    // A manual gesture takes over from floor changes, room focus and Home.
    const stopCameraTransition = () => {
      desiredPos = null;
      desiredTarget = null;
    };
    const takeControl = () => {
      framedRooms = null;
      stopCameraTransition();
    };
    controls.addEventListener("start", takeControl);
    const frameRooms = (list: typeof spec.rooms) => {
      const corners: THREE.Vector3[] = [];
      const pad = spec.parameters.outerWallThickness;
      for (const r of list) {
        const base =
          (r.floor === 2
            ? spec.parameters.groundHeight +
              spec.parameters.slabThickness +
              (latest.current.floor === "all" && latest.current.split ? 4.8 : 0)
            : 0) + roomFloorOffset(r, spec);
        const top = base + roomHeight(r, spec);
        for (const [x, z] of r.polygon)
          for (const dx of [-pad, pad])
            for (const dz of [-pad, pad]) {
              corners.push(
                new THREE.Vector3(x + dx, base, z + dz),
                new THREE.Vector3(x + dx, top, z + dz),
              );
            }
      }
      if (!corners.length) return;
      const mode = latest.current.view;
      const direction = (
        mode === "front"
          ? new THREE.Vector3(0, 0.12, 1)
          : camera.aspect < 0.9
            ? new THREE.Vector3(2, 38, 12)
            : new THREE.Vector3(-16, 29, 17)
      ).normalize();
      const right = new THREE.Vector3().crossVectors(camera.up, direction).normalize();
      const up = new THREE.Vector3().crossVectors(direction, right).normalize();
      const center = new THREE.Box3().setFromPoints(corners).getCenter(new THREE.Vector3());
      const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)),
        tanH = tanV * camera.aspect;
      const verticalPadding = matchMedia("(max-width: 760px) and (min-height: 541px)").matches
        ? Math.max(1.23, height / Math.max(height - 220, 200))
        : 1.23;
      let distance = 3;
      // Fit the L-shaped footprint, including the garage, instead of
      // reserving space for the absent corner of a rectangular box.
      for (const point of corners) {
        point.sub(center);
        distance = Math.max(
          distance,
          (Math.abs(point.dot(right)) * 1.16) / tanH + point.dot(direction),
          (Math.abs(point.dot(up)) * verticalPadding) / tanV + point.dot(direction),
        );
      }
      desiredTarget = center;
      desiredPos = center.clone().addScaledVector(direction, distance);
      framedRooms = list;
      fromPosition.copy(camera.position);
      fromTarget.copy(controls.target);
      transitionStart = performance.now();
      requestFrame();
    };
    const placeOnFloor = (level: Floor) => {
      const room = spec.rooms.find((r) => r.id === (level === "2" ? "F2-HALL" : "F1-HALL"));
      if (room) walk.place(room.label[0], room.label[1], room.floor === 2 ? 2 : 1);
    };
    const bedroomShot = (shot: BedroomShot) => {
      const room = spec.rooms.find((r) => r.id === BEDROOM);
      if (!room) return;
      // Use locations inside the measured bedroom; do not rebuild geometry from the references.
      const [x, z] = shot === "bed" ? [5.66, 2.05] : [8.44, 3.64];
      const y = floors[2].position.y;
      if (walk.place(x, z, 2)) {
        if (shot === "bed") walk.lookToward(8.35, y + 1.19, 2.03);
        else walk.lookToward(5.43, y + 1.37, 1.93);
      }
    };
    const home = () => {
      if (latest.current.view === "walk") {
        if (walking) placeOnFloor(latest.current.floor);
        return;
      }
      const list = spec.rooms.filter(
        (r) => latest.current.floor === "all" || r.floor === Number(latest.current.floor),
      );
      frameRooms(list);
    };
    const focus = (id: string) => {
      const room = spec.rooms.find((r) => r.id === id);
      if (!room) return;
      if (latest.current.view === "walk") {
        if (!walking) return;
        if (isReferenceView(id)) {
          const { from, toward } = referenceViews[id];
          if (walk.place(from[0], from[1], 1)) {
            walk.lookToward(toward[0], toward[1], toward[2]);
            return;
          }
        }
        const isUpper = room.floor === 2;
        if (room.id === "F2-STAIR") {
          placeOnFloor("2");
          return;
        }
        // Look across the room from an interior vantage point.
        if (room.id !== BEDROOM && !room.id.endsWith("STAIR")) {
          const [cx, cz] = room.label;
          const corners = room.polygon
            .map(([x, z]) => [cx + (x - cx) * 0.63, cz + (z - cz) * 0.63] as [number, number])
            .filter((point) => pointInPolygon(point, room.polygon))
            .sort(
              ([ax, az], [bx, bz]) => Math.hypot(bx - cx, bz - cz) - Math.hypot(ax - cx, az - cz),
            );
          for (const [x, z] of corners) {
            if (walk.place(x, z, isUpper ? 2 : 1)) {
              walk.lookToward(cx, camera.position.y - 0.37, cz);
              return;
            }
          }
        }
        if (!walk.place(room.label[0], room.label[1], isUpper ? 2 : 1))
          placeOnFloor(isUpper ? "2" : "1");
      } else frameRooms([room]);
    };
    state.current = { home, resetMeasurement, requestFrame };
    let shooting = false;
    const api: SceneAPI = {
      canTrace:
        !softwareRenderer &&
        renderer.extensions.has("EXT_color_buffer_float") &&
        renderer.capabilities.maxTextures >= 16,
      capture: async (...args) => {
        if (shooting) throw Error("busy");
        shooting = true;
        try {
          const s = latest.current;
          const lamps = spec.rooms
            .filter(
              (r) =>
                (s.view === "walk" || s.floor === "all" || String(r.floor) === s.floor) &&
                lit(s.lighting, r.id),
            )
            .map((r) => {
              const lamp = new THREE.RectAreaLight(
                0xffdaae,
                times[s.lighting.time].fill > 0.65 ? 3 : 12,
                0.65,
                0.65,
              );
              lamp.position.set(
                r.label[0],
                floors[r.floor as 1 | 2].position.y +
                  roomFloorOffset(r, spec) +
                  roomHeight(r, spec) -
                  0.12,
                r.label[1],
              );
              lamp.rotation.x = -Math.PI / 2;
              return lamp;
            });
          await capture(
            {
              renderer,
              scene,
              camera,
              lamps,
              indoor: s.view === "walk",
              time: s.lighting.time,
              sun: daylight.direction,
            },
            (w, h) => shading?.resize(w, h),
            draw,
            ...args,
          );
        } finally {
          shooting = false;
          resize();
          needsDraw = true;
          requestFrame();
        }
      },
      home,
      focus,
      floor: (level: Floor) => {
        if (walking) placeOnFloor(level);
      },
      bedroomShot: (shot: BedroomShot) => {
        queuedBedroomShot = shot;
        requestFrame();
      },
      referenceShot: (id: ReferenceView) => {
        queuedReferenceShot = id;
        requestFrame();
      },
      preview: (canvas, ev) => {
        if (shooting) return;
        const original = renderer.toneMappingExposure;
        try {
          // A viewport resize can leave the drawing buffer empty until the next frame.
          renderer.toneMappingExposure = original * 2 ** ev;
          draw();
          const source = renderer.domElement;
          canvas.width = source.width;
          canvas.height = source.height;
          canvas.getContext("2d", { alpha: false })?.drawImage(source, 0, 0);
        } finally {
          renderer.toneMappingExposure = original;
          if (ev !== 0) draw();
        }
      },
      measure: () => {
        resetMeasurement();
        measureMode = true;
        el.style.cursor = "crosshair";
        latest.current.onMeasure("Укажите первую точку на полу");
      },
      clearMeasure: resetMeasurement,
    };
    let width = 0,
      height = 0;
    const resize = () => {
      if (shooting) return;
      const w = el.clientWidth,
        h = el.clientHeight;
      if (!w || !h || (width === w && height === h)) return;
      const initial = !width;
      width = w;
      height = h;
      // Read sizes together. Moving labels later only changes transforms.
      for (const label of labelNodes) {
        label.w = label.div.offsetWidth;
        label.h = label.div.offsetHeight;
      }
      renderer.setSize(w, h);
      shading?.resize(w, h);
      needsDraw = true;
      camera.aspect = w / h;
      if (latest.current.view === "walk")
        camera.fov = walkVerticalFov(camera.aspect, latest.current.wideWalk);
      camera.updateProjectionMatrix();
      // Refit on rotation only while the camera is still automatically framed.
      // A manual gesture owns its position across subsequent resizes.
      if (latest.current.view !== "walk" && (initial || framedRooms)) {
        if (framedRooms) frameRooms(framedRooms);
        else home();
        if (desiredPos && desiredTarget) {
          camera.position.copy(desiredPos);
          controls.target.copy(desiredTarget);
          stopCameraTransition();
          controls.update();
        }
      }
      requestFrame();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();
    const dimmers: ((setting: Lighting) => void)[] = [];
    function fixtures(parent: THREE.Object3D, id: string) {
      const seen = new Set<THREE.Material>();
      parent.traverse((o) => {
        if (o instanceof THREE.Light) {
          const power = o.intensity;
          dimmers.push((setting) => {
            o.intensity = lit(setting, id) ? power : 0;
          });
        }
        if (!(o instanceof THREE.Mesh)) return;
        const m = o.material;
        if (seen.has(m)) return;
        seen.add(m);
        if (m instanceof THREE.MeshStandardMaterial && m.lightMap) {
          const intensity = m.lightMapIntensity;
          dimmers.push((setting) => {
            m.lightMapIntensity = lit(setting, id) ? intensity : 0;
          });
        }
        if (m instanceof THREE.MeshStandardMaterial && m.emissive.getHex() !== 0) {
          const base = m.emissiveIntensity;
          dimmers.push((setting) => {
            m.emissiveIntensity =
              base * (m.transparent ? times[setting.time].fill : lit(setting, id) ? 1 : 0);
          });
        } else if (
          m instanceof THREE.MeshBasicMaterial &&
          ((m.color.r > 0.9 && m.color.g > 0.55) || m.userData.diffuser === true)
        ) {
          const color = m.color.clone();
          dimmers.push((setting) => {
            m.color.copy(color).multiplyScalar(lit(setting, id) ? 1 : 0.12);
          });
        }
      });
    }
    for (const strip of curtainLights) fixtures(strip, strip.userData.roomId);
    fixtures(bedroomDetails.lights, BEDROOM);
    const floorLamp = root.getObjectByName("F1-FUR-LAMP");
    const readingLight = floorLamp?.getObjectByProperty("isSpotLight", true);
    if (floorLamp) fixtures(floorLamp, "F1-LIVING");
    fixtures(chandelier.fixture, "F2-STAIR");
    for (const group of details.groups) fixtures(group, group.userData.roomId);
    fixtures(bath.group, "F2-BATH");
    fixtures(office.lights, "F1-OFFICE");
    fixtures(kitchenLights, "F1-KITCHEN");
    fixtures(bedroomDetails.group, BEDROOM);
    fixtures(garage.fixtures, spec.garage.roomId);
    fixtures(office.furniture, "F1-OFFICE");
    fixtures(office.finishes, "F1-OFFICE");
    root.traverse((o) => {
      if (
        o instanceof THREE.Mesh &&
        o.userData.roomId === "F1-KITCHEN" &&
        o.material.emissiveIntensity > 1
      )
        fixtures(o, "F1-KITCHEN");
    });
    let illumination: Lighting | undefined;
    function renderFrame() {
      if (shooting) return;
      const s = latest.current;
      const isWalk = s.view === "walk";
      const floor = isWalk ? "all" : s.floor;
      const split = !isWalk && floor === "all" && s.split;
      floors[1].visible = true;
      floors[2].visible = floor !== "1";
      floors[2].position.y =
        spec.parameters.groundHeight + spec.parameters.slabThickness + (split ? 4.8 : 0);
      if (doors.setShown(s.showDoors, isWalk && walking ? walk.player() : undefined)) {
        daylight.invalidateShadows();
        windowLighting.invalidateDirectShadows();
        needsDraw = true;
      }
      if (shownDesign !== s.design) {
        const officeRoom = s.design.rooms["F1-OFFICE"] ?? { furniture: [] };
        const garageColor = s.design.rooms[spec.garage.roomId]?.walls ?? GARAGE_GRAPHITE;
        const rooms = {
          ...s.design.rooms,
          [spec.garage.roomId]: { walls: garageColor },
          "F1-OFFICE": { ...officeRoom, walls: officeRoom.walls ?? OFFICE_GRAY },
        };
        interior.apply(s.design);
        officeWalls.paint(officeRoom.walls);
        garageWallsFinish.material.color.set(garageColor);
        doors.paint(rooms);
        shownDesign = s.design;
        // Include user-added furniture, also when the second floor is
        // currently at its normal elevation rather than exploded.
        overviewBounds.setFromObject(root).expandByScalar(1);
        if (!split) overviewBounds.max.y += 4.8;
        else overviewBounds.min.y -= 4.8;
        visibleMeshes = [];
        root.traverse((o) => {
          if (o instanceof THREE.Mesh) {
            // Local transforms are fixed once finishes have been applied. Moving
            // parents (door hinges and storeys) still propagate world matrices.
            if (o.matrixAutoUpdate) {
              o.updateMatrix();
              o.matrixAutoUpdate = false;
            }
            visibleMeshes.push(o);
          }
        });
        needsAppearance = true;
      }
      if (walking !== isWalk) {
        walking = isWalk;
        stopCameraTransition();
        controls.enabled = !isWalk;
        camera.up.set(0, 1, 0);
        camera.fov = isWalk ? walkVerticalFov(camera.aspect, s.wideWalk) : 38;
        camera.updateProjectionMatrix();
        walk.setActive(isWalk);
        const initialRoom = s.selected || (s.floor === "2" ? "F2-HALL" : "F1-HALL");
        if (isWalk) focus(initialRoom);
        else home();
      }
      if (queuedBedroomShot && isWalk) {
        bedroomShot(queuedBedroomShot);
        queuedBedroomShot = undefined;
      }
      if (queuedReferenceShot && isWalk) {
        focus(queuedReferenceShot);
        queuedReferenceShot = undefined;
        // Return WASD and the arrows to the scene after using the native select.
        renderer.domElement.focus({ preventScroll: true });
      }
      const isPlan = s.view === "plan";
      const studio = !isWalk && s.view === "orbit" && !s.landscape;
      ground.visible = studio;
      lawn.visible = !studio;
      scene.background = studio ? backdrop : null;
      scene.fog = studio ? null : horizonFog;
      lowerCut.constant = 1.15;
      upperCut.constant = floors[2].position.y + 1.15;
      if (isWalk) {
        walk.update();
        // Never switch lens, exposure or lighting at a room boundary.
        const framing = walkVerticalFov(camera.aspect, s.wideWalk);
        if (camera.fov !== framing) {
          camera.fov = framing;
          camera.updateProjectionMatrix();
          needsDraw = true;
        }
        renderer.toneMappingExposure = 1.12;
      } else {
        renderer.toneMappingExposure = 1.02;
        if (desiredPos && desiredTarget) {
          const progress = (performance.now() - transitionStart) / transitionDuration;
          if (
            camera.position.distanceTo(desiredPos) < 0.01 ||
            reducedMotion.matches ||
            progress >= 1
          ) {
            camera.position.copy(desiredPos);
            controls.target.copy(desiredTarget);
            stopCameraTransition();
          } else {
            // Ease out over a fixed duration, including on slow GPUs.
            const blend = 1 - (1 - progress) ** 3;
            camera.position.lerpVectors(fromPosition, desiredPos, blend);
            controls.target.lerpVectors(fromTarget, desiredTarget, blend);
            requestFrame();
          }
        }
        controls.update();
      }
      if (illumination !== s.lighting) {
        illumination = s.lighting;
        daylight.setTime(illumination.time);
        horizonFog.color.set(times[illumination.time].horizon);
        const sky = lawn.userData.skyIrradiance as THREE.Color;
        sky
          .set(0xa6c8ff)
          .multiplyScalar(
            { morning: 0.14, day: 0.075, sunset: 0.19, evening: 0.12, night: 0.032 }[
              illumination.time
            ],
          );
        windowLighting.setLighting(illumination);
        for (const dim of dimmers) dim(illumination);
        lawn.traverse((o) => {
          if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshBasicMaterial) {
            const mat = o.material;
            mat.userData.base ??= mat.color.clone();
            mat.color.copy(mat.userData.base).multiplyScalar(times[s.lighting.time].fill);
          }
        });
        needsDraw = true;
      }
      daylight.setView(isPlan, isWalk, studio);
      // Display-only closures stay out of plans, elevations, and picking.
      upperEnvelope.visible = isWalk && s.ceilings;
      windowLighting.setWalking(isWalk);
      // Switch room fixtures with their layers.
      bedroomDetails.lights.visible = isWalk || (!isPlan && floor !== "1" && !split);
      for (const strip of curtainLights)
        strip.visible = bedroomDetails.lights.visible && s.ceilings;
      referenceSurfaces.setSconces(bedroomDetails.lights.visible && lit(s.lighting, BEDROOM));
      kitchenLights.visible =
        isWalk && s.furniture && !s.design.rooms["F1-KITCHEN"]?.furniture.length;
      if (readingLight)
        readingLight.visible =
          isWalk && s.furniture && !s.design.rooms["F1-LIVING"]?.furniture.length;
      chandelier.light.visible = isWalk && s.ceilings;
      bath.lights.visible = isWalk && s.ceilings && floor !== "1";
      office.lights.visible = isWalk;
      office.ceilingLights.visible = s.ceilings;
      office.furnitureLights.visible =
        isWalk && s.furniture && !s.design.rooms["F1-OFFICE"]?.furniture.length;
      for (const light of garageLights) light.visible = isWalk;
      const previous = lastVisibility;
      if (previous?.deepShadows !== s.deepShadows || previous.landscape !== s.landscape)
        needsDraw = true;
      lastVisibility = s;
      const materialsChanged =
        needsAppearance ||
        !previous ||
        previous.curtains !== s.curtains ||
        previous.furniture !== s.furniture ||
        previous.equipment !== s.equipment ||
        previous.ceilings !== s.ceilings ||
        previous.windows !== s.windows;
      const shadowsChanged =
        materialsChanged ||
        previous?.view !== s.view ||
        previous.electrical !== s.electrical ||
        (!isWalk &&
          (previous.floor !== s.floor || previous.split !== s.split || previous.cut !== s.cut));
      if (shadowsChanged) {
        needsDraw = true;
        needsAppearance = false;
        daylight.invalidateShadows();
        if (materialsChanged && previous) windowLighting.invalidate();
        referenceSurfaces.apply(
          (id, surface) => !s.design.rooms[id]?.[surface] && (surface !== "ceiling" || s.ceilings),
        );
        const customBedroomFurniture = !!s.design.rooms[BEDROOM]?.furniture.length;
        bedroomFurniture.visible = s.furniture && !customBedroomFurniture;
        office.furniture.visible = s.furniture && !s.design.rooms["F1-OFFICE"]?.furniture.length;
        office.finishes.visible = isWalk;
        garage.furniture.visible =
          s.furniture && !s.design.rooms[spec.garage.roomId]?.furniture.length;
        garage.fixtures.visible = !isPlan;
        bedroomDetails.group.visible = !isPlan;
        for (const o of visibleMeshes) {
          const k = o.userData.kind;
          const showElectrical = electricalLayerVisible(k, s.electrical);
          const bedroom = o.userData.roomId === BEDROOM;
          const obsolete =
            (bedroom && !o.userData.styledBedroom && !o.userData.designFurniture) ||
            (!o.userData.officeReference && office.replacedIds.has(o.userData.furnitureId));
          const onFloor =
            floor === "all" ||
            String(o.userData.floor) === floor ||
            (floor === "2" &&
              o.userData.floor === 1 &&
              ["stairs", "rail", "stair-wall", "stair-finish"].includes(k));
          o.visible =
            onFloor &&
            (k === "stair-wall-plaster"
              ? isWalk || (floor === "all" && !split && !s.cut)
              : k === "curtain"
                ? s.curtains && !isPlan
                : k === "furniture"
                  ? s.furniture && !obsolete
                  : k === "curtain-pocket" ||
                      k === "office-ceiling-fixture" ||
                      k === "stair-pendant" ||
                      k === "bath-track" ||
                      k === "bedroom-ceiling-fixture" ||
                      k === "garage-fixture"
                    ? s.ceilings
                    : k === "bedroom-decoration" || k === "reference-decoration"
                      ? s.furniture
                      : k === "equipment" || k === "observed-equipment"
                        ? s.equipment
                        : (showElectrical ??
                          (k === "ceiling" ? s.ceilings : k === "window" ? s.windows : true)));
          const mat = o.material;
          if (!(mat instanceof THREE.MeshStandardMaterial)) continue;
          windowLighting.attach(mat, k === "room" || k === "floor-finish");
          // Atmospheric haze softens the distant lawn, not the house during a tall mobile orbit.
          if (mat.fog) {
            mat.fog = false;
            mat.needsUpdate = true;
          }
          mat.clippingPlanes =
            !isWalk &&
            s.cut &&
            [
              "wall",
              "office-wall-finish",
              "garage-gate",
              "garage-wall-finish",
              "flush-door",
              "flush-frame",
              "door-casing",
              "bathroom-installation",
              "window",
              "stair-wall",
              "electrical",
              "observed-electrical",
            ].includes(k)
              ? o.userData.floor === 2 || (k === "stair-wall" && floor === "2")
                ? upperPlanes
                : lowerPlanes
              : noPlanes;
          mat.clipShadows = mat.clippingPlanes.length > 0;
          if (k === "ceiling") {
            o.castShadow = isWalk && !o.userData.bedroomFinish && !o.userData.slabBackedCeiling;
            mat.transparent = !isWalk;
            mat.opacity = isWalk ? 1 : 0.4;
            mat.depthWrite = isWalk;
          }
        }
      }
      {
        const now = performance.now() / 1000;
        const moving = doors.advance(
          Math.max(0, Math.min(0.06, now - lastDoorTime)),
          isWalk ? camera.position : undefined,
        );
        if (moving) {
          needsDraw = true;
          doorShadowPending = true;
          requestFrame();
        }
        // Do not rebuild static irradiance or contact textures as the leaf moves.
        // Refresh direct shadows at a bounded cadence and once at the final angle.
        if (doorShadowPending && (!moving || now - lastDoorShadow >= 0.1)) {
          daylight.invalidateShadows();
          windowLighting.invalidateDirectShadows();
          lastDoorShadow = now;
          doorShadowPending = false;
          needsDraw = true;
        }
        lastDoorTime = now;
        if (!isWalk) doorAction.hidden = true;
      }
      if (isWalk) windowLighting.bakeContacts(root, levelTwo);
      if (!programsReady(isWalk)) return;
      const redraw =
        needsDraw ||
        camera.position.distanceToSquared(lastCameraPosition) > 1e-14 ||
        1 - Math.abs(camera.quaternion.dot(lastCameraRotation)) > 1e-12;
      if (redraw && isWalk) {
        const id = doorAt(0, 0);
        const door = id ? doors.entries.get(id) : undefined;
        doorAction.hidden = !door;
        if (door) {
          doorAction.dataset.door = door.d.id;
          doorAction.textContent = door.target === 0 ? "Открыть дверь" : "Закрыть дверь";
        }
      }
      if (redraw) {
        needsDraw = false;
        lastCameraPosition.copy(camera.position);
        lastCameraRotation.copy(camera.quaternion);
        draw();
        if (!painted || !el.classList.contains("ready") || el.classList.contains("preparing")) {
          painted = true;
          el.classList.remove("preparing");
          el.classList.add("ready");
        }
      } else if (previous?.labels === s.labels && previous.selected === s.selected) return;
      if (isWalk || !s.labels) {
        for (const { div } of labelNodes) div.style.visibility = "hidden";
        return;
      }
      // Prioritize the selected room, then the largest rooms. Keep each
      // marker anchored to its own polygon and reveal more as we zoom in.
      const placed: { x: number; y: number; w: number; h: number }[] = [];
      const place = ({ r, div, w, h }: (typeof labelNodes)[number]) => {
        const selected = s.selected === r.id;
        div.classList.toggle("selected", selected);
        const level = floors[r.floor].position.y + roomFloorOffset(r, spec) + 0.35;
        labelPoint.set(r.label[0], level, r.label[1]);
        // A lower room must not appear to belong to the upper floor.
        if (s.floor === "all" && r.floor === 1 && upperSlab) {
          labelDirection.subVectors(labelPoint, camera.position);
          labelRay.far = labelDirection.length();
          labelRay.set(camera.position, labelDirection.normalize());
          if (labelRay.intersectObject(upperSlab, false).length) {
            div.style.visibility = "hidden";
            return;
          }
        }
        const v = labelPoint.project(camera);
        const x = Math.round((v.x * 0.5 + 0.5) * width - w / 2);
        const y = Math.round((-v.y * 0.5 + 0.5) * height - h / 2);
        if (
          (s.floor !== "all" && String(r.floor) !== s.floor) ||
          v.z > 1 ||
          v.z < -1 ||
          x < 0 ||
          y < 0 ||
          x + w > width ||
          y + h > height ||
          placed.some(
            (b) => x < b.x + b.w + 5 && x + w + 5 > b.x && y < b.y + b.h + 5 && y + h + 5 > b.y,
          )
        ) {
          div.style.visibility = "hidden";
          return;
        }
        placed.push({ x, y, w, h });
        div.style.transform = `translate(${x}px,${y}px)`;
        div.style.visibility = "visible";
      };
      const activeLabel = labelNodes.find(({ r }) => r.id === s.selected);
      if (activeLabel) place(activeLabel);
      for (const label of labelNodes) if (label !== activeLabel) place(label);
    }
    // Prepare only the current view. Never draw the entire house offscreen
    // on startup. Poll parallel links across frames without blocking input.
    const parallel = gl.getExtension("KHR_parallel_shader_compile");
    const prepared = new Set<boolean>();
    let pending: WebGLProgram[] = [];
    let painted = false;
    const loading = el.querySelector<HTMLElement>(".viewer-loading")!;
    function programsReady(inside: boolean) {
      if (!prepared.has(inside)) {
        prepared.add(inside);
        camera.updateMatrixWorld();
        scene.updateMatrixWorld();
        const frustum = new THREE.Frustum().setFromProjectionMatrix(
          new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
        );
        const batch = new THREE.Group();
        scene.traverseVisible((o) => {
          if (o instanceof THREE.Mesh && (!o.frustumCulled || frustum.intersectsObject(o)))
            batch.children.push(o);
        });
        const prior = renderer.getRenderTarget();
        try {
          if (latest.current.deepShadows && shading?.target)
            renderer.setRenderTarget(shading.target);
          const known = new Set(renderer.info.programs);
          renderer.compile(batch, camera, scene);
          pending = [
            ...pending,
            ...(renderer.info.programs ?? []).filter((p) => !known.has(p)).map((p) => p.program),
          ];
          gl.flush();
          if (pending.length) {
            if (painted) {
              loading.textContent = inside ? "Готовим прогулку…" : "Готовим обзор…";
              el.classList.add("preparing");
            }
            needsDraw = true;
            requestFrame();
            return false;
          }
        } finally {
          renderer.setRenderTarget(prior);
        }
      }
      if (!pending.length) return true;
      // Older drivers link on the first status query. Limit synchronous
      // queries to a single frame budget instead of waiting for every shader.
      const deadline = performance.now() + 6;
      while (pending.length) {
        const p = pending[0];
        if (parallel) {
          if (gl.getProgramParameter(p, parallel.COMPLETION_STATUS_KHR) === false) break;
        } else gl.getProgramParameter(p, gl.LINK_STATUS);
        pending.shift();
        if (performance.now() >= deadline) break;
      }
      if (!pending.length) return true;

      needsDraw = true;
      requestFrame();
      return false;
    }
    onReady(api);
    requestFrame();
    return () => {
      live = false;
      el.classList.remove("ready", "preparing");
      cancelAnimationFrame(frame);
      ro.disconnect();
      renderer.domElement.removeEventListener("pointerdown", pointerDown);
      renderer.domElement.removeEventListener("pointerup", pointerUp);
      controls.removeEventListener("start", takeControl);
      controls.removeEventListener("change", requestFrame);
      controls.dispose();
      walk.dispose();
      window.removeEventListener("keydown", doorKey);
      renderer.domElement.removeEventListener("pointermove", trackDoorTap);
      renderer.domElement.removeEventListener("pointercancel", cancelDoorTap);
      doorAction.remove();
      interior.dispose();
      referenceSurfaces.dispose();
      windowLighting.dispose();
      daylight.dispose();
      shading?.dispose();
      for (const mirror of details.mirrors) mirror.getRenderTarget().dispose();
      const textures = new Set<THREE.Texture>();
      const resourceMaterials = new Set<THREE.Material>();
      const geometries = new Set<THREE.BufferGeometry>();
      scene.traverse((object: any) => {
        if (object.geometry) geometries.add(object.geometry);
        if (object.material) {
          const list = Array.isArray(object.material) ? object.material : [object.material];
          for (const material of list) {
            resourceMaterials.add(material);
            for (const value of Object.values(material)) {
              if (value instanceof THREE.Texture) textures.add(value);
            }
          }
        }
      });
      geometries.forEach((g) => g.dispose());
      resourceMaterials.forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
      for (const material of Object.values(materials)) (material as THREE.Material).dispose();
      renderer.dispose();
      renderer.domElement.remove();
      labelNodes.forEach((x) => x.div.remove());
      state.current = null;
      onReady(null);
    };
  }, [spec]);
  useEffect(() => {
    state.current?.home();
    state.current?.resetMeasurement();
  }, [floor, view, split]);
  return (
    <div
      className={`scene-host${view === "walk" ? " scene-host-walking" : ""}`}
      ref={host}
      aria-label="Интерактивная 3D-модель дома"
    >
      <div className="viewer-loading" role="status">
        Готовим 3D-модель…
      </div>
    </div>
  );
});
