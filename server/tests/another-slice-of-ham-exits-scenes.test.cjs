// Run after `yarn build`: node --test tests/another-slice-of-ham-exits-scenes.test.cjs
//
// Another Slice of H.A.M.: every scene of the quest by every way out of it. Real players, packets, maps and every plugin; the
// deaths, the spell, the tablet and the windows are the game's own. What is held to is ours: no public recording leaves one
// (docs/quests/another-slice-of-ham/README.md).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const A = require("./helpers/another-slice-of-ham-exits.cjs");
const { X, h, send, go, chat, copy, state, next, quiet, readTo, generals, tower, kidnap, tunnel, sneaking, tracks, fight, opening } = A;

before(() => A.setup());
after(() => h.teardown());

/** Cutscenes, at a line of theirs: the player is held, and only a death, a logout or being moved takes them out. */
const CUTSCENES = {
  "the generals": generals,
  "the speech": async (t) => readTo(await generals(t), "No! Listen!"),
  "the scattering": async (t) => readTo(await generals(t), "The goblins scatter"),
  "the snipers seen": async (t) => readTo(await generals(t), "There are two snipers"),
  "the kidnapping": kidnap,
  "the generals after it": async (t) => readTo(await kidnap(t), "We don't have time"),
  "the generals' gift": async (t) => readTo(await kidnap(t), "You rescue Chosen"),
  "the guard at the ladder": tunnel,
  "Sigmund's speech": tracks,
  "the opening": opening,
  "the opening's last line": async (t) => readTo(await opening(t), "Thank you, Ur-tag!"),
};
/** With the talk gone these go on to where the player is free, still in the copy; the village with the snipers in it is the fight. */
const STAYS = new Set(["the guard at the ladder", "Sigmund's speech", "the snipers seen"]);

// A lost talk is resolved on tick two. The village and opening return to the surface,
// Sigmund's intro places the player at the ladder foot inside the copy, and the guard
// releases them in place. Only moveTo ends unanswered questions (#11383).
async function questionEndsOnMove(f, name, stillOpen) {
  const serial = f.player.getTeleportSerial(), from = f.player.getLocation().clone();
  go(f);
  assert.equal(f.player.getTeleportSerial(), serial);
  await stillOpen();
  go(f);
  const moves = name !== "the guard at the ladder";
  assert.equal(f.player.getTeleportSerial() !== serial, moves, "scene relocation");
  assert.equal(from.equals(f.player.getLocation()), !moves, "changed tile");
  return moves;
}

