// Run after `yarn build`: node --test tests/shades-repair-capture.test.cjs
// Repairing Mort'ton's temple against rsprox.com ea2716803db74e4eaff10031ee015b01 (t18-t217) and
// 5da7a0577277491b8173df00b3aa4767 (t26-t231), rev 243, normal worlds. Real packets, real plugins, cache and map; the
// varps are decoded from the frames sent.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");

const INSIDE = [3505, 3316], WALL = [3504, 3316];
const RESOURCES = "shades-of-mortton:temple-resources", SANCTITY = "shades-of-mortton:sanctity-tenths";
const VARP_SMALL = 40, VARP_LARGE = 41, QUEST = 339, MULTI = 340, REPAIRED = 343, SHOWN_RESOURCES = 344, SHOWN_SANCTITY = 345;
/** What a build spends when every roll is 0. */
const SPENT = 7;
const NO_RETALIATE = "combat:no-retaliate";
const STATS_BUTTON = { type: "widget_action", widgetId: (387 << 16) | 1, groupId: 387, childId: 1, buttonNum: 1, simple: true };
let core, I, O;

before(async () => {
  h.key = "shades_of_mortton";
  await h.setup([[3506, 3316]]);
  // The dagger needs its equipment slot to be wielded.
  require("../plugins/items/ItemDefinitionLoader.plugin").register({ log() {}, onPlayerLogin() {}, registerContentEndpoint() {} });
  core = h.core;
  I = core.ItemIdentifiers;
  O = core.ObjectIdentifiers;
});
after(() => h.teardown());

function actor(t, { stage = 85, level = 61, tool = "FLAMTAER_HAMMER", sets = 0, resources = 0 } = {}) {
  const f = h.actor(t, { stage, done: ["priest_in_peril"], at: [...INSIDE, 0], items: tool ? [I[tool]] : [] });
  f.player.getSkillManager().setMaxLevels(core.Skill.CRAFTING, level);
  f.player.getSkillManager().setCurrentLevel(core.Skill.CRAFTING, level, false);
  if (sets) for (const [id, n] of [[I.LIMESTONE_BRICK, 1], [I.PLANK, 1], [I.SWAMP_PASTE, 5]]) f.player.getInventory().adds(id, n * sets);
  f.player.setAttribute(RESOURCES, resources);
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  f.varps = [];
  const session = f.player.getSession(), send = session.sendClientPacket.bind(session);
  session.sendClientPacket = (frame) => {
    if (frame[0] === VARP_SMALL || frame[0] === VARP_LARGE) f.varps.push([f.tick, frame.readUInt16BE(1), frame[0] === VARP_SMALL ? frame[3] : frame.readInt32BE(3)]);
    return send(frame);
  };
  return f;
}
/** The varps of these ids sent from a tick on, as [ticks after it, varp, value]; varp 340 as its varbit 11, the pool's units. */
const sent = (f, from, ...ids) => f.varps.filter(([tick, varp]) => tick >= from && ids.includes(varp))
  .map(([tick, varp, value]) => [tick - from, varp, varp === MULTI ? value >>> 14 : value]);
const altar = () => [O.BROKEN_FIRE_ALTAR, O.FIRE_ALTAR].find((id) => core.MapObjects.get(id, new core.Location(3506, 3316, 0), null));
const wallId = () => [...Array(11)].map((_, i) => O.BROKEN_WALL + i).find((id) => core.MapObjects.get(id, new core.Location(...WALL, 0), null));
const wallClick = () => ({ type: "object_option", id: wallId(), x: WALL[0], y: WALL[1], clickType: 1 });
async function click(f, packet = wallClick()) {
  await f.connection.dispatch([packet]);
  h.tick(f);
  return f.tick;
}
/** Every attempt's roll. */
function rolls(t, next) {
  const random = t.mock.method(Math, "random", next);
  t.after(() => random.mock.restore());
}
const xp = (f) => f.player.getSkillManager().getExperience(core.Skill.CRAFTING);
const units = (f) => Math.round(f.player.getAttribute(RESOURCES) * 150);
const reaches = (f, from) => f.animations.filter((a) => a.tick >= from).map((a) => [a.tick - from, a.id]);
/** The ticks on which `read` changed, from the click. */
function changes(f, from, read, count) {
  const at = [];
  for (let i = 0, last = read(f); i < count; i++) {
    h.tick(f);
    const now = read(f);
    if (now !== last) at.push(f.tick - from);
    last = now;
  }
  return at;
}

