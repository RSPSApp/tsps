// The golem crafting bot (plugins/bots/bot-scripts/minigames/GolemCrafting.BotScripts.js) at the real plinths on Wyrmscraig. The kit is the one
// the default plan gives a new bot. Run after `yarn build`.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const { next } = require("../plugins/bots/bot-scripts/minigames/GolemCrafting.BotScripts");

const SCRIPT = "golem_crafting";
const CASTLE_WARS = [2443, 3083, 0];
const SEEDS = 3;

before(() => boot());

async function craft(t, { seed = 1, at = CASTLE_WARS, params = {}, setup = {}, kit = true, maxTicks = 9000 }) {
  const s = await scenario(t, { at, seed });
  if (kit) for (const part of Plan.expandSetup({ script: SCRIPT, params: {} })) applySetup(s.player, part, s.core);
  applySetup(s.player, { quests: { all: "complete" }, ...setup }, s.core);
  const xp = s.player.getSkillManager().getExperience(s.core.Skill.CRAFTING);
  const run = await s.runScript(SCRIPT, params, { maxTicks });
  const made = s.player.getAttribute("golem-crafting:completed") ?? 0;
  const gifts = s.player.getBank(0).getItems().filter((item) => item?.getId?.() > 0 && /^Uncut|^Jeweller/.test(s.core.CacheDefinitions.getItem(item.getId()).name)).reduce((sum, item) => sum + item.getAmount(), 0);
  t.diagnostic(`seed ${seed}: ${run.status} in ${run.ticks} ticks, ${made} golems, ${gifts} gifts ${run.error ?? ""}; ${run.logs.join("; ")}`);
  return { run, made, gifts, gained: s.player.getSkillManager().getExperience(s.core.Skill.CRAFTING) - xp };
}

test(`from the bank it makes five golems and banks what they give, on ${SEEDS} of ${SEEDS} seeds`, async (t) => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { run, made, gifts, gained } = await craft(t, { seed, params: { golems: 5 } });
    assert.equal(run.status, "finished", run.error);
    assert.equal(made, 5);
    assert.equal(gifts, 5);
    assert.ok(gained >= 5 * 2700, `${gained} experience`);
  }
});

test("with the furs gone it goes back for more, and stops when the bank has none", async (t) => {
  const bank = [["Chisel", 1], ["Hammer", 1], ["Necklace of passage(5)", 2], ["Ring of dueling(8)", 1], ["Polar kebbit fur", 20]];
  const { run, made, gifts } = await craft(t, { at: [3222, 3218, 0], kit: false, setup: { skills: { crafting: 60, mining: 85 }, equipment: ["Rune pickaxe"], bank }, maxTicks: 20000 });
  assert.equal(run.status, "finished", run.error);
  assert.equal(made, 20);
  assert.equal(gifts, 20);
  assert.equal(run.logs.at(-1), "Out of furs after 20 golems");
});

test("it says what it lacks and stops", async (t) => {
  const { run } = await craft(t, { kit: false, setup: { skills: { crafting: 60, mining: 60 }, bank: [["Chisel", 1], ["Fox fur", 5]] } });
  assert.deepEqual(run.logs, ["It has no Hammer, no Necklace of passage, no Ring of dueling"]);
  const low = await craft(t, { kit: false, setup: { skills: { crafting: 59, mining: 60 } } });
  assert.deepEqual(low.run.logs, ["Golems ask for 60 crafting"]);
});

test("what stands is finished before a new one is begun", () => {
  const at = (stages, stones, cores) => next({ stages, stones, cores, base: 4 });
  assert.equal(at([0, 0], 0, 0), "mine");
  assert.equal(at([0, 0], 5, 0), "chisel");
  assert.equal(at([0, 0], 4, 1), "start");
  assert.equal(at([0, 0], 3, 1), "mine");
  assert.equal(at([0, 2], 0, 1), "shape");
  assert.equal(at([5, 0], 0, 1), "core");
  assert.equal(at([5, 0], 1, 0), "chisel");
  assert.equal(at([5, 0], 0, 0), "mine");
});
