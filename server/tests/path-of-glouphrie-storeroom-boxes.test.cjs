"use strict";

/**
 * The Path of Glouphrie: the storeroom's chests, the singing bowl's Inspect and the crystal chime show live's item boxes
 * (rsprox 1694, main game, rev 226: t2968, t2995, t3010 chests; t3022-t3032 bowl and chime).
 */
const { after, before, test } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./quest-capture-harness.cjs");

const FIRST_SHAPES_CHEST = 49617, KEY_CHEST = 49615, GOLDEN_CHEST = 49612, BOWL = 49910;
const CHEST_KEY = 28573, STRONGROOM_KEY = 28574, CHIME_SEED = 28575, CHIME = 28577, NOTES = 28579;
const RED_CIRCLE = 9597, RED_TRIANGLE = 9598;
const SECOND_SHAPES = 1 << 12, FIRST_KEY = 1 << 24;
const SING_SEQ = 8459;
// The monoliths as the recorded pushes leave them when the way to the golden chest is open.
const PUSHED = JSON.stringify([[2788, 4246], [2787, 4254], null, [2787, 4256], [2791, 4256]]);

h.key = "the_path_of_glouphrie";
before(() => h.setup([[2789, 4250]], { definitions: true }));
after(() => h.teardown());

const inStoreroom = (t, at, bits, items) => h.actor(t, {
  stage: 12, at: [...at, 0], items,
  attributes: { "quest.the_path_of_glouphrie.bits": bits, "the-path-of-glouphrie:monoliths": PUSHED },
});
const current = (f) => f.player.getDialogueManager().getCurrent();
const madeUp = (f) => f.messages.filter(({ text }) => /elven artefacts|hums faintly|forms into a crystal chime/.test(text));

for (const [name, id, chest, at, bits, items, text, shown] of [
  ["a shapes chest", FIRST_SHAPES_CHEST, [2791, 4249], [2791, 4250], 0, [],
    "You search the chest and find some crystalline discs.", [RED_CIRCLE, RED_TRIANGLE]],
  ["the key chest", KEY_CHEST, [2785, 4261], [2785, 4260], SECOND_SHAPES, [],
    "You picklock the chest and find a key and a book inside.", [CHEST_KEY, NOTES]],
  ["the golden chest", GOLDEN_CHEST, [2789, 4258], [2789, 4257], SECOND_SHAPES | FIRST_KEY, [CHEST_KEY],
    "You unlock the chest and find a key and a crystal seed inside.", [STRONGROOM_KEY, CHIME_SEED]],
]) {
  test(`${name} shows live's item box with what was found`, async (t) => {
    const f = inStoreroom(t, at, bits, items);
    await h.clickObject(f, id, chest);
    assert.deepEqual(h.shown(f), { who: "DoubleItemStatementDialogue", text, npcId: undefined });
    assert.deepEqual(current(f).getItemIds(), shown);
    assert.deepEqual(madeUp(f), []);
  });
}

test("Inspect on the singing bowl shows live's box, asks to make the chime, and the chime's box follows the song", async (t) => {
  const f = inStoreroom(t, [2793, 4255], 0, [CHIME_SEED]);
  await h.clickObject(f, BOWL, [2793, 4256]);
  assert.deepEqual(h.shown(f), {
    who: "StatementDialogue",
    text: "It's a beautiful and elegant-looking crystal bowl, much like the one in Brimstail's cave. Every now and again you're sure you can hear the bowl resonate with sounds echoing around the cave.",
    npcId: undefined,
  });
  await h.continueLine(f);
  assert.deepEqual(h.shown(f), { who: "menu", text: "Yes.|No.", title: "Use the bowl to create a crystal chime?" });
  await h.choose(f, "Yes.");
  const sang = f.tick;
  assert.deepEqual([CHIME_SEED, CHIME].map((id) => f.player.getInventory().getAmount(id)), [0, 1]);
  assert.ok(f.animations.some(({ id }) => id === SING_SEQ), "the song's animation");
  assert.notEqual(h.shown(f)?.who, "ItemStatementDialogue", "the chime's box waits for the song");
  for (let i = 0; i < 8 && h.shown(f)?.who !== "ItemStatementDialogue"; i++) h.tick(f);
  assert.deepEqual(h.shown(f), {
    who: "ItemStatementDialogue",
    text: "With the help of the crystal bowl, you sing a beautiful song and shape the crystals.",
    npcId: undefined,
  });
  assert.equal(current(f).getItemId(), CHIME);
  assert.ok(f.tick - sang >= 4 && f.tick - sang <= 6, `the box ${f.tick - sang} ticks after the song (live: 5)`);
  assert.deepEqual(madeUp(f), []);
});

