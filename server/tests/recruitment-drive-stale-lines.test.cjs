// Run after `yarn build`: node --test tests/recruitment-drive-stale-lines.test.cjs
//
// Recruitment Drive's talks, menus and prompts left at every line: moved away, a tile on, teleporting or dying, and with another
// box opened over them. Nothing goes on, is given or completes. Real packets and every plugin.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, AWAY, CLICKS, at, home, send, readyToTeleport, logout, each, box } = require("./helpers/tears-of-guthix-interrupts.cjs");
const { ROOM, BESIDE_TIFFY, TIFFY, AMIK, setup, course, varbit, actor, finishChat, inRoom, orderFrom, free, BOXES, answerBox } = require("./helpers/recruitment-drive.cjs");

before(setup);
after(h.teardown);

// ---- the talks: every line and menu --------------------------------------------------------------

const TALKS = {
  "Sir Amik's offer": { stage: 0, npc: AMIK, tile: [2958, 3336, 2], beside: [2957, 3336, 2], picks: ["Yes."], ends: (f) => h.stage(f) === 1 },
  "Sir Tiffy's first talk": { stage: 1, npc: TIFFY, tile: [...BESIDE_TIFFY, 0], beside: [2997, 3373, 0], picks: ["Yes, let's go!"], ends: (f) => !!course().run(f.player) },
  "Sir Tiffy's second talk": { stage: 2, npc: TIFFY, tile: [...BESIDE_TIFFY, 0], beside: [2997, 3373, 0], picks: ["Yes, let's go!"], ends: (f) => !!course().run(f.player) },
  "Sir Tiffy's welcome": { stage: 3, npc: TIFFY, tile: [...BESIDE_TIFFY, 0], beside: [2997, 3373, 0], picks: [], ends: (f) => h.stage(f) === 4 },
};

/** Goes through the talk; at step `stop` runs `then` and stops. Returns whether it got there. */
async function through(f, talk, stop, then) {
  await h.talk(f, h.spawn(f, talk.npc, talk.beside));
  const picks = [...talk.picks];
  for (let step = 0; step < 40 && h.shown(f); step++) {
    if (step === stop) { await then(); return true; }
    if (h.shown(f).who === "menu") await h.choose(f, picks.shift());
    else await h.continueLine(f);
  }
  return false;
}

/** The click the line or menu on screen waits for, whatever has happened since. */
async function goOn(f, shown, pick) {
  const { MultiChatboxPrompt } = h;
  const menu = shown.who === "menu";
  const packet = menu ? { widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: shown.text.split("|").indexOf(pick) + 1 }
    : { widgetId: (shown.who === "PLAYER" ? 217 : 231) << 16 | 5, childIndex: -1 };
  await f.connection.dispatch([{ type: "dialogue_continue", ...packet }]);
  h.tick(f);
}

for (const [name, talk] of Object.entries(TALKS)) {
  test(`${name} goes to its end when nothing breaks it off`, async (t) => {
    const f = actor(t, talk);
    await through(f, talk, -1);
    assert.ok(talk.ends(f), JSON.stringify(f.said.slice(-3)));
  });

  test(`${name}: once the player is moved, dying or teleporting, no line or option goes on`, async () => {
    const exits = {
      ...AWAY,
      "a move of one tile": (f) => f.player.moveTo(f.player.getLocation().clone()),
      "a forced move": (f) => f.player.setForceMovement(new h.core.ForceMovement(f.player.getLocation().clone(), new h.core.Location(1, 0, 0), 0, 30, 0, -1)),
    };
    for (const [exit, leave] of Object.entries(exits)) for (let stop = 0, there = true; there && stop < 40; stop++) await each(async (t) => {
      const f = actor(t, talk);
      let shown, stage;
      there = await through(f, talk, stop, async () => {
        shown = h.shown(f);
        stage = h.stage(f);
        if (/teleport/.test(exit)) readyToTeleport(f);
        await leave(f);
      });
      if (!there) return;
      const what = `${exit}, "${shown.text}"`;
      for (let i = 0; i < 6; i++) await goOn(f, shown, talk.picks.at(-1));
      h.ticks(f, 20);
      assert.equal(h.stage(f), stage, `${what}: the quest went on`);
      assert.equal(course().run(f.player), null, `${what}: taken to the grounds`);
      assert.ok(!f.said.some(({ tick, text }) => tick === f.tick && text === shown.text), what);
    });
  });

  test(`${name}: another box over any line stays, takes its own continue on any tick and leaves nothing of the talk`, async () => {
    for (const [other, open] of Object.entries(BOXES)) for (const wait of [0, 3]) for (let stop = 0, there = true; there && stop < 40; stop++) await each(async (t) => {
      const f = actor(t, talk);
      let shown, stage;
      there = await through(f, talk, stop, () => {
        shown = h.shown(f);
        stage = h.stage(f);
        open(f);
      });
      if (!there) return;
      const what = `${other}, "${shown.text}", continued ${wait} ticks later`, own = box(f);
      h.ticks(f, wait);
      assert.deepEqual(box(f), own, what);
      await answerBox(f, other, what);
      h.ticks(f, 3);
      assert.equal(box(f)[0], -1, `${what}: a box is back`);
      assert.equal(h.stage(f), stage, `${what}: the quest went on`);
      assert.equal(course().run(f.player), null, `${what}: taken to the grounds`);
    });
  });

  test(`${name}: a click that closes any line, or a logout, ends it there`, async () => {
    const exits = { ...CLICKS, "a logout": (f) => { logout(f); f.player.setRegistered(false); } };
    for (const [exit, leave] of Object.entries(exits)) for (let stop = 0, there = true; there && stop < 40; stop++) await each(async (t) => {
      const f = actor(t, talk);
      let shown, stage;
      there = await through(f, talk, stop, async () => {
        shown = h.shown(f);
        stage = h.stage(f);
        await leave(f);
      });
      if (!there) return;
      const what = `${exit}, "${shown.text}"`;
      if (exit === "a logout") {
        for (let i = 0; i < 6; i++) h.core.TaskManager.process();
      } else {
        // The run orb may leave the line up: then it is still the talk's.
        if (box(f)[0] >= 0) return;
        for (let i = 0; i < 3; i++) await goOn(f, shown, talk.picks.at(-1));
        h.ticks(f, 16);
        assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, `${what}: held`);
      }
      assert.equal(h.stage(f), stage, `${what}: the quest went on`);
      assert.equal(course().run(f.player), null, `${what}: taken to the grounds`);
    });
  });
}

