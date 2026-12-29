// Run after `yarn build`: node --test tests/harold-after-death-plateau.test.cjs
//
// Harold (4101) at his real spawn (2905,3539,1): after Death Plateau his Talk-to is his
// standard after-quest talk — buy him an Asgarnian ale and he burps; without one he
// sends the player to fetch it (Transcript:Harold). Real packets, every plugin.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const HAROLD = 4101;
const PLAYER_AT = [2906, 3539, 1], NPC_AT = [2905, 3539, 1];

before(async () => {
  h.key = "death_plateau";
  await h.setup([[2905, 3539]], { definitions: true });
});
after(() => h.teardown());

async function talk(t, items) {
  const f = h.actor(t, { at: PLAYER_AT, stage: h.quest().completionValue, done: ["death_plateau"], items });
  return { f, said: await h.converse(f, () => h.talk(f, h.spawn(f, HAROLD, NPC_AT))) };
}

test("after Death Plateau Harold wants his ale, and drinks it when bought one", async (t) => {
  const ale = h.core.ItemIdentifiers.ASGARNIAN_ALE;
  const dry = await talk(t, []);
  assert.ok(dry.said.includes("Harold: Now you're talking! An Asgarnian Ale please!"), dry.said.join(" | "));
  assert.ok(dry.said.includes("PLAYER: I'll go and get you one."), dry.said.join(" | "));
  const wet = await talk(t, [ale]);
  assert.ok(wet.said.includes("Harold: Now you're talking! An Asgarnian Ale please!"), wet.said.join(" | "));
  assert.ok(wet.f.messages.some((m) => m.text.includes("You give Harold an Asgarnian ale.")), JSON.stringify(wet.f.messages));
  assert.ok(wet.said.some((line) => line.includes("*burp*")), wet.said.join(" | "));
  assert.equal(wet.f.player.getInventory().getAmount(ale), 0, "the ale is Harold's now");
});
