// Run after `yarn build`: node --test tests/shadows-of-custodia-scene-exits.test.cjs
//
// Shadows of Custodia's held scenes: the way into the den, both fades home, the cast at the plank and the hammering at the wall.
// Their ticks are the recordings' (docs/quests/shadows-of-custodia/README.md); that they hold against clicks and let go of a
// player who dies, teleports, is moved, logs out or gets another chat is ours: no public recording leaves one.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const X = require("./helpers/shadows-of-custodia.cjs");
const { h, FLAG, LOC, LUMBRIDGE, MINIMAP, talkTo, click, at, near, varbit, tick, send, each, actor, state, says, until, AWAY, CLICKS, KINDS, replaceTalk, stillUp, answer, free, logout, login } = X;
let I;

before(async () => { ({ I } = await X.setup()); });
after(h.teardown);

const ROD = () => [I.FISHING_ROD], LOGS = () => [I.HAMMER, ...Array(4).fill(I.MAPLE_LOGS)];
const STILL = 0xffff, CRAWL = 11580, CAST = 622, HAMMER = 3676;
/** Reads on to `text` and continues it: the tick the scene starts on. */
const past = (open, text) => async (f) => { await open(f); await until(f, says(text)); await h.continueLine(f); };
/** The cave is clicked from its mouth and nothing shows: until the player is held. */
const intoCave = async (f) => {
  await send(f, { type: "object_option", id: LOC.CAVE, x: 1295, y: 3373, clickType: 1 });
  for (let i = 0; i < 20 && !f.player.getMovementQueue().isMovementBlocked(); i++) tick(f);
  assert.ok(f.player.getMovementQueue().isMovementBlocked(), "at the cave");
};

/** Scene -> [the player, up to its first tick, how many ticks it holds, its animation]. */
const SCENES = {
  "into the den for the boys": [{ stage: 10, at: X.MOUTH }, intoCave, 5, CRAWL],
  "into the den for Antos": [{ stage: 18, at: X.MOUTH }, intoCave, 5, CRAWL],
  "into the den after the quest": [{ stage: 24, at: X.MOUTH }, intoCave, 4, CRAWL],
  "the boys home": [{ stage: 12, at: X.DEN }, past(talkTo("INJURED_BOY"), "That's okay. I should be able"), 4],
  "Antos home": [{ stage: 20, at: X.DEN, flags: FLAG.CREATURES_SLAIN }, past(talkTo("ANTOS"), "I'm sorry, Antos."), 4],
  "the cast": [{ stage: 6, at: [1348, 3353, 0], items: ROD }, past(click(LOC.PLANK, [1347, 3354]), "It looks like"), 5, CAST],
  "the hammering": [{ stage: 15, at: [1377, 3358, 0], items: LOGS }, past(click(LOC.WALL, [1378, 3358]), "Now then"), 3, HAMMER],
};
const BUSY = 12393;

/** What the player has after a scene played out. */
const played = (f) => ({ ...state(f), at: at(f), z: f.player.getLocation().getZ() });

test("each scene has the recordings' ticks", async () => {
  // Ticks from the box or the crawl. 55eb9510 t7337-7343 and t7740-7746, t7357-7364 and t8033-8039, t7130-7135, t7538-7541.
  const RECORDED = {
    "into the den for the boys": { dark: 1, minimap: [2, 5], stage: [3, 12], moved: 3, light: 5, free: 5 },
    "into the den for Antos": { dark: 1, minimap: [2, 5], stage: null, moved: 3, light: 5, free: 5 },
    "the boys home": { dark: 0, minimap: [1, 4], stage: [3, 14], moved: 3, light: 4, free: 4 },
    "Antos home": { dark: 0, minimap: [1, 4], stage: [3, 22], moved: 3, light: 4, free: 4 },
    "the cast": { dark: null, minimap: null, stage: [5, 9], moved: null, light: null, free: 5 },
    "the hammering": { dark: null, minimap: null, stage: null, moved: null, light: null, free: 3 },
  };
  for (const [scene, expected] of Object.entries(RECORDED)) await each(async (t) => {
    const [who, start] = SCENES[scene], f = actor(t, who);
    await start(f);
    const was = h.stage(f), serial = f.player.getTeleportSerial();
    const seen = { dark: f.dark() ? 0 : null, minimap: null, stage: null, moved: null, light: null, free: null };
    for (let i = 1; i <= 8; i++) {
      assert.equal(f.player.getMovementQueue().isMovementBlocked() || seen.free !== null, true, `${scene}: held at ${i - 1}`);
      tick(f);
      if (seen.dark === null && f.dark()) seen.dark = i;
      if (seen.dark !== null && seen.light === null && !f.dark()) seen.light = i;
      if (varbit(f, MINIMAP) === 2 && !seen.minimap) seen.minimap = [i];
      if (varbit(f, MINIMAP) === 0 && seen.minimap?.length === 1) seen.minimap.push(i);
      if (h.stage(f) !== was && !seen.stage) seen.stage = [i, h.stage(f)];
      if (f.player.getTeleportSerial() !== serial) seen.moved ??= i;
      if (!f.player.getMovementQueue().isMovementBlocked()) seen.free ??= i;
    }
    assert.deepEqual(seen, expected, scene);
  });
});

