// Run after `yarn build`: node --test tests/catalytic-guardian-after-dt2.test.cjs
//
// Catalytic Guardian (12384) at his real spawn (3611,9473): after Desert Treasure II his
// Talk-to is his standard after-completion offer — the ride back to the Scar
// (Transcript:Catalytic Guardian). Real packets, every plugin.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const GUARDIAN = 12384;
const PLAYER_AT = [3610, 9473, 0], NPC_AT = [3611, 9473, 0];

before(async () => {
  h.key = "desert_treasure_ii";
  await h.setup([[3611, 9473]], { definitions: true });
});
after(() => h.teardown());

test("after Desert Treasure II the Guardian offers the ride back to the Scar", async (t) => {
  const f = h.actor(t, { at: PLAYER_AT, stage: h.quest().completionValue, done: ["desert_treasure_ii"] });
  const said = await h.converse(f, () => h.talk(f, h.spawn(f, GUARDIAN, NPC_AT)), ["No."]);
  assert.ok(said.includes("Catalytic Guardian: Do you wish to return to the Scar?"), said.join(" | "));
  assert.ok(said.some((line) => line.startsWith("MENU") && line.includes("Yes.")), said.join(" | "));
});

test("answering Yes. lands the player at the Leviathan site's guardian arrival", async (t) => {
  const f = h.actor(t, { at: PLAYER_AT, stage: h.quest().completionValue, done: ["desert_treasure_ii"] });
  const said = await h.converse(f, () => h.talk(f, h.spawn(f, GUARDIAN, NPC_AT)), ["Yes."]);
  assert.ok(said.includes("Catalytic Guardian: Very well. Good luck."), said.join(" | "));
  const at = f.player.getLocation();
  assert.deepEqual([at.getX(), at.getY(), at.getZ()], [2021, 6433, 0]);
});
