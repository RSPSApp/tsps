"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { applyMapPatch } = require("../plugins/world/MapPatch");
const { pluginAliases } = require("../dist/game/cache/PluginAliases");

function fixture() {
  const regions = new Map(), sources = new Map();
  const api = {
    core: {
      Item: { pluginAliases },
      CachePipeline: { getActive: () => ({ revision: 243 }) },
      CacheMaps: { getRegion: id => regions.get(id) },
      MapRegionReplacementManager: { getSource: () => null, hasPatchLayers: () => false },
    },
    registerMapPatch(rows) {
      for (const row of rows) {
        const base = regions.get(row.region);
        const { terrain, objects } = row.apply ? row.apply({ terrain: base.terrainData, objects: base.objectData }, new Set()) : row;
        regions.set(row.region, { terrainData: terrain, objectData: objects });
      }
    },
    registerDefinitionSource: (kind, source) => sources.set(kind, source.load()),
    onCustomEvent() {},
  };
  return { api, regions, sources };
}

test("a map patch composes floor, loc and sparse spawn changes using kind-specific names", () => {
  const { api, regions, sources } = fixture();
  pluginAliases.install(new Map([["loc:example:gate", 64400], ["npc:example:gate", 55000]]));
  const gate = ["example:gate", 64, 64, 0, 10, 1];
  applyMapPatch(api, {
    regions: { 257: { new: true, floor: [[64, 64, 0, 5, null, null, null, 0, null]], add: [gate] } },
    objects: [{ id: "example:gate", position: { x: 128, y: 64, z: 0 } }],
  });
  assert.equal(regions.size, 1);
  assert.equal(sources.get("object_spawns")[0].id, 64400);
  assert.deepEqual([...sources.keys()], ["object_spawns"]);
  assert.deepEqual([...regions.get(257).terrainData.slice(0, 3)], [0, 1, 5]);
  assert.ok(regions.get(257).objectData.length > 1);
  applyMapPatch(api, { regions: { 257: { remove: [gate] } } });
  assert.deepEqual([...regions.get(257).objectData], [0]);
  pluginAliases.install(new Map([["loc:example:gate", 64401]]));
  assert.equal(pluginAliases.spawnId("loc", "example:gate"), 64401);
  assert.equal(pluginAliases.spawnId("npc", "example:gate"), undefined);
});

test("a bad tile or missing alias fails before any write", () => {
  const { api, regions, sources } = fixture();
  const patch = { regions: { 257: { new: true }, 258: { new: true, add: [[1, 0, 0, 0, 10, 0]] } } };
  assert.throws(() => applyMapPatch(api, patch), /tile/);
  assert.throws(() => applyMapPatch(api, { objects: [{ id: "missing:gate", position: { x: 1, y: 1, z: 0 } }] }), /Unknown/);
  assert.equal(regions.size + sources.size, 0);
});

test("the editor sees the loaded providers without calling them twice", () => {
  const { DefinitionLoader } = require("../dist/game/definition/loader/DefinitionLoader");
  let calls = 0;
  const row = { id: 55555, x: 3180, y: 3250, level: 0 };
  DefinitionLoader.registerSource("npc_spawns", "ExamplePlugin", { load() { calls++; return [row]; } });
  new DefinitionLoader().loadSources("npc_spawns");
  assert.deepEqual(DefinitionLoader.loadedSpawnSources("npc_spawns")[0].definitions, [row]);
  assert.equal(calls, 1);
});

test("a conflicting square is skipped and a later world override leaves the plugin snapshot", t => {
  const { api, regions, sources } = fixture();
  const warnings = t.mock.method(console, "warn", () => {});
  let snapshot, overridden = false;
  api.onCustomEvent = (_, callback) => snapshot = callback;
  api.core.MapRegionReplacementManager.getSource = id =>
    id === 257 ? "another-plugin" : overridden ? "world.pack" : regions.has(id) ? "example" : null;
  applyMapPatch(api, { regions: { 257: { new: true }, 258: { new: true } },
    objects: [{ id: 1, position: { x: 1, y: 1, z: 0 } }] });
  assert.match(warnings.mock.calls[0].arguments[0], /257.*another-plugin/);
  assert.deepEqual([...regions.keys()], [258]);
  assert.equal(sources.get("object_spawns").length, 1);
  const view = { regions: [] };
  snapshot(view);
  assert.deepEqual(view.regions, [258]);
  overridden = true;
  view.regions = [];
  snapshot(view);
  assert.deepEqual(view.regions, []);
});
