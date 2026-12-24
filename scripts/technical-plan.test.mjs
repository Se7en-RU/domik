import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { build } from "esbuild";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { roomWallFaces } from "../lib/dimensions.mjs";

const project = fileURLToPath(new URL("../", import.meta.url));
const spec = JSON.parse(readFileSync(new URL("../lib/house.json", import.meta.url)));
const require = createRequire(import.meta.url);
const bundle = await build({
  absWorkingDir: project,
  entryPoints: ["app/technical-plan.tsx"],
  write: false,
  bundle: true,
  packages: "external",
  platform: "node",
  format: "cjs",
  jsx: "automatic",
  loader: { ".css": "empty" },
});
const compiled = { exports: {} };
new Function("require", "module", "exports", bundle.outputFiles[0].text)(
  require,
  compiled,
  compiled.exports,
);
const { TechnicalPlan } = compiled.exports;
function readPlan(floor) {
  const html = renderToStaticMarkup(createElement(TechnicalPlan, { spec, floor, onFloor() {} }));
  const marks = [
    ...html.matchAll(
      /data-dimension="([^"]+)" data-dimension-kind="([^"]+)" data-dimension-meters="([^"]+)"/g,
    ),
  ];
  const dimensions = new Map(marks.map(([, id, kind, value]) => [id, { kind, value: +value }]));
  assert.equal(dimensions.size, marks.length);
  return { html, dimensions };
}

test("technical plan shows one floor, with accessible floor controls and no electrical or 3D layer", () => {
  for (const floor of ["1", "2"]) {
    const { html } = readPlan(floor);
    assert.deepEqual(
      [...html.matchAll(/data-floor="([12])"/g)].map(([, level]) => level),
      [floor],
    );
    assert.match(html, /aria-label="Этаж плана"/);
    assert.equal((html.match(/aria-pressed="true"/g) ?? []).length, 1);
    assert.match(html, /1(-й)? этаж/);
    assert.match(html, /2(-й)? этаж/);
    assert.doesNotMatch(html, /<canvas|<image|data-electrical-id|Точки электрики/);
  }
});

test("plan dimensions use existing faces and opening widths, not independent surveys", () => {
  const faces = new Map(roomWallFaces(spec).map((face) => [face.id, face.length]));
  const openings = new Map(
    spec.walls.flatMap((wall) =>
      (wall.openings ?? []).map((opening) => [opening.id, opening.width]),
    ),
  );
  for (const floor of ["1", "2"]) {
    const { dimensions } = readPlan(floor);
    assert.ok(dimensions.get("overall-width").value > 8);
    assert.ok(dimensions.get("overall-depth").value > 9);
    assert.ok([...dimensions.values()].filter(({ kind }) => kind === "room").length >= 5);
    assert.ok([...dimensions.values()].filter(({ kind }) => kind === "opening").length >= 2);
    for (const [id, { kind, value }] of dimensions) {
      const expected = kind === "room" ? faces.get(id) : openings.get(id);
      // A garage gate may be generated from the current garage layout.
      if (kind === "overall" || (kind === "opening" && id === "GARAGE-GATE")) continue;
      assert.ok(Math.abs(value - expected) <= 0.00051, `${id}: ${value} vs ${expected}`);
    }
  }
});

test("every physical room including the garage and stair has its measured footprint on the sheet; an upstairs void does not", async () => {
  const { roomInteriorPolygon } = await import("../lib/dimensions.mjs");
  const { polygonArea } = await import("../lib/model.mjs");
  for (const floor of ["1", "2"]) {
    const { html } = readPlan(floor);
    const areas = new Map(
      [...html.matchAll(/data-room="([^"]+)" data-area-m2="([^"]+)"/g)].map(([, id, value]) => [
        id,
        +value,
      ]),
    );
    const rooms = spec.rooms.filter((r) => r.floor === Number(floor) && !r.isVoid);
    assert.equal(areas.size, rooms.length);
    for (const room of rooms) {
      const expected = polygonArea(roomInteriorPolygon(room, spec));
      assert.ok(Math.abs(areas.get(room.id) - expected) <= 0.000501, room.id);
    }
    assert.equal(html.includes('data-garage-step="1"'), floor === "1");
    assert.equal(html.includes('data-opening="F1-EXT02"'), floor === "1");
  }
});

test("inspector includes every internal face, even when the map cannot fit a dimension label", () => {
  for (const id of ["F1-GARAGE", "F1-BOILER", "F2-BED"]) {
    const room = spec.rooms.find((r) => r.id === id);
    const html = renderToStaticMarkup(
      createElement(TechnicalPlan, { spec, floor: String(room.floor), selected: id, onFloor() {} }),
    );
    const rendered = [...html.matchAll(/data-face="([^"]+)"/g)].map(([, id]) => id);
    assert.deepEqual(
      rendered,
      roomWallFaces(spec)
        .filter((f) => f.roomId === id)
        .map((f) => f.id),
    );
    assert.match(html, /Площадь по контуру/);
    assert.match(html, /Габарит по осям X × Z/);
  }
});
