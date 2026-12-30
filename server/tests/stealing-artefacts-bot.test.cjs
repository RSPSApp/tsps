// The stealing artefacts bot (plugins/bots/bot-scripts/minigames/StealingArtefacts.BotScripts.js) in the real port, with its guards and Captain
// Khaled. The kit is the one the default plan gives a new bot. Run after `yarn build`.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { loadNpcDefinitions } = require("./helpers/seeded-fights.cjs");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");

const SCRIPT = "stealing_artefacts";
const SEEDS = 4;
/** Each seed must complete two deliveries, including any retries after a catch. */
const ARTEFACTS = 2;
const MOST_TICKS = 10000;

before(async () => {
  await boot();
  loadNpcDefinitions();
  const { PluginManager } = require("../dist/plugins/PluginManager");
  const port = ({ x, y }) => x >= 1725 && x <= 1860 && y >= 3700 && y <= 3800;
  for (const { id, x, y, level = 0, wanderRadius = 5 } of require("../data/definitions/npc-spawns.json").filter(port)) PluginManager.spawnNpc({ id, x, y, z: level, wanderRadius }, "StealingArtefactsBot");
});

async function steal(t, { seed, artefacts = ARTEFACTS, setup = {}, without = null, maxTicks = MOST_TICKS }) {
  const s = await scenario(t, { at: [1840, 3754, 0], seed });
  for (const part of Plan.expandSetup({ script: SCRIPT, params: {} })) applySetup(s.player, part, s.core);
  applySetup(s.player, setup, s.core);
  if (without) s.player.getInventory().deleteNumber(s.core.ItemIdentifiers[without], 1);
  const run = await s.runScript(SCRIPT, { artefacts }, { maxTicks });
  t.diagnostic(`seed ${seed}: ${run.status} in ${run.ticks} ticks ${run.error ?? ""}; ${run.logs.join("; ")}`);
  return { run, coins: s.player.getInventory().getAmount(s.core.ItemIdentifiers.COINS) };
}

test(`it brings Khaled ${ARTEFACTS} artefacts, on ${SEEDS} of ${SEEDS} seeds`, async (t) => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { run, coins } = await steal(t, { seed });
    assert.equal(run.status, "finished", run.error);
    assert.ok(coins >= ARTEFACTS * 500, `seed ${seed}: ${coins} coins`);
  }
});

test("a level short, or without a lockpick, it says so and stops", async (t) => {
  const short = await steal(t, { seed: 1, setup: { skills: { thieving: 48 } } });
  assert.deepEqual(short.run.logs, ["Captain Khaled asks for 49 thieving"]);
  const bare = await steal(t, { seed: 1, without: "LOCKPICK" });
  assert.deepEqual(bare.run.logs, ["It has nothing to pick a lock with"]);
});
