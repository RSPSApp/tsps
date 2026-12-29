"use strict";

/**
 * Royal Trouble: leaving the Giant Sea Snake's lair by the crack is the recorded squeeze. The line, seq 2594 and sound
 * 2489 come first; a tick later the player is on 2617,10271 with seq 2595 and sound 2490, and after the kill the guard
 * calls down (the Wiki's "I've thrown down a rope - you sounded like you were trapped in there."). Leagues V recording 91
 * (t21893-t21894) has all of it. The rope up is a climb, "You climb up the rope." with seq 828, landing on 2620,3864
 * (91 t21900), during the quest and after it.
 * The crevices and the tunnel on the way there play squeeze_in (2489) and squeeze_out (2490) with their animations as
 * 91 and main-game 243/975876 have them.
 */
const { after, before, test } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./quest-capture-harness.cjs");

const CREVICE_OUT = [15197, [2617, 10273]], ROPE = [15193, [2618, 10265]];
const MISC = "royal-trouble:royal-misc", SNAKE_KILLED = 120;
const GUARD_CALL = "Hello down there! Are you all right?";
const ROCKS_LINE = "As you squeeze through the crack in the wall, rocks tumble behind you.";

h.key = "royal_trouble";
before(() => h.setup([[2505, 10281], [2585, 10259], [2617, 10272], [2620, 3864]], { definitions: true }));
after(() => h.teardown());

const afterTheSnake = (t, at) => h.actor(t, { stage: 20, at, attributes: { [MISC]: SNAKE_KILLED } });
const tile = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];
const sounds = (f, id) => f.calls.filter((c) => c.name === "sendSoundEffect" && c.args[0] === id);
const animated = (f, id) => f.animations.filter((a) => a.id === id);

test("squeezing out of the lair after the kill: the line, seq 2594 and squeeze_in, then a tick later 2617,10271, seq 2595, squeeze_out and the guard's call", async (t) => {
  const f = afterTheSnake(t, [2617, 10274, 0]);
  await h.clickObject(f, CREVICE_OUT[0], CREVICE_OUT[1]);
  const line = f.messages.find(({ text }) => text === ROCKS_LINE);
  assert.ok(line, JSON.stringify(f.messages));
  const start = line.tick;
  assert.deepEqual(animated(f, 2594).map((a) => a.tick), [start], "agility_shortcut_crack_enter with the line");
  assert.deepEqual(sounds(f, 2489).map((c) => c.tick), [start], "squeeze_in with the line");
  assert.deepEqual(animated(f, 2595).map((a) => a.tick), [start + 1], "agility_shortcut_crack_leave a tick later");
  assert.deepEqual(sounds(f, 2490).map((c) => c.tick), [start + 1], "squeeze_out a tick later");
  assert.deepEqual(tile(f), [2617, 10271]);
  assert.equal(h.shown(f)?.text, GUARD_CALL);
  assert.equal(f.said.find(({ text }) => text === GUARD_CALL)?.tick, start + 1, "the call comes with the move");
});

test("a player taken elsewhere as the squeeze starts is not pulled through, and the guard does not call", async (t) => {
  const f = afterTheSnake(t, [2617, 10274, 0]);
  await h.dispatch(f, { type: "object_option", id: CREVICE_OUT[0], x: CREVICE_OUT[1][0], y: CREVICE_OUT[1][1], clickType: 1 });
  const started = () => f.messages.some(({ text }) => text === ROCKS_LINE);
  for (let i = 0; i < 10 && !started(); i++) h.tick(f);
  assert.ok(started(), "the squeeze has started");
  f.player.moveTo(new h.core.Location(2614, 10276, 0));
  h.ticks(f, 3);
  assert.deepEqual(tile(f), [2614, 10276]);
  assert.equal(animated(f, 2595).length, 0);
  assert.ok(!f.said.some(({ text }) => text === GUARD_CALL));
});

test("the rope up is a climb to 2620,3864 with its line, and the guard says nothing there", async (t) => {
  const f = afterTheSnake(t, [2618, 10266, 0]);
  await h.dispatch(f, { type: "object_option", id: ROPE[0], x: ROPE[1][0], y: ROPE[1][1], clickType: 1 });
  for (let i = 0; i < 10 && tile(f)[1] > 5000; i++) h.tick(f);
  assert.deepEqual(tile(f), [2620, 3864], "91 t21900 lands here");
  assert.ok(f.messages.some(({ text }) => text === "You climb up the rope."));
  assert.ok(f.animations.some(({ id }) => id === 828));
  assert.ok(!f.said.some(({ text }) => text === GUARD_CALL), "the guard's call came at the crack");
});

