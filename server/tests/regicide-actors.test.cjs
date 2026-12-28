const assert = require("node:assert/strict");
const { test, before, after, afterEach } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
const { setup, AT, NPC, ITEM, HAD_TAR, DOWN_WELL, DEATH, STILL, LETTER, INDEXED_BOOK, actor, sender, slot, count, bits, tile, move, mine,
  login, logout, until, press, click, useOnLoc, LEAVE, STAY, COVER, forced, free } = require("./helpers/regicide-exits.cjs");

before(setup);
after(() => h.teardown());
// The world frees the slots of NPCs gone at the end of its cycle, which the harness does not run: over this file they would run out.
afterEach(() => h.core.World.getNpcs().releaseHeldSlots());

const elves = (f) => mine(f, NPC.IDRIS, NPC.MORVRAN, NPC.ESSYLLT);
async function challenge(t) {
  const f = actor(t, "cave", { stage: 2, bits: DOWN_WELL });
  login(f);
  until(f, () => h.shown(f), 50);
  return f;
}

for (const lines of [0, 2]) test(`leaving the ambush after ${lines} lines retires it and returning starts a new one`, async (t) => {
  for (const act of Object.values(LEAVE)) {
    const f = await challenge(t);
    for (let i = 0; i < lines; ++i) await h.continueLine(f);
    until(f, () => h.shown(f), 12);
    await act(f);
    h.ticks(f, 50);
    assert.equal(elves(f).length, 0);
    if (act === LEAVE["a death"]) continue;
    move(f, AT.cave);
    until(f, () => h.shown(f)?.npcId === NPC.IDRIS, 50);
    assert.equal(elves(f).length, 1);
    logout(f);
  }
});

test("a second click while Idris dies cannot summon another pair of scouts", async (t) => {
  for (const complete of [true, false]) {
    const f = await challenge(t), [idris] = elves(f);
    for (let i = 0; i < 3; i++) idris.process();
    await h.continueLine(f);
    await h.continueLine(f);
    h.tick(f);
    await f.connection.dispatch([{ type: "npc_option", index: idris.getIndex(), clickType: 1 }]);
    h.ticks(f, 2);
    assert.notEqual(h.shown(f)?.npcId, NPC.IDRIS, "no second challenge on the dying actor");
    h.ticks(f, 9);
    assert.equal(elves(f).length, 2);
    if (complete) {
      for (let i = 0; i < 40 && h.stage(f) === 2; i++) {
        if (h.shown(f)) await h.continueLine(f); else h.tick(f);
      }
      assert.equal(h.stage(f), 3);
      h.ticks(f, 12);
    } else logout(f);
    assert.equal(elves(f).length, 0);
  }
});

test("removing a scout retires the pair and its dialogue", async (t) => {
  const f = await challenge(t);
  await h.continueLine(f);
  await h.continueLine(f);
  until(f, () => h.shown(f));
  assert.equal(elves(f).length, 2);
  h.core.World.getNpcs().remove(elves(f)[0]);
  h.ticks(f, 3);
  assert.equal(elves(f).length, 0);
  assert.equal(h.shown(f), null);
  assert.equal(h.stage(f), 2);
  move(f, AT.varrock);
  h.ticks(f, 2);
  move(f, AT.cave);
  until(f, () => h.shown(f)?.npcId === NPC.IDRIS, 50);
});

for (const exit of ["road", "message"]) test(`Arianwyn rechecks the ${exit} behind a make menu`, async (t) => {
  const f = actor(t, "road", { stage: 13, items: [ITEM.IORWERTHS_MESSAGE] });
  const enter = () => f.connection.dispatch([{ type: "move", worldX: 2599, worldY: 3297, modifierFlags: 0, run: false }]);
  h.tick(f);
  await enter();
  until(f, () => mine(f, NPC.ARIANWYN).length);
  const [open, up] = COVER["a make menu"];
  await open(f);
  h.ticks(f, 40);
  assert.ok(up(f));
  if (exit === "road") move(f, AT.road);
  else f.player.getInventory().deleteAtSlot(slot(f, ITEM.IORWERTHS_MESSAGE));
  sender(f).sendInterfaceRemoval();
  h.ticks(f, 5);
  assert.equal(h.shown(f), null);
  assert.equal(mine(f, NPC.ARIANWYN).length, 0);
  assert.equal(h.stage(f), 13);
  if (exit === "message") {
    f.player.getInventory().add(new h.core.Item(ITEM.IORWERTHS_MESSAGE, 1), false);
    move(f, AT.road);
    h.ticks(f, 2);
  }
  await enter();
  until(f, () => h.shown(f)?.npcId === NPC.ARIANWYN);
});

