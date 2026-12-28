// Run after `yarn build`: node --test tests/recruitment-drive-interrupts.test.cjs
//
// Recruitment Drive's timed scenes broken off on every tick (helpers/recruitment-drive-scenes.cjs): the trip in and Sir Tinley's
// count, with what is particular to the trip and the statues' show.
const { before, after, test } = require("node:test");
const assert = require("node:assert/strict");
const { h, at, each, box } = require("./helpers/tears-of-guthix-interrupts.cjs");
const { BESIDE_TIFFY, setup, course, varbit, free, BOXES, answerBox } = require("./helpers/recruitment-drive.cjs");
const { SCENES, breakOff } = require("./helpers/recruitment-drive-scenes.cjs");

before(setup);
after(h.teardown);

breakOff("the trip in", "Sir Tinley's count");

test("another box over the trip ends it there, however soon that box is gone; the show waits for it", async () => {
  for (const [name, open] of Object.entries(BOXES)) for (let ticks = 2; ticks < 11; ticks++) for (const wait of [0, 1, 16]) await each(async (t) => {
    const f = await SCENES["the trip in"].start(t), what = `${name}, ${ticks} ticks on, closed ${wait} later`;
    h.ticks(f, ticks);
    open(f);
    h.ticks(f, wait);
    await answerBox(f, name, what);
    h.ticks(f, 16);
    assert.deepEqual(at(f), BESIDE_TIFFY, what);
    free(f, what);
  });
  await each(async (t) => {
    const f = await SCENES["the statues' show"].start(t);
    BOXES["a statement"](f);
    h.ticks(f, 60);
    assert.equal(h.shown(f).text, "An unrelated line.");
    assert.notEqual(varbit(f, 658), 0, "a statue is still missing");
    await answerBox(f, "a statement", "the show");
    h.ticks(f, 60);
    assert.equal(varbit(f, 658), 0, "the show has gone on");
  });
});

test("the show's last line holds clicks up to and on the fade in's tick; from the next a click closes it (e20a t4640-4643)", async (t) => {
  const { send } = require("./helpers/tears-of-guthix-interrupts.cjs");
  const f = await SCENES["the statues' show"].start(t);
  h.ticks(f, 41); // the show began 2 ticks ago
  assert.equal(varbit(f, 658), 0, "every statue is back");
  const own = box(f), click = () => send(f, { type: "move", worldX: at(f)[0], worldY: at(f)[1], modifierFlags: 0 });
  assert.equal(own[0], 231);
  for (let i = 0; i < 3; i++) {
    await click();
    assert.deepEqual(box(f), own, `${43 + i} ticks on`);
    h.tick(f);
  }
  // At +46 the fade in and then the click that came with it, as live's t4642.
  assert.equal(f.faded, false);
  await click();
  assert.deepEqual(box(f), own, "46 ticks on");
  await f.connection.dispatch([{ type: "move", worldX: at(f)[0], worldY: at(f)[1], modifierFlags: 0 }]);
  assert.deepEqual(box(f), own, "it waits for the click");
  h.tick(f);
  assert.equal(box(f)[0], -1, "47 ticks on");
});

test("quitting under Lady Table's held line lets go of the player's clicks at once, and by Sir Tiffy (ours)", async (t) => {
  const { send, widget } = require("./helpers/tears-of-guthix-interrupts.cjs"), GUIDE_PRICES = 464;
  const f = await SCENES["the statues' show"].start(t), { talks } = course();
  const prices = async (what) => {
    await send(f, widget(387, 3));
    assert.equal(f.player.getInterfaceId(), GUIDE_PRICES, what);
    f.player.getPacketSender().sendInterfaceRemoval();
  };
  assert.equal(talks.holding(f.player), true);
  course().quit(f.player);
  assert.deepEqual([talks.holding(f.player), box(f)[0]], [false, -1], "quit");
  await prices("in the room");
  // Whatever holds a line until the landing: it ends there.
  talks.hold(f.player, 4680, "A held line.");
  h.tick(f);
  assert.equal(course().run(f.player), null);
  assert.deepEqual([talks.holding(f.player), box(f)[0]], [false, -1], "by Sir Tiffy");
  h.ticks(f, 2); // The way back holds the player until it is over.
  await prices("by Sir Tiffy");
});

test("a box of another's own talk that is up as the first room begins outlives a move of the player", async (t) => {
  const f = await SCENES["the trip in"].start(t), sender = f.player.getPacketSender(), owner = {};
  h.ticks(f, 12);
  const open = () => sender.withChatboxOwner(owner, () => h.core.StatementDialogue.send(f.player, "An unrelated line."));
  open();
  h.ticks(f, 1);
  f.player.moveTo(f.player.getLocation().clone());
  open();
  h.ticks(f, 4);
  assert.deepEqual(box(f), [229, owner]);
});

test("a forced move on its way ends the trip and the held line", async () => {
  for (let ticks = 1; ticks < 11; ticks++) await each(async (t) => {
    const f = await SCENES["the trip in"].start(t), from = f.player.getLocation().clone();
    h.ticks(f, ticks);
    f.player.setForceMovement(new h.core.ForceMovement(from, new h.core.Location(1, 0, 0), 0, 30, 0, -1));
    h.ticks(f, 1);
    assert.equal(course().run(f.player), null, `${ticks} ticks on`);
    assert.equal(box(f)[0], -1);
    f.player.setForceMovement(null);
    h.ticks(f, 14);
    assert.deepEqual(at(f), BESIDE_TIFFY);
    free(f, `${ticks} ticks on`);
  });
});
