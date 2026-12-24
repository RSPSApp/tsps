// Run after `yarn build`: node --test tests/secrets-of-the-north-chest.test.cjs
//
// The hidden room's chest, picked with every plugin loaded. Hazeel Cult shares the Carnilleans' household with this
// quest, and its own page asks about inventory space the other way round ("If the player has inventory space:").
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const CHEST = 46899, LOCKPICK = 1523, DUSTY_SCROLL = 27595, BEER = 1917;
const AT_CHEST = 46, SCROLL = 48;
/** Every pin a 1: what the lock draws when Math.random gives 0. */
const ALL_ONES = [0, 1, 2, 3, 4, 5].reduce((code, pin) => code + 6 ** pin, 0);

before(async () => {
  h.key = "secrets_of_the_north";
  await h.setup([[2535, 9620]], { definitions: true });
});
after(h.teardown);

async function pick(t, items) {
  const f = h.actor(t, { at: [2535, 9620, 0], stage: AT_CHEST, done: ["hazeel_cult"], items: [LOCKPICK, ...items] });
  t.mock.method(Math, "random", () => 0);
  await h.clickObject(f, CHEST, [2535, 9621]);
  await f.connection.dispatch([{ type: "dialogue_amount", amount: ALL_ONES }]);
  for (let i = 0; i < 6; i++) h.tick(f);
  return f;
}
const scrolls = (f) => f.player.getInventory().getAmount(DUSTY_SCROLL);

test("with room in the bag, the scroll is taken from the chest", async (t) => {
  const f = await pick(t, []);
  assert.equal(scrolls(f), 1, JSON.stringify([f.messages, h.shown(f)]));
  assert.equal(h.stage(f), SCROLL);
});

test("with a full bag it stays in the chest", async (t) => {
  const f = await pick(t, new Array(27).fill(BEER));
  assert.equal(f.player.getInventory().getFreeSlots(), 0);
  assert.equal(scrolls(f), 0);
  assert.equal(h.stage(f), AT_CHEST);
});
