// From server/: node --test tests/legends-quest-caves.test.cjs (after yarn build).
//
// The shaman's caves of Legends' Quest against the user's capture "Legends' Quest" (rev 243) and the
// Wiki: message text and kind, boxes and menus, the tick each step lands on, tiles, loc changes, items
// and XP. Clicks go through the real packet path. Ticks in the comments are the capture's.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const { before, after, test } = require("node:test");
const H = require("./between-a-rock-harness.cjs");
const QuestRuntime = require("../plugins/quests/QuestRuntime");
const { createCommon, STAGE, LOC, ITEM, ATTR, VARP } = require("../plugins/quests/legendsquest/Common.LegendsQuest");
const Caves = require("../plugins/quests/legendsquest/Caves.LegendsQuest");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");

const { TEXT } = Caves;
const BUSY = 12393;
const BOOK_TITLE = (392 << 16) | 6;
const BOOK_LEFT = (392 << 16) | 44;

// Until the quest's entry file registers this unit, the test stands in for it: the old single-file plugin
// would answer the same clicks. With the unit in the entry file, the real one is used as it is.
const ENTRY = require.resolve("../plugins/quests/quests/LegendsQuest.Quest.js");
const STAND_IN = !/legendsquest\/Caves\.LegendsQuest/.test(fs.readFileSync(ENTRY, "utf8"));
let standInCommon = null;
if (STAND_IN) {
  const entry = new Module(ENTRY);
  entry.filename = ENTRY;
  entry.loaded = true;
  entry.exports = function registerLegendsQuestStandIn(api) {
    const common = createCommon(api);
    common.setQuest(QuestRuntime.registerQuest(api, {
      key: "legends_quest", name: "Legends' Quest", varpId: VARP, startedValue: STAGE.STARTED,
      completionValue: STAGE.COMPLETE, questPoints: 4, buildJournal: () => [],
    }));
    Caves.register(api, common);
    standInCommon = common;
  };
  require.cache[ENTRY] = entry;
}

let core;
const quest = () => QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === "legends_quest");

before(async () => {
  core = await H.boot();
  for (const [x, y] of [[2760, 9280], [2760, 9340], [2810, 9280], [2810, 9340], [2377, 4712], [2781, 2934], [3190, 3425]]) {
    core.RegionManager.loadMapFiles(x, y);
  }
});
after(() => H.shutdown());

function player(t, { stage = STAGE.VESSEL, at, items = [], attributes = {}, random } = {}) {
  const f = H.actor(t, { at, items });
  f.spam = [];
  f.says = [];
  f.talks = [];
  f.arrivals = 0;
  f.sounds = [];
  const sender = f.player.getPacketSender();
  const typed = sender.sendTypedMessage.bind(sender);
  sender.sendTypedMessage = (type, text, ...rest) => {
    if (type === core.ChatType.SPAM) f.spam.push({ tick: f.tick, text });
    return typed(type, text, ...rest);
  };
  const effect = sender.sendSoundEffect.bind(sender);
  sender.sendSoundEffect = (id, ...rest) => { f.sounds.push({ tick: f.tick, id }); return effect(id, ...rest); };
  const force = f.player.forceChat.bind(f.player);
  f.player.forceChat = (text, ...rest) => { f.says.push({ tick: f.tick, text }); return force(text, ...rest); };
  const skills = f.player.getSkillManager();
  for (const name of ["HITPOINTS", "AGILITY", "MINING", "STRENGTH", "THIEVING", "MAGIC", "PRAYER", "SMITHING"]) {
    skills.setMaxLevels(core.Skill[name], 80);
    skills.setCurrentLevel(core.Skill[name], 80, false);
  }
  if (stage) quest().setStage(f.player, stage);
  for (const [key, value] of Object.entries(attributes)) f.player.setAttribute(key, value);
  if (random !== undefined) {
    const original = Math.random;
    Math.random = () => random;
    t.after(() => { Math.random = original; });
  }
  if (STAND_IN) {
    standInCommon.units.talk = { investigateFireWall: (who, object, context) => { if (who === f.player) f.talks.push({ tick: f.tick, id: object.getId(), ...context }); } };
    standInCommon.units.lower = { arrive: (who) => { if (who === f.player) f.arrivals++; } };
  }
  H.tick(f);
  return f;
}

const at = (f) => H.xy(f.player.getLocation()).slice(0, 2);
/** Game messages without the music tracks a first visit unlocks. */
const msgs = (f) => f.messages.filter((m) => !m.text.startsWith("You have unlocked a new music track"));
const texts = (f) => msgs(f).map((m) => m.text);
const tickOf = (f, text) => msgs(f).find((m) => m.text === text)?.tick;
const busyValues = (f) => H.callsNamed(f, "sendVarbit").filter((c) => c.args[0] === BUSY).map((c) => [c.tick, c.args[1]]);
const shownLocs = (f) => H.callsNamed(f, "sendObject").map((c) => ({ tick: c.tick, id: c.args[0].getId(), at: H.xy(c.args[0].getLocation()).slice(0, 2), type: c.args[0].getType(), face: c.args[0].getFace() }));
const count = (f, id) => f.player.getInventory().getAmount(id);
const level = (f, name) => f.player.getSkillManager().getCurrentLevel(core.Skill[name]);
const box = (f) => H.shown(f)?.text;
const seen = (f) => msgs(f).length + f.spam.length + f.talks.length + f.animations.length + (H.shown(f) ? 1 : 0);

