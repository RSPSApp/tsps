// Run after `yarn build`: node --test tests/tower-of-life-timers.test.cjs
//
// Tower of Life's searches, builds, puzzles and hand-outs for a player who dies, leaves or has no room: nothing is given,
// spent or moved on. Of the boots' pickpocket only the boots are looked at: its attempt is the shared Thieving code's.
// Ours: no public recording shows any of it. Real packets, every plugin and the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const { h, setup, actor, tileOf, WAYS_OUT, CLICKS, done, assertFree, YARD, SETTLE } = require("./helpers/tower-of-life-interruptions.cjs");

const NPC = { BLACK_EYE: 3596, NO_FINGERS: 3597, GUNS: 3599, CAGED: 6155 };
const ITEM = { HARD_HAT: 10862, SHIRT: 10863, TROUSERS: 10864, BOOTS: 10865, BEER: 1917, NOTED_BEER: 1918, RIVETS: 10866, PIPE: 10871, HAMMER: 2347, NOTED_HAMMER: 2348, SAW: 8794, NOTED_SAW: 8795, LOGS: 1511 };
const PIPE_PARTS = [[10866, 6], [ITEM.PIPE, 4], [10872, 5]].flatMap(([id, count]) => Array(count).fill(id));
const TOP_FLOOR = [2649, 3220, 3];
const PLANT = 21924, PLANT_TILE = [2657, 3225], PIPE_CRATE = 21909, PIPE_CRATE_TILE = [2648, 3222], RIVET_CRATE = 21911, RIVET_CRATE_TILE = [2654, 3220];
const PIPE_MACHINE = 21943, PIPE_MACHINE_TILE = [2649, 3214], PIPE_PUZZLE = 511, PIPE_STATE = "tower-of-life:pipe-puzzle";
const PIPES_DONE = "quest.tower_of_life.pipe";
const TRAPDOOR = 21944, TRAPDOOR_TILE = [2648, 3212], TRAPDOOR_OPEN_VARBIT = 3372, TRAPDOOR_IS_OPEN = 1 << 7, UNDERGROUND = 4000;
const NO_FINGERS_ASKED = 1 << 9;
const YES_ANIMATION = 855;
const NO_SPACE = "You don't have enough inventory space.", FOUND = "You found something!";
const BECKON = "Try the beckon emote while wearing an item of builders' clothing!";

before(setup);
after(h.teardown);

// ------------------------------------------------------------------ timers

const count = (f, id) => f.player.getInventory().getAmount(id);
const said = (f) => f.messages.map(({ text }) => text);
const object = (f, id, [x, y]) => h.dispatch(f, { type: "object_option", id, x, y, clickType: 1 });

async function untilAnimation(f) {
  for (let i = 0; i < 15 && !f.animations.length; i++) h.tick(f);
  assert.ok(f.animations.length, "the search or the build began");
}
/** A player with the pipe machine's build begun. */
async function build(f) {
  await object(f, PIPE_MACHINE, PIPE_MACHINE_TILE);
  for (let i = 0; i < 40 && !f.animations.length; i++) {
    const box = h.shown(f);
    if (!box) h.tick(f);
    else if (box.who === "menu") await h.choose(f, "Yes");
    else await h.continueLine(f);
  }
  await untilAnimation(f);
}
/** The last pipe pressed home. */
async function lockPipes(f) {
  await object(f, PIPE_MACHINE, PIPE_MACHINE_TILE);
  for (let i = 0; i < 15 && f.player.getInterfaceId() !== PIPE_PUZZLE; i++) h.tick(f);
  const state = f.player.getAttribute(PIPE_STATE);
  state.pieces.forEach((piece, i) => { piece.placed = i !== 4; });
  Object.assign(state.pieces[4], { x: 246, y: 155, rotation: 0 });
  for (const child of [12, 17]) {
    await f.connection.dispatch([{ type: "widget_action", widgetId: (PIPE_PUZZLE << 16) | child, groupId: PIPE_PUZZLE, childId: child, buttonNum: 1, opId: 1, slot: -1, itemId: -1 }]);
    h.tick(f);
  }
  assert.equal(state.done, true);
}