// First: the temple starts at 0%.
test("50 units repair 1%, whoever spends them: one set repairs 16% (from rsprox 1846, ours)", async (t) => {
  rolls(t, () => 0.8); // 40 units a build
  const repaired = (f) => f.player.getPacketSender().getVarp(REPAIRED);
  const first = actor(t, { resources: 100 }), f = actor(t, { sets: 1 });
  await click(first);
  h.ticks(first, 3);
  assert.deepEqual([units(first), repaired(f)], [14960, 0]);
  h.PM.emitPlayerLogout({ player: first.player, username: first.player.getUsername() });
  core.World.getPlayers().remove(first.player);
  await click(f);
  h.ticks(f, 5);
  assert.deepEqual([units(f), repaired(f)], [760, 1], "80 units, with those of the one who has left");
  h.ticks(f, 100);
  assert.deepEqual([units(f), repaired(f)], [0, 16], "840 units");
});

test("one click: the animation every tick, attempts at 3 and every 4 after, over at 101 (5da7a057 t26-t127, t130-t231)", async (t) => {
  rolls(t, () => 0);
  const f = actor(t, { resources: 100 });
  const at = await click(f);
  const builds = changes(f, at, units, 120);
  assert.deepEqual(builds, Array.from({ length: 25 }, (_, i) => 3 + 4 * i));
  const seen = reaches(f, at);
  assert.deepEqual(seen, [...Array.from({ length: 101 }, (_, i) => [i, 832]), [101, 65535]]);
  await click(f);
  h.ticks(f, 3);
  assert.equal(units(f), 15000 - 26 * SPENT, "the next click builds again");
});

test("a build takes one set of 800 units, and varbit 11 has both steps at once; the status waits for its refresh (ea271680 t23, 5da7a057 t29)", async (t) => {
  rolls(t, () => 0.8); // 41 of the 0 to 50 that Crafting 61 and the Flamtaer hammer give
  const f = actor(t, { sets: 3 });
  const gains = [], skills = f.player.getSkillManager(), add = skills.addExperiences.bind(skills);
  skills.addExperiences = (skill, amount) => { gains.push(amount); return add(skill, amount); };
  h.ticks(f, 8);
  f.player.setLocation(new core.Location(3506, 3300, 0));
  h.ticks(f, 2);
  f.player.setLocation(new core.Location(...INSIDE, 0)); // the repair opens the status again, as on a first one
  const at = await click(f);
  assert.deepEqual([units(f), sent(f, at, MULTI)], [0, []], "nothing is taken by the click");
  const steps = [];
  for (let i = 0; i < 4; i++) {
    h.ticks(f, i === 0 ? 3 : 4);
    steps.push([f.tick - at, units(f), f.player.getInventory().getAmount(I.SWAMP_PASTE), f.player.getAttribute(SANCTITY)]);
  }
  assert.deepEqual(steps, [[3, 760, 10, 14.29], [7, 1520, 5, 28.58], [11, 2280, 0, 42.87], [15, 2240, 0, 57.16]]);
  assert.deepEqual(gains, [20, 20, 20, 20]);
  h.ticks(f, 2);
  assert.deepEqual(sent(f, at, MULTI), [
    [3, MULTI, 800], [3, MULTI, 760], [7, MULTI, 1560], [7, MULTI, 1520], [11, MULTI, 2320], [11, MULTI, 2280], [15, MULTI, 2240],
  ]);
  assert.deepEqual(sent(f, at, SHOWN_RESOURCES), [[5, SHOWN_RESOURCES, 5], [9, SHOWN_RESOURCES, 10], [13, SHOWN_RESOURCES, 15], [17, SHOWN_RESOURCES, 14]]);
  assert.deepEqual(sent(f, at, SHOWN_SANCTITY), [[5, SHOWN_SANCTITY, 1], [9, SHOWN_SANCTITY, 2], [13, SHOWN_SANCTITY, 4], [17, SHOWN_SANCTITY, 5]]);
});

