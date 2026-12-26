// Run after `yarn build`: node --test tests/elemental-workshop-ii-items.test.cjs
// Elemental Workshop II's lost items, stages and levels at a step that comes later than its click. Ours: no public recording shows them.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const e = require("./elemental-workshop-ii-harness.cjs");

const { EXITS, READY, HAT, BESIDE_HAT, seated, magic } = e;
let I, core;
before(async () => { await e.start(); core = e.core; I = core.ItemIdentifiers; });
after(e.stop);

const holds = (f, item) => f.p.getInventory().getAmount(item);
const act = (f, itemId, option) => f.connection.dispatch([{ type: "inventory_action", widgetId: 3214, slot: f.p.getInventory().getSlotForItemId(itemId), itemId, option }]);
/** The four things in the first four crates. */
const CRATES = 0 | (1 << 3) | (2 << 6) | (3 << 9) | (1 << 12);

/** Where each thing is given again: the item, how the player stands to it, and the search. */
const GIVEN = {
  "the book": { item: "BEATEN_BOOK", stage: 2, at: [3366, 3336], search: (f) => e.click(f, 17382, 3366, 3335) },
  "the note": { item: "SCROLL_3", stage: 4, at: [3366, 3336], items: ["BEATEN_BOOK"], search: (f) => act(f, I.BEATEN_BOOK, "Read") },
  "the key": { item: "KEY_11", stage: 4, at: [2716, 9902], search: (f) => e.click(f, 18593, 2715, 9902) },
  "a cog": { item: "SMALL_COG", stage: 6, below: [1951, 5149], search: (f) => e.click(f, 18612, 1951, 5148) },
  "the pipe": { item: "PIPE", stage: 6, below: [1947, 5159], search: (f) => e.click(f, 18615, 1959, 5149), at2: [1959, 5150] },
};
/** Goes where the thing is given and asks for it. */
async function ask(f, { below, at2, at, search }) {
  if (below) {
    f.p.moveTo(new core.Location(2719, 9892, 0));
    f.p.setNeedsPlacement(false);
    e.tick(f, 3);
    await e.click(f, 3413, 2719, 9890);
    e.tick(f, 4);
    e.stand(f, ...(at2 ?? below));
  } else {
    f.p.moveTo(new core.Location(at[0], at[1], 0));
    f.p.setNeedsPlacement(false);
    e.tick(f, 3);
  }
  await search(f);
  e.tick(f, 3);
}
const player = (t, given, items) => {
  const f = e.visitor(t, { stage: given.stage, items: items.map((name) => [I[name]]), at: given.at, bits: { hide_key: 1 } });
  f.p.setAttribute("quest.elemental_workshop_ii.crates", CRATES);
  return f;
};

test("a thing the player has nowhere is given again, once", async (t) => {
  for (const [name, given] of Object.entries(GIVEN)) {
    const f = player(t, given, given.items ?? []);
    await ask(f, given);
    assert.equal(holds(f, I[given.item]), 1, name);
    await f.connection.dispatch([{ type: "interface_close" }]);
    await ask(f, given);
    assert.equal(holds(f, I[given.item]), 1, `${name}: carried`);
  }
});

/** What the player's grave and Death's Office hold. */
function put(f) {
  const stored = { player: f.p, grave: null, office: [] };
  e.PM.emitCustomEvent("gravestones:state", stored);
  return stored;
}
/** A real death among four pricier things, which it keeps, and back on their feet. */
function die(f) {
  for (let i = 0; i < 4; i++) f.p.getInventory().adds(I.TWISTED_BOW, 1);
  f.p.setHitpoints(0);
  f.p.appendDeath();
  e.tick(f);
  assert.equal(f.p.isDyingReturn(), true, "a real death");
  for (let i = 0; i < 40 && (f.p.isDyingReturn() || f.p.busy()); i++) e.tick(f);
  assert.ok(f.p.getHitpoints() > 0, "back on their feet");
}

