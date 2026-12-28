// Run from server/: node --test tests/player-sdk-walk-phasmatys-toll.test.cjs
//
// Port Phasmatys' energy barriers (16105) take 2 ecto-tokens from a player who wears a ghostspeak amulet, until Necrovarus has been
// commanded (Ghosts Ahoy's varbit 217 at 7); the way out is free (Wiki, Energy Barrier). The planner had them free both ways, so a
// player without tokens was sent to a barrier that would not let them by, though a charter ship goes there.
"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

const TEMPLE = [3659, 3512, 0], TOWN = [3659, 3504, 0], TOKENS = 4278, AMULET = 552, MORYTANIA_LEGS_2 = 13113;

const walk = async (bot, [x, y]) => {
  const { result, why } = await bot.run(async (sdk) => {
    const walked = await sdk.client.actions.walkTo(x, y, 0, { timeoutTicks: 60 });
    const me = sdk.client.read.getPlayer();
    return { walked, at: [me.x, me.y] };
  }, { maxTicks: 90 });
  assert.ok(result, why);
  return result;
};
const said = (walked) => JSON.stringify(walked).slice(0, 500);

test("without tokens the way into Port Phasmatys is not through the barrier", async (t) => {
  const { walked } = await walk(await scenario(t, { at: TEMPLE }), TOWN);
  assert.equal(walked.reason, "needs_requirements", said(walked));
});

test("with the toll and the amulet it is, and out again is free", async (t) => {
  const bot = await scenario(t, { at: TEMPLE, inventory: [{ id: TOKENS, amount: 2 }], equipment: [{ id: AMULET, amount: 1 }] });
  const into = await walk(bot, TOWN);
  assert.equal(into.walked.success, true, said(into.walked));
  assert.deepEqual(into.at, TOWN.slice(0, 2));
  assert.equal(bot.player.getInventory().getAmount(TOKENS), 0, "paid");
  const out = await walk(bot, TEMPLE);
  assert.equal(out.walked.success, true, said(out.walked));
});

test("with the amulet carried, not worn, the way in is not through the barrier; Morytania legs worn do as well", async (t) => {
  const carried = await walk(await scenario(t, { at: TEMPLE, inventory: [{ id: TOKENS, amount: 5 }, { id: AMULET, amount: 1 }] }), TOWN);
  assert.equal(carried.walked.reason, "needs_requirements", said(carried.walked));
  assert.deepEqual(carried.at, TEMPLE.slice(0, 2));
  const legs = await scenario(t, { at: TEMPLE, inventory: [{ id: TOKENS, amount: 2 }], equipment: [{ id: MORYTANIA_LEGS_2, amount: 1 }] });
  const worn = await walk(legs, TOWN);
  assert.equal(worn.walked.success, true, said(worn.walked));
});

test("with Necrovarus commanded nothing is asked", async (t) => {
  const { walked, at } = await walk(await scenario(t, { at: TEMPLE, quests: { "Ghosts Ahoy": 7 } }), TOWN);
  assert.equal(walked.success, true, said(walked));
  assert.deepEqual(at, TOWN.slice(0, 2));
});

test("once Ghosts Ahoy is done the barrier offers only Pass, and the way out is still through it", async (t) => {
  const { walked, at } = await walk(await scenario(t, { at: TOWN, quests: { "Ghosts Ahoy": 8 } }), TEMPLE);
  assert.equal(walked.success, true, said(walked));
  assert.deepEqual(at, TEMPLE.slice(0, 2));
});
