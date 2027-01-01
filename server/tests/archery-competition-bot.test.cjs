// The Archery Competition bot (plugins/bots/bot-scripts/minigames/ArcheryCompetition.BotScripts.js) against the real judge and targets, with the
// kit the default plan gives a new bot. Run after `yarn build`.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { loadNpcDefinitions } = require("./helpers/seeded-fights.cjs");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");

const SCRIPT = "archery_competition";
const SEEDS = 5;
const ROUNDS = 3;
const FEE = 200;

before(async () => {
  await boot();
  loadNpcDefinitions();
  const { PluginManager } = require("../dist/plugins/PluginManager");
  const judge = require("../data/definitions/npc-spawns.json").find(({ name }) => name === "Competition Judge");
  PluginManager.spawnNpc({ id: judge.id, x: judge.x, y: judge.y, z: 0 }, "ArcheryCompetitionBot");
});

async function shoot(t, { seed, rounds, setup = {}, person = false }) {
  const s = await scenario(t, { at: [2663, 3430, 0], seed });
  if (person) s.player.isPlayerBot = () => false;
  for (const part of Plan.expandSetup({ script: SCRIPT, params: {} })) applySetup(s.player, part, s.core);
  applySetup(s.player, setup, s.core);
  const carried = (name) => s.player.getInventory().getValidItems().filter((item) => item.getDefinition().getName() === name).reduce((sum, item) => sum + item.getAmount(), 0);
  const coins = carried("Coins");
  const run = await s.runScript(SCRIPT, { rounds }, { maxTicks: 300 * Math.max(1, rounds) });
  t.diagnostic(`seed ${seed}: ${run.status} in ${run.ticks} ticks ${run.error ?? ""}; ${run.logs.join("; ")}`);
  return { run, paid: coins - carried("Coins"), tickets: carried("Archery ticket") };
}

test(`it plays every round to the end for tickets, on ${SEEDS} of ${SEEDS} seeds`, async (t) => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { run, paid, tickets } = await shoot(t, { seed, rounds: ROUNDS });
    assert.equal(run.status, "finished", run.error);
    assert.equal(run.logs.length, ROUNDS);
    assert.equal(paid, ROUNDS * FEE);
    const scored = run.logs.map((line) => Number(/: (\d+) points/.exec(line)[1]));
    assert.ok(scored.every((points) => points > 0), run.logs.join("; "));
    assert.equal(tickets, scored.reduce((sum, points) => sum + Math.floor(points / 10), 0));
  }
});

test("under the level the competition asks for, it does not pay", async (t) => {
  const { run, paid } = await shoot(t, { seed: 1, rounds: 1, setup: { skills: { ranged: 39 } } });
  assert.deepEqual(run.logs, ["The competition asks for 40 ranged"]);
  assert.equal(paid, 0);
});

test("run on a person, it plays as it does on a bot", async (t) => {
  const { run, paid, tickets } = await shoot(t, { seed: 1, rounds: ROUNDS, person: true });
  assert.equal(run.status, "finished", run.error);
  assert.equal(run.logs.length, ROUNDS);
  assert.equal(paid, ROUNDS * FEE);
  assert.ok(tickets > 0);
});