test("one in the bank, on the ground, in a real gravestone or at Death's Office still counts", async (t) => {
  for (const [name, given] of Object.entries(GIVEN)) {
    const item = I[given.item];
    const banked = player(t, given, given.items ?? []);
    banked.p.getBank(0).add(new core.Item(item, 1), false);
    await ask(banked, given);
    assert.equal(holds(banked, item), 0, `${name}: banked`);

    const ground = player(t, given, given.items ?? []);
    core.ItemOnGroundManager.registerNonGlobal(ground.p, new core.Item(item, 1));
    await ask(ground, given);
    assert.equal(holds(ground, item), 0, `${name}: on the ground`);

    const dead = player(t, given, [...(given.items ?? []), given.item]);
    die(dead);
    assert.equal(holds(dead, item), 0, `${name}: lost`);
    assert.ok(put(dead).grave?.items.some((entry) => entry.id === item), `${name}: the grave has it`);
    if (given.items && !holds(dead, I[given.items[0]])) dead.p.getInventory().adds(I[given.items[0]], 1);
    await ask(dead, given);
    assert.equal(holds(dead, item), 0, `${name}: in the grave`);
    e.PM.emitCustomEvent("agent:advance-time", { player: dead.p, ms: 60 * 60_000, handledBy: [] });
    e.tick(dead);
    assert.equal(put(dead).grave, null, `${name}: the grave has expired`);
    assert.ok(put(dead).office.some((entry) => entry.id === item), `${name}: Death's Office has it`);
    await dead.connection.dispatch([{ type: "interface_close" }]);
    await ask(dead, given);
    assert.equal(holds(dead, item), 0, `${name}: at Death's Office`);
  }
});

test("the mind doors move the quest on from stage 7 only", async (t) => {
  for (const [from, to] of [[6, 6], [7, 8], [9, 9]]) {
    const f = await e.below(t, { stage: from });
    e.stand(f, 1953, 5150, 0);
    await e.click(f, 18698, 1952, 5150);
    e.tick(f, 3);
    assert.ok(f.log.some(([, line]) => line === "loc 1951,5150,0: 18699"), "open");
    assert.equal(e.stage(f), to, `from ${from}`);
  }
});

test("a Magic boost that runs out in the extractor's chair charges nothing and drains nothing", async (t) => {
  const f = await seated(t);
  f.p.getSkillManager().setCurrentLevels(core.Skill.MAGIC, 20, false);
  await e.click(f, ...HAT);
  e.tick(f, 4);
  f.p.getSkillManager().setCurrentLevels(core.Skill.MAGIC, 19, false);
  e.tick(f, 10);
  assert.deepEqual([e.bit(f, "mind_jig"), e.stage(f), magic(f)], [1, 9, 19]);
  assert.ok(f.log.some(([, line]) => line === "chat You need a Magic level of 20 to use the extractor."));
  assert.deepEqual([e.held(f), e.where(f)], [false, "1961,5150,0"]);
});

/** Drinks `potion` for a skill's boost by one, and goes on to `left` ticks before the real decay takes it. */
async function boosted(f, skill, potion, base, need, left) {
  const skills = f.p.getSkillManager(), level = () => skills.getCurrentLevel(core.Skill[skill]);
  skills.setMaxLevels(core.Skill[skill], base, false).setExperience(core.Skill[skill], core.SkillManager.getExperienceForLevel(base)).setCurrentLevels(core.Skill[skill], base, false);
  const drink = async () => {
    f.p.getInventory().adds(I[potion], 1);
    await e.pack(f, I[potion], "Drink");
    e.tick(f);
    assert.ok(level() >= need, `${potion}: ${level()}`);
  };
  await drink();
  // The first decay shows where the minute's cycle is; the next comes a hundred ticks after it.
  const high = level();
  for (let i = 0; i < 110 && level() === high; i++) e.tick(f);
  assert.equal(level(), high - 1, "the real decay");
  await drink();
  while (level() > need) skills.setCurrentLevels(core.Skill[skill], need, false);
  e.tick(f, 99 - left);
  assert.equal(level(), need);
  return level;
}

test("a potion's boost that decays while the extractor runs charges nothing; with another the bar is charged", async (t) => {
  const f = await seated(t);
  const level = await boosted(f, "MAGIC", "MAGIC_POTION_4_", 16, 20, 8);
  await f.connection.dispatch([{ type: "interface_close" }]);
  e.stand(f, ...BESIDE_HAT);
  await e.click(f, ...HAT);
  e.tick(f, 1);
  assert.deepEqual([level(), e.held(f)], [20, true], "in the scene");
  e.tick(f, 12);
  assert.deepEqual([level(), e.bit(f, "mind_jig"), e.stage(f)], [19, 1, 9]);
  f.p.getInventory().adds(I.MAGIC_POTION_4_, 1);
  await e.pack(f, I.MAGIC_POTION_4_, "Drink");
  e.tick(f, 4);
  await e.click(f, ...HAT);
  e.tick(f, 13);
  assert.deepEqual([e.bit(f, "mind_jig"), e.stage(f)], [2, 10]);
});

