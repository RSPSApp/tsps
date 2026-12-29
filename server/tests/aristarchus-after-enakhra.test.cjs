// Run after `yarn build`: node --test tests/aristarchus-after-enakhra.test.cjs
//
// Aristarchus (3569) at his real spawn (3338,2961): before Enakhra's Lament he is
// researching and sends the player away; after it he offers the history of the area
// (Transcript:Aristarchus). Real packets, every plugin.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const ARISTARCHUS = 3569;
const PLAYER_AT = [3337, 2961, 0], NPC_AT = [3338, 2961, 0];

before(async () => {
  h.key = "enakhras_lament";
  await h.setup([[3338, 2961]], { definitions: true });
});
after(() => h.teardown());

async function firstLines(t, stage) {
  const f = h.actor(t, { at: PLAYER_AT, stage });
  return h.converse(f, () => h.talk(f, h.spawn(f, ARISTARCHUS, NPC_AT)));
}

test("Aristarchus is researching before the quest and offers history after it", async (t) => {
  const beforeQuest = await firstLines(t, 0);
  assert.ok(beforeQuest.includes("Aristarchus: I'm sorry, but I'm currently doing some research. Could you talk to me later, please?"), beforeQuest.join(" | "));
  const afterQuest = await firstLines(t, h.quest().completionValue);
  assert.ok(afterQuest.includes("Aristarchus: Good day, sir. Are you interested in the history of this area?"), afterQuest.join(" | "));
});
