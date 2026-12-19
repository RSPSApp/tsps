// From server/: node --test tests/legends-quest-trials.test.cjs (after yarn build).
//
// The trials of Legends' Quest (crevice, locked gate, boulders, heavy gate, jagged wall, gate with the
// orb) against the user's capture "Legends' Quest" (rev 243) and the Wiki: message text and kind, boxes
// and menus, the tick each step lands on, tiles, loc changes, levels and XP. Clicks go through the real packet path. Ticks in the comments are the capture's.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const { before, after, test } = require("node:test");
const H = require("./between-a-rock-harness.cjs");
const QuestRuntime = require("../plugins/quests/QuestRuntime");
const { createCommon, STAGE, LOC, ITEM, ATTR, VARP } = require("../plugins/quests/legendsquest/Common.LegendsQuest");
const Caves = require("../plugins/quests/legendsquest/Caves.LegendsQuest");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");

const Trials = require("../plugins/quests/legendsquest/Trials.LegendsQuest");

const { TEXT } = Trials;
const BUSY = 12393;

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
  // A loc change goes to every client with the tile in its scene: here, this one.
  t.mock.method(core.World, "forEachNetworkPlayer", (visit) => visit(f.player));
  t.mock.method(f.player.getSession(), "isTileInScene", () => true);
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

// ---- the bookcase and the crevice --------------------------------------------------------------------------

test("bookcase: the box, the menu, 'No thanks!' (t1935-1938)", async (t) => {
  const f = player(t, { at: [2794, 9338, 0] });
  await click(f, LOC.BOOKCASE, [2795, 9339], "Search");
  assert.equal(box(f), TEXT.BOOKCASE);
  await H.continueLine(f);
  assert.deepEqual([H.shown(f).title, H.shown(f).text], [TEXT.BOOKCASE_MENU_TITLE, TEXT.BOOKCASE_MENU.join(" | ")]);
  const stood = at(f);
  await H.choose(f, TEXT.BOOKCASE_MENU[1]);
  assert.deepEqual(texts(f), [TEXT.BOOKCASE_NO]);
  assert.deepEqual(at(f), stood);
});

test("bookcase, Yes: to its front, the crouch, the squeeze, the tunnel's end and out (t1953-1962)", async (t) => {
  const f = player(t, { at: [2794, 9338, 0] });
  await click(f, LOC.BOOKCASE, [2795, 9339], "Search");
  await H.continueLine(f);
  await H.choose(f, TEXT.BOOKCASE_MENU[0]);
  const tick = f.tick;
  assert.deepEqual(at(f), Trials.BOOKCASE_FRONT, "the step on the answer's tick");
  H.ticks(f, 2);
  assert.deepEqual(f.animations.filter((a) => a.id === 827).map((a) => a.tick - tick), [2]);
  H.tick(f);
  assert.deepEqual(msgs(f).map((m) => [m.tick - tick, m.text]), [[3, TEXT.SQUEEZED]]);
  assert.deepEqual(at(f), [2795, 9340]);
  const move = f.player.getForceMovement();
  assert.deepEqual([move.getSpeed(), move.getReverseSpeed(), move.getDirection()], [6, 20, 1536]);
  H.tick(f);
  assert.deepEqual(at(f), [2799, 9341]);
  H.ticks(f, 2);
  assert.deepEqual(at(f), Trials.TUNNEL_OUT);
  H.ticks(f, 2);
  assert.deepEqual(busyValues(f), [[tick, 1], [tick + 8, 0]]);
  assertFree(f);
});

test("bookcase, Yes below 50 Agility: refused where they stand (Wiki, Ours for the line)", async (t) => {
  const f = player(t, { at: [2794, 9338, 0] });
  f.player.getSkillManager().setCurrentLevel(core.Skill.AGILITY, 49, false);
  await click(f, LOC.BOOKCASE, [2795, 9339], "Search");
  await H.continueLine(f);
  const stood = at(f);
  await H.choose(f, TEXT.BOOKCASE_MENU[0]);
  H.ticks(f, 3);
  assert.deepEqual(texts(f), ["You need an Agility level of at least 50 to complete this task."]);
  assert.deepEqual(at(f), stood);
});

