// Run after `yarn build`: node --test tests/tail-of-two-cats-reldo-reads.test.cjs
// Reldo reads about Robert the Strong (rsprox 243/921209 ticks 17794-17880): from "Fourth Age..." the quest shows 28 and
// he stands there with his book, until the player's "Doesn't sound very believable."
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const HERE = [3212, 3496, 0], RELDO = 4243, QUEST = 1028, READS = 1036, READ_BOOK = 1350;
const ASKED_GERTRUDE = 4, CATSPEAK_AMULET_E = 6544;
h.key = "a_tail_of_two_cats";
before(() => h.setup([HERE], { definitions: true }));
after(() => h.teardown());

/** Talks to Reldo up to the line that starts with `text`. */
async function reading(t, text) {
  const f = h.actor(t, { stage: ASKED_GERTRUDE, at: HERE, done: ["gertrudes_cat", "ictlharins_little_helper"] });
  f.player.getEquipment().setItem(h.core.Equipment.AMULET_SLOT, new h.core.Item(CATSPEAK_AMULET_E, 1));
  const reldo = h.spawn(f, RELDO, [3213, 3497, 0]);
  f.animations = [];
  const perform = reldo.performAnimation.bind(reldo);
  t.mock.method(reldo, "performAnimation", (animation) => { f.animations.push(animation.getId()); return perform(animation); });
  await h.talk(f, reldo);
  for (let i = 0; i < 60; i++) {
    const line = h.shown(f);
    if (line?.text.startsWith(text)) return f;
    if (!line) h.tick(f);
    else if (line.who === "menu") await h.choose(f, "I have a cat related question.");
    else await h.continueLine(f);
  }
  return assert.fail(`"${text}" never came: ${JSON.stringify(f.said.slice(-4))}`);
}
const shown = (f) => [QUEST, READS].map((id) => f.player.getPacketSender().getVarbit(id) || 0);

test("he reads from his book, and the quest shows 28", async (t) => {
  const f = await reading(t, "Fourth Age...");
  assert.deepEqual([shown(f), f.animations], [[28, 1], [READ_BOOK]]);
  assert.equal(h.stage(f), ASKED_GERTRUDE, "the saved step is his until the talk's end");
});

test("the book is away when the player doubts it, and the talk's end shows 30", async (t) => {
  const f = await reading(t, "Hmm... Doesn't sound very believable.");
  assert.deepEqual([shown(f), f.animations], [[28, 0], [READ_BOOK, -1]]);
  await h.converse(f, () => {});
  assert.deepEqual(shown(f), [30, 0]);
});

for (const [when, line] of [["while he reads", "Fourth Age..."], ["after the doubt line", "Hmm... Doesn't sound very believable."]]) {
  test(`a talk broken off ${when} leaves the book away and shows his step again`, async (t) => {
    const f = await reading(t, line);
    f.player.getDialogueManager().reset();
    f.player.getPacketSender().sendInterfaceRemoval();
    h.ticks(f, 3);
    assert.deepEqual([shown(f), f.animations], [[25, 0], [READ_BOOK, -1]]);
  });
}
