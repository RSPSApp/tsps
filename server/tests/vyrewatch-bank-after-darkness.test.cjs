// Run after `yarn build`: node --test tests/vyrewatch-bank-after-darkness.test.cjs
//
// The bank vyrewatch (3717) at his real spawn (3597,3193): his talk follows the quests —
// one dismissive line before Darkness of Hallowvale, the mines choice after it, and the
// disguise-aware variant after Sins of the Father (Transcript:Vyrewatch).
// Real packets, every plugin.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const VYREWATCH = 3717;
const PLAYER_AT = [3598, 3193, 0], NPC_AT = [3597, 3193, 0];

before(async () => {
  h.key = "darkness_of_hallowvale";
  await h.setup([[3597, 3193]], { definitions: true });
});
after(() => h.teardown());

async function talk(t, done, picks) {
  // stage must be the completion value when done includes the key quest (the harness resets it to `stage` last).
  const stage = done.includes("darkness_of_hallowvale") ? h.quest().completionValue : 0;
  const f = h.actor(t, { at: PLAYER_AT, stage, done });
  return h.converse(f, () => h.talk(f, h.spawn(f, VYREWATCH, NPC_AT)), picks);
}

test("before Darkness the bank vyrewatch dismisses the player in one line", async (t) => {
  const said = await talk(t, []);
  assert.ok(said.includes("Vyrewatch: Clear off food sack."), said.join(" | "));
  assert.ok(!said.some((line) => line.startsWith("MENU")), said.join(" | "));
});

test("after Darkness the bank vyrewatch offers the mines choice", async (t) => {
  const said = await talk(t, ["darkness_of_hallowvale"], ["Sorry."]);
  assert.ok(said.includes("Vyrewatch: Clear off food sack."), said.join(" | "));
  assert.ok(said.some((line) => line.startsWith("MENU") && line.includes("Could you send me to the mines?")), said.join(" | "));
});

test("after Sins of the Father the undisguised player gets the same dismissal and choice", async (t) => {
  const said = await talk(t, ["darkness_of_hallowvale", "sins_of_the_father"], ["Sorry."]);
  assert.ok(said.includes("Vyrewatch: Clear off food sack."), said.join(" | "));
  assert.ok(said.some((line) => line.startsWith("MENU") && line.includes("Could you send me to the mines?")), said.join(" | "));
});
