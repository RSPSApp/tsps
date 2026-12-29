// Run after `yarn build`: node --test tests/akd-leaders-helped.test.cjs
// A Kingdom Divided: Fullore only moves on to Rose's accord once the leaders have their help.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "a_kingdom_divided";
const LOOKOUT = [1587, 3528, 0], BESIDE = [1588, 3528, 0], FULLORE = 10922, MEETING = 122, ACCORD = 138;
const HELPED = "quest.a_kingdom_divided.";

before(() => h.setup([[1587, 3528]], { definitions: true }));
after(() => h.teardown());

test("with no leader helped yet, Fullore does not move the quest on to the accord", async (t) => {
  const f = h.actor(t, { stage: MEETING, at: LOOKOUT, attributes: { [`${HELPED}recruited`]: 31 } });
  const said = await h.converse(f, () => h.talk(f, h.spawn(f, FULLORE, BESIDE)));
  assert.equal(h.stage(f), MEETING, said.join("\n"));
  assert.ok(!said.some((line) => /accord/i.test(line)), said.join("\n"));
});
