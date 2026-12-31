// Run after `yarn build`: node --test tests/prince-ali-leela-after.test.cjs
//
// Leela (4274) at her real spawn (3113,3263): between the rescue and the reward she gives the
// prince-ali-rescued talk; once Prince Ali Rescue is complete (reward claimed, stage 110) her
// Talk-to is her own after-completion line (Transcript:Leela). Real packets, every plugin.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const LEELA = 4274;
const PLAYER_AT = [3112, 3263, 0], NPC_AT = [3113, 3263, 0];

before(async () => {
  h.key = "prince_ali_rescue";
  await h.setup([[3113, 3263]], { definitions: true });
});
after(() => h.teardown());

async function firstNpcLine(t, stage) {
  const f = h.actor(t, { at: PLAYER_AT, stage });
  const lines = await h.converse(f, () => h.talk(f, h.spawn(f, LEELA, NPC_AT)));
  return lines.find((line) => !line.startsWith("PLAYER: ")) ?? null;
}

test("Leela gives the rescued talk before the reward and her after-completion line after it", async (t) => {
  // Stage 100 (Prince saved, reward unclaimed): the moment-of-rescue talk.
  assert.match(await firstNpcLine(t, 100), /^Leela: You did it! Prince Ali is now safe again\./);
  // Stage 110 (complete): her standard after-completion dialogue.
  assert.equal(
    await firstNpcLine(t, h.quest().completionValue),
    "Leela: Al Kharid will forever owe you for your help in saving Prince Ali. It's good to know that we have you as a friend.",
  );
});
