// The Giants' Foundry bot (plugins/bots/bot-scripts/minigames/GiantsFoundry.BotScripts.js) at the real foundry, with the real Kovac. The kit is
// the one the default plan gives a new bot. Run after `yarn build`.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { loadNpcDefinitions } = require("./helpers/seeded-fights.cjs");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const spawns = require("../data/definitions/npc-spawns.json");

const SCRIPT = "giants_foundry";
const FOUNDRY = [3366, 11490, 0];
const SEEDS = 3;
const SWORDS = 3;

before(async () => {
  await boot();
  loadNpcDefinitions();
  const { PluginManager } = require("../dist/plugins/PluginManager");
  for (const { id, name, x, y, level = 0, wanderRadius = 5 } of spawns) if (name === "Kovac") PluginManager.spawnNpc({ id, x, y, z: level, wanderRadius }, "GiantsFoundryBot");
});

async function forge(t, { seed = 1, at = FOUNDRY, params = {}, setup = {}, kit = true, maxTicks = 6000 }) {
  const s = await scenario(t, { at, seed });
  if (kit) for (const part of Plan.expandSetup({ script: SCRIPT, params: {} })) applySetup(s.player, part, s.core);
  applySetup(s.player, { quests: { all: "complete" }, ...setup }, s.core);
  const run = await s.runScript(SCRIPT, params, { maxTicks });
  const reputation = s.player.getAttribute("giants-foundry:reputation") ?? 0;
  t.diagnostic(`seed ${seed}: ${run.status} in ${run.ticks} ticks, ${reputation} reputation ${run.error ?? ""}; ${run.logs.join("; ")}`);
  return { run, player: s.player, reputation };
}

test(`it makes ${SWORDS} good swords, on ${SEEDS} of ${SEEDS} seeds`, async (t) => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { run, reputation } = await forge(t, { seed, params: { swords: SWORDS } });
    assert.equal(run.status, "finished", run.error);
    assert.equal(run.logs.length, SWORDS);
    assert.ok(reputation >= SWORDS * 70, `${reputation} reputation`);
  }
});

test("from Al Kharid it walks into the cave", async (t) => {
  const { run } = await forge(t, { at: [3293, 3174, 0], params: { swords: 1 } });
  assert.equal(run.status, "finished", run.error);
});

test("a beginner without gloves, with a sword in hand, cools the preform with water", async (t) => {
  const { run } = await forge(t, { kit: false, setup: { skills: { smithing: 15 }, equipment: ["Bronze longsword"], bank: [["Iron bar", 28], ["Bucket of water", 1]] } });
  assert.equal(run.status, "finished", run.error);
  assert.match(run.logs[0], /^Sword 1/);
  assert.equal(run.logs.at(-1), "Out of bars after 1 sword");
});

test("without the bars for a sword it says so and stops", async (t) => {
  const { run } = await forge(t, { kit: false, setup: { skills: { smithing: 75 }, bank: [["Mithril bar", 13]] } });
  assert.deepEqual(run.logs, ["It has not the 28 bars a sword takes"]);
});
