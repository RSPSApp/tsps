// Run after `yarn build`: node --test tests/creature-of-fenkenstrain-digging.test.cjs
//
// What a dig leaves behind, against rsprox.com f7b90a4870f943268c4ce094d791a998 (f7b9) and 90c11a149529499885bd2ed3740537b8
// (90c1), revision 243, normal worlds: varbit 197 goes to 0 as an empty grave is dug, and "... and you unearth ..." comes
// in the chat only when its box is continued. A grave's own Dig walks to its tile first: 6358fd9ecf394b8d9339fe19af6e3a97
// (6358), 062f9a696a544b7aaf2d622c1e1929ff (062f) and 4a4ce68a55b8468fa6927b09363e2835 (4a4c), revision 243 too.
const { before, after, test } = require("node:test");
const { h, assert, STAGE, VARBIT, setup, enter, beside, varbitsSent, play, spadeDig, useOnItem, clickLoc, send, amount, OTHER_CHATS, said, itemId, npcId, locId } = require("./creature-of-fenkenstrain-harness.cjs");

const TORSO = "... and you unearth a torso.", DIG = "You start digging...", EMPTY = "... but the grave is empty.";

before(setup);
after(h.teardown);

test("the box continued: the same words in the chat (f7b9 1303-1313)", async (t) => {
  const f = enter(t, { place: "torso", stage: STAGE.PARTS, items: ["SPADE"] });
  await spadeDig(f);
  h.ticks(f, 6);
  assert.equal(h.shown(f).text, TORSO);
  assert.equal(said(f).includes(TORSO), false, "not before the box is continued");
  await h.continueLine(f);
  h.ticks(f, 2);
  assert.equal(said(f).filter((text) => text === TORSO).length, 1);
});

test("dug again with the box up: no words in the chat, varbit 197 back to 0, the grave empty 6 ticks later (f7b9 1283-1296)", async (t) => {
  const f = enter(t, { place: "torso", stage: STAGE.PARTS, items: ["SPADE"] });
  await spadeDig(f);
  assert.deepEqual(varbitsSent(f, VARBIT.DIG_RESULT).map(([, value]) => value), [2]);
  h.ticks(f, 6);
  assert.equal(h.shown(f).text, TORSO);
  const from = f.tick;
  await spadeDig(f);
  const again = f.messages.find(({ tick, text }) => tick >= from && text === DIG);
  assert.ok(again, "the second dig starts");
  assert.deepEqual(varbitsSent(f, VARBIT.DIG_RESULT, from).map(([, value]) => value), [0]);
  h.ticks(f, 8);
  const empty = f.messages.find(({ text }) => text === EMPTY);
  assert.equal(empty?.tick - again.tick, 6);
  assert.equal(said(f).includes(TORSO), false, "the closed box leaves nothing in the chat");
  assert.equal(amount(f, "TORSO"), 1);
});

test("the head's box closed by something else: no words in the chat (90c1 898)", async (t) => {
  const f = enter(t, { place: "head", stage: STAGE.PARTS, items: ["SPADE"] });
  await spadeDig(f);
  h.ticks(f, 6);
  assert.equal(h.shown(f).text, "... and you unearth a decapitated head.");
  f.player.getPacketSender().sendInterfaceRemoval();
  h.ticks(f, 3);
  assert.deepEqual(said(f).filter((text) => text.includes("unearth")), []);
  assert.equal(amount(f, itemId("DECAPITATED_HEAD")), 1);
});

const DIG_OPTION = 2, DIG_SOUND = 1470;
const digSounds = (f, from) => f.calls.filter(({ name, tick, args }) => name === "sendSoundEffect" && tick >= from && args[0] === DIG_SOUND).map(({ args }) => args[1]);
const tile = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];

test("the spade's own Dig sounds twice, once looped (f7b9 1283, 90c1 1138)", async (t) => {
  const f = enter(t, { place: "torso", stage: STAGE.PARTS, items: ["SPADE"] });
  const from = f.tick;
  await spadeDig(f);
  assert.deepEqual(digSounds(f, from), [0, 3], "once, and three times");
  h.ticks(f, 2);
  const again = f.tick;
  await spadeDig(f);
  assert.deepEqual(digSounds(f, again), [], "a second click during the dig is silent (f7b9 1022)");
  assert.equal(f.animations.some(({ tick }) => tick >= again), false);
});

for (const [name, id, grave, from, at, value, text] of [
  ["the head's (6358 10030-10039, 062f 7100-7109, 4a4c 10622-10632)", "fenk_grave_poor", [3608, 3491], [3608, 3493, 0], [3608, 3490], 1, "... and you unearth a decapitated head."],
  ["the torso's (062f 7339-7350)", "fenk_grave", [3502, 3576], [3504, 3571, 0], [3503, 3576], 2, TORSO],
  ["the arms' (062f 7717-7725)", "fenk_grave", [3504, 3577], [3503, 3576, 0], [3504, 3576], 3, "... and you unearth a pair of arms."],
  ["the legs' (062f 7731-7739)", "fenk_grave", [3506, 3576], [3504, 3576, 0], [3505, 3576], 4, "... and you unearth a pair of legs."],
]) {
  test(`a grave's Dig, ${name}: to its tile, the dig 2 ticks after they reach it, with the looped sound alone`, async (t) => {
    const f = enter(t, { place: "torso", stage: STAGE.PARTS, items: ["SPADE"] });
    f.player.moveTo(new h.core.Location(...from));
    h.ticks(f, 2);
    const clicked = f.tick;
    await clickLoc(f, locId(id), grave, DIG_OPTION);
    let arrived = null;
    for (let i = 0; i < 20 && h.shown(f)?.text !== text; i++) {
      if (arrived === null && tile(f).join() === at.join()) arrived = f.tick;
      h.tick(f);
    }
    assert.deepEqual(tile(f), at);
    assert.equal(h.shown(f)?.text, text);
    const [[set, result]] = varbitsSent(f, VARBIT.DIG_RESULT, clicked);
    const started = f.messages.find(({ text: words }) => words === DIG).tick;
    assert.equal(result, value);
    assert.ok(set <= started);
    assert.deepEqual([started - arrived, f.tick - started], [2, 6]);
    assert.deepEqual(digSounds(f, clicked), [3]);
  });
}

