// Run after `yarn build`: node --test tests/elemental-workshop-i-shield.test.cjs
// The workshop's workbench (Elemental Workshop I's shield, II's claw and mind helmet) and both quests' completion scrolls with real
// packets, against public rsprox.com recordings.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./elemental-workshop-harness.cjs");

const QuestRuntime = require("../plugins/quests/QuestRuntime");

const { BIT } = h;
const READY = BIT.book | BIT.key | BIT.wall | BIT.stairs | BIT.gate1 | BIT.gate2 | BIT.water | BIT.bellows | BIT.air | BIT.fire;
const BENCH = [3402, 2717, 9887];
const BESIDE = [2716, 9889];
const ABOVE = [2716, 9891];
const SHOWN = /^(chat|sound|anim|varp 299|varbit 12393)/;
const MADE = "chat Following the instructions in the book, you make an elemental shield.";
/** WIDGET_RUN_SCRIPT, WIDGET_SET_ITEM and WIDGET_SET_POSITION (ServerPackets.ts), and the scroll's model (questscroll 153:5). */
const RUN_SCRIPT = 110;
const SET_ITEM = 107;
const SET_POSITION = 118;
const SCROLL_MODEL = (153 << 16) | 5;
/** Elemental Workshop II: on the machine floor, and with the mind bar made. */
const MACHINE_FLOOR = 6;
const MIND_BAR_MADE = 10;
const COMPLETE = 11;
/** The menu's buttons (skillmulti 270:15 on). */
const MENU_BUTTON = (270 << 16) | 15;
let I;

before(async () => { await h.start(); I = h.core.ItemIdentifiers; });
after(h.stop);

const smith = (t, at) => h.actor(t, at, { stage: READY, items: [[I.HAMMER], [I.SLASHED_BOOK], [I.ELEMENTAL_METAL]] });
const use = (f) => h.use(f, I.ELEMENTAL_METAL, ...BENCH);
/** What the client is sent for the scroll's model: [tick, item, zoom] and [tick, x, y]. */
const watchScroll = (f) => {
  const session = f.p.getSession();
  const send = session.sendClientPacket.bind(session);
  const model = [];
  session.sendClientPacket = (frame) => {
    if ((frame[0] === SET_ITEM || frame[0] === SET_POSITION) && frame.readInt32BE(1) === SCROLL_MODEL) {
      model.push([f.clock, ...(frame[0] === SET_ITEM ? [frame.readUInt16BE(5), frame.readInt32BE(7)] : [frame.readInt16BE(5), frame.readInt16BE(7)])]);
    }
    return send(frame);
  };
  return model;
};
const on = (f, tick) => f.seen.filter(([at, line]) => at === tick && SHOWN.test(line)).map(([, line]) => line);

