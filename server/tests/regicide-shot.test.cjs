// The catapult shot cut short, with one and with two fused bombs: the one on the catapult comes back or is fired, never lost.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
const { setup, AT, ITEM, GIVEN_RABBIT, count, useOnLoc, move, free } = require("./helpers/regicide-exits.cjs");
const { Server } = require("../dist/Server");

const FIRED = 1343; // the sound of the catapult letting go

before(setup);
after(() => h.teardown());

async function shoot(t, copies) {
  const f = h.actor(t, { stage: 11, at: [2184, 3188, 0], done: ["underground_pass"], items: [...Array(copies).fill(ITEM.FUSED), ITEM.TINDERBOX],
    attributes: { "quest.regicide.varp329": GIVEN_RABBIT } });
  await useOnLoc(f, ITEM.FUSED, [3978, 2184, 3183]);
  return f;
}
const fired = (f) => f.calls.some(({ name, args }) => name === "sendSoundEffect" && args[0] === FIRED);
function untilLoaded(f, copies) {
  for (let i = 0; i < 40 && count(f, ITEM.FUSED) === copies; i++) h.tick(f);
  assert.equal(count(f, ITEM.FUSED), copies - 1, "loaded");
  assert.equal(fired(f), false);
}
/** An ordinary hit that kills: the shot does not hold hits back. */
function killed(f) {
  f.player.setHitpoints(1);
  f.player.getCombat().getHitQueue().addPendingDamage([new h.core.HitDamage(5, h.core.HitMask.RED)]);
  h.core.World.process();
  assert.ok(f.player.getHitpoints() <= 0, "dead");
}
const TAKEN = { "moved away": (f) => move(f, AT.varrock), "a death": killed };

for (const copies of [1, 2]) for (const [what, leave] of Object.entries(TAKEN)) {
  test(`${copies} fused: ${what} on each tick from loading to firing gives the loaded bomb back`, async (t) => {
    let delays = 0;
    for (; delays < 20; delays++) {
      const f = await shoot(t, copies);
      untilLoaded(f, copies);
      h.ticks(f, delays);
      if (fired(f)) break;
      leave(f);
      h.tick(f); // the run ends here, before the death is over and the pack goes to a grave
      if (fired(f)) { // the catapult let go in the tick the hit landed: that shot counts
        assert.deepEqual([count(f, ITEM.FUSED), h.stage(f)], [copies - 1, 12]);
        break;
      }
      assert.equal(count(f, ITEM.FUSED), copies, `${delays} ticks after loading`);
      assert.equal(h.stage(f), 11);
      h.tick(f);
      assert.equal(count(f, ITEM.FUSED), copies, "given back once");
      if (leave !== killed) free(f, what); // a death holds the player itself
    }
    assert.ok(delays > 3 && delays < 20, `loaded for ${delays} ticks`);
  });

  test(`${copies} fused: ${what} before loading keeps them all, after firing uses one`, async (t) => {
    const winding = await shoot(t, copies);
    h.ticks(winding, 5);
    leave(winding);
    h.tick(winding);
    assert.deepEqual([count(winding, ITEM.FUSED), h.stage(winding)], [copies, 11]);
    const shot = await shoot(t, copies);
    for (let i = 0; i < 60 && !fired(shot); i++) h.tick(shot);
    assert.ok(fired(shot));
    leave(shot);
    h.tick(shot);
    assert.deepEqual([count(shot, ITEM.FUSED), h.stage(shot)], [copies - 1, 12]);
  });
}

test("2 fused: a full pack leaves the loaded bomb on the ground", async (t) => {
  const f = await shoot(t, 2);
  untilLoaded(f, 2);
  while (!f.player.getInventory().isFull()) f.player.getInventory().add(new h.core.Item(ITEM.COAL, 1), false);
  const piles = () => h.core.World.getItems().filter((item) => item.getItem().getId() === ITEM.FUSED);
  const before = piles().length;
  move(f, AT.varrock);
  h.tick(f);
  assert.equal(count(f, ITEM.FUSED), 1);
  const dropped = piles().slice(before);
  t.after(() => { for (const pile of dropped) h.core.ItemOnGroundManager.deregister(pile); });
  assert.equal(dropped.length, 1);
});

for (const copies of [1, 2]) {
  test(`${copies} fused: a logout with one loaded finishes the shot`, async (t) => {
    const f = await shoot(t, copies);
    untilLoaded(f, copies);
    f.player.requestLogout();
    h.core.World.process();
    assert.equal(f.player.isRegistered(), false);
    assert.deepEqual([count(f, ITEM.FUSED), h.stage(f)], [copies - 1, 12]);
  });

  test(`${copies} fused: a server stop, called off, with one loaded finishes the shot`, async (t) => {
    const f = await shoot(t, copies);
    untilLoaded(f, copies);
    const log = t.mock.method(console, "error", () => {});
    let saved = null;
    await Server.gracefulShutdown("test", "exit", { afterPersist() { saved = [count(f, ITEM.FUSED), h.stage(f)]; throw new Error("called off"); } });
    log.mock.restore();
    assert.deepEqual(saved, [copies - 1, 12]);
    h.ticks(f, 30);
    assert.deepEqual([count(f, ITEM.FUSED), h.stage(f)], [copies - 1, 12]);
    free(f, "the stop");
  });
}
