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

for (let seed = 1; seed <= SEEDS; seed++) {
  test(`it works a game and gets out with its points: seed ${seed}`, async (t) => {
    const s = await scenario(t, { at: [3816, 3808, 0], seed });
    for (const part of Plan.expandSetup({ script: SCRIPT, params: {} })) applySetup(s.player, part, s.core);
    const before = s.player.getSkillManager().getExperience(s.core.Skill.MINING);
    const run = await s.runScript(SCRIPT, { games: 1 }, { maxTicks: 1300 });
    t.diagnostic(`seed ${seed}: ${run.status} in ${run.ticks} ticks; ${run.logs.join("; ")} ${run.error ?? ""}`);
    assert.equal(run.status, "finished", run.error);
    const points = Number(/Game 1: (\d+) points/.exec(run.logs.join("; "))?.[1]);
    assert.ok(points >= 300, `${points} points`);
    assert.equal(s.player.getAttribute(data.attributes.shopPoints), points, "Pete remembers them");
    assert.ok(s.player.getSkillManager().getExperience(s.core.Skill.MINING) > before);
  });
}
