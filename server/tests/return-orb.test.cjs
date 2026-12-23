// Run after `yarn build`: node --test tests/return-orb.test.cjs
// The Return Orb in Lunar Isle's bank (Wiki, Return Orb): with the elite Fremennik Diary's reward claimed it takes the
// player to Rellekka, after a question that can be switched off. Real clicks and ticks, with every plugin loaded.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const Progress = require("../plugins/achievements/diaries/Progress.AchievementDiaries");
const diary = require("../plugins/achievements/diaries/Data.AchievementDiaries").BY_KEY.get("fremennik");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");

const ORB = { id: 29712, x: 2101, y: 3917 };
const BESIDE = [2101, 3918, 0];
const MARKETPLACE = [2645, 3672, 0];
const TELEPORT = 1;
const PONDER = 2;
const ANSWERS = ["Yes.", "Yes, and don't ask again.", "No."];
let UNCLAIMED;

before(async () => {
  h.key = "waterfall_quest";
  await h.setup([[2101, 3917], [2645, 3672]]);
  ({ UNCLAIMED } = require("../plugins/items/diaryrewards/ReturnOrb.DiaryRewards")._test);
});
after(() => h.teardown());

/** Within two tiles of the marketplace's middle, on a free one. */
function assertInMarketplace(f) {
  const [x, y, z] = tile(f);
  assert.ok(Math.abs(x - MARKETPLACE[0]) <= 2 && Math.abs(y - MARKETPLACE[1]) <= 2 && z === 0, String([x, y, z]));
  assert.equal(h.core.RegionManager.blocked(f.player.getLocation(), null), false);
}
const tile = (f) => { const at = f.player.getLocation(); return [at.getX(), at.getY(), at.getZ()]; };

function actor(t, { claimed = true } = {}) {
  const f = h.actor(t, { at: BESIDE, done: [], stage: 1 });
  // The orb shows once the tier's tasks are done, as fremennik_diary_elite_complete switches the table for it.
  for (const task of diary.tiers.elite.tasks) Progress.completeTask(f.player, diary, task.key, { silent: true });
  f.player.getPacketSender().sendVarbit(diary.tiers.elite.completeVarbit, 1);
  if (claimed) Progress.claimTier(f.player, diary, "elite");
  h.ticks(f, 3);
  f.messages.length = 0;
  return f;
}

async function click(f, clickType) {
  await h.dispatch(f, { type: "object_option", ...ORB, clickType });
  h.ticks(f, 2);
}
const menu = (f) => MultiChatboxPrompt.getPending(f.player)?.options ?? null;
async function answer(f, text) {
  const index = menu(f).indexOf(text);
  assert.ok(index >= 0, text);
  await h.dispatch(f, { type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: index + 1 });
  h.ticks(f, 8);
  f.player.needsPlacement = false;
}
function backToTheOrb(f) {
  f.player.setLocation(new h.core.Location(...BESIDE));
  h.ticks(f, 1);
}

test("Teleport asks, and Yes. goes to Rellekka; the next one asks again", async (t) => {
  const f = actor(t);
  await click(f, TELEPORT);
  assert.deepEqual(menu(f), ANSWERS);
  await answer(f, "No.");
  assert.deepEqual([tile(f), menu(f)], [BESIDE, null]);
  await click(f, TELEPORT);
  await answer(f, "Yes.");
  assertInMarketplace(f);
  backToTheOrb(f);
  await click(f, TELEPORT);
  assert.deepEqual(menu(f), ANSWERS);
});

test("don't ask again is kept until Ponder's plain Yes.", async (t) => {
  const f = actor(t);
  await click(f, PONDER);
  await answer(f, "Yes, and don't ask again.");
  assertInMarketplace(f);
  backToTheOrb(f);
  await click(f, TELEPORT);
  assert.equal(menu(f), null, "no question");
  h.ticks(f, 6);
  f.player.needsPlacement = false;
  assertInMarketplace(f);
  backToTheOrb(f);
  await click(f, PONDER);
  await answer(f, "Yes.");
  backToTheOrb(f);
  await click(f, TELEPORT);
  assert.deepEqual(menu(f), ANSWERS);
});

test("the diary done but not claimed: neither option works", async (t) => {
  const f = actor(t, { claimed: false });
  for (const option of [TELEPORT, PONDER]) {
    f.messages.length = 0;
    await click(f, option);
    h.ticks(f, 6);
    assert.equal(menu(f), null);
    assert.deepEqual(f.messages.map((m) => m.text ?? m), [UNCLAIMED]);
    assert.deepEqual(tile(f), BESIDE);
  }
});

test("an answer given away from the orb, or a death on the way, moves nobody", async (t) => {
  const gone = actor(t);
  await click(gone, TELEPORT);
  gone.player.setLocation(new h.core.Location(2101, 3921, 0));
  await answer(gone, "Yes.");
  assert.deepEqual(tile(gone), [2101, 3921, 0]);

  const f = actor(t);
  await click(f, TELEPORT);
  const index = menu(f).indexOf("Yes.");
  await h.dispatch(f, { type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: index + 1 });
  t.mock.method(f.player, "isFinishingDeath", () => true);
  h.ticks(f, 8);
  assert.deepEqual(tile(f), BESIDE);
});
