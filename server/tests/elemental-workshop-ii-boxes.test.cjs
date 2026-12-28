// Run after `yarn build`: node --test tests/elemental-workshop-ii-boxes.test.cjs
// Elemental Workshop II's boxes and menus with a next step, when their player is taken away or something else comes over them. Ours:
// no public recording shows any of it.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const e = require("./elemental-workshop-ii-harness.cjs");

const { EXITS, READY, FOREIGN, WINDOWS } = e;
let I, core;
before(async () => { await e.start(); core = e.core; I = core.ItemIdentifiers; });
after(e.stop);

const sender = (f) => f.p.getPacketSender();
const chatbox = (f) => sender(f).getChatboxGroupId();
const holds = (f, item) => f.p.getInventory().getAmount(item);
const read = (f, itemId) => f.connection.dispatch([{ type: "inventory_action", widgetId: 3214, slot: f.p.getInventory().getSlotForItemId(itemId), itemId, option: "Read" }]);

/** name -> what brings it up, its answer (a menu's choice, or a Continue), whether its next step has come. */
const BOXES = {
  "the quest's start": {
    async open(t) {
      const f = e.visitor(t, { stage: 0, at: [3366, 3336] });
      await e.click(f, 17382, 3366, 3335);
      e.tick(f);
      return f;
    },
    pick: 1, came: (f) => e.stage(f) > 0 || holds(f, I.BEATEN_BOOK) > 0,
  },
  "the book's bookmark": {
    async open(t) {
      const f = e.visitor(t, { stage: 1, items: [[I.BEATEN_BOOK]] });
      await read(f, I.BEATEN_BOOK);
      e.tick(f);
      return f;
    },
    came: (f) => f.log.some(([, line]) => line.startsWith("chat You flip the book open")),
  },
  "the schematics": {
    async open(t) {
      const f = await e.below(t);
      e.stand(f, 1952, 5149);
      await e.click(f, 18711, 1952, 5148);
      e.tick(f);
      return f;
    },
    pick: 1, came: (f) => holds(f, I.CRANE_SCHEMATIC) > 0,
  },
  "the fan": {
    async open(t) {
      const f = await e.below(t, { bits: READY });
      e.stand(f, 1958, 5154);
      await e.click(f, ...e.LOCS.FAN);
      e.until(f, "box The fan starts to blow.");
      return f;
    },
    came: (f) => f.log.some(([, line]) => line === "box The machine starts rumbling."),
  },
};
/** The answer, kept from before the box went: sent on the tick it is made. */
const answerOf = (f, pick = -1) => {
  const group = chatbox(f), child = { 229: 4, 193: 0, 217: 5, 219: 1 }[group];
  return () => f.connection.dispatch([{ type: "dialogue_continue", widgetId: (group << 16) | child, childIndex: pick }], true);
};

test("each box goes on when it is answered", async (t) => {
  for (const [name, { open, pick, came }] of Object.entries(BOXES)) {
    const f = await open(t);
    assert.ok(chatbox(f) >= 0, `${name} is up`);
    assert.equal(came(f), false, name);
    await answerOf(f, pick)();
    assert.equal(came(f), true, name);
  }
});

test("an answer after a death, teleport, forced move or a move away gives nothing, on that tick or later", async (t) => {
  for (const [name, { open, pick, came }] of Object.entries(BOXES)) {
    for (const exit of ["death", "teleport", "being moved", "a forced move"]) {
      for (const later of [0, 1]) {
        const f = await open(t), answer = answerOf(f, pick), id = `${name}: ${exit} +${later}`;
        if (exit === "being moved" && !f.p.getPrivateArea()) f.p.moveTo(new core.Location(3213, 3424, 0));
        else await EXITS[exit](f);
        if (later) e.tick(f);
        await answer();
        e.tick(f);
        assert.equal(came(f), false, id);
        assert.equal(f.p.getDialogueManager().isActive(), false, id);
      }
    }
  }
});

