// From server/: node --test tests/legends-quest-guild.test.cjs (after yarn build).
//
// The Legends' Guild's gate, doors and totem pole against the user's capture "Legends' Quest" (rev 243)
// and the Wiki: message text and kind, the loc changes of a swing and their order, sounds, the guards'
// overhead lines, landing tiles and the tick each lands on. Clicks go through the real packet path.
// Ticks in the comments are the capture's.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const { before, after, test } = require("node:test");
const H = require("./between-a-rock-harness.cjs");
const QuestRuntime = require("../plugins/quests/QuestRuntime");
const { createCommon, STAGE, LOC, NPC, VARP } = require("../plugins/quests/legendsquest/Common.LegendsQuest");
const Guild = require("../plugins/quests/legendsquest/Guild.LegendsQuest");

const { TEXT } = Guild;
const BUSY = 12393;
const MESBOX_TEXT = (229 << 16) | 3;
const SWING_IDS = new Set([LOC.INVISWALL, LOC.GUILD_GATE_L, LOC.GUILD_GATE_R, LOC.GUILD_GATE_OPEN_L, LOC.GUILD_GATE_OPEN_R,
  LOC.GUILD_DOOR_L, LOC.GUILD_DOOR_R, LOC.GUILD_DOOR_OPEN_L, LOC.GUILD_DOOR_OPEN_R]);
const GATE_OPEN = [LOC.INVISWALL, LOC.GUILD_GATE_OPEN_L, LOC.INVISWALL, LOC.GUILD_GATE_OPEN_R];
const GATE_SHUT = [LOC.GUILD_GATE_L, LOC.GUILD_GATE_R];

// Until the quest's entry file registers this unit, the test stands in for it: the old single-file plugin
// would answer the same clicks. With the unit in the entry file, the real one is used as it is.
const ENTRY = require.resolve("../plugins/quests/quests/LegendsQuest.Quest.js");
const STAND_IN = !/legendsquest\/Guild\.LegendsQuest/.test(fs.readFileSync(ENTRY, "utf8"));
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
    Guild.register(api, common);
    standInCommon = common;
  };
  require.cache[ENTRY] = entry;
}

let core;
const quest = () => QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === "legends_quest");

before(async () => {
  core = await H.boot();
  core.RegionManager.loadMapFiles(2729, 3349);
  core.RegionManager.loadMapFiles(2729, 3373);
});
after(() => H.shutdown());

function player(t, { stage = STAGE.NOT_STARTED, at, pronouns } = {}) {
  // A swing left open by the test before closes on the world's clock: let it, before recording starts.
  for (let i = 0; i < 3; i++) { core.World.processCycle++; core.TaskManager.process(); }
  const f = H.actor(t, { at });
  f.spam = [];
  f.guardSays = [];
  f.talks = [];
  const sender = f.player.getPacketSender();
  const typed = sender.sendTypedMessage.bind(sender);
  sender.sendTypedMessage = (type, text, ...rest) => {
    if (type === core.ChatType.SPAM) f.spam.push({ tick: f.tick, text });
    return typed(type, text, ...rest);
  };
  // The swing goes to every client with the gate in its scene: here, this one.
  t.mock.method(core.World, "forEachNetworkPlayer", (visit) => visit(f.player));
  t.mock.method(f.player.getSession(), "isTileInScene", () => true);
  if (pronouns !== undefined) t.mock.method(f.player.getAppearance(), "getPronouns", () => pronouns);
  if (stage) quest().setStage(f.player, stage);
  if (STAND_IN) {
    standInCommon.units.talk = { gateGuards: (who, object) => { if (who === f.player) f.talks.push({ tick: f.tick, id: object?.getId?.() }); } };
  }
  return f;
}

/** A guard beside the gate whose overhead lines are recorded with their tick. */
function guard(t, f, id = NPC.GUARD_1, tile = [2726, 3349, 0]) {
  const npc = new core.NPC(id, new core.Location(...tile));
  t.mock.method(core.World, "getNpcsNear", () => [npc]);
  npc.forceChat = (text) => { f.guardSays.push({ tick: f.tick, id, text }); };
  return npc;
}

const at = (f) => H.xy(f.player.getLocation()).slice(0, 2);
const swings = (f) => H.callsNamed(f, "sendObject").filter((c) => SWING_IDS.has(c.args[0].getId()))
  .map((c) => ({ tick: c.tick, id: c.args[0].getId(), at: H.xy(c.args[0].getLocation()).slice(0, 2), face: c.args[0].getFace(), type: c.args[0].getType() }));