function clickType(id, option) {
  const options = core.ObjectDefinition.forId(id).getInteractions() ?? [];
  const index = options.findIndex((entry) => entry?.toLowerCase() === option.toLowerCase());
  assert.ok(index >= 0, `${id} has "${option}" in ${JSON.stringify(options)}`);
  return index + 1;
}

/** Clicks and plays ticks until the handler has answered (the walk to the loc is the engine's). */
async function click(f, id, tile, option, limit = 8) {
  const start = seen(f);
  await f.connection.dispatch([{ type: "object_option", id, x: tile[0], y: tile[1], clickType: clickType(id, option) }]);
  for (let i = 0; i < limit && seen(f) === start; i++) H.tick(f);
  assert.notEqual(seen(f), start, `${id} ${option} answered`);
  return f.tick;
}

async function useOn(f, itemId, id, tile, limit = 8) {
  const start = seen(f);
  const slot = f.player.getInventory().getSlotForItemId(itemId);
  await f.connection.dispatch([{ type: "item_on_object", objectId: id, x: tile[0], y: tile[1], itemId, slot, widgetId: core.Inventory.INTERFACE_ID }]);
  for (let i = 0; i < limit && seen(f) === start; i++) H.tick(f);
  return f.tick;
}

function assertFree(f) {
  assert.equal(f.player.getAttribute("agility.obstacle") ?? null, null, "not busy");
  assert.equal(f.player.getMovementQueue().isMovementBlocked?.() ?? false, false, "free to walk on");
}

// ---- the way out and the shaman's room ---------------------------------------------------------------------

test("cave exit: the message, then the jungle three ticks later (t1651-1654)", async (t) => {
  const f = player(t, { at: [2773, 9341, 0] });
  const tick = await click(f, LOC.CAVE_EXIT_R, [2773, 9342], "Walk through");
  assert.deepEqual(texts(f), [TEXT.EXIT]);
  H.ticks(f, 2);
  assert.deepEqual(at(f), [2773, 9341]);
  H.tick(f);
  assert.equal(f.tick, tick + 3);
  assert.deepEqual(H.xy(f.player.getLocation()), Caves.JUNGLE_LANDING);
  assert.deepEqual(busyValues(f).map((entry) => entry[1]), [1, 0]);
  assertFree(f);
});

test("the table, bed, crate and desk each give their paper once while it is held (Wiki)", async (t) => {
  const f = player(t, { at: [2785, 9333, 0] });
  await click(f, LOC.TABLE, [2784, 9333], "Search");
  assert.equal(box(f), TEXT.TABLE);
  assert.equal(count(f, ITEM.SCRIBBLED_NOTE), 1);
  await H.finishChat(f);
  await click(f, LOC.TABLE, [2784, 9333], "Search");
  assert.deepEqual(texts(f), [TEXT.NOTHING_ELSE]);
  assert.equal(count(f, ITEM.SCRIBBLED_NOTE), 1);

  await click(f, LOC.BED, [2782, 9330], "Search", 20);
  assert.deepEqual(texts(f).slice(1), TEXT.BED);
  assert.equal(count(f, ITEM.SCRUMPLED_NOTE), 1);

  f.player.moveTo(new core.Location(2797, 9322, 0));
  H.tick(f);
  await click(f, LOC.CRATE, [2797, 9321], "Search");
  assert.equal(texts(f).at(-1), TEXT.CRATE);
  assert.equal(box(f), TEXT.CRATE_FOUND);
  assert.equal(count(f, ITEM.SCRAWLED_NOTE), 1);
  await H.finishChat(f);
  await click(f, LOC.CRATE, [2797, 9321], "Search");
  assert.equal(texts(f).at(-1), TEXT.CRATE_EMPTY);

  f.player.moveTo(new core.Location(2794, 9328, 0));
  H.tick(f);
  await click(f, LOC.DESK, [2794, 9327], "Search");
  assert.equal(box(f), TEXT.DESK);
  assert.equal(count(f, ITEM.SHAMANS_TOME), 1);
  await H.finishChat(f);
  await click(f, LOC.DESK, [2794, 9327], "Search");
  assert.equal(box(f), TEXT.DESK_EMPTY);
});

test("the notes and the tome read as the Wiki has them", async (t) => {
  const f = player(t, { items: [ITEM.SCRAWLED_NOTE, ITEM.SCRIBBLED_NOTE, ITEM.SCRUMPLED_NOTE, ITEM.SHAMANS_TOME] });
  await H.itemOption(f, ITEM.SCRAWLED_NOTE, "Read");
  assert.deepEqual(texts(f), [TEXT.DECODE]);
  for (const text of TEXT.SCRAWLED) { assert.equal(box(f), text); await H.continueLine(f); }
  assert.equal(texts(f).at(-1), TEXT.SCRAWLED_END);
  assert.equal(H.shown(f), null);

  await H.itemOption(f, ITEM.SCRIBBLED_NOTE, "Read");
  assert.deepEqual(texts(f).slice(2), TEXT.DECODE_SPLIT);
  for (const text of TEXT.SCRIBBLED) { assert.equal(box(f), text); await H.continueLine(f); }
  assert.equal(texts(f).at(-1), TEXT.SCRIBBLED_END);

  await H.itemOption(f, ITEM.SCRUMPLED_NOTE, "Read");
  assert.equal(box(f), TEXT.SCRUMPLED);
  await H.finishChat(f);
  await H.itemOption(f, ITEM.SHAMANS_TOME, "Read");
  assert.equal(box(f), TEXT.TOME);
  await H.continueLine(f);
  assert.equal(box(f), TEXT.TOME_TEXT);
});

