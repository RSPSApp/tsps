"use strict";
// planTravel down a ladder to a dungeon (y + 6400): from beside the Taverley Dungeon ladder the plain distance made every step north
// look like progress towards a goal under it, so the search ran out of expansions north of the ladder and answered no-route.
const test = require("node:test");
const assert = require("node:assert/strict");
const { scenario } = require("./helpers/scenario.cjs");

test("planTravel finds the way down the Taverley Dungeon ladder to the Cauldron of Thunder", async (t) => {
  const bot = await scenario(t, { at: [2884, 3400, 0] });
  const below = bot.sdk.client.queries.planTravel(2884, 9798, 0);
  assert.equal(below.result, "planned", JSON.stringify(below));
  assert.ok(below.legs.some((leg) => leg.kind === "transport" && /^Climb-down Ladder$/i.test(leg.transport.menu)), JSON.stringify(below.legs));
  const cauldron = bot.sdk.client.queries.planTravel(2893, 9831, 0);
  assert.equal(cauldron.result, "planned", JSON.stringify(cauldron));
  // Surface routes are unchanged: the fold only lowers the estimate for a goal on the other side of 6400.
  assert.equal(bot.sdk.client.queries.planTravel(2900, 3420, 0).result, "planned");
});