test("after the quest the rope is the same climb: one line, seq 828, 2620,3864", async (t) => {
  const f = h.actor(t, { stage: h.quest().completionValue, at: [2618, 10266, 0] });
  await h.dispatch(f, { type: "object_option", id: ROPE[0], x: ROPE[1][0], y: ROPE[1][1], clickType: 1 });
  for (let i = 0; i < 10 && tile(f)[1] > 5000; i++) h.tick(f);
  assert.deepEqual(tile(f), [2620, 3864]);
  assert.equal(f.messages.filter(({ text }) => text === "You climb up the rope.").length, 1);
  assert.equal(animated(f, 828).length, 1);
});

const CRACK_LINE = "You squeeze through the crack in the wall.", TUNNEL_LINE = "You squeeze through the small hole in the wall.";
/** Clicks the loc and gives, by ticks from its line, the animations and squeeze sounds and the tick the player is across. */
async function crossing(f, [id, [x, y]], line, to) {
  await h.dispatch(f, { type: "object_option", id, x, y, clickType: 1 });
  let across = null;
  for (let i = 0; i < 10; i++) {
    if (across === null && String(tile(f)) === String(to)) across = f.tick;
    h.tick(f);
  }
  const said = f.messages.filter(({ text }) => text === line);
  assert.equal(said.length, 1, JSON.stringify(f.messages));
  const from = said[0].tick;
  return {
    across: across - from,
    animations: f.animations.filter((a) => a.tick >= from && a.id > 0).map((a) => [a.tick - from, a.id]),
    sounds: [2489, 2490].map((sound) => sounds(f, sound).map((c) => c.tick - from)),
  };
}

for (const [name, stage] of [["during the quest", () => 20], ["after it", () => h.quest().completionValue]]) {
  test(`the first crevice, ${name}: line, move, seq 2595, squeeze_in and squeeze_out in one tick (91 t21336, 243/975876 t3543)`, async (t) => {
    const f = h.actor(t, { stage: stage(), at: [2505, 10280, 0], attributes: { "royal-trouble:used-mining-prop": true } });
    f.player.getSkillManager().setMaxLevels(h.core.Skill.AGILITY, 99).setCurrentLevels(h.core.Skill.AGILITY, 99);
    const in1 = await crossing(f, [15186, [2505, 10281]], CRACK_LINE, [2505, 10283]);
    assert.deepEqual(in1, { across: 0, animations: [[0, 2595]], sounds: [[0], [0]] });
  });

  test(`the tunnel, ${name}: line, seq 2796 and squeeze_in, a tick later across with 2796 and squeeze_out (91 t21451, 243/975876 t3686)`, async (t) => {
    const f = h.actor(t, { stage: stage(), at: [2510, 10287, 1] });
    f.player.getSkillManager().setMaxLevels(h.core.Skill.AGILITY, 99).setCurrentLevels(h.core.Skill.AGILITY, 99);
    const played = { across: 1, animations: [[0, 2796], [1, 2796]], sounds: [[0], [1]] };
    assert.deepEqual(await crossing(f, [15188, [2511, 10287]], TUNNEL_LINE, [2514, 10291]), played);
    f.messages.length = f.animations.length = f.calls.length = 0;
    assert.deepEqual(await crossing(f, [15189, [2514, 10290]], TUNNEL_LINE, [2510, 10287]), played, "and back");
  });
}

test("into the snake's lair: line, seq 2594 and squeeze_in, a tick later 2616,10274 with 2595 and squeeze_out (91 t21862, 243/975876 t4243)", async (t) => {
  const f = afterTheSnake(t, [2617, 10271, 0]);
  f.player.getSkillManager().setMaxLevels(h.core.Skill.AGILITY, 99).setCurrentLevels(h.core.Skill.AGILITY, 99);
  assert.deepEqual(await crossing(f, [15196, [2617, 10272]], CRACK_LINE, [2616, 10274]),
    { across: 1, animations: [[0, 2594], [1, 2595]], sounds: [[0], [1]] });
});

test("into the teenagers' scene: line, move, seq 2594 and squeeze_in, with no squeeze_out (91 t21570, 243/975876 t3895)", async (t) => {
  // A completed read in an older save can carry only the first chapter flag.
  const f = h.actor(t, { stage: 20, at: [2585, 10259, 0], attributes: {
    [MISC]: 100, "royal-trouble:chapters": 5, "royal-trouble:diary-read": true, "royal-trouble:diary-chapters": 1,
  } });
  f.player.getSkillManager().setMaxLevels(h.core.Skill.AGILITY, 99).setCurrentLevels(h.core.Skill.AGILITY, 99);
  assert.deepEqual(await crossing(f, [15194, [2585, 10260]], CRACK_LINE, [2571, 10276]),
    { across: 0, animations: [[0, 2594]], sounds: [[0], []] });
});
