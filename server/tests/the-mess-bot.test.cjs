// The Mess bot (plugins/bots/bot-scripts/minigames/TheMess.BotScripts.js) in the real kitchen. The kit is the one the default plan gives a new
// bot. Run after `yarn build`.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");

const { ITEM } = require("../plugins/minigames/themess/Shared.TheMess");

const SCRIPT = "the_mess";
const SEEDS = 3;
const DISHES = 25;
/** What 25 dishes took before the dough gave its bowl back: the returned bowls must cost the bot nothing. */
const MOST = { fills: 26, ticks: 480 };

before(boot);

async function cook(t, { seed, dishes = DISHES, setup = {}, maxTicks = 6000 }) {
  const s = await scenario(t, { at: [1646, 3634, 0], seed });
  for (const part of Plan.expandSetup({ script: SCRIPT, params: {} })) applySetup(s.player, part, s.core);
  applySetup(s.player, setup, s.core);
  const experience = () => s.sdk.client.read.getSkill("cooking").experience;
  const before = experience();
  let fills = 0, needless = 0;
  const send = s.player.sendMessage.bind(s.player);
  s.player.sendMessage = (text) => {
    if (text === "You fill the bowl with water.") {
      fills++;
      if (![ITEM.FLOUR, ITEM.POTATO, ITEM.COOKED_MEAT].some((id) => s.player.getInventory().contains(id))) needless++;
    }
    return send(text);
  };
  const run = await s.runScript(SCRIPT, { dishes }, { maxTicks });
  t.diagnostic(`seed ${seed}: ${run.status} in ${run.ticks} ticks, ${experience() - before} experience, ${fills} bowls filled ${run.error ?? ""}; ${run.logs.join("; ")}`);
  return { run, fills, needless, gained: experience() - before, dishes: new Set(run.logs.flatMap((line) => /the last a servery (.+)$/.exec(line)?.[1] ?? [])) };
}

test(`it cooks and serves ${DISHES} dishes, not always the same, on ${SEEDS} of ${SEEDS} seeds`, async (t) => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { run, gained, dishes, fills, needless } = await cook(t, { seed });
    assert.equal(run.status, "finished", run.error);
    assert.ok(fills > 0 && fills <= MOST.fills, `${fills} bowls filled`);
    assert.equal(needless, 0);
    assert.ok(run.ticks <= MOST.ticks, `${run.ticks} ticks`);
    assert.ok(dishes.size > 1, [...dishes].join(", "));
    assert.ok(gained > DISHES * 100, `${gained} experience`);
  }
});

test("at the least level it cooks meat pies, though it burns some", async (t) => {
  const { run, dishes, needless } = await cook(t, { seed: 1, dishes: 8, setup: { skills: { cooking: 20 } } });
  assert.equal(run.status, "finished", run.error);
  assert.deepEqual([...dishes], ["meat pie"]);
  assert.equal(needless, 0, "a bowl is filled only for flour that is left");
});

test("a level short, it says so and stops", async (t) => {
  const { run } = await cook(t, { seed: 1, setup: { skills: { cooking: 19 } } });
  assert.deepEqual(run.logs, ["The soldiers' plainest dish asks for 20 cooking"]);
});