test("a stout's boost to Smithing 30 that decays over the bench makes no mind helmet; with another it does", async (t) => {
  // The bar goes on the bench; three ticks on, with the hammering under way, the boost goes.
  const f = e.visitor(t, { stage: 10, at: [2717, 9888], items: [[I.HAMMER], [I.BEATEN_BOOK], [I.PRIMED_MIND_BAR]] });
  const level = await boosted(f, "SMITHING", "DWARVEN_STOUT", 29, 30, 2);
  const use = () => e.use(f, I.PRIMED_MIND_BAR, 3402, 2717, 9887);
  await use();
  e.tick(f);
  assert.ok(f.log.some(([, line]) => line === "anim 896"), "hammering");
  assert.equal(level(), 30);
  e.tick(f, 6);
  assert.deepEqual([level(), holds(f, I.MIND_HELMET), holds(f, I.PRIMED_MIND_BAR), e.stage(f)], [29, 0, 1, 10]);
  await use();
  e.tick(f, 6);
  assert.ok(f.log.some(([, line]) => line === "chat You need a Smithing level of 30 to work this metal."));
  f.p.getInventory().adds(I.DWARVEN_STOUT, 1);
  await e.pack(f, I.DWARVEN_STOUT, "Drink");
  e.tick(f, 4);
  await use();
  e.tick(f, 6);
  assert.deepEqual([holds(f, I.MIND_HELMET), e.stage(f)], [1, 11]);
});

test("the quest takes the note and the crane schematic as it completes, and leaves the lever schematic and the book (a1475de8 t1401, f0b763e5 t1672)", async (t) => {
  const f = e.visitor(t, { stage: 10, at: [2717, 9888], items: [[I.HAMMER], [I.LEVER_SCHEMATIC], [I.CRANE_SCHEMATIC], [I.SCROLL_3], [I.BEATEN_BOOK], [I.PRIMED_MIND_BAR]] });
  await e.use(f, I.PRIMED_MIND_BAR, 3402, 2717, 9887);
  e.tick(f, 6);
  assert.equal(e.stage(f), 11);
  assert.deepEqual(["SCROLL_3", "CRANE_SCHEMATIC", "LEVER_SCHEMATIC", "BEATEN_BOOK", "MIND_HELMET"].map((name) => holds(f, I[name])), [0, 0, 1, 1, 1]);
});

/** The bench's menu for the claw, open for a player with two bars. */
const bench = async (t) => {
  const f = e.visitor(t, { at: [2717, 9888], items: [[I.HAMMER], [I.CRANE_SCHEMATIC], [I.ELEMENTAL_METAL], [I.ELEMENTAL_METAL]] });
  e.tick(f, 4); // Let the Wilderness login remount of overlay 90 finish before the bench click.
  await f.connection.dispatch([{ type: "inventory_use_on", slot: 3, itemId: I.ELEMENTAL_METAL, target: { kind: "loc", id: 3402, x: 2717, y: 9887, level: 0 } }]);
  e.tick(f, 2);
  assert.ok(f.p.getCreationMenu(), "the menu is open");
  return f;
};
const choose = (f) => f.connection.dispatch([{ type: "dialogue_continue", widgetId: (270 << 16) | 15, childIndex: 1 }], true);

test("the bench's menu works the bar that was used on it", async (t) => {
  const f = await bench(t);
  await choose(f);
  e.tick(f, 4);
  assert.equal(holds(f, I.CRANE_CLAW), 1);
  const ids = f.p.getInventory().getItems().slice(0, 4).map((item) => item?.getId() ?? -1);
  assert.deepEqual(ids, [I.HAMMER, I.CRANE_SCHEMATIC, I.ELEMENTAL_METAL, I.CRANE_CLAW]);
});

