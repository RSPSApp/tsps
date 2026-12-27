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

test("Inspect without a crystal seed shows the box and asks nothing", async (t) => {
  const f = inStoreroom(t, [2793, 4255], 0, []);
  await h.clickObject(f, BOWL, [2793, 4256]);
  assert.equal(h.shown(f)?.who, "StatementDialogue");
  await h.continueLine(f);
  assert.equal(h.shown(f), null);
  assert.deepEqual(madeUp(f), []);
});