test("another feature's box over ours ends it: the Continue is that box's own", async (t) => {
  for (const [name, { open, came }] of Object.entries(BOXES)) {
    for (const [group, send] of Object.entries(FOREIGN)) {
      for (const later of [0, 1]) {
        const f = await open(t), id = `${name}: ${group} +${later}`;
        send(f);
        if (later) e.tick(f);
        assert.equal(chatbox(f), Number(group), id);
        assert.equal(later ? f.p.getDialogueManager().isActive() : false, false, id);
        await answerOf(f, group === "219" ? 1 : -1)();
        assert.equal(came(f), false, id);
      }
    }
  }
});

test("a window, creation menu or prompt over a box ends the box and stays", async (t) => {
  for (const [name, { open, pick, came }] of Object.entries(BOXES)) {
    for (const [window, [show, isUp]] of Object.entries(WINDOWS)) {
      for (const later of [0, 1]) {
        const f = await open(t), answer = answerOf(f, pick), id = `${name}: ${window} +${later}`;
        show(f);
        if (later) e.tick(f);
        assert.ok(isUp(f), `${id}: up`);
        await answer();
        assert.equal(came(f), false, id);
        assert.ok(isUp(f), `${id}: still up`);
        assert.equal(f.p.getDialogueManager().isActive(), false, id);
        if (window !== "a creation menu") continue;
        await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (270 << 16) | 15, childIndex: 3 }], true);
        assert.deepEqual(f.picked, [I.BRONZE_DAGGER, 3], `${id}: its own answer still counts`);
      }
    }
  }
});

test("busy from each box to its answer: a tick after one a loc opens, with one the pack opens, and on through the next (t263-270, t272-281, t691-699)", async (t) => {
  const busy = (f) => f.log.filter(([, line]) => line.startsWith("busy")).map(([, line]) => line);
  const start = await BOXES["the quest's start"].open(t);
  const [opened] = start.log.find(([, line]) => line === "open 219");
  e.tick(start);
  assert.deepEqual(start.log.filter(([, line]) => line.startsWith("busy")), [[opened + 1, "busy=1"]]);
  await answerOf(start, 1)();
  assert.equal(chatbox(start), 193);
  await answerOf(start)();
  assert.deepEqual(busy(start), ["busy=1", "busy=0"]);

  const book = await BOXES["the book's bookmark"].open(t);
  assert.deepEqual(busy(book), ["busy=1"]);
  await answerOf(book)();
  assert.deepEqual([book.p.getInterfaceId(), e.bit(book, "busy")], [392, 1], "through to the book");
  await e.closeWindow(book);
  assert.equal(e.bit(book, "busy"), 0);

  // However else it goes: another's box in its place, a click in the pack, a walk, a death.
  for (const leave of [FOREIGN[229], (f) => e.pack(f, I.BRONZE_DAGGER, "Drop"), (f) => e.walk(f, 1952, 5150), EXITS.death]) {
    const f = await BOXES["the schematics"].open(t);
    f.p.getInventory().adds(I.BRONZE_DAGGER, 1);
    e.tick(f);
    assert.equal(e.bit(f, "busy"), 1);
    await leave(f);
    e.tick(f, 2);
    assert.equal(e.bit(f, "busy"), 0);
  }
});

test("a last box with nothing after it closes no window opened over it", async (t) => {
  const f = await e.below(t);
  e.stand(f, 1949, 5160);
  await e.click(f, ...e.LOCS.INLET);
  e.until(f, "box You open the valve");
  const answer = answerOf(f);
  f.p.getBank(0).open();
  await answer();
  assert.ok(WINDOWS["the bank"][1](f));
});

