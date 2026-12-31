// The Mage Training Arena bot (plugins/bots/bot-scripts/minigames/MageTrainingArena.BotScripts.js) in the real rooms. The kit is the one the
// default plan gives a new bot. Run after `yarn build`.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const { POINT_TYPES, POINTS_ATTRIBUTE } = require("../plugins/minigames/magetrainingarena/Common.MageTrainingArena");

const SCRIPT = "mage_training_arena";
const SEEDS = 3;

before(boot);

async function play(t, { seed = 1, at = [3363, 3318, 0], params = {}, setup = {}, pack = true, maxTicks = 12000 }) {
  const s = await scenario(t, { at, seed });
  for (const part of Plan.expandSetup({ script: SCRIPT, params: {} })) applySetup(s.player, part, s.core);
  if (!pack) for (const item of s.player.getInventory().getItems()) if (item?.getId() > 0) s.player.getInventory().deleteNumber(item.getId(), item.getAmount());
  applySetup(s.player, setup, s.core);
  const run = await s.runScript(SCRIPT, params, { maxTicks });
  const points = Object.fromEntries(POINT_TYPES.map((type) => [type, s.player.getAttribute(POINTS_ATTRIBUTE(type)) ?? 0]));
  t.diagnostic(`seed ${seed}: ${run.status} in ${run.ticks} ticks, ${JSON.stringify(points)} ${run.error ?? ""}; ${run.logs.join("; ")}`);
  return { run, points, player: s.player };
}

test(`it plays all four rooms and is paid in each, on ${SEEDS} of ${SEEDS} seeds`, async (t) => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { run, points } = await play(t, { seed, params: { visits: 4 } });
    assert.equal(run.status, "finished", run.error);
    // Five mazes in a row with their bonus, 1,000 coins, forty orbs of the fifth enchantment and five packs of fruit.
    assert.ok(points.telekinetic >= 18, `telekinetic ${points.telekinetic}`);
    assert.ok(points.alchemist >= 10, `alchemist ${points.alchemist}`);
    assert.ok(points.enchantment >= 200, `enchantment ${points.enchantment}`);
    assert.ok(points.graveyard >= 5, `graveyard ${points.graveyard}`);
  }
});

test("with a beginner's level it plays only the room that lets it in, with the first enchantment", async (t) => {
  const { run, points } = await play(t, { setup: { skills: { magic: 7 } }, params: { visits: 1 } });
  assert.equal(run.status, "finished", run.error);
  assert.ok(points.enchantment >= 40, `enchantment ${points.enchantment}`);
  assert.deepEqual([points.telekinetic, points.alchemist, points.graveyard], [0, 0, 0]);
});

test("a level short of every room, it says so and stops", async (t) => {
  const { run } = await play(t, { setup: { skills: { magic: 6 } } });
  assert.deepEqual(run.logs, ["The rooms ask for 7 magic"]);
});

test("coming with coins and no runes, it fetches runes from the bank first, and stops when those are gone too", async (t) => {
  const { run, points } = await play(t, {
    at: [3222, 3218, 0], pack: false, params: { room: "alchemists" }, maxTicks: 20000,
    setup: { inventory: [["Coins", 5000]], bank: [["Nature rune", 60], ["Fire rune", 1000]] },
  });
  assert.equal(run.status, "finished", run.error);
  assert.equal(run.logs.at(-1), "It has no runes left for the rooms, nor has its bank");
  assert.ok(points.alchemist >= 7, `alchemist ${points.alchemist}`);
});
