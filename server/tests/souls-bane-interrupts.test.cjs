// Run after `yarn build`: node --test tests/souls-bane-interrupts.test.cjs
//
// Every scene and timed step of A Soul's Bane, broken off on its ticks by a real death, a teleport by spell and by tablet, a
// move, a logout (also while dying or teleporting), the clicks a player can make and another box: afterwards nothing holds the
// player, nothing of the scene is on their screen, no stage was given away, and nothing pulls them back. Real packets, maps and plugins.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const {
  h, setup, LUMBRIDGE, RIFT, OWED, LOC, RACK, OTHER_TEXT, AWAY, CLICKS, OTHER_BOXES, OTHER_CONTINUES, WINDOWS, forcedMove, at, near, inside, source, varbit, mounted, visitor, standing,
  send, climbDown, click, queueSwing, tick, watchTick, watch, assertFree, equipped, box, logout, queuedLogout, each,
} = require("./helpers/souls-bane-scenes.cjs");

before(setup);
after(h.teardown);

const free = (f) => !f.player.getMovementQueue().isMovementBlocked() && !h.shown(f) && !f.player.isWalkOnly();
const asked = (f) => h.shown(f)?.who === "menu";
const slay = (npc) => npc.setHitpoints(0);
const owes = (f) => f.player.getAttribute(OWED) === true;
const atRift = (f) => near(f, RIFT) && !inside(f);

const entered = async (f) => {
  await climbDown(f);
  await watch(f, () => free(f));
};
const through = (loc) => async (f) => {
  await entered(f);
  await click(f, loc);
  await watch(f, () => f.player.getMovementQueue().isMovementBlocked());
};
/** Overcomes a room of beasts killed in rounds, up to the last blow. */
const overcome = (rounds) => async (f) => {
  await entered(f);
  for (const ids of rounds) {
    for (const id of ids) for (const npc of standing(f, id)) slay(npc);
    tick(f, 1);
  }
};
const five = (ids) => Array.from({ length: 5 }, () => ids);

/**
 * Step -> { stage: where it starts, done: where it leads, start: to its first tick, ticks: how long it runs when each line is
 * continued, owed: the memory still to see }. Sweeps take every `every`th tick.
 */
const STEPS = {
  "the first climb and the voice of anger": { stage: 1, done: 2, options: { rope: true }, start: (f) => climbDown(f, 1), every: 2 },
  "a later climb": { stage: 2, done: 2, start: (f) => climbDown(f, 1) },
  "the rack": { stage: 2, done: 2, start: async (f) => { await entered(f); await click(f, LOC.RACK); await watch(f, () => f.player.getMovementQueue().isMovementBlocked()); } },
  "the rage let go, and Tolna leaving": { stage: 2, done: 3, start: async (f) => { await entered(f); enrage(f); }, every: 4 },
  "the way into the room of fear": { stage: 3, done: 4, start: through(LOC.TUNNEL), every: 4 },
  "a look into a dark hole": { stage: 4, done: 4, start: async (f) => through(LOC.HOLE + ((await holeOf(f)) + 1) % 6)(f) },
  "a look into the reaper's hole": { stage: 4, done: 4, start: async (f) => { await entered(f); await click(f, LOC.HOLE + varbit(f, 2012)); await watch(f, () => f.player.getMovementQueue().isMovementBlocked()); } },
  "Tolna's fall": { stage: 5, done: 5, options: { owed: true }, start: through(LOC.LIT_HOLE), every: 2 },
  "the way into the room of confusion": { stage: 5, done: 6, start: through(LOC.LIT_HOLE), every: 4 },
  "a door that leads nowhere": { stage: 6, done: 6, start: through(LOC.FIRST_DOOR) },
  "the last beast, and Tolna's mind": { stage: 6, done: 7, start: overcome(five([1067])), every: 2 },
  "the way into the room of hopelessness": { stage: 7, done: 8, start: through(LOC.LAST_DOOR), every: 4 },
  "the bridge of hope": { stage: 8, done: 9, start: overcome([[1072], [1073], [1074]]) },
  "Brana and the heads": { stage: 9, done: 10, start: through(LOC.BRIDGE_EXIT), every: 4 },
  "Tolna's return": { stage: 10, done: 11, start: async (f) => {
    await entered(f);
    f.player.moveTo(f.player.getPrivateArea().sourceTile(2976, 5212, 0));
    for (const id of [1076, 1077, 1075]) for (const npc of standing(f, id)) slay(npc);
  } },
};