test("the crevice on the way back: Look-at, Search, yes and no (Wiki)", async (t) => {
  const f = player(t, { at: [2800, 9340, 0] });
  await click(f, LOC.TRIAL_CREVICE, [2799, 9341], "Look-at");
  assert.deepEqual(texts(f), [TEXT.CREVICE_LOOK]);
  await click(f, LOC.TRIAL_CREVICE, [2799, 9341], "Search");
  assert.equal(box(f), TEXT.CREVICE_SEARCH);
  await H.continueLine(f);
  assert.deepEqual([H.shown(f).title, H.shown(f).text], [TEXT.CREVICE_MENU_TITLE, TEXT.CREVICE_MENU.join(" | ")]);
  await H.choose(f, TEXT.CREVICE_MENU[1]);
  assert.equal(texts(f).at(-1), TEXT.CREVICE_NO);
  await click(f, LOC.TRIAL_CREVICE, [2799, 9341], "Search");
  await H.continueLine(f);
  await H.choose(f, TEXT.CREVICE_MENU[0]);
  H.ticks(f, 2);
  assert.equal(texts(f).at(-1), TEXT.CREVICE_YES);
  assert.deepEqual(at(f), Trials.BOOKCASE_FRONT);
  assertFree(f);
});

// ---- the locked gate ---------------------------------------------------------------------------------------

const swingIds = new Set([LOC.INVISWALL, 2912, 2913, 2914, 2915, 2922, 2923, 2924, 2925]);
const swings = (f) => shownLocs(f).filter((loc) => swingIds.has(loc.id));

test("locked gate, Open: the push, the box a tick later, nothing opens (t1968-1973)", async (t) => {
  const f = player(t, { at: [2809, 9332, 0] });
  const tick = await click(f, LOC.LOCK_GATE_R, [2809, 9332], "Open");
  assert.deepEqual(f.animations.map((a) => [a.tick, a.id]), [[tick, 810]]);
  assert.equal(H.shown(f), null);
  H.tick(f);
  assert.equal(box(f), TEXT.LOCK_OPEN);
  assert.deepEqual(swings(f), []);
});

test("locked gate, Search with a lockpick: the boxes, the lines overhead, 10 XP, the swing (t1978-1999)", async (t) => {
  const f = player(t, { at: [2809, 9332, 0], items: [ITEM.LOCKPICK] });
  await click(f, LOC.LOCK_GATE_R, [2809, 9332], "Search");
  assert.equal(box(f), TEXT.PICK[0]);
  await H.continueLine(f);
  assert.equal(box(f), TEXT.PICK[1]);
  await H.continueLine(f);
  assert.equal(box(f), TEXT.PICK[2]);
  assert.deepEqual(f.says.map((s) => s.text), [TEXT.PICK_SAYS[0]]);
  await H.continueLine(f);
  const challenge = f.tick;
  assert.deepEqual(f.says.map((s) => s.text), TEXT.PICK_SAYS.slice(0, 2));
  assert.equal(H.shown(f), null);
  H.ticks(f, 2);
  assert.equal(f.tick, challenge + 2);
  assert.equal(box(f), TEXT.PICK[3]);
  await H.continueLine(f);
  assert.equal(box(f), TEXT.PICK[4]);
  assert.deepEqual(f.says.map((s) => s.text), TEXT.PICK_SAYS);
  await H.continueLine(f);
  assert.deepEqual([H.shown(f).who, box(f)], ["PlayerDialogue", TEXT.PICK_HEAD]);
  await H.continueLine(f);
  assert.equal(box(f), TEXT.PICK[5]);
  assert.deepEqual(f.animations.map((a) => a.id).filter((id) => id === 832), [832, 832, 832, 832]);
  await H.continueLine(f);
  const tick = f.tick;
  assert.deepEqual(f.animations.filter((a) => a.id === 810).map((a) => a.tick), [tick]);
  assert.deepEqual(f.xp.map((entry) => [entry.tick, entry.amount]), [[tick, 10]]);
  assert.deepEqual(swings(f), []);
  H.tick(f);
  assert.deepEqual(at(f), [2809, 9331], "through a tick later");
  assert.deepEqual(swings(f), [
    { tick: tick + 1, id: LOC.INVISWALL, at: [2809, 9332], type: 0, face: 3 },
    { tick: tick + 1, id: 2915, at: [2809, 9331], type: 0, face: 0 },
    { tick: tick + 1, id: LOC.INVISWALL, at: [2810, 9332], type: 0, face: 3 },
    { tick: tick + 1, id: 2914, at: [2810, 9331], type: 0, face: 2 },
  ]);
  assert.deepEqual(H.callsNamed(f, "sendSound").map((c) => [c.tick, c.args[0]]), [[tick + 1, 71]]);
  H.ticks(f, 2);
  assert.deepEqual(swings(f).slice(4).map((loc) => [loc.tick - tick, loc.id]), [[3, 2913], [3, 2912]]);
  assert.equal(count(f, ITEM.LOCKPICK), 1);
  assertFree(f);
});

