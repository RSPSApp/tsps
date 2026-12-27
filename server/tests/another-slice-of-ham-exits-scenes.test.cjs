// Run after `yarn build`: node --test tests/another-slice-of-ham-exits-scenes.test.cjs
//
// Another Slice of H.A.M.: every scene of the quest by every way out of it. Real players, packets, maps and every plugin; the
// deaths, the spell, the tablet and the windows are the game's own. What is held to is ours: no public recording leaves one
// (docs/quests/another-slice-of-ham/README.md).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const A = require("./helpers/another-slice-of-ham-exits.cjs");
const { X, h, send, FOLLOWING, MACED, HOLE, go, until, chat, copy, put, climb, state, player, begin, next, quiet } = A;

before(() => A.setup());
after(() => h.teardown());

/** Reads on until a line that starts so is up. */
async function readTo(f, words) {
  for (let i = 0; i < 90; i++) {
    if (h.shown(f)?.text?.startsWith(words)) return f;
    if (chat(f) >= 0) await send(f, next(f));
    go(f);
  }
  return assert.fail(`never "${words}"`);
}
const generals = (t) => begin(t, { npc: 670, by: [2958, 3511, 0], at: [2957, 3511, 0], stage: 5, attributes: FOLLOWING });
const tower = async (t) => {
  const f = player(t, { at: [2960, 3500, 0], stage: 6 });
  until(f, () => copy(f), "the fight");
  put(f, 2441, 5417);
  go(f, 2);
  climb(f, 23531);
  go(f, 4);
  return f;
};
const kidnap = async (t) => {
  const f = await tower(t);
  for (const npc of [...A.core.World.getNpcs()].filter((npc) => npc?.getOwner?.() === f.player && [5157, 5158].includes(npc.getId()))) { npc.setHitpoints(0); A.core.World.getNpcs().remove(npc); }
  until(f, () => chat(f) >= 0, "the kidnapping");
  return f;
};
const tunnel = async (t) => {
  const f = player(t, { at: HOLE, stage: 9, attributes: MACED });
  climb(f, 23282);
  until(f, () => chat(f) >= 0, "the guard's line");
  go(f, 3);
  return f;
};
const sneaking = async (t) => { const f = await tunnel(t); for (let i = 0; i < 4; i++) { await send(f, next(f)); go(f); } go(f, 2); return f; };
const tracks = async (t) => {
  const f = await sneaking(t);
  put(f, 2413, 5527);
  climb(f, 23376);
  until(f, () => chat(f) >= 0, "Sigmund's speech");
  return f;
};
const fight = async (t) => {
  const f = player(t, { at: HOLE, stage: 9, attributes: { ...MACED, "sigmund-exposed": true } });
  climb(f, 23282);
  until(f, () => copy(f), "the tracks");
  go(f, 6);
  return f;
};
const opening = async (t) => {
  const f = player(t, { at: HOLE, stage: 10, attributes: { ...MACED, "sigmund-exposed": true, "mace-special-used": true } });
  climb(f, 23282);
  until(f, () => copy(f), "the tracks");
  go(f, 6);
  put(f, 2543, 5512);
  go(f);
  const tile = copy(f).sourceTile(2542, 5512, 0);
  await send(f, { type: "object_option", id: 23284, x: tile.getX(), y: tile.getY(), clickType: 1 });
  until(f, () => chat(f) >= 0, "the opening", 60);
  return f;
};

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
for (const [name, enter] of Object.entries(CUTSCENES)) {
  test(`${name}: held against every click, and let go of by whatever takes the player or the chat`, async () => {
    for (const [how, click] of [...Object.entries(X.CLICKS), ["a teleport spell", X.AWAY["a teleport spell"]], ["a teleport tablet", X.AWAY["a teleport tablet"]]]) await X.each(async (t) => {
      const f = await enter(t), line = h.shown(f)?.text, was = state(f), area = copy(f);
      await click(f);
      go(f, 12);
      assert.deepEqual([h.shown(f)?.text, state(f), copy(f) === area], [line, was, true], `${how}: nothing happens`);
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
      go(f, 2);
      await check(true);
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
      go(f, 2);
      assert.deepEqual(X.box(f), other, `${how}: stays`);
      await X.useBox(f, how, how);
      go(f, 8);
      assert.deepEqual(state(f), was, how);
      quiet(f);
    });
  });
}

/** Where the player is free to act. */
const FREE = { "the tower": tower, "the tunnel": sneaking, "Sigmund's fight": fight };
for (const [name, enter] of Object.entries(FREE)) {
  test(`${name}: left by a death, a spell, a tablet, a move or a logout, with nobody and nothing left behind`, async () => {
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