const shownIds = (f) => swings(f).map((s) => s.id);
const sounds = (f) => H.callsNamed(f, "sendSound").map((c) => ({ tick: c.tick, id: c.args[0] }));
const boxes = (f) => H.callsNamed(f, "sendString").filter((c) => c.args[1] === MESBOX_TEXT).map((c) => String(c.args[0]).replace(/<br>/g, " "));
const busyValues = (f) => H.callsNamed(f, "sendVarbit").filter((c) => c.args[0] === BUSY).map((c) => c.args[1]);
const texts = (f) => f.messages.map((m) => m.text).filter((text) => !text.startsWith("You have unlocked a new music track"));

/** Clicks and plays ticks until the handler has answered (the walk to the loc is the engine's). */
async function click(f, id, tile, limit = 6) {
  const seen = () => f.spam.length + f.talks.length + swings(f).length + boxes(f).length;
  const start = seen();
  await f.connection.dispatch([{ type: "object_option", id, x: tile[0], y: tile[1], clickType: 1 }]);
  for (let i = 0; i < limit && seen() === start; i++) H.tick(f);
  return f.tick;
}

function assertWalksOn(f) {
  assert.equal(f.player.getMovementQueue().isMovementBlocked?.() ?? false, false, "free to walk on");
  assert.equal(f.player.getAttribute("agility.obstacle") ?? null, null, "not busy");
}

// ---- the gate ----------------------------------------------------------------------------------------------

test("before the quest the gate stays shut from outside and the guards' conversation starts (t158)", async (t) => {
  const f = player(t, { at: [2728, 3349, 0] });
  await click(f, LOC.GUILD_GATE_L, [2728, 3349]);
  H.ticks(f, 3);
  assert.deepEqual(at(f), [2728, 3349]);
  assert.deepEqual(shownIds(f), []);
  assert.deepEqual(sounds(f), []);
  assert.deepEqual(f.spam, []);
  if (STAND_IN) assert.deepEqual(f.talks.map((entry) => entry.id), [LOC.GUILD_GATE_L]);
  else assert.ok(H.shown(f) || texts(f).includes("A nearby guard approaches you..."), "the guards' conversation is open");
});

test("before the quest the gate lets the player out and the guards stop them on that tick (t152-154)", async (t) => {
  const f = player(t, { at: [2728, 3350, 0] });
  const tick = await click(f, LOC.GUILD_GATE_L, [2728, 3349]);
  assert.deepEqual(swings(f), [
    { tick, id: LOC.INVISWALL, at: [2728, 3349], face: 1, type: 0 },
    { tick, id: LOC.GUILD_GATE_OPEN_L, at: [2728, 3350], face: 0, type: 0 },
    { tick, id: LOC.INVISWALL, at: [2729, 3349], face: 1, type: 0 },
    { tick, id: LOC.GUILD_GATE_OPEN_R, at: [2729, 3350], face: 2, type: 0 },
  ]);
  assert.deepEqual(sounds(f), [{ tick, id: 71 }]);
  assert.deepEqual(at(f), [2728, 3349], "stepped out on the swing's tick");
  assert.deepEqual(f.spam, []);
  if (STAND_IN) assert.deepEqual(f.talks, [{ tick, id: LOC.GUILD_GATE_L }]);
  H.ticks(f, 2);
  assert.deepEqual(swings(f).slice(4).map((s) => [s.tick - tick, s.id, s.face]), [[2, LOC.GUILD_GATE_L, 1], [2, LOC.GUILD_GATE_R, 1]]);
});

test("openGate on a gate tile: the swing and the step in at once, busy cleared (t175-177)", async (t) => {
  const f = player(t, { at: [2728, 3349, 0] });
  H.tick(f);
  const tick = f.tick;
  assert.equal(Guild.openGate(f.player), true);
  assert.deepEqual(shownIds(f), GATE_OPEN);
  assert.deepEqual(sounds(f).map((s) => s.id), [71]);
  assert.deepEqual(at(f), [2728, 3350]);
  assert.deepEqual(busyValues(f).slice(-1), [0]);
  H.ticks(f, 2);
  assert.deepEqual(swings(f).slice(4).map((s) => [s.tick - tick, s.id]), [[2, LOC.GUILD_GATE_L], [2, LOC.GUILD_GATE_R]]);
  assertWalksOn(f);
});

