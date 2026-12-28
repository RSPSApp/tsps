// Run after `yarn build`: node --test tests/hazeel-cult-chests.test.cjs
//
// The two chests as public rsprox.com recordings on normal worlds show them: the reach with its sound, and a tick later
// the open chest, the item and its box. The armour: 27244c3571ca431f87a34e7dd54baf61 ticks 6097-6104 (four more agree).
// The scroll: d4cf049a51874054b417a1a712bddfcc ticks 2336-2340. Real packets, every plugin, the real map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { encodeSound, encodeVarbit, encodeVarp } = require("../dist/net/protocol/ClientProtocol");
const { h, CARNILLEAN, HAZEEL, setup, enter, sentAt, walk } = require("./hazeel-cult-harness.cjs");
const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects"); // after the harness: alone it loads half a circle

const REACH = 536, ITEM_BOX = 193;
const FOUND_ARMOUR = 14778, QUEST_VARP = 223;
const CHESTS = {
  armour: { id: 46713, open: 46714, tile: [2611, 9674, 0], beside: [2610, 9674, 0], away: [2608, 9674, 0], side: CARNILLEAN, needs: [], item: "CARNILLEAN_ARMOUR",
    text: "You find some armour in the chest." },
  scroll: { id: 46903, open: 2857, tile: [2571, 3269, 2], beside: [2572, 3269, 2], away: [2572, 3271, 2], side: HAZEEL, needs: ["CHEST_KEY_3"], item: "HAZEEL_SCROLL",
    text: "You unlock the chest and find a scroll inside." },
};

before(setup);
after(h.teardown);

const amount = (f, item) => f.player.getInventory().getAmount(h.core.ItemIdentifiers[item]);
const click = ({ id, tile: [x, y] }) => ({ type: "object_option", id, x, y, clickType: 1 });
const reached = (f) => f.animations.find(({ id }) => id === REACH)?.tick;
const shownIds = ({ tile, id, open }) => [id, open].filter((loc) => MapObjects.get(loc, new h.core.Location(...tile), null));

for (const [name, chest] of Object.entries(CHESTS)) {
  const { side, needs, item, text, beside, away } = chest;

  test(`the ${name} chest: the reach, then the find with the chest open for two ticks`, async (t) => {
    const f = enter(t, { stage: 6, side, items: needs, at: beside });
    h.ticks(f, 2);
    await f.connection.dispatch([click(chest)]);
    for (let i = 0; i < 4 && !reached(f); i++) h.tick(f);
    const start = reached(f);
    assert.ok(start, "the reach");
    assert.equal(amount(f, item), 0);
    assert.deepEqual(sentAt(f, encodeSound(52, { delay: 10 })), [start]);
    h.tick(f);
    assert.equal(amount(f, item), 1);
    assert.equal(h.shown(f)?.text, text);
    assert.equal(f.player.getPacketSender().getChatboxGroupId(), ITEM_BOX);
    assert.deepEqual([51, 2582].map((id) => sentAt(f, encodeSound(id, { delay: id === 51 ? 45 : 0 }))), [[start + 1], [start + 1]]);
    assert.deepEqual(shownIds(chest), [chest.open]);
    h.tick(f);
    assert.deepEqual(shownIds(chest), [chest.open]);
    h.tick(f);
    assert.deepEqual(shownIds(chest), [chest.id]);
    if (name === "armour") assert.deepEqual(sentAt(f, encodeVarbit(FOUND_ARMOUR, 1)), [start + 1]);
    else assert.deepEqual([h.stage(f), sentAt(f, encodeVarp(QUEST_VARP, 7))], [7, [start + 1]]);
  });

  test(`the ${name} chest: walked up to, the reach comes two ticks after the last step`, async (t) => {
    const f = enter(t, { stage: 6, side, items: needs, at: away });
    await f.connection.dispatch([click(chest)]);
    let last = null, at = f.player.getLocation().toString();
    for (let i = 0; i < 12 && !reached(f); i++) {
      h.tick(f);
      if (f.player.getLocation().toString() !== at) { at = f.player.getLocation().toString(); last = f.tick; }
    }
    assert.ok(last, "the player walked");
    assert.equal(reached(f) - last, 2);
  });

  test(`the ${name} chest: stepping away or teleporting before the find leaves it in the chest`, async (t) => {
    for (const leave of [(f) => walk(f, away), (f) => { f.player.moveTo(new h.core.Location(2570, 9682, 0)); }]) {
      const f = enter(t, { stage: 6, side, items: needs, at: beside });
      h.ticks(f, 2);
      await f.connection.dispatch([click(chest)]);
      for (let i = 0; i < 4 && !reached(f); i++) h.tick(f);
      // The last thing on the reach's tick: the find is due first thing on the next one.
      f.player.moveTo(new h.core.Location(...away));
      await leave(f);
      h.ticks(f, 4);
      assert.equal(amount(f, item), 0);
      assert.equal(h.shown(f), null);
      assert.deepEqual(shownIds(chest), [chest.id]);
    }
  });

  test(`the ${name} chest: a full pack, and two clicks on one tick`, async (t) => {
    const full = enter(t, { stage: 6, side, items: [...needs, ...Array(28 - needs.length).fill("BUCKET")], at: beside });
    h.ticks(full, 2);
    await full.connection.dispatch([click(chest)]);
    h.ticks(full, 4);
    assert.equal(amount(full, item), 0);
    assert.match(h.shown(full)?.text ?? "", /, but you don't have enough room to take it\.$/);
    assert.equal(h.stage(full), 6);
    h.ticks(full, 3);
    const twice = enter(t, { stage: 6, side, items: needs, at: beside });
    h.ticks(twice, 2);
    await twice.connection.dispatch([click(chest), click(chest)]);
    h.ticks(twice, 6);
    assert.equal(amount(twice, item), 1);
  });
}
