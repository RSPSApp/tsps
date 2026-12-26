// Run after `yarn build`: node --test tests/shadows-of-custodia-hand-overs.test.cjs
//
// What Shadows of Custodia takes or gives is looked at again when the box that does it shows: something dropped, banked or handed
// over since the talk began ends the talk there. Ours: no public recording loses anything on the way. Real packets, every plugin.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const X = require("./helpers/shadows-of-custodia.cjs");
const { h, FLAG, LOC, talkTo, click, tick, send, each, actor, state, pack, until, says, KINDS, replaceTalk, stillUp, AWAY } = X;
let I;

before(async () => { ({ I } = await X.setup()); });
after(h.teardown);

const lose = (f, id, amount = 1) => f.player.getInventory().deleteNumber(id, amount);
const BANK = [1348, 3353, 0], WALL = [1377, 3358, 0];

test("the parents are shown no scrap that has gone since they were told of it", async () => {
  await each(async (t) => {
    const f = actor(t, { stage: 9, flags: FLAG.SILLYMAN, items: () => [I.WET_FABRIC_SCRAP] });
    await talkTo("AEMILIA")(f);
    await until(f, says("Yes. Do you recognise this scrap"));
    lose(f, I.WET_FABRIC_SCRAP);
    await h.continueLine(f);
    tick(f);
    assert.equal(h.shown(f), null, "the talk ends");
    assert.equal(h.stage(f), 9);
  });
});

test("the plank gives its scrap to a rod still carried, with room for it, once", async () => {
  const lost = {
    "the rod gone": [(f) => lose(f, I.FISHING_ROD), []],
    "the pack full": [(f) => f.player.getInventory().adds(I.TINDERBOX, f.player.getInventory().getFreeSlots()), ["You need more inventory space."]],
    "the stage gone on": [(f) => h.quest().setStage(f.player, 10), []],
  };
  for (const [what, [change, messages]] of Object.entries(lost)) await each(async (t) => {
    const f = actor(t, { stage: 6, at: BANK, items: () => [I.FISHING_ROD] });
    await click(LOC.PLANK, [1347, 3354])(f);
    await h.continueLine(f);
    tick(f, 2);
    change(f);
    const stage = h.stage(f), said = f.messages.length;
    tick(f, 8);
    assert.deepEqual([pack(f, I.WET_FABRIC_SCRAP), h.stage(f), h.shown(f)], [0, stage, null], what);
    assert.deepEqual(f.messages.slice(said).map(({ text }) => text), messages, what);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, what);
    assert.equal(f.animations.at(-1).id, 0xffff, `${what}: the rod is put away`);
  });
});

test("the wall is not said to be done when the logs or the hammer have gone", async () => {
  for (const id of ["MAPLE_LOGS", "HAMMER"]) await each(async (t) => {
    const f = actor(t, { stage: 15, at: WALL, items: () => [I.HAMMER, ...Array(4).fill(I.MAPLE_LOGS)] });
    await click(LOC.WALL, [1378, 3358])(f);
    await h.continueLine(f);
    lose(f, I[id]);
    const was = state(f), said = f.said.length;
    tick(f, 6);
    assert.equal(h.shown(f), null, id);
    assert.deepEqual(f.said.slice(said).filter(({ text }) => text), [], id);
    assert.deepEqual(state(f), was, id);
  });
});

test("Destroy asks only a player who is still there, with no other chat up", async () => {
  const PROMPT = 584;
  const last = async (t) => {
    const f = actor(t, { stage: 9, items: () => [I.WET_FABRIC_SCRAP] });
    await X.destroyScrap(f);
    await until(f, says("Yet I could still ask them"));
    await h.continueLine(f);
    return f;
  };
  await each(async (t) => {
    const f = await last(t);
    tick(f);
    assert.equal(f.player.getPacketSender().getChatboxGroupId(), PROMPT, "asked");
  });
  await each(async (t) => {
    const f = await last(t);
    AWAY["a move by the server"](f);
    tick(f, 3);
    assert.equal(f.player.getPacketSender().getChatboxGroupId(), -1, "moved away");
  });
  for (const kind of KINDS) await each(async (t) => {
    const f = await last(t), other = replaceTalk(f, kind);
    tick(f, 3);
    stillUp(f, other, kind);
  });
});