test("a login sends the pool and the cure bits together in varp 340", (t) => {
  const f = actor(t, { resources: 40 });
  f.player.setAttribute("shades-of-mortton:made-perm-serum", true);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
  const value = f.varps.filter(([, varp]) => varp === MULTI).at(-1)[2];
  assert.deepEqual([value >>> 14, value & 128], [6000, 128]);
});

test("a build's roll goes to half of Crafting with the hammer's 40, and is 7 at least; half of it is experience and 28 are 1% sanctity (1846, ea271680, 5da7a057)", async (t) => {
  let roll;
  rolls(t, () => roll);
  // 0.829 is just under the chance of a build.
  for (const [level, tool, rolled, spent] of [
    [84, "FLAMTAER_HAMMER", 0.829, 52], [72, "FLAMTAER_HAMMER", 0.829, 47], [61, "FLAMTAER_HAMMER", 0.829, 42],
    [84, "FLAMTAER_HAMMER", 0.11, 7], [84, "FLAMTAER_HAMMER", 0.13, 8], [84, "HAMMER", 0.829, 35], [20, "HAMMER", 0.829, 9],
    [84, "FLAMTAER_HAMMER", 0.831, 0],
  ]) {
    roll = rolled;
    const f = actor(t, { level, tool, resources: 100 }), before = xp(f);
    await click(f);
    h.ticks(f, 3);
    assert.deepEqual([15000 - units(f), xp(f) - before], [spent, Math.floor(spent / 2)], `${tool} at ${level}, ${roll}`);
    assert.equal(f.player.getAttribute(SANCTITY) ?? 0, Math.round(spent * 1000 / 28) / 100);
  }
});

test("a Flamtaer bracelet helps with three builds in four: twice the sanctity, for a charge (rsprox 1846 t9086-t9095)", async (t) => {
  let roll;
  rolls(t, () => roll);
  for (const [rolled, spent, sanctity, lines] of [[0.74, 46, 32.86, 1], [0.76, 47, 16.79, 0]]) {
    roll = rolled;
    const f = actor(t, { level: 84, resources: 100 });
    f.player.getEquipment().setItem(core.Equipment.HANDS_SLOT, new core.Item(I.FLAMTAER_BRACELET));
    await click(f);
    h.ticks(f, 3);
    assert.deepEqual([15000 - units(f), f.player.getAttribute(SANCTITY)], [spent, sanctity]);
    assert.equal(f.messages.filter((m) => /helps you build/.test(m.text)).length, lines);
  }
});

test("a failed attempt takes and gives nothing", async (t) => {
  rolls(t, () => 0.99);
  const f = actor(t, { sets: 1 });
  const before = xp(f);
  await click(f);
  h.ticks(f, 20);
  assert.equal(units(f), 0);
  assert.equal(xp(f), before);
  assert.equal(f.player.getInventory().getAmount(I.LIMESTONE_BRICK), 1);
});

test("clicking the wall again does not hurry the attempts, not even twice in a tick, and the time starts over", async (t) => {
  rolls(t, () => 0);
  const f = actor(t, { resources: 100 });
  const at = await click(f);
  const builds = [];
  let last = units(f);
  for (let i = 0; i < 40; i++) {
    await f.connection.dispatch(i % 2 ? [wallClick(), wallClick()] : [wallClick()]);
    h.tick(f);
    if (units(f) !== last) builds.push(f.tick - at);
    last = units(f);
  }
  assert.deepEqual(builds, [3, 7, 11, 15, 19, 23, 27, 31, 35, 39]);
  assert.equal(changes(f, at, units, 120).at(-1), 135, "25 more attempts, less the one under way");
});

