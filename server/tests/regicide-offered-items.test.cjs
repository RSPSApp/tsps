// Run after `yarn build`: node --test tests/regicide-offered-items.test.cjs
// Regicide takes each item from the slot it was used from: with two held, the one picked goes, and with that one moved or
// dropped before the step that takes it, none does and nothing goes on. Real packets, plugins, cache and map.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");

const BITS = "quest.regicide.varp329", GIVEN_RABBIT = 1 << 3;
const AT = { swamp: [2262, 3128, 0], still: [2928, 3212, 0], furnace: [2975, 3369, 0], catapult: [2184, 3188, 0] };
const LOC = { TAR: [3975, 2263, 3127], STILL: [4026, 2927, 3212], FURNACE: [24009, 2976, 3368], CATAPULT: [3978, 2184, 3183] };
const ITEM = { BARREL: 3216, TAR: 3220, NAPHTHA: 3221, MIX_QUICKLIME: 3223, BOMB: 3218, FUSED: 3219, SULPHUR: 3209, SULPHUR_DUST: 3215,
  LIMESTONE: 3211, QUICKLIME: 3213, QUICKLIME_DUST: 3214, CLOTH: 3224, POT: 1931, PESTLE: 233, TINDERBOX: 590, RABBIT: 3228, ROAST: 7223, JUG: 1935 };
const LAZY_GUARD = 1114;
let core;

before(async () => {
  h.key = "regicide";
  await h.setup(Object.values(AT).map(([x, y]) => [x, y]));
  core = h.core;
});
after(() => h.teardown());

function actor(t, where, items, bits = 0) {
  return h.actor(t, { stage: 11, at: AT[where], items, done: ["underground_pass"], attributes: { [BITS]: bits } });
}
const pack = (f) => f.player.getInventory().getItems().slice(0, 8).map((item) => (item?.getId() > 0 ? item.getId() : 0)).join().replace(/(,0)+$/, "").split(",").map(Number);
const said = (f, text) => f.messages.some((message) => message.text === text);
const useOn = (f, slot, target) => h.dispatch(f, { type: "inventory_use_on", slot, itemId: pack(f)[slot], target });
const onSlot = (f, slot, other) => useOn(f, slot, { kind: "inventory", slot: other });
async function onLoc(f, slot, [id, x, y]) {
  await useOn(f, slot, { kind: "loc", id, x, y });
  for (let i = 0; i < 10 && f.player.getMovementQueue().hasRoute?.(); i++) h.tick(f);
}
const swap = (f, from, to) => f.connection.dispatch([{ type: "inventory_move", from, to }]);
const drop = (f, slot) => f.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, slot, itemId: pack(f)[slot], option: "Drop" }]);

test("the barrel, the tar and the limestone used are the ones that go", async (t) => {
  const tar = actor(t, "swamp", [ITEM.BARREL, ITEM.JUG, ITEM.BARREL]);
  await onLoc(tar, 2, LOC.TAR);
  h.ticks(tar, 3);
  assert.deepEqual(pack(tar), [ITEM.BARREL, ITEM.JUG, ITEM.TAR]);

  const still = actor(t, "still", [ITEM.TAR, ITEM.JUG, ITEM.TAR]);
  await onLoc(still, 2, LOC.STILL);
  h.ticks(still, 2);
  assert.deepEqual(pack(still), [ITEM.TAR, ITEM.JUG, ITEM.BARREL]);

  const furnace = actor(t, "furnace", [ITEM.LIMESTONE, ITEM.LIMESTONE]);
  await onLoc(furnace, 1, LOC.FURNACE);
  h.ticks(furnace, 5);
  assert.deepEqual(pack(furnace), [ITEM.LIMESTONE, ITEM.QUICKLIME]);
});

test("limestone moved or dropped while it burns: no quicklime, and the other piece stays", async (t) => {
  for (const [how, change, left] of [["moved", (f) => swap(f, 1, 4), [ITEM.LIMESTONE, 0, 0, 0, ITEM.LIMESTONE]], ["dropped", (f) => drop(f, 1), [ITEM.LIMESTONE]]]) {
    const f = actor(t, "furnace", [ITEM.LIMESTONE, ITEM.LIMESTONE]);
    await onLoc(f, 1, LOC.FURNACE);
    assert.ok(said(f, "You put the limestone in the furnace."));
    await change(f);
    h.ticks(f, 5);
    assert.deepEqual(pack(f), left, how);
    assert.ok(!said(f, "You retrieve a block of quicklime."), how);
  }
});

