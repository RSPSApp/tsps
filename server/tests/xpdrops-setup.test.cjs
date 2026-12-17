// Run after `yarn build`: node --test tests/xpdrops-setup.test.cjs
// Configure XP Drops (interface 137): the skill list, Tracker/Goal/None, the Set... options, Save and
// Cancel, and what closes it. Every rule is from the user's live recordings (rsprox rev 243:
// rsprox-xpdrops, xp2a, xp2b, xp2c, xp3). A real Player in the World with its ClientConnection, fed
// the packets the client sends.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { SkillManager } = require("../dist/game/content/skill/SkillManager");

const SETUP = 137;
const IF1 = 261;
const IF2 = 262;
const SKILL_VARBIT = 4703;
const TYPE_VARBIT = 4704;
const BUSY_VARBIT = 12393;
const HERBLORE_START = 1237;
const HERBLORE_END = 1261;
const STRENGTH_START = 1230;
const STRENGTH_END = 1254;
const TOTAL_START = 1228;
const TOTAL_END = 1252;
const HERBLORE_ROW = 8; // enum 681 row 9 = herblore
const STRENGTH_ROW = 1;
const TOTAL_ROW = 24;
const HERBLORE_XP = 2_008_858; // level 80, as in xp2a
const HERBLORE_NEXT = 2_192_818;
const STRENGTH_XP = 20_896_844; // past 99, as in xp3
const AT = { x: 3222, y: 3218 };
let core, next = 6100;
const previousBots = process.env.DISABLE_PLAYER_BOTS;

before(async () => {
  process.env.DISABLE_PLAYER_BOTS = "1";
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(AT.x, AT.y);
  PM.emitServerStartup({});
});
after(() => {
  try { PM.emitServerShutdown({}); } finally {
    if (previousBots === undefined) delete process.env.DISABLE_PLAYER_BOTS;
    else process.env.DISABLE_PLAYER_BOTS = previousBots;
  }
});

function actor(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setUsername("xpsetup" + next++);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(AT.x, AT.y, 0));
  assert.equal(core.World.getPlayers().add(p), true);
  p.needsPlacement = false;
  const c = new ClientConnection(channel); c.player = p;
  t.after(() => {
    core.TaskManager.cancelTasks(p.getIndex());
    if (p.isRegistered()) core.World.getPlayers().removes(p);
  });
  const skills = p.getSkillManager();
  for (const [skill, xp] of [[core.Skill.HERBLORE, HERBLORE_XP], [core.Skill.STRENGTH, STRENGTH_XP]]) {
    skills.setExperience(skill, xp);
    skills.setMaxLevel(skill, SkillManager.getLevelForExperience(xp));
    skills.setCurrentLevel(skill, SkillManager.getLevelForExperience(xp), true);
  }
  const messages = [];
  const sounds = [];
  const configs = [];
  const flags = [];
  const prompts = [];
  const sender = p.getPacketSender();
  const sendMessage = p.sendMessage.bind(p);
  t.mock.method(p, "sendMessage", (text, ...rest) => { messages.push(String(text)); return sendMessage(text, ...rest); });
  const sendSound = sender.sendSound.bind(sender);
  t.mock.method(sender, "sendSound", (id, ...rest) => { sounds.push(id); return sendSound(id, ...rest); });
  const sendConfig = sender.sendConfig.bind(sender);
  t.mock.method(sender, "sendConfig", (id, value, ...rest) => { configs.push([id, value]); return sendConfig(id, value, ...rest); });
  const sendFlags = sender.sendInterfaceFlagsRange.bind(sender);
  t.mock.method(sender, "sendInterfaceFlagsRange", (uid, from, to, value, ...rest) => { flags.push([uid, from, to, value]); return sendFlags(uid, from, to, value, ...rest); });
  const prompt = sender.sendEnterAmountPrompt.bind(sender);
  t.mock.method(sender, "sendEnterAmountPrompt", (title, ...rest) => { prompts.push(title); return prompt(title, ...rest); });
  const f = { p, c, messages, sounds, configs, flags, prompts };
  f.varp = (id) => sender.getVarp(id);
  f.varbit = (id) => sender.getVarbit(id);
  f.working = () => ({ skill: f.varbit(SKILL_VARBIT), type: f.varbit(TYPE_VARBIT), start: f.varp(IF1), end: f.varp(IF2) });
  f.isOpen = () => p.getInterfaceId() === SETUP;
  return f;
}