test("the buried skeleton: the box, then the line (Wiki)", async (t) => {
  const f = player(t, { at: [2780, 9284, 0] });
  await click(f, LOC.BURIED_SKELETON, [2779, 9284], "Search", 20);
  assert.equal(box(f), TEXT.SKELETON);
  await H.continueLine(f);
  assert.deepEqual(texts(f), [TEXT.SKELETON_NOTHING]);
});

// ---- the fire wall -----------------------------------------------------------------------------------------

test("Touch before the demon: two ticks to the heat, two more to 'Whew!' (t1545-1549)", async (t) => {
  const f = player(t, { stage: STAGE.FOUND_CAVE, at: [2790, 9334, 0], random: 0.9 });
  const tick = await click(f, LOC.FIRE_WALL_STRAIGHT, [2790, 9333], "Touch");
  assert.deepEqual(msgs(f).map((m) => [m.tick - tick, m.text]), [[0, TEXT.TOUCH]]);
  H.ticks(f, 4);
  assert.deepEqual(msgs(f).map((m) => [m.tick - tick, m.text]), [[0, TEXT.TOUCH], [2, TEXT.TOUCH_HEAT], [2, TEXT.TOUCH_SAFE]]);
  assert.deepEqual(f.says.map((s) => [s.tick - tick, s.text]), [[4, "Whew!"]]);
  assert.deepEqual(busyValues(f), [[tick, 1], [tick + 4, 0]]);
  assert.equal(level(f, "HITPOINTS"), 80);
  assertFree(f);
});

test("Touch can burn (Wiki): the burn line, damage and 'Ouch!'", async (t) => {
  const f = player(t, { stage: STAGE.FOUND_CAVE, at: [2790, 9334, 0], random: 0 });
  await click(f, LOC.FIRE_WALL_STRAIGHT, [2790, 9333], "Touch");
  H.ticks(f, 5);
  assert.deepEqual(texts(f), [TEXT.TOUCH, TEXT.TOUCH_HEAT, TEXT.TOUCH_BURN]);
  assert.deepEqual(f.says.map((s) => s.text), ["Ouch!"]);
  assert.ok(level(f, "HITPOINTS") < 80, "burnt");
});

test("Investigate before the demon is the conversation's; nothing here answers", async (t) => {
  const f = player(t, { stage: STAGE.FOUND_CAVE, at: [2790, 9334, 0] });
  await f.connection.dispatch([{ type: "object_option", id: LOC.FIRE_WALL_STRAIGHT, x: 2790, y: 9333, clickType: clickType(LOC.FIRE_WALL_STRAIGHT, "Investigate") }]);
  H.ticks(f, 3);
  assert.deepEqual(texts(f), []);
  if (STAND_IN) assert.deepEqual(f.talks.map((entry) => [entry.id, entry.inside]), [[LOC.FIRE_WALL_STRAIGHT, false]]);
});

test("the blessed bowl's water on a wall: onto its tile, the splash two ticks on, the step in (t3351-3354)", async (t) => {
  const f = player(t, { stage: STAGE.SACRED_WATER, at: [2790, 9334, 0], items: [ITEM.BLESSED_BOWL_PURE] });
  await useOn(f, ITEM.BLESSED_BOWL_PURE, LOC.FIRE_WALL_STRAIGHT, [2790, 9333]);
  for (let i = 0; i < 6 && !texts(f).length; i++) H.tick(f);
  const tick = tickOf(f, TEXT.SPLASH);
  assert.ok(tick, "splashed");
  assert.deepEqual(texts(f), [TEXT.SPLASH]);
  assert.deepEqual(at(f), [2790, 9332], "across on the splash's tick");
  assert.deepEqual(f.animations.filter((a) => a.id === 832).map((a) => a.tick), [tick]);
  assert.deepEqual(shownLocs(f).filter((loc) => loc.tick === tick), [{ tick, id: LOC.INVISWALL, at: [2790, 9333], type: 0, face: 3 }]);
  H.tick(f);
  assert.deepEqual(shownLocs(f).filter((loc) => loc.tick === tick + 1), [{ tick: tick + 1, id: LOC.FIRE_WALL_STRAIGHT, at: [2790, 9333], type: 0, face: 3 }]);
  assert.equal(count(f, ITEM.BLESSED_BOWL_PURE), 1, "the bowl keeps its water");
  assertFree(f);
});

test("the bowl from inside leads out onto the wall's tile, and a bucket only steams (Ours, Wiki)", async (t) => {
  const f = player(t, { stage: STAGE.SACRED_WATER, at: [2790, 9332, 0], items: [ITEM.BLESSED_BOWL_PURE, 1929] });
  await useOn(f, 1929, LOC.FIRE_WALL_STRAIGHT, [2790, 9333]);
  assert.deepEqual(texts(f), TEXT.BUCKET);
  assert.deepEqual(at(f), [2790, 9332]);
  await useOn(f, ITEM.BLESSED_BOWL_PURE, LOC.FIRE_WALL_STRAIGHT, [2790, 9333]);
  for (let i = 0; i < 6 && !tickOf(f, TEXT.SPLASH); i++) H.tick(f);
  assert.deepEqual(at(f), [2790, 9333]);
});

