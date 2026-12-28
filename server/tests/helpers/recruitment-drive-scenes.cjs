// Recruitment Drive's timed scenes, and the tests that break each off on every tick: by a real death, a teleport spell, a tablet,
// a move, a logout, a walk, Escape, the run orb, an emote, a side tab and seven other boxes. Real packets and every plugin.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { h, AWAY, CLICKS, at, home, send, readyToTeleport, logout, each, box } = require("./tears-of-guthix-interrupts.cjs");
const { ROOM, FALADOR, TIFFY, MINIMAP, course, varbit, actor, finishChat, inRoom, orderFrom, lastRoom, free, steady, BOXES, answerBox } = require("./recruitment-drive.cjs");

/**
 * Each scene: `start(t)` leaves it running, `length` ticks cover it. `on`: the ticks to break it off on, where not every one
 * (the show: each of its steps, the ticks beside them and one of the wait).
 */
const SCENES = {
  "the trip in": { length: 14, start: async (t) => {
    const f = actor(t);
    course().travel(f.player, orderFrom(ROOM.cheevers));
    return f;
  } },
  "the statues' show": { length: 48, on: [0, 1, 4, 5, 6, 14, 15, 16, 17, 18, 19, 30, 37, 38, 39, 42, 43, 44, 45, 46, 47], start: (t) => inRoom(t, orderFrom(ROOM.table), { heard: false }) },
  "Sir Tinley's count": { length: 16, start: async (t) => {
    const f = await inRoom(t, orderFrom(ROOM.tinley));
    await h.talk(f, h.spawn(f, 4683, [2476, 4958, 0]));
    await finishChat(f);
    assert.ok(varbit(f, 667) >= 1, "he counts");
    return f;
  } },
  "a search": { length: 3, start: async (t) => {
    const f = await inRoom(t, orderFrom(ROOM.cheevers));
    await send(f, { type: "object_option", id: 7329, x: 2468, y: 4937, clickType: 1 });
    for (let i = 0; i < 8 && !f.messages.some(({ text }) => /search the bookshelves/.test(text)); i++) h.tick(f);
    return f;
  } },
  "the bridge": { length: 13, start: async (t) => {
    const f = await inRoom(t, orderFrom(ROOM.spishyus));
    f.player.setLocation(new h.core.Location(2484, 4972, 0));
    await send(f, { type: "object_option", id: 7286, x: 2483, y: 4972, clickType: 1 });
    for (let i = 0; i < 8 && !f.messages.some(({ text }) => /rickety bridge/.test(text)); i++) h.tick(f);
    return f;
  } },
  "an exit door": { length: 6, start: async (t) => {
    const f = await inRoom(t, orderFrom(ROOM.cheevers));
    // The door itself, from its doorway: the key is the room's own matter.
    course().passRoom(f.player, ROOM.cheevers);
    f.player.getInventory().add(new h.core.Item(5585, 1), true);
    f.player.setLocation(new h.core.Location(2478, 4940, 0));
    await send(f, { type: "object_option", id: 7326, x: 2478, y: 4940, clickType: 1 });
    for (let i = 0; i < 6 && !f.messages.some(({ text }) => /duplicate key you made/.test(text)); i++) h.tick(f);
    return f;
  } },
  "a lost test": { length: 10, start: async (t) => {
    const f = await inRoom(t, orderFrom(ROOM.cheevers));
    course().fail(f.player, [{ npc: 4685, text: course().failLine() }]);
    await h.continueLine(f);
    return f;
  } },
  quitting: { length: 8, start: async (t) => {
    const f = await inRoom(t, orderFrom(ROOM.cheevers));
    await send(f, { type: "object_option", id: 7324, x: 2467, y: 4940, clickType: 1 });
    for (let i = 0; i < 8 && !h.shown(f); i++) h.tick(f);
    await h.choose(f, "YES");
    return f;
  } },
  "the finish": { length: 9, start: async (t) => {
    const f = await inRoom(t, orderFrom(ROOM.cheevers));
    lastRoom(f, ROOM.hynn);
    course().sayPassed(f.player, 4686, course().passRoom(f.player, ROOM.hynn));
    await h.continueLine(f);
    return f;
  } },
};