/** `had`: what the timer gives, by the player's state. The result lands within `ticks` of the start. */
const TIMERS = {
  "a plant's search": { stage: 4, ticks: 5, options: { at: [2656, 3225, 0] },
    start: async (f) => { await object(f, PLANT, PLANT_TILE); await untilAnimation(f); },
    had: (f) => [count(f, ITEM.TROUSERS), said(f).includes(BECKON)], before: [0, false], after: [1, true] },
  "a crate's search": { stage: 8, ticks: 8, options: { at: [2648, 3221, 0] },
    start: async (f) => { await object(f, PIPE_CRATE, PIPE_CRATE_TILE); await untilAnimation(f); },
    had: (f) => [count(f, ITEM.PIPE), said(f).includes(FOUND)], before: [0, false], after: [1, true] },
  "a machine's build": { stage: 8, ticks: 4, options: { at: [2651, 3220, 2], items: [...PIPE_PARTS, ITEM.HAMMER, ITEM.SAW] }, start: build,
    had: (f) => [count(f, ITEM.PIPE), f.player.getAttribute(PIPES_DONE) ?? 0], before: [4, 0], after: [0, 1] },
  "a puzzle's last move": { stage: 8, ticks: 4, options: { at: [2651, 3220, 2], attributes: { [PIPES_DONE]: 1 } }, start: lockPipes,
    had: (f) => f.player.getAttribute(PIPES_DONE), before: 1, after: 2 },
  // 0.2: one in four gives the boots, and no pet is rolled.
  "the pickpocket for the boots": { stage: 4, ticks: 1, random: 0.2, claim: "no boots", options: { attributes: { "quest.tower_of_life.flags": NO_FINGERS_ASKED } },
    start: async (f) => {
      const npc = h.spawn(f, NPC.NO_FINGERS, [YARD[0] + 1, YARD[1], 0]);
      for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
      await f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: 3 }]);
      for (let i = 0; i < 10 && !said(f).some((text) => text.startsWith("You attempt")); i++) h.tick(f);
    },
    had: (f) => [count(f, ITEM.BOOTS), said(f).some((text) => /boots!/.test(text)), said(f).includes(BECKON)], before: [0, false, false], after: [1, true, true] },
  "the trapdoor's opening": { stage: 17, ticks: 1, options: { at: [2648, 3213, 0] },
    start: async (f) => { await object(f, TRAPDOOR, TRAPDOOR_TILE); await untilAnimation(f); },
    had: (f) => f.view.varbits[TRAPDOOR_OPEN_VARBIT] ?? 0, before: 0, after: 1 },
  "the climb down": { stage: 17, ticks: 1, options: { at: [2648, 3213, 0], attributes: { "quest.tower_of_life.flags": TRAPDOOR_IS_OPEN } },
    start: async (f) => { f.player.getPacketSender().sendVarbit(TRAPDOOR_OPEN_VARBIT, 1); await object(f, TRAPDOOR, TRAPDOOR_TILE); await untilAnimation(f); },
    had: (f) => tileOf(f)[1] > UNDERGROUND, before: false, after: true },
};

