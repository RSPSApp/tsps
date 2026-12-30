// The Blast Furnace bot (plugins/bots/bot-scripts/minigames/BlastFurnace.BotScripts.js) at the real furnace, which the dwarves work. The kit is
// the one the default plan gives a new bot. Run after `yarn build`.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { loadNpcDefinitions } = require("./helpers/seeded-fights.cjs");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const spawns = require("../data/definitions/npc-spawns.json");

const SCRIPT = "blast_furnace";
const ROOM = [1948, 4957, 0];

before(async () => {
  await boot();
  loadNpcDefinitions();
  const { PluginManager } = require("../dist/plugins/PluginManager");
  // The dwarves work the furnace on a world tagged for it, as the default one is.
  const world = PluginManager.getCoreApi().WorldDefinition;
  const { hasGlobalWorldTag } = world;
  world.hasGlobalWorldTag = (tag) => tag === "blast-furnace" || hasGlobalWorldTag(tag);
  for (const { id, name, x, y, level = 0, wanderRadius = 5 } of spawns) if (name === "Blast Furnace Foreman") PluginManager.spawnNpc({ id, x, y, z: level, wanderRadius }, "BlastFurnaceBot");
});

async function smelt(t, { seed = 1, at = ROOM, params = {}, setup = {}, kit = true, maxTicks = 6000 }) {
  const s = await scenario(t, { at, seed });
  if (kit) for (const part of Plan.expandSetup({ script: SCRIPT, params: {} })) applySetup(s.player, part, s.core);
  applySetup(s.player, setup, s.core);
  const experience = () => s.sdk.client.read.getSkill("smithing").experience;
  const before = experience();
  const run = await s.runScript(SCRIPT, params, { maxTicks });
  t.diagnostic(`${run.status} in ${run.ticks} ticks, ${experience() - before} experience ${run.error ?? ""}; ${run.logs.join("; ")}`);
  return { run, player: s.player, gained: experience() - before };
}

test("from Lumbridge it finds the furnace, pays the dwarves and makes 84 runite bars", async (t) => {
  const { run, gained } = await smelt(t, { at: [3222, 3218, 0], params: { bars: 84 } });
  assert.equal(run.status, "finished", run.error);
  assert.match(run.logs.at(-1), /^Took 28 runite bars, 84 bars in all$/);
  assert.ok(gained >= 84 * 50, `${gained} experience`);
});

for (const bar of ["Bronze bar", "Steel bar", "Gold bar"]) {
  test(`${bar}s, without gloves: it waits for them to cool`, async (t) => {
    const { run } = await smelt(t, { kit: false, params: { bar }, setup: { skills: { smithing: 60 }, bank: [["Copper ore", 40], ["Tin ore", 40], ["Iron ore", 40], ["Gold ore", 40], ["Coal", 40], ["Coins", 50000]] } });
    assert.equal(run.status, "finished", run.error);
    assert.equal(run.logs.at(-1), "Out of ore after 40 bars");
  });
}

test("under 60 smithing it pays the foreman first", async (t) => {
  const { run, player } = await smelt(t, { kit: false, params: { bar: "Iron bar" }, setup: { skills: { smithing: 30 }, bank: [["Iron ore", 56], ["Coins", 50000]] } });
  assert.equal(run.status, "finished", run.error);
  assert.equal(run.logs.at(-1), "Out of ore after 56 bars");
  assert.ok(player.getAttribute("blast-furnace").permitUntil > Date.now(), "the foreman's ten minutes");
});

test("without coins or without ore it says so and stops", async (t) => {
  const poor = await smelt(t, { kit: false, setup: { skills: { smithing: 60 }, bank: [["Iron ore", 28]] } });
  assert.deepEqual(poor.run.logs, ["It has no coins to pay the dwarves"]);
  const empty = await smelt(t, { kit: false, setup: { skills: { smithing: 60 }, bank: [["Coins", 50000]] } });
  assert.deepEqual(empty.run.logs, ["It has no ore it can smelt"]);
});

test("a last bar on its own, which goes to the pack without being asked for, is counted too", async (t) => {
  const { run } = await smelt(t, { kit: false, params: { bar: "Iron bar" }, setup: { skills: { smithing: 60 }, bank: [["Iron ore", 29], ["Coins", 50000]] } });
  assert.equal(run.status, "finished", run.error);
  assert.ok(run.logs.includes("Took 1 iron bar, 29 bars in all"), run.logs.join("; "));
  assert.equal(run.logs.at(-1), "Out of ore after 29 bars");
});
