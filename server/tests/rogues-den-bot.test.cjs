// The Rogues' Den bot (plugins/bots/bot-scripts/minigames/RoguesDen.BotScripts.js) in the real maze: Brian's leave, the way over every obstacle,
// the last guard and a safe. The kit is the one the default plan gives a new bot. Run after `yarn build`.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { loadNpcDefinitions } = require("./helpers/seeded-fights.cjs");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");

const SCRIPT = "rogues_den";
const SEEDS = 4;
const RUNS = 5;
/** Of all runs: a safe opens for about two in three at this level, by the Wiki's roll. */
const LEAST_FOUND = 8;

before(async () => {
  await boot();
  loadNpcDefinitions();
  require("../plugins/minigames/roguesden/Common.RoguesDen").scan();
  require("../plugins/minigames/roguesden/Lobby.RoguesDen").spawnItems();
  const { PluginManager } = require("../dist/plugins/PluginManager");
  const den = ({ x, y, level = 0 }) => level === 1 && x >= 2944 && x <= 3071 && y >= 4958 && y <= 5119;
  for (const { id, x, y, wanderRadius = 5 } of require("../data/definitions/npc-spawns.json").filter(den)) PluginManager.spawnNpc({ id, x, y, z: 1, wanderRadius }, "RoguesDenBot");
});

async function runs(t, { seed, count, skills }) {
  const s = await scenario(t, { at: [3056, 4984, 1], seed });
  for (const part of Plan.expandSetup({ script: SCRIPT, params: {} })) applySetup(s.player, part, s.core);
  if (skills) applySetup(s.player, { skills }, s.core);
  const run = await s.runScript(SCRIPT, { runs: count }, { maxTicks: count * 900 });
  const { prizes } = s.sdk.data.server.bossFight("Rogues' Den");
  const banked = s.player.getBank(0).getValidItems().filter((item) => prizes.includes(item.getDefinition().getName())).reduce((sum, item) => sum + item.getAmount(), 0);
  return { run, banked, early: run.logs.filter((line) => line.includes("out at step")) };
}

test(`every run gets through the maze to a safe, and what it finds goes to the bank, on ${SEEDS} of ${SEEDS} seeds`, async (t) => {
  let found = 0;
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { run, banked, early } = await runs(t, { seed, count: RUNS });
    t.diagnostic(`seed ${seed}: ${banked} banked in ${run.ticks} ticks; ${run.logs.join("; ")}`);
    assert.equal(run.status, "finished", run.error);
    assert.equal(run.logs.length, RUNS);
    assert.deepEqual(early, []);
    assert.ok(run.logs.at(-1).endsWith(`${banked} found in all`), `${banked} in the bank`);
    found += banked;
  }
  assert.ok(found >= LEAST_FOUND, `${found} of ${SEEDS * RUNS}`);
});

test("at the least levels the maze asks for, it still gets to the safe", async (t) => {
  const { run, early } = await runs(t, { seed: 1, count: 2, skills: { thieving: 50, agility: 50 } });
  assert.equal(run.status, "finished", run.error);
  assert.deepEqual(early, [], run.logs.join("; "));
});

test("a level short, it does not go in", async (t) => {
  const { run } = await runs(t, { seed: 1, count: 1, skills: { agility: 49 } });
  assert.deepEqual(run.logs, ["The maze asks for 50 agility"]);
});
