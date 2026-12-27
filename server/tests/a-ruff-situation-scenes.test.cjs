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

function facing(f, direction, target) {
  assert.deepEqual(f.log.findLast(([when, kind]) => when === f.tick && kind === "face"), [f.tick, "face", direction, ...target]);
}

function npcFacing(f, id, x, y) {
  const npc = own(f, id);
  assert.ok(npc.getUpdateFlag().flagged(h.core.Flag.FACE_POSITION), `NPC ${id} at ${f.tick}`);
  assert.deepEqual(f.player.getSession().createNpcView(npc).faceTile, { x, y });
  npc.resetUpdating();
}

const KINDS = ["say", "animation", "synth", "eye", "look", "fade", "camera reset"];
/** The scene's own events from this tick on, "ticks what", with the player's animations. */
const seen = (f, from) => [...since(f, from, KINDS), ...f.animations.filter((row) => row.tick >= from).map((row) => `${row.tick - from} me ${row.id}`)]
  .sort((a, b) => parseInt(a, 10) - parseInt(b, 10) || (a < b ? -1 : 1));
const sorted = (rows) => rows.sort((a, b) => parseInt(a, 10) - parseInt(b, 10) || (a < b ? -1 : 1));
const reads = async (f, words) => { await until(f, says(words)); };

const first = async (t, options) => { const f = actor(t, { stage: 40, at: X.COOKS, items: [995], ...options }); await click(f, 16504, 1, 0); await untilHeld(f); return f; };
async function untilHeld(f) {
  for (let i = 0; i < 12 && varbit(f, X.BUSY) !== 1; i++) tick(f);
  assert.equal(varbit(f, X.BUSY), 1, "held");
}
/** The tick the scene's first fade came on. */
const start = (f) => f.log.findLast(([, kind, way]) => kind === "fade" && way === "out")[0];

test("the first puppy, tick by tick (669f0e7b t2521-2587, 88801563 t860-925)", async (t) => {
  const f = await first(t), zero = start(f);
  tick(f, 2);
  facing(f, 512, [3147, 3455]);
  npcFacing(f, 16534, 3136, 3448);
  npcFacing(f, 16531, 3136, 3451);
  tick(f, 4);
  assert.equal(text(f), "Grrrrr...");
  facing(f, 1024, [3148, 3456]);
  assert.deepEqual(seen(f, zero), ["0 fade out 50", "3 eye 3152 3451 400", "3 look 3148 3456 250", "5 fade in 50", "6 synth 12127"]);
  await reads(f, "What is it, girl?");
  await goOn(f);
  let from = f.tick;
  const where = (id) => spot(owned(f).find((npc) => npc.getId() === id && npc.getPrivateArea?.()));
  assert.deepEqual(where(16531), [3136, 3451]);
  tick(f, 2);
  facing(f, 512, [3147, 3455]);
  tick(f, 4);
  assert.deepEqual(where(16531), [3137, 3456]);
  assert.equal(text(f), null, "her bark has no continue");
  tick(f, 1);
  npcFacing(f, 16531, 3148, 3456);
  assert.equal(text(f), "Hey, is that one of your puppies?");
  assert.deepEqual(seen(f, from), sorted(["0 animation 16530 4774", "0 eye 3152 3454 400", "0 look 3145 3456 380", "0 synth 12123", "7 say 16531 Yelp!", "7 synth 12136"]));
  await goOn(f);
  from = f.tick;
  const goblin = [], puppy = [];
  for (let i = 0; i < 14; i++) { goblin.push(where(16534).join()); puppy.push(where(16531).join()); tick(f); }
  assert.deepEqual(goblin, ["3136,3450", "3136,3451", "3136,3452", "3136,3453", "3136,3454", "3136,3455", "3137,3456", "3137,3456", "3137,3456", "3138,3456", "3139,3456", "3140,3456", "3141,3456", "3141,3456"]);
  assert.deepEqual(puppy.slice(0, 10), [...Array(10)].map((_, i) => `${3138 + i},3456`));
  facing(f, 558, [3141, 3456]);
  assert.equal(text(f), "Uh oh! Big dog!");
  assert.deepEqual(seen(f, from), sorted(["0 say 16531 Yelp!", "0 synth 12132", "0 synth 12124", "6 say 16534 Get back 'ere!", "8 say 16530 Grrrr", "8 animation 16530 4774", "8 synth 12127", "14 animation 16534 6183"]));
  await reads(f, "Picklenose think Picklenose go now.");
  facing(f, 558, [3141, 3456]);
  await goOn(f);
  from = f.tick;
  tick(f, 2);
  assert.equal(text(f), "Hang on, get back here!");
  tick(f, 6);
  assert.deepEqual(where(16534), [3136, 3448]);
  await goOn(f);
  from = f.tick;
  tick(f, 2);
  assert.equal(text(f), "Yes of course, let's get you out of danger first, little guy.");
  facing(f, 1024, [3148, 3456]);
  await goOn(f);
  facing(f, 1024, [3148, 3456]);
  assert.deepEqual(seen(f, from).slice(0, 3), sorted(["0 animation 16531 6562", "0 say 16531 Yip yip!", "0 synth 12136"]));
  from = f.tick;
  tick(f, 1);
  assert.equal(h.stage(f), 40);
  tick(f, 1);
  assert.deepEqual([h.stage(f), pack(f, I.STRAY_PUPPY)], [50, 1]);
  tick(f, 4);
  facing(f, 512, [3148, 3456]);
  tick(f, 2);
  // A2587 and B924 report the map at +2. Light at +2/+3 remains unexplained.
  assert.deepEqual(seen(f, from), ["1 me 827", "4 fade out 50", "6 camera reset", "8 fade in 50"]);
  assert.equal(text(f), "We arrived at the right time.");
  assert.deepEqual(at(f), [3149, 3456]);
  free(f, "after it");
});

