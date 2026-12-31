// Run after `yarn build`: node --test tests/fairytale-ii-cosmic-being-star-flower.test.cjs
// The Cosmic Being (1835 at 2090,4829, the Cosmic Plane postcard) offers
// "I'm looking for a Star Flower." only while Fairytale II - Cure a Queen is in
// progress (the dump's condition on that topic of his standard dialogue).
// Before this the condition was unanswered and the topic was offered to a
// player who had not started the quest. Wiki evidence only.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "fairytale_ii_cure_a_queen";

const COSMIC = 1835, TILE = [2090, 4829, 0], SPOT = [2090, 4828, 0];
const TOPIC = "I'm looking for a Star Flower.";
before(() => h.setup([[2090, 4829]], { definitions: true }));
after(() => h.teardown());

async function talk(f, picks = []) {
  const npc = h.spawn(f, COSMIC, TILE);
  return h.converse(f, () => h.talk(f, npc), picks);
}

test("before the quest the star flower topic is not offered", async (t) => {
  const f = h.actor(t, { at: SPOT, stage: 0 });
  const lines = await talk(f);
  assert.ok(!lines.some((line) => line.includes(TOPIC)), JSON.stringify(lines));
});

test("during the quest the topic is offered and plays", async (t) => {
  const f = h.actor(t, { at: SPOT, stage: 20 });
  const lines = await talk(f, [TOPIC]);
  assert.ok(lines.some((line) => line.includes(TOPIC)), JSON.stringify(lines));
  assert.ok(lines.some((line) => line.includes("Then you've come to the right place")), JSON.stringify(lines));
});

test("after the quest the topic is gone again", async (t) => {
  const f = h.actor(t, { at: SPOT, stage: h.quest().completionValue, done: ["lost_city", "nature_spirit", "fairytale_i_growing_pains"] });
  const lines = await talk(f);
  assert.ok(!lines.some((line) => line.includes(TOPIC)), JSON.stringify(lines));
});
