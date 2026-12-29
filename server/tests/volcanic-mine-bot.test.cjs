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

// Alone, the gas of a bad start can bring the mine down early: the bot then leaves with the little it has, as it should.
test(`it gets out of every game with its points, a good score in at least 3 of ${SEEDS}`, async (t) => {
  const scores = [];
  for (let seed = 1; seed <= SEEDS; seed++) {
    const s = await scenario(t, { at: [3816, 3808, 0], seed });
    for (const part of Plan.expandSetup({ script: SCRIPT, params: {} })) applySetup(s.player, part, s.core);
    const before = s.player.getSkillManager().getExperience(s.core.Skill.MINING);
    const run = await s.runScript(SCRIPT, { games: 1 }, { maxTicks: 1300 });
    t.diagnostic(`seed ${seed}: ${run.status} in ${run.ticks} ticks; ${run.logs.join("; ")} ${run.error ?? ""}`);
    assert.equal(run.status, "finished", run.error);
    const points = Number(/Game 1: (\d+) points/.exec(run.logs.join("; "))?.[1]);
    assert.ok(points > 0, `seed ${seed}: ${points} points`);
    assert.equal(s.player.getAttribute(data.attributes.shopPoints), points, "Pete remembers them");
    assert.ok(s.player.getSkillManager().getExperience(s.core.Skill.MINING) > before);
    scores.push(points);
  }
  assert.ok(scores.filter((points) => points >= 300).length >= 3, scores.join(", "));
});