test("after the demon the flames let the player through, out and in, on the click's tick (t3724, t6292)", async (t) => {
  const f = player(t, { stage: STAGE.DEMON_FIRE, at: [2790, 9332, 0] });
  const tick = await click(f, LOC.FIRE_WALL_STRAIGHT, [2790, 9333], "Touch");
  assert.deepEqual(msgs(f).map((m) => [m.tick, m.text]), TEXT.PROTECTED.map((text) => [tick, text]));
  assert.deepEqual(at(f), [2790, 9334], "two tiles in the one tick");
  H.ticks(f, 2);
  assert.deepEqual(busyValues(f), [[tick, 1], [tick + 2, 0]]);
  assertFree(f);

  f.player.moveTo(new core.Location(2788, 9331, 0));
  H.tick(f);
  f.messages.length = 0;
  await click(f, LOC.FIRE_WALL_STRAIGHT, [2788, 9331], "Investigate");
  assert.deepEqual(texts(f), TEXT.PROTECTED);
  assert.deepEqual(at(f), [2789, 9331]);
  assert.deepEqual(f.talks, [], "not the conversation's any more");
});

test("after the demon a diagonal wall is walked through to the tile past it (t6478)", async (t) => {
  const f = player(t, { stage: STAGE.DEMON_FIRE, at: [2791, 9332, 0] });
  await click(f, LOC.FIRE_WALL_DIAGONAL, [2791, 9333], "Touch");
  assert.deepEqual(texts(f), TEXT.PROTECTED);
  assert.deepEqual(at(f), [2790, 9334]);
});

test("the unit offers insideOctagram and leapOut to the conversation (Wiki lines)", async (t) => {
  if (!STAND_IN) return t.skip("reads the stand-in's units");
  const f = player(t, { stage: STAGE.MET_UNGADULU, at: [2790, 9332, 0] });
  const { caves } = standInCommon.units;
  assert.equal(caves.insideOctagram(f.player), true);
  assert.equal(caves.leapOut(f.player), true);
  H.ticks(f, 8);
  assert.deepEqual(texts(f), TEXT.LEAP);
  assert.deepEqual(at(f), Caves.LEAP_LANDING);
  assert.equal(caves.insideOctagram(f.player), false);
  assertFree(f);
});

// ---- the marked wall ---------------------------------------------------------------------------------------

test("marked wall, Use before the runes: two lines a tick apart (t2211-2212)", async (t) => {
  const f = player(t, { at: [2780, 9306, 0] });
  const tick = await click(f, LOC.MARKED_WALL, [2779, 9305], "Use");
  H.tick(f);
  assert.deepEqual(msgs(f).map((m) => [m.tick - tick, m.text]), [[0, TEXT.WALL_USE[0]], [1, TEXT.WALL_USE[1]]]);
  assertFree(f);
});

test("marked wall, Search: the find, the menu, the riddle or not (t2220-2231)", async (t) => {
  const f = player(t, { at: [2780, 9306, 0] });
  await click(f, LOC.MARKED_WALL, [2779, 9305], "Search");
  assert.deepEqual(texts(f), [TEXT.WALL_SEARCH]);
  assert.equal(box(f), TEXT.WALL_FOUND);
  await H.continueLine(f);
  assert.deepEqual([H.shown(f).title, H.shown(f).text], [TEXT.WALL_MENU_TITLE, TEXT.WALL_MENU.join(" | ")]);
  await H.choose(f, TEXT.WALL_MENU[1]);
  assert.equal(box(f), TEXT.WALL_NO);
  await H.finishChat(f);
  await click(f, LOC.MARKED_WALL, [2779, 9305], "Search");
  await H.continueLine(f);
  await H.choose(f, TEXT.WALL_MENU[0]);
  assert.equal(box(f), TEXT.RIDDLE);
});

test("the five runes in order, each with its box a tick later, then the doorway in (t2240-2288)", async (t) => {
  const f = player(t, { at: [2780, 9306, 0], items: [[ITEM.SOUL_RUNE, 1], [ITEM.MIND_RUNE, 1], [ITEM.EARTH_RUNE, 1], [ITEM.LAW_RUNE, 2]] });
  const order = [ITEM.SOUL_RUNE, ITEM.MIND_RUNE, ITEM.EARTH_RUNE, ITEM.LAW_RUNE, ITEM.LAW_RUNE];
  for (let i = 0; i < order.length; i++) {
    f.animations.length = 0;
    const tick = await useOn(f, order[i], LOC.MARKED_WALL, [2779, 9305]);
    assert.deepEqual(f.animations.map((a) => [a.tick, a.id]), [[tick, 832]]);
    assert.equal(H.shown(f), null, "the box comes a tick later");
    H.tick(f);
    assert.equal(box(f), Caves.RUNE_BOXES[i]);
    assert.equal(f.player.getAttribute(ATTR.RUNES), i + 1);
    await H.continueLine(f);
  }
  assert.equal(count(f, ITEM.LAW_RUNE), 0);
  assert.equal(box(f), TEXT.LAST_RUNE);
  await H.continueLine(f);
  assert.deepEqual([H.shown(f).title, H.shown(f).text], [TEXT.DOOR_MENU_TITLE, TEXT.DOOR_MENU.join(" | ")]);
  await H.choose(f, TEXT.DOOR_MENU[0]);
  assert.equal(box(f), TEXT.DOORWAY);
  assert.notDeepEqual(H.xy(f.player.getLocation()), Caves.GEM_ROOM_ENTRY);
  await H.continueLine(f);
  assert.deepEqual(texts(f), [TEXT.DOOR_IN]);
  assert.deepEqual(H.xy(f.player.getLocation()), Caves.GEM_ROOM_ENTRY);
});

test("a wrong rune burns and drops to the floor (Wiki)", async (t) => {
  const f = player(t, { at: [2780, 9306, 0], items: [[ITEM.MIND_RUNE, 3]] });
  await useOn(f, ITEM.MIND_RUNE, LOC.MARKED_WALL, [2779, 9305]);
  assert.deepEqual(texts(f), [TEXT.WRONG_RUNE, "You drop the Mind Rune to the floor."]);
  assert.equal(count(f, ITEM.MIND_RUNE), 2);
  assert.equal(f.player.getAttribute(ATTR.RUNES) | 0, 0);
});

