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

    open[key].dispose();
  }
  // The apertures still fill the wall and ceiling under a backlit sky.
  const overcast = bakeApertureField([pane], bounds, false, new THREE.Vector3(0, 0.6, 0.8), [wall]);
  assert.ok(nearestAlpha(overcast, "irradiance", [0, 2.45, 0.8]) > 10);
  assert.equal(nearestAlpha(overcast, "irradiance", [0, 1.4, 2.4]), 0);
  const reused = bakeApertureField(
    [pane],
    bounds,
    false,
    new THREE.Vector3(0, 0.6, 0.8),
    [wall],
    solid.volume,
  );
  assert.equal(reused.volume, solid.volume);
  assert.deepEqual(reused.irradiance.image.data, overcast.irradiance.image.data);
  reused.irradiance.dispose();
  overcast.volume.dispose();
  overcast.irradiance.dispose();
  solid.volume.dispose();
  solid.irradiance.dispose();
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

import { lit, solarVector, times, photoSize, traceLayout } from "../app/sun.ts";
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

test("photo tiles cover every output pixel exactly once with a denoising margin", () => {
  for (const [w, h] of [
    [3840, 2160],
    [2086, 3840],
    [1280, 1280],
    [1281, 719],
    [111, 83],
  ]) {
    const { tiles, pad, bufferWidth, bufferHeight } = traceLayout(w, h);
    assert.ok(pad >= 2 * (1 + 2 + 4));
    let area = 0;
    for (const [i, t] of tiles.entries()) {
      assert.ok(t.width + 2 * pad <= bufferWidth && t.height + 2 * pad <= bufferHeight);
      assert.ok(t.x >= 0 && t.y >= 0 && t.x + t.width <= w && t.y + t.height <= h);
      for (const other of tiles.slice(0, i))
        assert.ok(other.x + other.width <= t.x || other.y + other.height <= t.y);
      area += t.width * t.height;
    }
    assert.equal(area, w * h);
  }
});

import { tvIrradiance, tvStrips, tvLightMap } from "../app/bedroom-fixtures.ts";
test("screen backlight follows the finite width and both rails", () => {
  for (const y of tvStrips.height) {
    const centre = tvIrradiance(0, y);
    assert.ok(centre > 0.9 && centre <= 1);
    assert.ok(tvIrradiance(0, y + 0.18) < centre * 0.2);
    assert.ok(tvIrradiance(tvStrips.length / 2 + 0.24, y) < centre * 0.05);
    assert.equal(tvIrradiance(-0.34, y), tvIrradiance(0.34, y));
  }
  const map = tvLightMap();
  assert.equal(map.channel, 1);
  assert.ok(map.image.data.some((v, i) => i % 4 === 0 && v > 200));
  map.dispose();
});

import { foliage } from "../app/foliage.ts";
test("the indoor plant is a single mesh with complete normals and UVs", () => {
  const geometry = foliage();
  const { position, normal, color, uv } = geometry.attributes;
  for (const attribute of [normal, color, uv]) {
    assert.equal(attribute.count, position.count);
    assert.ok(attribute.array.every(Number.isFinite));
  }
  geometry.computeBoundingBox();
  assert.ok(geometry.boundingBox.min.y < 0.54 && geometry.boundingBox.max.y < 1.35);
  assert.ok(geometry.index.array.every((i) => i < position.count));
  geometry.dispose();
});

import { vanityBowl } from "../app/vanity.ts";
import house from "../lib/house.json" with { type: "json" };

test("ceramic basins fit their vanity, keep a flat mixer ledge and drain below the rim", () => {
  for (const {
    size: [w, , d],
    id,
  } of house.furniture.items.filter((item) => item.kind === "vanity")) {
    const geometry = vanityBowl(w, d);
    geometry.computeBoundingBox();
    const bounds = geometry.boundingBox.getSize(new THREE.Vector3());
    assert.ok(Math.abs(bounds.x - w) < 1e-6 && Math.abs(bounds.z - d) < 1e-6, id);
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
    const heightAt = (x, z) =>
      new THREE.Raycaster(new THREE.Vector3(x, 1, z), new THREE.Vector3(0, -1, 0)).intersectObject(
        mesh,
      )[0]?.point.y;
    assert.equal(heightAt(0, 0.026), undefined, id);
    assert.ok(Math.abs(heightAt(0, -d / 2 + 0.055)) < 1e-6, id);
    assert.ok(heightAt(0.04, 0.026) < -0.11, id);
    assert.ok(heightAt(0.04, 0.026) < heightAt(0.31 * w, 0.026), id);
    geometry.dispose();
    mesh.material.dispose();
  }
});