test("the pestle grinds the piece it is used on, then the rest of the sulphur", async (t) => {
  const lime = actor(t, "swamp", [ITEM.QUICKLIME, ITEM.PESTLE, ITEM.POT, ITEM.QUICKLIME]);
  await onSlot(lime, 1, 3);
  h.ticks(lime, 2);
  assert.deepEqual(pack(lime), [ITEM.QUICKLIME, ITEM.PESTLE, 0, ITEM.QUICKLIME_DUST]);

  const spilt = actor(t, "swamp", [ITEM.QUICKLIME, ITEM.PESTLE, ITEM.QUICKLIME]);
  await onSlot(spilt, 2, 1);
  h.ticks(spilt, 2);
  assert.deepEqual(pack(spilt), [ITEM.QUICKLIME, ITEM.PESTLE]);

  const f = actor(t, "swamp", [ITEM.SULPHUR, ITEM.PESTLE, ITEM.SULPHUR]);
  await onSlot(f, 1, 2);
  h.tick(f);
  assert.deepEqual(pack(f), [ITEM.SULPHUR, ITEM.PESTLE, ITEM.SULPHUR_DUST]);
  h.ticks(f, 3);
  assert.deepEqual(pack(f), [ITEM.SULPHUR_DUST, ITEM.PESTLE, ITEM.SULPHUR_DUST]);
});

test("each mix takes the two items used on each other, whichever way round", async (t) => {
  for (const [ingredient, barrel, result] of [[ITEM.QUICKLIME_DUST, ITEM.NAPHTHA, ITEM.MIX_QUICKLIME], [ITEM.SULPHUR_DUST, ITEM.MIX_QUICKLIME, ITEM.BOMB], [ITEM.CLOTH, ITEM.BOMB, ITEM.FUSED]]) {
    for (const [used, on] of [[2, 3], [3, 2]]) {
      const f = actor(t, "swamp", [ingredient, barrel, ingredient, barrel]);
      await onSlot(f, used, on);
      h.tick(f);
      assert.deepEqual(pack(f), [ingredient, barrel, 0, result], `${result}, ${used} on ${on}`);
    }
  }
});

/** The rabbit in `slot` used on the guard, up to "You cooked me a rabbit!". */
async function offer(t, items, slot) {
  const f = actor(t, "catapult", items);
  f.npc = h.spawn(f, LAZY_GUARD, [2183, 3188, 0]);
  await useOn(f, slot, { kind: "npc", id: f.npc.getIndex() });
  for (let i = 0; i < 10 && !h.shown(f); i++) h.tick(f);
  await h.continueLine(f);
  assert.match(h.shown(f)?.text ?? "", /^You cooked me a rabbit!/);
  return f;
}
const guardAway = (f) => (Number(f.player.getAttribute(BITS)) & GIVEN_RABBIT) !== 0;

test("the guard takes the rabbit he was offered, and with it gone no other", async (t) => {
  const f = await offer(t, [ITEM.RABBIT, ITEM.ROAST], 1);
  await h.continueLine(f);
  h.ticks(f, 3);
  assert.deepEqual([pack(f), guardAway(f)], [[ITEM.RABBIT], true]);

  const moved = await offer(t, [ITEM.RABBIT, ITEM.ROAST], 1);
  await swap(moved, 1, 4);
  if (h.shown(moved)) await h.continueLine(moved);
  h.ticks(moved, 4);
  assert.deepEqual([pack(moved), guardAway(moved)], [[ITEM.RABBIT, 0, 0, 0, ITEM.ROAST], false]);
  // Talked to after that, he takes whichever is held.
  await h.converse(moved, () => h.talk(moved, moved.npc));
  h.ticks(moved, 3);
  assert.deepEqual([pack(moved), guardAway(moved)], [[0, 0, 0, 0, ITEM.ROAST], true]);
});

test("the catapult loads the bomb used on it; with it moved, dropped or gone at a logout there is no shot", async (t) => {
  const shoot = async () => {
    const f = actor(t, "catapult", [ITEM.TINDERBOX, ITEM.FUSED, ITEM.FUSED], GIVEN_RABBIT);
    await onLoc(f, 2, LOC.CATAPULT);
    h.ticks(f, 2);
    return f;
  };
  const f = await shoot();
  for (let i = 0; i < 70 && h.stage(f) < 12; i++) h.tick(f);
  assert.deepEqual([pack(f), h.stage(f)], [[ITEM.TINDERBOX, ITEM.FUSED], 12]);

  for (const [how, change, left] of [["moved", (g) => swap(g, 2, 5), [ITEM.TINDERBOX, ITEM.FUSED, 0, 0, 0, ITEM.FUSED]], ["dropped", (g) => drop(g, 2), [ITEM.TINDERBOX, ITEM.FUSED]]]) {
    const g = await shoot();
    await change(g);
    h.ticks(g, 60);
    assert.deepEqual([pack(g), h.stage(g), g.player.getMovementQueue().isMovementBlocked()], [left, 11, false], how);
    const out = await shoot();
    await change(out);
    h.tick(out);
    h.PM.emitPlayerLogout({ player: out.player, username: out.player.getUsername() });
    assert.deepEqual([pack(out), h.stage(out)], [left, 11], `${how}, then a logout`);
  }
});