// ---- the rooms' own lines, menus and prompts -----------------------------------------------------

const PROMPTS = {
  "the portal's menu": { room: ROOM.cheevers, open: async (f) => {
    await send(f, { type: "object_option", id: 7324, x: 2467, y: 4940, clickType: 1 });
    for (let i = 0; i < 8 && !h.shown(f); i++) h.tick(f);
  }, pick: "YES" },
  "a shelf's menu": { room: ROOM.cheevers, open: async (f) => {
    await send(f, { type: "object_option", id: 7334, x: 2472, y: 4944, clickType: 1 });
    for (let i = 0; i < 12 && !h.shown(f); i++) h.tick(f);
    await h.continueLine(f);
  }, pick: "YES" },
};

for (const [name, { room, open, pick }] of Object.entries(PROMPTS)) {
  test(`${name} does nothing once the player is moved`, async () => {
    for (const [exit, leave] of Object.entries(AWAY)) await each(async (t) => {
      const f = await inRoom(t, orderFrom(room));
      await open(f);
      const shown = h.shown(f);
      assert.equal(shown?.who, "menu", name);
      await leave(f);
      await goOn(f, shown, pick);
      h.ticks(f, 25);
      assert.ok(home(f), `${exit}: at ${at(f)}`);
      free(f, exit);
    });
  });
}

test("Ms. Hynn's amount prompt takes no answer once the player is moved", async (t) => {
  const random = Math.random;
  Math.random = () => 0.21; // the husband and daughter: 10
  t.after(() => { Math.random = random; });
  const f = actor(t);
  course().travel(f.player, orderFrom(ROOM.hynn));
  h.ticks(f, 13);
  await finishChat(f);
  f.player.moveTo(new h.core.Location(2452, 4938, 0));
  await f.connection.dispatch([{ type: "dialogue_amount", amount: 10 }]);
  h.ticks(f, 3);
  assert.equal(varbit(f, 665), 0, "not passed");
});

test("a death in any room ends the run there with the room's items", async () => {
  for (const room of Object.values(ROOM)) await each(async (t) => {
    const f = await inRoom(t, orderFrom(room));
    f.player.getInventory().add(new h.core.Item(5605, 1), true);
    AWAY["a death"](f);
    h.ticks(f, 20);
    free(f, `room ${room}`);
  });
});

// ---- the observers' talks and menus under another's box ------------------------------------------

const OBSERVERS = {
  "Sir Spishyus": { room: ROOM.spishyus, npc: 4679 }, "Lady Table": { room: ROOM.table, npc: 4680, wait: 50 },
  "Sir Kuam": { room: ROOM.kuam, npc: 4681 }, "Sir Tinley": { room: ROOM.tinley, npc: 4683 }, "Sir Ren": { room: ROOM.ren, npc: 4684 },
  "Miss Cheevers": { room: ROOM.cheevers, npc: 4685 }, "Ms. Hynn": { room: ROOM.hynn, npc: 4686 }, "Sir Leye": { room: ROOM.kuam, npc: 4682 },
};
const beside = (f) => [at(f)[0], at(f)[1] + 1, 0];

