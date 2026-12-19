"use strict";

// What two reads that scripts call every tick cost the server. Live (slot 5, 20 Living Player bots, 2026-12-19): ticks took 94 ms
// but started up to 3.6 s late, because the scripts' reads between ticks kept the process busy 94% of the time.
// - npcClusters: its index is cached per bot world, and botWorld() made a new world object on every call, so every call rebuilt
//   the whole index from every spawn and every live NPC (17% of the CPU, and much of the 21% spent collecting garbage).
// - getNearbyNpcs: clientWorld built the scene's map objects (every loc on the tiles in range, each with its definition) and
//   threw them away; only getNearbyLocs reads them (16% of the CPU, from one script's per-tick attack check).

const test = require("node:test");
const assert = require("node:assert/strict");
const { scenario } = require("./helpers/scenario.cjs");

// Counts the calls to `owner[name]` while the test runs.
function countCalls(t, owner, name) {
  const original = owner[name];
  const counter = { calls: 0 };
  owner[name] = function counted(...args) { counter.calls += 1; return original.apply(this, args); };
  t.after(() => { owner[name] = original; });
  return counter;
}

test("npcClusters builds the NPC index once, not on every call", async (t) => {
  const bot = await scenario(t, { at: [3229, 3203, 0] });
  const spawns = countCalls(t, bot.core.NpcSpawnDefinition, "all");
  const { result } = await bot.run(async (sdk) => {
    const at = { x: 3229, y: 3203, z: 0 };
    const first = sdk.read.npcClusters("names", ["man"], at);
    const again = sdk.read.npcClusters("names", ["man"], at);
    for (let i = 0; i < 5; i++) sdk.read.npcClusters("names", ["man"], at);
    return { first: first.length, again: again.length };
  }, { maxTicks: 5 });
  assert.equal(result.again, result.first, "the same answer from the cached index");
  assert.ok(spawns.calls <= 1, `the spawn list was read ${spawns.calls} times for 7 queries (once at most: the first query builds it)`);
});

test("getNearbyNpcs reads no map objects; getNearbyLocs still does", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const mapObjects = bot.core.MapObjects.mapObjects;
  const lookups = countCalls(t, mapObjects, "get");
  const { result } = await bot.run(async (sdk) => {
    const npcs = sdk.read.getNearbyNpcs({ radius: 10 });
    const afterNpcs = lookups.calls;
    const locs = sdk.read.getNearbyLocs({ radius: 10 });
    return { npcs: Array.isArray(npcs), afterNpcs, afterLocs: lookups.calls, locs: locs.length };
  }, { maxTicks: 5 });
  assert.equal(result.npcs, true);
  assert.equal(result.afterNpcs, 0, "listing the NPCs in view looked up no map tiles");
  assert.ok(result.afterLocs > 0 && result.locs > 0, "the locs in view are still read from the map (Lumbridge Castle has some)");
});
