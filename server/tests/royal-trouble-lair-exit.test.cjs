"use strict";

/**
 * Royal Trouble: leaving the Giant Sea Snake's lair by the crack is the recorded squeeze. The line, seq 2594 and sound
 * 2489 come first; a tick later the player is on 2617,10271 with seq 2595 and sound 2490, and after the kill the guard
 * calls down (the Wiki's "I've thrown down a rope - you sounded like you were trapped in there."). Leagues V recording 91
 * (t21893-t21894) has all of it. The rope up is a climb, "You climb up the rope." with seq 828, landing on 2620,3864
 * (91 t21900), during the quest and after it.
 */
const { after, before, test } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./quest-capture-harness.cjs");

const CREVICE_OUT = [15197, [2617, 10273]], ROPE = [15193, [2618, 10265]];
const MISC = "royal-trouble:royal-misc", SNAKE_KILLED = 120;
const GUARD_CALL = "Hello down there! Are you all right?";
const ROCKS_LINE = "As you squeeze through the crack in the wall, rocks tumble behind you.";

h.key = "royal_trouble";
before(() => h.setup([[2617, 10272], [2620, 3864]], { definitions: true }));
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
