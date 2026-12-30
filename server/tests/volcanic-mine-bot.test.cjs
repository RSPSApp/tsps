// The Volcanic Mine bot (plugins/bots/bot-scripts/minigames/VolcanicMine.BotScripts.js) in the real mine with its default kit: it pays, goes
// down, and is out in time with its points. Run after `yarn build`.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const data = require("../plugins/minigames/data/volcanic-mine.json");

const SCRIPT = "volcanic_mine";
const SEEDS = 5;

before(() => boot());

const GOOD = 300;
/** Over 30 seeds it got out of every game, 29 times with a good score. The world shares its dice, so a change elsewhere can deal these seeds a game in which the mine comes down on it. */
const OUT_IN_TIME = SEEDS - 1;

test(`out in time it has its points and Pete remembers them, a good score in at least 3 of ${SEEDS}`, async (t) => {
  const scores = [];
  for (let seed = 1; seed <= SEEDS; seed++) {
    const s = await scenario(t, { at: [3816, 3808, 0], seed });
    s.deploy(SCRIPT);
    const before = s.player.getSkillManager().getExperience(s.core.Skill.MINING);
    const run = await s.runScript(SCRIPT, { games: 1 }, { maxTicks: 1300 });
    t.diagnostic(`seed ${seed}: ${run.status} in ${run.ticks} ticks; ${run.logs.join("; ")} ${run.error ?? ""}`);
    // A game lost with its points: counted below.
    if (run.logs.some((line) => line.startsWith("It fell in the mine"))) continue;
    assert.equal(run.status, "finished", run.error);
    const points = Number(/Game 1: (\d+) points/.exec(run.logs.join("; "))?.[1]);
    assert.ok(points > 0, `seed ${seed}: ${points} points`);
    assert.equal(s.player.getAttribute(data.attributes.shopPoints), points, "Pete remembers them");
    assert.ok(s.player.getSkillManager().getExperience(s.core.Skill.MINING) > before);
    scores.push(points);
  }
  assert.ok(scores.length >= OUT_IN_TIME, `out in time in ${scores.length} of ${SEEDS}`);
  assert.ok(scores.filter((points) => points >= GOOD).length >= 3, scores.join(", "));
});

const FEE = 30;

async function miner(t, { skills = {}, inventory, bank = [] }) {
  const s = await scenario(t, { at: [3816, 3808, 0], seed: 1 });
  for (const part of Plan.expandSetup({ script: SCRIPT, params: {} })) applySetup(s.player, { ...part, ...(part.inventory && { inventory }), ...(part.bank && { bank }) }, s.core);
  applySetup(s.player, { skills }, s.core);
  return s;
}

test("under 50 Mining, or with no Numulite anywhere, it says what is missing and stops", async (t) => {
  const novice = await miner(t, { skills: { mining: 49 }, inventory: [["Shark", 16], ["Numulite", FEE]] });
  const refused = await novice.runScript(SCRIPT, { games: 1 }, { maxTicks: 300 });
  assert.equal(refused.status, "finished", refused.error);
  assert.deepEqual(refused.logs, ["The mine asks for 50 Mining"]);
  const poor = await miner(t, { inventory: [["Shark", 16]] });
  const unpaid = await poor.runScript(SCRIPT, { games: 1 }, { maxTicks: 300 });
  assert.equal(unpaid.status, "finished", unpaid.error);
  assert.deepEqual(unpaid.logs, [`It has not the ${FEE} Numulite Pete asks`]);
});

test("with its Numulite in the bank it fetches the fee and goes down", async (t) => {
  const s = await miner(t, { inventory: [["Shark", 16]], bank: [["Numulite", 100]] });
  const run = await s.runScript(SCRIPT, { games: 1 }, { maxTicks: 400, until: () => s.player.getInventory().contains(data.items.vessel) });
  assert.equal(run.reached, true, run.why);
});