test("with the runes in: Use leads through both ways, Search reads SMELL (t2292-2296, Wiki)", async (t) => {
  const f = player(t, { at: [2775, 9302, 0], attributes: { [ATTR.RUNES]: 5 } });
  await click(f, LOC.MARKED_WALL, [2776, 9303], "Use");
  assert.equal(box(f), TEXT.DOORWAY);
  await H.continueLine(f);
  const tick = f.tick;
  assert.deepEqual(H.xy(f.player.getLocation()), Caves.WALLED_CAVERN);
  H.ticks(f, 2);
  assert.deepEqual(msgs(f).map((m) => [m.tick - tick, m.text]), [[0, TEXT.DOOR_OUT[0]], [2, TEXT.DOOR_OUT[1]]]);

  f.messages.length = 0;
  await click(f, LOC.MARKED_WALL, [2779, 9305], "Search");
  assert.deepEqual(texts(f), [TEXT.WALL_SEARCH]);
  assert.equal(box(f), TEXT.SMELL);
  await H.continueLine(f);
  assert.deepEqual([H.shown(f).title, H.shown(f).text], [TEXT.DOOR_MENU_TITLE, TEXT.SMELL_MENU.join(" | ")]);
  await H.choose(f, TEXT.SMELL_MENU[1]);
  assert.equal(box(f), TEXT.LAST_RUNE);
  await H.continueLine(f);
  await H.choose(f, TEXT.DOOR_MENU[1]);
  assert.equal(texts(f).at(-1), TEXT.DOOR_STAY);
  assert.notDeepEqual(H.xy(f.player.getLocation()), Caves.GEM_ROOM_ENTRY);
});

// ---- the gem room ------------------------------------------------------------------------------------------

test("carved rock: Look and Search (t2341, t2350)", async (t) => {
  const f = player(t, { at: [2780, 9291, 0] });
  await click(f, LOC.CARVED_ROCK, [2781, 9291], "Look");
  assert.equal(box(f), TEXT.ROCK_LOOK);
  await H.finishChat(f);
  await click(f, LOC.CARVED_ROCK, [2781, 9291], "Search");
  assert.deepEqual(texts(f), [TEXT.ROCK_SEARCH]);
  assert.equal(box(f), TEXT.ROCK_INSCRIPTION);
  await H.continueLine(f);
  assert.deepEqual(texts(f), [TEXT.ROCK_SEARCH], "no gem to show");
});

test("the right gem on its rock: three lines, the reach, the gem gone and remembered (t2320)", async (t) => {
  const f = player(t, { at: [2780, 9291, 0], items: [ITEM.SAPPHIRE, ITEM.RUBY] });
  const tick = await useOn(f, ITEM.SAPPHIRE, LOC.CARVED_ROCK, [2781, 9291]);
  assert.deepEqual(msgs(f).map((m) => [m.tick, m.text]), [
    [tick, TEXT.GEM_CLOSER], [tick, "The sapphire glows and starts spinning as it hovers above the rock."], [tick, TEXT.GEM_FADE],
  ]);
  assert.deepEqual(f.animations.map((a) => a.id), [832]);
  assert.equal(count(f, ITEM.SAPPHIRE), 0);
  assert.equal(f.player.getAttribute(ATTR.GEMS), 1);

  // A wrong gem, and the right one again: nothing happens, the gem is kept (Wiki, Ours).
  f.messages.length = 0;
  await useOn(f, ITEM.RUBY, LOC.CARVED_ROCK, [2781, 9291]);
  assert.deepEqual(texts(f), [TEXT.GEM_CLOSER, TEXT.GEM_NOTHING]);
  assert.equal(count(f, ITEM.RUBY), 1);

  // Search shows it again once the box is continued (t2373, t2380).
  f.messages.length = 0;
  await click(f, LOC.CARVED_ROCK, [2781, 9291], "Search");
  await H.continueLine(f);
  assert.deepEqual(texts(f), [TEXT.ROCK_SEARCH, "A barely visible sapphire becomes visible again, spinning above the rock.", TEXT.GEM_FADE]);
});

test("a gem while the Book of Binding is held only makes the book vibrate (Wiki)", async (t) => {
  const f = player(t, { at: [2780, 9291, 0], items: [ITEM.SAPPHIRE, ITEM.BINDING_BOOK] });
  await useOn(f, ITEM.SAPPHIRE, LOC.CARVED_ROCK, [2781, 9291]);
  assert.deepEqual(texts(f), [TEXT.GEM_CLOSER, ...TEXT.GEM_BOOK]);
  assert.equal(count(f, ITEM.SAPPHIRE), 1);
  assert.equal(f.player.getAttribute(ATTR.GEMS) | 0, 0);
});

test("a gem taken back off its rock is forgotten (Wiki)", async (t) => {
  const f = player(t, { at: [2780, 9291, 0], items: [ITEM.SAPPHIRE] });
  const registered = [];
  const register = core.ItemOnGroundManager.registerLocation;
  t.mock.method(core.ItemOnGroundManager, "registerLocation", function (...args) {
    const item = register.apply(this, args);
    registered.push(item);
    return item;
  });
  await useOn(f, ITEM.SAPPHIRE, LOC.CARVED_ROCK, [2781, 9291]);
  assert.equal(registered.length, 1);
  assert.deepEqual(H.xy(registered[0].getPosition?.() ?? registered[0].getLocation()).slice(0, 2), [2781, 9291]);
  const event = { player: f.player, groundItem: registered[0], groundItemId: ITEM.SAPPHIRE, clickType: 3, location: { x: 2781, y: 9291, z: 0 }, handled: false };
  PM.emitGroundItemPickup(event);
  assert.equal(event.handled, false, "the pickup itself is the engine's");
  assert.equal(f.player.getAttribute(ATTR.GEMS), 0);
});