for (const [name, timer] of Object.entries(TIMERS)) {
  const begun = async (t) => {
    const f = actor(t, timer.stage, timer.options);
    await timer.start(f);
    return f;
  };
  test(`${name}: ${timer.claim ?? "nothing given, spent or moved on"} for a player who died or left on any tick before it`, async (t) => {
    t.mock.method(Math, "random", () => timer.random ?? 0);
    for (const [way, leave] of Object.entries(WAYS_OUT)) {
      for (let tick = 0; ; tick++) {
        const f = await begun(t);
        // The result may be in already: `start` ends within a tick or two of the click's own.
        for (let i = 0; i < tick; i++) h.tick(f);
        const now = timer.had(f);
        try { assert.deepEqual(now, timer.before); } catch { assert.ok(tick > 0 || timer.ticks === 1); break; }
        assert.ok(tick <= timer.ticks, `${name} never came`);
        leave(f);
        if (way === "logout") for (let i = 0; i < SETTLE; i++) h.core.TaskManager.process();
        else h.ticks(f, SETTLE);
        const label = `${name}, ${way} at +${tick}`;
        // A death may take the pack; what matters is that nothing more came of the timer.
        if (way === "death") assert.notDeepEqual(timer.had(f), timer.after, label);
        else assert.deepEqual(timer.had(f), timer.before, label);
        // A death that loses items ends in Death's office.
        if (way !== "logout" && !(way === "death" && timer.options.items)) await assertFree(f, label);
        done(f);
      }
    }
  });

  test(`${name}: a step, Escape, the run orb, an emote and a side tab leave it to end as it does, walking off does not`, async (t) => {
    t.mock.method(Math, "random", () => timer.random ?? 0);
    for (const click of Object.keys(CLICKS)) {
      const f = await begun(t);
      await f.connection.dispatch([CLICKS[click](f)]);
      h.ticks(f, SETTLE);
      assert.deepEqual(timer.had(f), timer.after, click);
    }
    if (timer.ticks < 2) return;
    const near = await begun(t);
    const [x, y, z] = tileOf(near);
    near.player.setLocation(new h.core.Location(x, y + 1, z));
    h.ticks(near, SETTLE);
    assert.deepEqual(timer.had(near), timer.after, "a step away");
    const off = await begun(t);
    off.player.setLocation(new h.core.Location(x, y + 5, z));
    h.ticks(off, SETTLE);
    assert.deepEqual(timer.had(off), timer.before, "walked off");
  });
}

test("a puzzle solved by a player who left works at the next Fix", async (t) => {
  const f = actor(t, 8, TIMERS["a puzzle's last move"].options);
  await lockPipes(f);
  WAYS_OUT.move(f);
  h.ticks(f, SETTLE);
  f.player.moveTo(new h.core.Location(2651, 3220, 2));
  h.ticks(f, 2);
  await object(f, PIPE_MACHINE, PIPE_MACHINE_TILE);
  h.ticks(f, 10);
  assert.equal(f.player.getAttribute(PIPES_DONE), 2);
});

// ------------------------------------------------------------------ the machines' puzzles

/** Each puzzle one press from solved: `ready` sets its state so, `press` is that press, `ticks` the wait until it works. */
const PUZZLES = {
  pressure: { group: 510, object: 21873, tile: [2648, 3222], at: [2649, 3221, 1], ticks: 3, press: 135,
    ready: (state) => Object.assign(state, { levels: [5, 5, 5, 4], plugged: [true, true, true, true], levers: [0, 1] }) },
  pipe: { group: PIPE_PUZZLE, object: PIPE_MACHINE, tile: PIPE_MACHINE_TILE, at: [2651, 3220, 2], ticks: 4, press: 17,
    ready: (state) => {
      state.pieces.forEach((piece, i) => { piece.placed = i !== 4; });
      Object.assign(state.pieces[4], { x: 246, y: 155, rotation: 0 });
      state.active = 4;
    } },
  cage: { group: 509, object: 21941, tile: [2648, 3217], at: TOP_FLOOR, ticks: 5, press: 32,
    ready: (state) => {
      state.solved = state.solved.map((side, i) => side.map((_, b) => i !== 1 || b !== 0));
      Object.assign(state, { side: 1, direction: "v", size: 2 });
    } },
};
const progress = (f, machine) => f.player.getAttribute(`quest.tower_of_life.${machine}`);
const pressed = ({ group, press }) => ({ type: "widget_action", widgetId: (group << 16) | press, groupId: group, childId: press, buttonNum: 1, opId: 1, slot: -1, itemId: -1 });
/** A player with the puzzle up, one press from solved. `f.sent()`: how much its interface has been sent. */
async function atPuzzle(t, machine) {
  const puzzle = PUZZLES[machine];
  const f = actor(t, 8, { at: puzzle.at, attributes: { [`quest.tower_of_life.${machine}`]: 1 } });
  let sent = 0;
  const sender = f.player.getPacketSender();
  for (const name of ["sendInterfaceDisplayState", "sendInterfaceRawModel", "sendInterfacePosition"]) {
    const original = sender[name].bind(sender);
    sender[name] = (uid, ...args) => { if (uid >> 16 === puzzle.group) sent++; return original(uid, ...args); };
  }
  f.sent = () => sent;
  await object(f, puzzle.object, puzzle.tile);
  for (let i = 0; i < 15 && f.player.getInterfaceId() !== puzzle.group; i++) h.tick(f);
  assert.equal(f.player.getInterfaceId(), puzzle.group);
  f.state = f.player.getAttribute(`tower-of-life:${machine}-puzzle`);
  puzzle.ready(f.state);
  return f;
}
const walkOff = (f) => { const [x, y, z] = tileOf(f); f.player.setLocation(new h.core.Location(x, y + 5, z)); };
const LEAVING = { death: WAYS_OUT.death, teleport: WAYS_OUT.teleport, tablet: WAYS_OUT.tablet, move: WAYS_OUT.move, "walking off": walkOff };

