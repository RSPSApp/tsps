// Run after `yarn build`: node --test tests/waterfall-golrie-after.test.cjs
//
// Golrie (892) at his real spawn (2579,4451): after Waterfall Quest his Talk-to is the
// standard after-quest talk — greetings, another look through the junk, and Glarial's
// pebble retaken if he no longer has it (Transcript:Golrie). Real packets, every plugin.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const GOLRIE = 892;
const PLAYER_AT = [2578, 4451, 0], NPC_AT = [2579, 4451, 0];

before(async () => {
  h.key = "waterfall_quest";
  await h.setup([[2579, 4451]], { definitions: true });
});
after(() => h.teardown());

test("after Waterfall Golrie greets the player again and the pebble can be retaken", async (t) => {
  const f = h.actor(t, { at: PLAYER_AT, stage: h.quest().completionValue });
  const said = await h.converse(f, () => h.talk(f, h.spawn(f, GOLRIE, NPC_AT)));
  assert.ok(said.includes("PLAYER: Hello, Golrie."), said.join(" | "));
  assert.ok(said.includes("Golrie: Hello again."), said.join(" | "));
  assert.ok(said.some((line) => line.includes("find Glarial's pebble")), said.join(" | "));
  const pebble = h.core.ItemIdentifiers.GLARIALS_PEBBLE;
  assert.equal(f.player.getInventory().getAmount(pebble), 1, "the retaken pebble is in the pack");
});

test("after Waterfall Golrie still answers about getting out while the pebble is held", async (t) => {
  const pebble = h.core.ItemIdentifiers.GLARIALS_PEBBLE;
  const f = h.actor(t, { at: PLAYER_AT, stage: h.quest().completionValue, items: [pebble] });
  const said = await h.converse(f, () => h.talk(f, h.spawn(f, GOLRIE, NPC_AT)));
  assert.ok(said.includes("Golrie: Not yet, but don't worry. I'm sure I'll work something out. I just need some time to think."), said.join(" | "));
  assert.equal(f.player.getInventory().getAmount(pebble), 1, "the pebble stays with the player");
});
