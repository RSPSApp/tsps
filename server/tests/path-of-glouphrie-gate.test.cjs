"use strict";

/**
 * The Path of Glouphrie: the strongroom gate lets the player with the key through and shuts behind them, so that
 * the next player finds it shut and can unlock it too (rsprox 1694 t3051-3053 in, t3345-3349 out).
 */
const { after, before, test } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./quest-capture-harness.cjs");

const GATE = 49657, GATE_AT = [2782, 4255];
const STRONGROOM_KEY = 28574;
const UNLOCKED = "You use the key to unlock the gate.";
const LOCKED = "The gate is locked; you need a key.";
const BITS = "quest.the_path_of_glouphrie.bits", GATE_OPENED = 1 << 2;
const PUSHED = JSON.stringify([[2788, 4246], [2787, 4254], [2789, 4253], [2787, 4256], [2791, 4256]]);
const START = JSON.stringify([[2788, 4247], [2787, 4253], [2790, 4253], [2788, 4258], [2791, 4257]]);

h.key = "the_path_of_glouphrie";
before(() => h.setup([[2782, 4255]], { definitions: true }));
after(() => h.teardown());

const gate = () => h.core.MapObjects.get(GATE, new h.core.Location(...GATE_AT, 0), null);
const blocked = () => !h.core.RegionManager.canMove(2781, 4255, 2782, 4255, 0, 1, 1, null);
const tile = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];
const player = (t, { at = [2782, 4255, 0], bits = 0, items = [STRONGROOM_KEY], monoliths = PUSHED, stage = 12 } = {}) =>
  h.actor(t, { stage, at, items, attributes: { [BITS]: bits, "the-path-of-glouphrie:monoliths": monoliths } });
const stageOf = (f) => h.quest().getStage(f.player);

async function open(f) {
  await h.clickObject(f, GATE, GATE_AT);
  h.ticks(f, 6);
}

test("each player unlocks the gate for themselves, and it is shut again after them", async (t) => {
  for (const name of ["first", "second"]) {
    const f = player(t);
    assert.ok(gate(), `${name}: shut before`);
    await open(f);
    // The first click unlocks it and uses the key up; it does not open (rsprox 1694 t3047).
    assert.deepEqual([tile(f)[0], stageOf(f), f.player.getInventory().getAmount(STRONGROOM_KEY)], [2782, 14, 0], name);
    assert.ok(f.messages.some((m) => m.text === UNLOCKED) || JSON.stringify(f.calls).includes(UNLOCKED), `${name}: told so`);
    await open(f);
    assert.ok(tile(f)[0] < 2782, `${name}: through it, at ${tile(f)}`);
    assert.equal(stageOf(f), 14, name);
    assert.ok(gate(), `${name}: shut behind`);
    assert.equal(blocked(), true, name);
  }
});

test("using the key on the gate unlocks it, and the next Open goes through", async (t) => {
  const f = player(t);
  await h.dispatch(f, { type: "item_on_object", itemId: STRONGROOM_KEY, slot: 0, objectId: GATE, x: GATE_AT[0], y: GATE_AT[1], widgetId: (149 << 16) });
  h.ticks(f, 6);
  assert.deepEqual([tile(f)[0], stageOf(f), f.player.getInventory().getAmount(STRONGROOM_KEY)], [2782, 14, 0]);
  await open(f);
  assert.ok(tile(f)[0] < 2782, String(tile(f)));
});

test("without the key, or with a monolith in the way, it stays shut", async (t) => {
  const keyless = player(t, { items: [] });
  await open(keyless);
  assert.deepEqual(tile(keyless), [2782, 4255]);
  assert.ok(keyless.messages.some((m) => m.text === LOCKED));
  const early = player(t, { monoliths: START });
  await open(early);
  assert.deepEqual([tile(early), stageOf(early)], [[2782, 4255], 12]);
});

test("a player who unlocked it before goes in and out without the key", async (t) => {
  const f = player(t, { at: [2781, 4255, 0], bits: GATE_OPENED, items: [], stage: 16 });
  await open(f);
  assert.deepEqual(tile(f), [2782, 4255]);
  await open(f);
  assert.ok(tile(f)[0] < 2782, String(tile(f)));
  assert.equal(stageOf(f), 16);
});

test("a player inside without having unlocked it is not shut in", async (t) => {
  const f = player(t, { at: [2781, 4255, 0], items: [] });
  await open(f);
  assert.deepEqual(tile(f), [2782, 4255]);
});

test("logging in after unlocking it leaves the gate for the others", (t) => {
  player(t, { bits: GATE_OPENED, stage: 14 });
  assert.ok(gate());
  assert.equal(blocked(), true);
});
