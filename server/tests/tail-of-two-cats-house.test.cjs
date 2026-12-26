// Normal world 551, rev 243 f9b30c6f79494ebc8a358e863230864c, ticks 1044–1094.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "a_tail_of_two_cats";
before(() => h.setup([[2918, 3558]]));
after(() => h.teardown());

function house(t, at, items) {
  return h.actor(t, { stage: 10, at: [...at, 0], items, done: ["gertrudes_cat", "ictlharins_little_helper"],
    attributes: { "quest.a_tail_of_two_cats.chores": 1 << 3 } });
}
const bit = (f, id) => f.player.getPacketSender().getVarbit(id);
const inv = f => f.player.getInventory();
const sounds = (f, id) => f.calls.filter(c => c.name === "sendSoundEffect" && c.args[0] === id).map(c => c.tick);
async function use(f, itemId, slot) {
  const fire = itemId === 1511 || itemId === 590;
  await h.dispatch(f, { type: "item_on_object", itemId, slot, widgetId: 149 << 16,
    objectId: fire ? 9442 : 9435, x: fire ? 2919 : 2920, y: fire ? 3557 : 3556 });
}
test("Unferth's bed is made one tick after the pickup", async t => {
  const f = house(t, [2917, 3558], []);
  await h.dispatch(f, { type: "object_option", id: 9438, x: 2917, y: 3556, clickType: 1 });
  for (let i = 0; i < 5 && !f.animations.length; i++) h.tick(f);
  assert.deepEqual(sounds(f, 2581), [f.tick]);
  assert.equal(f.animations.at(-1).id, 832);
  assert.equal(bit(f, 1029), 0);
  h.tick(f);
  assert.equal(bit(f, 1029), 1);
});

test("Unferth's fireplace takes the log at +1 and lights four ticks after the tinderbox", async t => {
  const f = house(t, [2919, 3558], [1511, 590]);
  await use(f, 1511, 0);
  assert.equal(inv(f).getAmount(1511), 1);
  assert.deepEqual(sounds(f, 2739), [f.tick]);
  assert.equal(f.animations.at(-1).id, 2697);
  h.tick(f);
  assert.equal(bit(f, 1030), 1);
  assert.equal(inv(f).getAmount(1511), 0);
  await use(f, 590, 1);
  assert.equal(f.messages.at(-1).text, "You attempt to light the fire.");
  assert.equal(f.animations.at(-1).id, 733);
  h.ticks(f, 3);
  assert.equal(bit(f, 1030), 1);
  h.tick(f);
  assert.equal(bit(f, 1030), 2);
  assert.deepEqual(sounds(f, 2596), [f.tick]);
  assert.equal(inv(f).getAmount(590), 1);
});

test("Unferth's cake and milk have separate cues and return the bucket in the milk slot", async t => {
  const f = house(t, [2920, 3557], [1897, 1927, 1927]);
  await use(f, 1897, 0);
  assert.equal(f.messages.at(-1).text, "You put the cake on the table.");
  h.tick(f);
  assert.equal(inv(f).getAmount(1897), 1);
  assert.deepEqual(sounds(f, 2739), [f.tick]);
  h.tick(f);
  assert.equal(bit(f, 1031), 3);
  assert.equal(inv(f).getAmount(1897), 0);
  await use(f, 1927, 2);
  assert.deepEqual(sounds(f, 2395), [f.tick]);
  assert.equal(f.messages.at(-1).text, "You fill the glass with milk.");
  assert.equal(inv(f).getAmount(1927), 2);
  h.tick(f);
  assert.equal(bit(f, 1031), 4);
  assert.equal(inv(f).forSlot(2).getId(), 1925);
  assert.equal(inv(f).forSlot(1).getId(), 1927);
  assert.equal(f.animations.filter(a => a.id === 832).length, 2);
});

test("removing the offered milk never takes another bucket or advances the table", async t => {
  const f = house(t, [2920, 3557], [1927, 1927]);
  await use(f, 1927, 1);
  inv(f).deleteAtSlot(1, 1);
  h.ticks(f, 3);
  assert.equal(inv(f).getAmount(1927), 1);
  assert.equal(inv(f).getAmount(1925), 0);
  assert.equal(f.player.getAttribute("quest.a_tail_of_two_cats.chores"), 1 << 3);
});

test("a full pack gets the empty bucket back when milk is offered first", async t => {
  const f = house(t, [2920, 3557], [...Array(27).fill(1511), 1927]);
  assert.equal(inv(f).getFreeSlots(), 0);
  await use(f, 1927, 27);
  h.tick(f);
  assert.equal(inv(f).forSlot(27).getId(), 1925);
  assert.equal(bit(f, 1031), 2);
});

test("walking away interrupts lighting and leaves the log in the fireplace", async t => {
  const f = house(t, [2919, 3558], [1511, 590]);
  await use(f, 1511, 0);
  h.tick(f);
  await use(f, 590, 1);
  assert.equal(f.animations.at(-1).id, 733);
  await h.dispatch(f, { type: "move", x: 2918, y: 3558, running: false });
  h.ticks(f, 5);
  assert.equal(bit(f, 1030), 1);
  assert.deepEqual(sounds(f, 2596), []);
});