for (const [machine, puzzle] of Object.entries(PUZZLES)) {
  test(`the ${machine} puzzle: a press from elsewhere does nothing, and it closes with the player`, async (t) => {
    for (const [way, leave] of Object.entries(LEAVING)) {
      const label = `${machine}, ${way}`;
      const f = await atPuzzle(t, machine);
      const state = JSON.stringify(f.state);
      leave(f);
      await f.connection.dispatch([pressed(puzzle)]);
      h.ticks(f, SETTLE);
      assert.equal(JSON.stringify(f.state), state, label);
      assert.equal(progress(f, machine), 1, label);
      assert.equal(f.player.getInterfaceId(), -1, label);
      if (way !== "walking off") await assertFree(f, label);
      done(f);
    }
  });

  test(`the ${machine} puzzle: after its last move it closes with the player on any tick and is sent nothing more`, async (t) => {
    for (const [way, leave] of Object.entries(LEAVING)) {
      for (let tick = 0; tick < puzzle.ticks - 1; tick++) {
        const label = `${machine}, ${way} at +${tick}`;
        const f = await atPuzzle(t, machine);
        await f.connection.dispatch([pressed(puzzle)]);
        h.ticks(f, 1 + tick);
        assert.equal(f.state.done, true, label);
        leave(f);
        const sent = f.sent();
        h.ticks(f, SETTLE);
        assert.equal(f.sent(), sent, label);
        assert.equal(progress(f, machine), 1, label);
        assert.equal(f.player.getInterfaceId(), -1, label);
        assert.equal(h.shown(f), null, label);
        done(f);
      }
    }
  });

  test(`the ${machine} puzzle: Escape, a step, the run orb, an emote and a side tab`, async (t) => {
    for (const [click, packet] of Object.entries(CLICKS)) {
      // Before the last move: up as it was, or shut and deaf to a press.
      const f = await atPuzzle(t, machine);
      await f.connection.dispatch([packet(f)]);
      h.tick(f);
      const up = f.player.getInterfaceId() === puzzle.group;
      await f.connection.dispatch([pressed(puzzle)]);
      h.ticks(f, SETTLE);
      assert.equal(progress(f, machine), up ? 2 : 1, click);
      done(f);
      // After it: the machine works all the same, shut or not.
      const last = await atPuzzle(t, machine);
      await last.connection.dispatch([pressed(puzzle)]);
      await last.connection.dispatch([packet(last)]);
      h.ticks(last, SETTLE);
      assert.equal(progress(last, machine), 2, `${click} after the last move`);
      assert.equal(last.player.getInterfaceId(), -1, click);
      done(last);
    }
  });
}

// ------------------------------------------------------------------ the mind puzzle

const MAGIC = ["With the aid of 5 fire runes.", "With the help of the magical dragonstones!", "Runecraft, enchant jewellery, perform alchemy.", "Turn them into bananas or peaches!"];

