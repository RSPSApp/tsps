// Run after `yarn build`: node --test tests/fallen-from-grace-postquest.test.cjs
// Fallen from Grace: after the quest, Angus and Baldwin talk (Transcript:Angus / Transcript:Baldwin,
// "after-completing-fallen-from-grace") instead of the generic fallback's pre-quest refusal lines.
// Real packets, plugins, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "fallen_from_grace";

const ANGUS = 16328, BALDWIN = 16326, STAGE_COMPLETE = 20;
before(() => h.setup([[2930, 3530]], { definitions: true }));
after(() => h.teardown());

async function talkPostQuest(t, npcId) {
  const f = h.actor(t, { at: [2930, 3530, 0], stage: STAGE_COMPLETE });
  const npc = h.spawn(f, npcId, [2931, 3530, 0]);
  return h.converse(f, () => h.talk(f, npc));
}

test("post-quest Angus marvels that the player didn't die, instead of turning away", async (t) => {
  const lines = await talkPostQuest(t, ANGUS);
  assert.ok(lines.some((line) => line.includes("You didn't die. That's impressive.")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("turns his back")), JSON.stringify(lines));
});

test("control: before completion Angus and Baldwin still turn away (stage gate pinned)", async (t) => {
  for (const [npcId, refusal] of [[ANGUS, "turns his back"], [BALDWIN, "otherwise ignores you"]]) {
    const f = h.actor(t, { at: [2930, 3530, 0], stage: 2 }); // STAGE_STARTED, mid-quest
    const npc = h.spawn(f, npcId, [2931, 3530, 0]);
    const lines = await h.converse(f, () => h.talk(f, npc));
    const all = [...lines, ...f.messages.map((m) => m.text)];
    assert.ok(all.some((line) => line.includes(refusal)), `${npcId}: ${JSON.stringify(all)}`);
  }
});

test("post-quest Baldwin talks about the Angel being gone, instead of ignoring the player", async (t) => {
  const lines = await talkPostQuest(t, BALDWIN);
  assert.ok(lines.some((line) => line.includes("So the Angel has gone then?")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("otherwise ignores you")), JSON.stringify(lines));
});