async function send(f, packet) {
  await f.c.dispatch([packet]);
  f.c.processTurnPackets();
}

const button = (component, op = 1, slot = -1) => ({
  type: "widget_action", widgetId: component, groupId: component >>> 16, childId: component & 0xffff, slot, buttonNum: op, opId: op, itemId: -1,
});
const setup = (child, op = 1, slot = -1) => button((SETUP << 16) | child, op, slot);
const orb = (name, op = 1) => button(core.CacheDefinitions.getComponentId(name), op);
const answer = (amount) => ({ type: "dialogue_amount", amount });

const open = (f) => send(f, orb("orbs:xp_drops", 2));
const row = (f, slot) => send(f, setup(17, 1, slot));
const none = (f) => send(f, setup(21));
const tracker = (f) => send(f, setup(25));
const goal = (f) => send(f, setup(33));
const cancel = (f) => send(f, setup(45));
const save = (f) => send(f, setup(46));
const TRACKER_START = 30, GOAL_START = 38, GOAL_END = 42;
const SET_LEVEL = 6, SET_XP = 7, SET_CURRENT = 10;

function totalXp(f) {
  return core.Skill.values().reduce((total, skill) => total + f.p.getSkillManager().getExperience(skill), 0);
}

test("the orb's Setup opens on the skill list, busy, with the rows' events, and reopens there after a subscreen", async (t) => {
  const f = actor(t);
  await open(f);
  assert.equal(f.isOpen(), true, "it is the player's interface");
  assert.equal(f.varbit(BUSY_VARBIT), 1, "busy, as live (xp2a t4803)");
  assert.ok(f.flags.some(([uid, from, to, value]) => uid === ((SETUP << 16) | 17) && from === 0 && to === 25 && (value & 2) !== 0),
    "137:17 slots 0..25 transmit op1 (xp2a t4819)");
  await row(f, HERBLORE_ROW);
  await tracker(f);
  assert.deepEqual(f.working(), { skill: 9, type: 1, start: HERBLORE_XP, end: -1 });
  await send(f, { type: "interface_close" });
  assert.equal(f.isOpen(), false);
  assert.equal(f.varbit(BUSY_VARBIT), 0, "closing ends busy");
  await open(f);
  assert.deepEqual(f.working(), { skill: 0, type: 0, start: 0, end: 0 }, "always back on the list (xp3 t7412-7422)");
  assert.equal(f.varp(HERBLORE_END), 0, "nothing was saved");
});

test("a skill row loads its saved goal, its saved tracker, or nothing", async (t) => {
  const f = actor(t);
  const sender = f.p.getPacketSender();
  await open(f);
  sender.sendConfig(HERBLORE_START, 1_663_492).sendConfig(HERBLORE_END, 1_986_068);
  await row(f, HERBLORE_ROW);
  assert.deepEqual(f.working(), { skill: 9, type: 2, start: 1_663_492, end: 1_986_068 }, "saved goal (xp2a t4867-4871)");
  await cancel(f);
  sender.sendConfig(HERBLORE_START, HERBLORE_XP).sendConfig(HERBLORE_END, -1);
  await row(f, HERBLORE_ROW);
  assert.deepEqual(f.working(), { skill: 9, type: 1, start: HERBLORE_XP, end: -1 }, "saved tracker (xp2a t5031-5035)");
  await cancel(f);
  sender.sendConfig(HERBLORE_START, 0).sendConfig(HERBLORE_END, 0);
  await row(f, HERBLORE_ROW);
  assert.deepEqual(f.working(), { skill: 9, type: 0, start: 0, end: 0 }, "nothing saved (xp2a t4954)");
  assert.equal(f.isOpen(), true);
});

