// Run after `yarn build`: node --test tests/saba-after-death-plateau.test.cjs
//
// Saba (4093) at his real spawn (2270,4759): after Death Plateau he asks whether the
// trolls are gone yet; once Troll Stronghold has begun he berates the player for the
// trouble (Transcript:Saba). Real packets, every plugin.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const SABA = 4093;
const PLAYER_AT = [2271, 4759, 0], NPC_AT = [2270, 4759, 0];

before(async () => {
  h.key = "death_plateau";
  await h.setup([[2270, 4759]], { definitions: true });
});
after(() => h.teardown());

test("after Death Plateau Saba asks after the trolls; after Troll Stronghold starts he berates the player", async (t) => {
  const f = h.actor(t, { at: PLAYER_AT, stage: h.quest().completionValue, done: ["death_plateau"] });
  const npc = h.spawn(f, SABA, NPC_AT);
  const afterDP = await h.converse(f, () => h.talk(f, npc));
  assert.ok(afterDP.includes("Saba: Have you got rid of those pesky trolls yet?"), afterDP.join(" | "));
  assert.ok(afterDP.some((line) => line.includes("Imperial Guard will use a secret way")), afterDP.join(" | "));
  h.quest("troll_stronghold").setStage(f.player, h.quest("troll_stronghold").startedValue);
  const afterTS = await h.converse(f, () => h.talk(f, npc));
  assert.ok(afterTS.includes("Saba: You told me you'd get rid of the trolls!"), afterTS.join(" | "));
});