test("a walk or Escape closes a box, and its answer then gives nothing", async (t) => {
  for (const leave of [(f) => e.walk(f, 1952, 5150), (f) => f.connection.dispatch([{ type: "interface_close" }])]) {
    const f = await BOXES["the schematics"].open(t), answer = answerOf(f, 1);
    await leave(f);
    e.tick(f);
    await answer();
    assert.equal(holds(f, I.CRANE_SCHEMATIC), 0);
    assert.equal(chatbox(f), -1);
  }
});

test("the start asks for the first quest, the levels and the pack again as Yes is chosen", async (t) => {
  const { open, came } = BOXES["the quest's start"];
  const undone = await open(t);
  e.revokeFirst(undone);
  await answerOf(undone, 1)();
  assert.equal(came(undone), false, "Elemental Workshop I taken back");
  assert.ok(undone.log.some(([, line]) => line === "chat You must have completed Elemental Workshop I before you can start this quest."));
  for (const [skill, level] of [["MAGIC", 19], ["SMITHING", 29]]) {
    const f = await open(t);
    f.p.getSkillManager().setCurrentLevels(core.Skill[skill], level, false);
    await answerOf(f, 1)();
    assert.equal(came(f), false, skill);
  }
  const full = await open(t);
  full.p.getInventory().adds(I.BRONZE_DAGGER, 28);
  await answerOf(full, 1)();
  assert.equal(came(full), false, "a full pack");
});

// ---- The workbench's make menu ----

/** The menu for the claw, up for a player with two bars; `f.choose` makes one. */
async function making(t) {
  const f = e.visitor(t, { at: [2717, 9888], items: [[I.HAMMER], [I.CRANE_SCHEMATIC], [I.ELEMENTAL_METAL], [I.ELEMENTAL_METAL]] });
  await e.useSlot(f, 3, 3402, 2717, 9887);
  e.until(f, "open 270", 3);
  f.menu = f.p.getCreationMenu();
  f.choose = () => f.connection.dispatch([{ type: "dialogue_continue", widgetId: (270 << 16) | 15, childIndex: 1 }], true);
  return f;
}
const made = (f) => holds(f, I.CRANE_CLAW) > 0 || f.log.some(([, line]) => line === "anim 896");

test("the workbench's menu is busy from a tick after it to the choice, and makes the item (f0b763e5 t897-908)", async (t) => {
  const f = await making(t), [opened] = f.log.find(([, line]) => line === "open 270");
  e.tick(f, 2);
  assert.deepEqual(f.log.filter(([, line]) => line.startsWith("busy")), [[opened + 1, "busy=1"]]);
  await f.choose();
  assert.equal(e.bit(f, "busy"), 0);
  e.tick(f, 3);
  assert.equal(holds(f, I.CRANE_CLAW), 1);
});

test("a box, window, menu or prompt over the workbench's menu ends it: a choice left over makes nothing and closes nothing", async (t) => {
  const COVERS = { ...Object.fromEntries(Object.entries(FOREIGN).map(([group, send]) => [group, [send, (f) => e.mounted(f) === Number(group) && chatbox(f) === Number(group)]])), ...WINDOWS };
  for (const [cover, [show, isUp]] of Object.entries(COVERS)) {
    for (const later of [0, 1]) {
      const f = await making(t), id = `${cover} +${later}`;
      show(f);
      if (later) e.tick(f);
      await f.choose();
      assert.notEqual(f.p.getCreationMenu(), f.menu, id);
      if (cover === "a creation menu") assert.deepEqual(f.picked, [I.BRONZE_DAGGER, 1], `${id}: the choice is that menu's`);
      else assert.ok(isUp(f), `${id} stays`);
      e.tick(f, 5);
      assert.equal(made(f), false, id);
      assert.equal(holds(f, I.ELEMENTAL_METAL), 2, id);
      if (cover !== "a creation menu") assert.ok(isUp(f), `${id} stays`);
      if (cover !== "the bank") assert.equal(e.bit(f, "busy"), 0, id);
    }
  }
});

