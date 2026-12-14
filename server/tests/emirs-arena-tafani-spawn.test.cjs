// Run: node --test tests/emirs-arena-tafani-spawn.test.cjs
// #6844 item 5: Surgeon General Tafani spawned on a blocked tile (3373,3272) and could not move.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const core = PluginManager.getCoreApi();
const spawn = require("../data/definitions/npc-spawns.json").find((row) => row.id === 3343);

test("Tafani spawns on a walkable tile, wandering the square recorded live (rsprox 1593)", async () => {
  assert.deepEqual([spawn.x, spawn.y, spawn.wanderRadius], [3370, 3274, 5]);
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(spawn.x, spawn.y);
  assert.equal(core.RegionManager.blocked(new core.Location(spawn.x, spawn.y, spawn.level), null), false);
});
