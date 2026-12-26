// Run from server/: node --test tests/player-sdk-walk-carpet.test.cjs
//
// A magic carpet passes within reach of its landing while still in the air. walkTo took that for the landing, planned on from over a cliff
// by Pollnivneach and gave up with "No route from (3356, 2937, 0)" (a gnome's delivery to Wingstone, 2026-12-26).
"use strict";
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { boot, scenario } = require("./helpers/scenario.cjs");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const spawns = require("../data/definitions/npc-spawns.json");

before(async () => {
  await boot();
  const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
  new NpcDefinitionLoader().load();
  const { PluginManager } = require("../dist/plugins/PluginManager");
  for (const { id, name, x, y, level = 0 } of spawns) if (/^Rug Merchant$/i.test(name)) PluginManager.spawnNpc({ id, x, y, z: level, wanderRadius: 0 }, "WalkCarpet");
});

test("from Nardah's side to Shantay Pass by carpet: it walks on once the carpet is down", async (t) => {
  const s = await scenario(t, { at: [3380, 2894, 0] });
  applySetup(s.player, { quests: { all: "complete" }, inventory: [["Coins", 1000]] }, s.core);
  const { result } = await s.run(async (sdk) => sdk.client.actions.walkTo(3304, 3125, 3, { z: 0, timeoutTicks: 600 }), { maxTicks: 900 });
  assert.equal(result.success, true, JSON.stringify(result).slice(0, 400));
  const ride = result.legs.find(({ transport }) => transport === "Travel Rug Merchant");
  assert.ok(ride && !ride.failed, "it took the carpet");
});