for (const [name, enter] of Object.entries(CUTSCENES)) {
  test(`${name}: held against every click, and let go of by whatever takes the player or the chat`, async () => {
    for (const [how, click] of [...Object.entries(X.CLICKS), ["a teleport spell", X.AWAY["a teleport spell"]], ["a teleport tablet", X.AWAY["a teleport tablet"]]]) await X.each(async (t) => {
      const f = await enter(t), line = h.shown(f)?.text, was = state(f), area = copy(f);
      await click(f);
      go(f, 12);
      assert.deepEqual([h.shown(f)?.text, state(f), copy(f) === area], [line, was, true], `${how}: nothing happens`);
    });
    await X.each(async (t) => {
      // The game's own forced moves do not ask whether a cutscene has the player: it ends the talk, and the scene with it.
      const f = await enter(t), was = state(f);
      X.forcedMove(f);
      go(f, 2);
      assert.equal(chat(f), -1, "a forced move ends the talk");
      go(f, 8);
      assert.deepEqual([state(f), copy(f) === null || STAYS.has(name)], [was, true], "a forced move");
      go(f, 4);
      quiet(f);
    });
    for (const how of ["a death", "a move"]) await X.each(async (t) => {
      const f = await enter(t), stage = h.stage(f), click = next(f);
      await X.AWAY[how](f);
      await send(f, click);
      go(f, 20);
      assert.deepEqual([h.stage(f), Boolean(copy(f)), X.home(f), chat(f)], [stage, false, true, -1], how);
      quiet(f);
    });
    await X.each(async (t) => {
      const f = await enter(t), was = state(f);
      A.logout(f);
      go(f, 4);
      assert.deepEqual([state(f), A.actorsOf(f)], [was, []], "a logout");
    });
    for (const [how, open] of Object.entries(X.WINDOWS)) await X.each(async (t) => {
      const f = await enter(t), was = state(f), click = next(f), check = await open(f);
      await send(f, click);
      // Before Sigmund's first hit, or the arrow in the middle of the village: either closes a window, as any attack does.
      if (how === "a creation menu") {
        if (await questionEndsOnMove(f, name, check)) {
          assert.equal(f.player.getCreationMenu(), null);
          assert.equal(chat(f), -1);
          assert.ok(!f.player.getPacketSender().getOpenSubInterfaces().some(({ groupId }) => groupId === 270));
        } else await check(true);
      } else {
        go(f, 2);
        await check(true);
      }
      go(f, 6);
      assert.deepEqual([state(f), copy(f) === null || STAYS.has(name)], [was, true], how);
      go(f, 6);
      f.player.getPacketSender().sendInterfaceRemoval();
      quiet(f);
    });
    for (const [how, open] of Object.entries(X.OTHER_BOXES)) await X.each(async (t) => {
      const f = await enter(t), was = state(f);
      await open(f);
      const other = X.box(f);
      const stays = () => assert.deepEqual(X.box(f), other, how);
      if (how === "a 219") {
        const answer = X.answer(f, "Yes.");
        if (await questionEndsOnMove(f, name, stays)) {
          assert.equal(chat(f), -1);
          assert.ok(!A.menu(f));
          await send(f, answer);
          assert.equal(f.otherPicked, undefined);
        } else {
          stays();
          await X.useBox(f, how, how);
        }
      } else {
        go(f, 2);
        stays();
        await X.useBox(f, how, how);
      }
      go(f, 8);
      assert.deepEqual(state(f), was, how);
      quiet(f);
    });
  });
}

/** Where the player is free to act. */
const FREE = { "the tower": tower, "the tunnel": sneaking, "Sigmund's fight": fight };
for (const [name, enter] of Object.entries(FREE)) {
  test(`${name}: left by a death, a spell, a tablet, a move or a logout, with nobody and nothing left behind; the rest leaves the fight on`, async () => {
    for (const [how, leave] of Object.entries(X.AWAY)) await X.each(async (t) => {
      const f = await enter(t), stage = h.stage(f);
      await leave(f);
      go(f, 20);
      assert.deepEqual([h.stage(f), Boolean(copy(f)), X.home(f)], [stage, false, true], how);
      assert.deepEqual(A.actorsOf(f), [], how);
      quiet(f);
    });
    await X.each(async (t) => {
      const f = await enter(t), was = state(f);
      A.logout(f);
      go(f, 4);
      assert.deepEqual([state(f), A.actorsOf(f)], [was, []], "a logout");
    });
    // Everything else leaves the player where they are, and the fight on.
    for (const [how, act] of [...Object.entries(X.CLICKS), ["a forced move", X.forcedMove], ...Object.entries(X.WINDOWS), ...Object.entries(X.OTHER_BOXES)]) await X.each(async (t) => {
      const f = await enter(t), was = state(f), area = copy(f), check = await act(f);
      if (how in X.WINDOWS) await check(true);
      if (how in X.OTHER_BOXES) await X.useBox(f, how, how);
      go(f, 4);
      assert.deepEqual([state(f), copy(f) === area, f.player.getMovementQueue().isMovementBlocked()], [was, true, false], how);
    });
  });
}

test("two players at the generals at once have a copy and a story each", async () => {
  await X.each(async (t) => {
    const one = await generals(t), two = await generals(t);
    assert.ok(copy(one) && copy(one) !== copy(two));
    await readTo(one, "Goblins listen up!");
    assert.equal(h.stage(two), 5);
    await X.AWAY["a move"](one);
    go(one, 4);
    assert.ok(copy(two) && chat(two) >= 0, "the other goes on");
    await readTo(two, "Goblins listen up!");
  });
});