// 6e2a6d89 t891-896, f1b34443 t1384-1389, c6dc7c40 t2217-2222, 6b75afd3 t13673-13678.
test("walking up: the hammering starts two ticks after the last step, the shield and the scroll come three ticks later", async (t) => {
  const f = smith(t, ABOVE);
  const model = watchScroll(f);
  await use(f);
  const struck = h.until(f, "anim 896");
  assert.equal(struck - f.seen.findLast(([, line]) => line.startsWith("at "))[0], 2);
  assert.deepEqual(on(f, struck), ["anim 896", "sound 2721"], "and varbit busy stays off, as recorded");
  h.tick(f, 2);
  assert.equal(h.count(f, I.ELEMENTAL_SHIELD), 0);
  h.tick(f);
  const tick = struck + 3;
  assert.equal(h.count(f, I.ELEMENTAL_SHIELD), 1);
  assert.equal(on(f, tick)[0], MADE);
  assert.ok(on(f, tick).some((line) => /^chat Congratulations, you've completed a quest:.*Elemental Workshop I</.test(line)));
  assert.equal(h.quest().isComplete(f.p), true);
  assert.deepEqual(model, [[tick, I.ELEMENTAL_SHIELD, 400], [tick, 78, 128]]);
});

// Ours for the shield (no public recording of it made while standing); the mind helmet below has one.
test("already at the bench the hammering starts at once and the shield comes four ticks later", async (t) => {
  const f = smith(t, BESIDE);
  await use(f);
  h.tick(f);
  assert.deepEqual(on(f, f.clock), ["anim 896", "sound 2721"]);
  h.tick(f, 3);
  assert.equal(h.count(f, I.ELEMENTAL_SHIELD), 0);
  h.tick(f);
  assert.equal(h.count(f, I.ELEMENTAL_SHIELD), 1);
});

// f0b763e5 t1672 and t908, a1475de8 t1401 and t727.
const HELMET = "chat Following the instructions in the book, you make a mind helmet.";
const CLAW = "chat Following the instructions from the schematic, you make an elemental claw.";
/** A player with Elemental Workshop II at `stage`. */
const smithTwo = (t, at, stage, items) => {
  const f = h.actor(t, at, { stage: READY, items: [[I.HAMMER], ...items] });
  QuestRuntime.getRegisteredQuests().findLast(({ key }) => key === "elemental_workshop_ii").setStage(f.p, stage);
  return f;
};
/** The [tick, packet text] of each menu the client is sent. */
const watchMenus = (f) => {
  const session = f.p.getSession();
  const send = session.sendClientPacket.bind(session);
  const menus = [];
  session.sendClientPacket = (frame) => {
    if (frame[0] === RUN_SCRIPT && frame.toString("latin1").includes("would you like to smith?")) menus.push([f.clock, frame.toString("latin1")]);
    return send(frame);
  };
  return menus;
};
const lastStep = (f) => f.seen.findLast(([, line]) => line.startsWith("at "))[0];

// a1475de8 t1396-1401: last step, hammering two ticks later, helmet three after that. f0b763e5 t1668-1672: standing since t1666,
// hammering on the click's tick, helmet four ticks later. Both scrolls show it at zoom 400 and 78,128 on the helmet's tick.
for (const [name, from, ticks] of [["walked up", ABOVE, 3], ["already there", BESIDE, 4]]) {
  test(`the mind helmet, ${name}: it and the scroll come ${ticks} ticks after the hammering starts`, async (t) => {
    const f = smithTwo(t, from, MIND_BAR_MADE, [[I.PRIMED_MIND_BAR], [I.BEATEN_BOOK]]);
    const model = watchScroll(f);
    const clicked = f.clock;
    await h.use(f, I.PRIMED_MIND_BAR, ...BENCH);
    const struck = h.until(f, "anim 896");
    assert.equal(struck, from === BESIDE ? clicked + 1 : lastStep(f) + 2);
    h.tick(f, ticks - 1);
    assert.equal(h.count(f, I.MIND_HELMET), 0);
    h.tick(f);
    assert.equal(h.count(f, I.MIND_HELMET), 1);
    assert.equal(on(f, struck + ticks)[0], HELMET);
    assert.deepEqual(model, [[struck + ticks, I.MIND_HELMET, 400], [struck + ticks, 78, 128]]);
  });
}

// a1475de8 t715-727: walked up, the menu two ticks after the last step, the claw three after the choice.
// f0b763e5 t895-908: standing, two bars, the menu on the click's tick though only the claw can be made, the claw three after the choice.
for (const [name, from, items, title, button] of [
  ["walked up", ABOVE, () => [[I.SLASHED_BOOK]], "What would you like to smith?|Elemental shield|Crane claw", 1],
  ["already there with the claw alone", BESIDE, () => [], "How many would you like to smith?|Crane claw", 0],
]) {
  test(`the menu, ${name}: the first claw comes three ticks after the choice, the next four ticks on`, async (t) => {
    const f = smithTwo(t, from, MACHINE_FLOOR, [[I.ELEMENTAL_METAL, 2], [I.CRANE_SCHEMATIC], ...items()]);
    const menus = watchMenus(f);
    const clicked = f.clock;
    await use(f);
    h.tick(f, 6);
    assert.equal(menus.length, 1);
    assert.equal(menus[0][0], from === BESIDE ? clicked + 1 : lastStep(f) + 2);
    assert.ok(menus[0][1].includes(title));
    assert.equal(h.count(f, I.CRANE_CLAW), 0);
    assert.deepEqual(h.since(f, clicked, /^anim/), []);
    await f.connection.dispatch([{ type: "dialogue_continue", widgetId: MENU_BUTTON + button, childIndex: 2 }]);
    h.tick(f);
    assert.deepEqual(on(f, f.clock), ["varbit 12393=0", "anim 896", "sound 2721"], "and varbit busy off with the menu, as recorded (t724, t905)");
    for (const [ticks, claws] of [[2, 0], [1, 1], [3, 1], [1, 2]]) {
      h.tick(f, ticks);
      assert.equal(h.count(f, I.CRANE_CLAW), claws);
      if (ticks === 1) assert.equal(on(f, f.clock)[0], CLAW);
    }
  });
}

// Inferred: every recorded use with one bar goes without the menu, but none is for the claw.
test("one bar and the claw alone: no menu, the claw comes four ticks after the hammering starts", async (t) => {
  const f = smithTwo(t, BESIDE, MACHINE_FLOOR, [[I.ELEMENTAL_METAL], [I.CRANE_SCHEMATIC]]);
  const menus = watchMenus(f);
  await use(f);
  h.tick(f);
  assert.deepEqual(on(f, f.clock), ["anim 896", "sound 2721"]);
  h.tick(f, 3);
  assert.equal(h.count(f, I.CRANE_CLAW), 0);
  h.tick(f);
  assert.equal(h.count(f, I.CRANE_CLAW), 1);
  assert.deepEqual(menus, []);
});

// Inferred from the claw with two bars (f0b763e5 t897): no public recording has two bars for these.
for (const [name, stage, bar, book, product] of [
  ["the elemental shield", MACHINE_FLOOR, "ELEMENTAL_METAL", "SLASHED_BOOK", "ELEMENTAL_SHIELD"],
  ["the elemental helmet", COMPLETE, "ELEMENTAL_METAL", "BEATEN_BOOK", "ELEMENTAL_HELMET"],
  ["the mind helmet", COMPLETE, "PRIMED_MIND_BAR", "BEATEN_BOOK", "MIND_HELMET"],
  ["the mind shield", COMPLETE, "PRIMED_MIND_BAR", "SLASHED_BOOK", "MIND_SHIELD"],
]) {
  test(`two bars and ${name} alone: the menu asks how many, and a click while hammering opens no other`, async (t) => {
    const f = smithTwo(t, BESIDE, stage, [[I[bar], 2], [I[book]]]);
    const menus = watchMenus(f);
    await h.use(f, I[bar], ...BENCH);
    h.tick(f, 6);
    assert.equal(menus.length, 1);
    assert.match(menus[0][1], /How many would you like to smith\?/);
    assert.deepEqual(f.p.getCreationMenu().getItems(), [I[product]]);
    assert.equal(h.count(f, I[product]), 0);
    await f.connection.dispatch([{ type: "dialogue_continue", widgetId: MENU_BUTTON, childIndex: 1 }]);
    h.tick(f);
    await h.use(f, I[bar], ...BENCH);
    h.tick(f, 2);
    assert.equal(h.count(f, I[product]), 0);
    h.tick(f, 7);
    assert.deepEqual([h.count(f, I[product]), h.count(f, I[bar]), menus.length], [1, 1, 1]);
  });
}

test("a claw chosen after being moved away from the bench is not made", async (t) => {
  const f = smithTwo(t, BESIDE, MACHINE_FLOOR, [[I.ELEMENTAL_METAL, 2], [I.CRANE_SCHEMATIC]]);
  await use(f);
  h.tick(f);
  assert.ok(f.p.getCreationMenu());
  f.p.moveTo(new h.core.Location(3222, 3218, 0));
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: MENU_BUTTON, childIndex: 1 }]);
  h.tick(f, 5);
  assert.deepEqual([h.count(f, I.CRANE_CLAW), h.count(f, I.ELEMENTAL_METAL)], [0, 2]);
});

