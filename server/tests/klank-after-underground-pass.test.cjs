// Run after `yarn build`: node --test tests/klank-after-underground-pass.test.cjs
//
// Klank (4552) at his real spawn (2323,9804): after Underground Pass his Talk-to is his
// own standard after-quest talk (the gauntlet offer included), not the quest-page lines
// (Transcript:Klank). Real packets, every plugin.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const KLANK = 4552;
const PLAYER_AT = [2322, 9804, 0], NPC_AT = [2323, 9804, 0];

before(async () => {
  h.key = "underground_pass";
  await h.setup([[2323, 9804]], { definitions: true });
});
after(() => h.teardown());

test("after Underground Pass Klank greets the player again and offers gauntlets", async (t) => {
  const f = h.actor(t, { at: PLAYER_AT, stage: h.quest().completionValue, done: ["underground_pass"] });
  const said = await h.converse(f, () => h.talk(f, h.spawn(f, KLANK, NPC_AT)));
  assert.ok(said.includes("PLAYER: Hello Klank."), said.join(" | "));
  assert.ok(said.includes("Klank: Hello again adventurer, so you're still around?"), said.join(" | "));
  assert.ok(said.some((line) => line.startsWith("MENU") && line.includes("Have you anymore gauntlets?")), said.join(" | "));
});
