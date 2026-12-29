// Run after `yarn build`: node --test tests/a-kingdom-divided-unkar-postquest.test.cjs
// A Kingdom Divided: after the quest, the jailed Councillor Unkar talks from his cell
// (Transcript:Councillor Unkar, "after-completing-the-a-kingdom-divided-quest") instead of
// nothing happening. Before completion he does not play that talk (control).
// Real packets, plugins, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "a_kingdom_divided";

const UNKAR_JAILED = 11036, STAGE_COMPLETE = 150;
before(() => h.setup([[3222, 3218]], { definitions: true }));
after(() => h.teardown());

async function talk(t, stage) {
  const f = h.actor(t, { at: [3222, 3218, 0], stage });
  const npc = h.spawn(f, UNKAR_JAILED, [3223, 3218, 0]);
  return h.converse(f, () => h.talk(f, npc));
}

test("post-quest Unkar talks from his cell", async (t) => {
  const lines = await talk(t, STAGE_COMPLETE);
  assert.ok(lines.some((line) => line.includes("Councillor Unkar: Human.")), JSON.stringify(lines));
  assert.ok(lines.some((line) => line.includes("How's the cell?")), JSON.stringify(lines));
});

test("control: before completion Unkar does not play the cell talk", async (t) => {
  const lines = await talk(t, 0);
  assert.ok(!lines.some((line) => line.includes("How's the cell?")), JSON.stringify(lines));
});
