// The Impetuous Impulses bot (plugins/bots/bot-scripts/minigames/ImpetuousImpulses.BotScripts.js) in the real maze, with its implings, imp
// defenders and Elnock. The kit is the one the default plan gives a new bot. Run after `yarn build`.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { loadNpcDefinitions } = require("./helpers/seeded-fights.cjs");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");

const SCRIPT = "impetuous_impulses";
const SEEDS = 5;
/** Implings banked from one trip: more than the ten jars it sets out with, so it has traded for more. */
const LEAST_BANKED = 11;

before(async () => {
  await boot();
  loadNpcDefinitions();
  const { PluginManager } = require("../dist/plugins/PluginManager");
  const maze = ({ x, y }) => x >= 2560 && x <= 2623 && y >= 4288 && y <= 4351;
  for (const { id, x, y, wanderRadius = 5 } of require("../data/definitions/npc-spawns.json").filter(maze)) PluginManager.spawnNpc({ id, x, y, z: 0, wanderRadius }, "ImpetuousImpulsesBot");
  require("../plugins/minigames/impetuousimpulses/Roaming.ImpetuousImpulses").start();
});

async function hunt(t, { seed, at = [2420, 4446, 0], trips = 1, setup = {}, maxTicks = 6000 }) {
  const s = await scenario(t, { at, seed });
  for (const part of Plan.expandSetup({ script: SCRIPT, params: {} })) applySetup(s.player, part, s.core);
  applySetup(s.player, setup, s.core);
  const run = await s.runScript(SCRIPT, { trips }, { maxTicks });
  t.diagnostic(`seed ${seed}: ${run.status} in ${run.ticks} ticks ${run.error ?? ""}; ${run.logs.join("; ")}`);
  const { implings, exchange } = s.sdk.data.server.bossFight("Impetuous Impulses");
  const banked = (names) => s.player.getBank(0).getValidItems().filter((item) => names.includes(item.getDefinition().getName())).reduce((sum, item) => sum + item.getAmount(), 0);
  const tools = exchange.list.filter(({ pay }) => pay).map(({ give }) => give.item);
  const owned = [...s.sdk.client.read.getInventory(), ...s.sdk.client.read.getEquipment()].map(({ name }) => name);
  return { run, implings: banked(implings.map(({ jar }) => jar)), tools: tools.filter((name) => owned.includes(name)) };
}

test(`it hunts, trades with Elnock and banks its catch, on ${SEEDS} of ${SEEDS} seeds`, async (t) => {
  let traded = 0;
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { run, implings, tools } = await hunt(t, { seed });
    assert.equal(run.status, "finished", run.error);
    assert.ok(implings >= LEAST_BANKED, `seed ${seed}: ${implings} banked`);
    traded += tools.length;
  }
  assert.ok(traded > 0, "Elnock gave none of his tools");
});

test("at the least level it catches what it can, and goes in again with new jars", async (t) => {
  const { run, implings } = await hunt(t, { seed: 1, trips: 2, setup: { skills: { hunter: 17 } }, maxTicks: 12000 });
  assert.equal(run.status, "finished", run.error);
  assert.ok(run.logs.filter((line) => line.startsWith("Trip")).every((line) => /: banked \d+ baby impling jar$/.test(line)), run.logs.join("; "));
  assert.ok(implings > 0);
});

test("from Lumbridge's swamp it goes in through the shed, its staff in hand, and hunts with its net", async (t) => {
  const { run, implings } = await hunt(t, { seed: 1, at: [3215, 3185, 0] });
  assert.equal(run.status, "finished", run.error);
  assert.ok(implings >= LEAST_BANKED, `${implings} banked`);
});

test("a level short, it does not go in", async (t) => {
  const { run } = await hunt(t, { seed: 1, setup: { skills: { hunter: 16 } } });
  assert.deepEqual(run.logs, ["Puro-Puro asks for 17 hunter"]);
});
