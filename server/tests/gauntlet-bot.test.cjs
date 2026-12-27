// The Gauntlet bot (plugins/bots/bot-scripts/minigames/Gauntlet.BotScripts.js) in the real game: from Bryn through the maze and the
// Hunllef to the chest. Run after `yarn build`.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { loadNpcDefinitions } = require("./helpers/seeded-fights.cjs");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const { bestStep } = require("../plugins/bots/bot-scripts/minigames/Hunllef.BotScripts");

const SCRIPT = "gauntlet";
const BRYN = { id: 9020, x: 3030, y: 6128, z: 1 };
const SEEDS = 10;
const WINS = 8;
const RUN_TICKS = 1700;

before(async () => { await boot(); loadNpcDefinitions(); });

async function play(t, { seed, quests = true, maxTicks = RUN_TICKS }) {
  const { PluginManager } = require("../dist/plugins/PluginManager");
  const s = await scenario(t, { at: [3229, 6110], seed });
  for (const setup of Plan.expandSetup({ script: SCRIPT, params: { runs: 1 } })) applySetup(s.player, quests ? setup : { ...setup, quests: {} }, s.core);
  PluginManager.spawnNpc(BRYN);
  const run = await s.runScript(SCRIPT, { runs: 1 }, { maxTicks });
  t.diagnostic(`seed ${seed}: ${run.ticks} ticks: ${run.logs.join("; ")} ${run.error ?? ""}`);
  return { s, run };
}

test(`it prepares, beats the Hunllef and takes the reward in at least ${WINS} of ${SEEDS} runs`, async (t) => {
  let won = 0;
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { s, run } = await play(t, { seed });
    assert.equal(run.status, "finished", run.error ?? run.why);
    if (!run.logs.some((line) => line.startsWith("Won: "))) continue;
    won += 1;
    assert.ok(run.logs.some((line) => /^Reward: \d/.test(line)), "the chest is emptied");
    assert.ok(s.player.getInventory().getAmount(23962) > 0, "with crystal shards in it");
  }
  assert.ok(won >= WINS, `${won} of ${SEEDS}`);
});

test("without Song of the Elves it says why it cannot go in", async (t) => {
  const { run } = await play(t, { seed: 1, quests: false, maxTicks: 200 });
  assert.match(String(run.error), /Song of the Elves/);
});

test("it steps off a floor that is about to burn, away from the tornadoes, and stands still when all is well", () => {
  const inside = ({ x, y }) => x >= 0 && y >= 0 && x < 12 && y < 12;
  const at = { me: { x: 2, y: 2 }, boss: { x: 5, y: 5 }, size: 5, inside };
  const calm = bestStep({ ...at, tornadoes: [], floor: () => undefined });
  assert.deepEqual(calm.first, at.me);
  const burning = bestStep({ ...at, tornadoes: [], floor: ({ x, y }) => (x < 4 && y < 4 ? "hurts" : undefined) });
  assert.ok(burning.first.x >= 4 || burning.first.y >= 4, JSON.stringify(burning.first));
  const chased = bestStep({ ...at, tornadoes: [{ x: 0, y: 2 }], floor: () => undefined });
  assert.ok(chased.cost < chased.stay, "it runs rather than stands");
});
