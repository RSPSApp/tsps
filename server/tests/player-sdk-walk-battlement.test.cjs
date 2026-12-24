// Run from server/: node --test tests/player-sdk-walk-battlement.test.cjs
//
// Watchtower: from Gu'Tanoth's market the way to the broken bridge is over the Battlement (2832) at 2507,3011-3012, once the ogre
// guards beside it have their rock cake (Watchtower.Quest climbBattlement). The planner had no row for it, so a player who had
// left the city found no route back to the bridge.
"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

const GUARDS_ASKED = 3120; // watchtower_gate_chat_3
const GUARDS_FED = 1 << 11; // State.Watchtower BITS.MARKET_GIVEN
const BRIDGE = [2530, 3026];

const atTheGate = async (t, asked) => {
  const bot = await scenario(t, { at: [2500, 3063, 0], quests: { Watchtower: 4 } });
  if (asked) {
    bot.player.setAttribute("quest.watchtower.bits", GUARDS_FED);
    bot.player.getPacketSender().sendVarbit(GUARDS_ASKED, 1);
  }
  return bot;
};

test("walkTo goes through the city gate and over the battlement to the broken bridge", async (t) => {
  const bot = await atTheGate(t, true);
  const { result, why } = await bot.run(async (sdk) => {
    const walked = await sdk.client.actions.walkTo(...BRIDGE, 1, { timeoutTicks: 250 });
    const me = sdk.client.read.getPlayer();
    return { walked, at: [me.x, me.y] };
  }, { maxTicks: 400 });
  assert.ok(result, why);
  assert.equal(result.walked.success, true, JSON.stringify(result.walked).slice(0, 500));
  assert.ok(Math.abs(result.at[0] - BRIDGE[0]) <= 1 && Math.abs(result.at[1] - BRIDGE[1]) <= 1, String(result.at));
});

test("before the guards have asked for their gift there is no way over it", async (t) => {
  const bot = await atTheGate(t, false);
  assert.notEqual(bot.sdk.client.queries.planTravel(...BRIDGE, 0).result, "planned");
});
