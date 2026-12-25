// Run from server/: node --test tests/player-sdk-walk-into-a-way.test.cjs
//
// Some ways have nothing to click: whoever steps on the next tile is taken through. The Temple of Light's entrance is one (an invisible
// wall, 38848, behind a beam; areas/TempleOfLight.plugin.js), and a walk to anywhere in the temple found "No route". After Mourning's
// End Part II only a player carrying the crystal trinket (6653) gets in (Wiki).
"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

const CAVES = [1925, 4639, 0], TEMPLE = [1905, 4639, 0], TRINKET = 6653;

const walk = async (bot, [x, y]) => {
  const { result, why } = await bot.run(async (sdk) => {
    const walked = await sdk.client.actions.walkTo(x, y, 0, { timeoutTicks: 60 });
    const me = sdk.client.read.getPlayer();
    return { walked, at: [me.x, me.y, me.z] };
  }, { maxTicks: 90 });
  assert.ok(result, why);
  return result;
};
const said = ({ walked, at }) => `${at} ${JSON.stringify(walked).slice(0, 500)}`;

test("walkTo goes into the Temple of Light through its beam, and out again", async (t) => {
  const bot = await scenario(t, { at: CAVES, quests: { "Mourning's End Part II": 2 } });
  const into = await walk(bot, TEMPLE);
  assert.ok(into.walked.success, said(into));
  assert.deepEqual(into.at, TEMPLE);
  const out = await walk(bot, CAVES);
  assert.ok(out.walked.success, said(out));
  assert.deepEqual(out.at, CAVES);
});

test("after the quest the way in needs the crystal trinket, and the way out does not", async (t) => {
  const refused = await walk(await scenario(t, { at: CAVES, quests: { "Mourning's End Part II": "complete" } }), TEMPLE);
  assert.equal(refused.walked.reason, "needs_requirements", said(refused));
  assert.deepEqual(refused.at, CAVES);
  const carrying = await walk(await scenario(t, { at: CAVES, quests: { "Mourning's End Part II": "complete" }, inventory: [{ id: TRINKET, amount: 1 }] }), TEMPLE);
  assert.ok(carrying.walked.success, said(carrying));
  const out = await walk(await scenario(t, { at: TEMPLE, quests: { "Mourning's End Part II": "complete" } }), CAVES);
  assert.ok(out.walked.success, said(out));
});
