// Run after `yarn build`: node --test tests/baxtorian-falls-ropes.test.cjs
// The two ropes the medium Kandarin Diary leaves at Baxtorian Falls (Wiki, Rope (Baxtorian Falls)): the first carries
// the player to the island, where a medium clue has them stop, and the second down to the ledge by the dungeon's
// entrance. Real clicks, walking and ticks, with every plugin loaded.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const Progress = require("../plugins/achievements/diaries/Progress.AchievementDiaries");
const diary = require("../plugins/achievements/diaries/Data.AchievementDiaries").BY_KEY.get("kandarin");

const ROCK_ROPE = 57703;
const TREE_ROPE = 57706;
const BANK = [2512, 3479, 0];
const ISLAND = [2513, 3468, 0];
const LEDGE = [2511, 3463, 0];
const ROPE_ITEM = 954;

before(async () => {
  h.key = "waterfall_quest";
  await h.setup([[2512, 3470], [3222, 3218]]);
});
after(() => h.teardown());

const tile = (f) => { const at = f.player.getLocation(); return [at.getX(), at.getY(), at.getZ()]; };

function actor(t, { at = BANK, complete = true, claimed = true } = {}) {
  const f = h.actor(t, { at, done: [], stage: complete ? 10 : 1 });
  if (claimed) Progress.claimTier(f.player, diary, "medium");
  return f;
}

/** Clicks the rope's Take, and lets the way across run out. */
async function take(f, id, x, y, ticks = 20) {
  await h.dispatch(f, { type: "object_option", id, x, y, clickType: 1 });
  h.ticks(f, ticks);
}

test("the first rope crosses to the island and stops there, with no rope needed or given", async (t) => {
  const f = actor(t);
  await take(f, ROCK_ROPE, 2511, 3477);
  assert.deepEqual(tile(f), ISLAND, f.messages.map((m) => m.text).join(" | "));
  assert.equal(f.player.getInventory().getAmount(ROPE_ITEM), 0);
  h.ticks(f, 10);
  assert.deepEqual(tile(f), ISLAND, "and stays there");
  assert.equal(f.player.hasFlag("movement:ignore-clipping"), false, "free again, on ordinary ground");
});

test("the second rope goes down to the ledge", async (t) => {
  const f = actor(t, { at: ISLAND });
  await take(f, TREE_ROPE, 2513, 3465);
  assert.deepEqual(tile(f), LEDGE);
  assert.equal(f.player.getInventory().getAmount(ROPE_ITEM), 0);
});

test("without the diary's reward, or without Waterfall Quest finished, neither rope does anything", async (t) => {
  for (const state of [{ claimed: false }, { complete: false }]) {
    const bank = actor(t, { at: [2512, 3476, 0], ...state });
    await take(bank, ROCK_ROPE, 2511, 3477);
    assert.deepEqual(tile(bank), [2512, 3476, 0], JSON.stringify(state));
    const island = actor(t, { at: ISLAND, ...state });
    await take(island, TREE_ROPE, 2513, 3465);
    assert.equal(tile(island)[1] >= 3466, true, `${JSON.stringify(state)} ${tile(island)}`);
  }
});

test("a player who teleports away on the crossing isn't brought back to the island", async (t) => {
  const f = actor(t);
  await h.dispatch(f, { type: "object_option", id: ROCK_ROPE, x: 2511, y: 3477, clickType: 1 });
  for (let i = 0; i < 20 && tile(f)[1] > 3473; i++) h.tick(f);
  assert.ok(tile(f)[1] <= 3473 && tile(f)[1] > 3468, `on the way: ${tile(f)}`);
  f.player.moveTo(new h.core.Location(3222, 3218, 0));
  h.ticks(f, 15);
  assert.deepEqual(tile(f), [3222, 3218, 0]);
  assert.equal(f.player.hasFlag("movement:ignore-clipping"), false);
});

test("a second click on the rope, on any tick of the crossing or on all of them, still ends on the island", async (t) => {
  const again = { type: "object_option", id: ROCK_ROPE, x: 2511, y: 3477, clickType: 1 };
  for (const clicks of [[1], [2], [3], [4], [5], [6], [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]]) {
    const f = actor(t, { at: [2512, 3476, 0] });
    await h.dispatch(f, again);
    for (let tick = 1; tick <= 25; tick++) {
      h.tick(f);
      if (clicks.includes(tick)) await f.connection.dispatch([again]);
    }
    assert.deepEqual(tile(f), ISLAND, `clicked again on ${clicks}`);
  }
});

test("a click on an item left on the bank doesn't stop the crossing", async (t) => {
  for (const clicks of [[2], [3], [4], [5], [6], [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18]]) {
    const f = actor(t, { at: [2512, 3476, 0] });
    h.core.ItemOnGroundManager.registerLocation(f.player, new h.core.Item(ROPE_ITEM, 1), new h.core.Location(2512, 3476, 0));
    await h.dispatch(f, { type: "object_option", id: ROCK_ROPE, x: 2511, y: 3477, clickType: 1 });
    for (let tick = 1; tick <= 30; tick++) {
      h.tick(f);
      if (clicks.includes(tick)) await f.connection.dispatch([{ type: "ground_item_action", itemId: ROPE_ITEM, x: 2512, y: 3476, option: "Take" }]);
    }
    assert.deepEqual(tile(f), ISLAND, `clicked the item on ${clicks}`);
  }
});

test("a player who dies on the crossing isn't carried on to the island", async (t) => {
  const f = actor(t);
  await h.dispatch(f, { type: "object_option", id: ROCK_ROPE, x: 2511, y: 3477, clickType: 1 });
  for (let i = 0; i < 20 && tile(f)[1] > 3473; i++) h.tick(f);
  f.player.setHitpoints(0);
  f.player.appendDeath();
  const fell = tile(f);
  h.ticks(f, 3);
  assert.notDeepEqual(tile(f), ISLAND, `fell at ${fell}`);
  h.ticks(f, 20);
  assert.notDeepEqual(tile(f), ISLAND);
});