test("locked gate: no lockpick shows the lock, under 50 Thieving is refused (Ours, Wiki)", async (t) => {
  const f = player(t, { at: [2809, 9332, 0] });
  await click(f, LOC.LOCK_GATE_R, [2809, 9332], "Search");
  assert.equal(box(f), TEXT.LOCK_OPEN);
  const low = player(t, { at: [2809, 9332, 0], items: [ITEM.LOCKPICK] });
  low.player.getSkillManager().setCurrentLevel(core.Skill.THIEVING, 49, false);
  await click(low, LOC.LOCK_GATE_R, [2809, 9332], "Search");
  assert.deepEqual(texts(low), ["You need a Thieving level of at least 50 to complete this task."]);
  assert.equal(H.shown(low), null);
});

test("locked gate from the far side: the lever, the way back, the click as it shuts (Wiki)", async (t) => {
  const f = player(t, { at: [2810, 9331, 0] });
  await click(f, LOC.LOCK_GATE_L, [2810, 9332], "Open");
  assert.equal(box(f), TEXT.LEVER);
  await H.continueLine(f);
  assert.deepEqual(at(f), [2810, 9332]);
  assert.equal(swings(f).length, 4);
  H.ticks(f, 2);
  assert.deepEqual(texts(f), [TEXT.LEVER_CLOSED]);
});

// ---- the boulders ------------------------------------------------------------------------------------------

const DRAGON_PICKAXE = 11920;
const boulderLocs = (f) => shownLocs(f).filter((loc) => [LOC.MINE_BOULDER_RUBBLE, 2919, 2920, 2921].includes(loc.id));

test("a boulder smashed: the swing, the rock two ticks on, the step out, the boulder back (t2002-2011)", async (t) => {
  const f = player(t, { at: [2810, 9329, 0], items: [DRAGON_PICKAXE], random: 0.9 });
  const tick = await click(f, LOC.MINE_BOULDER_1, [2809, 9327], "Smash-to-bits");
  assert.deepEqual(msgs(f).map((m) => [m.tick, m.text]), [[tick, TEXT.SWING]]);
  assert.deepEqual(f.animations.map((a) => [a.tick, a.id]), [[tick, 7139]]);
  H.ticks(f, 2);
  assert.deepEqual(msgs(f).slice(1).map((m) => [m.tick - tick, m.text]), [[2, TEXT.SMASHED]]);
  assert.deepEqual(f.spam.map((m) => [m.tick - tick, m.text]), [[2, TEXT.ROCK]]);
  assert.equal(count(f, ITEM.ROCK), 1);
  assert.deepEqual(f.xp.map((entry) => entry.amount), [35]);
  assert.deepEqual(at(f), [2809, 9327], "onto the boulder's tile in the one tick");
  assert.deepEqual(boulderLocs(f), [{ tick: tick + 2, id: LOC.MINE_BOULDER_RUBBLE, at: [2809, 9327], type: 10, face: 0 }]);
  H.ticks(f, 3);
  assert.deepEqual(at(f), [2809, 9326]);
  H.ticks(f, 3);
  assert.deepEqual(msgs(f).at(-1), { tick: tick + 8, text: TEXT.BEHIND });
  assert.deepEqual(busyValues(f), [[tick, 1], [tick + 8, 0]]);
  H.tick(f);
  assert.deepEqual(boulderLocs(f).slice(1), [{ tick: tick + 9, id: 2919, at: [2809, 9327], type: 10, face: 0 }]);
  assertFree(f);
});