test("walking, stepping off and back, being moved, another click, death and logout each end the building", async (t) => {
  rolls(t, () => 0);
  const ends = {
    walk: (f) => f.connection.dispatch([{ type: "move", worldX: INSIDE[0], worldY: INSIDE[1] - 1, modifierFlags: 0, run: false }]),
    "off and back by the keys": async (f) => {
      for (const y of [INSIDE[1] - 1, INSIDE[1]]) {
        await f.connection.dispatch([{ type: "move", worldX: INSIDE[0], worldY: y, modifierFlags: 0, run: false }]);
        h.tick(f);
      }
      assert.ok(f.player.getLocation().equals(new core.Location(...INSIDE, 0)));
    },
    "there and back": (f) => { f.player.setLocation(new core.Location(INSIDE[0], INSIDE[1] - 1, 0)); h.tick(f); f.player.setLocation(new core.Location(...INSIDE, 0)); },
    teleport: (f) => f.player.moveTo(new core.Location(3222, 3218, 0)),
    "another click": (f) => f.connection.dispatch([{ type: "object_option", id: altar(), x: 3506, y: 3316, clickType: 1 }]),
    "an item used on the altar (ea271680 t217)": (f) => f.connection.dispatch([{ type: "inventory_use_on", slot: 0, itemId: I.FLAMTAER_HAMMER, target: { kind: "loc", id: altar(), x: 3506, y: 3316 } }]),
    death: (f) => f.player.setHitpoints(0),
    "cancelTasks(index)": (f) => core.TaskManager.cancelTasks(f.player.getIndex()),
    logout: (f) => f.player.setRegistered(false),
  };
  for (const [name, end] of Object.entries(ends)) {
    const f = actor(t, { resources: 100 });
    await click(f);
    h.ticks(f, 4);
    assert.equal(units(f), 14993, name);
    await end(f);
    h.ticks(f, 12);
    assert.equal(units(f), 14993, `${name} ends it`);
    if (name === "logout") f.player.setRegistered(true);
    if (!f.player.getLocation().equals(new core.Location(...INSIDE, 0)) || name === "death") continue;
    const at = await click(f);
    assert.deepEqual(changes(f, at, units, 8), [3, 7], `${name}: the next click starts afresh`);
  }
});

test("View equipment stats, an item and an attack each end the building; the next click waits its 3 ticks again", async (t) => {
  rolls(t, () => 0);
  const slot = (f, id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);
  const ends = {
    "View equipment stats": (f) => STATS_BUTTON,
    "an item": (f) => ({ type: "inventory_action", itemId: I.BRONZE_DAGGER, slot: slot(f, I.BRONZE_DAGGER), widgetId: 3214, option: "Wield" }),
    "an attack": (f) => ({ type: "npc_option", index: h.spawn(f, core.NpcIdentifiers.LOAR_SHADE, [3506, 3316, 0]).getIndex(), clickType: 2 }),
  };
  for (const [name, packet] of Object.entries(ends)) {
    const f = actor(t, { resources: 100 });
    f.player.getInventory().adds(I.BRONZE_DAGGER, 1);
    await click(f);
    h.ticks(f, 1);
    // The attempt would be 2 ticks on.
    await f.connection.dispatch([packet(f)]);
    h.tick(f);
    f.connection.player.getPacketSender().sendInterfaceRemoval();
    assert.equal(units(f), 15000, name);
    const at = await click(f);
    assert.deepEqual(changes(f, at, units, 8), [3, 7], name);
    const g = actor(t, { resources: 100 });
    g.player.getInventory().adds(I.BRONZE_DAGGER, 1);
    await click(g);
    h.ticks(g, 1);
    await g.connection.dispatch([packet(g)]);
    h.ticks(g, 12);
    assert.equal(units(g), 15000, `${name} ends it`);
  }
});

test("the hammer dropped, or the pool and the materials used up, ends it with its line", async (t) => {
  rolls(t, () => 0);
  const f = actor(t, { resources: 100 });
  await click(f);
  h.ticks(f, 4);
  f.player.getInventory().delete(I.FLAMTAER_HAMMER, 1);
  h.ticks(f, 8);
  assert.equal(units(f), 14993);
  assert.ok(f.messages.some((m) => m.text === "You need a hammer to repair this temple."));
  const g = actor(t, { resources: 10 / 150 });
  await click(g);
  h.ticks(g, 20);
  assert.equal(units(g), 3, "one build, and not enough left for another");
  assert.ok(g.messages.some((m) => m.text === "You have run out of building resources."));
  assert.equal(g.animations.at(-1).id, 65535);
});