for (const [scene, [who, start, ticks, animation]] of Object.entries(SCENES)) {
  test(`${scene}: a click at any tick changes nothing`, async () => {
    const whole = async (interrupt) => each(async (t) => {
      const f = actor(t, who);
      await start(f);
      for (let i = 0; i < ticks + 6; i++) { await interrupt?.(f, i); tick(f); }
      return { ...played(f), at: f.player.getPrivateArea?.() ? "the den" : at(f), shown: h.shown(f)?.text ?? null };
    });
    const undisturbed = await whole();
    for (const [name, press] of Object.entries(CLICKS)) for (let wait = 0; wait < ticks - 1; wait++) {
      assert.deepEqual(await whole(async (f, i) => { if (i === wait) await press(f); }), undisturbed, `${name} at ${wait}`);
    }
  });

  test(`${scene}: whoever is taken away at any tick is let go and stays away`, async () => {
    for (const [name, leave] of Object.entries(AWAY)) for (let wait = 0; wait < ticks; wait++) await each(async (t) => {
      const f = actor(t, who), what = `${name} at ${wait}`;
      await start(f);
      tick(f, wait);
      const was = state(f), said = f.said.length;
      await leave(f);
      tick(f, 14);
      const { stage, flags, bows } = state(f);
      assert.deepEqual([stage, flags, bows], [was.stage, was.flags, was.bows], what);
      if (name !== "a death") assert.deepEqual(state(f), was, what);
      assert.ok(near(f, LUMBRIDGE), `${what}: at ${at(f)}`);
      free(f, what);
      assert.deepEqual(f.said.slice(said).filter(({ text }) => text), [], what);
      assert.equal(f.player.getPrivateArea?.() ?? null, null, `${what}: no copy left`);
    });
  });

  test(`${scene}: a logout at any tick saves the player outside, free, and nothing comes after`, async () => {
    for (let wait = 0; wait < ticks; wait++) await each(async (t) => {
      const f = actor(t, who), what = `at ${wait}`;
      await start(f);
      tick(f, wait);
      const was = state(f), copied = f.player.getPrivateArea?.() != null, spot = at(f);
      logout(f);
      tick(f, 8);
      assert.deepEqual(state(f), was, what);
      login(f);
      tick(f, 2);
      assert.deepEqual(state(f), was, what);
      assert.deepEqual(at(f), copied ? X.MOUTH.slice(0, 2) : spot, what);
      assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, `${what}: held`);
      assert.equal(varbit(f, MINIMAP), 0, `${what}: the minimap`);
    });
  });

  test(`${scene}: another chat at any tick stays up`, async () => {
    for (const kind of KINDS) for (let wait = 0; wait < ticks; wait++) await each(async (t) => {
      const f = actor(t, who), what = `${kind} at ${wait}`;
      await start(f);
      tick(f, wait);
      const was = state(f), spot = at(f), other = replaceTalk(f, kind);
      tick(f, 10);
      stillUp(f, other, what);
      assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, `${what}: held`);
      assert.deepEqual([varbit(f, MINIMAP), f.dark()], [0, false], what);
      assert.deepEqual([state(f), at(f)], [was, spot], what);
      assert.equal(varbit(f, BUSY), 0, what);
      if (animation) assert.equal(f.animations.at(-1).id, STILL, `${what}: still at it`);
      await answer(f, other);
      tick(f, 6);
      assert.equal(f.player.getPacketSender().getChatboxGroupId(), -1, `${what}: its answer closes it`);
    });
  });
}

test("the new place's song starts as the screen fades back in", async () => {
  // 55eb9510 t7744 and t8037 (ec0ac4a8 t14071 and t14277): with the fade, not with the move.
  for (const [scene, song] of [["into the den for Antos", 819], ["Antos home", null]]) await each(async (t) => {
    const [who, start, ticks] = SCENES[scene], f = actor(t, who), songs = [], sender = f.player.getPacketSender(), send_ = sender.sendSong;
    await start(f);
    let now = 0;
    sender.sendSong = function (...args) { songs.push([now, args[0]]); return send_.apply(this, args); };
    for (now = 1; now <= 8; now++) tick(f);
    assert.equal(songs.length, 1, `${scene}: ${JSON.stringify(songs)}`);
    assert.equal(songs[0][0], ticks, scene);
    if (song !== null) assert.equal(songs[0][1], song, scene);
  });
});

for (const [scene, [who, start]] of Object.entries(SCENES)) {
  test(`${scene}: another window or prompt stops the scene and stays open`, async () => {
    for (const [name, [open, up]] of Object.entries(X.WINDOWS)) await each(async (t) => {
      const f = actor(t, who);
      await start(f);
      tick(f);
      const was = played(f);
      open(f);
      tick(f, 10);
      assert.deepEqual(played(f), was, name);
      assert.ok(up(f), name);
      assert.equal(f.player.getDialogueManager().isActive(), false, name);
      assert.deepEqual([f.player.getMovementQueue().isMovementBlocked(), f.dark(), varbit(f, BUSY)], [false, false, name === "bank" ? 1 : 0], name);
    });
  });
}