test("the mind puzzle's overlay and camera go with the player, however they go and at every question", async (t) => {
  for (const [way, leave] of Object.entries(WAYS_OUT)) {
    if (way === "logout") continue;
    for (let answered = 0; answered <= MAGIC.length; answered++) {
      const label = `${way} after ${answered} answers`;
      const f = actor(t, 12, { at: TOP_FLOOR });
      await h.talk(f, h.spawn(f, NPC.CAGED, [2649, 3219, 3]));
      const queue = MAGIC.slice(0, answered);
      for (let i = 0; i < 100; i++) {
        const box = h.shown(f);
        if (box?.who === "menu" && !queue.length) break;
        if (box?.who === "menu") await h.choose(f, queue.shift());
        else if (box) await h.continueLine(f);
        else h.tick(f);
      }
      assert.deepEqual([f.view.overlay, f.view.camera, h.shown(f)?.who], [true, true, "menu"], label);
      leave(f);
      h.ticks(f, SETTLE);
      assert.equal(h.stage(f), 14, label);
      await assertFree(f, label);
      done(f);
    }
  }
});

test("the mind puzzle's overlay and camera go with a step, Escape, the run orb, an emote and a side tab", async (t) => {
  for (const click of Object.keys(CLICKS)) {
    const f = actor(t, 12, { at: TOP_FLOOR });
    await h.talk(f, h.spawn(f, NPC.CAGED, [2649, 3219, 3]));
    for (let i = 0; i < 100 && !f.view.overlay; i++) h.shown(f) ? await h.continueLine(f) : h.tick(f);
    await h.dispatch(f, CLICKS[click](f));
    h.ticks(f, 3);
    assert.deepEqual([f.view.overlay, f.view.camera, h.shown(f)], [false, false, null], click);
  }
});

// ------------------------------------------------------------------ a full pack

const FULL = 28;
const packed = (...items) => [...items, ...Array(FULL - items.length).fill(ITEM.LOGS)];
const near = (f, id) => h.talk(f, h.spawn(f, id, [YARD[0] + 1, YARD[1], 0]));
/** Plays the talk out; the words of its boxes. */
async function playOut(f, picks = [], at = {}) {
  const queue = [...picks], words = [];
  for (let i = 0, idle = 0; i < 200 && idle < 8; i++) {
    const box = h.shown(f);
    if (!box) { idle++; h.tick(f); continue; }
    idle = 0;
    if (box.who === "menu") { await h.choose(f, queue.shift()); continue; }
    words.push(box.text);
    at[box.text]?.();
    await h.continueLine(f);
  }
  return words;
}

test("a crate finds nothing for a full pack, also one that holds the same item", async (t) => {
  for (const items of [packed(), packed(ITEM.PIPE)]) {
    const f = actor(t, 8, { at: [2648, 3221, 0], items });
    const had = count(f, ITEM.PIPE);
    await object(f, PIPE_CRATE, PIPE_CRATE_TILE);
    h.ticks(f, SETTLE);
    assert.equal(count(f, ITEM.PIPE), had);
    assert.deepEqual(said(f).filter((text) => /space|hold all|found/i.test(text)), [NO_SPACE]);
    assert.equal(f.animations.some(({ id }) => id === YES_ANIMATION), false);
  }
});

test("a full pack that holds rivets takes more of them, and one without takes none", async (t) => {
  for (const [items, found] of [[packed(ITEM.RIVETS), 2], [packed(), 0]]) {
    const f = actor(t, 8, { at: [2654, 3219, 0], items });
    await object(f, RIVET_CRATE, RIVET_CRATE_TILE);
    h.ticks(f, SETTLE);
    assert.equal(count(f, ITEM.RIVETS), found);
    assert.deepEqual([said(f).includes(FOUND), said(f).includes(NO_SPACE)], [found > 0, found === 0]);
  }
});

test("a plant's trousers wait for a full pack to have room", async (t) => {
  t.mock.method(Math, "random", () => 0);
  const f = actor(t, 4, { at: [2656, 3225, 0], items: packed() });
  await object(f, PLANT, PLANT_TILE);
  h.ticks(f, SETTLE);
  assert.equal(count(f, ITEM.TROUSERS), 0);
  assert.equal(h.shown(f), null);
  assert.ok(said(f).includes(NO_SPACE));
  assert.equal(said(f).includes(BECKON), false);
});

