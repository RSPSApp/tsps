"use strict";
// actions.walkTo follows the route it planned: a door or stair on the way is taken and the next leg walked, without planning the
// whole rest of the way again (live 2026-12-20: each transport on a route planned it all again, and route searching took 40% of the
// server with 50 bots). It plans again only when a leg fails or the player stands off the next leg.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const Travel = require("../plugins/player-sdk/Travel.PlayerSdk");

// Lumbridge Castle's top floor down to the courtyard: two staircases (transports) and the walks between them.
const ROOF = [3209, 3220, 2], COURTYARD = [3222, 3218, 0];

test("walking down two staircases plans the route once", async (t) => {
  const bot = await scenario(t, { at: ROOF });
  const { result } = await bot.run(async (sdk) => {
    const route = sdk.client.queries.planTravel(...COURTYARD);
    let searches = 0;
    const inner = sdk.__inner ?? sdk;
    const owner = [inner, Object.getPrototypeOf(inner)].find((o) => typeof o?.[Travel.PLANNING] === "function");
    const original = owner[Travel.PLANNING];
    owner[Travel.PLANNING] = function (...args) { searches += 1; return original.apply(this, args); };
    try {
      const walked = await sdk.client.actions.walkTo(COURTYARD[0], COURTYARD[1], 1, { z: COURTYARD[2] });
      return { transports: route.legs.filter((l) => l.kind === "transport").length, walked, searches, at: sdk.client.read.getPlayer() };
    } finally { owner[Travel.PLANNING] = original; }
  }, { maxTicks: 300 });
  assert.ok(result.transports >= 2, `the route takes ${result.transports} staircases`);
  assert.equal(result.walked.success, true, JSON.stringify(result.walked).slice(0, 300));
  assert.equal(result.at.z, 0);
  assert.equal(result.searches, 1, `planned ${result.searches} times`);
});
