// Run from server/: node --test tests/player-sdk-hollows-bridge.test.cjs
//
// The rope bridge to the Hollows in Mort Myre: its tree is climbed up onto the bridge, the bridge is walked along and the other tree climbed
// down (Bridge.InSearchOfTheMyreque.js). The route table had it as one hop from bank to bank, so a walk stopped on the bridge, where the
// map lets nobody walk, and had "No route" from there to anywhere.
"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const { PluginManager } = require("../dist/plugins/PluginManager");

const SOUTH = [3502, 3421, 0], NORTH = [3502, 3435, 0], BRIDGE = [3427, 3428, 3429, 3430];
const DONE = { "In Search of the Myreque": "complete" };

async function walks(t, from, [x, y]) {
  const bot = await scenario(t, { at: from, quests: DONE });
  PluginManager.emitPlayerLogin({ player: bot.player, username: bot.player.getUsername() }); // the bridge's varbits, and its own floor
  const { result, why } = await bot.run((sdk) => sdk.client.actions.walkTo(x, y, 1, { timeoutTicks: 120 }), { maxTicks: 160 });
  assert.ok(result, why);
  return result;
}
const crossings = (result) => result.legs.filter((leg) => leg.transport).map((leg) => leg.transport);
/** It got there by nothing but the trees, in few clicks (one that lands on the bridge a tile short of its end is followed by another). */
function crossed(result, most, from) {
  const told = `from ${from}: ${result.message} ${JSON.stringify(result.legs)}`.slice(0, 400);
  assert.ok(result.success, told);
  assert.ok(crossings(result).length <= most && crossings(result).every((menu) => menu === "Cross-bridge Tree"), told);
}

for (const [way, from, to] of [["north", SOUTH, NORTH], ["south", NORTH, SOUTH]]) {
  test(`walkTo crosses the rope bridge ${way}: up the near tree, down the far one`, async (t) => {
    const result = await walks(t, from, to);
    crossed(result, 3, from);
  });
  test(`walkTo goes on ${way} from every part of the bridge`, async (t) => {
    for (const y of BRIDGE) {
      const result = await walks(t, [3502, y, 0], to);
      crossed(result, 2, y);
    }
  });
}

test("the rope bridge is no way over before its rungs are repaired", async (t) => {
  const bot = await scenario(t, { at: SOUTH });
  PluginManager.emitPlayerLogin({ player: bot.player, username: bot.player.getUsername() });
  const legs = bot.sdk.client.queries.planTravel(NORTH[0], NORTH[1], 0).legs ?? [];
  assert.equal(legs.some((leg) => leg.kind === "transport" && leg.transport.menu === "Cross-bridge Tree"), false);
});