test("Destroy confirms the clicked slot, even with two scraps", async () => {
  for (const remove of ["never", "before prompt", "before confirmation"]) await each(async (t) => {
    const f = actor(t, { stage: 9 }), inventory = f.player.getInventory(), id = I.WET_FABRIC_SCRAP;
    for (const slot of [0, 5]) inventory.setItem(slot, new h.core.Item(id, 1));
    await send(f, { type: "widget_action", widgetId: 149 << 16, groupId: 149, childId: 0, buttonNum: 7, slot: 5, itemId: id });
    tick(f);
    await until(f, says("Yet I could still ask them"));
    await h.continueLine(f);
    if (remove === "before prompt") inventory.deleteAtSlot(5, 1);
    tick(f);
    assert.equal(f.player.getPacketSender().getChatboxGroupId(), remove === "before prompt" ? -1 : 584);
    if (remove === "before confirmation") inventory.deleteAtSlot(5, 1);
    await send(f, { type: "dialogue_continue", widgetId: 584 << 16, childIndex: 1 });
    tick(f, 2);
    assert.equal(inventory.get(0)?.getId(), id);
    assert.notEqual(inventory.get(5)?.getId(), id);
    assert.equal(Boolean(X.flagsOf(f) & 128), remove === "never");
  });
});

test("a move or a window in the tick before Destroy prevents the question", async () => {
  const moves = {
    sameTile: [(f) => f.player.moveTo(f.player.getLocation().clone()), () => true],
    force: [(f) => X.force(f, 1), (f) => f.player.getForceMovement() == null],
  };
  for (const [name, [open, up]] of Object.entries({ ...moves, ...X.WINDOWS })) await each(async (t) => {
    const f = actor(t, { stage: 9, items: () => [I.WET_FABRIC_SCRAP] });
    await X.destroyScrap(f);
    await until(f, says("Yet I could still ask them"));
    await h.continueLine(f);
    open(f);
    tick(f, 3);
    assert.ok(up(f), name);
    assert.ok(!f.boxes.includes(584), name);
    assert.equal(pack(f, I.WET_FABRIC_SCRAP), 1);
  });
});

test("a banked scrap or one in a real grave is still owned", async () => {
  for (const npc of ["AEMILIA", "FRANCIS_2"]) for (const grave of [false, true]) await each(async (t) => {
    const f = actor(t, { stage: 9, flags: FLAG.SILLYMAN, items: () => grave ? [...Array(4).fill(I.ABYSSAL_WHIP), I.WET_FABRIC_SCRAP] : [] });
    if (grave) {
      AWAY["a death"](f);
      tick(f, 12);
      const stored = { player: f.player, grave: null, office: [] };
      h.PM.emitCustomEvent("gravestones:state", stored);
      assert.ok(stored.grave?.items.some(({ id }) => id === I.WET_FABRIC_SCRAP));
      f.player.moveTo(new h.core.Location(...X.TOWN));
      tick(f, 2);
    } else f.player.getBank(0).add(new h.core.Item(I.WET_FABRIC_SCRAP, 1), false);
    await talkTo(npc)(f);
    assert.ok(h.shown(f)?.text);
    for (let i = 0; i < 30 && h.shown(f)?.text; i++) await h.continueLine(f);
    assert.equal(h.stage(f), 9);
    assert.ok(!f.said.some(({ text }) => text?.startsWith("Yes. I followed a trail")));
  });
});

for (const lost of ["FISHING_ROD", "space", "HAMMER", "MAPLE_LOGS"]) {
  test(`losing ${lost} before Continue prevents the animation and busy lock`, () => each(async (t) => {
    const cast = lost === "FISHING_ROD" || lost === "space";
    const f = actor(t, cast ? { stage: 6, at: BANK, items: () => [I.FISHING_ROD] }
      : { stage: 15, at: WALL, items: () => [I.HAMMER, ...Array(4).fill(I.MAPLE_LOGS)] });
    await (cast ? click(LOC.PLANK, [1347, 3354]) : click(LOC.WALL, [1378, 3358]))(f);
    assert.ok(h.shown(f)?.text);
    if (lost === "space") f.player.getInventory().adds(I.TINDERBOX, f.player.getInventory().getFreeSlots());
    else lose(f, I[lost]);
    const was = state(f);
    await h.continueLine(f);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
    assert.equal(f.player.getDialogueManager().isActive(), false);
    assert.ok(!f.animations.some(({ id }) => id === (cast ? 622 : 3676)));
    assert.ok(!f.messages.some(({ text }) => text === "You cast out your line..."));
    tick(f, 8);
    assert.deepEqual(state(f), was);
  }));
}
