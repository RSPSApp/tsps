// Run after `yarn build`: node --test tests/fairytale-ii-grotto.test.cjs
//
// Fairy Nuff's grotto against the public recordings named in fairytale-ii-harness.cjs.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, busyWindows, ATTR, BUSY, OTHERS, setup, watchHooks, enter, until, ticksUntil, varbit, of, at, blocked, walk, heldScene } = require("./fairytale-ii-harness.cjs");

before(setup);
watchHooks(before, after);

/** On the way up to the grotto at 20, a step short of where the player is taken in. */
async function onTheWay(t, x = 2391) {
  const f = enter(t, { stage: 20, at: [x, 4463, 0] });
  await walk(f, [x, 4466]);
  ticksUntil(f, () => f.player.getLocation().getY() === 4465, "the way in");
  f.start = f.tick;
  return f;
}

for (const x of [2391, 2392]) {
  test(`the grotto from ${x},4465: walked in, a run over the last two tiles, the sweep and the line (31ae t9714-9750)`, async (t) => {
    const f = await onTheWay(t, x), path = [];
    f.player.setRunning?.(true);
    for (let i = 0; i < 7; i++) { h.tick(f); path.push(at(f).slice(0, 2)); }
    assert.deepEqual(path, [[2391, 4466], [2391, 4467], [2390, 4467], [2389, 4467], [2389, 4468], [2388, 4469], [2387, 4471]]);
    assert.deepEqual(of(f, BUSY), [[f.start + 1, 1]], "t9715");
    h.ticks(f, 4);
    assert.deepEqual(f.sent.filter(([, kind]) => kind === "sendCameraMoveTo").map(([tick, , ...rest]) => [tick - f.start, ...rest]),
      [[11, 2386, 4471, 300, { rate: 4, rate2: 10 }]], "t9725");
    f.varbits.length = 0;
    h.ticks(f, 19);
    assert.equal(f.tick - f.start, 30, "t9744");
    assert.equal(h.shown(f)?.text, "Wow! Somebody has trashed this cave! And what's happened to Fairy Nuff and the Fairy Queen?");
    assert.deepEqual(f.varbits.map(([tick, key, value]) => [tick - f.start, key, value]).filter(([, key]) => [2326, 2339].includes(key)), [[30, 2339, 1], [30, 2326, 30]]);
    assert.deepEqual([varbit(f, BUSY), blocked(f)], [1, false], "busy until the line closes");
    await h.continueLine(f);
    assert.deepEqual([varbit(f, BUSY), h.shown(f)], [0, null], "t9750");
  });
}

test("a runner who lands past the first tile of the way is taken in from there", async (t) => {
  const f = enter(t, { stage: 20, at: [2391, 4462, 0] });
  f.player.setRunning(true);
  await walk(f, [2391, 4468]);
  ticksUntil(f, () => f.player.getLocation().getY() >= 4465, "the way in");
  assert.deepEqual(at(f), [2391, 4466, 0]);
  h.ticks(f, 9);
  assert.deepEqual([at(f), varbit(f, BUSY)], [[2387, 4471, 0], 1]);
});

test("the way in is the player's own once the grotto has been seen, and before the quest", async (t) => {
  for (const options of [{ stage: 30 }, { stage: 10 }, { stage: 20, attributes: { [ATTR.pan]: true } }]) {
    const f = enter(t, { ...options, at: [2391, 4463, 0] });
    await walk(f, [2391, 4466]);
    h.ticks(f, 5);
    assert.deepEqual([at(f), blocked(f), varbit(f, BUSY)], [[2391, 4466, 0], false, 0]);
  }
});

const sweep = async (t) => { const f = await onTheWay(t); h.ticks(f, 14); f.sent.length = 0; return f; };
// Six ticks in: the next one is the run, for which the hold on their legs is off.
heldScene(test, "the walk into the grotto", { open: (t) => onTheWay(t), ticks: 6, left: (f) => assert.equal(h.stage(f), 20), end: { ticks: 24, check: (f) => assert.equal(h.stage(f), 30) } });
heldScene(test, "the grotto's sweep", { open: sweep, ticks: 3, camera: true, left: (f) => assert.deepEqual([h.stage(f), varbit(f, 2339)], [20, 0]), end: { ticks: 20, check: (f) => assert.equal(h.stage(f), 30) } });

test("a chat of another's up as the sweep ends is left there, and the player's line is not put over it", async (t) => {
  const f = await sweep(t);
  h.ticks(f, 10);
  OTHERS["a lone message box"](f);
  h.ticks(f, 10);
  assert.deepEqual([h.stage(f), f.player.getPacketSender().getChatboxGroupId(), varbit(f, BUSY), h.shown(f)], [30, 229, 0, null]);
});

busyWindows(test, "the sweep", sweep);
busyWindows(test, "the grotto line", async (t) => {
  const f = await sweep(t);
  ticksUntil(f, () => h.shown(f), "the line");
  return f;
});

test("the walk interrupted before its first busy tick leaves the previous value alone", async (t) => {
  const f = await onTheWay(t);
  f.player.getPacketSender().sendVarbit(BUSY, 1);
  f.player.moveTo(f.player.getLocation().clone());
  h.tick(f);
  assert.deepEqual(of(f, BUSY), [[f.start, 1]]);
});