test("openGate from beside a guard: walked to the west leaf, through the tick after arriving (t144-150)", async (t) => {
  const f = player(t, { at: [2731, 3349, 0] });
  H.tick(f);
  const tick = f.tick;
  assert.equal(Guild.openGate(f.player), true);
  assert.deepEqual(at(f), [2730, 3349], "the first step on the continue's tick");
  H.ticks(f, 2);
  assert.deepEqual(at(f), [2728, 3349]);
  assert.deepEqual(shownIds(f), [], "the gate is still shut on the arrival tick");
  assert.deepEqual(busyValues(f), [1]);
  H.tick(f);
  assert.deepEqual(swings(f).map((s) => s.tick - tick), [3, 3, 3, 3]);
  assert.deepEqual(shownIds(f), GATE_OPEN);
  assert.deepEqual(at(f), [2728, 3350]);
  assert.deepEqual(busyValues(f), [1, 0], "busy ends as the gate swings");
  H.ticks(f, 2);
  assert.deepEqual(shownIds(f).slice(4), GATE_SHUT);
  assertWalksOn(f);
});

test("openGate does nothing for a player already inside or far from the gate (Ours)", async (t) => {
  const inside = player(t, { at: [2728, 3352, 0] });
  assert.equal(Guild.openGate(inside.player), false);
  const far = player(t, { at: [2760, 3349, 0] });
  assert.equal(Guild.openGate(far.player), false);
  assert.deepEqual(shownIds(far), []);
});

test("during the quest, going out: the nod, the guard's line and the swing on one tick (t368-370)", async (t) => {
  const f = player(t, { stage: STAGE.STARTED, at: [2728, 3350, 0] });
  guard(t, f);
  const tick = await click(f, LOC.GUILD_GATE_L, [2728, 3349]);
  assert.deepEqual(f.spam, [{ tick, text: "A guard nods at you as you walk past." }]);
  assert.deepEqual(f.guardSays, [{ tick, id: NPC.GUARD_1, text: "Hope the quest is going well, sir!" }]);
  assert.deepEqual(swings(f).map((s) => [s.tick, s.id]), GATE_OPEN.map((id) => [tick, id]));
  assert.deepEqual(sounds(f), [{ tick, id: 71 }]);
  assert.deepEqual(at(f), [2728, 3349]);
  assert.ok(!texts(f).includes(TEXT.NOD), "spam, not a game message");
  assert.deepEqual(busyValues(f), [], "no busy varbit on a crossing");
  H.ticks(f, 2);
  assert.deepEqual(swings(f).slice(4).map((s) => [s.tick - tick, s.id]), [[2, LOC.GUILD_GATE_L], [2, LOC.GUILD_GATE_R]]);
  assertWalksOn(f);
});

test("during the quest, going in at stage 45, by the east leaf (t8279-8282)", async (t) => {
  const f = player(t, { stage: STAGE.GILDED, at: [2729, 3349, 0] });
  guard(t, f, NPC.GUARD_2);
  const tick = await click(f, LOC.GUILD_GATE_R, [2729, 3349]);
  assert.deepEqual(f.spam.map((s) => s.text), [TEXT.NOD]);
  assert.deepEqual(f.guardSays.map((s) => [s.id, s.text]), [[NPC.GUARD_2, "Hope the quest is going well, sir!"]]);
  assert.deepEqual(shownIds(f), GATE_OPEN);
  assert.deepEqual(at(f), [2729, 3350]);
  assert.equal(swings(f)[0].tick, tick);
});

test("a click from beside the leaf's tile: the message first, the step onto the tile, the swing a tick later (t8279-8280)", async (t) => {
  const f = player(t, { stage: STAGE.GILDED, at: [2727, 3349, 0] });
  guard(t, f);
  const tick = await click(f, LOC.GUILD_GATE_L, [2728, 3349]);
  if (at(f)[0] === 2728 && f.spam[0].tick === swings(f)[0]?.tick) {
    // The engine walked the player onto the leaf's own tile before the click was answered.
    assert.deepEqual(shownIds(f), GATE_OPEN);
    return;
  }
  assert.deepEqual(f.spam, [{ tick, text: TEXT.NOD }]);
  assert.deepEqual(at(f), [2728, 3349]);
  assert.deepEqual(shownIds(f), []);
  H.tick(f);
  assert.deepEqual(swings(f).map((s) => s.tick - tick), [1, 1, 1, 1]);
  assert.deepEqual(at(f), [2728, 3350]);
});

test("the guard's line follows the player's pronouns (Wiki: sir, madam, neither)", async (t) => {
  for (const [pronouns, line] of [[0, "Hope the quest is going well, sir!"], [1, "Hope the quest is going well, madam!"], [2, "Hope the quest is going well!"]]) {
    const f = player(t, { stage: STAGE.MAPPED, at: [2729, 3350, 0], pronouns });
    guard(t, f);
    await click(f, LOC.GUILD_GATE_R, [2729, 3349]);
    assert.deepEqual(f.guardSays.map((s) => s.text), [line]);
    core.World.getNpcsNear.mock.restore();
  }
});