test("a boulder with a full pack breaks without rock, line or XP (t4587)", async (t) => {
  const f = player(t, { at: [2809, 9325, 0], items: [DRAGON_PICKAXE, ...Array(27).fill(ITEM.HAMMER)], random: 0.9 });
  await click(f, LOC.MINE_BOULDER_2, [2809, 9323], "Smash-to-bits");
  H.ticks(f, 2);
  assert.deepEqual(texts(f), [TEXT.SWING, TEXT.SMASHED]);
  assert.deepEqual(f.spam, []);
  assert.deepEqual(f.xp, []);
  assert.equal(count(f, ITEM.ROCK), 0);
  assert.deepEqual(at(f), [2809, 9323]);
});

test("a failed swing: two lines, a Mining level lost, free four ticks in (t6525-6529)", async (t) => {
  const f = player(t, { at: [2810, 9329, 0], items: [DRAGON_PICKAXE], random: 0 });
  const tick = await click(f, LOC.MINE_BOULDER_1, [2809, 9327], "Smash-to-bits");
  H.ticks(f, 4);
  assert.deepEqual(msgs(f).map((m) => [m.tick - tick, m.text]), [[0, TEXT.SWING], [2, TEXT.SCRATCH[0]], [2, TEXT.SCRATCH[1]]]);
  assert.equal(level(f, "MINING"), 79);
  assert.deepEqual(at(f), [2810, 9329]);
  assert.deepEqual(boulderLocs(f), []);
  assert.deepEqual(busyValues(f), [[tick, 1], [tick + 4, 0]]);
});

test("boulders: no pickaxe and under 52 Mining are refused; the way back north mirrors (Ours)", async (t) => {
  const none = player(t, { at: [2810, 9329, 0] });
  await click(none, LOC.MINE_BOULDER_1, [2809, 9327], "Smash-to-bits");
  assert.deepEqual(texts(none), [TEXT.NO_PICKAXE]);
  const low = player(t, { at: [2810, 9329, 0], items: [1275] }); // a rune pickaxe: usable at 51 Mining
  low.player.getSkillManager().setCurrentLevel(core.Skill.MINING, 51, false);
  await click(low, LOC.MINE_BOULDER_1, [2809, 9327], "Smash-to-bits");
  assert.deepEqual(texts(low), ["You need a Mining level of at least 52 to complete this task."]);
  const back = player(t, { at: [2809, 9326, 0], items: [DRAGON_PICKAXE], random: 0.9 });
  await click(back, LOC.MINE_BOULDER_1, [2809, 9327], "Smash-to-bits");
  H.ticks(back, 8);
  assert.deepEqual(at(back), [2809, 9329]);
  assert.equal(texts(back).at(-1), TEXT.BEHIND);
});

// ---- the heavy gate ----------------------------------------------------------------------------------------

async function pushGate(f, answer = TEXT.DOORS_MENU[0]) {
  await click(f, LOC.STRENGTH_GATE_L, [2810, 9314], "Open");
  assert.equal(box(f), TEXT.DOORS[0]);
  await H.continueLine(f);
  assert.equal(box(f), TEXT.DOORS[1]);
  await H.continueLine(f);
  assert.equal(box(f), TEXT.DOORS_PUSH);
  await H.continueLine(f);
  assert.deepEqual([H.shown(f).title, H.shown(f).text], [TEXT.DOORS_MENU_TITLE, TEXT.DOORS_MENU.join(" | ")]);
  await H.choose(f, answer);
}

