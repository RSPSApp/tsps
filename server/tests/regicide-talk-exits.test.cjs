// Run after `yarn build`: node --test tests/regicide-talk-exits.test.cjs
// The king's last line, whose continue completes the quest, with something else opened over it: that stays, and the scroll waits.
// Ours: no public recording leaves it part-way. Real packets, plugins, cache and map.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
const { setup, NPC, ITEM, BANK, SCROLL, actor, sender, count, logout, COVER } = require("./helpers/regicide-exits.cjs");

before(setup);
after(() => h.teardown());

const goOn = (f, group) => f.connection.dispatch([{ type: "dialogue_continue", widgetId: (group << 16) | 5, childIndex: -1 }]);

test("the king's last line with something opened over it: that stays, and the quest completes once it is closed", async (t) => {
  for (const [how, [open, up]] of Object.entries(COVER)) for (const continued of [false, true]) {
    const f = actor(t, "lathas", { stage: 14, items: [ITEM.IORWERTHS_MESSAGE] }), what = `${how}${continued ? ", continued" : ""}`;
    await h.talk(f, h.spawn(f, NPC.LATHAS, [2579, 3292, 1]));
    for (let i = 0; i < 30 && !h.shown(f)?.text.startsWith("Anyway, I'll send word"); i++) await h.continueLine(f);
    assert.equal(count(f, ITEM.IORWERTHS_MESSAGE), 0);
    await open(f);
    if (continued && how !== "another's box") await goOn(f, 231);
    h.ticks(f, 6);
    assert.ok(up(f), `${what}: still open`);
    assert.equal(sender(f).isSubInterfaceOpen(SCROLL), false, `${what}: no scroll over it`);
    sender(f).sendInterfaceRemoval();
    h.ticks(f, 3);
    assert.deepEqual([h.stage(f), count(f, ITEM.COINS), f.player.getInterfaceId()], [15, 15000, SCROLL], `${what}: then it completes, once`);
    h.ticks(f, 5);
    assert.equal(count(f, ITEM.COINS), 15000, what);
  }
});

test("a logout with a window over the king's last line completes the quest", async (t) => {
  const f = actor(t, "lathas", { stage: 14, items: [ITEM.IORWERTHS_MESSAGE] });
  await h.talk(f, h.spawn(f, NPC.LATHAS, [2579, 3292, 1]));
  for (let i = 0; i < 30 && !h.shown(f)?.text.startsWith("Anyway, I'll send word"); i++) await h.continueLine(f);
  f.player.getBank(0).open();
  assert.equal(f.player.getInterfaceId(), BANK);
  h.tick(f);
  logout(f);
  assert.deepEqual([h.stage(f), count(f, ITEM.COINS)], [15, 15000]);
});