test("a cancelled task on any tick leaves the bar and the bench usable", async (t) => {
  for (const from of [ABOVE, BESIDE]) {
    for (let ticks = 1; ticks <= 5; ticks++) {
      const f = smith(t, from);
      await use(f);
      h.tick(f, ticks);
      h.core.TaskManager.cancelTasks(f.p);
      h.tick(f, 6);
      if (h.count(f, I.ELEMENTAL_SHIELD) === 0) {
        assert.equal(h.count(f, I.ELEMENTAL_METAL), 1);
        await use(f);
        h.tick(f, 6);
      }
      assert.equal(h.count(f, I.ELEMENTAL_SHIELD), 1, `${from} ${ticks}`);
      h.logout(f);
    }
  }
});

const STOPS = {
  "a walk": (f) => h.walk(f, 2716, 9892),
  "being moved away": (f) => f.p.moveTo(new h.core.Location(3222, 3218, 0)),
  "a death": (f) => f.p.setHitpoints(0),
  "a logout": (f) => h.logout(f),
  "the hammer gone": (f) => f.p.getInventory().deleteNumber(I.HAMMER, 1),
  "the book gone": (f) => f.p.getInventory().deleteNumber(I.SLASHED_BOOK, 1),
  "another window": (f) => f.p.getPacketSender().sendInterface(153),
};
for (const [name, stop] of Object.entries(STOPS)) {
  test(`${name}, in the arrive delay or while hammering, leaves the bar and the quest as they were, and the bench usable`, async (t) => {
    for (const [from, ticks] of [[ABOVE, 2], [BESIDE, 2]]) {
      const f = smith(t, from);
      await use(f);
      h.tick(f, ticks);
      await stop(f);
      h.tick(f, 6);
      if (name === "a walk" && from !== BESIDE) {
        // Live ignores input in the arrive delay: the walk click is dropped and the shield is made.
        assert.equal(h.count(f, I.ELEMENTAL_SHIELD), 1);
      } else {
        assert.equal(h.count(f, I.ELEMENTAL_SHIELD), 0, `${from}`);
        assert.equal(h.stage(f), READY, `${from}`);
      }
      h.logout(f);
    }
  });
}

