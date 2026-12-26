// Run after `yarn build`: node --test tests/pandemonium-delivery.test.cjs
//
// Junior Jim's crate handed in at the Pandemonium's ledger (rsprox.com ef724086e59c45818cc3bb4adb258ec6): real packets, every
// plugin. Ours: no public recording leaves the ledger on these ticks.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const { h, LEDGER, TASK, CRATE, setup, own, tick, send, each, actor, AWAY, CLICKS, logout, OLD_GROG } = require("./helpers/pandemonium-exits.cjs");
let I, Ports;

before(async () => { ({ I, Ports } = await setup()); });
after(h.teardown);

/** Beside the Pandemonium's ledger with Jim's crate in both hands. */
const withCrate = (t, stage = 42) => {
  const f = actor(t, { stage, at: LEDGER, items: () => [I.CAPTAINS_LOG] });
  Ports.setSlots(f.player, [{ id: TASK, taken: 1, delivered: 0 }, null, null, null, null]);
  Ports.carry(f.player, CRATE);
  assert.equal(Ports.heldCrate(f.player), CRATE);
  return f;
};
const deliver = async (f) => { await send(f, { type: "object_option", id: h.core.ObjectIdentifiers.LEDGER_TABLE_3, x: 3061, y: 2985, clickType: 1 }); };
const delivered = (f) => !Ports.slots(f.player).some((slot) => slot?.id === TASK);

// t1702: the slot, the experience, the box and the stage in one tick.
test("the stage comes on the tick the crate is delivered, with Old Grog", async () => {
  await each(async (t) => {
    const f = withCrate(t);
    await deliver(f);
    for (let i = 0; i < 10 && !delivered(f); i++) {
      assert.equal(h.stage(f), 42);
      tick(f);
    }
    assert.deepEqual([delivered(f), h.stage(f), Boolean(own(f, OLD_GROG)), h.shown(f)?.text], [true, 44, true, "You deliver the crate of ship parts."]);
    tick(f, 3);
    assert.equal(h.stage(f), 44);
  });
});
test("no way out at the ledger leaves the task delivered without its stage", async () => {
  for (const [name, leave] of Object.entries({ ...AWAY, ...CLICKS, "a logout": logout })) for (const wait of [0, 1, 2]) {
    await each(async (t) => {
      const f = withCrate(t);
      await deliver(f);
      tick(f, wait);
      await leave(f);
      const check = () => assert.equal(h.stage(f), delivered(f) ? 44 : 42, `${name} after ${wait}`);
      check();
      tick(f, 15);
      check();
    });
  }
});
test("a save whose stage was lost after the delivery has the task again", async () => {
  await each(async (t) => {
    const f = actor(t, { stage: 42, at: LEDGER, task: false });
    assert.equal(delivered(f), false);
    assert.equal(h.stage(f), 42);
  });
});
