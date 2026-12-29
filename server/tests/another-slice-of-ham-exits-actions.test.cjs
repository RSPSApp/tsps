// Run after `yarn build`: node --test tests/another-slice-of-ham-exits-actions.test.cjs
//
// Another Slice of H.A.M.: everything of the quest that takes its time without a chatbox, by every way out of it: the dig, the
// brush, Oldak's trip, the hole, the ladders, being thrown out, a shot in the air and the ropes. Real players, packets, maps and
// every plugin. What is held to is ours: no public recording leaves one (docs/quests/another-slice-of-ham/README.md).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const A = require("./helpers/another-slice-of-ham-exits.cjs");
const { X, h, send, I, FOLLOWING, MACED, HOLE, go, until, chat, copy, put, climb, state, player, begin, onward, quiet } = A;

before(() => A.setup());
after(() => h.teardown());

const DIGGING = { at: [2513, 5560, 0], stage: 2, items: [I.TROWEL, I.BRUSH] };
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const wait = (ticks, enter) => async (t) => { const f = await enter(t); go(f, ticks); return f; };
const climbing = (objectId, enter) => async (t) => { const f = await enter(t); climb(f, objectId); go(f); return f; };
const down = (t) => { const f = player(t, { at: HOLE, stage: 9, attributes: MACED }); climb(f, 23282); go(f); return f; };
const trip = async (t) => {
  const f = await begin(t, { npc: 11398, by: [2704, 5368, 0], at: [2705, 5368, 0], stage: 4, attributes: FOLLOWING });
  for (let i = 0; i < 25 && !h.shown(f)?.text?.startsWith("Thanks Oldak!"); i++) await onward(f);
  await send(f, A.next(f));
  until(f, () => h.stage(f) === 5, "the spheres");
  return f;
};
const ropes = async (t) => {
  const f = player(t, { at: HOLE, stage: 10, attributes: { ...MACED, "sigmund-exposed": true, "mace-special-used": true } });
  climb(f, 23282);
  until(f, () => copy(f), "the tracks");
  go(f, 6);
  put(f, 2543, 5512);
  go(f);
  const tile = copy(f).sourceTile(2542, 5512, 0);
  await send(f, { type: "object_option", id: 23284, x: tile.getX(), y: tile.getY(), clickType: 1 });
  go(f, 3);
  return f;
};

/** `free`: a click of the player's own may break it off. */
const ACTIONS = {
  "the dig": { enter: async (t) => { const f = player(t, DIGGING); await send(f, { type: "item_on_object", objectId: 23290, x: 2513, y: 5563, itemId: I.TROWEL, slot: 0, widgetId: 149 << 16 }); go(f, 2); return f; }, free: true },
  "the brush": {
    enter: async (t) => {
      const f = player(t, { ...DIGGING, items: [...DIGGING.items, I.DIRTY], attributes: { spots: 1 } });
      await send(f, { type: "item_on_object", objectId: 23305, x: 2513, y: 5558, itemId: I.DIRTY, slot: 2, widgetId: 149 << 16 });
      go(f, 4);
      return f;
    },
    free: true,
  },
  "Oldak's trip, on the way": { enter: wait(3, trip) },
  "Oldak's trip, in the dark": { enter: wait(10, trip) },
  "Oldak's trip, before the view returns": { enter: wait(14, trip) },
  "the hole": { enter: down },
  "the hole, before the tunnel's map": { enter: wait(5, down) },
  "the tunnel's ladder up": { enter: async (t) => { const f = await A.sneaking(t); climb(f, 23377); return f; }, free: true },
  "the way down to the tracks": { enter: async (t) => { const f = await A.sneaking(t); put(f, 2413, 5527); climb(f, 23376); go(f, 2); return f; } },
  "thrown out of the tunnel": { enter: async (t) => { const f = await A.sneaking(t); put(f, 2412, 5529); until(f, () => !copy(f) || f.player.getMovementQueue().isMovementBlocked(), "caught"); return f; } },
  "the way up from the tracks": { enter: climbing(23504, A.fight), free: true },
  "the ropes": { enter: ropes },
  "the ropes, in the dark": { enter: wait(16, ropes) },
};

