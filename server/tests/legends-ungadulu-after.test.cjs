// Run after `yarn build`: node --test tests/legends-ungadulu-after.test.cjs
//
// Ungadulu (3957) at his real spawn (2792,9327): after Legends' Quest his Talk-to is his
// own standard after-finishing talk (the totem-pole blessing), not the finishing-up
// quest-page lines (Transcript:Ungadulu). Real packets, every plugin.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const UNGADULU = 3957;
const PLAYER_AT = [2793, 9327, 0], NPC_AT = [2792, 9327, 0];

before(async () => {
  h.key = "legends_quest";
  await h.setup([[2792, 9327]], { definitions: true });
});
after(() => h.teardown());

test("after Legends' Quest Ungadulu blesses the totem pole", async (t) => {
  const f = h.actor(t, { at: PLAYER_AT, stage: h.quest().completionValue, done: ["legends_quest"] });
  const said = await h.converse(f, () => h.talk(f, h.spawn(f, UNGADULU, NPC_AT)));
  assert.ok(said.includes("Ungadulu: Your Legendary exploits are travelling the whole jungle."), said.join(" | "));
  assert.ok(said.some((line) => line.includes("sacred totem pole")), said.join(" | "));
});
