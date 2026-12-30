// The Warriors' Guild bot (plugins/bots/bot-scripts/minigames/WarriorsGuild.BotScripts.js) in the real guild: animated armour for tokens, the
// keepers' doors and the cyclopes' own drops. The kit is the one the default plan gives a new bot. Run after `yarn build`.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { loadNpcDefinitions } = require("./helpers/seeded-fights.cjs");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");

const SCRIPT = "warriors_guild";
const SEEDS = 3;
const LADDER = ["Bronze", "Iron", "Steel", "Black", "Mithril", "Adamant", "Rune"].map((metal) => `${metal} defender`);

before(async () => {
  await boot();
  loadNpcDefinitions();
  const { PluginManager } = require("../dist/plugins/PluginManager");
  const guild = ({ x, y }) => (x >= 2835 && x <= 2880 && y >= 3530 && y <= 3560) || (x >= 2900 && x <= 2942 && y >= 9955 && y <= 9980);
  for (const { id, x, y, level = 0, wanderRadius = 5 } of require("../data/definitions/npc-spawns.json").filter(guild)) PluginManager.spawnNpc({ id, x, y, z: level, wanderRadius }, "WarriorsGuildBot");
});

async function enter(t, { seed, setup = {}, params = {}, maxTicks }) {
  const s = await scenario(t, { at: [2851, 3541, 0], seed });
  for (const part of Plan.expandSetup({ script: SCRIPT, params: {} })) applySetup(s.player, part, s.core);
  applySetup(s.player, setup, s.core);
  const owned = () => [s.player.getInventory(), s.player.getEquipment(), ...s.player.getBanks()].flatMap((from) => from?.getValidItems() ?? []).map((item) => item.getDefinition().getName()).filter((name) => /defender$/i.test(name));
  const run = await s.runScript(SCRIPT, params, { maxTicks });
  t.diagnostic(`seed ${seed}: ${run.status} in ${run.ticks} ticks ${run.error ?? ""}; ${run.logs.join("; ")}; owns ${owned().join(", ")}`);
  return { s, run, owned: owned() };
}

test("with nothing but its kit it earns every defender of the top floor, one after the other", async (t) => {
  const { run, owned } = await enter(t, { seed: 2, params: { until: "rune" }, maxTicks: 60000 });
  assert.equal(run.status, "finished", run.error);
  assert.deepEqual([...owned].sort(), [...LADDER].sort());
  assert.deepEqual(run.logs.filter((line) => line.startsWith("Wears")), LADDER.map((name) => `Wears the ${name.toLowerCase()}`));
});

test(`with a rune defender it is let into the basement and earns the dragon defender, on ${SEEDS} of ${SEEDS} seeds`, async (t) => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { run, owned } = await enter(t, { seed, setup: { equipment: ["Rune defender"] }, maxTicks: 40000 });
    assert.equal(run.status, "finished", run.error);
    assert.ok(owned.includes("Dragon defender"), run.logs.join("; "));
  }
});

test("started again while its armour is up, it finishes the fight and takes the set back", async (t) => {
  const s = await scenario(t, { at: [2851, 3541, 0], seed: 1 });
  for (const part of Plan.expandSetup({ script: SCRIPT, params: {} })) applySetup(s.player, part, s.core);
  const { read } = s.sdk.client;
  const alive = () => read.getNearbyNpcs({ radius: 5 }).some(({ name, hitpoints }) => /^animated .* armour$/i.test(name) && hitpoints > 0);
  await s.runScript(SCRIPT, {}, { maxTicks: 500, until: alive });
  assert.ok(alive() && !read.getInventory().some(({ name }) => /platebody$/.test(name)), "its armour is not up");
  const armour = () => read.getInventory().filter(({ name }) => /(full helm|platebody|platelegs)$/.test(name)).length;
  const run = await s.runScript(SCRIPT, {}, { maxTicks: 1000, until: () => armour() === 3 });
  assert.ok(run.reached, `${run.why} ${run.logs.join("; ")}`);
});

test("under the levels the guild asks for, it stops at once", async (t) => {
  const { run } = await enter(t, { seed: 1, setup: { skills: { attack: 64, strength: 65 } }, maxTicks: 50 });
  assert.deepEqual(run.logs, ["The guild asks for 130 levels of attack and strength together, or 99 of either"]);
});
