// Run after `yarn build`: node --test tests/throne-of-miscellania-every-talk.test.cjs
// Every talk of Throne of Miscellania before it is complete, by every exit, and what each closes: its own box alone. The main talks'
// exits are in throne-of-miscellania-talks-left.test.cjs. Ours: no public recording breaks a talk off.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const { h, AWAY, CLICKS, queuedLogout, each, answer, items, progress, TALKS, MORE_TALKS } = require("./helpers/throne-of-miscellania.cjs");
const { SETTLE, ELSE, OVER, STAYS, chat, setupElse, boxes, atBox, assertNothing, reply, replyWatched, carryOff } = require("./helpers/throne-of-miscellania-exits.cjs");

before(setupElse);
after(() => h.teardown());

for (const [name, talk] of Object.entries(MORE_TALKS)) {
  test(`${name}: left by any exit, it does nothing more`, async () => {
    const count = await boxes(talk);
    const exits = { ...AWAY, ...CLICKS, "a forced move": carryOff, "a logout": queuedLogout, ...Object.fromEntries(Object.entries(OVER).map(([what, [open]]) => [what, open])) };
    // The slow exits, tried at every box of the main talks, at the last one here.
    for (const [way, leave] of Object.entries(exits)) for (let i = Object.hasOwn(AWAY, way) ? count - 1 : 0; i < count; i++) await each(async (t) => {
      const f = await atBox(t, talk, i), was = progress(f), had = items(f), packet = answer(f), label = `${way}, box ${i + 1} of ${count}`;
      await leave(f);
      const said = f.said.length;
      await reply(f, packet);
      h.ticks(f, way === "a death" ? SETTLE : 8);
      assertNothing(f, was, had, label, way === "a death");
      if (OVER[way]) assert.deepEqual(OVER[way][1](f), STAYS[way], label);
      else assert.equal(h.shown(f), null, label);
      assert.deepEqual(f.said.slice(said).filter(({ text }) => text !== ELSE), [], label);
    });
  });
}

for (const [name, talk] of Object.entries({ ...TALKS, ...MORE_TALKS })) {
  test(`${name}: it closes its own box alone, and what opens as that closes stays`, async () => {
    const count = await boxes(talk);
    for (const opens of [false, true]) for (let i = 0; i < count; i++) await each(async (t) => {
      const f = await atBox(t, talk, i), label = `${opens ? "another's box, " : ""}box ${i + 1} of ${count}`;
      const { opened, swept } = await replyWatched(f, opens);
      h.ticks(f, 3);
      assert.deepEqual(swept, [], label);
      // The completion scroll takes the whole screen, as after any quest.
      if (opened && h.stage(f) !== 100) assert.deepEqual(chat(f), STAYS["another chatbox"], label);
    });
  });
}
