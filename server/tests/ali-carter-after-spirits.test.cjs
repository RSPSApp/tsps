// Run after `yarn build`: node --test tests/ali-carter-after-spirits.test.cjs
//
// Ali the Carter (4746) at his real spawn (3421,2914): after Spirits of the Elid his
// Talk-to is his glum after-completion talk, not the waterskin pitch
// (Transcript:Ali the Carter). Real packets, every plugin.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const ALI = 4746;
const PLAYER_AT = [3420, 2914, 0], NPC_AT = [3421, 2914, 0];

before(async () => {
  h.key = "spirits_of_the_elid";
  await h.setup([[3421, 2914]], { definitions: true });
});
after(() => h.teardown());

test("after Spirits of the Elid Ali the Carter is glum about business", async (t) => {
  const f = h.actor(t, { at: PLAYER_AT, stage: h.quest().completionValue, done: ["spirits_of_the_elid"] });
  const said = await h.converse(f, () => h.talk(f, h.spawn(f, ALI, NPC_AT)));
  assert.ok(said.includes("PLAYER: You look glum."), said.join(" | "));
  assert.ok(said.includes("Ali the Carter: Business here really seems to have dried up. I had a good thing going here and you spoiled it."), said.join(" | "));
});
