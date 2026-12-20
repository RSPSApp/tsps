// Run after `yarn build`: node --test tests/cache-maps-reinitialize.test.cjs
const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheMaps } = require("../dist/game/cache/CacheMaps");

// Puro-Puro: a region every revision's cache holds.
const REGION = 10307;

test("map regions still read after the cache pipeline is initialised again", async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  const first = CacheMaps.getRegion(REGION);
  assert.ok(first?.terrainData?.length > 0, "the first initialisation reads the region");

  // initialize() closes the store it opened before; CacheMaps must not keep reading through the closed one.
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  const second = CacheMaps.getRegion(REGION);
  assert.ok(second?.terrainData?.length > 0, "the second initialisation reads the region too");
  assert.deepEqual(Buffer.from(second.terrainData), Buffer.from(first.terrainData));
});