/** The hole holding nothing is only known in the room; it is found out by a second look at the same draw. */
async function holeOf(f) {
  await entered(f);
  const hole = varbit(f, 2012);
  f.player.moveTo(new h.core.Location(...RIFT, 0));
  tick(f, 2);
  const random = h.core.Misc.getRandom;
  h.core.Misc.getRandom = (max) => (max === 5 ? hole : random.call(h.core.Misc, max));
  f.t.after(() => { h.core.Misc.getRandom = random; });
  return hole;
}

function enrage(f) {
  const unicorn = standing(f, 1061)[0];
  f.player.getEquipment().setItem(h.core.Equipment.WEAPON_SLOT, new h.core.Item(RACK.SWORD, 1));
  for (let i = 0; i < 60 && varbit(f, 2036) < 1500; i++) {
    queueSwing(f, unicorn);
  }
}

/** The step's length in ticks when nothing breaks it off. */
async function lengthOf(step) {
  let length = 0;
  await each(async (t) => {
    const f = visitor(t, step.stage, step.options);
    await step.start(f);
    for (let quiet = 0; length < 400 && quiet < 4 && !asked(f); length++) {
      await watchTick(f);
      quiet = free(f) && h.stage(f) === step.done ? quiet + 1 : 0;
    }
    assert.equal(h.stage(f), step.done);
    assertFree(f, "played to its end");
  });
  return length - 4;
}

/** Plays the step to a tick, for a player ready for every click. */
async function reach(t, step, ticks) {
  const f = visitor(t, step.stage, step.options);
  equipped(f);
  await step.start(f);
  for (let i = 0; i < ticks; i++) await watchTick(f);
  return f;
}

const noRackWeapon = (f) => {
  const { player } = f;
  const worn = player.getEquipment().getItems().map((item) => item?.getId());
  const floor = h.core.ItemOnGroundManager.ownedBy(player.getUsername()).map((item) => item.getItem().getId());
  const carried = player.getInventory().getItems().map((item) => item?.getId());
  assert.deepEqual([...worn, ...floor, ...carried].filter((id) => Object.values(RACK).includes(id)), [], "a rack weapon is out of the rift");
};

/** Every way out on every tick takes half an hour: SOULS_BANE_EVERY_TICK=1. Otherwise they share the ticks out between them. */
const FULL = process.env.SOULS_BANE_EVERY_TICK === "1";
const lengths = new Map();
/** Breaks a step off in each of `ways` ({ name: how }), on ticks spread over its whole length. `shared`: one way a tick, in turn. */
async function sweep(name, ways, play, shared = false) {
  const step = STEPS[name], every = FULL ? 1 : step.every ?? 1, entries = Object.entries(ways);
  if (!lengths.has(name)) lengths.set(name, await lengthOf(step));
  for (const [index, [way, act]] of entries.entries()) {
    const stride = shared && !FULL ? Math.max(every, entries.length) : every;
    for (let ticks = index % stride; ticks <= lengths.get(name); ticks += stride) await each((t) => play(t, step, ticks, way, act));
  }
}

const LOGOUTS = { "a logout": null, "a logout while dying": AWAY["a death"], "a logout while teleporting": AWAY["a teleport spell"] };
/** Each other box in the scene's box's place, and as the scene's box closes. */
const BOXES = Object.fromEntries(Object.entries(OTHER_BOXES).flatMap(([name, open]) => [[name, [open, false]], [`${name} as the line closes`, [open, true]]]));