// ---- somebody else -------------------------------------------------------------------------------
test("another player at the same places: each has their own scene, and a click on the other's does nothing", async (t) => {
  const f = actor(t, "road", { stage: 13, items: [ITEM.IORWERTHS_MESSAGE] });
  h.tick(f);
  await f.connection.dispatch([{ type: "move", worldX: 2575, worldY: 3297, modifierFlags: 0, run: false }]);
  until(f, () => h.shown(f));
  const other = actor(t, "road", { stage: 13, items: [ITEM.IORWERTHS_MESSAGE] }), [hers] = mine(f, NPC.ARIANWYN);
  move(other, [2602, 3298, 0]);
  await other.connection.dispatch([{ type: "npc_option", index: hers.getIndex(), clickType: 1 }]);
  h.ticks(other, 6);
  assert.equal(h.shown(other)?.npcId, undefined, "not theirs to talk to");
  assert.match(h.shown(f)?.text ?? "", /^Are you the human/, "and the first one's talk stays");
  await other.connection.dispatch([{ type: "move", worldX: 2575, worldY: 3297, modifierFlags: 0, run: false }]);
  until(other, () => h.shown(other));
  assert.equal(mine(other, NPC.ARIANWYN).length, 1, "their own Arianwyn");
  assert.equal(mine(f, NPC.ARIANWYN)[0], hers);
  logout(other);
  assert.equal(mine(f, NPC.ARIANWYN).length, 1, "one leaving takes only their own");

  const a = actor(t, "cave", { stage: 2, bits: DOWN_WELL }), b = actor(t, "cave", { stage: 2, bits: DOWN_WELL });
  login(a);
  until(a, () => h.shown(a), 45);
  await b.connection.dispatch([{ type: "npc_option", index: mine(a, NPC.IDRIS)[0].getIndex(), clickType: 1 }]);
  h.ticks(b, 5);
  assert.equal(h.shown(b), null);
  assert.equal(h.stage(a), 2);
});

for (const lines of [0, 2]) test(`nearby relocation after ${lines} lines restarts the ambush without leaving the exit`, async (t) => {
  const f = await challenge(t);
  for (let i = 0; i < lines; i++) await h.continueLine(f);
  until(f, () => h.shown(f));
  const old = elves(f);
  move(f, [2313, 3216, 0]);
  await h.continueLine(f);
  h.ticks(f, 2);
  assert.equal(elves(f).length, 0);
  assert.equal(h.shown(f), null);
  until(f, () => h.shown(f)?.npcId === NPC.IDRIS, 50);
  assert.equal(elves(f).length, 1);
  assert.ok(!old.includes(elves(f)[0]));
  await STAY.Escape(f);
  await h.talk(f, elves(f)[0]);
  assert.equal(h.shown(f)?.npcId, NPC.IDRIS);
  logout(f);
});

for (const when of ["talk", "letter", "relocation"]) test(`Arianwyn retires on ${when} interruption and the road works again`, async (t) => {
  const f = actor(t, "road", { stage: 13, items: [ITEM.IORWERTHS_MESSAGE] });
  const walk = (worldX) => h.dispatch(f, { type: "move", worldX, worldY: 3297, modifierFlags: 0, run: false });
  h.tick(f);
  await walk(2599);
  until(f, () => h.shown(f)?.npcId === NPC.ARIANWYN);
  const [npc] = mine(f, NPC.ARIANWYN);
  if (when === "letter") {
    for (let i = 0; i < 20 && f.player.getInterfaceId() !== LETTER; i++) await h.continueLine(f);
    assert.equal(f.player.getInterfaceId(), LETTER);
  }
  if (when === "relocation") move(f, [2599, 3297, 0]);
  else h.core.World.getNpcs().remove(npc);
  h.ticks(f, 4);
  assert.equal(mine(f, NPC.ARIANWYN).length, 0);
  assert.equal(h.shown(f), null);
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (231 << 16) | 5, childIndex: -1 }]);
  await STAY.Escape(f);
  h.ticks(f, 2);
  assert.equal(h.shown(f), null);
  assert.equal(h.stage(f), 13);
  await walk(2603);
  until(f, () => tile(f)[0] === 2603);
  await walk(2599);
  until(f, () => h.shown(f)?.npcId === NPC.ARIANWYN);
  assert.ok(mine(f, NPC.ARIANWYN)[0] !== npc);
});

test("removing the King's Messenger invalidates his reply and brings a fresh delivery", async (t) => {
  const f = actor(t, "road", { stage: 0 });
  login(f);
  until(f, () => h.shown(f), 1250);
  const [npc] = mine(f, NPC.MESSENGER);
  h.core.World.getNpcs().remove(npc);
  await h.continueLine(f);
  assert.equal(h.shown(f), null);
  assert.equal(h.stage(f), 0);
  until(f, () => h.shown(f), 65);
  assert.equal(mine(f, NPC.MESSENGER).length, 1);
  for (let i = 0; i < 12 && h.stage(f) === 0; i++) await h.continueLine(f);
  assert.equal(count(f, ITEM.KINGS_MESSAGE), 1);
});
