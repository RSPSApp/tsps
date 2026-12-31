// Run after `yarn build`: node --test tests/recorded-ladder-routes.test.cjs
//
// The ladders, stairs, caves and trapdoors that work from plugins/world/data/loc-teleports.json (each says whether it was recorded) and that the
// Shortest Path tables lack are ways the planner knows as well, and so are the gangplanks of the ships that land on their deck.
// Each is taken here by the walk a player's bot makes, which has to end on the very tile the way leads to.
"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

const recorded = require("../plugins/world/data/loc-teleports.json").locs;
const added = require("../scripts/shortest-path-corrections.json").corrections
  .filter((row) => row.added && (row.menu === "Cross Gangplank"
    || recorded.some((loc) => loc.id === row.id && [loc, ...(loc.sides ?? [])].some((way) => String(way.to) === String(row.to)))));

/** The caves that turn away whoever wears nothing over their face. */
const MASKED = [30176];
/** The quest whose stage each varbit keeps that a way asks for. */
const QUEST_OF_VARBIT = { 16663: "The Final Dawn" };
const questFor = ({ quests, varbits }) => quests ?? QUEST_OF_VARBIT[parseInt(varbits, 10)];
const ROPE = "Shadows of Custodia";

test("the ladders added to the routes take the player where they lead", async (t) => {
  assert.ok(added.length > 150, `${added.length} rows`); // those the source lacks: a row it takes over leaves the corrections
  const stuck = [];
  for (const { from, to, menu, id, added: needs } of added) {
    const bot = await scenario(t, { at: from, equipment: MASKED.includes(id) ? ["Facemask"] : [], ...(questFor(needs) ? { quests: { [questFor(needs)]: "complete" } } : {}) });
    const { result, why } = await bot.run(async (sdk) => {
      const walked = await sdk.client.actions.walkTo(to[0], to[1], 0, { z: to[2], timeoutTicks: 40 });
      const me = sdk.client.read.getPlayer();
      return { ok: walked.success, message: walked.message ?? walked.reason, at: [me.x, me.y, me.z ?? me.plane], said: sdk.client.read.getMessages?.().slice(-1)[0]?.text };
    }, { maxTicks: 60 });
    if (!result?.ok || String(result.at) !== String(to)) stuck.push(`${menu} ${id} ${from} > ${to}: ${why ?? ""} ${JSON.stringify(result ?? null).slice(0, 260)}`);
  }
  assert.deepEqual(stuck, []);
});

test("the Ardougne Sewers are left by their ladder from where the manhole lands, the manhole closed", async (t) => {
  const bot = await scenario(t, { at: [2631, 9694, 0] });
  const { result } = await bot.run(async (sdk) => {
    const walked = await sdk.client.actions.walkTo(2632, 3295, 0, { z: 0, timeoutTicks: 40 });
    const me = sdk.client.read.getPlayer();
    return { ok: walked.success === true, at: [me.x, me.y, me.z ?? me.plane] };
  }, { maxTicks: 60 });
  assert.deepEqual(result, { ok: true, at: [2632, 3295, 0] });
});

// The Stalker Den's rope has a loc at each end, 57275 west and 57276 east, and only the near one can be reached.
test("the Stalker Den's rope is climbed from its near end both ways, once Shadows of Custodia is done", async (t) => {
  const data = require("../plugins/agent/data/transports.json");
  const WEST = [1259, 9758, 0], EAST = [1262, 9758, 0];
  const between = Object.values(data.transports).flat().filter(([from, to]) => [String(from), String(to)].sort().join() === [String(WEST), String(EAST)].sort().join());
  assert.deepEqual(between.map((row) => [String(row[0]), row[3], row[data.columns.indexOf("quests")]]).sort(), [[String(WEST), 57275, ROPE], [String(EAST), 57276, ROPE]]);
  for (const done of [true, false]) for (const [from, to] of [[WEST, EAST], [EAST, WEST]]) {
    const bot = await scenario(t, { at: from, ...(done ? { quests: { [ROPE]: "complete" } } : {}) });
    const { result } = await bot.run(async (sdk) => {
      const walked = await sdk.client.actions.walkTo(to[0], to[1], 0, { z: to[2], timeoutTicks: 40 });
      const me = sdk.client.read.getPlayer();
      return { ok: walked.success === true, at: [me.x, me.y, me.z ?? me.plane] };
    }, { maxTicks: 60 });
    assert.equal(result?.ok, done, `${from} > ${to}, quest ${done ? "done" : "not done"}: ${JSON.stringify(result)}`);
    assert.equal(String(result.at) === String(to), done);
  }
});
