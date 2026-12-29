// Run after `yarn build`: node --test tests/desert-treasure-ii-malleta-postquest.test.cjs
// Desert Treasure II: after the quest, Captain Malleta tells the player to stop bothering them
// (Transcript:Captain Malleta, "standard-dialogue-after-completing-desert-treasure-ii") instead of
// the pre-completion small-talk refusal. Before completion she still plays that refusal (control).
// Real packets, plugins, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "desert_treasure_ii";

const MALLETA = 12070;
before(() => h.setup([[3222, 3218]], { definitions: true }));
after(() => h.teardown());

test("post-quest Captain Malleta tells the player to stop bothering them", async (t) => {
  const f = h.actor(t, { at: [3222, 3218, 0], stage: h.quest().completionValue });
  const npc = h.spawn(f, MALLETA, [3223, 3218, 0]);
  const lines = await h.converse(f, () => h.talk(f, npc));
  assert.ok(lines.some((line) => line.includes("I already told you to stop bothering us. Please go away.")), JSON.stringify(lines));
});

test("control: before the quest Captain Malleta still refuses small talk", async (t) => {
  const f = h.actor(t, { at: [3222, 3218, 0], stage: 0 });
  const npc = h.spawn(f, MALLETA, [3223, 3218, 0]);
  const lines = await h.converse(f, () => h.talk(f, npc));
  assert.ok(lines.some((line) => line.includes("we are not here to make small talk")), JSON.stringify(lines));
});