/** The tests of the named scenes. */
function breakOff(...names) {
  for (const [scene, { start, length, on = Array.from({ length }, (_, i) => i) }] of Object.entries(SCENES).filter(([scene]) => names.includes(scene))) {
    for (const [name, leave] of Object.entries(AWAY)) {
      test(`${scene}, left by ${name} on every tick`, async () => {
        for (const ticks of on) await each(async (t) => {
          steady(t);
          const f = await start(t), what = `${name}, ${ticks} ticks on`;
          h.ticks(f, ticks);
          if (/teleport/.test(name)) readyToTeleport(f);
          // The Falador side's own words may be up: only what comes after counts.
          const from = f.said.length;
          await leave(f);
          for (let i = 0; i < 25 && !home(f); i++) h.tick(f);
          // A forced walk (the bridge, a doorway) refuses a teleport, as every obstacle does; so does a box that is up over it.
          if (!home(f)) {
            assert.match(name, /teleport/, `${what}: at ${at(f)}`);
            return;
          }
          h.ticks(f, length + 12);
          assert.ok(home(f), `${what}: taken back to ${at(f)}`);
          free(f, what);
          assert.ok(!f.said.slice(from + 1).some(({ who, npcId }) => npcId === TIFFY || (who === "PLAYER")), `${what}: ${JSON.stringify(f.said.slice(from))}`);
        });
      });
    }

    for (const [name, click] of Object.entries(CLICKS)) {
      test(`${scene}, with ${name} on every tick`, async () => {
        for (const ticks of on) await each(async (t) => {
          steady(t);
          const f = await start(t), what = `${name}, ${ticks} ticks on`;
          h.ticks(f, ticks);
          const held = course().talks.holding(f.player), travelling = course().run(f.player)?.phase === "travel", own = box(f), tile = at(f);
          await click(f);
          if (held || travelling) {
            assert.deepEqual(box(f), own, `${what}: the held line stays`);
            assert.equal(f.player.getMovementQueue().isMovings(), false, `${what}: walks`);
            assert.deepEqual(at(f), tile, `${what}: moved`);
          }
          h.ticks(f, length + 14);
          assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, `${what}: held`);
          const run = course().run(f.player);
          // In a room still, or by Sir Tiffy with his words up or gone.
          assert.ok(run || Math.max(Math.abs(at(f)[0] - FALADOR[0]), Math.abs(at(f)[1] - FALADOR[1])) <= 2, `${what}: at ${at(f)}`);
          if (run) assert.ok(["room", "failing"].includes(run.phase), `${what}: ${run.phase}`);
          await finishChat(f);
          h.ticks(f, 12);
          await finishChat(f);
          h.ticks(f, 3);
          if (!course().run(f.player) && h.stage(f) < 4) free(f, what);
          assert.equal(f.faded, false, `${what}: the screen is black`);
        });
      });
    }

    test(`${scene}, logged out of on every tick`, async () => {
      for (const [name, first] of Object.entries({ "a logout": () => {}, "a logout while dying": AWAY["a death"], "a logout while teleporting": AWAY["a teleport spell"] })) {
        for (const ticks of on) await each(async (t) => {
          steady(t);
          const f = await start(t), what = `${name}, ${ticks} ticks on`;
          h.ticks(f, ticks);
          if (/teleport/.test(name)) readyToTeleport(f);
          await first(f);
          logout(f);
          free(f, what, { dying: true });
          const tile = at(f), said = f.said.length;
          f.player.setRegistered(false);
          for (let i = 0; i < length + 8; i++) h.core.TaskManager.process();
          assert.equal(f.said.length, said, what);
          if (name === "a logout") assert.deepEqual(at(f), tile, `${what}: moved after the logout`);
        });
      }
    });

    test(`${scene}, with another box opened over it on every tick: the box stays and the player is not stuck`, async () => {
      for (const [name, open] of Object.entries(BOXES)) for (const ticks of on) await each(async (t) => {
        steady(t);
        const f = await start(t), what = `${name}, ${ticks} ticks on`;
        h.ticks(f, ticks);
        open(f);
        // A box on its own has no talk: the scene's, under it, is dropped a tick later.
        const own = box(f), current = /statement|talk/.test(name) ? f.player.getDialogueManager().getCurrent() : undefined;
        const serial = f.player.getTeleportSerial();
        for (let i = 0; i < length + 8; i++) {
          h.tick(f);
          // The quest's own move ends every chat, whoever's.
          if (f.player.getTeleportSerial() !== serial) return;
          assert.deepEqual(box(f), own, `${what}: the box, ${i + 1} ticks later`);
          assert.ok(f.player.getDialogueManager().getCurrent() === current, `${what}: its talk`);
        }
        await answerBox(f, name, what);
        h.ticks(f, length + 14);
        await finishChat(f);
        h.ticks(f, 14);
        await finishChat(f);
        h.ticks(f, 3);
        assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, `${what}: held`);
        assert.equal(f.faded, false, `${what}: the screen is black`);
        if (!course().run(f.player)) assert.equal(varbit(f, MINIMAP), 0, `${what}: no minimap`);
      });
    });

    test(`${scene}, with another box opened and continued on the same tick: the box takes the continue`, async () => {
      for (const [name, open] of Object.entries(BOXES)) for (const ticks of on) await each(async (t) => {
        steady(t);
        const f = await start(t);
        h.ticks(f, ticks);
        open(f);
        await answerBox(f, name, `${name}, ${ticks} ticks on`);
      });
    });
  }
}

module.exports = { SCENES, breakOff };
