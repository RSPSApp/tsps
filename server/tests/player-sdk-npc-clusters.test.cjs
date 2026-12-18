"use strict";

// The NPC map (NpcClusters) indexes the forms a client draws: a multi-NPC spawns as a nameless parent (cache name "null") and is drawn
// as one of its transforms (issue #8289: Thessalia spawns as 534 and is drawn as 10477/10478, so npcClusters("names", ["thessalia"])
// was empty and 2,118 spawns sat under the key "null").

const test = require("node:test");
const assert = require("node:assert/strict");
const { scenario } = require("./helpers/scenario.cjs");
const { npcClustersFor, nearestClusters, formsOf } = require("../plugins/player-sdk/NpcClusters.PlayerSdk");
const { NPC_CLUSTER_KINDS } = require("../plugins/player-sdk/Queries.PlayerSdk");

// A world whose spawn file holds the given rows, with the real cache behind it.
const worldWith = (core, rows) => ({
  core: {
    ...core,
    NpcSpawnDefinition: { all: () => rows.map(([id, x, y]) => ({ getId: () => id, getPosition: () => ({ getX: () => x, getY: () => y, getZ: () => 0 }) })) },
    World: { getNpcs: () => [] },
    WorldDefinition: { isMembersArea: () => false },
  },
});
const nearest = (world, kind, key, at) => nearestClusters(npcClustersFor(world, kind, NPC_CLUSTER_KINDS[kind]), [key], at);

test("a multi-NPC's spawn is found by every named form a player could see, not under \"null\" (issue #8289: Thessalia)", async (t) => {
  const s = await scenario(t, { at: [3204, 3415, 0] });
  // The cache, as the issue found it: 534 is a nameless parent of the two Thessalias; 14054 hides as -1 or shows Servius (#7460).
  assert.equal(String(s.core.NpcDefinition.forId(534).getName()), "null");
  assert.deepEqual(formsOf(s.core, 534).map((d) => d.getName()), ["Thessalia", "Thessalia"]);
  assert.deepEqual(formsOf(s.core, 14054).map((d) => d.getId()), [13694], "the hidden form (-1) is no form");
  assert.deepEqual(formsOf(s.core, 2880).map((d) => d.getName()), ["Zaff"], "a plain NPC is itself");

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
