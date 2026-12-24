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
/** The Lunar teleport's animation. */
const LUNAR_CAST = 1816;
let UNCLAIMED;
let DONT_ASK_ATTRIBUTE;

before(async () => {
  h.key = "waterfall_quest";
  await h.setup([[2101, 3917], [2645, 3672]]);
  ({ UNCLAIMED, DONT_ASK_ATTRIBUTE } = require("../plugins/items/diaryrewards/ReturnOrb.DiaryRewards")._test);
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

const DEPOSIT_BOX = { id: 10529, x: 2102, y: 3917 };
const dispatch = (f, packet) => f.connection.dispatch([packet]);
const EXTRA = {
  Teleport: (f) => dispatch(f, { type: "object_option", ...ORB, clickType: TELEPORT }),
  Ponder: (f) => dispatch(f, { type: "object_option", ...ORB, clickType: PONDER }),
  walk: (f) => dispatch(f, { type: "move", worldX: tile(f)[0] + 3, worldY: tile(f)[1] + 1, modifierFlags: 0, run: false }),
  "another object": (f) => dispatch(f, { type: "object_option", ...DEPOSIT_BOX, clickType: 1 }),
  tablet: (f) => useItem(f, h.core.ItemIdentifiers.VARROCK_TELEPORT, "Break"),
  spell: (f) => {
    const { widgetId } = h.core.CacheDefinitions.getSpellByName("Varrock Teleport");
    return dispatch(f, { type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 65535, slot: -1, buttonNum: 1 });
  },
};
function useItem(f, itemId, option) {
  const slot = f.player.getInventory().getSlotForItemId(itemId);
  return dispatch(f, { type: "inventory_action", widgetId: 149 << 16, slot, itemId, option });
}
/** An actor who can also cast Varrock Teleport and break its tablet; `casts` counts the orb's teleports. */
function traveller(t, { dontAsk = false } = {}) {
  const f = actor(t);
  const I = h.core.ItemIdentifiers;
  for (const [id, count] of [[I.LAW_RUNE, 1], [I.AIR_RUNE, 3], [I.FIRE_RUNE, 1], [I.VARROCK_TELEPORT, 1]]) f.player.getInventory().add(new h.core.Item(id, count), false);
  f.player.getSkillManager().setCurrentLevel(h.core.Skill.MAGIC, 99, false);
  f.player.setAttribute(DONT_ASK_ATTRIBUTE, dontAsk);
  f.casts = 0;
  const animate = f.player.performAnimation.bind(f.player);
  f.player.performAnimation = (animation) => { if (animation?.getId?.() === LUNAR_CAST) f.casts++; return animate(animation); };
  return f;
}
/** A tick, and the placing of a teleported player that a test has no client for. */
const step = (f) => { h.tick(f); f.player.needsPlacement = false; };
const unspent = (f) => ["LAW_RUNE", "VARROCK_TELEPORT"].map((id) => f.player.getInventory().getAmount(h.core.ItemIdentifiers[id]));
const answerPacket = (f, text) => ({ type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: menu(f).indexOf(text) + 1 });

test("anything clicked during the teleport, on any tick or on all of them: one cast and one landing", async (t) => {
  const each = [1, 2, 3, 4];
  for (const [name, use] of Object.entries(EXTRA)) {
    for (const on of [...each.map((n) => [n]), each]) {
      const f = traveller(t, { dontAsk: true });
      await EXTRA.Teleport(f);
      if (name === "Teleport") await use(f); // twice in the same tick
      for (let n = 1; n <= 10; n++) {
        step(f);
        if (on.includes(n)) await use(f);
      }
      assertInMarketplace(f);
      assert.deepEqual([f.casts, menu(f), unspent(f)], [1, null, [1, 1]], `${name} on ${on}`);
    }
  }
});

test("clicks while the orb's question waits: one question, and none left behind to answer", async (t) => {
  const again = traveller(t);
  await EXTRA.Teleport(again);
  for (let n = 0; n < 6; n++) {
    step(again);
    await EXTRA.Teleport(again);
  }
  step(again);
  assert.deepEqual([menu(again), again.casts, tile(again)], [ANSWERS, 0, BESIDE]);
  const yes = answerPacket(again, "Yes.");
  await dispatch(again, yes);
  await dispatch(again, yes);
  for (let n = 0; n < 8; n++) step(again);
  assertInMarketplace(again);
  assert.equal(again.casts, 1, "Yes. sent twice in one tick");

  for (const name of ["walk", "another object", "tablet", "spell"]) {
    const f = traveller(t);
    await EXTRA.Teleport(f);
    for (let n = 0; n < 2; n++) step(f);
    const late = answerPacket(f, "Yes, and don't ask again.");
    await EXTRA[name](f);
    for (let n = 0; n < 8; n++) step(f);
    assert.equal(menu(f), null, name);
    await dispatch(f, late);
    for (let n = 0; n < 8; n++) step(f);
    assert.deepEqual([f.casts, f.player.getAttribute(DONT_ASK_ATTRIBUTE)], [0, false], name);
  }
});

test("don't ask again is saved, and asks no more after a new login", async (t) => {
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  for (const dontAsk of [true, false]) {
    const left = traveller(t, { dontAsk });
    const back = traveller(t);
    const username = back.player.getUsername();
    PlayerSave.fromPlayer(left.player).applyToPlayer(back.player);
    back.player.setUsername(username);
    backToTheOrb(back);
    await EXTRA.Teleport(back);
    for (let n = 0; n < 2; n++) step(back);
    assert.deepEqual([back.player.getAttribute(DONT_ASK_ATTRIBUTE), menu(back)], [dontAsk, dontAsk ? null : ANSWERS]);
  }
});

test("leaving the game: with the question open nothing is stored, and in the teleport the player stays where they were", async (t) => {
  const { World } = require("../dist/game/World");
  const asked = traveller(t);
  await EXTRA.Teleport(asked);
  for (let n = 0; n < 2; n++) step(asked);
  assert.deepEqual(menu(asked), ANSWERS);
  World.removeNow(asked.player);
  assert.deepEqual([asked.player.getAttribute(DONT_ASK_ATTRIBUTE), tile(asked)], [false, BESIDE]);
  for (let after = 1; after <= 4; after++) {
    const f = traveller(t, { dontAsk: true });
    await EXTRA.Teleport(f);
    for (let n = 0; n < after; n++) step(f);
    World.removeNow(f.player);
    for (let n = 0; n < 8; n++) h.tick(f);
    assert.deepEqual([f.player.isRegistered(), tile(f)], [false, BESIDE], `after ${after}`);
  }
});
