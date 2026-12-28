// Run after `yarn build`: node --test tests/gertrudes-cat-sardine.test.cjs
//
// Doogle leaves on a raw sardine, as rsprox.com d1e95306cf6a48ca9716ec84bde90087 ticks 379-386 and
// b3ad9e0e3b004712aa75126a9c0300e8 ticks 1310-1317 (revision 243, normal worlds) show it. Real packets and every plugin.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const SARDINE = 327, LEAVES = 1573, SEASONED = 1552;
const BOX = "You rub the doogle leaves over the sardine.", LAST = "Nothing interesting happens.";

before(async () => {
  h.key = "gertrudes_cat";
  await h.setup([[3156, 3401]], { definitions: true });
});
after(h.teardown);

/** A backpack with the items on the given slots. */
function backpack(t, slots, stage = 1) {
  const f = h.actor(t, { stage, at: [3156, 3401, 0], done: [] });
  for (const [slot, id] of Object.entries(slots)) f.player.getInventory().setItem(Number(slot), new h.core.Item(id, 1));
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  return f;
}
const held = (f) => Object.fromEntries(f.player.getInventory().getItems().map((item, slot) => [slot, item?.getId() ?? -1]).filter(([, id]) => id > 0));
const said = (f) => f.messages.map(({ text, type }) => [type, text]);

async function use(f, from, to) {
  const at = (slot) => ({ slot, itemId: f.player.getInventory().getItems()[slot].getId() });
  f.messages.length = 0;
  await f.connection.dispatch([{ type: "inventory_use_on", ...at(from), target: { kind: "inventory", ...at(to) } }]);
  h.tick(f);
}

for (const [recording, leaves, sardine] of [["d1e95306cf6a48ca9716ec84bde90087 379", 11, 2], ["b3ad9e0e3b004712aa75126a9c0300e8 1310", 11, 8]]) {
  test(`the box, then the seasoned sardine in the raw one's slot: ${recording}`, async (t) => {
    const f = backpack(t, { [leaves]: LEAVES, [sardine]: SARDINE });
    await use(f, leaves, sardine);
    assert.equal(h.shown(f)?.text, BOX);
    h.ticks(f, 6);
    assert.deepEqual(held(f), { [leaves]: LEAVES, [sardine]: SARDINE }, "nothing changes while the box is up");
    assert.ok(!said(f).some(([, text]) => text === LAST));
    await h.continueLine(f);
    assert.equal(h.shown(f), null);
    assert.deepEqual(held(f), { [sardine]: SEASONED });
    assert.equal(said(f).filter(([, text]) => text === LAST).length, 1);
  });
}

test("the sardine on the leaves does the same, and only one of each is used", async (t) => {
  const f = backpack(t, { 0: SARDINE, 3: SARDINE, 5: LEAVES, 6: LEAVES });
  await use(f, 3, 5);
  await h.continueLine(f);
  assert.deepEqual(held(f), { 0: SARDINE, 3: SEASONED, 6: LEAVES });
});

test("Continue follows the selected leaves and sardine when both move past spares", async (t) => {
  const f = backpack(t, { 0: LEAVES, 1: SARDINE, 2: SARDINE, 11: LEAVES });
  await use(f, 11, 2);
  f.player.getInventory().swap(11, 12);
  f.player.getInventory().swap(2, 8);
  await h.continueLine(f);
  assert.deepEqual(held(f), { 0: LEAVES, 1: SARDINE, 8: SEASONED });
});

test("losing either selected ingredient before Continue never spends a spare", async (t) => {
  for (const lost of [2, 11]) {
    const f = backpack(t, { 0: LEAVES, 1: SARDINE, 2: SARDINE, 11: LEAVES });
    await use(f, 2, 11);
    f.player.getInventory().deleteAtSlot(lost, 1);
    const remaining = held(f);
    await h.continueLine(f);
    assert.deepEqual(held(f), remaining);
  }
});

test("a walk, a second use, or an item gone before the continue makes no sardine out of nothing", async (t) => {
  let f = backpack(t, { 0: SARDINE, 1: LEAVES });
  await use(f, 1, 0);
  await f.connection.dispatch([{ type: "move", worldX: 3158, worldY: 3401, modifierFlags: 0, run: false }]);
  h.ticks(f, 3);
  assert.equal(h.shown(f), null, "the walk closed the box");
  assert.deepEqual(held(f), { 0: SARDINE, 1: LEAVES });

  f = backpack(t, { 0: SARDINE, 1: LEAVES });
  await use(f, 1, 0);
  await use(f, 1, 0);
  for (let i = 0; i < 3 && h.shown(f); i++) await h.continueLine(f);
  assert.deepEqual(held(f), { 0: SEASONED });

  for (const lost of [LEAVES, SARDINE]) {
    f = backpack(t, { 0: SARDINE, 1: LEAVES });
    await use(f, 1, 0);
    f.player.getInventory().deleteNumber(lost, 1);
    await h.continueLine(f);
    assert.deepEqual(Object.values(held(f)), [lost === LEAVES ? SARDINE : LEAVES]);
  }

  // The raw sardine moved while the box was up: the one it is now is seasoned.
  f = backpack(t, { 0: SARDINE, 1: LEAVES });
  await use(f, 1, 0);
  f.player.getInventory().swap(0, 4);
  await h.continueLine(f);
  assert.deepEqual(held(f), { 4: SEASONED });
});