test("the workbench's menu ends with its player taken away", async (t) => {
  for (const exit of ["death", "teleport", "a forced move", "being moved"]) {
    for (const later of [0, 1]) {
      const f = await making(t), id = `${exit} +${later}`;
      if (exit === "being moved") f.p.moveTo(new core.Location(2720, 9889, 0));
      else await EXITS[exit](f);
      if (later) e.tick(f);
      await f.choose();
      e.tick(f, 5);
      assert.equal(made(f), false, id);
      assert.equal(e.bit(f, "busy"), 0, id);
    }
  }
});

const interactions = { ...BOXES, workbench: { open: making, came: made } };
for (const [name, { open, pick, came }] of Object.entries(interactions)) {
  for (const type of ["dialogue_amount", "dialogue_input"]) {
    test(`${name} ends even if a ${type} prompt is answered in the same turn`, async (t) => {
      for (const delay of [0, 1]) {
        const f = await open(t), stale = f.choose ?? answerOf(f, pick);
        let answer;
        const action = { execute(value) { answer = value; } };
        if (type === "dialogue_amount") {
          f.p.setEnteredAmountAction(action);
          sender(f).sendEnterAmountPrompt("How many?");
        } else {
          f.p.setEnteredSyntaxAction(action);
          sender(f).sendEnterInputPrompt("What name?");
        }
        await f.connection.dispatch([{ type, amount: 2, value: "abc" }], true);
        assert.equal(answer, type === "dialogue_amount" ? 2 : "abc");
        if (delay) e.tick(f);
        await stale();
        e.tick(f, 5);
        assert.equal(came(f), false);
        assert.equal(f.p.getDialogueManager().isActive(), false);
        assert.ok(f.p.getCreationMenu() == null);
      }
    });
  }

  for (const type of [0, 3]) {
    test(`${name} ends immediately under a type ${type} floater, side modal or side panel`, async (t) => {
      for (const child of [18, 15, 74]) {
        const f = await open(t), stale = f.choose ?? answerOf(f, pick), target = (161 << 16) | child;
        sender(f).sendSubInterface(target, 259, type);
        assert.equal(e.mounted(f, target), 259);
        assert.equal(f.p.getDialogueManager().isActive(), false);
        assert.ok(f.p.getCreationMenu() == null);
        sender(f).closeSubInterface(target);
        await stale();
        e.tick(f, 5);
        assert.equal(came(f), false);
      }
    });
  }
}

const busyPackets = (f) => f.log.filter(([, line]) => line.startsWith("busy")).map(([, line]) => line);

test("busy stays on from bookmark to book to note (a t272-281, b t444-453)", async (t) => {
  const f = await BOXES["the book's bookmark"].open(t);
  await answerOf(f)();
  assert.equal(f.p.getInterfaceId(), 392);
  await e.pack(f, I.SCROLL_3, "Read");
  e.tick(f);
  assert.deepEqual([f.p.getInterfaceId(), e.bit(f, "busy")], [222, 1]);
  assert.deepEqual(busyPackets(f), ["busy=1"]);
  await e.closeWindow(f);
  assert.deepEqual(busyPackets(f), ["busy=1", "busy=0"]);
});

async function pressing(t) {
  const f = await e.below(t, { bits: { ...READY, jig_pos: 1, jig_state: 2 } });
  e.stand(f, 1951, 5153);
  await e.click(f, ...e.LOCS.PRESS);
  e.until(f, "busy=1");
  assert.ok(e.held(f));
  return f;
}

