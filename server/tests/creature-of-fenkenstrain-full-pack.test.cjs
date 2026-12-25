// Run after `yarn build`: node --test tests/creature-of-fenkenstrain-full-pack.test.cjs
//
// What the castle hands to a full pack, against rsprox.net 369 (revision 231, a normal world): the clock's letter (tick
// 3623, with varbit 195) and the cupboard's brush (2716, 2721) fall to the ground with their item box, and the canes answer
// with a message box (2577). Letter and brush are the player's alone and gone after 200 ticks. The boxes and varbits are read from the packets.
const { before, after, test } = require("node:test");
const { h, assert, STAGE, setup, enter, varbitsSent, play, spadeDig, useOnLoc, clickLoc, amount, boxesSent, assertOwnDrop, fill, said, itemId, locId } = require("./creature-of-fenkenstrain-harness.cjs");

const WOUND_CLOCK = 195, CLOCK = [3540, 3545], BY_CLOCK = [3540, 3544, 1], CUPBOARD = [3546, 3563], BY_CUPBOARD = [3547, 3564, 0], CANES = [3551, 3564], BY_CANES = [3551, 3563, 0];
const OPEN = 1, SEARCH_OPEN = 2, OBJECT_BOX = 193, MESSAGE_BOX = 229, NO_ROOM = "You don't have enough inventory space.";
const LETTER_WORDS = "As you wind the old clock a letter falls out. Judging by the thick covering of dust it must have been here for some time.";

before(setup);
after(h.teardown);

const stacks = (f, item, [x, y, z]) => [...h.core.World.getItems()].filter((stack) => stack.getItem().getId() === itemId(item)
  && stack.getOwner() === f.player.getUsername() && stack.getPosition().equals(new h.core.Location(x, y, z)));
const ground = (f, item, tile) => stacks(f, item, tile).length;
function at(t, place, options = {}) {
  const f = enter(t, { stage: STAGE.COMPLETE, ...options });
  f.player.moveTo(new h.core.Location(...place));
  h.ticks(f, 2);
  return f;
}

test("the clock: varbit 195, the letter and its box on one tick, and only a wind while it is carried (3623-3643)", async (t) => {
  const f = at(t, BY_CLOCK);
  await clickLoc(f, locId("fenk_clock"), CLOCK);
  h.ticks(f, 3);
  assert.equal(h.shown(f).text, LETTER_WORDS);
  assert.deepEqual(boxesSent(f), [OBJECT_BOX]);
  assert.equal(amount(f, "LETTER"), 1, "before the box is continued");
  assert.deepEqual(varbitsSent(f, WOUND_CLOCK).map(([, value]) => value), [1]);
  await play(f);
  assert.equal(amount(f, "LETTER"), 1);
  await clickLoc(f, locId("fenk_clock"), CLOCK);
  h.ticks(f, 3);
  assert.ok(said(f).includes("You wind the old clock."));
  assert.deepEqual([boxesSent(f), amount(f, "LETTER"), varbitsSent(f, WOUND_CLOCK).length], [[OBJECT_BOX], 1, 1]);
  assert.equal(f.player.getPacketSender().getVarbit(WOUND_CLOCK), 1);
});

test("the clock with a full pack: the letter on the ground under the player, and the same box and varbit (3623)", async (t) => {
  const f = at(t, BY_CLOCK);
  fill(f);
  await clickLoc(f, locId("fenk_clock"), CLOCK);
  h.ticks(f, 3);
  assert.deepEqual([boxesSent(f), amount(f, "LETTER"), ground(f, "LETTER", BY_CLOCK)], [[OBJECT_BOX], 0, 1]);
  assert.deepEqual(varbitsSent(f, WOUND_CLOCK).map(([, value]) => value), [1]);
  await play(f);
  assert.equal(ground(f, "LETTER", BY_CLOCK), 1, "one");
  assertOwnDrop(f, stacks(f, "LETTER", BY_CLOCK)[0]);
  assert.equal(said(f).includes(NO_ROOM), false);
});

