// The Volcanic Mine bot (plugins/bots/bot-scripts/minigames/VolcanicMine.BotScripts.js) in the real mine with its default kit: it pays, goes
// down, and is out in time with its points. Run after `yarn build`.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const data = require("../plugins/minigames/data/volcanic-mine.json");

const spawns = require("../data/definitions/npc-spawns.json");

const SCRIPT = "volcanic_mine";
const SEEDS = 5;

before(() => boot());

const GOOD = 300;
/** A game lost to a collapse, the way back to the mine and one it gets out of. */
const MAX_TICKS = 4000;
/** Over 30 seeds it got out of every game, 29 times with a good score. The world shares its dice, so a change elsewhere can deal these seeds a game in which the mine comes down on it. */
const COLLAPSES = 1;
const WAY_BACK = ["Barge guard", "Petrified Pete"];
const FELL = /^It fell in the mine/;

/** What a game it got out of leaves it with, whatever came before: its points, which Pete remembers, and Mining experience. */
function gotOut(s, run, before) {
  assert.equal(run.status, "finished", run.error ?? run.why);
  const points = Number(/^Game 1: (\d+) points/.exec(run.logs.at(-1))?.[1]);
  assert.ok(points > 0, run.logs.join("; "));
  assert.equal(s.player.getAttribute(data.attributes.shopPoints), points, "Pete remembers them");
  assert.ok(s.player.getSkillManager().getExperience(s.core.Skill.MINING) > before);
  return points;
}

test(`it gets out with its points, a good score in at least 3 of ${SEEDS}`, async (t) => {
  const scores = [];
  let fell = 0;
  for (let seed = 1; seed <= SEEDS; seed++) {
    const s = await scenario(t, { at: [3816, 3808, 0], seed });
    s.deploy(SCRIPT);
    const before = s.player.getSkillManager().getExperience(s.core.Skill.MINING);
    const run = await s.runScript(SCRIPT, { games: 1 }, { maxTicks: MAX_TICKS });
    t.diagnostic(`seed ${seed}: ${run.status} in ${run.ticks} ticks; ${run.logs.join("; ")} ${run.error ?? ""}`);
    scores.push(gotOut(s, run, before));
    fell += run.logs.filter((line) => FELL.test(line)).length;
  }
  assert.ok(fell <= COLLAPSES, `the mine came down on it ${fell} times`);
  assert.ok(scores.filter((points) => points >= GOOD).length >= 3, scores.join(", "));
});

test("the mine comes down on it: it fetches what Pete kept and gets out of the next game", async (t) => {
  const { gameOf } = require("../plugins/minigames/volcanicmine/Game.VolcanicMine");
  // Who takes it back to the island, and who kept its things.
  const { PluginManager } = require("../dist/plugins/PluginManager");
  for (const { id, name, x, y, level = 0 } of spawns) if (WAY_BACK.includes(name)) PluginManager.spawnNpc({ id, x, y, z: level, wanderRadius: 0 }, "VolcanicMineBot");
  const s = await scenario(t, { at: [3816, 3808, 0], seed: 2 });
  s.deploy(SCRIPT);
  const before = s.player.getSkillManager().getExperience(s.core.Skill.MINING);
  let since = 0;
  let down = false;
  const run = await s.runScript(SCRIPT, { games: 1 }, { maxTicks: MAX_TICKS, until: () => {
    const game = gameOf(s.player);
    if (game && !down && ++since > 100) {
      down = true;
      game.collapse();
    }
    return false;
  } });
  t.diagnostic(`${run.status} in ${run.ticks} ticks; ${run.logs.join("; ")} ${run.error ?? ""}`);
  gotOut(s, run, before);
  assert.equal(run.logs.filter((line) => FELL.test(line)).length, 1, run.logs.join("; "));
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
