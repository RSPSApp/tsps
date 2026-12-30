// Run after `yarn build`: node --test tests/one-small-favour-gnormadium-postquest.test.cjs
// One Small Favour: after the quest, Gnormadium Avlafrim (1359 at
// (2544, 2973, 0)) plays his after-one-small-favour talk instead of falling
// through the dialogue selector. Control: at the lights-fixed stage he uses
// the during-quest variant. Wiki evidence (Transcript:Gnormadium Avlafrim);
// no recording checked. Real dispatch, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "one_small_favour";

const GNORMADIUM = 1359;
const TILE = [2544, 2973, 0], PLAYER = [2544, 2972, 0];
const AFTER_LINE = "Hello, how's the work going?";
before(() => h.setup([[2544, 2973]], { definitions: true }));
after(() => h.teardown());

async function talk(f, picks = []) {
  const npc = h.spawn(f, GNORMADIUM, TILE);
  return h.converse(f, () => h.talk(f, npc), picks);
}

test("after One Small Favour Gnormadium uses his post-quest talk", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: h.quest().completionValue, done: ["lost_city", "nature_spirit", "grand_tree"] });
  const lines = await talk(f, ["Can I take a flight in the glider?"]);
  assert.ok(lines.some((line) => line.includes(AFTER_LINE)), JSON.stringify(lines));
  assert.equal(f.player.getInterfaceId(), 138, "the flight option opens the glider map (interface 138)");
});

test("control: at the lights-fixed stage he does not use the after line", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: 125 }); // STAGE.LIGHTS_FIXED
  const lines = await talk(f);
  assert.ok(!lines.some((line) => line.includes(AFTER_LINE)), JSON.stringify(lines));
});