test("a second click on the grave leaves one dig, and walking off before it starts none", async (t) => {
  const f = enter(t, { place: "torso", stage: STAGE.PARTS, items: ["SPADE"] });
  const click = { type: "object_option", id: locId("fenk_grave"), x: 3502, y: 3576, clickType: DIG_OPTION };
  await f.connection.dispatch([click, click]);
  h.ticks(f, 3);
  await clickLoc(f, locId("fenk_grave"), [3502, 3576], DIG_OPTION);
  h.ticks(f, 10);
  assert.equal(amount(f, "TORSO"), 1);
  assert.equal(said(f).filter((text) => text === DIG).length, 1);
  const g = enter(t, { place: "memorial", stage: STAGE.PARTS, items: ["SPADE"] });
  g.player.moveTo(new h.core.Location(3504, 3571, 0));
  h.ticks(g, 2);
  await clickLoc(g, locId("fenk_grave"), [3502, 3576], DIG_OPTION);
  await send(g, { type: "move", worldX: 3504, worldY: 3569, modifierFlags: 0 });
  h.ticks(g, 10);
  assert.equal(said(g).includes(DIG), false);
  assert.equal(amount(g, "TORSO"), 0);
});

test("the gardener's guide stays while a box is up, and goes once none is (6358 10039-10053)", async (t) => {
  const f = enter(t, { place: "garden", stage: STAGE.PARTS, items: ["SPADE", "PICKLED_BRAIN"], amulet: true, bits: 1 << 9 });
  await h.talk(f, beside(f, "fenk_gardener_multi_2"));
  await play(f, ["What happened to your head?"]);
  const guide = () => [...h.core.World.getNpcs()].find((npc) => npc?.getId?.() === npcId("fenk_gardener_multi") && npc.getOwner?.() === f.player);
  assert.ok(guide(), "he sets off");
  f.player.moveTo(new h.core.Location(3608, 3490, 0));
  guide().moveTo(new h.core.Location(3606, 3490, 0));
  h.tick(f);
  await spadeDig(f);
  h.ticks(f, 6);
  assert.equal(h.shown(f).text, "... and you unearth a decapitated head.");
  await useOnItem(f, "PICKLED_BRAIN", "DECAPITATED_HEAD");
  h.ticks(f, 3);
  assert.equal(h.shown(f).text, "You squeeze the pickled brain into the decapitated head.");
  assert.ok(guide(), "still there behind the second box");
  assert.equal(f.player.getPacketSender().getVarbit(VARBIT.DIRECTIONS), 1);
  await send(f, { type: "move", worldX: 3606, worldY: 3493, modifierFlags: 0 });
  h.ticks(f, 2);
  assert.equal(h.shown(f), null);
  assert.equal(guide(), undefined);
  assert.equal(f.player.getPacketSender().getVarbit(VARBIT.DIRECTIONS), 0);
  assert.equal(said(f).some((text) => text.includes("unearth")), false);
});

for (const [kind, open] of OTHER_CHATS) {
  test(`the gardener's guide stays while ${kind} replaces the head's box, and goes once it is closed`, async (t) => {
    const f = enter(t, { place: "garden", stage: STAGE.PARTS, items: ["SPADE"], amulet: true, bits: 1 << 9 });
    await h.talk(f, beside(f, "fenk_gardener_multi_2"));
    await play(f, ["What happened to your head?"]);
    const guide = () => [...h.core.World.getNpcs()].find((npc) => npc?.getId?.() === npcId("fenk_gardener_multi") && npc.getOwner?.() === f.player);
    f.player.moveTo(new h.core.Location(3608, 3490, 0));
    guide().moveTo(new h.core.Location(3606, 3490, 0));
    h.tick(f);
    await spadeDig(f);
    h.ticks(f, 6);
    assert.equal(h.shown(f).text, "... and you unearth a decapitated head.");
    f.player.getPacketSender().sendInterfaceRemoval();
    open(f);
    const group = f.player.getPacketSender().getChatboxGroupId();
    for (let i = 0; i < 25; i++) {
      h.tick(f);
      assert.ok(guide(), `there ${i} ticks on`);
      assert.equal(f.player.getPacketSender().getVarbit(VARBIT.DIRECTIONS), 1);
    }
    assert.equal(f.player.getPacketSender().getChatboxGroupId(), group);
    f.player.getPacketSender().sendInterfaceRemoval();
    h.ticks(f, 2);
    assert.equal(guide(), undefined);
    assert.equal(f.player.getPacketSender().getVarbit(VARBIT.DIRECTIONS), 0);
  });
}
