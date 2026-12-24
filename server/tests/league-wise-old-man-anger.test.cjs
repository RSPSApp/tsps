// Run after `yarn build`: node --test tests/league-wise-old-man-anger.test.cjs
// Trailblazer Reloaded's "Have the Wise Old Man get angry with you": a real Talk-to with the Wise Old Man of Draynor
// Village, the quest conditions of his page answered by the quest's own state (a player without Icthlarin's Little
// Helper never reaches the Sphinx lines), and the Wiki's other route to his anger, "Three gods?" after Desert Treasure I.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const AT = [3088, 3253, 0];
const WISE_OLD_MAN = 2108;
const TASK = "have-the-wise-old-man-get-angry-with-you";
const ILH = "ictlharins_little_helper";
const DIG_SITE = "the_dig_site";
const DT1 = "desert_treasure_i";
let core;

before(async () => {
  h.key = ILH;
  await h.setup([AT]);
  core = h.core;
});
after(() => h.teardown());

function leaguer(t, done) {
  const f = h.actor(t, { at: [AT[0] + 1, AT[1], AT[2]], done });
  // The harness resets the stage of its own quest (h.key) after the `done` ones.
  for (const key of done) h.quest(key).setStage(f.player, h.quest(key).completionValue);
  f.player.setProfile("league");
  f.player.setAttribute("league:type", 4);
  f.player.setAttribute("league:areas", [1, 2]); // Trailblazer Reloaded's starting areas: Misthalin, the task's, and Karamja
  f.npc = h.spawn(f, WISE_OLD_MAN, AT);
  return f;
}
const tasks = (f) => Object.keys(f.player.getAttribute("league:tasks") ?? {});
const talk = (f, picks) => h.converse(f, () => h.talk(f, f.npc), picks);
const SPHINX = ["I'd just like to ask you something.", "Days gone by", "The Wise Old Man of Draynor Village"];

test("without Icthlarin's Little Helper the Sphinx lines are not played, and the task is not credited", async (t) => {
  const f = leaguer(t, []);
  const lines = await talk(f, SPHINX);
  assert.ok(!lines.some((line) => /EVEN IF SUCH A CREATURE/.test(line)), JSON.stringify(lines));
  assert.ok(!tasks(f).includes(TASK));
});

test("with Icthlarin's Little Helper the shouted line is, and credits the task", async (t) => {
  const f = leaguer(t, [ILH]);
  const lines = await talk(f, SPHINX);
  assert.ok(lines.some((line) => /EVEN IF SUCH A CREATURE/.test(line)), JSON.stringify(lines));
  assert.ok(tasks(f).includes(TASK));
});

const GODS = ["I'd just like to ask you something.", "Gods and demons", "Three gods?"];

test("'Three gods?' ends in 'foul trickster' for a player who has done the Dig Site and Desert Treasure I, and credits the task", async (t) => {
  const f = leaguer(t, [DIG_SITE, DT1]);
  const lines = await talk(f, GODS);
  assert.ok(lines.some((line) => /foul trickster/.test(line)), JSON.stringify(lines));
  assert.ok(tasks(f).includes(TASK));
});

test("'Three gods?' without Desert Treasure I stops short of the anger, and credits nothing", async (t) => {
  const f = leaguer(t, [DIG_SITE]);
  const lines = await talk(f, GODS);
  assert.ok(!lines.some((line) => /foul trickster/.test(line)), JSON.stringify(lines));
  assert.ok(!tasks(f).includes(TASK));
});

test("the Wise Old Man's own greeting is no cat conversation", async (t) => {
  const f = leaguer(t, []);
  await talk(f, []);
  assert.deepEqual(tasks(f).filter((id) => /cat/.test(id)), []);
});