test("an item is taken from the slot it was used from, or not at all", async (t) => {
  const slots = (f, item) => [0, 1].map((slot) => f.p.getInventory().getItems()[slot]?.getId() === item);
  // At once: the second of two, each on the loc that takes it.
  const USES = {
    "the key": [I.KEY_11, { stage: 4, at: [2719, 9892], bits: { hide_key: 1 } }, 3413, 2719, 9890],
    "the claw": [I.CRANE_CLAW, { below: [1953, 5144], bits: { fire_pos: 1 } }, 18636, 1952, 5143],
    "the pipe": [I.PIPE, { below: [1953, 5167, 3], bits: {} }, 3414, 1953, 5168],
    "the primed bar": [I.PRIMED_BAR, { below: [1962, 5149, 0], stage: 8, bits: {} }, 18725, 1962, 5148],
  };
  for (const [name, [item, { below, at, bits, stage }, loc, x, y]] of Object.entries(USES)) {
    const options = { ...(stage && { stage }), ...(at && { at }), bits, items: [[item], [item]] };
    const f = below ? await e.below(t, options) : e.visitor(t, options);
    if (below) e.stand(f, ...below);
    await e.useSlot(f, 1, loc, x, y);
    e.tick(f, 4);
    assert.deepEqual(slots(f, item), [true, false], name);
  }
  const cart = await e.below(t, { items: [[I.ELEMENTAL_METAL], [I.ELEMENTAL_METAL]] });
  e.stand(cart, 1953, 5147);
  await cart.connection.dispatch([{ type: "inventory_use_on", slot: 1, itemId: I.ELEMENTAL_METAL, target: { kind: "npc", id: e.cart(cart).getIndex() } }]);
  e.tick(cart, 3);
  assert.deepEqual([slots(cart, I.ELEMENTAL_METAL), e.bit(cart, "jig_state")], [[true, false], 1], "the cart");
  // Gone from its slot by the menu's choice: the other bar isn't worked.
  const f = await bench(t);
  f.p.getInventory().deleteAtSlot(3, 1);
  await choose(f);
  e.tick(f, 5);
  assert.deepEqual([holds(f, I.CRANE_CLAW), f.p.getInventory().getItems()[2]?.getId()], [0, I.ELEMENTAL_METAL], "the bench");
});

test("an overlay over the bench leaves the work alone, a window ends it", async (t) => {
  const OVERLAY = 1, MODAL = 0, MAIN_MODAL = (161 << 16) | 16, OVERLAYS = (161 << 16) | 3;
  for (const [target, group, type, count] of [[OVERLAYS, 90, OVERLAY, 1], [MAIN_MODAL, 259, MODAL, 0]]) {
    const f = await bench(t);
    await choose(f);
    e.tick(f, 1);
    f.p.getPacketSender().sendSubInterface(target, group, type);
    e.tick(f, 5);
    assert.equal(holds(f, I.CRANE_CLAW), count, `${group}`);
  }
});

test("the bench's menu gives nothing once its player, hammer or schematic is gone", async (t) => {
  const LOST = {
    hammer: (f) => f.p.getInventory().deleteNumber(I.HAMMER, 1), schematic: (f) => f.p.getInventory().deleteNumber(I.CRANE_SCHEMATIC, 1),
    level: (f) => f.p.getSkillManager().setCurrentLevels(core.Skill.SMITHING, 19, false),
    death: EXITS.death, teleport: EXITS.teleport, "a forced move": EXITS["a forced move"],
    "moved there and back": (f) => { const at = f.p.getLocation().clone(); f.p.moveTo(new core.Location(2720, 9889, 0)); f.p.moveTo(at); },
  };
  for (const [what, lose] of Object.entries(LOST)) {
    const f = await bench(t);
    await lose(f);
    await choose(f);
    assert.ok(!f.log.some(([, line]) => line === "anim 896"), what);
    e.tick(f, 4);
    assert.equal(holds(f, I.CRANE_CLAW), 0, what);
    assert.equal(f.p.getInventory().getAmount(I.ELEMENTAL_METAL) >= (what === "death" ? 0 : 2), true, what);
  }
});

// A spell's cast lets the work go on until the landing: elemental-workshop-i-shield holds that.
test("a hammering cut short by a death, a move, a forced move or a logout, or a Smithing boost that runs out, makes nothing", async (t) => {
  // One that ends where it began: only the move itself can stop the work.
  const inPlace = (f) => {
    const move = new core.ForceMovement(f.p.getLocation().clone(), new core.Location(0, 0), 0, 120, 0, -1);
    core.TaskManager.submit(new core.ForceMovementTask(f.p, 4, move));
  };
  for (const [exit, leave] of [["a forced move in place", inPlace], ...Object.entries(EXITS).filter(([name]) => name !== "teleport"), ["level", (f) => f.p.getSkillManager().setCurrentLevels(core.Skill.SMITHING, 19, false)]]) {
    const f = await bench(t);
    await choose(f);
    e.tick(f, 1);
    assert.ok(f.log.some(([, line]) => line === "anim 896"), "hammering");
    await leave(f);
    if (exit !== "logout") e.tick(f, 5);
    assert.equal(holds(f, I.CRANE_CLAW), 0, exit);
  }
});