/** Inspect, the bowl's box, then Yes: the song starts and the 5 ticks begin. */
async function sing(t) {
  const f = inStoreroom(t, [2793, 4255], 0, [CHIME_SEED]);
  await h.clickObject(f, BOWL, [2793, 4256]);
  await h.continueLine(f);
  await h.choose(f, "Yes.");
  assert.equal(f.player.getInventory().getAmount(CHIME), 1);
  return f;
}
const tile = (f) => `${f.player.getLocation().getX()},${f.player.getLocation().getY()},${f.player.getLocation().getZ()}`;
const chimeBox = (f) => h.shown(f)?.who === "ItemStatementDialogue";

// rsprox 227/910295 t2039-t2044 (a Leagues V world, a Prifddinas bowl: seq 8459, sound 8, the same box 5 ticks on): walk
// clicks at t2040 and t2041, and the player stays on their tile until the box.
test("a walk click in the 5 ticks after the song does not move the player; the box comes, and they walk after", async (t) => {
  const f = await sing(t);
  const start = tile(f);
  await f.connection.dispatch([{ type: "move", worldX: 2791, worldY: 4250, modifierFlags: 0, run: false }]);
  for (let i = 0; i < 8 && !chimeBox(f); i++) {
    h.tick(f);
    assert.equal(tile(f), start, `held on the tile ${i + 1} ticks after the click`);
  }
  assert.ok(chimeBox(f), "the chime's box still comes");
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, "the hold is let go with the box");
  h.ticks(f, 2);
  assert.equal(tile(f), start, "the click made while held is not kept for later");
  assert.ok(chimeBox(f));
  await f.connection.dispatch([{ type: "move", worldX: 2791, worldY: 4250, modifierFlags: 0, run: false }]);
  h.ticks(f, 2);
  assert.notEqual(tile(f), start, "a walk after the box moves them");
});

test("moved off the tile in the 5 ticks (as a teleport or a respawn moves them), no chime box follows them", async (t) => {
  const f = await sing(t);
  h.tick(f);
  f.player.moveTo(new h.core.Location(2791, 4250, 0));
  h.ticks(f, 8);
  assert.equal(h.shown(f), null, "no box where they were moved to");
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, "and they are not left held");
});

for (const [name, open, shown] of [
  ["a box", (f) => f.player.getDialogueManager().startDialogues(
    new h.core.DialogueChainBuilder().add(new h.core.StatementDialogue(0, "Something else."))),
  { who: "StatementDialogue", text: "Something else.", npcId: undefined }],
  ["a menu", (f) => h.MultiChatboxPrompt.showPrompt("test", f.player, "Something else?", ["One.", () => {}, "Two.", () => {}]),
    { who: "menu", text: "One.|Two.", title: "Something else?" }],
]) {
  test(`${name} opened in the 5 ticks stays open: the chime's box does not replace it`, async (t) => {
    const f = await sing(t);
    h.tick(f);
    open(f);
    h.ticks(f, 8);
    assert.deepEqual(h.shown(f), shown);
  });
}

test("Inspect without a crystal seed shows the box and asks nothing", async (t) => {
  const f = inStoreroom(t, [2793, 4255], 0, []);
  await h.clickObject(f, BOWL, [2793, 4256]);
  assert.equal(h.shown(f)?.who, "StatementDialogue");
  await h.continueLine(f);
  assert.equal(h.shown(f), null);
  assert.deepEqual(madeUp(f), []);
});