/** In the observer's room with what they say by themselves over. */
async function withObserver(t, { room, npc, wait = 0 }) {
  const random = Math.random;
  Math.random = () => 0.61; // Ms. Hynn's captive: a menu
  t.after(() => { Math.random = random; });
  const f = await inRoom(t, orderFrom(room));
  h.ticks(f, wait);
  if (h.shown(f) || box(f)[0] >= 0) await send(f, { type: "interface_close" });
  f.observer = npc === 4682 ? require("../plugins/quests/quests/RecruitmentDrive.Quest").instance.rooms.kuam.fights.get(f.player).leye : h.spawn(f, npc, beside(f));
  return f;
}
const click = (f, npc) => f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: 1 }]);
/** Goes to step `stop` of their talk: a menu is answered with its first option. */
async function hear(f, stop) {
  await h.talk(f, f.observer);
  for (let step = 0; step < stop && h.shown(f); step++) {
    if (h.shown(f).who === "menu") await h.choose(f, h.shown(f).text.split("|")[0]);
    else await h.continueLine(f);
  }
  return h.shown(f);
}
const SAID = { "Sir Leye": /^AH-HA HA HA!/, "Ms. Hynn": /^Greetings/, "Lady Table": /^What am I supposed/, "Sir Tinley": /^Ah, welcome/ };

for (const [name, observer] of Object.entries(OBSERVERS)) {
  test(`${name}'s own talk: another box over any line or menu takes its own continue, at once and a tick later`, async () => {
    let steps = 0;
    for (const [other, open] of Object.entries(BOXES)) for (const wait of [0, 1]) for (let stop = 0, there = true; there && stop < 12; stop++) await each(async (t) => {
      const f = await withObserver(t, observer), shown = await hear(f, stop);
      // An answered riddle ends the talk one way or the other.
      if (!shown || course().run(f.player)?.phase !== "room" || (course().passedCount(f.player) && stop)) { there = false; return; }
      assert.doesNotMatch(shown.text, /Sir Amik/);
      if (stop === 0 && SAID[name]) assert.match(shown.text, SAID[name]);
      const what = `${other}, "${shown.text.slice(0, 40)}", continued ${wait} ticks later`;
      open(f);
      const own = box(f);
      h.ticks(f, wait);
      assert.deepEqual(box(f), own, what);
      await answerBox(f, other, what);
      h.ticks(f, 3);
      assert.equal(box(f)[0], -1, `${what}: a box is back`);
      assert.deepEqual([course().run(f.player).phase, course().passedCount(f.player)], ["room", 0], what);
      steps++;
    });
    assert.ok(steps >= 14, `${steps} boxes over their lines`);
  });

  test(`${name}, clicked while the room is being lost: no other talk starts and the test is lost all the same`, async () => {
    for (let ticks = 0; ticks < 5; ticks++) await each(async (t) => {
      const f = await withObserver(t, observer), from = f.said.length;
      course().fail(f.player, [{ npc: 4686, text: course().failLine() }]);
      if (ticks) await h.continueLine(f);
      h.ticks(f, Math.max(0, ticks - 1));
      await click(f, f.observer);
      h.ticks(f, 12);
      const said = f.said.slice(from);
      assert.ok(!said.some(({ text }) => /Sir Amik|Hello, friend/.test(text)), `${ticks}: ${JSON.stringify(said)}`);
      assert.ok(said.some(({ npcId }) => npcId === TIFFY), `${ticks}: ${JSON.stringify(said)}`);
      assert.equal(course().run(f.player), null, `${ticks}`);
    });
  });

  test(`${name}, clicked without a run: turned down in a box of the quest's own, under which another's box works`, async () => {
    for (const [other, open] of Object.entries(BOXES)) for (const wait of [0, 1]) await each(async (t) => {
      const f = actor(t), npc = h.spawn(f, observer.npc, beside(f));
      await h.talk(f, npc);
      assert.match(h.shown(f).text, /doesn't seem interested in talking right now\.$/);
      assert.notEqual(box(f)[1], undefined, "owned");
      open(f);
      h.ticks(f, wait);
      await answerBox(f, other, `${other}, ${wait}`);
      h.ticks(f, 3);
      assert.equal(box(f)[0], -1);
    });
  });
}

/** The rooms' menus that no talk opens. */
const MENUS = {
  ...PROMPTS,
  "Ms. Hynn's fates": { room: ROOM.hynn, open: async (f) => {
    await h.talk(f, h.spawn(f, 4686, beside(f)));
    await finishChat(f);
  } },
  "Sir Ren's clues": { room: ROOM.ren, open: (f) => h.talk(f, h.spawn(f, 4684, beside(f))) },
};
for (const [name, { room, open }] of Object.entries(MENUS)) {
  test(`${name}: another box over the menu takes its own continue, at once and a tick later`, async () => {
    for (const [other, cover] of Object.entries(BOXES)) for (const wait of [0, 1]) await each(async (t) => {
      const random = Math.random;
      Math.random = () => 0.61;
      t.after(() => { Math.random = random; });
      const f = await inRoom(t, orderFrom(room)), what = `${other}, ${wait}`;
      if (box(f)[0] >= 0) await send(f, { type: "interface_close" });
      await open(f);
      assert.equal(h.shown(f)?.who, "menu", what);
      cover(f);
      const own = box(f);
      h.ticks(f, wait);
      assert.deepEqual(box(f), own, what);
      await answerBox(f, other, what);
      h.ticks(f, 3);
      assert.equal(box(f)[0], -1, `${what}: a box is back`);
      assert.deepEqual([course().run(f.player).phase, course().passedCount(f.player)], ["room", 0], what);
    });
  });
}