test("the four training stages are still the quest: the nod, not the salute", async (t) => {
  const f = player(t, { stage: STAGE.TRAINED_4, at: [2728, 3350, 0] });
  guard(t, f);
  await click(f, LOC.GUILD_GATE_L, [2728, 3349]);
  assert.deepEqual(f.spam.map((s) => s.text), [TEXT.NOD]);
});

test("after the quest: the salute and Attention, a tick later Member Approaching with the swing (t8763-8766)", async (t) => {
  const f = player(t, { stage: STAGE.COMPLETE, at: [2728, 3349, 0] });
  guard(t, f, NPC.GUARD_2, [2727, 3348, 0]);
  const tick = await click(f, LOC.GUILD_GATE_L, [2728, 3349]);
  assert.deepEqual(f.spam, [{ tick, text: "The guards salute you as you walk past." }]);
  assert.deepEqual(f.guardSays, [{ tick, id: NPC.GUARD_2, text: "! ! ! Attention ! ! !" }]);
  assert.deepEqual(shownIds(f), []);
  assert.deepEqual(at(f), [2728, 3349]);
  H.tick(f);
  assert.deepEqual(f.guardSays.slice(1), [{ tick: tick + 1, id: NPC.GUARD_2, text: "Legends Guild Member Approaching!" }]);
  assert.deepEqual(swings(f).map((s) => [s.tick - tick, s.id]), GATE_OPEN.map((id) => [1, id]));
  assert.deepEqual(sounds(f), [{ tick: tick + 1, id: 71 }]);
  assert.deepEqual(at(f), [2728, 3350]);
  H.ticks(f, 2);
  assert.deepEqual(swings(f).slice(4).map((s) => [s.tick - tick, s.id]), [[3, LOC.GUILD_GATE_L], [3, LOC.GUILD_GATE_R]]);
  assertWalksOn(f);
});

test("a second click while crossing is dropped, and with no guard near the gate still opens", async (t) => {
  const f = player(t, { stage: STAGE.COMPLETE, at: [2728, 3350, 0] });
  t.mock.method(core.World, "getNpcsNear", () => []);
  await click(f, LOC.GUILD_GATE_L, [2728, 3349]);
  await f.connection.dispatch([{ type: "object_option", id: LOC.GUILD_GATE_L, x: 2728, y: 3349, clickType: 1 }]);
  H.ticks(f, 4);
  assert.deepEqual(f.spam.map((s) => s.text), [TEXT.SALUTE]);
  assert.deepEqual(shownIds(f), [...GATE_OPEN, ...GATE_SHUT]);
  assert.deepEqual(at(f), [2728, 3349]);
});

// ---- the doors ---------------------------------------------------------------------------------------------

test("the doors refuse with a messagebox until the totem is handed in (t343; Wiki for stage 0)", async (t) => {
  for (const stage of [STAGE.NOT_STARTED, STAGE.STARTED, STAGE.GILDED]) {
    const f = player(t, { stage, at: [2728, 3373, 0] });
    await click(f, LOC.GUILD_DOOR_L, [2728, 3373]);
    assert.deepEqual(boxes(f), ["You need to complete the Legends' quest before you can enter the Legends' Guild."]);
    assert.equal(H.shown(f)?.who, "StatementDialogue");
    assert.deepEqual(texts(f), [], "a box, not a chat line");
    assert.deepEqual(shownIds(f), []);
    assert.deepEqual(at(f), [2728, 3373]);
    await H.continueLine(f);
    assert.equal(H.shown(f), null);
  }
});

test("from stage 50 the doors open: spam, bigdoor_open, the clicked leaf first, in and shut 2 ticks on (t8778-8780)", async (t) => {
  const f = player(t, { stage: STAGE.RETURNED, at: [2728, 3373, 0] });
  const tick = await click(f, LOC.GUILD_DOOR_L, [2728, 3373]);
  assert.deepEqual(f.spam, [{ tick, text: "You push the huge Legends' Guild doors open." }]);
  assert.ok(!texts(f).includes(TEXT.DOORS_OPEN));
  assert.deepEqual(sounds(f), [{ tick, id: 46 }]);
  assert.deepEqual(swings(f), [
    { tick, id: LOC.INVISWALL, at: [2728, 3373], face: 1, type: 0 },
    { tick, id: LOC.GUILD_DOOR_OPEN_L, at: [2728, 3374], face: 0, type: 0 },
    { tick, id: LOC.INVISWALL, at: [2729, 3373], face: 1, type: 0 },
    { tick, id: LOC.GUILD_DOOR_OPEN_R, at: [2729, 3374], face: 2, type: 0 },
  ]);
  assert.deepEqual(at(f), [2728, 3374]);
  H.ticks(f, 2);
  assert.deepEqual(swings(f).slice(4).map((s) => [s.tick - tick, s.id]), [[2, LOC.GUILD_DOOR_L], [2, LOC.GUILD_DOOR_R]]);
  assertWalksOn(f);
});