test("the seventh gem: the lift, the gems again, fifteen volleys, the book (t2438-2481)", async (t) => {
  const f = player(t, { at: [2764, 9308, 0], items: [ITEM.OPAL], attributes: { [ATTR.GEMS]: 0x3f } });
  const registered = [];
  const register = core.ItemOnGroundManager.registerLocation;
  t.mock.method(core.ItemOnGroundManager, "registerLocation", function (...args) {
    const item = register.apply(this, args);
    registered.push({ tick: f.tick, id: item.getItem().getId(), item });
    return item;
  });
  const volleys = [];
  const sender = f.player.getPacketSender();
  const projectile = sender.sendProjectile.bind(sender);
  sender.sendProjectile = (...args) => { volleys.push({ tick: f.tick, end: args[3], id: args[4] }); return projectile(...args); };
  const graphics = [];
  const graphic = sender.sendGraphic.bind(sender);
  sender.sendGraphic = (gfx, where) => { graphics.push({ tick: f.tick, id: gfx.getId?.() ?? gfx.id, at: H.xy(where) }); return graphic(gfx, where); };

  const tick = await useOn(f, ITEM.OPAL, LOC.CARVED_ROCK, [2764, 9309]);
  assert.deepEqual(msgs(f).map((m) => [m.tick - tick, m.text]), [
    [0, TEXT.GEM_CLOSER], [0, "The opal glows and starts spinning as it hovers above the rock."], [0, TEXT.GEM_FADE], [0, TEXT.FORCE],
  ]);
  assert.ok(!f.animations.some((a) => a.id === 832), "no reach on the last gem");
  assert.equal(f.player.getAttribute(ATTR.GEMS), 0, "the rocks are bare again");
  H.ticks(f, 2);
  assert.deepEqual(at(f), Caves.GEM_CENTRE, "lifted to the middle two ticks on");
  assert.ok(f.animations.some((a) => a.id === 735 && a.tick === tick + 2));
  H.ticks(f, 11);
  assert.deepEqual(msgs(f).slice(4).map((m) => [m.tick - tick, m.text]), [[13, TEXT.GEMS_APPEAR], [13, TEXT.LIGHT]]);
  assert.equal(registered.filter((entry) => entry.tick === tick + 13).length, 7);
  assert.deepEqual(busyValues(f).at(-1), [tick + 13, 0]);

  // During the show a gem cannot be taken (Wiki).
  const taken = { player: f.player, groundItem: registered.at(-1).item, groundItemId: registered.at(-1).id, clickType: 3, location: {}, handled: false };
  PM.emitGroundItemPickup(taken);
  assert.equal(taken.handled, true);
  assert.equal(texts(f).at(-1), TEXT.GEM_UNTOUCHABLE);

  H.ticks(f, 30);
  assert.deepEqual([...new Set(volleys.map((v) => v.tick - tick))], Array.from({ length: 15 }, (_, i) => 15 + i * 2));
  assert.equal(volleys.length, 15 * 7);
  assert.deepEqual([...new Set(volleys.map((v) => v.end))].sort((a, b) => a - b), [106, 116, 126, 146, 166, 206]);
  assert.ok(volleys.every((v) => v.id === 185));
  assert.deepEqual(graphics.map((g) => [g.tick - tick, g.id, g.at]), [25, 35, 39, 43].map((offset) => [offset, 198, Caves.BOOK_TILE]));
  assert.deepEqual(msgs(f).at(-1), { tick: tick + 43, text: TEXT.BOOK_APPEARS });
  const book = registered.at(-1);
  assert.deepEqual([book.tick - tick, book.id], [43, ITEM.BINDING_BOOK]);
});

// ---- the Book of Binding and the bowl ----------------------------------------------------------------------

test("Book of Binding, Read: book 392 with its title and first lines (t2494)", async (t) => {
  const f = player(t, { items: [ITEM.BINDING_BOOK] });
  await H.itemOption(f, ITEM.BINDING_BOOK, "Read");
  const strings = H.callsNamed(f, "sendString");
  assert.ok(strings.some((c) => c.args[1] === BOOK_TITLE && c.args[0] === "Book of Binding"));
  assert.equal(strings.find((c) => c.args[1] === BOOK_LEFT + 2)?.args[0], "    Book of Binding");
  assert.equal(strings.find((c) => c.args[1] === BOOK_LEFT + 5)?.args[0], "- A treatise on Demons - ");
  assert.ok(f.animations.some((a) => a.id === 1350));
  assert.equal(Caves.BINDING_BOOK.length, 5);
});

test("Enchant-Vials: 5 Magic and 5 Prayer a vial while both are 10 or more (Wiki)", async (t) => {
  const f = player(t, { items: [ITEM.BINDING_BOOK, ITEM.VIAL, ITEM.VIAL, ITEM.VIAL, ITEM.VIAL] });
  f.player.getSkillManager().setCurrentLevel(core.Skill.PRAYER, 21, false);
  await H.itemOption(f, ITEM.BINDING_BOOK, "Enchant-Vials");
  assert.equal(count(f, ITEM.ENCHANTED_VIAL), 3, "21, 16, 11 enchant; 6 does not");
  assert.equal(count(f, ITEM.VIAL), 1);
  assert.equal(level(f, "PRAYER"), 6);
  assert.equal(level(f, "MAGIC"), 65);
});

