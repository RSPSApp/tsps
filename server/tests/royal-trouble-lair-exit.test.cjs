"use strict";

/**
 * Royal Trouble: after the Giant Sea Snake, the guard calls down as the player squeezes out of its lair (the Wiki's "I've
 * thrown down a rope - you sounded like you were trapped in there."; capture 91 t21893-t21894 has it there too), and the
 * rope out is a plain climb, "You climb up the rope." with seq 828, as main-game rope climbs record it (1693, 3009).
 */
const { after, before, test } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./quest-capture-harness.cjs");

const CREVICE_OUT = [15197, [2617, 10273]], ROPE = [15193, [2618, 10265]];
const MISC = "royal-trouble:royal-misc", SNAKE_KILLED = 120;
const GUARD_CALL = "Hello down there! Are you all right?";

h.key = "royal_trouble";
before(() => h.setup([[2617, 10272], [2620, 3864]], { definitions: true }));
after(() => h.teardown());

const afterTheSnake = (t, at) => h.actor(t, { stage: 20, at, attributes: { [MISC]: SNAKE_KILLED } });
const tile = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];

test("squeezing out of the lair after the kill starts the guard's call", async (t) => {
  const f = afterTheSnake(t, [2617, 10274, 0]);
  await h.clickObject(f, CREVICE_OUT[0], CREVICE_OUT[1]);
  assert.deepEqual(tile(f), [2617, 10270]);
  assert.equal(h.shown(f)?.text, GUARD_CALL);
});

test("the rope up is a climb with its line, and the guard says nothing there", async (t) => {
  const f = afterTheSnake(t, [2618, 10266, 0]);
  await h.dispatch(f, { type: "object_option", id: ROPE[0], x: ROPE[1][0], y: ROPE[1][1], clickType: 1 });
  for (let i = 0; i < 10 && tile(f)[1] > 5000; i++) h.tick(f);
  assert.ok(tile(f)[1] < 5000, "up in Etceteria");
  assert.ok(f.messages.some(({ text }) => text === "You climb up the rope."));
  assert.ok(f.animations.some(({ id }) => id === 828));
  assert.ok(!f.said.some(({ text }) => text === GUARD_CALL), "the guard's call came at the crack");
});