test("heavy gate: the boxes, the menu, second thoughts (t2043-2050)", async (t) => {
  const f = player(t, { at: [2810, 9314, 0] });
  await pushGate(f, TEXT.DOORS_MENU[1]);
  assert.deepEqual(texts(f), [TEXT.DOORS_NO]);
});

test("heavy gate, a failure: the shouts box by box, a Strength level then one or two more (t2060-2067)", async (t) => {
  const f = player(t, { at: [2810, 9314, 0], random: 0 });
  await pushGate(f);
  for (let i = 0; i < 4; i++) { assert.equal(box(f), TEXT.FORCE[i]); await H.continueLine(f); }
  assert.equal(box(f), TEXT.FORCE_FAILED);
  assert.deepEqual(f.says.map((s) => s.text), ["Hup!", "Urghhhhh!", "Arghhhhhhh!", "Hnnnnnnnngh...!"]);
  assert.deepEqual(f.animations.map((a) => a.id), [810, 810, 810]);
  assert.equal(level(f, "STRENGTH"), 79);
  await H.continueLine(f);
  assert.equal(level(f, "STRENGTH"), 78);
  assert.deepEqual(at(f), [2810, 9314]);
  assert.deepEqual(swings(f), []);
});

test("heavy gate, forced: the swing and the step through on the last continue (t2082-2085)", async (t) => {
  const f = player(t, { at: [2810, 9314, 0], random: 0.99 });
  await pushGate(f);
  for (let i = 0; i < 4; i++) await H.continueLine(f);
  assert.equal(box(f), TEXT.FORCE_OPEN);
  assert.equal(f.says.at(-1).text, "Shhhhhhhshshehshsh");
  await H.continueLine(f);
  const tick = f.tick;
  assert.deepEqual(at(f), [2810, 9313]);
  assert.deepEqual(swings(f), [
    { tick, id: LOC.INVISWALL, at: [2810, 9314], type: 0, face: 3 },
    { tick, id: 2924, at: [2810, 9313], type: 0, face: 2 },
    { tick, id: LOC.INVISWALL, at: [2809, 9314], type: 0, face: 3 },
    { tick, id: 2925, at: [2809, 9313], type: 0, face: 0 },
  ]);
  assert.deepEqual(H.callsNamed(f, "sendSound").map((c) => [c.tick, c.args[0]]), [[tick, 71]]);
  H.ticks(f, 2);
  assert.deepEqual(swings(f).slice(4).map((loc) => [loc.tick - tick, loc.id]), [[2, 2922], [2, 2923]]);
  assert.equal(level(f, "STRENGTH"), 80);
  assert.deepEqual(f.xp, []);
  assertFree(f);
});

test("heavy gate on the way back starts at the push; under 50 Strength is refused (Wiki)", async (t) => {
  const f = player(t, { at: [2810, 9313, 0], random: 0.99 });
  await click(f, LOC.STRENGTH_GATE_L, [2810, 9314], "Open");
  assert.equal(box(f), TEXT.DOORS_PUSH);
  await H.continueLine(f);
  f.player.getSkillManager().setCurrentLevel(core.Skill.STRENGTH, 49, false);
  await H.choose(f, TEXT.DOORS_MENU[0]);
  assert.deepEqual(texts(f), ["You need a Strength level of at least 50 to complete this task."]);
  assert.equal(H.shown(f), null);
});

// ---- the jagged wall ---------------------------------------------------------------------------------------

test("jagged wall northwards: both lines and the jump on arrival, the landing line two ticks on (t2184-2186)", async (t) => {
  const f = player(t, { at: [2789, 9294, 0], random: 0 });
  const tick = await click(f, LOC.CRUMBLED_WALL, [2789, 9295], "Jump-over");
  assert.deepEqual(msgs(f).map((m) => [m.tick, m.text]), [[tick, TEXT.JUMP[0]], [tick, TEXT.JUMP[1]]]);
  assert.deepEqual(at(f), Trials.JAGGED_NORTH);
  const move = f.player.getForceMovement();
  assert.deepEqual([move.getSpeed(), move.getReverseSpeed(), move.getDirection()], [37, 50, 1024]);
  assert.deepEqual(f.animations.map((a) => [a.tick, a.id]), [[tick, 741]]);
  H.ticks(f, 4);
  assert.deepEqual(msgs(f).at(-1), { tick: tick + 2, text: TEXT.JUMP_LANDED });
  assert.deepEqual(busyValues(f), [[tick, 1], [tick + 4, 0]]);
  assertFree(f);
});

