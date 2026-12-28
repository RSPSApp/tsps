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

// The last three are longer than the talk before a ride may take; "Bedabin Camp" is offered as "Bedabin camp".
for (const [name, at, to] of [
  ["Nardah's side to Shantay Pass", [3380, 2894], [3304, 3125]],
  ["Sophanem to Pollnivneach", [3286, 2811], [3350, 2944]],
  ["Shantay Pass to the Bedabin Camp", [3311, 3109], [3170, 3035]],
  ["the Bedabin Camp to Shantay Pass", [3180, 3041], [3309, 3108]],
]) {
  test(`from ${name} by carpet: it walks on once the carpet is down`, async (t) => {
    const s = await scenario(t, { at: [...at, 0] });
    applySetup(s.player, { quests: { all: "complete" }, inventory: [["Coins", 1000]] }, s.core);
    const { result } = await s.run(async (sdk) => sdk.client.actions.walkTo(...to, 3, { z: 0, timeoutTicks: 600 }), { maxTicks: 900 });
    assert.equal(result.success, true, JSON.stringify(result).slice(0, 400));
    const rides = result.legs.filter(({ transport }) => transport === "Travel Rug Merchant");
    assert.ok(rides.length > 0 && rides.every(({ failed }) => !failed), JSON.stringify(rides).slice(0, 400));
  });
}
