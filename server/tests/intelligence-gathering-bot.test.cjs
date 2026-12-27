// The Intelligence Gathering bot (plugins/bots/bot-scripts/minigames/IntelligenceGathering.BotScripts.js) in the real game: from the board
// to the gang boss's papers and Captain Ginea's training manual, twice over. Run after `yarn build`.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { loadNpcDefinitions } = require("./helpers/seeded-fights.cjs");
const { PluginManager } = require("../dist/plugins/PluginManager");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const { _test: Gang } = require("../plugins/world/IntelligenceGathering.plugin");

const SCRIPT = "intelligence_gathering";
const TICK_MS = 600;
const HALF_HOUR_TICKS = Gang.SLOT_MS / TICK_MS;
// The gangs meet by the clock, which here goes a tick at a time.
const realNow = Date.now;
let clock = realNow();

before(async () => {
  await boot();
  loadNpcDefinitions();
  Date.now = () => clock;
  PluginManager.spawnNpc({ id: Gang.GINEA, x: 1504, y: 3632, z: 0, wanderRadius: 0 }, "Captain Ginea");
});
after(() => { Date.now = realNow; });

/** Starts it so many minutes before the meeting numbered `slot`. */
async function hunt(t, { slot, minutesBefore, params, until, seed, maxTicks }) {
  Gang.despawn();
  clock = (Math.floor(realNow() / Gang.SLOT_MS / Gang.MEETINGS.length) * Gang.MEETINGS.length + slot) * Gang.SLOT_MS - minutesBefore * 60_000;
  const s = await scenario(t, { at: [1505, 3632, 0], seed });
  for (const setup of Plan.expandSetup({ script: SCRIPT, params })) applySetup(s.player, setup, s.core);
  const manuals = () => s.player.getInventory().getAmount(Gang.TRAINING_MANUAL);
  const run = await s.runScript(SCRIPT, params, { maxTicks, until: () => { clock += TICK_MS; return until?.(manuals()) ?? false; } });
  t.diagnostic(`${run.ticks} ticks: ${run.logs.join("; ")} ${run.error ?? ""}`);
  return { run, manuals: manuals() };
}

test("it waits for the gang, beats its boss and is paid for the papers", async (t) => {
  const { run, manuals } = await hunt(t, { slot: 27, minutesBefore: 6, params: {}, seed: 1, maxTicks: HALF_HOUR_TICKS });
  assert.equal(run.status, "finished", run.error ?? run.why);
  assert.equal(manuals, 1);
});

test("a meeting already under way, and with `again` the next one half an hour later", async (t) => {
  const { run, manuals } = await hunt(t, { slot: 29, minutesBefore: -1, params: { again: true }, until: (held) => held >= 2, seed: 2, maxTicks: 2 * HALF_HOUR_TICKS });
  assert.equal(manuals, 2, run.error ?? run.why);
});
