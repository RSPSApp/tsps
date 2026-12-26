// Run after `yarn build`: node --test tests/fairytale-ii-fairy-nuff.test.cjs
//
// The two pauses of Fairy Nuff's talks against the public recordings named in fairytale-ii-harness.cjs.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, answerPrompt, LEFT, OTHERS, WINDOWS, setup, watchHooks, talkTo, bringUp, until, ticksUntil, count, of, texts } = require("./fairytale-ii-harness.cjs");

before(setup);
watchHooks(before, after);

const WELCOME = { place: "nuff", stage: 40, open: talkTo("FAIRY_NUFF", "nuff"), shows: "So what should we do about it" };
const HAND_OVER = { place: "nuff", stage: 60, items: ["QUEENS_SECATEURS_2"], open: talkTo("FAIRY_NUFF", "nuff"), shows: "You hand fairy Nuff the Queen's enchanted secateurs." };

test("Fairy Very Wise comes in: 45 and the message as the chat closes, her news eight ticks later (e409 t4406-4414)", async (t) => {
  const f = await bringUp(t, WELCOME);
  assert.equal(h.stage(f), 40);
  await h.continueLine(f);
  const closed = f.tick;
  assert.deepEqual([h.stage(f), h.shown(f), texts(f).filter((text) => text === "You see a fairy approaching ...").length], [45, null, 1]);
  ticksUntil(f, () => h.shown(f), "her news");
  assert.deepEqual([f.tick - closed, h.shown(f).who], [8, "Fairy Very Wise"]);
  await until(f, "That's easy I'll just pickpocket them off of him");
  assert.equal(h.stage(f), 50, "as the promise shows (t4460)");
});

test("the hand-over: 65, then 1808, the spell, and six ticks with the chat closed (e409 t5363-5373, bd5a t8481-8491)", async (t) => {
  const f = await bringUp(t, HAND_OVER);
  assert.deepEqual([h.stage(f), count(f, "QUEENS_SECATEURS_2")], [60, 1]);
  f.varbits.length = 0;
  await h.continueLine(f);
  const closed = f.tick;
  assert.deepEqual([h.stage(f), count(f, "QUEENS_SECATEURS_2"), h.shown(f)], [65, 0, null]);
  assert.deepEqual(f.varbits.map(([, key, value]) => [key, value]).filter(([key]) => [1808, 2326].includes(key)), [[2326, 65], [1808, 1]]);
  ticksUntil(f, () => h.shown(f), "her next line");
  assert.deepEqual([f.tick - closed, h.shown(f).text], [6, "Oh no! It didn't work! She's been asleep too long!"]);
});

for (const [name, box, wait] of [["Fairy Very Wise on her way", WELCOME, 8], ["Fairy Nuff's spell", HAND_OVER, 6]]) {
  test(`${name}: a player taken away or a chat of another's ends the talk`, async (t) => {
    for (const leave of [...Object.values(LEFT), (f) => answerPrompt(f, "amount"), (f) => answerPrompt(f, "text"), OTHERS["another's statement"], WINDOWS["the bank"][0]]) {
      const f = await bringUp(t, box);
      await h.continueLine(f);
      h.ticks(f, 2);
      const said = f.said.length;
      assert.equal(h.shown(f), null);
      await leave(f);
      h.ticks(f, wait + 6);
      assert.deepEqual(f.said.slice(said).map(({ text }) => text).filter((text) => text !== "Something else."), []);
    }
  });
}
