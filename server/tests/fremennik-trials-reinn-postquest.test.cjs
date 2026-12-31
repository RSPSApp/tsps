// Run after `yarn build`: node --test tests/fremennik-trials-reinn-postquest.test.cjs
// The Fremennik Trials: after the quest, Reinn (Sunset Coast) (13161 at his tile
// (1521, 2983, 0)) greets the player by their Fremennik name
// (Transcript:Reinn (Sunset Coast), "standard-dialogue-after-completing-the-fremennik-trials")
// instead of the before-Trials greeting. Before the quest he still says that (control).
// Real dispatch, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "fremennik_trials";

const REINN = 13161;
const COAST_TILE = [1521, 2983, 0], PLAYER_TILE = [1521, 2984, 0];
before(() => h.setup([[1521, 2984]], { definitions: true }));
after(() => h.teardown());

async function talk(t, stage, attributes = {}) {
  const f = h.actor(t, { at: PLAYER_TILE, stage, attributes });
  const npc = h.spawn(f, REINN, COAST_TILE);
  assert.equal(npc.getContentId?.(f.player) ?? npc.getId?.(), REINN);
  return h.converse(f, () => h.talk(f, npc));
}

test("post-quest Reinn greets the player by their Fremennik name", async (t) => {
  const lines = await talk(t, h.quest().completionValue);
  assert.ok(lines.some((line) => line.includes("Good to see you,") && line.includes("!")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("Good day, traveller.")), JSON.stringify(lines));
});

test("a Brawler at 2,000 Glory hears the Colosseum branch", async (t) => {
  const lines = await talk(t, h.quest().completionValue, { "colosseum:glory": 2000 });
  assert.ok(lines.some((line) => line.includes("We've heard about your exploits in the Colosseum!")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("Have you not visited the Colosseum?")), JSON.stringify(lines));
});

test("a Rookie hears the first-time Colosseum branch", async (t) => {
  const lines = await talk(t, h.quest().completionValue, { "colosseum:glory": 0 });
  assert.ok(lines.some((line) => line.includes("Have you not visited the Colosseum?")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("We've heard about your exploits in the Colosseum!")), JSON.stringify(lines));
});

test("control: before the quest Reinn still gives the day greeting", async (t) => {
  const lines = await talk(t, 0);
  assert.ok(lines.some((line) => line.includes("Good day, traveller.")), JSON.stringify(lines));
});
