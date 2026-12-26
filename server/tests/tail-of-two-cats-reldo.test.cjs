// Run after `yarn build`: node --test tests/tail-of-two-cats-reldo.test.cjs
// Reldo reads of Robert the Strong in A Tail of Two Cats: rsprox.com dee90af81a064f0c9aef3eb9bf6127e5 t17794, t17831, revision 243.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const { h, NPC, REGIONS, actor, talkTo, varbit, WAYS_OUT, WINDOWS } = require("./tail-of-two-cats-harness.cjs");
before(() => h.setup(REGIONS));
after(() => h.teardown());
const BOOK = 1036, READS = 1350, RESET = -1, PICK = ["I have a cat related question."];

/** Reldo up to the line before he reads, then what he plays from there. */
async function reading(t) {
  const f = actor(t, 4);
  await talkTo(f, NPC.RELDO, "Ah, Robert the Strong.", PICK);
  assert.deepEqual([varbit(f, 1028), varbit(f, BOOK)], [25, 0]);
  f.played = [];
  const play = f.npc.performAnimation.bind(f.npc);
  f.npc.performAnimation = (animation) => { f.played.push(animation.getId()); return play(animation); };
  await h.continueLine(f);
  assert.ok(h.shown(f).text.startsWith("Fourth Age... Popular Lore..."));
  return f;
}

test("he takes his book out as he reads, and puts it away at the player's doubt", async (t) => {
  const f = await reading(t);
  assert.deepEqual([h.stage(f), varbit(f, 1028), varbit(f, BOOK), f.played], [4, 28, 1, [READS]]);
  for (let i = 0; i < 60 && h.shown(f).text !== "Hmm... Doesn't sound very believable."; i++) {
    assert.equal(varbit(f, BOOK), 1);
    await h.continueLine(f);
  }
  assert.deepEqual([varbit(f, BOOK), f.played], [0, [READS, RESET]]);
  for (let i = 0; i < 60 && h.shown(f); i++) await h.continueLine(f);
  assert.deepEqual([h.stage(f), varbit(f, 1028), f.played.length], [5, 30, 2]);
});

for (const [name, out] of [...Object.entries(WAYS_OUT), ...Object.entries(WINDOWS).map(([key, [open]]) => [`behind ${key}`, open]),
  ["with the chat closed", (f) => f.player.getPacketSender().sendInterfaceRemoval()]]) {
  test(`${name}: the book is put away, and the talk can be had again`, async (t) => {
    const f = await reading(t);
    out(f);
    h.ticks(f, 2);
    assert.deepEqual([varbit(f, BOOK), f.played, h.stage(f)], [0, [READS, RESET], 4]);
  });
}

test("nothing of it is saved: a login shows the stage, and he reads again when asked", async (t) => {
  const left = await reading(t);
  assert.equal(left.player.getAttribute("quest.a_tail_of_two_cats.flags") ?? 0, 0);
  const f = actor(t, 4);
  assert.equal(varbit(f, 1028), 25);
  await talkTo(f, NPC.RELDO, "Let's ask Bob!", PICK);
  assert.equal(h.stage(f), 5);
});

test("another dialogue puts the book away without waiting for that dialogue to end", async (t) => {
  const f = await reading(t);
  const { DialogueChainBuilder, StatementDialogue } = h.core;
  const owner = Object.freeze({});
  f.player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, "Another talk.")), owner);
  h.ticks(f, 2);
  assert.deepEqual([varbit(f, BOOK), varbit(f, 1028), f.played], [0, 25, [READS, RESET]]);
  assert.equal(f.player.getDialogueManager().getOwner(), owner);
  assert.equal(h.shown(f)?.text, "Another talk.");
});
