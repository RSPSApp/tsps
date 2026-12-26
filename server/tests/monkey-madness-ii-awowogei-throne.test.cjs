// Run after `yarn build`: node --test tests/monkey-madness-ii-awowogei-throne.test.cjs
//
// Awowogei is the throne object (4771). Monkey Madness I owns its Talk-to until
// Monkey Madness II's Garkor briefing (its stage 60); from there MM1 yields and
// MM2 answers the throne itself, with no spawned stand-in next to it.
"use strict";
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "monkey_madness_ii";
const THRONE = [2802, 2765];

before(() => h.setup([[2802, 2762]]));
after(() => h.teardown());

/** Plays a conversation until it waits on a menu choice. Returns the lines shown. */
async function play(f, start, picks = [], quiet = 14) {
  const from = f.said.length;
  const queue = [...picks];
  await start();
  for (let idle = 0, i = 0; i < 700 && idle < quiet; i++) {
    const line = h.shown(f);
    if (!line) { idle++; h.tick(f); continue; }
    idle = 0;
    if (line.who !== "menu") { await h.continueLine(f); continue; }
    if (!queue.length) break;
    await h.choose(f, queue.shift());
  }
  return f.said.slice(from).map(({ who, text }) => `${who}: ${text}`);
}

function throneTalk(f, picks = []) {
  return play(f, () => h.clickObject(f, 4771, THRONE), picks);
}

test("before Garkor's briefing the throne still answers with Monkey Madness I's talk", async (t) => {
  const f = h.actor(t, { stage: 0, done: ["monkey_madness_i"], at: [2802, 2762, 0] });
  const lines = await throneTalk(f);
  assert.ok(lines.some((line) => line.includes("Greetings, visitor. What brings you to my island?")), lines.join(" | "));
  assert.ok(!lines.some((line) => line.includes("What do you want? I'm very busy right now.")), lines.join(" | "));
});

test("from Garkor's briefing the throne answers with Monkey Madness II's talk and spawns no stand-in", async (t) => {
  const f = h.actor(t, { stage: 60, done: ["monkey_madness_i"], at: [2802, 2762, 0] });
  h.ticks(f, 3);
  const lines = await throneTalk(f);
  assert.ok(lines.some((line) => line.includes("What do you want? I'm very busy right now.")), lines.join(" | "));
  assert.ok(!lines.some((line) => line.includes("Greetings, visitor. What brings you to my island?")), lines.join(" | "));
  const nearby = [...h.core.World.getNpcs()].filter((npc) => npc?.getId?.() === 6812);
  assert.deepEqual(nearby, [], "no owner-only mm2_awowogei stands beside the throne");
});

test("agreeing to fetch Kruk in the throne talk advances to stage 61", async (t) => {
  const f = h.actor(t, { stage: 60, done: ["monkey_madness_i"], at: [2802, 2762, 0] });
  const lines = await throneTalk(f, ["I'm here to discuss military strategies.", "Of course, my king."]);
  assert.ok(lines.some((line) => line.includes("Garkor isn't going to be happy")), lines.join(" | "));
  assert.equal(h.quest().getStage(f.player), 61, lines.join(" | "));
});

test("after Monkey Madness II the throne gives its post-quest talk", async (t) => {
  const f = h.actor(t, { stage: 195, done: ["monkey_madness_i"], at: [2802, 2762, 0] });
  const lines = await throneTalk(f);
  assert.ok(lines.some((line) => line.includes("You have brought peace between our kingdoms")), lines.join(" | "));
});
