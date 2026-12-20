"use strict";

// The NPC map (NpcClusters) indexes the forms a client draws: a multi-NPC spawns as a nameless parent (cache name "null") and is drawn
// as one of its transforms (issue #8289: Thessalia spawns as 534 and is drawn as 10477/10478, so npcClusters("names", ["thessalia"])
// was empty and 2,118 spawns sat under the key "null").

const test = require("node:test");
const assert = require("node:assert/strict");
const { scenario } = require("./helpers/scenario.cjs");
const { npcClustersFor, nearestClusters } = require("../plugins/player-sdk/NpcClusters.PlayerSdk");
const { NPC_CLUSTER_KINDS, clusterForms } = require("../plugins/player-sdk/Queries.PlayerSdk");

// A world whose spawn file holds the given rows, with the real cache behind it.
const worldWith = (core, rows) => ({
  core: {
    ...core,
    NpcSpawnDefinition: { all: () => rows.map(([id, x, y]) => ({ getId: () => id, getPosition: () => ({ getX: () => x, getY: () => y, getZ: () => 0 }) })) },
    World: { getNpcs: () => [] },
    WorldDefinition: { isMembersArea: () => false },
  },
});
// As ClientQueries.npcClusters asks: the kind's own forms rule (every form, or a fighting kind's default form).
const nearest = (world, kind, key, at) => nearestClusters(npcClustersFor(world, kind, NPC_CLUSTER_KINDS[kind], clusterForms(kind)), [key], at);

test("a multi-NPC's spawn is found by every named form a player could see, not under \"null\" (issue #8289: Thessalia)", async (t) => {
  const s = await scenario(t, { at: [3204, 3415, 0] });
  // The cache, as the issue found it: 534 is a nameless parent of the two Thessalias; 14054 hides as -1 or shows Servius (#7460).
  assert.equal(String(s.core.NpcDefinition.forId(534).getName()), "null");
  assert.deepEqual(s.core.CacheDefinitions.getNpc(534).transforms.filter((f) => f !== -1).map((f) => s.core.NpcDefinition.forId(f).getName()), ["Thessalia", "Thessalia"]);

  const at = { x: 3204, y: 3417, z: 0 };
  const world = worldWith(s.core, [[534, 3204, 3417], [2880, 3203, 3434], [14054, 1680, 3169]]);
  assert.deepEqual(nearest(world, "names", "thessalia", at).map((c) => [c.x, c.y, c.count]), [[3204, 3417, 1]]);
  assert.deepEqual(nearest(world, "names", "null", at), [], "no spawn under the name \"null\"");
  assert.equal(nearest(world, "names", "zaff", at).length, 1);
  assert.equal(nearest(world, "names", "servius, teokan of ralos", at).length, 1);
  assert.deepEqual(nearest(world, "options", "makeover", at).map((c) => [c.x, c.y]), [[3204, 3417]], "her options are her forms'");
  // Her shop lists the forms (shops.json: 10477, 10478): the keeper read.shops names is found where she stands.
  assert.deepEqual(nearest(world, "shops", "thessalia's fine clothes.", at).map((c) => [c.x, c.y]), [[3204, 3417]]);
  // A kind keyed by the parent id still finds it (the parent's own keys are kept).
  const byId = worldWith(s.core, [[534, 3204, 3417]]);
  const parent = nearestClusters(npcClustersFor(byId, "parent-id", (d) => (d?.getId?.() === 534 ? "parent" : null)), ["parent"], at);
  assert.equal(parent.length, 1);
});

test("the fighting kinds count a multi-NPC by the form a fresh account sees, not a quest boss (review of #8290: Elvarg)", async (t) => {
  const s = await scenario(t, { at: [3222, 3218, 0] });
  // Elvarg 816: transforms [-1, 8033 x8, -1], the Dragon Slayer I boss only in its quest stage; 6708: a guard hidden until one stage.
  const lair = { x: 2852, y: 9637, z: 0 };
  const world = worldWith(s.core, [[816, 2852, 9637], [534, 3204, 3417]]);
  assert.deepEqual(nearest(world, "attackableNames", "elvarg", lair), [], "no opponent to train on where a fresh account sees none");
  assert.deepEqual(nearest(world, "combatLevels", "83", lair), []);
  // Every form still names her for a player who looks for her (names, options): the quest's own lookups keep working.
  assert.equal(nearest(world, "names", "elvarg", lair).length, 1);
  assert.equal(nearest(world, "names", "thessalia", { x: 3204, y: 3417, z: 0 }).length, 1);
});

test("a world asked before its NPCs load is not kept empty: the next query reads the spawn file again; plugin NPCs alone keep it", async (t) => {
  const s = await scenario(t, { at: [3204, 3415, 0] });
  let rows = [];
  let npcs = [];
  const world = { core: { ...s.core, NpcSpawnDefinition: { all: () => rows.map(([id, x, y]) => ({ getId: () => id, getPosition: () => ({ getX: () => x, getY: () => y, getZ: () => 0 }) })) },
    World: { getNpcs: () => npcs }, WorldDefinition: { isMembersArea: () => false } } };
  const at = { x: 3204, y: 3417, z: 0 };
  assert.deepEqual(nearest(world, "names", "thessalia", at), [], "nothing loaded yet");
  rows = [[534, 3204, 3417]];
  assert.equal(nearest(world, "names", "thessalia", at).length, 1, "the spawn file read again once it has loaded");
  // A world of plugin NPCs only (no spawn file) is kept too: its spawn-file part stays empty while the live NPCs are read each time.
  const tile = { getX: () => 3203, getY: () => 3434, getZ: () => 0 };
  const zaff = s.core.NpcDefinition.forId(2880);
  const plugin = { core: { ...s.core, NpcSpawnDefinition: { all: () => [] }, World: { getNpcs: () => npcs }, WorldDefinition: { isMembersArea: () => false } } };
  npcs = [{ getSpawnPosition: () => tile, getLocation: () => tile, getDefinition: () => zaff }];
  assert.equal(nearest(plugin, "names", "zaff", at).length, 1);
  npcs = [];
  assert.deepEqual(nearest(plugin, "names", "zaff", at), [], "gone when the plugin despawns it");
});
