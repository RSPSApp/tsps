// Run after `yarn build`: node --test tests/path-of-glouphrie-bolren-postquest.test.cjs
// The Path of Glouphrie: after the quest, King Bolren (4963 at (2542, 3169, 0)) first
// takes the one-time Arposandra exchange, and the subsequent variant from the next talk
// on. The greeted flag is persisted (api.persistAttribute), so a fresh actor carrying
// the saved attribute — a login after the first talk — also takes the subsequent talk.
// Control: before the quest he does not use the one-time exchange.
// Wiki evidence (Transcript:King Bolren); no recording checked.
// Real dispatch, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "the_path_of_glouphrie";

const BOLREN = 4963, STAGE_COMPLETE = 50;
const FLAG = "quest.the_path_of_glouphrie.bolren-postquest-greeted";
const TILE = [2542, 3169, 0], PLAYER = [2542, 3170, 0];
before(() => h.setup([[2542, 3170]], { definitions: true }));
after(() => h.teardown());

async function talk(f) {
  const npc = h.spawn(f, BOLREN, TILE);
  assert.equal(npc.getId(), BOLREN);
  return h.converse(f, () => h.talk(f, npc));
}

test("after the quest Bolren takes the one-time exchange, then the subsequent talk, persisted across login", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: STAGE_COMPLETE });
  const first = await talk(f);
  assert.ok(first.some((line) => line.includes("Any luck in the quest for Arposandra?")), JSON.stringify(first));
  assert.equal(f.player.getAttribute(FLAG), true);
  // A second visit after login: the persisted flag is carried onto the fresh actor.
  const relogged = h.actor(t, { at: PLAYER, stage: STAGE_COMPLETE, attributes: { [FLAG]: f.player.getAttribute(FLAG) } });
  const second = await talk(relogged);
  assert.ok(second.some((line) => line.includes("I fear the war against the Khazard Army")), JSON.stringify(second));
  assert.ok(!second.some((line) => line.includes("Any luck in the quest for Arposandra?")), JSON.stringify(second));
});

test("control: before the quest he does not use the one-time exchange", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: 0 });
  const lines = await talk(f);
  assert.ok(!lines.some((line) => line.includes("Any luck in the quest for Arposandra?")), JSON.stringify(lines));
});
