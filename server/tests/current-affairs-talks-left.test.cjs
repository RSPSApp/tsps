// Run after `yarn build`: node --test tests/current-affairs-talks-left.test.cjs
// Current Affairs' talks, broken off at every box by a player who dies, teleports, is moved, is carried off, clicks elsewhere or
// logs out: what was still open then moves nothing on, gives nothing and says nothing. Ours: no public recording continues such a line.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, AWAY, CLICKS, home, logout, each, box, setup, answer, boxes, atBox, items, progress, TALKS } = require("./helpers/current-affairs.cjs");

/** Longer than a death or a cast. */
const SETTLE = 15, FORCED_TICKS = 5;
before(setup);
after(() => h.teardown());

/** Nothing gained; a death can lose what was held. */
function assertNothing(f, was, had, label) {
  assert.deepEqual(progress(f), was, label);
  items(f).forEach((count, i) => assert.ok(count <= had[i], `${label}: item ${i}`));
}

for (const [name, talk] of Object.entries(TALKS)) {
  test(`${name}: continued by a player who has left, it does nothing`, async () => {
    const count = await boxes(talk);
    for (const [way, leave] of Object.entries(AWAY)) for (const settled of way === "a move" ? [true] : [false, true]) for (let i = 0; i < count; i++) await each(async (t) => {
      const label = `${way}${settled ? "" : " still under way"}, box ${i + 1} of ${count}`;
      const f = await atBox(t, talk, i), was = progress(f), had = items(f), reply = answer(f), said = f.said.length;
      await leave(f);
      if (settled) h.ticks(f, way === "a move" ? 1 : SETTLE);
      await f.connection.dispatch([reply]);
      f.connection.processTurnPackets();
      h.ticks(f, SETTLE);
      assert.ok(home(f), `${label}: away`);
      assertNothing(f, was, had, label);
      assert.deepEqual([h.shown(f), box(f)[0]], [null, -1], `${label}: nothing left up`);
      assert.deepEqual(f.said.slice(said), [], label);
    });
  });

  test(`${name}: continued while a forced move has the player, it does nothing, then or once it lands`, async () => {
    const count = await boxes(talk);
    for (let i = 0; i < count; i++) await each(async (t) => {
      const label = `box ${i + 1} of ${count}`;
      const { ForceMovement, ForceMovementTask, Location, TaskManager } = h.core;
      const f = await atBox(t, talk, i), was = progress(f), had = items(f), reply = answer(f), said = f.said.length;
      TaskManager.submit(new ForceMovementTask(f.player, FORCED_TICKS, new ForceMovement(f.player.getLocation().clone(), new Location(0, -2, 0), 0, 60, 2, -1)));
      assert.ok(f.player.getForceMovement());
      await f.connection.dispatch([reply]);
      f.connection.processTurnPackets();
      assertNothing(f, was, had, label);
      h.ticks(f, SETTLE);
      assertNothing(f, was, had, label);
      assert.deepEqual([h.shown(f), box(f)[0]], [null, -1], `${label}: nothing left up`);
      assert.deepEqual(f.said.slice(said), [], label);
    });
  });

  test(`${name}: another click or a logout gives nothing`, async () => {
    const count = await boxes(talk);
    for (const [way, click] of Object.entries({ ...CLICKS, "a logout": logout })) for (let i = 0; i < count; i++) await each(async (t) => {
      const f = await atBox(t, talk, i), was = progress(f), had = items(f);
      await click(f);
      h.ticks(f, 5);
      assertNothing(f, was, had, `${way}, box ${i + 1} of ${count}`);
    });
  });
}
