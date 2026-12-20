import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { geometryBounds, pointInGeometry } from "./location-data.js";

const square = {
  type: "Polygon",
  coordinates: [[[83, 28], [84, 28], [84, 29], [83, 29], [83, 28]]],
};

test("point-in-polygon resolves a point inside a ward polygon", () => {
  assert.equal(pointInGeometry(83.5, 28.5, square), true);
});

test("point-in-polygon rejects points outside the ward polygon", () => {
  assert.equal(pointInGeometry(84.5, 28.5, square), false);
});

test("polygon boundaries count as covered to avoid GPS gaps", () => {
  assert.equal(pointInGeometry(83, 28.5, square), true);
});

test("polygon holes are excluded", () => {
  const polygonWithHole = {
    type: "Polygon",
    coordinates: [
      [[83, 28], [84, 28], [84, 29], [83, 29], [83, 28]],
      [[83.3, 28.3], [83.7, 28.3], [83.7, 28.7], [83.3, 28.7], [83.3, 28.3]],
    ],
  };
  assert.equal(pointInGeometry(83.5, 28.5, polygonWithHole), false);
  assert.equal(pointInGeometry(83.2, 28.5, polygonWithHole), true);
});

test("multipolygon matches any component", () => {
  const multi = { type: "MultiPolygon", coordinates: [square.coordinates, [[[85, 28], [86, 28], [86, 29], [85, 29], [85, 28]]]] };
  assert.equal(pointInGeometry(85.5, 28.5, multi), true);
  assert.equal(pointInGeometry(84.5, 28.5, multi), false);
});

test("geometry bounds are calculated in GeoJSON longitude/latitude order", () => {
  assert.deepEqual(geometryBounds(square), [83, 28, 84, 29]);
});

test("server runtime master dataset stays identical to the frontend selector dataset", async () => {
  const [serverRaw, frontendRaw] = await Promise.all([
    readFile(new URL("../data/nepalAdministrativeLocations.master.json", import.meta.url), "utf8"),
    readFile(new URL("../../src/data/nepalAdministrativeLocations.master.json", import.meta.url), "utf8"),
  ]);
  assert.deepEqual(JSON.parse(serverRaw), JSON.parse(frontendRaw));
});