test("jagged wall southwards lands on the south tile, facing south (t2189)", async (t) => {
  const f = player(t, { at: [2789, 9296, 0], random: 0 });
  await click(f, LOC.CRUMBLED_WALL, [2790, 9296], "Jump-over");
  assert.deepEqual(at(f), Trials.JAGGED_SOUTH);
  assert.equal(f.player.getForceMovement().getDirection(), 0);
});

test("jagged wall: the Wiki's chance, a failed jump's three lines, 50 Agility", async (t) => {
  assert.equal(Trials.jumpChance(50), (1 + Math.floor((70 * 49) / 98 + (250 * 49) / 98 + 0.5)) / 256);
  assert.ok(Trials.jumpChance(99) < 1 && Trials.jumpChance(99) > 0.97);
  const f = player(t, { at: [2789, 9294, 0], random: 0.999 });
  await click(f, LOC.CRUMBLED_WALL, [2789, 9295], "Jump-over");
  H.ticks(f, 6);
  assert.deepEqual(texts(f), [TEXT.JUMP[0], ...TEXT.JUMP_FAILED]);
  assert.deepEqual(at(f), [2789, 9294]);
  assert.ok(level(f, "HITPOINTS") < 80);
  const low = player(t, { at: [2789, 9294, 0] });
  low.player.getSkillManager().setCurrentLevel(core.Skill.AGILITY, 49, false);
  await click(low, LOC.CRUMBLED_WALL, [2789, 9295], "Jump-over");
  assert.deepEqual(texts(low), ["You need an Agility level of at least 50 to complete this task."]);
});

// ---- the gate with the orb ---------------------------------------------------------------------------------

test("orb gate: Open, and Search with its three answers (t4674-4694)", async (t) => {
  const f = player(t, { at: [2763, 9312, 0] });
  await click(f, LOC.MAGIC_GATE, [2762, 9313], "Open");
  assert.equal(box(f), TEXT.ORB_OPEN);
  await H.finishChat(f);
  const search = async (answer) => {
    await click(f, LOC.MAGIC_GATE, [2762, 9313], "Search");
    assert.equal(box(f), TEXT.ORB_SEARCH);
    await H.continueLine(f);
    assert.deepEqual([H.shown(f).title, H.shown(f).text], [TEXT.ORB_MENU_TITLE, TEXT.ORB_MENU.join(" | ")]);
    await H.choose(f, answer);
  };
  await search(TEXT.ORB_MENU[0]);
  assert.equal(box(f), TEXT.ORB_READ);
  await H.continueLine(f);
  assert.equal(box(f), TEXT.ORB_MESSAGE);
  await H.finishChat(f);
  await search(TEXT.ORB_MENU[1]);
  assert.deepEqual(texts(f), [TEXT.ORB_NO]);
  await search(TEXT.ORB_MENU[2]);
  for (const text of TEXT.ORB_FURTHER) { assert.equal(box(f), text); await H.continueLine(f); }
  assert.equal(H.shown(f), null);
});

function cast(f, name) {
  const spell = core.CacheDefinitions.getSpellByName(name);
  const object = core.MapObjects.getPrivateArea(f.player, LOC.MAGIC_GATE, new core.Location(2762, 9313, 0));
  const event = { player: f.player, object, objectId: LOC.MAGIC_GATE, spellWidget: spell.widgetId, spellChild: 0, spellItemId: spell.itemId, spellId: 0,
    location: { x: 2762, y: 9313, z: 0 }, handled: false };
  PM.emitSpellOnObject(event);
  return event;
}
const FIRE_RUNE = 554;
const COSMIC_RUNE = 564;

