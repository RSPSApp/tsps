"use strict";
// npcClusters("nameOptions", ["guard:pickpocket"]): the NPCs of a name that offer an option. Several NPC types share a name and not their
// options: Lumbridge Castle's Guards (6709) have none of a Varrock Guard's (3010: Attack, Pickpocket), and of the Dig Site's three
// Students only 3634 can be pickpocketed. With "names" alone a bot walked to Lumbridge's Guards and found no one to pickpocket (live
// probe, 2026-12-19).
const test = require("node:test");
const assert = require("node:assert/strict");
const { scenario } = require("./helpers/scenario.cjs");

test("npcClusters(\"nameOptions\"): only the NPCs of that name that offer the option (Varrock's Guard, not Lumbridge's; one Student)", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  // The scenario world spawns no NPCs of its own: these, before the clusters are built.
  const spawns = [[6709, 3221, 3222], [3010, 3210, 3382], [3634, 3348, 3424], [3632, 3363, 3397]];
  for (const [id, x, y] of spawns) {
    const npc = bot.core.PluginManager.spawnNpc({ id, x, y, z: 0, wanderRadius: 0 }, "NameOptionsTest");
    t.after(() => npc?.isRegistered?.() && bot.core.PluginManager.removeNpc(npc));
  }
  const here = { x: 3222, y: 3218, z: 0 };
  const { result } = await bot.run(async (sdk) => ({
    guardNames: sdk.data.server.npcClusters("names", ["guard"], here),
    guardPickpocket: sdk.data.server.npcClusters("nameOptions", ["guard:pickpocket"], here),
    studentNames: sdk.data.server.npcClusters("names", ["student"], here),
    studentPickpocket: sdk.data.server.npcClusters("nameOptions", ["student:pickpocket"], here),
    studentTalk: sdk.data.server.npcClusters("nameOptions", ["student:talk-to"], here),
    guardById: sdk.data.server.npcClusters("ids", ["3010"], here),
    studentsByIds: sdk.data.server.npcClusters("ids", ["3634", "3632"], here),
    noneById: sdk.data.server.npcClusters("ids", ["999999"], here),
    keys: sdk.data.server.npcClusterKeys("nameOptions"),
  }), { maxTicks: 10 });
  const tiles = (clusters) => clusters.map((c) => [c.x, c.y]);
  // "names" finds both Guards, the nearest Lumbridge's; "nameOptions" only Varrock's.
  assert.equal(result.guardNames.length, 2, JSON.stringify(result.guardNames));
  assert.ok(result.guardNames[0].distance < 10, "Lumbridge's Guard is the nearest by name");
  assert.deepEqual(tiles(result.guardPickpocket), [[3210, 3382]]);
  assert.deepEqual([tiles(result.studentPickpocket), result.studentNames.length, result.studentTalk.length], [[[3348, 3424]], 2, 2]);
  assert.ok(result.keys.includes("guard:pickpocket") && result.keys.includes("guard:attack"), "keys are name:option");
  // By id: Varrock's Guard and not the nearer one of the same name; several ids together.
  assert.deepEqual(tiles(result.guardById), [[3210, 3382]]);
  assert.deepEqual([result.studentsByIds.length, result.noneById], [2, []]);
  // The cache's own options: Lumbridge's Guard type offers no Pickpocket.
  const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
  assert.ok(!(CacheDefinitions.getNpc(6709).actions ?? []).includes("Pickpocket"));
  assert.ok((CacheDefinitions.getNpc(3010).actions ?? []).includes("Pickpocket"));
});
