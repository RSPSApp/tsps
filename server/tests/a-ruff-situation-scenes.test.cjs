// Run after `yarn build`: node --test tests/a-ruff-situation-scenes.test.cjs
//
// The held scenes: each tick against the recordings (docs/quests/a-ruff-situation/README.md), and every way out of one at every
// tick. Ours: no public recording leaves a scene of this quest.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const X = require("./helpers/a-ruff-situation.cjs");
const { h, each, actor, own, owned, spot, at, tick, click, until, says, goOn, pack, varbit, since, free, logout, relog, text, AWAY, STAYS, CLICKS, CHATS, WINDOWS, LUMBRIDGE } = X;
let I;

before(async () => { ({ I } = await X.setup()); });
after(h.teardown);

const reads = async (f, words) => { await until(f, says(words)); };

/** Scene -> [how it opens, the stage it is left at before anything has come of it, the last tick swept]. */
const HELD = {
};
const LATER = {
  goblins: [async (t) => {
    const f = actor(t, { stage: 65, at: X.GOBLINS, items: [I.STUFFED_DOG] });
    await click(f, 16523);
    await reads(f, "Oh, that's very kind of you.");
    await goOn(f);
    return f;
  }, [66, 70], 5],
};
const ALL = { ...HELD, ...LATER };
const allowed = (f, stages) => assert.ok([].concat(stages).includes(h.stage(f)), `stage ${h.stage(f)}`);
/** No puppy is lost: each is in the pack or in the den, where they wait from the stage that saves them. */
const puppiesSafe = (f, what) => {
  if (h.stage(f) !== 105) return;
  X.PUPPIES().forEach((id, i) => assert.ok(pack(f, id) === 1 || own(f, 16515 + i), `${what}: puppy ${i}`));
};

for (const [name, [open, stages, ticks]] of Object.entries(ALL)) {
  test(`${name}: a replacement fade survives both cancellation and the next planned cue`, async () => {
    for (const wait of new Set([0, Math.min(3, ticks), Math.min(9, ticks), Math.max(0, ticks - 1)])) {
      for (const move of [false, true]) await each(async (t) => {
        const f = await open(t);
        tick(f, wait);
        const sender = f.player.getPacketSender();
        const other = sender.mountSubInterface((161 << 16) | 1, 174, 1, {
          postScripts: [{ scriptId: 948, args: [0, 255, 0, 0, 80] }],
        });
        if (move) AWAY["a move by the server"](f);
        tick(f, 12);
        assert.ok(sender.closeSubInterfaceMount(other), `replacement lost at ${wait}, move=${move}`);
        free(f, name);
      });
    }
  });

  test(`${name}: whoever is taken away at any tick is let go, and the quest goes on from there`, async () => {
    for (const [way, leave] of Object.entries(AWAY)) for (let wait = 0; wait <= ticks; wait++) await each(async (t) => {
      const f = await open(t), what = `${way} at ${wait}`;
      tick(f, wait);
      const from = at(f), stage = h.stage(f);
      await leave(f);
      tick(f, 14);
      assert.equal(h.stage(f), stage, what);
      free(f, what);
      puppiesSafe(f, what);
      const [x, y] = STAYS.has(way) ? from : LUMBRIDGE, reach = STAYS.has(way) ? 1 : 15;
      assert.ok(Math.abs(at(f)[0] - x) <= reach && Math.abs(at(f)[1] - y) <= reach, `${what}: at ${at(f)}`);
      assert.equal(text(f), null, `${what}: a line`);
      assert.equal(owned(f).filter((npc) => npc.getPrivateArea?.()).length, 0, `${what}: an actor`);
    });
  });

  test(`${name}: a logout at any tick saves the player on the map and free`, async () => {
    for (let wait = 0; wait <= ticks; wait++) await each(async (t) => {
      const f = await open(t);
      tick(f, wait);
      logout(f);
      tick(f, 10);
      allowed(f, name.startsWith("shelter") && stages !== 120 ? [110, 115] : name === "goblins" ? [66, 70] : stages);
      assert.equal(owned(f).length, 0, `at ${wait}: an NPC of theirs`);
      assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, `at ${wait}: held`);
    });
  });

  test(`${name}: no click at any tick ends it or moves the player`, async () => {
    const whole = async (press, wait) => each(async (t) => {
      const f = await open(t);
      for (let i = 0; i <= ticks + 3; i++) { if (i === wait) await press(f); tick(f); }
      return [h.stage(f), at(f), text(f), X.PUPPIES().map((id) => pack(f, id))];
    });
    const undisturbed = await whole(() => {}, 0);
    // The last tick is the one that lets the player go.
    for (const [click_, press] of Object.entries(CLICKS)) for (let wait = 0; wait < ticks; wait++) {
      assert.deepEqual(await whole(press, wait), undisturbed, `${click_} at ${wait}`);
    }
  });

  test(`${name}: another chat or a window at any tick stays up, and the scene is over`, async () => {
    for (const [kind, [show, group]] of Object.entries(CHATS)) for (let wait = 0; wait <= ticks; wait++) await each(async (t) => {
      const f = await open(t), what = `${kind} at ${wait}`;
      tick(f, wait);
      const stage = h.stage(f);
      show(f);
      const boxes = f.boxes.length;
      tick(f, 12);
      assert.equal(f.player.getPacketSender().getChatboxGroupId(), group, what);
      assert.equal(f.boxes.length, boxes, `${what}: a box over it`);
      free(f, what);
      assert.equal(h.stage(f), stage, what);
      puppiesSafe(f, what);
    });
    for (const [kind, [show, up]] of Object.entries(WINDOWS)) for (let wait = 0; wait <= ticks; wait++) await each(async (t) => {
      const f = await open(t), what = `${kind} at ${wait}`;
      tick(f, wait);
      const stage = h.stage(f);
      show(f);
      tick(f, 12);
      assert.ok(up(f), what);
      free(f, what);
      assert.equal(h.stage(f), stage, what);
    });
  });
}