/** What has come of it after `ticks`: the stage and the items, whether the player is in a copy, held, at home, in the dark. */
const outcome = (f) => [state(f), Boolean(copy(f)), X.home(f), f.player.getMovementQueue().isMovementBlocked(), varbit(f, 542), h.shown(f)?.text ?? null];
const TICKS = 24;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

for (const [name, { enter, free = false }] of Object.entries(ACTIONS)) {
  test(`${name}: every way out leaves the player whole, wherever they are`, async (t) => {
    const cells = [];
    const left = async (how, exit) => X.each(async (scope) => {
      const f = await enter(scope), before = state(f);
      const check = await exit(f);
      go(f, TICKS);
      return [f, before, outcome(f), check];
    });
    const [, , usual] = await left("nothing", () => {});
    for (const [how, leave] of Object.entries(X.AWAY)) {
      await X.each(async (scope) => {
        const f = await enter(scope), before = state(f);
        await leave(f);
        go(f, TICKS + 6);
        const now = outcome(f);
        // A teleport that is refused leaves it to run on.
        const refused = how.startsWith("a teleport") && same(now, usual);
        cells.push(`${how}: ${refused ? "refused, runs on" : "left"}`);
        if (refused) return;
        assert.ok(X.home(f), `${how}: at home, not ${JSON.stringify(now)}`);
        assert.equal(now[0][0], before[0], `${how}: the stage`);
        if (how !== "a death") assert.deepEqual(now[0], before, `${how}: the items`);
        assert.deepEqual([copy(f) === null, chat(f), A.actorsOf(f)], [true, -1, []], how);
        quiet(f);
      });
    }
    await X.each(async (scope) => {
      const f = await enter(scope), before = state(f);
      A.logout(f);
      go(f, TICKS);
      assert.deepEqual([state(f), A.actorsOf(f)], [before, []], "a logout");
    });
    for (const [how, click] of [...Object.entries(X.CLICKS), ["a forced move", X.forcedMove]]) {
      const [, before, now] = await left(how, click);
      const ran = same(now, usual);
      cells.push(`${how}: ${ran ? "runs on" : "broken off"}`);
      if (ran) continue;
      assert.ok(free || how === "a forced move", `${how}: ${JSON.stringify(now)}, not ${JSON.stringify(usual)}`);
      assert.deepEqual([now[0], now[3], now[4]], [before, false, 0], `${how}: broken off with nothing lost`);
    }
    for (const [how, open] of Object.entries(X.WINDOWS)) await X.each(async (scope) => {
      const f = await enter(scope), before = state(f), check = await open(f);
      go(f);
      let stays = true;
      try { await check(false); } catch { stays = false; }
      go(f, TICKS + 6);
      cells.push(`${how}: ${stays ? "stays" : "closed"}, ${same(state(f), usual[0]) ? "runs on" : "broken off"}`);
      assert.ok(same(state(f), usual[0]) || same(state(f), before), `${how}: ${state(f)}`);
      if (!copy(f)) assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, `${how}: held`);
    });
    for (const [how, open] of Object.entries(X.OTHER_BOXES)) await X.each(async (scope) => {
      const f = await enter(scope), before = state(f);
      await open(f);
      const other = X.box(f);
      go(f);
      cells.push(`${how}: ${same(X.box(f), other) ? "stays" : "closed"}`);
      go(f, TICKS + 6);
      assert.ok(same(state(f), usual[0]) || same(state(f), before), `${how}: ${state(f)}`);
      if (!copy(f)) assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, `${how}: held`);
    });
    t.diagnostic(`CELLS ${name} | ${cells.join("; ")}`);
  });
}