test("Tracker and Goal start at the current XP every time; Goal ends at the next level, 200m, or the saved end", async (t) => {
  const f = actor(t);
  await open(f);
  await row(f, HERBLORE_ROW);
  await tracker(f);
  assert.deepEqual(f.working(), { skill: 9, type: 1, start: HERBLORE_XP, end: -1 }, "xp2a t4974-4977");
  await send(f, setup(TRACKER_START, SET_XP));
  await send(f, answer(1000));
  assert.equal(f.varp(IF1), 1000, "a custom start (xp2a t5273)");
  await goal(f);
  assert.deepEqual(f.working(), { skill: 9, type: 2, start: HERBLORE_XP, end: HERBLORE_NEXT }, "level 80: the next level's XP (xp2a t5336-5339)");
  const sent = f.configs.length;
  await goal(f);
  assert.equal(f.configs.length, sent, "the type already chosen changes nothing (xp3 t6524)");
  await none(f);
  assert.deepEqual(f.working(), { skill: 9, type: 0, start: 0, end: 0 }, "xp2a t4894-4897");
  await cancel(f);

  await row(f, STRENGTH_ROW);
  await goal(f);
  assert.deepEqual(f.working(), { skill: 2, type: 2, start: STRENGTH_XP, end: 200_000_000 }, "99: 200m (xp3 t8710-8713)");
  await cancel(f);

  f.p.getPacketSender().sendConfig(STRENGTH_START, 1).sendConfig(STRENGTH_END, 30_000_000);
  await row(f, STRENGTH_ROW);
  await tracker(f);
  await goal(f);
  assert.deepEqual(f.working(), { skill: 2, type: 2, start: STRENGTH_XP, end: 30_000_000 }, "a saved goal keeps its end");
});

test("Total XP is in thousands: tracker at the total / 1000, goal 0 to 1,000,000", async (t) => {
  const f = actor(t);
  const k = Math.floor(totalXp(f) / 1000);
  await open(f);
  await row(f, TOTAL_ROW);
  assert.equal(f.varbit(SKILL_VARBIT), 25);
  await tracker(f);
  assert.deepEqual(f.working(), { skill: 25, type: 1, start: k, end: -1 }, "xp3 t4917-4920");
  await goal(f);
  assert.deepEqual(f.working(), { skill: 25, type: 2, start: 0, end: 1_000_000 }, "xp3 t4944-4947");
  await send(f, setup(GOAL_START, SET_LEVEL));
  assert.deepEqual(f.prompts, [], "no Set to level on Total XP");
  await tracker(f);
  await send(f, setup(TRACKER_START, SET_XP));
  assert.deepEqual(f.prompts, ["Set tracker start point in THOUSANDS of XP:"], "xp3 t6995");
  await send(f, answer(5));
  assert.equal(f.varp(IF1), 5);
  await send(f, setup(TRACKER_START, SET_CURRENT));
  assert.equal(f.varp(IF1), k);
  await save(f);
  assert.equal(f.varp(TOTAL_END), -1);
  assert.equal(f.varp(TOTAL_START), k);

  await row(f, TOTAL_ROW);
  await goal(f);
  await send(f, setup(GOAL_END, SET_XP));
  assert.equal(f.prompts.at(-1), "Set goal end point in THOUSANDS of XP:");
  await send(f, answer(k));
  await save(f);
  assert.deepEqual(f.messages, ["You would have achieved that goal already."], "compared in thousands");
  await send(f, setup(GOAL_END, SET_XP));
  await send(f, answer(k + 1));
  await save(f);
  assert.equal(f.varp(TOTAL_END), k + 1);
  assert.equal(f.varp(TOTAL_START), 0);
  await row(f, TOTAL_ROW);
  assert.deepEqual(f.working(), { skill: 25, type: 2, start: 0, end: k + 1 }, "the saved total goal loads");
});

