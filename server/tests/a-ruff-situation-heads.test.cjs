// Run after `yarn build`: node --test tests/a-ruff-situation-heads.test.cjs
//
// Who says each line of a talk and how, against the recorded run: the chatbox, the head on it, its animation, the name and the words.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const X = require("./helpers/a-ruff-situation.cjs");
const RECORDED = require("./helpers/a-ruff-situation-lines.cjs");
const { h, actor, click, until, says, goOn, tick, varbit, text } = X;
let I;

before(async () => { ({ I } = await X.setup()); });
after(h.teardown);

/** The recorded boxes from the one that starts with `first` to the next that starts with `last`; one shown twice in a row counts once. */
function recorded(first, last) {
  const from = RECORDED.findIndex(([, , , , words]) => words.startsWith(first));
  const to = RECORDED.findIndex(([, , , , words], i) => i >= from && words.startsWith(last));
  assert.ok(from >= 0 && to >= from, `${first} to ${last}`);
  return once(RECORDED.slice(from, to + 1));
}
const once = (rows) => rows.filter((row, i) => !i || row.join() !== rows[i - 1].join());

/** Talk -> [the stage, where, what is carried, who is clicked, its first and last recorded words]. */
const TALKS = {
  "the guard and the dog at the bank": [15, X.BANK, () => [], 16504, "Woof woof!", "You'd better be quick!"],
  "the first scene": [40, X.COOKS, () => [], 16504, "Grrrrr...", "Yes of course"],
  "after the first scene": [50, X.COOKS, () => [I.STRAY_PUPPY], 16504, "We arrived at the right time.", "The stray dog barks in the direction"],
  "the goblins": [55, X.GOBLINS, () => [], 16523, "What mean Picklenose lose other dog?", "Human be quick."],
  "the goblins' trade": [65, X.GOBLINS, () => [I.STUFFED_DOG], 16523, "Human has returned.", "Oh, that's very kind of you."],
  "after the second puppy": [75, X.GOBLINS, () => [I.STRAY_PUPPY, I.STRAY_PUPPY_2], 16504, "Great! That's two puppies saved.", "The stray dog sniffs"],
  "the outlaws' scene": [85, X.CAMP, () => [], null, "Look what we got 'ere.", "You'll 'av to take 'em from us."],
  "after the third puppy": [95, X.RESCUE, () => [I.STRAY_PUPPY, I.STRAY_PUPPY_2], 16504, "Are you okay, little guy?", "You seem enthusiastic enough."],
  "the shelter": [105, X.SHELTER, () => X.PUPPIES(), 16486, "Talia, Chase! I have returned.", "Business is business."],
};
for (const [name, [stage, at, items, who, first, last]] of Object.entries(TALKS)) {
  test(`${name}: every box as recorded`, async (t) => {
    const f = actor(t, { stage, at, items: items() });
    if (who) await click(f, who, 1, 0);
    else { // a scene that a login takes up, once the welcome screen is closed
      await X.send(f, { type: "widget_action", widgetId: (378 << 16) | 72, groupId: 378, childId: 72, buttonNum: 1, slot: -1, itemId: -1 });
      tick(f);
      await Promise.resolve();
    }
    await until(f, (it) => it.boxes.at(-1)?.[4].startsWith(last));
    assert.deepEqual(once(f.boxes.filter(([, , , , words]) => words)), recorded(first, last));
  });
}

test("Talia's introduction is marked as she asks for someone worldly, and she only asks again once turned down", async (t) => {
  const f = actor(t);
  await click(f, 16486);
  await until(f, says("Not always."));
  assert.equal(varbit(f, 15911), 0);
  await goOn(f);
  assert.equal(varbit(f, 15911), 1);
  await until(f, (it) => !h.shown(it), ["No."]);
  await click(f, 16486);
  assert.equal(text(f), "Hello again.");
  assert.equal(varbit(actor(t, { stage: 10 }), 15911), 1, "who has started has heard her out");
});

test("a line no recording has keeps the presentation of the transcript, but for the eight inherited after the quest", async (t) => {
  const f = actor(t, { stage: 10 });
  await click(f, 16487);
  await until(f, (it) => !h.shown(it));
  assert.deepEqual([...new Set(f.boxes.map(([, , animation]) => animation))], [589]);
  const g = actor(t, { stage: 120 });
  await click(g, 16486);
  await until(g, (it) => !h.shown(it));
  assert.deepEqual(g.boxes.filter(([, , , , words]) => words).map(([, , animation]) => animation), [568, 567, 567, 575, 568, 568, 554, 589]);
});