test("'The Guns' takes the beer for the shirt on a full pack, and gives none for a beer that is gone", async (t) => {
  const swap = actor(t, 4, { items: packed(ITEM.BEER) });
  await near(swap, NPC.GUNS);
  await playOut(swap);
  assert.deepEqual([count(swap, ITEM.SHIRT), count(swap, ITEM.BEER), said(swap).includes(NO_SPACE), said(swap).includes(BECKON)], [1, 0, false, true]);

  // The beer gone, noted or in the bank by the last word: no shirt.
  const LAST = "Well, today's your lucky day!";
  const gone = (f) => f.player.getInventory().deleteNumber(ITEM.BEER, 1);
  const LOSSES = {
    dropped: gone,
    noted: (f) => { gone(f); f.player.getInventory().adds(ITEM.NOTED_BEER, 1); },
    banked: (f) => { gone(f); f.player.getBank(0).add(new h.core.Item(ITEM.BEER, 1), false); },
  };
  for (const [name, lose] of Object.entries(LOSSES)) {
    const f = actor(t, 4, { items: [ITEM.BEER] });
    await near(f, NPC.GUNS);
    assert.ok((await playOut(f, [], { [LAST]: () => lose(f) })).includes(LAST));
    assert.deepEqual([count(f, ITEM.SHIRT), said(f).includes(BECKON)], [0, false], name);
  }
});

test("a noted or banked beer is no beer to 'The Guns'", async (t) => {
  const without = actor(t, 4);
  await near(without, NPC.GUNS);
  const noBeer = await playOut(without);
  for (const [amount, items] of [[1, []], [2, []], [1, packed().slice(1)], [2, packed().slice(1)]]) {
    const f = actor(t, 4, { items });
    f.player.getInventory().add(new h.core.Item(ITEM.NOTED_BEER, amount), false);
    await near(f, NPC.GUNS);
    assert.deepEqual(await playOut(f), noBeer);
    assert.deepEqual([count(f, ITEM.SHIRT), count(f, ITEM.NOTED_BEER), said(f).includes(BECKON)], [0, amount, false]);
  }
  const banked = actor(t, 4);
  banked.player.getBank(0).add(new h.core.Item(ITEM.BEER, 1), false);
  await near(banked, NPC.GUNS);
  assert.deepEqual(await playOut(banked), noBeer);
  assert.equal(count(banked, ITEM.SHIRT), 0);
});

test("a build whose material or tool is dropped, banked or noted during its four ticks spends nothing", async (t) => {
  const LOST = { "a pipe": [ITEM.PIPE], "the hammer": [ITEM.HAMMER, ITEM.NOTED_HAMMER], "the saw": [ITEM.SAW, ITEM.NOTED_SAW] };
  for (const [name, [id, noted]] of Object.entries(LOST)) {
    const f = actor(t, 8, TIMERS["a machine's build"].options);
    await build(f);
    f.player.getInventory().deleteNumber(id, 1);
    if (noted) f.player.getInventory().adds(noted, 1);
    const left = count(f, ITEM.PIPE);
    h.ticks(f, SETTLE);
    assert.deepEqual([f.player.getAttribute(PIPES_DONE) ?? 0, count(f, ITEM.PIPE), count(f, ITEM.RIVETS)], [0, left, 6], name);
    assert.match(h.shown(f)?.text ?? "", /^You need .* to fix the machine\.$/, name);
  }
});

test("'Black-eye' says no more of a hat a full pack has no room for, in the quest and after it", async (t) => {
  for (const stage of [4, 18]) {
    const answers = ["Three", "Torn curtains", "10 clay pieces"];
    const f = actor(t, stage, { items: packed() });
    await near(f, NPC.BLACK_EYE);
    const words = await playOut(f, answers);
    assert.equal(count(f, ITEM.HARD_HAT), 0);
    assert.ok(words.includes("Greener pastures?"), `stage ${stage}`);
    assert.equal(words.some((text) => text.includes("blood on this helmet")), false, `stage ${stage}`);
    assert.ok(said(f).includes(NO_SPACE));
    assert.equal(said(f).includes(BECKON), false);
    const roomy = actor(t, stage);
    await near(roomy, NPC.BLACK_EYE);
    assert.ok((await playOut(roomy, answers)).some((text) => text.includes("blood on this helmet")));
    assert.equal(count(roomy, ITEM.HARD_HAT), 1);
  }
});
