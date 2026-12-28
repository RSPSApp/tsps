// A Tail of Two Cats, world 551 rev 243, f9b30c6f79494ebc8a358e863230864c t1102–1127.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./quest-capture-harness.cjs");
h.key = "a_tail_of_two_cats";
before(() => h.setup([[2918, 3558]]));
after(() => h.teardown());

function haircut(t, progress = 4) {
  const f = h.actor(t, { stage: 10, at: [2918, 3558, 0], items: [1735],
    done: ["gertrudes_cat", "ictlharins_little_helper"],
    attributes: { "quest.a_tail_of_two_cats.chores": progress << 6 } });
  f.unferth = h.spawn(f, 6202, [2917, 3558, 0]);
  return f;
}
const progress = f => (f.player.getAttribute("quest.a_tail_of_two_cats.chores") >> 6) & 15;
const snips = f => f.calls.filter(c => c.name === "sendSoundEffect" && c.args[0] === 1893);
const trim = f => h.dispatch(f, { type: "item_on_npc", targetIndex: f.unferth.getIndex(),
  itemId: 1735, slot: 0, widgetId: 149 << 16 });

test("one use of shears plays five snips and changes Unferth's hair every six ticks", async t => {
  const f = haircut(t);
  await trim(f);
  const start = f.tick;
  assert.equal(progress(f), 4);
  for (let i = 1; i <= 24; i++) {
    h.tick(f);
    assert.equal(progress(f), 4 + Math.floor(i / 6), "progress at +" + i);
  }
  h.ticks(f, 7);
  assert.deepEqual(snips(f).map(c => [c.tick - start, ...c.args.slice(1, 3)]),
    [0, 6, 12, 18, 24].map(tick => [tick, 1, 0]));
  assert.deepEqual(f.calls.filter(c => c.name === "sendVarbit" && c.args[0] === 1032 && c.tick > start)
    .map(c => [c.tick - start, c.args[1]]), [[6, 5], [12, 6], [18, 7], [24, 8]]);
  assert.deepEqual(f.animations.filter(a => a.id === 2695).map(a => a.tick - start), [0, 6, 12, 18, 24]);
  assert.equal(f.player.getInventory().getAmount(1735), 1);
  assert.equal(f.unferth.getMovementQueue().isMovementBlocked(), false);
});

test("removing the shears stops after the last completed cut", async t => {
  const f = haircut(t);
  await trim(f);
  h.ticks(f, 6);
  f.player.getInventory().deleteAtSlot(0, 1);
  h.ticks(f, 20);
  assert.equal(progress(f), 5);
  assert.equal(snips(f).length, 2);
  assert.equal(f.unferth.getMovementQueue().isMovementBlocked(), false);
});

test("a saved partial haircut needs only its remaining cuts", async t => {
  const f = haircut(t, 7);
  await trim(f);
  h.ticks(f, 5);
  assert.equal(progress(f), 7);
  h.tick(f);
  assert.equal(progress(f), 8);
  assert.equal(snips(f).length, 2);
});

test("walking away cancels the haircut and releases the wandering NPC", async t => {
  const f = haircut(t);
  await trim(f);
  assert.equal(f.unferth.getMovementQueue().isMovementBlocked(), true);
  await h.dispatch(f, { type: "move", x: 2919, y: 3558, running: false });
  h.ticks(f, 7);
  assert.equal(progress(f), 4);
  assert.equal(snips(f).length, 1);
  assert.equal(f.unferth.getMovementQueue().isMovementBlocked(), false);
});

test("a cancelled haircut cannot release a later movement lock", async t => {
  const f = haircut(t);
  await trim(f);
  const queue = f.unferth.getMovementQueue();
  queue.setBlockMovement(true);
  f.player.stopAction();
  h.ticks(f, 7);
  assert.equal(progress(f), 4);
  assert.equal(queue.isMovementBlocked(), true);
  queue.setBlockMovement(false);
});

test("an inventory interaction cancels the next snip without changing animation", async t => {
  const f = haircut(t);
  await trim(f);
  f.player.clearPendingAction();
  h.ticks(f, 7);
  assert.equal(progress(f), 4);
  assert.equal(snips(f).length, 1);
  assert.equal(f.unferth.getMovementQueue().isMovementBlocked(), false);
});
