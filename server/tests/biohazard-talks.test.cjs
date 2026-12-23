// Run after `yarn build`: node --test tests/biohazard-talks.test.cjs
//
// Which talk each of Biohazard's people gives, and that each has only their own page outside their part of the quest
// (the Wiki's Transcript:Biohazard and their own transcripts). Real packets, every plugin, the real transcript.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const PLAYER_AT = [2591, 3338, 0], NPC_AT = [2592, 3338, 0];
let N;

before(async () => {
  h.key = "biohazard";
  await h.setup([[2591, 3338]], { definitions: true });
  N = h.core.NpcIdentifiers;
});
after(() => h.teardown());

function meet(t, npc, stage, attributes = {}) {
  const f = h.actor(t, { at: PLAYER_AT, stage, done: ["plague_city"], attributes });
  return { f, npc: h.spawn(f, npc, NPC_AT) };
}
const answers = (f, npc, picks = []) => h.converse(f, () => h.talk(f, npc), picks);

test("Omart and Jerico speak of the distraction once Omart has asked for one", async (t) => {
  const { f, npc: omart } = meet(t, N.OMART, 2);
  const jerico = h.spawn(f, N.JERICO, [2590, 3338, 0]);
  assert.ok((await answers(f, jerico)).includes("PLAYER: Not yet."));
  await h.talk(f, omart);
  assert.equal(h.shown(f).text, "Omart, Jerico said you might be able to help me.");
  const met = () => f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === 9104 && c.args[1] === 1).length;
  while (!/^I reckon some of Jerico's pigeons/.test(h.shown(f).text)) {
    assert.equal(met(), 0, h.shown(f).text);
    await h.continueLine(f);
  }
  assert.equal(met(), 1); // biohazard_met_omart: 74938f9aaa0948ed964b0af3a92708aa t18983
  while (h.shown(f)) await h.continueLine(f);
  assert.equal((await answers(f, omart))[1], "Omart: Hello. Have you sorted that distraction yet?");
  assert.ok((await answers(f, jerico)).includes("PLAYER: I have. He told me to ask you about some pigeons."));
  assert.equal(h.stage(f), 2);
});

test("a talk with Omart left before he names the pigeons does not count", async (t) => {
  const { f, npc } = meet(t, N.OMART, 2);
  await h.talk(f, npc);
  for (let i = 0; i < 4; i++) await h.continueLine(f);
  await h.dispatch(f, { type: "move", worldX: 2591, worldY: 3336, modifierFlags: 0 });
  h.ticks(f, 3);
  assert.equal((await answers(f, npc))[0], "PLAYER: Omart, Jerico said you might be able to help me.");
});
