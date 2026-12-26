// The Shades of Mort'ton bot (plugins/bots/bot-scripts/minigames/ShadesOfMortton.BotScripts.js) in the real town: its shades, pyres and
// catacombs. The kit is the one the default plan gives a new bot. Run after `yarn build`.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { loadNpcDefinitions } = require("./helpers/seeded-fights.cjs");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");

const SCRIPT = "shades_of_mortton";
const SEEDS = 5;
const ROUNDS = 2;
/** The pyre logs of the kit: so many remains a round. */
const REMAINS = 9;

before(async () => {
  await boot();
  loadNpcDefinitions();
  const { PluginManager } = require("../dist/plugins/PluginManager");
  const town = ({ x, y }) => x >= 3450 && x <= 3530 && ((y >= 3260 && y <= 3330) || (y >= 9670 && y <= 9740));
  for (const { id, x, y, level = 0, wanderRadius = 5 } of require("../data/definitions/npc-spawns.json").filter(town)) PluginManager.spawnNpc({ id, x, y, z: level, wanderRadius }, "ShadesOfMorttonBot");
});

async function play(t, { seed, rounds = 1, setup = {}, maxTicks = 6000 }) {
  const s = await scenario(t, { at: [3490, 3280, 0], seed });
  for (const part of Plan.expandSetup({ script: SCRIPT, params: {} })) applySetup(s.player, part, s.core);
  applySetup(s.player, setup, s.core);
  const run = await s.runScript(SCRIPT, { rounds }, { maxTicks });
  t.diagnostic(`seed ${seed}: ${run.status} in ${run.ticks} ticks ${run.error ?? ""}; ${run.logs.join("; ")}`);
  const names = [...s.sdk.client.read.getInventory().map(({ name }) => name)];
  return { s, run, names };
}

test(`round after round it burns all it slew and opens a chest with every key, on ${SEEDS} of ${SEEDS} seeds`, async (t) => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { s, run, names } = await play(t, { seed, rounds: ROUNDS });
    assert.equal(run.status, "finished", run.error);
    const last = run.logs.at(-1);
    const opened = Number(/(\d+) chests/.exec(last)[1]);
    assert.ok(last.startsWith(`Round ${ROUNDS}: ${ROUNDS * REMAINS} remains burnt`), last);
    // Four remains in five leave a key.
    assert.ok(opened >= REMAINS, `seed ${seed}: ${opened} chests`);
    assert.ok(!names.some((name) => name.startsWith("Bronze key")), names.join(", "));
    assert.ok(s.player.getBank(0).getAmount(s.core.ItemIdentifiers.SWAMP_PASTE) > 0, "the first round's treasure is banked");
  }
});

test("without pyre logs it can light, it says so and stops", async (t) => {
  const { run } = await play(t, { seed: 1, setup: { skills: { firemaking: 1 } } });
  assert.deepEqual(run.logs, ["It has no pyre logs that it can light"]);
});