for (const name of Object.keys(STEPS)) {
  test(`${name}: a death, a teleport and a move leave nothing of it behind`, async () => {
    await sweep(name, AWAY, async (t, step, ticks, exit, leave) => {
      const f = await reach(t, step, ticks), what = `${exit} on tick ${ticks}`, was = h.stage(f);
      await leave(f);
      const casting = f.player.isTeleportingReturn();
      for (let i = 0; i < 12; i++) await watchTick(f);
      if (exit.startsWith("a teleport") && !casting && !near(f, LUMBRIDGE)) { // refused: the scene has the player, and goes on
        await watch(f, () => free(f) || asked(f), 300);
        tick(f, 4);
        assertFree(f, `${what}, refused`);
        assert.ok(h.stage(f) <= step.done, what);
        return;
      }
      assert.ok(near(f, LUMBRIDGE), `${what}: at ${at(f)}`);
      const stage = h.stage(f);
      assert.ok(stage >= was && stage <= Math.max(was, step.done), `${what}: stage ${stage}`);
      tick(f, 25);
      assert.ok(near(f, LUMBRIDGE) && !inside(f), `${what}: pulled back to ${at(f)}`);
      assert.equal(h.stage(f), stage, `${what}: a stage after they had left`);
      assert.equal(h.shown(f), null, `${what}: ${h.shown(f)?.text}`);
      assertFree(f, what);
      noRackWeapon(f);
    });
  });

  test(`${name}: a logout, also while dying or teleporting, saves the player outside`, async () => {
    await sweep(name, LOGOUTS, async (t, step, ticks, exit, first) => {
      const f = await reach(t, step, ticks), what = `${exit} on tick ${ticks}`;
      if (first) {
        await first(f);
        queuedLogout(f);
      } else logout(f);
      const saved = at(f), stage = h.stage(f);
      assert.ok(near(f, RIFT) || near(f, LUMBRIDGE), `${what}: saved at ${saved}`);
      if (exit === "a logout while dying") assert.ok(near(f, LUMBRIDGE), `${what}: saved at ${saved}`);
      tick(f, 25);
      assert.deepEqual(at(f), saved, what);
      assert.equal(h.stage(f), stage, what);
      noRackWeapon(f);
      h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
      assert.deepEqual(at(f), saved, `${what}: back in`);
    }, true);
  });

  test(`${name}: every click ends in the room or at the rift, with the player free`, async () => {
    await sweep(name, CLICKS, async (t, step, ticks, exit, act) => {
      const f = await reach(t, step, ticks), what = `${exit} on tick ${ticks}`;
      await act(f);
      for (let i = 0, quiet = 0; i < 300 && quiet < 6; i++) {
        await watchTick(f);
        if (h.shown(f)?.who === "menu") break;
        quiet = free(f) ? quiet + 1 : 0;
      }
      if (h.shown(f)?.who === "menu") await h.choose(f, "None");
      tick(f, 4);
      assertFree(f, what);
      assert.ok(inside(f) || atRift(f), `${what}: at ${at(f)}`);
      assert.ok(h.stage(f) <= step.done, `${what}: stage ${h.stage(f)}`);
      if (!inside(f)) noRackWeapon(f);
    }, true);
  });

  test(`${name}: another box that takes the scene's place, or opens as it closes, stays, and the scene is over`, async () => {
    await sweep(name, BOXES, async (t, step, ticks, other, [open, closed]) => {
      const f = await reach(t, step, ticks);
      if (!h.shown(f) || h.shown(f).who === "menu") return;
      const what = `${other} on tick ${ticks}`;
      if (closed) f.player.getPacketSender().sendInterfaceRemoval();
      const serial = f.player.getTeleportSerial();
      open(f);
      const [group, owner] = box(f), from = f.trace.length, stage = h.stage(f);
      tick(f, 25);
      // A scene that ends by moving them closes a menu with the move (dialogue-click-close.md); every other box stays.
      const gone = other.startsWith("a menu") && f.player.getTeleportSerial() !== serial;
      assert.deepEqual(box(f), gone ? [-1, undefined] : [group, owner], `${what}: ${gone ? "the menu outlived the move" : "the box went"}`);
      const later = f.trace.slice(from).map(([, words]) => words).filter((words) => /^"|^head|^jingle|^camera/.test(words) && !words.includes(OTHER_TEXT));
      assert.deepEqual(later, [], `${what}: the scene went on`);
      assert.equal(h.stage(f), stage, what);
      f.player.getPacketSender().sendInterfaceRemoval();
      tick(f, 4);
      assertFree(f, what);
    }, true);
  });
}

test("a chat already open as a scene starts is not taken for the scene's own", async () => {
  for (const [other, open] of Object.entries(OTHER_BOXES)) await each(async (t) => {
    const f = visitor(t, 10);
    await entered(f);
    for (const id of [1076, 1077]) for (const npc of standing(f, id)) slay(npc);
    tick(f, 2);
    open(f);
    const was = box(f);
    for (const npc of standing(f, 1075)) slay(npc);
    tick(f, 10);
    assert.deepEqual(box(f), was, `${other}: stays through Tolna's return`);
    assert.equal(h.stage(f), 11);
  });
  // A level-up's box open as the last beast falls: the line comes in its place, as live opens one over the other.
  await each(async (t) => {
    const f = visitor(t, 6);
    await entered(f);
    OTHER_BOXES["a lone message box"](f);
    for (let round = 0; round < 5; round++) {
      for (const npc of standing(f, 1067)) slay(npc);
      tick(f, 1);
    }
    tick(f, 5);
    assert.match(h.shown(f).text, /^Aha!/);
    await watch(f, () => free(f) && !owes(f), 120);
    tick(f, 4);
    assertFree(f, "after the memory");
  });
});

test("the rack's and the way out's questions answer nobody who has left", async () => {
  for (const [exit, leave] of Object.entries(AWAY)) for (const [question, ask, answer] of [
    ["the rack", LOC.RACK, "The Sword"], ["the way out", LOC.WAY_UP, "Yes, I don't mind starting this room again."],
  ]) await each(async (t) => {
    const f = visitor(t, 2), what = `${question} after ${exit}`;
    equipped(f);
    await entered(f);
    await click(f, ask);
    await watch(f, () => h.shown(f)?.who === "menu");
    const options = h.shown(f).text.split("|");
    await leave(f);
    await send(f, { type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: options.indexOf(answer) + 1 });
    noRackWeapon(f);
    tick(f, 12);
    assert.ok(near(f, LUMBRIDGE), `${what}: at ${at(f)}`);
    await send(f, { type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: options.indexOf(answer) + 1 });
    tick(f, 6);
    assert.ok(near(f, LUMBRIDGE), `${what}: at ${at(f)}`);
    noRackWeapon(f);
    assertFree(f, what);
  });
});

test("a rack weapon dropped on the floor of the room goes back to the rack, and never up the rope", async () => {
  const { ItemOnGroundManager, Item } = h.core;
  const floor = (f) => ItemOnGroundManager.ownedBy(f.player.getUsername()).map((item) => item.getItem().getId());
  const drop = async (f, id) => {
    const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);
    await send(f, { type: "inventory_action", itemId: id, slot, widgetId: 3214, option: "Drop" });
    tick(f, 2);
  };
  const armed = async (t) => {
    const f = visitor(t, 2);
    await entered(f);
    await click(f, LOC.RACK);
    await watch(f, () => h.shown(f)?.who === "menu");
    await h.choose(f, "The Sword");
    assert.equal(f.player.getInventory().getAmount(RACK.SWORD), 1);
    await drop(f, RACK.SWORD);
    assert.deepEqual(floor(f), [RACK.SWORD], "it can be dropped");
    return f;
  };
  await each(async (t) => {
    const f = await armed(t);
    await click(f, LOC.RACK);
    await watch(f, () => h.shown(f)?.who === "menu");
    assert.deepEqual(floor(f), []);
    await h.choose(f, "The Mace");
    assert.equal(f.player.getInventory().getAmount(RACK.MACE), 1);
  });
  for (const leave of [AWAY["a move"], AWAY["a death"], (f) => logout(f)]) await each(async (t) => {
    const f = await armed(t);
    await leave(f);
    tick(f, 12);
    noRackWeapon(f);
  });
  // Dropped as the scene already has the player: their own things on the floor come along, the rack's do not.
  await each(async (t) => {
    const f = visitor(t, 2);
    await entered(f);
    f.player.getInventory().add(new Item(RACK.SWORD, 1), false);
    enrage(f);
    tick(f, 2);
    f.player.getInventory().add(new Item(RACK.MACE, 1), false);
    await drop(f, RACK.MACE);
    f.player.moveTo(new h.core.Location(...LUMBRIDGE, 0));
    tick(f, 4);
    noRackWeapon(f);
  });
});

