"use strict";
// actions.walkTo follows the route it planned: a door or stair on the way is taken and the next leg walked, without planning the
// whole rest of the way again (live 2026-12-20: each transport on a route planned it all again, and route searching took 40% of the
// server with 50 bots). It plans again only when a leg fails or the player stands off the next leg.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const Travel = require("../plugins/player-sdk/client/navigation/Travel.PlayerSdk");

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

test("a walk planned before a staircase that no longer goes through is planned again once, not failed", async (t) => {
  const bot = await scenario(t, { at: ROOF });
  const { result } = await bot.run(async (sdk) => {
    let searches = 0;
    const inner = sdk.__inner ?? sdk;
    const owner = [inner, Object.getPrototypeOf(inner)].find((o) => typeof o?.[Travel.PLANNING] === "function");
    const original = owner[Travel.PLANNING];
    // The first plan's walk after its first staircase is made out of date: it ends off the floor, where no walk can get.
    owner[Travel.PLANNING] = function* (...args) {
      searches += 1;
      const route = yield* original.apply(this, args);
      if (searches === 1) {
        const i = route.legs.findIndex((l) => l.kind === "transport");
        const walk = route.legs.slice(i + 1).find((l) => l.kind === "walk");
        if (walk) walk.tiles = [walk.tiles[0], { x: walk.tiles[0].x + 40, y: walk.tiles[0].y, z: walk.tiles[0].z }];
      }
      return route;
    };
    try {
      const walked = await sdk.client.actions.walkTo(COURTYARD[0], COURTYARD[1], 1, { z: COURTYARD[2] });
      return { walked, searches, at: sdk.client.read.getPlayer() };
    } finally { owner[Travel.PLANNING] = original; }
  }, { maxTicks: 400 });
  assert.equal(result.walked.success, true, JSON.stringify(result.walked).slice(0, 300));
  assert.equal(result.at.z, 0);
  assert.equal(result.searches, 2, `planned ${result.searches} times`);
});
