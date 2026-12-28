// node --test tests/mm2-auguste-without-lori.test.cjs   (after yarn build)
// Monkey Madness II: once King Narnode has read the translated note, Auguste on Entrana answers about Le Smith whether or
// not Assistant Lori was asked first. mm2_progress is 9 for both, and Quest Helper goes from Narnode straight to Auguste.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "monkey_madness_ii";
const AUGUSTE = 4715;
const DONE = ["enlightened_journey"];
const TOPIC = "Talk about Assistant Le Smith.";

before(() => h.setup([[2809, 3354]], { definitions: true }));
after(h.teardown);

const actor = (t, stage) => h.actor(t, { stage, at: [2809, 3355, 0], done: DONE });

for (const [stage, who] of [[40, "without asking Assistant Lori"], [45, "after asking Assistant Lori"]]) {
  test(`Auguste tells where Le Smith flew ${who}`, async (t) => {
    const f = actor(t, stage);
    const auguste = h.spawn(f, AUGUSTE, [2809, 3354, 0]);
    const said = await h.converse(f, () => h.talk(f, auguste), [TOPIC, "Thanks for the information."]);
    assert.ok(said.includes("Auguste: Ape Atoll..."), JSON.stringify(said));
    assert.equal(h.stage(f), 50);
  });
}

test("before Narnode has read the note, Auguste has nothing to say about Le Smith", async (t) => {
  const f = actor(t, 35);
  const auguste = h.spawn(f, AUGUSTE, [2809, 3354, 0]);
  const said = await h.converse(f, () => h.talk(f, auguste));
  assert.ok(said.length > 0);
  assert.ok(!said.some((line) => line.includes(TOPIC)), JSON.stringify(said));
  assert.equal(h.stage(f), 35);
});