test("a full pack gets no rack weapon and no second one", () => each(async (scope) => {
  const f = visitor(scope, 2);
  await entered(f);
  f.player.getInventory().add(new h.core.Item(h.core.ItemIdentifiers.BONES, 1), false);
  while (!f.player.getInventory().isFull()) f.player.getInventory().add(new h.core.Item(h.core.ItemIdentifiers.BONES, 1), false);
  await click(f, LOC.RACK);
  await watch(f, () => h.shown(f)?.who === "menu");
  await h.choose(f, "The Sword");
  assert.equal(f.player.getInventory().getAmount(RACK.SWORD), 0);
  assert.equal(varbit(f, 2029), 0);
  assert.ok(f.messages.some(({ text }) => text === "You don't have enough inventory space."));
}));

test("Tolna walks nobody who has clicked elsewhere, and their run comes back with the click", () => each(async (scope) => {
  const f = visitor(scope, 10);
  await entered(f);
  f.player.setRunning(true);
  f.player.moveTo(f.player.getPrivateArea().sourceTile(2973, 5212, 0));
  tick(f, 1);
  for (const id of [1076, 1077, 1075]) for (const npc of standing(f, id)) slay(npc);
  tick(f, 2);
  assert.equal(source(f)[0], 2975);
  await f.connection.dispatch([{ type: "move", worldX: at(f)[0] - 6, worldY: at(f)[1], modifierFlags: 0 }]);
  tick(f, 1);
  assert.equal(f.player.isWalkOnly(), false);
  tick(f, 6);
  assert.equal(source(f)[0], 2969);
}));