test("a bank before the departure leaves the gift resumable without a second dog", async (t) => {
  const f = await LATER.goblins[0](t);
  tick(f, 3);
  WINDOWS.bank[0](f);
  tick(f, 6);
  assert.equal(h.stage(f), 66);
  assert.ok(WINDOWS.bank[1](f));
  f.player.getPacketSender().sendInterfaceRemoval();
  await click(f, 16524);
  await until(f, () => h.stage(f) === 75);
  assert.equal(pack(f, I.STRAY_PUPPY_2), 1);
});

test("a change of stage cancels either departure cue and the pending puppy grant", async () => {
  for (const wait of [3, 5]) await each(async (t) => {
    const f = await LATER.goblins[0](t);
    tick(f, wait);
    h.quest().setStage(f.player, 60);
    tick(f, 6);
    assert.equal(h.stage(f), 60);
    assert.equal(text(f), null);
    free(f, "departure");
  });
  await each(async (t) => {
    const f = actor(t, { stage: 70, at: X.GOBLINS });
    await click(f, 16516);
    await goOn(f);
    assert.equal(f.animations.at(-1)?.id, 827);
    h.quest().setStage(f.player, 60);
    tick(f, 4);
    assert.deepEqual([h.stage(f), pack(f, I.STRAY_PUPPY_2)], [60, 0]);
  });
});

test("after the gift, Escape or a new talk allows the trade to resume without a second dog", async () => {
  for (const leave of [CLICKS.Escape, CHATS["another dialogue"][0]]) await each(async (t) => {
    const f = actor(t, { stage: 65, at: X.GOBLINS, items: [I.STUFFED_DOG] });
    await click(f, 16523);
    await until(f, () => h.stage(f) === 66);
    await leave(f);
    tick(f, 2);
    await CLICKS.Escape(f);
    tick(f);
    await click(f, 16523);
    await until(f, () => h.stage(f) === 75);
    assert.equal(pack(f, I.STRAY_PUPPY_2), 1);
  });
});