test("Set to level: 1..126 sets that level's XP, anything else is refused and resets the field", async (t) => {
  const f = actor(t);
  await open(f);
  await row(f, HERBLORE_ROW);
  await goal(f);
  const level = async (child, value) => { await send(f, setup(child, SET_LEVEL)); await send(f, answer(value)); };
  await level(GOAL_START, 10);
  assert.deepEqual(f.prompts, ["Set goal start point: (skill level)"], "xp2a t5687");
  assert.equal(f.varp(IF1), 1154);
  for (const [value, xp] of [[1, 0], [99, 13_034_431], [100, 14_391_160], [110, 38_737_661], [120, 104_273_167], [121, 115_126_838], [126, 188_884_740]]) {
    await level(GOAL_START, value);
    assert.equal(f.varp(IF1), xp, `level ${value} (xp2a t5771-6182)`);
  }
  for (const value of [0, 127]) {
    await level(GOAL_START, value);
    assert.equal(f.messages.at(-1), `${value} is not a valid skill level.`, "xp2a t5699, t5896");
    assert.equal(f.varp(IF1), HERBLORE_XP, "the start goes back to the current XP");
  }
  await level(GOAL_END, 99);
  assert.equal(f.prompts.at(-1), "Set goal end point: (skill level)");
  assert.equal(f.varp(IF2), 13_034_431, "xp2a t6341");
  await level(GOAL_END, 150);
  assert.equal(f.messages.at(-1), "150 is not a valid skill level.");
  assert.equal(f.varp(IF2), HERBLORE_NEXT, "the end goes back to the next level's XP (xp2a t6406-6407)");
  assert.deepEqual(f.sounds, [2277, 2277, 2277], "each refusal plays 2277 (xp2a t5705)");
  await tracker(f);
  await level(TRACKER_START, 50);
  assert.equal(f.prompts.at(-1), "Set tracker start point: (skill level)");
  assert.equal(f.varp(IF1), SkillManager.getExperienceForLevel(50));
  assert.equal(f.varp(HERBLORE_START), 0, "nothing is saved until Save");
  assert.equal(f.varp(HERBLORE_END), 0);
});

test("Set to XP value: 0..200m goes into the field, more is refused with commas and resets it", async (t) => {
  const f = actor(t);
  await open(f);
  await row(f, HERBLORE_ROW);
  await tracker(f);
  await send(f, setup(TRACKER_START, SET_XP));
  assert.deepEqual(f.prompts, ["Set tracker start point: (XP value)"], "xp2a t5255");
  await send(f, answer(1000));
  assert.equal(f.varp(IF1), 1000, "xp2a t5273-5274");
  await goal(f);
  await send(f, setup(GOAL_START, SET_XP));
  assert.equal(f.prompts.at(-1), "Set goal start point: (XP value)");
  await send(f, answer(0));
  assert.equal(f.varp(IF1), 0, "0 is valid");
  await send(f, setup(GOAL_END, SET_XP));
  assert.equal(f.prompts.at(-1), "Set goal end point: (XP value)");
  await send(f, answer(200_000_000));
  assert.equal(f.varp(IF2), 200_000_000, "200m is valid (xp2a t7104)");
  await send(f, setup(GOAL_END, SET_XP));
  await send(f, answer(2_100_000_000));
  assert.deepEqual(f.messages, ["2,100,000,000 is not a valid amount of XP."], "rsprox-xpdrops t13164");
  assert.equal(f.varp(IF2), HERBLORE_NEXT);
  await send(f, setup(GOAL_START, SET_XP));
  await send(f, answer(300_000_000));
  assert.equal(f.messages.at(-1), "300,000,000 is not a valid amount of XP.", "xp2a t6942");
  assert.equal(f.varp(IF1), HERBLORE_XP);
  assert.equal(f.varp(HERBLORE_START), 0, "the saved varps are untouched");
});