/** Every box of a scene: the step it is in, the ticks to it, and the words on it. */
const SCENE_BOXES = {
  "the voice's first line, timed": ["the first climb and the voice of anger", /^Why should I, Tolna/, false],
  "the voice's first line": ["the first climb and the voice of anger", /^Why should I, Tolna/, true],
  "the voice's last line": ["the first climb and the voice of anger", /^Arrghh/, true],
  "the relief after the last reaper": [null, /^Phew/, true],
};
const mayGoOn = (f) => {
  const [group] = box(f), sender = f.player.getPacketSender();
  return group >= 0 && !sender.isChatboxPauseOff((group << 16) | (group === 229 ? 4 : 5));
};

/** A player with this box of a scene on screen. */
async function atBox(t, [name, words, goesOn]) {
  const f = visitor(t, name ? STEPS[name].stage : 4, name ? STEPS[name].options : undefined);
  if (name) await STEPS[name].start(f);
  else {
    await entered(f);
    for (let kill = 0; kill < 5; kill++) {
      tick(f);
      await click(f, LOC.HOLE + varbit(f, 2012));
      await watch(f, () => standing(f, 1066).length === 1 && !f.player.getMovementQueue().isMovementBlocked());
      slay(standing(f, 1066)[0]);
      tick(f, 2);
    }
  }
  const up = () => f.trace.findLast(([, text]) => text.startsWith('"'))?.[1].replace(/^"(you: )?/, "").match(words) && mayGoOn(f) === goesOn;
  for (let i = 0; i < 80 && !up(); i++) await watchTick(f);
  assert.ok(up(), String(words));
  return f;
}

test("a continue on another box over a scene's own, on the tick it opened, is that box's: the scene is over", async () => {
  for (const [name, setting] of Object.entries(SCENE_BOXES)) for (const [other, open] of Object.entries(OTHER_BOXES)) {
    if (other === "a menu") continue; // a menu's option is picked before any plugin hears of it
    await each(async (t) => {
      const f = await atBox(t, setting), what = `${other} over ${name}`, stage = h.stage(f);
      open(f);
      const from = f.trace.length;
      await send(f, { type: "dialogue_continue", ...OTHER_CONTINUES[other] });
      assert.equal(box(f)[0], -1, `${what}: a box is up`);
      assert.equal(f.player.getDialogueManager().isActive(), false, what);
      tick(f, 12);
      const later = f.trace.slice(from).map(([, words]) => words).filter((words) => /^"|^head|^jingle|^camera|^dark|^sound/.test(words) && !words.includes(OTHER_TEXT));
      assert.deepEqual(later, [], `${what}: the scene went on`);
      assert.equal(h.stage(f), stage, what);
      assertFree(f, what);
    });
  }
});

test("a dialogue moved on some other way does not take the scene on under another box", async () => {
  for (const [name, setting] of Object.entries(SCENE_BOXES)) if (setting[2]) await each(async (t) => {
    const f = await atBox(t, setting), stage = h.stage(f);
    OTHER_BOXES["a lone message box"](f);
    const from = f.trace.length, was = box(f);
    f.player.getDialogueManager().advance();
    tick(f, 12);
    assert.deepEqual(box(f), was, name);
    assert.deepEqual(f.trace.slice(from).filter(([, words]) => /^"|^head|^jingle|^camera|^dark|^sound/.test(words)), [], name);
    assert.equal(h.stage(f), stage, name);
  });
});

test("a forced move lets go of a cut scene's player as they are, and they are put out only once it has landed", async () => {
  for (const closes of [false, true]) await each(async (t) => {
    const f = await atBox(t, SCENE_BOXES["the voice's first line"]), [x, y] = at(f), from = f.trace.length;
    forcedMove(f, [x + 1, y], 5);
    if (closes) f.player.getPacketSender().sendInterfaceRemoval();
    for (let i = 0; i < 4; i++) {
      tick(f);
      assert.deepEqual([at(f), inside(f), h.stage(f)], [[x, y], true, 1], `tick ${i}`);
      assertFree(f, `on the way, tick ${i}`);
    }
    tick(f, 3);
    assert.ok(atRift(f), `at ${at(f)}`);
    assert.equal(h.stage(f), 1);
    assert.deepEqual(f.trace.slice(from).filter(([, words]) => /^"|^jingle|^camera (at|on)|^dark/.test(words)), []);
    assertFree(f, "down");
  });
});

test("a forced move ends a look into a hole: no reaper, and the player stays in the room", () => each(async (t) => {
  const f = visitor(t, 4);
  await STEPS["a look into the reaper's hole"].start(f);
  tick(f, 4);
  const [x, y] = at(f);
  forcedMove(f, [x, y - 1], 6);
  tick(f, 12);
  assert.deepEqual([at(f), inside(f), standing(f, 1066).length, varbit(f, 2035)], [[x, y - 1], true, 0, 0]);
  assertFree(f, "in the room");
}));

test("the last head's fall sends nobody walking who is in a forced move", () => each(async (t) => {
  const f = visitor(t, 10);
  await entered(f);
  f.player.moveTo(f.player.getPrivateArea().sourceTile(2975, 5212, 0));
  tick(f);
  const [x, y] = at(f);
  for (const id of [1076, 1077]) for (const npc of standing(f, id)) slay(npc);
  tick(f, 2);
  slay(standing(f, 1075)[0]);
  forcedMove(f, [x - 1, y], 5);
  for (let i = 0; i < 4; i++) {
    tick(f);
    assert.deepEqual([at(f), f.player.isWalkOnly(), f.player.getMovementQueue().size()], [[x, y], false, 0], `tick ${i}`);
  }
  tick(f, 6);
  assert.deepEqual([at(f), h.stage(f)], [[x - 1, y], 11]);
}));

test("a forced move on the way down the rope ends the climb where it began, at every stage", async () => {
  for (const stage of [1, 2, 13]) for (let ticks = 1; ticks <= 4; ticks++) await each(async (t) => {
    const f = visitor(t, stage, { rope: true });
    await climbDown(f, ticks);
    forcedMove(f, [RIFT[0], RIFT[1] + 2], 7);
    tick(f, 6);
    assert.deepEqual([at(f), inside(f), h.stage(f)], [RIFT, false, stage], `stage ${stage}, tick ${ticks}`);
    assertFree(f, `stage ${stage}, tick ${ticks}`);
    tick(f, 3);
    assert.deepEqual(at(f), [RIFT[0], RIFT[1] + 2]);
  });
});

for (const [name, ready] of [
  ["Brana and the heads", (f) => assert.equal(standing(f, 1075, 1076, 1077).length, 3)],
  ["the way into the room of hopelessness", (f) => assert.equal(standing(f, 1072).length, 5)],
  ["the way into the room of fear", (f) => assert.equal(h.stage(f), 4)],
  ["the first climb and the voice of anger", (f) => assert.ok(mounted(f, 315))],
  ["the last beast, and Tolna's mind", (f) => assert.equal(varbit(f, 2031), 1)],
]) {
  test(`${name}: a forced move during room setup returns the player after landing`, async () => {
    for (const interrupt of [false, true]) await each(async (t) => {
      const step = STEPS[name], f = visitor(t, step.stage, step.options);
      await step.start(f);
      await watch(f, () => varbit(f, 542) === 1);
      await watch(f, () => varbit(f, 542) === 0);
      const [x, y] = at(f), stage = h.stage(f);
      if (interrupt) forcedMove(f, [x + 1, y], 5);
      tick(f, 4);
      if (interrupt) assert.deepEqual([at(f), inside(f)], [[x, y], true]);
      tick(f, 8);
      if (!interrupt) {
        assert.ok(inside(f));
        assert.equal(h.stage(f), step.done);
        ready(f);
        return;
      }
      assert.ok(atRift(f), `stage ${h.stage(f)}, heads ${standing(f, 1075, 1076, 1077).length}, creatures ${standing(f, 1072).length}`);
      assert.equal(h.stage(f), stage);
      assertFree(f, name);
    });
  });
}

for (const name of ["the rage let go, and Tolna leaving", "the bridge of hope"]) {
  test(`${name}: a forced move before the room changes returns the player after landing`, () => each(async (t) => {
    const step = STEPS[name], f = visitor(t, step.stage);
    await step.start(f);
    tick(f);
    const [x, y] = at(f), stage = h.stage(f);
    forcedMove(f, [x + 1, y], 5);
    tick(f, 4);
    assert.deepEqual([at(f), inside(f)], [[x, y], true]);
    tick(f, 8);
    assert.ok(atRift(f));
    assert.equal(h.stage(f), stage);
    assertFree(f, name);
  }));
}

/** A make menu replaces the mount but leaves the old dialogue's group and owner behind. */
async function replaceWithMenu(f) {
  const [open, stays] = WINDOWS["a make menu"], sender = f.player.getPacketSender();
  const [group] = box(f), stage = h.stage(f), from = f.trace.length, serial = f.player.getTeleportSerial();
  open(f);
  const slot = (162 << 16) | 568, menu = sender.getSubInterfaceAt(slot);
  assert.equal(menu?.groupId, 270);
  tick(f, 10);
  // Where the scene it ends moves them, the menu closes with the move (dialogue-click-close.md): off the screen, too.
  const moved = f.player.getTeleportSerial() !== serial;
  assert.deepEqual([sender.getSubInterfaceAt(slot)?.groupId === 270, stays(f)], [!moved, !moved]);
  assert.equal(f.player.getDialogueManager().isActive(), false);
  assert.equal(h.stage(f), stage);
  assertFree(f, "under the make menu");
  assert.deepEqual(f.trace.slice(from).filter(([, words]) => /^"|^head|^jingle|^camera|^dark/.test(words)), []);
  await send(f, { type: "dialogue_continue", widgetId: (group << 16) | (group === 229 ? 4 : 5), childIndex: -1 });
  assert.equal(sender.getSubInterfaceAt(slot), moved ? undefined : menu);
  if (!moved) sender.closeSubInterfaceMount(menu);
  tick(f, 2);
  assert.equal(box(f)[0], -1);
}

test("a make menu over the first timed anger line is left until a move", () => each(async (t) => {
  await replaceWithMenu(await atBox(t, SCENE_BOXES["the voice's first line, timed"]));
}));

test("a make menu over the last reaper's line ends the hold", () => each(async (t) => {
  await replaceWithMenu(await atBox(t, SCENE_BOXES["the relief after the last reaper"]));
}));

// Each distinct owner is one box, including the empty ones under fades and the timed and clickable copies of a line.
for (const [name, count] of [
  ["the first climb and the voice of anger", 6], ["the rage let go, and Tolna leaving", 8],
  ["the way into the room of fear", 7], ["the way into the room of confusion", 6],
  ["the last beast, and Tolna's mind", 3], ["the way into the room of hopelessness", 6],
  ["the bridge of hope", 1], ["Brana and the heads", 16],
]) {
  test(`${name}: a make menu over every scene box ends the hold`, async () => {
    for (let index = 1; index <= count; index++) await each(async (t) => {
      const step = STEPS[name], f = visitor(t, step.stage, step.options), seen = new Set();
      await step.start(f);
      await watch(f, () => {
        const [group, owner] = box(f);
        if (group >= 0 && owner) seen.add(owner);
        return seen.size === index;
      });
      await replaceWithMenu(f);
    });
  });
}
