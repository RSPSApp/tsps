// Run after `yarn build`: node --test tests/throne-of-miscellania-shopkeepers-postquest.test.cjs
// Throne of Miscellania: after the quest, the Fishmonger (775 at
// (2605, 3876, 0)) and the Greengrocer (776 at (2602, 3876, 0)) greet the
// player as Royal Highness in their after-throne talks instead of the
// pre-quest greetings. Controls: before the quest neither uses the royal
// greeting. Wiki evidence (Transcript:Fishmonger / Transcript:Greengrocer);
// no recording checked. Real dispatch, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "throne_of_miscellania";

const STAGE_COMPLETE = 100;
before(() => h.setup([[2605, 3876], [2602, 3876]], { definitions: true }));
after(() => h.teardown());

async function talk(f, id, tile) {
  const npc = h.spawn(f, id, tile);
  return h.converse(f, () => h.talk(f, npc));
}

test("after Throne of Miscellania the Fishmonger greets the player as Royal Highness", async (t) => {
  const f = h.actor(t, { at: [2605, 3875, 0], stage: STAGE_COMPLETE });
  const lines = await talk(f, 775, [2605, 3876, 0]);
  assert.ok(lines.some((line) => line.includes("Your Royal Highness. Get your fresh fish here!")), JSON.stringify(lines));
});

test("after Throne of Miscellania the Greengrocer greets the player as Royal Highness", async (t) => {
  const f = h.actor(t, { at: [2602, 3875, 0], stage: STAGE_COMPLETE });
  const lines = await talk(f, 776, [2602, 3876, 0]);
  assert.ok(lines.some((line) => line.includes("Welcome, Your Royal Highness.")), JSON.stringify(lines));
});

test("control: before the quest neither uses the royal greeting", async (t) => {
  const fish = h.actor(t, { at: [2605, 3875, 0], stage: 0 });
  const fishLines = await talk(fish, 775, [2605, 3876, 0]);
  assert.ok(!fishLines.some((line) => line.includes("Your Royal Highness")), JSON.stringify(fishLines));
  const green = h.actor(t, { at: [2602, 3875, 0], stage: 0 });
  const greenLines = await talk(green, 776, [2602, 3876, 0]);
  assert.ok(!greenLines.some((line) => line.includes("Your Royal Highness")), JSON.stringify(greenLines));
});