test("Set to current XP sets the start, and the goal end has none", async (t) => {
  const f = actor(t);
  await open(f);
  await row(f, HERBLORE_ROW);
  await goal(f);
  await send(f, setup(GOAL_START, SET_XP));
  await send(f, answer(5));
  await send(f, setup(GOAL_START, SET_CURRENT));
  assert.equal(f.varp(IF1), HERBLORE_XP);
  await send(f, setup(GOAL_END, SET_CURRENT));
  assert.equal(f.varp(IF2), HERBLORE_NEXT, "137:42 has no op10");
  await tracker(f);
  await send(f, setup(TRACKER_START, SET_XP));
  await send(f, answer(5));
  await send(f, setup(TRACKER_START, SET_CURRENT));
  assert.equal(f.varp(IF1), HERBLORE_XP);
});

test("Save: none clears, a tracker saves its start, a goal is checked in order and saved end first", async (t) => {
  const f = actor(t);
  await open(f);
  await row(f, HERBLORE_ROW);
  await tracker(f);
  await save(f);
  assert.deepEqual(f.working(), { skill: 0, type: 0, start: 0, end: 0 }, "back to the list (xp2a t5008-5014)");
  assert.deepEqual([f.varp(HERBLORE_START), f.varp(HERBLORE_END)], [HERBLORE_XP, -1]);

  await row(f, HERBLORE_ROW);
  await none(f);
  await save(f);
  assert.deepEqual([f.varp(HERBLORE_START), f.varp(HERBLORE_END)], [0, 0], "xp2a t5053-5056");
  assert.equal(f.varbit(SKILL_VARBIT), 0);

  await row(f, HERBLORE_ROW);
  await goal(f);
  await send(f, setup(GOAL_END, SET_XP));
  await send(f, answer(0));
  await save(f);
  assert.deepEqual(f.messages, ["Goals must have their end point higher than their start point."], "end 0 over a start at the current XP: the first check (xp2a t222)");
  assert.equal(f.varbit(SKILL_VARBIT), 9, "it stays on the screen");
  await send(f, setup(GOAL_START, SET_XP));
  await send(f, answer(1000));
  await send(f, setup(GOAL_END, SET_XP));
  await send(f, answer(50_000));
  await save(f);
  assert.equal(f.messages.at(-1), "You would have achieved that goal already.", "rsprox-xpdrops t13338");
  await send(f, setup(GOAL_END, SET_XP));
  await send(f, answer(HERBLORE_XP));
  await save(f);
  assert.equal(f.messages.at(-1), "You would have achieved that goal already.", "an end at the current XP");
  assert.deepEqual(f.sounds, [2277, 2277, 2277]);
  assert.equal(f.varp(HERBLORE_END), 0, "nothing saved");
  await send(f, setup(GOAL_END, SET_XP));
  await send(f, answer(HERBLORE_XP + 1));
  f.configs.length = 0;
  await save(f);
  assert.deepEqual(f.configs.slice(0, 2), [[HERBLORE_END, HERBLORE_XP + 1], [HERBLORE_START, 1000]], "the end goes out first");
  assert.deepEqual(f.working(), { skill: 0, type: 0, start: 0, end: 0 });
  assert.deepEqual(f.p.getAttribute("settings:xpdrops-setup")[HERBLORE_END], HERBLORE_XP + 1, "kept for the next login");
});

