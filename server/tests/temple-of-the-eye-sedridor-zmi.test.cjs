// Run after `yarn build`: node --test tests/temple-of-the-eye-sedridor-zmi.test.cjs
// Archmage Sedridor's tower topic (his page's post-Rune Mysteries variant)
// ends on whether the player spoke to the Mage of Zamorak about the abyssal
// incantation after Temple of the Eye: if they did, Sedridor adds the ritual
// exchange ("Something about a ritual gone wrong?"). That state is Temple of
// the Eye's mage-postquest flag, set when the Mage's post-quest talk is first
// selected. Before this the page variant's two conditions were unanswered and
// the exchange never played there. Wiki evidence (Transcript:Archmage
// Sedridor); no recording checked.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "rune_mysteries";

const SEDRIDOR = 5034, TILE = [3103, 9571, 0], SPOT = [3103, 9570, 0];
const TOWER = "Could you tell me about the old Wizards' Tower?";
before(() => h.setup([[3103, 9571]], { definitions: true }));
after(() => h.teardown());

async function towerTopic(f) {
  const npc = h.spawn(f, SEDRIDOR, TILE);
  return h.converse(f, () => h.talk(f, npc), [TOWER]);
}

test("without the Mage post-quest conversation the tower topic ends without the ritual exchange", async (t) => {
  const f = h.actor(t, { at: SPOT, stage: h.quest().completionValue, done: ["lost_city", "nature_spirit"] });
  const lines = await towerTopic(f);
  assert.ok(lines.some((line) => line.includes("We have you to thank for that.")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("ritual gone wrong")), JSON.stringify(lines));
});

test("after speaking to the Mage post-quest the tower topic adds the ritual exchange", async (t) => {
  const f = h.actor(t, {
    at: SPOT, stage: h.quest().completionValue, done: ["lost_city", "nature_spirit"],
    attributes: { "quest.temple_of_the_eye.mage-postquest": true },
  });
  const lines = await towerTopic(f);
  assert.ok(lines.some((line) => line.includes("Something about a ritual gone wrong?")), JSON.stringify(lines));
  assert.ok(lines.some((line) => line.includes("Nothing more than Zamorakian hearsay!")), JSON.stringify(lines));
});
