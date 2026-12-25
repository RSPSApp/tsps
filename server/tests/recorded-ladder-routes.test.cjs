// Run after `yarn build`: node --test tests/recorded-ladder-routes.test.cjs
//
// The ladders, stairs, caves and trapdoors that work from their recordings (plugins/world/data/loc-teleports.json) and that the
// Shortest Path tables lack are ways the planner knows as well, and so are the gangplanks of the ships that land on their deck.
// Each is taken here by the walk a player's bot makes.
"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

const recorded = require("../plugins/world/data/loc-teleports.json").locs;
const added = require("../scripts/shortest-path-corrections.json").corrections
  .filter((row) => row.added && (row.menu === "Cross Gangplank"
    || recorded.some((loc) => loc.id === row.id && [loc, ...(loc.sides ?? [])].some((way) => String(way.to) === String(row.to)))));

test("the recorded ladders added to the routes take the player where they lead", async (t) => {
  assert.ok(added.length > 200, `${added.length} rows`);
  const stuck = [];
  for (const { from, to, menu, id } of added) {
    const bot = await scenario(t, { at: from });
    const { result, why } = await bot.run(async (sdk) => {
      const walked = await sdk.client.actions.walkTo(to[0], to[1], 2, { z: to[2], timeoutTicks: 40 });
      const me = sdk.client.read.getPlayer();
      return { ok: walked.success, message: walked.message ?? walked.reason, at: [me.x, me.y, me.z ?? me.plane], said: sdk.client.read.getMessages?.().slice(-1)[0]?.text };
    }, { maxTicks: 60 });
    if (!result?.ok) stuck.push(`${menu} ${id} ${from} > ${to}: ${why ?? ""} ${JSON.stringify(result ?? null).slice(0, 260)}`);
  }
  assert.deepEqual(stuck, []);
});