test("a full pool takes no set, and one under 100% takes one even past it (rsprox 1846 t9159, t9231)", async (t) => {
  rolls(t, () => 0);
  for (const [start, paste, left] of [[15000, 5, 14993], [14986, 0, 15779], [14200, 0, 14993]]) {
    const f = actor(t, { sets: 1, resources: start / 150 });
    await click(f);
    h.ticks(f, 3);
    assert.deepEqual([f.player.getInventory().getAmount(I.SWAMP_PASTE), units(f)], [paste, left]);
  }
});

test("a build that finds the pool full says so once as a game message and takes no set; a set going in again lets it say so again (rsprox 1846 t9159-t9239)", async (t) => {
  let roll = 0.99;
  rolls(t, () => roll);
  const f = actor(t, { sets: 2, resources: 15014 / 150 });
  const at = await click(f);
  h.ticks(f, 3);
  roll = 0;
  const steps = [];
  for (let i = 0; i < 5; i++) {
    h.ticks(f, 4);
    steps.push([f.tick - at, units(f), f.player.getInventory().getAmount(I.SWAMP_PASTE)]);
  }
  assert.deepEqual(steps, [[7, 15007, 10], [11, 15000, 10], [15, 14993, 10], [19, 15786, 5], [23, 15779, 5]]);
  const told = f.messages.filter((m) => m.text === "Your temple repair resource pool is full.");
  assert.deepEqual(told.map((m) => [m.tick - at, m.type]), [[7, undefined], [23, undefined]], "not on the failed attempt at 3, once per full spell");
  // Varbit 10970 is varp 340's bit 31, sent with the pool it goes with.
  const multi = f.varps.filter(([tick, varp]) => tick >= at && varp === MULTI)
    .map(([tick, , value]) => [tick - at, value >>> 31, (value >>> 14) & 0x3fff]);
  assert.deepEqual(multi, [[7, 1, 15007], [11, 1, 15000], [15, 1, 14993], [19, 0, 15793], [19, 0, 15786], [23, 1, 15779]]);
});

test("at stage 50 the first build moves the quest to 55, between the set and what is spent, not the click (t23, t29)", async (t) => {
  rolls(t, () => 0);
  const f = actor(t, { stage: 50, sets: 1 });
  const at = await click(f);
  assert.equal(h.stage(f), 50);
  h.ticks(f, 3);
  assert.deepEqual(sent(f, at, QUEST, MULTI).slice(0, 3), [[3, MULTI, 800], [3, QUEST, 55], [3, MULTI, 793]]);
});

/** The whole world's tick, so NPCs fight and hits land. */
function worldTick(f) {
  f.tick++;
  core.World.process();
}

test("a shade attacking throughout does not end the building, auto-retaliate on; after it the builder strikes back (ea271680 t42-t110, t134-t136)", async (t) => {
  rolls(t, () => 0);
  const f = actor(t, { resources: 100 });
  const { player } = f;
  player.setAutoRetaliate(true);
  const shade = h.spawn(f, core.NpcIdentifiers.LOAR_SHADE, [INSIDE[0] + 1, INSIDE[1], 0]);
  const hits = [];
  const retaliate = core.CombatFactory.handleRetaliation;
  t.mock.method(core.CombatFactory, "handleRetaliation", function (attacker, target, ...rest) {
    if (target === player) hits.push(f.tick);
    return retaliate.call(this, attacker, target, ...rest);
  });
  const at = await click(f);
  shade.getCombat().attack(player);
  const builds = [];
  for (let last = units(f); f.tick - at < 101;) {
    worldTick(f);
    if (units(f) !== last) builds.push(f.tick - at);
    last = units(f);
    if (f.tick - at < 101) assert.equal(player.getCombat().getTarget() == null, true, `turns on it ${f.tick - at} ticks in`);
  }
  assert.ok(hits.filter((tick) => tick > at && tick < at + 97).length >= 8, `hits at ${hits.map((tick) => tick - at)}`);
  assert.deepEqual(builds, Array.from({ length: 25 }, (_, i) => 3 + 4 * i));
  assert.equal(new Set(f.animations.filter((a) => a.id === 832 && a.tick >= at).map((a) => a.tick)).size, 101);
  for (let i = 0; i < 12 && !player.getCombat().getTarget(); i++) worldTick(f);
  assert.equal(player.getCombat().getTarget() === shade, true, "strikes back");
});

