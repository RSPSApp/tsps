// Run after `yarn build`: node --test tests/fremennik-trials-falo-greeting.test.cjs
// Falo the Bard (7306 at 2689,3550, Rellekka) greets the player by their own
// name before The Fremennik Trials and by their Fremennik name once it is
// complete (the two conditions on his Wiki page's standard dialogue). Before
// this both conditions were unanswered and he used the player's own name even
// after the Trials. Wiki evidence only.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "fremennik_trials";

const FALO = 7306, TILE = [2689, 3550, 0], SPOT = [2689, 3549, 0];
before(() => h.setup([[2689, 3550]], { definitions: true }));
after(() => h.teardown());

async function talk(f) {
  const npc = h.spawn(f, FALO, TILE);
  return h.converse(f, () => h.talk(f, npc));
}

test("before the Trials Falo will not speak to outlanders", async (t) => {
  const f = h.actor(t, { at: SPOT, stage: 0, done: [] });
  const lines = await talk(f);
  assert.ok(lines.some((line) => line.includes("Get away! I do not speak to outlanders.")), JSON.stringify(lines));
});

test("during the Trials Falo uses the player's own name", async (t) => {
  const f = h.actor(t, { at: SPOT, stage: 1, done: [] });
  const lines = await talk(f);
  const name = f.player.getDisplayName();
  assert.ok(lines.some((line) => line.includes(`Hi there ${name}. I am Falo the bard!`)), JSON.stringify(lines));
});

test("after the Trials Falo uses the Fremennik name", async (t) => {
  const f = h.actor(t, {
    at: SPOT, stage: h.quest().completionValue, done: ["lost_city", "nature_spirit"],
    attributes: { "quest.fremennik_trials.name": "Wolfbane" },
  });
  const lines = await talk(f);
  // The Fremennik name is generated when the Trials complete; it is not the
  // player's display name, which the in-progress greeting uses.
  assert.ok(lines.some((line) => /Hi there .+\. I am Falo the bard!/.test(line) && !line.includes(f.player.getDisplayName())), JSON.stringify(lines));
});