test("Charge Fire Orb on the gate: back a tile, the cast, the gate, the pull through, the box (t4701-4714)", async (t) => {
  const f = player(t, { at: [2763, 9312, 0], items: [ITEM.UNPOWERED_ORB, [FIRE_RUNE, 30], [COSMIC_RUNE, 3]] });
  const gates = () => shownLocs(f).filter((loc) => loc.id === LOC.MAGIC_GATE || loc.id === LOC.MAGIC_GATE_OPEN);
  assert.equal(cast(f, "Charge Fire Orb").handled, true);
  const tick = f.tick;
  assert.deepEqual(at(f), Trials.ORB_STAND_BACK);
  H.ticks(f, 3);
  assert.deepEqual(f.animations.filter((a) => a.id === 726).map((a) => a.tick - tick), [3]);
  assert.deepEqual(gates(f), [{ tick: tick + 3, id: LOC.MAGIC_GATE_OPEN, at: [2762, 9313], type: 10, face: 1 }]);
  assert.deepEqual(f.sounds.map((s) => [s.tick - tick, s.id]), [[3, 117], [3, 2410]]);
  assert.deepEqual(f.xp.map((entry) => [entry.tick - tick, entry.amount]), [[3, 73]]);
  assert.deepEqual([count(f, ITEM.UNPOWERED_ORB), count(f, FIRE_RUNE), count(f, COSMIC_RUNE)], [0, 0, 0]);
  H.ticks(f, 2);
  assert.deepEqual(msgs(f).map((m) => [m.tick - tick, m.text]), [[5, TEXT.ORB_CHANGES]]);
  H.tick(f);
  assert.deepEqual(at(f), Trials.ORB_LANDING);
  const move = f.player.getForceMovement();
  assert.deepEqual([move.getSpeed(), move.getReverseSpeed(), move.getDirection()], [0, 130, 1024]);
  assert.ok(f.animations.some((a) => a.id === 734 && a.tick === tick + 6));
  H.ticks(f, 2);
  assert.equal(box(f), TEXT.ORB_THROUGH);
  assert.equal(f.tick, tick + 8);
  H.ticks(f, 4);
  assert.deepEqual(gates(f).slice(1), [{ tick: tick + 3 + Trials.ORB_GATE_TICKS, id: LOC.MAGIC_GATE, at: [2762, 9313], type: 10, face: 1 }]);
  assertFree(f);
});

test("the gate takes any Charge Orb spell, and needs the orb and the runes (Wiki, Ours for the line)", async (t) => {
  const water = player(t, { at: [2763, 9311, 0], items: [ITEM.UNPOWERED_ORB, [555, 30], [COSMIC_RUNE, 3]] });
  cast(water, "Charge Water Orb");
  H.ticks(water, 8);
  assert.deepEqual(at(water), Trials.ORB_LANDING);
  assert.deepEqual(water.xp.map((entry) => entry.amount), [66]);

  const noOrb = player(t, { at: [2763, 9311, 0], items: [[FIRE_RUNE, 30], [COSMIC_RUNE, 3]] });
  cast(noOrb, "Charge Fire Orb");
  H.ticks(noOrb, 8);
  assert.deepEqual(texts(noOrb), [TEXT.ORB_NEEDED]);
  assert.deepEqual(at(noOrb), [2763, 9311]);

  const noRunes = player(t, { at: [2763, 9311, 0], items: [ITEM.UNPOWERED_ORB] });
  cast(noRunes, "Charge Fire Orb");
  H.ticks(noRunes, 8);
  assert.deepEqual(at(noRunes), [2763, 9311]);
  assert.equal(count(noRunes, ITEM.UNPOWERED_ORB), 1);
});

test("the gate from the far side pulls the player back through (Wiki)", async (t) => {
  const f = player(t, { at: [2763, 9319, 0] });
  await click(f, LOC.MAGIC_GATE, [2762, 9317], "Open");
  assert.deepEqual(texts(f), [TEXT.ORB_PULLED]);
  assert.deepEqual(at(f), Trials.ORB_STAND_BACK);
});