/** A smith who can cast Varrock Teleport and carries its tablet. */
const traveller = (t, at) => {
  const f = smith(t, at);
  const { Skill, SkillManager } = h.core;
  f.p.getSkillManager().setMaxLevels(Skill.MAGIC, 50, false).setExperience(Skill.MAGIC, SkillManager.getExperienceForLevel(50)).setCurrentLevels(Skill.MAGIC, 50, false);
  for (const [id, amount] of [[I.AIR_RUNE, 3], [I.FIRE_RUNE, 1], [I.LAW_RUNE, 1], [I.VARROCK_TELEPORT, 1]]) f.p.getInventory().adds(id, amount);
  return f;
};
const breakTablet = (f) => f.connection.dispatch([{
  type: "inventory_action", slot: f.p.getInventory().getSlotForItemId(I.VARROCK_TELEPORT), itemId: I.VARROCK_TELEPORT, widgetId: 149 << 16, option: "Break", optionIndex: 1,
}]);
const castVarrock = (f) => {
  const { widgetId } = h.core.CacheDefinitions.getSpellByName("Varrock Teleport");
  return f.connection.dispatch([{ type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 0xffff, slot: -1, buttonNum: 1 }]);
};
const inVarrock = (f) => Math.abs(h.at(f)[0] - 3213) <= 2 && Math.abs(h.at(f)[1] - 3424) <= 2;
/** Uses the bar, goes on to `ticks` after the click, sends the teleport and waits for the landing. */
const leaveAfter = async (t, from, ticks, teleport) => {
  const f = traveller(t, from);
  await use(f);
  h.tick(f, ticks);
  assert.equal(h.count(f, I.ELEMENTAL_SHIELD), 0);
  await teleport(f);
  h.tick(f, 10);
  return f;
};

test("a teleport tablet stops the hammering: the bar and the quest stay as they were", async (t) => {
  for (const [from, ticks] of [[BESIDE, 1], [BESIDE, 2], [BESIDE, 3], [ABOVE, 3], [ABOVE, 4]]) {
    const f = await leaveAfter(t, from, ticks, breakTablet);
    assert.equal(h.since(f, 0, /^anim 896/).length, 1, "it was hammering");
    assert.ok(inVarrock(f), `${from} ${ticks}`);
    assert.deepEqual([h.count(f, I.VARROCK_TELEPORT), h.count(f, I.ELEMENTAL_SHIELD), h.count(f, I.ELEMENTAL_METAL)], [0, 0, 1], `${from} ${ticks}`);
    assert.equal(h.stage(f), READY);
    h.logout(f);
  }
  // In the arrive delay the click is ignored, like a walk click: the tablet is kept and the shield is made.
  const f = await leaveAfter(t, ABOVE, 2, breakTablet);
  assert.deepEqual([inVarrock(f), h.count(f, I.VARROCK_TELEPORT), h.count(f, I.ELEMENTAL_SHIELD)], [false, 1, 1]);
});

// Ours: no public recording found shows what live does.
test("a teleport cast from the spellbook does not stop the hammering: the shield is made and the quest completes during the cast", async (t) => {
  for (const [from, ticks] of [[BESIDE, 1], [BESIDE, 2], [BESIDE, 3], [ABOVE, 2], [ABOVE, 3], [ABOVE, 4]]) {
    const f = await leaveAfter(t, from, ticks, castVarrock);
    assert.ok(inVarrock(f), `${from} ${ticks}`);
    const made = f.seen.findIndex(([, line]) => line === MADE);
    assert.ok(made > 0 && made < f.seen.findLastIndex(([, line]) => line.startsWith("at ")), "before the landing");
    assert.deepEqual([h.count(f, I.LAW_RUNE), h.count(f, I.ELEMENTAL_SHIELD), h.count(f, I.ELEMENTAL_METAL)], [0, 1, 0], `${from} ${ticks}`);
    assert.equal(h.quest().isComplete(f.p), true);
    h.logout(f);
  }
});

test("a second click while hammering makes one shield, and the bench works again afterwards", async (t) => {
  const f = smith(t, BESIDE);
  await use(f);
  h.tick(f);
  await use(f);
  h.tick(f, 6);
  assert.equal(h.count(f, I.ELEMENTAL_SHIELD), 1);
  f.p.getPacketSender().sendInterfaceRemoval();
  f.p.getInventory().adds(I.ELEMENTAL_METAL, 1);
  await use(f);
  h.tick(f, 5);
  assert.equal(h.count(f, I.ELEMENTAL_SHIELD), 2);
});