test("the blessed bowl fills ten enchanted vials, then it is empty (Wiki)", async (t) => {
  const f = player(t, { items: [ITEM.BLESSED_BOWL_PURE, ...Array(11).fill(ITEM.ENCHANTED_VIAL)] });
  const inventory = f.player.getInventory();
  for (let i = 0; i < 10; i++) {
    assert.equal(count(f, ITEM.BLESSED_BOWL_PURE), 1);
    const event = { player: f.player, usedItemId: ITEM.BLESSED_BOWL_PURE, usedWithItemId: ITEM.ENCHANTED_VIAL,
      usedItem: inventory.getItems()[inventory.getSlotForItemId(ITEM.BLESSED_BOWL_PURE)], usedWithItem: inventory.getItems()[inventory.getSlotForItemId(ITEM.ENCHANTED_VIAL)],
      usedSlot: inventory.getSlotForItemId(ITEM.BLESSED_BOWL_PURE), usedWithSlot: inventory.getSlotForItemId(ITEM.ENCHANTED_VIAL), handled: false };
    PM.emitItemOnItem(event);
    assert.equal(event.handled, true);
  }
  assert.equal(count(f, ITEM.HOLY_WATER), 10);
  assert.equal(count(f, ITEM.ENCHANTED_VIAL), 1);
  assert.equal(count(f, ITEM.BLESSED_BOWL_PURE), 0);
  assert.equal(count(f, ITEM.BLESSED_BOWL), 1);
});

function smith(f) {
  const request = { player: f.player, object: null, handled: false, proceed: () => { f.proceeded = true; } };
  PM.emitCustomEvent("smithing:anvil-smith", request);
  H.tick(f);
  return request;
}

test("Smith with gold bars and the sketch: the menu, Yes, the bowl four ticks on (t2596-2611)", async (t) => {
  const f = player(t, { items: [ITEM.SKETCH, ITEM.HAMMER, ITEM.GOLD_BAR, ITEM.GOLD_BAR] });
  assert.equal(smith(f).handled, true);
  assert.deepEqual([H.shown(f).title, H.shown(f).text], [TEXT.BOWL_MENU_TITLE, "Yes. | No."]);
  await H.choose(f, "No.");
  assert.equal(H.shown(f), null);
  assert.equal(count(f, ITEM.GOLD_BAR), 2);
  smith(f);
  await H.choose(f, "Yes.");
  const tick = f.tick;
  assert.deepEqual(f.animations.filter((a) => a.id === 898).map((a) => a.tick), [tick]);
  assert.deepEqual(f.sounds.filter((s) => s.id === 2721).map((s) => s.tick), [tick]);
  H.ticks(f, 3);
  assert.equal(count(f, ITEM.GOLD_BOWL), 0);
  H.tick(f);
  assert.deepEqual(msgs(f).map((m) => [m.tick - tick, m.text]), [[4, TEXT.BOWL_FORGED]]);
  assert.equal(count(f, ITEM.GOLD_BOWL), 1);
  assert.equal(count(f, ITEM.GOLD_BAR), 0);
  assert.deepEqual(f.xp.map((entry) => entry.amount), [30]);
  assertFree(f);
});

test("the bowl's refusals: one bar, no sketch during the quest, no gold (Wiki)", async (t) => {
  const f = player(t, { items: [ITEM.SKETCH, ITEM.HAMMER, ITEM.GOLD_BAR] });
  smith(f);
  await H.choose(f, "Yes.");
  assert.equal(box(f), TEXT.BOWL_TWO_BARS);
  assert.equal(count(f, ITEM.GOLD_BAR), 1);
  const noSketch = player(t, { items: [ITEM.HAMMER, ITEM.GOLD_BAR, ITEM.GOLD_BAR] });
  assert.equal(smith(noSketch).handled, false, "the anvil's own Smith");
  const noGold = player(t, { items: [ITEM.SKETCH, ITEM.HAMMER] });
  assert.equal(smith(noGold).handled, false);
});

test("after the quest no sketch is needed, and a forging can fail (Wiki)", async (t) => {
  const f = player(t, { stage: STAGE.COMPLETE, items: [ITEM.HAMMER, ITEM.GOLD_BAR, ITEM.GOLD_BAR], random: 0 });
  assert.equal(smith(f).handled, true);
  await H.choose(f, "Yes.");
  H.ticks(f, 4);
  assert.deepEqual(texts(f), [TEXT.BOWL_MISTAKE, TEXT.BOWL_SPILL]);
  assert.equal(count(f, ITEM.GOLD_BAR), 0);
  assert.equal(count(f, ITEM.GOLD_BOWL), 0);
  assert.deepEqual(f.xp, []);
});

// ---- the winch ---------------------------------------------------------------------------------------------

const WINCH = [2759, 9329];
const BY_WINCH = [2763, 9330, 0];