for (const [name, open] of Object.entries({ box: BOXES["the quest's start"].open, workbench: making, press: pressing })) {
  test(`the ${name} leaves another feature's busy modal, menu, bank and teleport busy`, async (t) => {
    const covers = {
      modal: (f) => sender(f).sendSubInterface((161 << 16) | 16, 259, 0),
      floater: (f) => sender(f).sendSubInterface((161 << 16) | 18, 259, 3),
      box: (f) => f.p.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.StatementDialogue(0, "Another box.")), {}),
      menu: WINDOWS["a creation menu"][0],
      bank: (f) => f.p.getBank(1).open(),
      teleport: EXITS.teleport,
    };
    for (const [kind, show] of Object.entries(covers)) {
      const f = await open(t);
      if (open !== pressing) e.tick(f);
      assert.equal(e.bit(f, "busy"), 1);
      f.log.length = 0;
      await show(f);
      if (kind !== "bank" && kind !== "teleport") sender(f).setBusyModal(true);
      e.tick(f);
      assert.equal(e.bit(f, "busy"), 1, kind);
      assert.ok(!busyPackets(f).includes("busy=0"), kind);
      if (kind === "teleport") {
        e.tick(f, 8);
        assert.equal(e.bit(f, "busy"), 0);
      } else {
        e.tick(f, 4);
        assert.equal(e.bit(f, "busy"), 1, kind);
        assert.ok(!busyPackets(f).includes("busy=0"), kind);
        if (kind === "menu") assert.ok(WINDOWS["a creation menu"][1](f));
      }
    }
  });
}

function replacementReader(item, group, replacement, name, readerGroup) {
  test(`busy stays on after reading ${item} until closing ${name}`, async (t) => {
    const items = [[I[item]], [I[replacement]]];
    if (item === "BEATEN_BOOK") items.push([I.SCROLL_3]);
    const f = e.visitor(t, { stage: 6, items });
    await e.pack(f, I[item], "Read");
    assert.deepEqual([group === 229 ? chatbox(f) : f.p.getInterfaceId(), e.bit(f, "busy")], [group, 1]);
    f.log.length = 0;
    await e.pack(f, I[replacement], "Read");
    e.tick(f, 2);
    assert.deepEqual([f.p.getInterfaceId(), e.bit(f, "busy")], [readerGroup, 1]);
    assert.ok(f.log.some(([, line]) => line === `open ${readerGroup}`));
    assert.deepEqual(busyPackets(f), ["busy=1"]);
    await e.closeWindow(f);
    assert.equal(e.bit(f, "busy"), 0);
    assert.deepEqual(busyPackets(f), ["busy=1", "busy=0"]);
  });
}

for (const [item, group] of [["SCROLL_3", 222], ["CRANE_SCHEMATIC", 229], ["LEVER_SCHEMATIC", 466], ["BEATEN_BOOK", 392]]) {
  if (item !== "BEATEN_BOOK") replacementReader(item, group, "VARMENS_NOTES", "Varmen's notes", 392);
  replacementReader(item, group, "COCKTAIL_GUIDE", "the Cocktail guide", 680);
  replacementReader(item, group, "MESSAGE_3", "Sarius' message", 625);
}

test("a non-busy main window over a box leaves busy off", async (t) => {
  const f = await BOXES["the quest's start"].open(t);
  e.tick(f);
  assert.equal(e.bit(f, "busy"), 1);
  sender(f).sendInterface(259);
  e.tick(f);
  assert.equal(e.bit(f, "busy"), 0);
  sender(f).closeSubInterface((161 << 16) | 16);
  assert.equal(e.bit(f, "busy"), 0);
});

for (const [name, open] of Object.entries({ box: BOXES["the quest's start"].open, workbench: making })) {
  test(`no busy pulse when the ${name} is interrupted before the next tick`, async (t) => {
    for (const stop of [EXITS.death, EXITS["a forced move"], (f) => f.p.moveTo(f.p.getLocation().clone()),
      WINDOWS["an amount prompt"][0], (f) => sender(f).sendSubInterface((161 << 16) | 18, 259, 0)]) {
      const f = await open(t);
      assert.ok(f.p.getCreationMenu() || f.p.getDialogueManager().isActive());
      await stop(f);
      e.tick(f, 2);
      assert.deepEqual(busyPackets(f), []);
    }
  });
}
