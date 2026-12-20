"use strict";
// planTravel's `reach`: a banker stands behind its booth, two tiles from where a player stands to talk to it. A route to the banker's
// tile within the default 1 tile never arrives, and the search runs until its cap (live 2026-12-18: 13-18 s of ticks per such search
// for Living Player bots choosing a bank from Port Sarim).
const test = require("node:test");
const assert = require("node:assert/strict");
const { scenario } = require("./helpers/scenario.cjs");

const BANKER = [3090, 3243, 0]; // a Draynor Village banker, behind the booths

test("planTravel with reach ends beside the booth for a banker behind it; without it there is no route", async (t) => {
  const bot = await scenario(t, { at: [3045, 3235, 0] });
  const plain = bot.sdk.client.queries.planTravel(...BANKER);
  assert.equal(plain.result, "no-route", "the banker's tile is behind the booth: within 1 tile there is nowhere to stand");
  const reached = bot.sdk.client.queries.planTravel(...BANKER, { reach: 2 });
  assert.equal(reached.result, "planned", JSON.stringify(reached));
  const last = reached.legs.at(-1).tiles?.at(-1) ?? reached.legs.at(-1).arrive;
  assert.ok(Math.max(Math.abs(last.x - BANKER[0]), Math.abs(last.y - BANKER[1])) <= 2, JSON.stringify(last));
  // The no-route above is remembered per reach, so it does not answer the reach query, nor the other way round.
  assert.equal(bot.sdk.client.queries.planTravel(...BANKER).result, "no-route");
  // exact wins over reach; a reach that is not a whole number of tiles is the default.
  assert.equal(bot.sdk.client.queries.planTravel(...BANKER, { exact: true, reach: 2 }).result, "no-route");
  assert.equal(bot.sdk.client.queries.planTravel(...BANKER, { reach: "2" }).result, "no-route");
  // A tile one can stand on plans the same with or without it.
  assert.equal(bot.sdk.client.queries.planTravel(3092, 3245, 0, { reach: 2 }).result, "planned");
});