for (const replacement of [false, true]) test(`an offered item cannot be moved and ${replacement ? "replaced" : "returned"}`, async (t) => {
  const change = async (f) => { await swap(f, 0, 8); await swap(f, replacement ? 2 : 8, 0); };
  const stone = actor(t, "furnace", [ITEM.LIMESTONE, ITEM.JUG, ITEM.LIMESTONE]);
  await onLoc(stone, 0, LOC.FURNACE);
  assert.ok(said(stone, "You put the limestone in the furnace."));
  await change(stone);
  h.ticks(stone, 5);
  assert.equal(stone.player.getInventory().getAmount(ITEM.LIMESTONE), 2);
  assert.ok(!said(stone, "You retrieve a block of quicklime."));

  const f = actor(t, "catapult", [ITEM.RABBIT, ITEM.JUG, ITEM.RABBIT]);
  const npc = h.spawn(f, LAZY_GUARD, [2183, 3188, 0]);
  await useOn(f, 0, { kind: "npc", id: npc.getIndex() });
  for (let i = 0; i < 10 && !h.shown(f); i++) h.tick(f);
  assert.match(h.shown(f)?.text ?? "", /^Here, I cooked/);
  await change(f);
  await h.continueLine(f);
  h.ticks(f, 4);
  assert.equal(h.shown(f), null);
  assert.equal(guardAway(f), false);
  assert.equal(f.player.getInventory().getAmount(ITEM.RABBIT), 2);
  await h.converse(f, () => h.talk(f, npc));
  h.ticks(f, 3);
  assert.equal(guardAway(f), true);

  for (const logout of [true, false]) {
    const shot = actor(t, "catapult", [ITEM.FUSED, ITEM.TINDERBOX, ITEM.FUSED], GIVEN_RABBIT);
    await onLoc(shot, 0, LOC.CATAPULT);
    h.ticks(shot, 2);
    await change(shot);
    h.tick(shot);
    assert.equal(shot.player.getInventory().getItems()[replacement ? 8 : 0].getId(), ITEM.FUSED);
    if (logout) h.PM.emitPlayerLogout({ player: shot.player, username: shot.player.getUsername() });
    else h.ticks(shot, 70);
    assert.equal(shot.player.getInventory().getAmount(ITEM.FUSED), 2);
    assert.equal(h.stage(shot), 11);
  }
});

for (const action of ["open", "bank swap", "rejected drag", "pack swap and return"]) {
  test(`limestone while banking: ${action}`, async (t) => {
    const f = actor(t, "furnace", [ITEM.LIMESTONE, ITEM.JUG]);
    const bank = f.player.getBank(0), coins = 995, coal = 453;
    for (const id of [coins, coal]) bank.add(new core.Item(id, 1), false);
    await onLoc(f, 0, LOC.FURNACE);
    assert.ok(said(f, "You put the limestone in the furnace."));
    bank.open();
    const drag = async (widget, sourceItemId, targetItemId) => {
      await f.connection.dispatch([{
        type: "widget_drag", sourceWidgetId: widget, targetWidgetId: widget,
        sourceSlot: 0, targetSlot: 1, sourceItemId, targetItemId,
      }]);
      f.connection.processTurnPackets();
    };
    const side = (15 << 16) | 3;
    if (action === "bank swap") await drag((12 << 16) | 12, coins, coal);
    if (action === "rejected drag") await drag(side, coal, ITEM.JUG);
    const moved = action === "pack swap and return";
    if (moved) {
      await drag(side, ITEM.LIMESTONE, ITEM.JUG);
      assert.deepEqual(pack(f), [ITEM.JUG, ITEM.LIMESTONE]);
      await drag(side, ITEM.JUG, ITEM.LIMESTONE);
    }
    assert.deepEqual(bank.getItems().slice(0, 2).map((item) => item.getId()), action === "bank swap" ? [coal, coins] : [coins, coal]);
    assert.deepEqual(pack(f), [ITEM.LIMESTONE, ITEM.JUG]);
    h.ticks(f, 5);
    assert.deepEqual(pack(f), [moved ? ITEM.LIMESTONE : ITEM.QUICKLIME, ITEM.JUG]);
    assert.equal(said(f, "You retrieve a block of quicklime."), !moved);
  });
}
