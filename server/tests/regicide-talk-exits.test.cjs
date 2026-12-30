// Run after `yarn build`: node --test tests/regicide-talk-exits.test.cjs
// The two talks of Regicide that go on after their box is gone, left by every way out: Arianwyn's from Iorwerth's letter, and the
// king's last line, whose continue completes the quest. What another feature opens stays, and nothing opens over it. Ours: no
// public recording leaves one part-way. Real packets, plugins, cache and map.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
const { setup, NPC, ITEM, DEATH, BANK, LETTER, SCROLL, actor, sender, count, mine, logout, until, LEAVE, STAY, COVER } = require("./helpers/regicide-exits.cjs");

before(setup);
after(() => h.teardown());

const goOn = (f, group) => f.connection.dispatch([{ type: "dialogue_continue", widgetId: (group << 16) | 5, childIndex: -1 }]);

test("Iorwerth's letter with Arianwyn: her talk goes on only to a player who is there with nothing in its place", async (t) => {
  const reading = async () => {
    const f = actor(t, "road", { stage: 13, items: [ITEM.IORWERTHS_MESSAGE] });
    h.tick(f);
    await f.connection.dispatch([{ type: "move", worldX: 2575, worldY: 3297, modifierFlags: 0, run: false }]);
    until(f, () => h.shown(f));
    for (let i = 0; i < 20 && f.player.getInterfaceId() !== LETTER; i++) await h.continueLine(f);
    assert.equal(f.player.getInterfaceId(), LETTER);
    return f;
  };
  const next = "I had no idea! Why would the king do this?";
  for (const [how, act] of Object.entries({ ...LEAVE, ...STAY, ...COVER })) {
    const f = await reading(), [does, up] = [act].flat();
    await does(f);
    h.ticks(f, 8);
    if (LEAVE[how]) {
      if (h.shown(f)?.npcId !== DEATH) assert.equal(h.shown(f), null, how);
      assert.equal(h.stage(f), 13, how);
      continue;
    }
    if (up) assert.ok(up(f), `${how}: still open`);
    if (up || f.player.getInterfaceId() === LETTER) sender(f).sendInterfaceRemoval();
    h.ticks(f, 3);
    if (!h.shown(f)) await h.talk(f, mine(f, NPC.ARIANWYN)[0]);
    assert.equal(h.shown(f)?.text, next, `${how}: it goes on from the letter`);
  }
});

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
