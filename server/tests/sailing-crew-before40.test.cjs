// Run after `yarn build`: node --test tests/sailing-crew-before40.test.cjs
// Sailor Jakob and Spotter Virginia before 40 Sailing (Pandemonium done): the first talk
// ends on the crew-management level message, the next is the "-again" variant; at 40 the
// recruitment offer itself plays (Wiki transcripts, weaker evidence); real dispatch via
// quest-capture-harness; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "one_small_favour";

const TILE = [3222, 3218, 0];
before(() => h.setup([TILE], { definitions: true }));
after(() => h.teardown());

const NEED_40 = "You need a Sailing level of 40 to manage a crew.";

function crewActor(t, sailing) {
  const f = h.actor(t, { at: [TILE[0], TILE[1] - 1, 0], stage: 0, done: ["pandemonium"] });
  const skills = f.player.getSkillManager();
  skills.setMaxLevel(h.core.Skill.SAILING, sailing);
  skills.setCurrentLevel(h.core.Skill.SAILING, sailing, false);
  return f;
}

async function talkTwice(t, npcId, sailing) {
  const f = crewActor(t, sailing);
  const npc = h.spawn(f, npcId, TILE);
  const first = await h.converse(f, () => h.talk(f, npc));
  f.player.getDialogueManager().reset();
  const second = await h.converse(f, () => h.talk(f, npc));
  return { f, first, second };
}

test("Sailor Jakob: the before-40 talk, then the again variant", async (t) => {
  const { f, first, second } = await talkTwice(t, 15290, 39);
  assert.ok(first.some((line) => line.includes("master of the surf")), JSON.stringify(first));
  assert.ok(f.messages.some((m) => (m.text ?? "").includes(NEED_40)), JSON.stringify(f.messages.map((m) => m.text)));
  assert.ok(second.some((line) => line.includes("Hello again. How's it going?")), JSON.stringify(second));
  assert.ok(!second.some((line) => line.includes("Who are you?")), JSON.stringify(second));
});

test("Spotter Virginia: the before-40 talk, then the again variant", async (t) => {
  const { first, second } = await talkTwice(t, 15320, 39);
  assert.ok(first.some((line) => line.includes("six time eye spy")), JSON.stringify(first));
  assert.ok(second.some((line) => line.includes("Spotted again!")), JSON.stringify(second));
  assert.ok(!second.some((line) => line.includes("You do?")), JSON.stringify(second));
});

test("control: at 40 Sailing the recruitment offer plays instead", async (t) => {
  const f = crewActor(t, 40);
  const npc = h.spawn(f, 15290, TILE);
  const lines = await h.converse(f, () => h.talk(f, npc));
  assert.ok(lines.some((line) => line.includes("interested in joining my crew")), JSON.stringify(lines));
  assert.ok(!f.messages.some((m) => (m.text ?? "").includes(NEED_40)), JSON.stringify(f.messages.map((m) => m.text)));
});