test("each way out of the building lets the player fight back again, and so does the login after a save made in the middle of it", async (t) => {
  rolls(t, () => 0);
  const ends = {
    "a walk": (f) => f.connection.dispatch([{ type: "move", worldX: INSIDE[0], worldY: INSIDE[1] - 1, modifierFlags: 0, run: false }]),
    "a full stop": (f) => f.connection.dispatch([STATS_BUTTON]),
    "an Attack click": (f) => f.connection.dispatch([{ type: "npc_option", index: h.spawn(f, core.NpcIdentifiers.LOAR_SHADE, [3506, 3316, 0]).getIndex(), clickType: 2 }]),
    "being moved": (f) => f.player.moveTo(new core.Location(3222, 3218, 0)),
    death: (f) => f.player.setHitpoints(0),
    "its end": (f) => h.ticks(f, 101),
  };
  for (const [name, end] of Object.entries(ends)) {
    const f = actor(t, { resources: 100 });
    await click(f);
    h.ticks(f, 4);
    await click(f);
    h.ticks(f, 2);
    assert.equal(f.player.hasFlag(NO_RETALIATE), true, name);
    await end(f);
    h.ticks(f, 2);
    assert.equal(f.player.hasFlag(NO_RETALIATE), false, name);
    if (name === "an Attack click") assert.equal(f.player.getCombat().getTarget() != null, true, "the click's own attack stands");
  }
  const f = actor(t, { resources: 100 });
  await click(f);
  const saved = PlayerSave.fromPlayer(f.player);
  const next = actor(t);
  saved.applyToPlayer(next.player);
  assert.equal(next.player.hasFlag(NO_RETALIATE), true, "flags are saved");
  h.PM.emitPlayerLogin({ player: next.player, username: next.player.getUsername(), isNewAccount: false });
  assert.equal(next.player.hasFlag(NO_RETALIATE), false);
});

test("the home teleport ends the building at once and nothing covers its cast; a wall clicked during it ends the cast and builds", async (t) => {
  rolls(t, () => 0);
  const { widgetId } = core.CacheDefinitions.getSpellByName("Lumbridge Home Teleport");
  const f = actor(t, { resources: 100 });
  await click(f);
  h.ticks(f, 4);
  const at = await click(f, { type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 0xffff, slot: -1, buttonNum: 1 });
  h.ticks(f, 8);
  assert.equal(units(f), 14993);
  const seen = () => f.animations.filter((a) => a.tick > at).map((a) => a.id).filter((id) => id !== 65535 && id !== -1);
  assert.deepEqual(seen(), [4847, 4850]);
  // As a click on a tree does (docs/interface-interruption.md).
  await f.connection.dispatch([wallClick()]);
  h.ticks(f, 22);
  assert.equal(units(f) < 15000 - SPENT, true, "it builds");
  assert.deepEqual([...new Set(seen())], [4847, 4850, 832]);
  assert.equal(f.player.getLocation().getX() > 3300, true, "it never lands");
});

test("a lost connection in the middle of it: the world removes the player and nothing more is built", async (t) => {
  rolls(t, () => 0);
  const f = actor(t, { resources: 100 });
  await click(f);
  h.ticks(f, 4);
  f.connection.cleanup("socket_close");
  for (let i = 0; i < 3 && !f.player.hasLeftWorld(); i++) worldTick(f);
  assert.equal(f.player.hasLeftWorld(), true);
  const left = units(f);
  for (let i = 0; i < 12; i++) worldTick(f);
  assert.equal(units(f), left);
});

test("building ended and started again on the tick of an attempt keeps the 4 ticks between attempts", async (t) => {
  rolls(t, () => 0);
  const f = actor(t, { resources: 100 });
  const at = [];
  for (let i = 0; i < 24; i++) {
    const was = xp(f);
    if (i === 0 || i % 4 === 3) await f.connection.dispatch([STATS_BUTTON, wallClick()]);
    h.tick(f);
    if (xp(f) > was) at.push(i);
  }
  assert.deepEqual(at, [3, 7, 11, 15, 19, 23]);
});
