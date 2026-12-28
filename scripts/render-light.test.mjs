import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { bakeApertureField } from "../app/aperture-field.ts";
import { configureThinGlazing } from "../app/window-glazing.ts";

function nearestAlpha(field, key, xyz) {
  const pos = new THREE.Vector3(...xyz).sub(field.origin).multiply(field.scale);
  const { width, height, depth, data } = field[key].image;
  const [x, y, z] = pos.toArray().map((p, i) => Math.floor(p * [width, height, depth][i]));
  return data[((z * height + y) * width + x) * 4 + 3];
}

test("aperture field blocks skylight and diffuse bounce at masonry but carries both through the existing opening", () => {
  const bounds = new THREE.Box3(new THREE.Vector3(-2, 0, -0.5), new THREE.Vector3(2, 5.7, 5));
  const pane = {
    floor: 1,
    x: 0,
    y: 1.55,
    z: 0.31,
    floorY: 0,
    ceilingY: 2.9,
    nx: 0,
    nz: 1,
    width: 1.75,
    height: 1.38,
  };
  const wall = { floor: 1, a: [-2.1, 1.42], b: [2.1, 1.42], t: 0.16 };
  const sun = new THREE.Vector3(-0.2, 0.51, -1).normalize();
  const solid = bakeApertureField([pane], bounds, false, sun, [wall]);
  const open = bakeApertureField([pane], bounds, false, sun, [
    { ...wall, openings: [{ start: 1.12, width: 1.96, sill: 0, height: 2.36 }] },
  ]);
  for (const key of ["volume", "irradiance"]) {
    assert.ok(nearestAlpha(solid, key, [0, 0.6, 0.8]) > 10, key);
    assert.equal(nearestAlpha(solid, key, [0, 1.4, 2.4]), 0, key);
    assert.ok(nearestAlpha(open, key, [0, 1.4, 2.4]) > 10, key);
    assert.equal(nearestAlpha(open, key, [0, 4, 0.86]), 0, key);
    assert.deepEqual(
      [solid[key].image.width, solid[key].image.height, solid[key].image.depth],
      [open[key].image.width, open[key].image.height, open[key].image.depth],
    );
    solid[key].dispose();
    open[key].dispose();
  }
  // The apertures still fill the wall and ceiling under a backlit sky.
  const overcast = bakeApertureField([pane], bounds, false, new THREE.Vector3(0, 0.6, 0.8), [wall]);
  assert.ok(nearestAlpha(overcast, "irradiance", [0, 2.45, 0.8]) > 10);
  assert.equal(nearestAlpha(overcast, "irradiance", [0, 1.4, 2.4]), 0);
  overcast.volume.dispose();
  overcast.irradiance.dispose();
});

test("thin glazing retains the pane geometry, supplies reflection without depth writes and leaves sunlight unobstructed", () => {
  const geometry = new THREE.BoxGeometry(1.7, 2.2, 0.025);
  const pane = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial());
  pane.castShadow = pane.receiveShadow = true;
  configureThinGlazing(pane);
  assert.equal(pane.geometry, geometry);
  assert.equal(pane.castShadow, false);
  assert.equal(pane.receiveShadow, false);
  assert.equal(pane.material.transparent, true);
  assert.equal(pane.material.depthWrite, false);
  const shader = { fragmentShader: "#include <normal_fragment_begin>" };
  pane.material.onBeforeCompile(shader);
  assert.match(shader.fragmentShader, /domikPaneReflection/);
  assert.match(shader.fragmentShader, /diffuseColor\.a = min/);
  assert.equal(pane.material.customProgramCacheKey(), "domik-thin-dielectric-pane-v1");
  pane.geometry.dispose();
  pane.material.dispose();
});

import { lit, solarVector, times, photoSize } from "../app/sun.ts";
test("sun moves from the east across the kitchen facade to the west", () => {
  for (const t of Object.keys(times))
    assert.ok(Math.abs(Math.hypot(...solarVector(t)) - 1) < 1e-10);
  assert.ok(solarVector("morning")[0] < 0);
  assert.ok(solarVector("day")[2] < -0.65);
  assert.ok(solarVector("sunset")[0] > 0);
  assert.ok(times.night.fill < times.evening.fill);
});
test("manual light switches override presets independently", () => {
  const settings = { time: "night", switches: { "F1-KITCHEN": false } };
  assert.equal(lit(settings, "F1-KITCHEN"), false);
  assert.equal(lit(settings, "F2-BED"), true);
  assert.equal(lit({ ...settings, switches: {} }, "F1-KITCHEN"), true);
  assert.equal(lit({ time: "day", switches: {} }, "F1-HALL"), false);
});
test("photo export keeps the current aspect and caps the long edge", () => {
  assert.deepEqual(photoSize(16 / 9, 3840), [3840, 2160]);
  assert.deepEqual(photoSize(9 / 16, 3840), [2160, 3840]);
  assert.deepEqual(photoSize(1, 1280), [1280, 1280]);
});
