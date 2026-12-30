// Run after `yarn build`: node --test tests/a-kingdom-divided-tomas-postquest.test.cjs
// Tomas Lawry at Kourend Castle (his visible form 7904 at (1614, 3689, 2)): after The
// Queen of Thieves he plays his own page's castle talk, and after A Kingdom Divided his
// ruined talk (Wiki, Transcript:Tomas Lawry). Before this both quests' selectors
// returned the Queen of Thieves bank farewell, even at the castle after both quests.
// No recording checked; Wiki evidence only.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "the_queen_of_thieves";

const TOMAS = 7904;
const TILE = [1614, 3689, 2], PLAYER = [1614, 3688, 2];
before(() => h.setup([[1614, 3689]], { definitions: true }));
after(() => h.teardown());

async function talk(f) {
  const npc = h.spawn(f, TOMAS, TILE);
  return h.converse(f, () => h.talk(f, npc));
}

test("after The Queen of Thieves Tomas takes the credit at the castle", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: h.quest().completionValue, done: ["lost_city", "nature_spirit", "client_of_kourend"] });
  const lines = await talk(f);
  assert.ok(lines.some((line) => line.includes("mention you in my acceptance speech")), JSON.stringify(lines));
});

test("after A Kingdom Divided Tomas is ruined", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: h.quest().completionValue, done: ["lost_city", "nature_spirit", "client_of_kourend", "a_kingdom_divided"] });
  const lines = await talk(f);
  assert.ok(lines.some((line) => line.includes("I'm ruined.")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("mention you in my acceptance speech")), JSON.stringify(lines));
});