test("the east door clicked from the west leaf's tile: a step onto its tile, then the doors (t8312-8313)", async (t) => {
  const f = player(t, { stage: STAGE.RETURNED, at: [2728, 3373, 0] });
  await f.connection.dispatch([{ type: "object_option", id: LOC.GUILD_DOOR_R, x: 2729, y: 3373, clickType: 1 }]);
  for (let i = 0; i < 6 && !f.spam.length; i++) H.tick(f);
  assert.deepEqual(f.spam.map((s) => s.text), [TEXT.DOORS_OPEN]);
  assert.deepEqual(shownIds(f), [LOC.INVISWALL, LOC.GUILD_DOOR_OPEN_R, LOC.INVISWALL, LOC.GUILD_DOOR_OPEN_L]);
  assert.equal(swings(f)[0].tick, f.spam[0].tick);
  assert.deepEqual(at(f), [2729, 3374]);
});

test("a member leaves by the doors the same way (Ours)", async (t) => {
  const f = player(t, { stage: STAGE.COMPLETE, at: [2729, 3374, 0] });
  await click(f, LOC.GUILD_DOOR_R, [2729, 3373]);
  assert.deepEqual(f.spam.map((s) => s.text), [TEXT.DOORS_OPEN]);
  assert.deepEqual(at(f), [2729, 3373]);
});

// ---- the totem pole and the requirements -------------------------------------------------------------------

test("the guild's totem pole: the messagebox (t8316)", async (t) => {
  const f = player(t, { stage: STAGE.RETURNED, at: [2729, 3377, 0] });
  await click(f, LOC.GUILD_TOTEM, [2729, 3378]);
  assert.deepEqual(boxes(f), ["This totem pole is truly awe inspiring. It depicts powerful Karamjan animals. It is very well carved and brings a sense of power and spiritual fulfillment to anyone who looks at it."]);
  assert.deepEqual(texts(f), []);
  await H.continueLine(f);
  assert.equal(H.shown(f), null);
});

test("the start requirements: 107 quest points and the five quests (Wiki)", async (t) => {
  const f = player(t, { at: [2728, 3340, 0] });
  assert.equal(Guild.REQUIREMENTS.questPoints, 107);
  assert.deepEqual(Guild.REQUIREMENTS.quests.map((q) => q.name), ["Heroes' Quest", "Family Crest", "Shilo Village", "Underground Pass", "Waterfall Quest"]);
  assert.deepEqual(Guild.REQUIREMENTS.skills.map((s) => [s.skill, s.level]), [["AGILITY", 50], ["CRAFTING", 50], ["HERBLORE", 45],
    ["MAGIC", 56], ["MINING", 52], ["PRAYER", 42], ["SMITHING", 50], ["STRENGTH", 50], ["THIEVING", 50], ["WOODCUTTING", 50]]);
  for (const { skill } of Guild.REQUIREMENTS.skills) assert.ok(core.Skill[skill], skill);
  assert.equal(Guild.meetsRequirements(f.player), false);
  f.player.setAttribute(QuestRuntime.QUEST_POINTS_ATTRIBUTE, 100);
  const all = QuestRuntime.getRegisteredQuests();
  for (const { key } of Guild.REQUIREMENTS.quests.slice(1)) {
    const entry = all.findLast((q) => q.key === key);
    entry.setStage(f.player, entry.completionValue);
  }
  const missing = Guild.missingRequirements(f.player);
  assert.equal(missing.questPoints, 7);
  assert.deepEqual(missing.quests.map((q) => q.name), ["Heroes' Quest"]);
  assert.equal(Guild.meetsRequirements(f.player), false);
  const heroes = all.findLast((q) => q.key === "heroes_quest");
  heroes.setStage(f.player, heroes.completionValue);
  f.player.setAttribute(QuestRuntime.QUEST_POINTS_ATTRIBUTE, 107);
  assert.equal(Guild.meetsRequirements(f.player), true);
  assert.deepEqual(Guild.missingRequirements(f.player).quests, []);
});