test("an external move releases the next walk before another scene tick", () => each(async (t) => {
  const f = actor(t, { stage: 10, at: X.MOUTH });
  await intoCave(f);
  tick(f);
  AWAY["a move by the server"](f);
  f.player.resetUpdating(); // Placement sent. No scene task has run since the move.
  await send(f, { type: "move", worldX: 3224, worldY: 3218, modifierFlags: 0, run: false });
  f.connection.processTurnPackets();
  tick(f, 8);
  assert.deepEqual(at(f), [3224, 3218]);
  assert.equal(h.stage(f), 10);
  assert.equal(varbit(f, BUSY), 0);
}));

test("the crawl holds busy until fade-in and the boys' instance closes without a minimap flicker", () => each(async (t) => {
  const f = actor(t, { stage: 10, at: X.MOUTH });
  const sender = f.player.getPacketSender(), write = sender.sendVarbit.bind(sender), writes = [];
  sender.sendVarbit = (id, value) => {
    if (id === MINIMAP || id === BUSY) writes.push([f.tick, id, value]);
    return write(id, value);
  };
  await intoCave(f);
  const start = f.tick;
  tick(f, 8);
  assert.deepEqual(writes.filter(([, id]) => id === BUSY), [[start + 1, BUSY, 1], [start + 5, BUSY, 0]]);
  const boy = X.own(f, h.core.NpcIdentifiers.INJURED_BOY), tile = boy.getLocation();
  f.player.moveTo(new h.core.Location(tile.getX() - 1, tile.getY(), tile.getZ()));
  tick(f, 2);
  await h.talk(f, boy);
  await until(f, says("That's okay. I should be able"));
  writes.length = 0;
  await h.continueLine(f);
  const box = f.tick;
  tick(f, 6);
  assert.equal(h.stage(f), 14);
  assert.deepEqual(writes.filter(([, id]) => id === MINIMAP), [[box + 1, MINIMAP, 2], [box + 4, MINIMAP, 0]]);
}));

function busyWrites(f) {
  const sender = f.player.getPacketSender(), write = sender.sendVarbit.bind(sender), writes = [];
  sender.sendVarbit = (id, value) => {
    if (id === BUSY) writes.push(value);
    return write(id, value);
  };
  return writes;
}

for (const bank of [false, true]) test(`the crawl never clears busy under ${bank ? "the bank" : "XP drops Setup"}`, () => each(async (t) => {
  const f = actor(t, { stage: 10, at: X.MOUTH }), writes = busyWrites(f);
  await intoCave(f);
  tick(f);
  assert.deepEqual(writes, [1]);
  if (bank) f.player.getBank(0).open();
  else {
    const widgetId = h.core.CacheDefinitions.getComponentId("orbs:xp_drops");
    await send(f, { type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 0xffff, buttonNum: 2, opId: 2, slot: -1, itemId: -1 });
    f.connection.processTurnPackets();
    assert.notEqual(f.player.getInterfaceId(), 137, "the crawl holds the button");
    const sender = f.player.getPacketSender(); // the window, however it comes
    sender.setBusyModal(true);
    f.player.setInterfaceId(137);
    sender.sendSubInterface((161 << 16) | 16, 137, 0);
  }
  tick(f, 6);
  assert.equal(f.player.getInterfaceId(), bank ? 12 : 137);
  if (!bank) assert.ok(f.player.getPacketSender().isBusyModal());
  assert.deepEqual(writes, [1, 1]);
  assert.equal(varbit(f, BUSY), 1);
  assert.equal(h.stage(f), 10);
  assert.equal(f.dark(), false);
}));

for (const scene of ["into the den for the boys", "the boys home", "the cast", "the hammering"]) {
  const [who, start] = SCENES[scene];
  for (const kind of ["a spell", "a teleport tab"]) test(`${scene}: ${kind} keeps its protection`, () => each(async (t) => {
    const f = actor(t, who), writes = busyWrites(f);
    await start(f);
    tick(f);
    const was = state(f);
    AWAY[kind](f);
    tick(f);
    assert.equal(f.player.isTeleportingReturn(), true);
    assert.equal(f.player.isUntargetable(), true);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), true);
    assert.deepEqual(writes, start === intoCave ? [1, 1] : [1]);
    assert.equal(varbit(f, BUSY), 1);
    tick(f, 12);
    assert.deepEqual(state(f), was);
    free(f, kind);
  }));

  for (const kind of ["amount", "text"]) test(`${scene}: ${kind} prompt answered before the tick stops the scene`, () => each(async (t) => {
    const f = actor(t, who);
    await start(f);
    tick(f);
    const was = played(f);
    await X.answerPrompt(f, kind);
    tick(f, 10);
    assert.deepEqual(played(f), was);
    assert.equal(varbit(f, BUSY), 0);
    free(f, kind);
  }));
}
