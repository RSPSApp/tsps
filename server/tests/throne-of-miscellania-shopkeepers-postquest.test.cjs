// Run after `yarn build`: node --test tests/throne-of-miscellania-shopkeepers-postquest.test.cjs
// Throne of Miscellania: after the quest, Miscellania's Fishmonger (3688 at
// (2518, 3866, 0)) and Greengrocer (3689 at (2516, 3864, 0)) greet the player as
// Royal Highness. Etceteria's sellers (775 at (2605, 3876, 0), 776 at
// (2602, 3876, 0)) are not this kingdom's and keep their own lines. Wiki:
// Transcript:Fishmonger / Transcript:Greengrocer. Real dispatch, cache and map.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "throne_of_miscellania";

const STAGE_COMPLETE = 100;
before(() => h.setup([[2518, 3866], [2516, 3864], [2605, 3876], [2602, 3876]], { definitions: true }));
after(() => h.teardown());

const SELLERS = [
  { name: "Fishmonger", miscellania: [3688, [2518, 3866, 0]], etceteria: [775, [2605, 3876, 0]], royal: "Your Royal Highness. Get your fresh fish here!" },
  { name: "Greengrocer", miscellania: [3689, [2516, 3864, 0]], etceteria: [776, [2602, 3876, 0]], royal: "Welcome, Your Royal Highness." },
];

async function talk(t, [id, tile], stage) {
  const f = h.actor(t, { at: [tile[0], tile[1] - 1, tile[2]], stage });
  const npc = h.spawn(f, id, tile);
  return h.converse(f, () => h.talk(f, npc));
}

for (const seller of SELLERS) {
  test(`Miscellania's ${seller.name} greets the player as Royal Highness after the quest only`, async (t) => {
    const afterQuest = await talk(t, seller.miscellania, STAGE_COMPLETE);
    assert.ok(afterQuest.some((line) => line.includes(seller.royal)), JSON.stringify(afterQuest));
    const beforeQuest = await talk(t, seller.miscellania, 0);
    assert.ok(!beforeQuest.some((line) => line.includes("Your Royal Highness")), JSON.stringify(beforeQuest));
  });

  test(`Etceteria's ${seller.name} keeps its own lines after the quest`, async (t) => {
    const lines = await talk(t, seller.etceteria, STAGE_COMPLETE);
    assert.ok(lines.length > 0, "no dialogue");
    assert.ok(!lines.some((line) => line.includes("Your Royal Highness")), JSON.stringify(lines));
  });
}
