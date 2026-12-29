// Run after `yarn build`: node --test tests/temple-of-the-eye-traiborn-after-early-leave.test.cjs
// Temple of the Eye: a player who left Sedridor before the line about Traiborn's apprentices can still go on with Traiborn.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "temple_of_the_eye";
const AT = [3112, 3162, 1], BESIDE = [3113, 3162, 1], SEDRIDOR_DONE = 65, TRAIBORN_DONE = 70, RIDDLE = 75;

before(() => h.setup([[3112, 3162]], { definitions: true }));
after(() => h.teardown());

for (const stage of [SEDRIDOR_DONE, TRAIBORN_DONE]) {
  test(`talking to Traiborn at stage ${stage} gets the riddle`, async (t) => {
    const f = h.actor(t, { stage, at: AT, done: [] });
    await h.converse(f, () => h.talk(f, h.spawn(f, h.core.NpcIdentifiers.WIZARD_TRAIBORN, BESIDE)),
      ["I need your apprentices to help with an incantation."]);
    assert.equal(h.stage(f), RIDDLE, f.said.map((s) => `${s.who}: ${s.text}`).join("\n"));
  });
}
