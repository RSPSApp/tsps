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

// The street stop (noticeRoll, 1 in 150 per tick) can preempt the talk at random; pin the roll.
const random = Math.random;

before(async () => {
  Math.random = () => 0.99;
  h.key = "darkness_of_hallowvale";
  await h.setup([[3597, 3193]], { definitions: true });
});
after(() => {
  Math.random = random;
  h.teardown();
});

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

test("choosing the mines sends the player to the mine", async (t) => {
  const f = h.actor(t, { at: PLAYER_AT, stage: h.quest().completionValue, done: ["darkness_of_hallowvale"] });
  await h.converse(f, () => h.talk(f, h.spawn(f, VYREWATCH, NPC_AT)), ["Could you send me to the mines?"]);
  for (let i = 0; i < 40 && f.player.getLocation().getZ() !== 2; i++) h.ticks(f, 5);
  const at = f.player.getLocation();
  assert.deepEqual([at.getZ()], [2], `in the mine, at ${at.getX()},${at.getY()},${at.getZ()}`);
});

test("in noble disguise before Sins the bank vyrewatch plays the disguised branch", async (t) => {
  const I = h.core.ItemIdentifiers, E = h.core.Equipment;
  const f = h.actor(t, { at: PLAYER_AT, stage: h.quest().completionValue, done: ["darkness_of_hallowvale"] });
  f.player.getEquipment().setItem(E.BODY_SLOT, new h.core.Item(I.VYRE_NOBLE_TOP, 1));
  f.player.getEquipment().setItem(E.LEG_SLOT, new h.core.Item(I.VYRE_NOBLE_LEGS, 1));
  f.player.getEquipment().setItem(E.FEET_SLOT, new h.core.Item(I.VYRE_NOBLE_SHOES, 1));
  const said = await h.converse(f, () => h.talk(f, h.spawn(f, VYREWATCH, NPC_AT)), ["I'm good."]);
  assert.ok(said.includes("Vyrewatch: Need something?"), said.join(" | "));
  assert.ok(said.some((line) => line.startsWith("MENU") && line.includes("Could you escort me to the mines?")), said.join(" | "));
});

test("after Sins of the Father the undisguised player gets the same dismissal and choice", async (t) => {
  const said = await talk(t, ["darkness_of_hallowvale", "sins_of_the_father"], ["Sorry."]);
  assert.ok(said.includes("Vyrewatch: Clear off food sack."), said.join(" | "));
  assert.ok(said.some((line) => line.startsWith("MENU") && line.includes("Could you send me to the mines?")), said.join(" | "));
});
