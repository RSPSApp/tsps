// Run after `yarn build`: node --test tests/path-of-glouphrie-bolren-postquest.test.cjs
// The Path of Glouphrie: after the quest, King Bolren (4963 at (2542, 3169, 0)) first
// takes the one-time Arposandra exchange, and the subsequent variant from the next talk
// on. The greeted flag is only spent once the Arposandra greeting actually shows:
// closing during the opening amulet lines (including across a relogin) keeps the
// one-time talk for next time. The flag is persisted (api.persistAttribute), so a fresh
// actor carrying the saved attribute — a login after the greeting — also takes the
// subsequent talk. Control: before the quest he does not use the one-time exchange.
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

test("closing during the opening amulet lines does not spend the one-time exchange", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: STAGE_COMPLETE });
  const npc = h.spawn(f, BOLREN, TILE);
  assert.equal(npc.getId(), BOLREN);
  await h.talk(f, npc);
  // Advance only until the amulet handover shows, then close before the greeting.
  for (let i = 0; i < 20; i++) {
    const line = h.shown(f);
    if (line?.text?.includes("gives you an amulet")) break;
    assert.ok(line, "a line is showing");
    assert.ok(!line.text.includes("Any luck in the quest for Arposandra?"), line.text);
    await h.continueLine(f);
  }
  f.player.getDialogueManager().reset();
  assert.ok(!f.player.getAttribute(FLAG), "flag not spent before the greeting shows");
  // Next talk still takes the one-time exchange, and only then spends the flag.
  const again = await talk(f);
  assert.ok(again.some((line) => line.includes("Any luck in the quest for Arposandra?")), JSON.stringify(again));
  assert.equal(f.player.getAttribute(FLAG), true);
});

test("control: before the quest he does not use the one-time exchange", async (t) => {
  const f = h.actor(t, { at: PLAYER, stage: 0 });
  const lines = await talk(f);
  assert.ok(!lines.some((line) => line.includes("Any luck in the quest for Arposandra?")), JSON.stringify(lines));
});
