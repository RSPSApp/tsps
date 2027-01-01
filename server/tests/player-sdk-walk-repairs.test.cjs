// Run from server/: node --test tests/player-sdk-walk-repairs.test.cjs
//
// Three ways walkTo could not take, or took twice as long: the lighthouse's Top-floor and Bottom-floor, the rockslide into the Mountain
// Camp, whose guard has his say first, and the Crabclaw Caves' tunnel, which a player is done with once The Depths of Despair is.
"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

async function walk(t, setup, [x, y, z = 0], timeoutTicks = 60) {
  const bot = await scenario(t, { ...setup, seed: 1 });
  const { result, why } = await bot.run(async (sdk) => {
    const start = sdk.client.read.tick();
    const walked = await sdk.client.actions.walkTo(x, y, 0, { z, timeoutTicks });
    const me = sdk.client.read.getPlayer();
    return { walked, ticks: sdk.client.read.tick() - start, at: [me.x, me.y, me.z] };
  }, { maxTicks: timeoutTicks + 60 });
  assert.ok(result, why);
  return { ...result, seen: JSON.stringify(result.walked).slice(0, 700), bot };
}
const transports = ({ walked }) => walked.legs.filter((leg) => leg.transport);

for (const [name, at, to, menu] of [
  ["to the top", [2508, 3640, 0], [2505, 3641, 2], "Top-floor Staircase"],
  ["to the ground", [2505, 3641, 2], [2506, 3642, 0], "Bottom-floor Staircase"],
]) {
  test(`walkTo goes ${name} of the lighthouse in one climb`, async (t) => {
    const went = await walk(t, { at, quests: { "Horror from the Deep": "complete" } }, to);
    assert.deepEqual(went.at, to, went.seen);
    assert.deepEqual(transports(went), [{ transport: menu }], went.seen);
    assert.ok(went.ticks <= 10, `${went.ticks} ticks`);
  });
}

for (const [name, at, to] of [["into", [2761, 3656, 0], [2761, 3661, 0]], ["out of", [2761, 3661, 0], [2761, 3656, 0]]]) {
  test(`walkTo climbs the rockslide ${name} the Mountain Camp once the guard has had his say`, async (t) => {
    const went = await walk(t, { at, quests: { "Mountain Daughter": "complete" } }, to);
    assert.equal(went.walked.success, true, went.seen);
    assert.deepEqual(went.at, to);
    assert.deepEqual(transports(went), [{ transport: "Climb-over Rockslide" }], went.seen);
    assert.ok(went.ticks <= 20, `${went.ticks} ticks`);
  });
}

test("walkTo says what the Crabclaw Caves' tunnel needs, and does not click it after the quest", async (t) => {
  const TUNNEL = [1677, 9747, 0];
  const went = await walk(t, { at: [1673, 9801, 0], quests: { "The Depths of Despair": "complete" } }, TUNNEL);
  assert.equal(went.walked.reason, "needs_requirements", went.seen);
  assert.match(went.walked.message, /Climb-down Tunnel entrance/);
  assert.equal(went.bot.sdk.client.read.getDialog(), null, "nobody was asked");
});

test("the tunnel is planned from the Envoy to the end of the quest, and not before", async (t) => {
  const READ_BOOK = 4, COMPLETE = 9;
  for (let stage = READ_BOOK - 1; stage <= COMPLETE; stage++) {
    const bot = await scenario(t, { at: [1673, 9801, 0], quests: { "The Depths of Despair": stage } });
    const { result } = bot.sdk.client.queries.planTravel(1677, 9747, 0);
    assert.equal(result === "planned", stage >= READ_BOOK && stage < COMPLETE, `stage ${stage}: ${result}`);
  }
});

test("walkTo goes in and out of the Crabclaw Caves from the moment the Envoy is read", async (t) => {
  // The varbit is 4 as the player first climbs in and 6 until they are down the tunnel (rsprox.com d174517363d44f45a4cc72e23763a6b9
  // ticks 1998-2267); the route planner's source asks for 7.
  const READ_BOOK = 4, WOODLAND = [1645, 3451, 0], CAVES = [1646, 9848, 0];
  const quests = { "The Depths of Despair": READ_BOOK };
  const went = await walk(t, { at: WOODLAND, quests }, CAVES);
  assert.deepEqual(went.at, CAVES, went.seen);
  assert.deepEqual(transports(went), [{ transport: "Enter Cave" }], went.seen);
  const { result, why } = await went.bot.run((sdk) => sdk.client.actions.walkTo(WOODLAND[0], WOODLAND[1], 0, { z: 0, timeoutTicks: 60 }), { maxTicks: 120 });
  assert.equal(result?.success, true, why ?? JSON.stringify(result));
  const before = await walk(t, { at: WOODLAND, quests: { "The Depths of Despair": READ_BOOK - 1 } }, CAVES);
  assert.equal(before.walked.reason, "needs_requirements", before.seen);
});