test("winch: Search without a rope, the rope thrown, Search with it (Wiki, t4739, t4783)", async (t) => {
  const f = player(t, { stage: STAGE.SOURCE, at: BY_WINCH, items: [ITEM.ROPE] });
  await click(f, LOC.WINCH, WINCH, "Search");
  assert.deepEqual(texts(f), TEXT.WINCH_NO_ROPE);
  f.messages.length = 0;
  await useOn(f, ITEM.ROPE, LOC.WINCH, WINCH);
  assert.deepEqual(texts(f), [TEXT.ROPE_THROWN]);
  assert.equal(count(f, ITEM.ROPE), 0);
  assert.equal(f.player.getAttribute(ATTR.ROPE), 1);
  const rope = core.MapObjects.getPrivateArea(f.player, LOC.WINCH_ROPE, new core.Location(...WINCH, 0));
  assert.ok(rope, "the winch with its rope is this player's to click");
  assert.deepEqual([rope.getType(), rope.getFace()], [10, 3]);
  H.ticks(f, Caves.ROPE_TICKS + 1);
  assert.equal(core.MapObjects.getPrivateArea(f.player, LOC.WINCH_ROPE, new core.Location(...WINCH, 0)) ?? null, null, "gone from view after 29 ticks");
  f.messages.length = 0;
  await click(f, LOC.WINCH, WINCH, "Search");
  assert.deepEqual(texts(f), [TEXT.ROPE_FOUND]);
  assert.ok(core.MapObjects.getPrivateArea(f.player, LOC.WINCH_ROPE, new core.Location(...WINCH, 0)));
});

async function climbDown(f, answer = TEXT.DARK_MENU[0]) {
  await click(f, LOC.WINCH, WINCH, "Search");
  f.messages.length = 0;
  await click(f, LOC.WINCH_ROPE, WINCH, "Climb-down");
  assert.equal(box(f), TEXT.DARK);
  await H.continueLine(f);
  assert.deepEqual([H.shown(f).title, H.shown(f).text], ["Select an option", TEXT.DARK_MENU.join(" | ")]);
  await H.choose(f, answer);
  return f.tick;
}

test("Climb-down, second thoughts (t4745-4751)", async (t) => {
  const f = player(t, { stage: STAGE.SOURCE, at: BY_WINCH, attributes: { [ATTR.ROPE]: 1 } });
  await climbDown(f, TEXT.DARK_MENU[1]);
  assert.equal(box(f), TEXT.DARK_NO);
  assert.deepEqual(texts(f), []);
});

test("Climb-down without the potion: the fear, and no way down (t4755-4765)", async (t) => {
  const f = player(t, { stage: STAGE.SOURCE, at: BY_WINCH, attributes: { [ATTR.ROPE]: 1 } });
  const tick = await climbDown(f);
  H.ticks(f, 6);
  assert.deepEqual(msgs(f).map((m) => [m.tick - tick, m.text]), [[0, TEXT.PREPARE], [3, TEXT.FEAR[0]], [6, TEXT.FEAR[1]]]);
  assert.deepEqual(f.says.map((s) => [s.tick - tick, s.text]), [[3, "Gulp!"]]);
  assert.deepEqual([H.shown(f).who, box(f)], ["PlayerDialogue", TEXT.FEAR_SAYS[0]]);
  await H.continueLine(f);
  assert.equal(box(f), TEXT.FEAR_SAYS[1]);
  await H.continueLine(f);
  assert.deepEqual(at(f), BY_WINCH.slice(0, 2));
  assert.equal(quest().getStage(f.player), STAGE.SOURCE);
  assertFree(f);
});

test("Climb-down with the potion, the fall: thirteen ticks, 16 damage, stage 16 below (t4790-4803)", async (t) => {
  const f = player(t, { stage: STAGE.SOURCE, at: BY_WINCH, attributes: { [ATTR.ROPE]: 1, [ATTR.BRAVERY]: 1 }, random: 0 });
  const tick = await climbDown(f);
  H.ticks(f, 13);
  assert.deepEqual(msgs(f).map((m) => [m.tick - tick, m.text]), [
    [0, TEXT.PREPARE], [3, TEXT.FALL[0]], [5, TEXT.FALL[1]], [7, TEXT.FALL[2]], [11, TEXT.LEDGE[0]], [13, TEXT.LEDGE[1]],
  ]);
  assert.deepEqual(f.says.map((s) => [s.tick - tick, s.text]), [[3, "Gulp!"], [9, "Ahhhhhhhhhhhh!"]]);
  assert.deepEqual(H.xy(f.player.getLocation()), Caves.LOWER_LANDING);
  assert.equal(quest().getStage(f.player), STAGE.LOWER_CAVES);
  if (STAND_IN) assert.equal(f.arrivals, 1);
  H.ticks(f, 2);
  assert.equal(level(f, "HITPOINTS"), 80 - Caves.FALL_DAMAGE);
  assert.deepEqual(busyValues(f).at(-1), [tick + 13, 0]);
  assertFree(f);
});

test("Climb-down, the clean descent: nine ticks, no damage, no potion needed again (t6680-6689)", async (t) => {
  const f = player(t, { stage: STAGE.DAGGER, at: BY_WINCH, attributes: { [ATTR.ROPE]: 1 }, random: 0.9 });
  const tick = await climbDown(f);
  H.ticks(f, 9);
  assert.deepEqual(msgs(f).map((m) => [m.tick - tick, m.text]), [
    [0, TEXT.PREPARE], [3, TEXT.CLEAN[0]], [5, TEXT.CLEAN[1]], [7, TEXT.LEDGE[0]], [9, TEXT.LEDGE[1]],
  ]);
  assert.deepEqual(f.says.map((s) => [s.tick - tick, s.text]), [[3, "Gulp!"]]);
  assert.deepEqual(H.xy(f.player.getLocation()), Caves.LOWER_LANDING);
  assert.equal(quest().getStage(f.player), STAGE.DAGGER, "the stage never goes back");
  H.ticks(f, 2);
  assert.equal(level(f, "HITPOINTS"), 80);
});