/** Scene -> [how it opens, the stage at its end, every camera packet of it with its rates, height mode, cycles and easing]. */
const quick = { heightRelative: false, rate: 232, rate2: 100 }, slow = { heightRelative: false, rate: 3, rate2: 30 };
const pan = (cycles, easing) => ({ heightRelative: false, cycles, easing, ignoreTerrain: true });
const CAMERAS = {
  first: [first, 50, [["eye", 3152, 3451, 400, quick], ["look", 3148, 3456, 250, quick], ["eye", 3152, 3454, 400, slow], ["look", 3145, 3456, 380, slow]]],
};
for (const [name, [open, end, cameras]] of Object.entries(CAMERAS)) {
  test(`${name}: every camera, with its rates, cycles and easing`, async (t) => {
    const f = await open(t);
    await until(f, (it) => h.stage(it) === end);
    assert.deepEqual(f.cameras, cameras);
  });
}

test("each scene sets the player's view as recorded, and puts it back", async () => {
  // 88801563 t862 and t922, t1426 and t1483, t1527 and t1544, t1593.
  const views = [[first, 2, 2]];
  for (const [open, placed, roofs] of views) await each(async (t) => {
    const f = await open(t), view = () => [6719, 542, 12139, 4606, 18141, 17775].map((id) => varbit(f, id));
    tick(f, placed - 1);
    assert.deepEqual(view(), [0, 0, 0, 0, 0, 0]);
    tick(f, 1);
    assert.deepEqual(view(), [2, 1, 1, 3, 1, roofs]);
    assert.deepEqual([5588, 5589].map((id) => f.player.getPacketSender().getVarp(id)), [1, 25]);
    await until(f, (it) => varbit(it, X.BUSY) === 0);
    free(f, "after it");
  });
});

/** Scene -> [how it opens, the stage it is left at before anything has come of it, the last tick swept]. */
const HELD = {
  first: [first, 40, 6],
};
const LATER = {
  "first: the goblin's chase": [async (t) => { const f = await first(t); await reads(f, "Hey, is that one"); await goOn(f); return f; }, 40, 13],
  "first: the pick-up and home": [async (t) => { const f = await first(t); await reads(f, "Yes of course"); await goOn(f); return f; }, [40, 50], 7],
  goblins: [async (t) => {
    const f = actor(t, { stage: 65, at: X.GOBLINS, items: [995, I.STUFFED_DOG] });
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
      const sender = f.player.getPacketSender(), frames = [];
      const view = () => [sender.getChatboxGroupId(), !!sender.getChatboxOwner(), text(f), f.boxes.at(-1)?.[4],
        varbit(f, X.BUSY), f.player.getMovementQueue().isMovementBlocked()];
      for (let i = 0; i <= ticks + 3; i++) {
        frames.push(view());
        if (i === wait) {
          const owner = sender.getChatboxOwner();
          await press(f);
          assert.equal(sender.getChatboxOwner(), owner);
          assert.deepEqual(view(), frames.at(-1));
        }
        tick(f);
      }
      return [frames, h.stage(f), at(f), text(f), X.PUPPIES().map((id) => pack(f, id))];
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

test("a full pack leaves the puppy where it is, and the scene plays again from its dog", async () => {
  const full = [[first, "Yes of course", 40, "STRAY_PUPPY"]];
  for (const [open, words, stage, puppy] of full) await each(async (t) => {
    const f = await open(t, { items: Array(28).fill(I.BRONZE_DAGGER) });
    await reads(f, words);
    await until(f, (it) => varbit(it, X.BUSY) === 0);
    assert.deepEqual([h.stage(f), pack(f, I[puppy])], [stage, 0]);
    free(f, words);
    f.player.getInventory().deleteNumber(I.BRONZE_DAGGER, 1);
    await click(f, 16504, 1, 0);
    await untilHeld(f);
    await until(f, (it) => pack(it, I[puppy]) === 1);
  });
});

test("a scene cut short by a bank leaves busy to the bank", async (t) => {
  const f = await first(t);
  tick(f, 4);
  const from = f.log.length;
  f.player.getBank(0).open();
  tick(f, 6);
  assert.deepEqual(f.log.slice(from).filter(([, kind, id, value]) => kind === "varbit" && id === X.BUSY && value === 0), []);
  assert.equal(varbit(f, X.BUSY), 1);
  await X.send(f, { type: "interface_close" });
  tick(f, 1);
  assert.equal(varbit(f, X.BUSY), 0);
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
