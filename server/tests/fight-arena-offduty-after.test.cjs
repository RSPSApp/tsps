// Run after `yarn build`: node --test tests/fight-arena-offduty-after.test.cjs
//
// The off-duty Khazard Guard (1210) by the armour chest (2610,3193): after Fight Arena
// he orders the player out instead of replaying the arena-door attack lines
// (Transcript:Khazard Guard (Off duty)). Real packets, every plugin.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const OFF_DUTY = 1210;
const PLAYER_AT = [2611, 3193, 0], NPC_AT = [2610, 3193, 0];

before(async () => {
  h.key = "fight_arena";
  await h.setup([[2610, 3193]], { definitions: true });
});
after(() => h.teardown());

test("after Fight Arena an inside guard still delivers the attack lines", async (t) => {
  const f = h.actor(t, { at: [2595, 3176, 0], stage: h.quest().completionValue, done: ["fight_arena"] });
  const said = await h.converse(f, () => h.talk(f, h.spawn(f, 1211, [2594, 3176, 0])));
  assert.ok(said.includes("Khazard Guard: You! You're the one who killed Bouncer."), said.join(" | "));
});

test("after Fight Arena the off-duty guard orders the killer out", async (t) => {
  const f = h.actor(t, { at: PLAYER_AT, stage: h.quest().completionValue, done: ["fight_arena"] });
  const said = await h.converse(f, () => h.talk(f, h.spawn(f, OFF_DUTY, NPC_AT)));
  assert.ok(said.includes("Khazard Guard: You're the fiend who killed Bouncer. Leave this place at once!"), said.join(" | "));
});
