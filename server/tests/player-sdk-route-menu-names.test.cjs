// Run after `yarn build`: node --test tests/player-sdk-route-menu-names.test.cjs
//
// The route data (Shortest Path) calls some ways by another name than the client shows: six of the rune altars' portals are "Enter
// Portal" where the loc offers "Use". The walk planned the way out, clicked nothing ("no option for \"Enter Portal\"; options: Use")
// and answered "No route" for good, so whoever went into the Water Altar never walked out.
"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const Travel = require("../plugins/player-sdk/client/navigation/Travel.PlayerSdk");

for (const [altar, from, to] of [
  ["Air", [2842, 4828, 0], [2983, 3288, 0]],
  ["Water", [2726, 4832, 0], [3182, 3162, 0]],
  ["Body", [2521, 4834, 0], [3050, 3442, 0]],
]) {
  test(`a walk leaves the ${altar} Altar by its portal`, async (t) => {
    const bot = await scenario(t, { at: from });
    const { result } = await bot.run(async (sdk) => ({
      walked: await sdk.client.actions.walkTo(to[0], to[1], 4, { z: 0 }), at: sdk.client.read.getPlayer(),
    }), { maxTicks: 60 });
    assert.equal(result.walked.success, true, JSON.stringify(result.walked).slice(0, 300));
    assert.ok(Math.max(Math.abs(result.at.x - to[0]), Math.abs(result.at.y - to[1])) <= 4, JSON.stringify([result.at.x, result.at.y]));
  });
}

// The source calls the lower Corsair Cove rock "Climb-down" too: the walk clicked the rock on top of the cliff and went round.
test("a walk goes up the Corsair Cove rocks by the lower one", async (t) => {
  const bot = await scenario(t, {
    at: [2492, 2898, 0], skills: { agility: 60 }, quests: { "Dragon Slayer I": "complete" }, attributes: { "corsair-cove:resource-entry": true },
    varbits: { corsair_cove_resource_entry: 1 }, // as a login sends it
  });
  const { result, why } = await bot.run(async (sdk) => ({
    walked: await sdk.client.actions.walkTo(2484, 2896, 1, { z: 0 }), at: sdk.client.read.getPlayer(),
  }), { maxTicks: 60 });
  assert.equal(why, null);
  assert.equal(result.walked.success, true, JSON.stringify(result.walked).slice(0, 300));
  assert.ok(Math.max(Math.abs(result.at.x - 2484), Math.abs(result.at.y - 2896)) <= 1, JSON.stringify([result.at.x, result.at.y]));
  assert.match(JSON.stringify(result.walked), /Climb-up Rocks/);
  assert.doesNotMatch(JSON.stringify(result.walked), /failed/);
});

const click = (s, menu, id, from, to) => Travel.createTravel(s.core).resolveClick(s.player, { type: "transports", from, to, menu, id });

test("the row's own object, with one way through as its only option, is clicked by that option", async (t) => {
  const s = await scenario(t, { at: [2355, 9394, 0] });
  assert.equal(click(s, "Climb-up Stairs", 25429, [2355, 9394, 0], [2458, 3185, 0]).option, "Climb up");
});

test("an option that is no way through, or goes the other way, is still not clicked", async (t) => {
  // Trollheim's boulder is roped, not pushed. This names Feldip's lower rocks (Climb-up); the upper ones beside them go down.
  const s = await scenario(t, { at: [2764, 3666, 0] });
  assert.match(click(s, "Use Rope -> Boulder", 5842, [2764, 3666, 0], [2766, 3663, 0]).error, /options: Push/);
  const rocks = await scenario(t, { at: [2489, 2898, 0] });
  const down = click(rocks, "Climb-down Rocks", 31758, [2489, 2898, 0], [2485, 2898, 0]);
  assert.deepEqual([down.thing.id, down.option], [31759, "Climb-down"]);
});