test("Save refuses a tracker whose start is above the current XP, and stays on the screen", async (t) => {
  const f = actor(t);
  await open(f);
  await row(f, HERBLORE_ROW);
  await tracker(f);
  await send(f, setup(TRACKER_START, SET_LEVEL));
  await send(f, answer(99));
  await save(f);
  assert.deepEqual(f.messages, ["You can't set the start point of your tracker higher than your current XP in the skill."], "rec 1001363 t402");
  assert.deepEqual(f.sounds, [2277]);
  assert.equal(f.varbit(SKILL_VARBIT), 9, "it stays on the screen");
  assert.deepEqual([f.varp(HERBLORE_START), f.varp(HERBLORE_END)], [0, 0], "nothing saved");
  await send(f, setup(TRACKER_START, SET_LEVEL));
  await send(f, answer(20));
  await save(f);
  assert.deepEqual([f.varp(HERBLORE_START), f.varp(HERBLORE_END)], [4470, -1], "a lower start saves (rec 1001363 t417)");
});

test("Cancel goes back to the list and saves nothing", async (t) => {
  const f = actor(t);
  await open(f);
  await row(f, HERBLORE_ROW);
  await goal(f);
  await cancel(f);
  assert.deepEqual(f.working(), { skill: 0, type: 0, start: 0, end: 0 });
  assert.deepEqual([f.varp(HERBLORE_START), f.varp(HERBLORE_END)], [0, 0]);
  assert.equal(f.isOpen(), true);
});

test("a pending Set... prompt is dropped by a close and by a type button", async (t) => {
  const f = actor(t);
  await open(f);
  await row(f, HERBLORE_ROW);
  await tracker(f);
  await send(f, setup(TRACKER_START, SET_XP));
  assert.ok(f.p.getEnteredAmountAction());
  await goal(f);
  assert.equal(f.p.getEnteredAmountAction(), null, "the client closes the prompt itself");
  await send(f, answer(1234));
  assert.deepEqual(f.working(), { skill: 9, type: 2, start: HERBLORE_XP, end: HERBLORE_NEXT }, "a late answer writes nothing");

  await send(f, setup(GOAL_START, SET_XP));
  await send(f, { type: "interface_close" });
  assert.equal(f.isOpen(), false, "closing with the prompt up closes both");
  assert.equal(f.p.getEnteredAmountAction(), null);
  await send(f, answer(1234));
  assert.notEqual(f.varp(IF1), 1234);
});

test("a walk, the run orb, the quick-prayer orb and an inventory move close it; tab stones, the compass and the XP orb do not", async (t) => {
  const f = actor(t);
  f.p.getInventory().add(new core.Item(core.ItemIdentifiers.BRONZE_AXE), true);
  const stays = async (packet, why) => {
    await open(f);
    await send(f, packet);
    assert.equal(f.isOpen(), true, why);
  };
  const closes = async (packet, why) => {
    await open(f);
    await row(f, HERBLORE_ROW);
    await send(f, packet);
    assert.equal(f.isOpen(), false, why);
    assert.equal(f.varbit(BUSY_VARBIT), 0, why + ": busy ends");
  };
  await stays(button(core.CacheDefinitions.getComponentId("toplevel_osrs_stretch:stone3")), "a tab stone");
  await stays(button(core.CacheDefinitions.getComponentId("toplevel_osrs_stretch:compassclick")), "the compass");
  await stays(orb("orbs:xp_drops", 1), "the XP orb's toggle");
  await closes({ type: "move", worldX: AT.x + 3, worldY: AT.y, modifierFlags: 0, run: false }, "a walk");
  await closes(orb("orbs:runbutton"), "the run orb");
  await closes({ type: "varp_transmit", varpId: 173, value: f.p.isRunningReturn() ? 0 : 1 }, "the run toggle");
  await closes(orb("orbs:prayerbutton"), "the quick-prayer orb");
  await closes({ type: "widget_drag", sourceWidgetId: 3214, sourceSlot: 0, sourceItemId: core.ItemIdentifiers.BRONZE_AXE, targetWidgetId: 3214, targetSlot: 5, targetItemId: -1 }, "an inventory move");
  await closes({ type: "widget_drag", sourceWidgetId: 149 << 16, sourceSlot: 5, sourceItemId: core.ItemIdentifiers.BRONZE_AXE, targetWidgetId: 149 << 16, targetSlot: 0, targetItemId: -1 }, "a native inventory move");
});