test("the cupboard with a full pack: a brush on the ground at every search, each with its box (2716, 2721)", async (t) => {
  const f = at(t, BY_CUPBOARD);
  fill(f);
  await clickLoc(f, locId("fenk_broomcupboard"), CUPBOARD, OPEN);
  h.ticks(f, 3);
  for (const searched of [1, 2]) {
    await clickLoc(f, locId("fenk_broomcupboard_open"), CUPBOARD, SEARCH_OPEN);
    h.ticks(f, 2);
    assert.equal(h.shown(f).text, "You find a garden brush in the cupboard.");
    assert.equal(boxesSent(f).length, searched);
    assert.equal(ground(f, "GARDEN_BRUSH", BY_CUPBOARD), searched);
  }
  for (const stack of stacks(f, "GARDEN_BRUSH", BY_CUPBOARD)) assertOwnDrop(f, stack);
  assert.equal(said(f).includes(NO_ROOM), false);
});

test("the canes with a full pack: a message box and no cane (2577)", async (t) => {
  const f = at(t, BY_CANES);
  fill(f, 1);
  await clickLoc(f, locId("fenk_canepile"), CANES);
  h.ticks(f, 2);
  assert.deepEqual([amount(f, "GARDEN_CANE"), boxesSent(f)], [1, []]);
  await clickLoc(f, locId("fenk_canepile"), CANES);
  h.ticks(f, 2);
  assert.deepEqual([amount(f, "GARDEN_CANE"), boxesSent(f)], [1, [MESSAGE_BOX]]);
  assert.equal(h.shown(f).text, "You don't have enough room in your inventory to take another cane.");
  assert.equal(said(f).includes(NO_ROOM), false);
});

/** Ours: no recording hands these to a full pack. [name, player, place, what is done, item]. */
const REFUSED = [
  ["the west bookcase", { stage: STAGE.PARTS }, [3542, 3557, 1], async (f) => { await clickLoc(f, locId("fenk_bookcase"), [3542, 3558]); await play(f, ["The Joy of Gravedigging"]); }, "MARBLE_AMULET"],
  ["the east bookcase", { stage: STAGE.PARTS }, [3555, 3557, 1], async (f) => { await clickLoc(f, locId("fenk_bookcase"), [3555, 3558]); await play(f, ["Handy Maggot Avoidance Techniques"]); }, "OBSIDIAN_AMULET"],
  ["a part's grave", { stage: STAGE.PARTS, items: ["SPADE"] }, [3503, 3576, 0], async (f) => { await spadeDig(f); h.ticks(f, 8); }, "TORSO"],
  ["the west chimney", { stage: STAGE.CONDUCTOR, items: ["EXTENDED_BRUSH_3"] }, [3543, 3555, 1], async (f) => { await useOnLoc(f, "EXTENDED_BRUSH_3", locId("fenk_fireplace"), [3544, 3555]); h.ticks(f, 8); }, "CONDUCTOR_MOULD"],
];
for (const [name, options, place, act, item] of REFUSED) {
  test(`${name} with a full pack: said, no item box, nothing lost, and given once there is room`, async (t) => {
    const f = at(t, place, options);
    fill(f);
    await act(f);
    assert.deepEqual([amount(f, item), ground(f, item, place)], [0, 0]);
    assert.equal(f.said.some(({ text }) => /^You find an? |you unearth|falls down/.test(text)), false, "no box says it was found");
    assert.ok(said(f).some((text) => text.startsWith(NO_ROOM.slice(0, -1))), said(f).join("|"));
    f.player.getInventory().deleteNumber(itemId("VIAL"), 1);
    await act(f);
    assert.equal(amount(f, item), 1);
    assert.ok(f.said.some(({ text }) => /^You find an? |you unearth|falls down/.test(text)));
  });
}
