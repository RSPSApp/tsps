// From server/: node --test tests/legends-quest-yommi.test.cjs (after yarn build).
//
// Legends' Quest: the Yommi tree and the jungle's totem pole against the user's capture "Legends' Quest"
// (rev 243) and the Wiki. Planting, watering, felling, trimming, carving and lifting with the tick each
// message and loc change lands on, the dead sapling, damaged earth, the requirements, a relog, and the pole
// before and after the fight. Clicks and uses go through the real packet path; ticks in the comments are
// the capture's.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const { before, after, test } = require("node:test");
const H = require("./between-a-rock-harness.cjs");
const QuestRuntime = require("../plugins/quests/QuestRuntime");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { createCommon, STAGE, LOC, NPC, ITEM, VARP } = require("../plugins/quests/legendsquest/Common.LegendsQuest");
const Jungle = require("../plugins/quests/legendsquest/Jungle.LegendsQuest");
const Yommi = require("../plugins/quests/legendsquest/Yommi.LegendsQuest");

const { TEXT, TICKS, YOMMI_FORM_ATTRIBUTE, YOMMI_TILE_ATTRIBUTE } = Yommi;
const BUSY = 12393;
const MESBOX_TEXT = (229 << 16) | 3;
const RUNE_AXE = 1359;
const ADAMANT_AXE = 1357;
const AXE_ANIM = 867;
const SOIL = [2778, 2916];
const POLE = [2852, 2917];

// Until the quest's entry file registers this unit, the test stands in for it: the old single-file plugin
// would answer the same clicks. With the unit in the entry file, the real one is used as it is.
const ENTRY = require.resolve("../plugins/quests/quests/LegendsQuest.Quest.js");
const STAND_IN = !/legendsquest\/Yommi\.LegendsQuest/.test(fs.readFileSync(ENTRY, "utf8"));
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
    Jungle.register(api, common);
    Yommi.register(api, common);
    standInCommon = common;
  };
  require.cache[ENTRY] = entry;
}

let core;
const quest = () => QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === "legends_quest");

before(async () => {
  core = await H.boot();
  for (const [x, y] of [SOIL, POLE]) core.RegionManager.loadMapFiles(x, y);
});
after(() => H.shutdown());

function player(t, { stage = STAGE.SOURCE_WATER, items = [], at = [2777, 2917, 0], levels = {}, attributes = {} } = {}) {
  const f = H.actor(t, { items, at });
  f.calledOut = [];
  const skills = f.player.getSkillManager();
  for (const [name, value] of Object.entries({ HITPOINTS: 60, WOODCUTTING: 64, HERBLORE: 50, ...levels })) {
    skills.setMaxLevels(core.Skill[name], value);
    skills.setCurrentLevel(core.Skill[name], value, false);
  }
  quest().setStage(f.player, stage);
  for (const [key, value] of Object.entries(attributes)) f.player.setAttribute(key, value);
  if (STAND_IN) {
    const mine = (who) => who === f.player;
    standInCommon.units.talk = { gujuoTotem: (who, npc) => { if (mine(who)) f.calledOut.push({ tick: f.tick, name: "gujuoTotem", npc }); } };
    standInCommon.units.demon = {
      summon: (who, where, tile) => { if (mine(who)) f.calledOut.push({ tick: f.tick, name: "summon", where, tile: tile.slice(0, 2) }); },
    };
  }
  H.tick(f);
  return f;
}

const stage = (f) => quest().getStage(f.player);
const count = (f, id) => f.player.getInventory().getAmount(id);
const msgs = (f) => f.messages.filter((m) => !m.text.startsWith("You have unlocked a new music track"));
const texts = (f) => msgs(f).map((m) => m.text);
const boxes = (f) => H.callsNamed(f, "sendString").filter((c) => c.args[1] === MESBOX_TEXT).map((c) => c.args[0]);
const FORM_IDS = new Set([2945, 2946, 2947, 2948, 2949, 2950, 2951, 2952, 2953, 2954, 2955, 2956, 2957, 2936, 2937, 2938]);
/** Loc changes this client was sent, with the tick: [dt, id] from `from`. */
const shown = (f, from = 0) => H.callsNamed(f, "sendObject").filter((c) => FORM_IDS.has(c.args[0].getId()))
  .map((c) => [c.tick - from, c.args[0].getId()]);
const busy = (f, from = 0) => H.callsNamed(f, "sendVarbit").filter((c) => c.args[0] === BUSY).map((c) => [c.tick - from, c.args[1]]);
const form = (f) => Number(f.player.getAttribute(YOMMI_FORM_ATTRIBUTE) ?? 0);
const packed = ([x, y]) => (x << 14) | y;
const tree = (id) => ({ [YOMMI_FORM_ATTRIBUTE]: id, [YOMMI_TILE_ATTRIBUTE]: packed(SOIL) });

/** Plays ticks until the handler has answered (the click is taken on the next tick; the walk is the engine's). */
async function settle(f, limit) {
  const seen = () => f.messages.length + f.calls.length + f.animations.length;
  const start = seen();
  for (let i = 0; i < limit && seen() === start; i++) H.tick(f);
  return f.tick;
}
async function useOn(f, itemId, objectId, [x, y] = SOIL, limit = 8) {
  const slot = f.player.getInventory().getSlotForItemId(itemId);
  await f.connection.dispatch([{ type: "item_on_object", objectId, x, y, itemId, slot, widgetId: core.Inventory.INTERFACE_ID }]);
  return settle(f, limit);
}
async function click(f, id, [x, y], limit = 8) {
  await f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
  return settle(f, limit);
}
/** Logs the player in again with what was saved: the plugin's login hooks run as on a real login. */
function relog(f) {
  PluginManager.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
}
function random(t, value) {
  const original = Math.random;
  Math.random = () => value;
  t.after(() => { Math.random = original; });
}

// ---- growing ------------------------------------------------------------------------------------------------

test("planting: the baby at once, the seed two ticks in, the sapling at four, free at six (t7717-7723)", async (t) => {
  const f = player(t, { items: [[ITEM.YOMMI_SEEDS_GERMINATED, 3], ITEM.BLESSED_BOWL_PURE] });
  const planted = await useOn(f, ITEM.YOMMI_SEEDS_GERMINATED, LOC.FERTILE_SOIL);
  assert.deepEqual(msgs(f).map((m) => [m.tick - planted, m.text]), [[0, "You plant the Yommi tree seed in the soil."]]);
  assert.equal(count(f, ITEM.YOMMI_SEEDS_GERMINATED), 3);
  H.ticks(f, 7);
  assert.deepEqual(msgs(f).map((m) => [m.tick - planted, m.text]), [
    [0, "You plant the Yommi tree seed in the soil."], [2, "It starts to grow at a remarkable rate."],
    [4, "It looks as if this Yommi tree needs to be watered."],
  ]);
  assert.deepEqual(shown(f, planted), [[0, LOC.YOMMI_BABY], [4, LOC.YOMMI_SAPLING]]);
  assert.equal(count(f, ITEM.YOMMI_SEEDS_GERMINATED), 2);
  assert.deepEqual(busy(f, planted), [[0, 1], [6, 0]]);
  assert.equal(form(f), LOC.YOMMI_SAPLING);
  assert.ok(core.MapObjects.get(LOC.FERTILE_SOIL, new core.Location(...SOIL, 0), null), "the world's soil is untouched");
  assert.equal(stage(f), STAGE.SOURCE_WATER);
});

test("planting needs 45 Herblore and the pure water at hand (Wiki)", async (t) => {
  const f = player(t, { items: [ITEM.YOMMI_SEEDS_GERMINATED, ITEM.BLESSED_BOWL_PURE], levels: { HERBLORE: 44 } });
  await useOn(f, ITEM.YOMMI_SEEDS_GERMINATED, LOC.FERTILE_SOIL);
  assert.deepEqual(boxes(f), [TEXT.NO_HERBLORE]);
  const g = player(t, { items: [ITEM.YOMMI_SEEDS_GERMINATED, ITEM.BLESSED_BOWL] });
  await useOn(g, ITEM.YOMMI_SEEDS_GERMINATED, LOC.FERTILE_SOIL);
  assert.deepEqual(boxes(g), ["You'll need some pure sacred water to feed the tree when it starts growing."]);
  for (const who of [f, g]) {
    assert.deepEqual(shown(who), []);
    assert.equal(count(who, ITEM.YOMMI_SEEDS_GERMINATED), 1);
    assert.equal(form(who), 0);
  }
});

test("an unwatered sapling is dead 53 ticks later; the axe clears it, the earth heals in 49 (t7774, t7820, t7869)", async (t) => {
  random(t, 0.2); // logs, logs, logs
  const f = player(t, { items: [RUNE_AXE, ITEM.YOMMI_SEEDS_GERMINATED], attributes: tree(LOC.YOMMI_SAPLING) });
  relog(f);
  const from = f.tick;
  H.ticks(f, TICKS.ROT + 1);
  assert.deepEqual(shown(f, from), [[0, LOC.YOMMI_SAPLING], [TICKS.ROT, LOC.YOMMI_SAPLING_DEAD]]);
  const cut = await useOn(f, RUNE_AXE, LOC.YOMMI_SAPLING_DEAD);
  assert.deepEqual(msgs(f).map((m) => [m.tick - cut, m.text]), [
    [0, "You use your axe on the dead sapling Yommi tree."], [0, "You get some logs."], [0, "You get some logs."], [0, "You get some logs."],
  ]);
  assert.equal(count(f, ITEM.LOGS), 3);
  assert.deepEqual(f.animations.map((a) => [a.tick - cut, a.id]), [[0, AXE_ANIM]]);
  assert.deepEqual(shown(f, cut).slice(-1), [[0, LOC.DAMAGED_EARTH]]);
  await useOn(f, ITEM.YOMMI_SEEDS_GERMINATED, LOC.DAMAGED_EARTH);
  assert.deepEqual(texts(f).slice(-2), ["This soil doesn't contain any nutrients at the moment.", "Come back later, when mother nature will have healed it."]);
  assert.equal(count(f, ITEM.YOMMI_SEEDS_GERMINATED), 1);
  H.ticks(f, cut + 50 - f.tick);
  assert.equal(form(f), 0);
  assert.deepEqual(shown(f, cut).slice(-1), [[49, LOC.FERTILE_SOIL]]);
});

test("Wiki: magic logs one roll in ten, and a roll of nothing ends them", async (t) => {
  random(t, 0.05);
  const f = player(t, { items: [RUNE_AXE], attributes: tree(LOC.YOMMI_SAPLING_DEAD) });
  relog(f);
  await useOn(f, RUNE_AXE, LOC.YOMMI_SAPLING_DEAD);
  assert.equal(count(f, ITEM.MAGIC_LOGS), 3);
  const g = player(t, { items: [RUNE_AXE], attributes: tree(LOC.YOMMI_SAPLING_DEAD) });
  random(t, 0.7);
  relog(g);
  await useOn(g, RUNE_AXE, LOC.YOMMI_SAPLING_DEAD);
  assert.deepEqual(texts(g), [TEXT.CLEAR_SAPLING]);
  assert.equal(count(g, ITEM.LOGS) + count(g, ITEM.MAGIC_LOGS), 0);
});

test("watering: the bowl emptied at once, the adult at four ticks, free at six (t7887-7893)", async (t) => {
  const f = player(t, { items: [ITEM.BLESSED_BOWL_PURE], attributes: tree(LOC.YOMMI_SAPLING) });
  relog(f);
  const watered = await useOn(f, ITEM.BLESSED_BOWL_PURE, LOC.YOMMI_SAPLING);
  assert.equal(count(f, ITEM.BLESSED_BOWL), 1);
  assert.equal(count(f, ITEM.BLESSED_BOWL_PURE), 0);
  H.ticks(f, 7);
  assert.deepEqual(msgs(f).map((m) => [m.tick - watered, m.text]), [
    [0, "You water the Yommi tree from the Golden Bowl..."], [2, "It grows at a remarkable rate..."],
    [4, "Soon the tree stops growing."], [6, "It looks tall enough now to make a good-sized totem pole."],
  ]);
  assert.deepEqual(shown(f, watered).slice(-1), [[4, LOC.YOMMI_ADULT]]);
  assert.deepEqual(busy(f, watered), [[0, 1], [6, 0]]);
});

// ---- the totem ------------------------------------------------------------------------------------------------

test("felling, trimming and carving: two ticks each with the axe, then Lift gives the totem and stage 30 (t7897-7931)", async (t) => {
  random(t, 0.7); // no logs from the fall, as in the capture
  const f = player(t, { items: [RUNE_AXE], attributes: tree(LOC.YOMMI_ADULT) });
  relog(f);
  const steps = [
    [LOC.YOMMI_ADULT, LOC.YOMMI_FELLED, ["You prepare to chop the Yommi tree.", "You chop the Yommi tree down."], 4],
    [LOC.YOMMI_FELLED, LOC.YOMMI_TRIMMED, ["You professionally wield your axe...", "and trim the branches from the Yommi Tree."], 2],
    [LOC.YOMMI_TRIMMED, LOC.YOMMI_TOTEM, ["You professionally wield your axe...", "as you carve a wonderful totem pole from the Yommi tree trunk."], 2],
  ];
  for (const [from, to, lines, free] of steps) {
    const marks = { messages: msgs(f).length, busy: busy(f).length, shown: shown(f).length };
    const used = await useOn(f, RUNE_AXE, from);
    assert.deepEqual(f.animations.filter((a) => a.tick === used).map((a) => a.id), [AXE_ANIM]);
    H.ticks(f, 5);
    assert.deepEqual(msgs(f).slice(marks.messages).map((m) => [m.tick - used, m.text]), [[0, lines[0]], [2, lines[1]]]);
    assert.deepEqual(shown(f, used).slice(marks.shown), [[2, to]]);
    assert.deepEqual(busy(f, used).slice(marks.busy), [[0, 1], [free, 0]]);
  }
  assert.equal(count(f, ITEM.LOGS), 0);
  const lifted = await click(f, LOC.YOMMI_TOTEM, SOIL);
  assert.equal(f.animations.at(-1).id, 827);
  assert.equal(count(f, ITEM.YOMMI_TOTEM), 0);
  H.tick(f);
  assert.deepEqual(msgs(f).slice(-2).map((m) => [m.tick - lifted, m.text]), [[0, "This totem pole looks very heavy...."], [1, "But you manage to lift it."]]);
  assert.equal(count(f, ITEM.YOMMI_TOTEM), 1);
  assert.equal(stage(f), STAGE.TOTEM);
  assert.deepEqual(shown(f, lifted).slice(-1), [[1, LOC.DAMAGED_EARTH]]);
  H.ticks(f, 9);
  assert.deepEqual(shown(f, lifted).slice(-1), [[10, LOC.FERTILE_SOIL]]);
  assert.equal(form(f), 0);
});

test("the tree needs 50 Woodcutting and a rune axe or better (Wiki)", async (t) => {
  const f = player(t, { items: [RUNE_AXE], levels: { WOODCUTTING: 49 }, attributes: tree(LOC.YOMMI_ADULT) });
  relog(f);
  await useOn(f, RUNE_AXE, LOC.YOMMI_ADULT);
  assert.deepEqual(boxes(f), [TEXT.NO_WOODCUTTING]);
  const g = player(t, { items: [ADAMANT_AXE], attributes: tree(LOC.YOMMI_ADULT) });
  relog(g);
  await useOn(g, ADAMANT_AXE, LOC.YOMMI_ADULT);
  assert.deepEqual(boxes(g), [TEXT.NO_AXE]);
  for (const who of [f, g]) {
    assert.equal(form(who), LOC.YOMMI_ADULT);
    assert.deepEqual(texts(who), []);
  }
});

test("Lift with a full inventory refuses and the totem stays (Ours)", async (t) => {
  const f = player(t, { items: Array(28).fill(ITEM.LOGS), attributes: tree(LOC.YOMMI_TOTEM) });
  relog(f);
  await click(f, LOC.YOMMI_TOTEM, SOIL);
  H.ticks(f, 2);
  assert.deepEqual(boxes(f), [TEXT.NO_ROOM]);
  assert.equal(form(f), LOC.YOMMI_TOTEM);
  assert.equal(stage(f), STAGE.SOURCE_WATER);
});

test("a relog shows the tree again as it was saved, and another player's click on it does nothing", async (t) => {
  const f = player(t, { items: [RUNE_AXE], attributes: tree(LOC.YOMMI_TRIMMED) });
  relog(f);
  assert.deepEqual(shown(f).map(([, id]) => id), [LOC.YOMMI_TRIMMED]);
  relog(f);
  assert.deepEqual(shown(f).map(([, id]) => id), [LOC.YOMMI_TRIMMED, LOC.YOMMI_TRIMMED]);
  const other = player(t, { items: [RUNE_AXE] });
  await useOn(other, RUNE_AXE, LOC.YOMMI_TRIMMED);
  H.ticks(other, 3);
  assert.deepEqual(texts(other).filter((text) => text !== "Nothing interesting happens."), []);
  assert.equal(form(f), LOC.YOMMI_TRIMMED);
});

// ---- the totem pole -------------------------------------------------------------------------------------------

test("Look before the fight: the box and the evil pole for 19 ticks, which refuses everything (t7976-7995)", async (t) => {
  const f = player(t, { stage: STAGE.TOTEM, items: [ITEM.YOMMI_TOTEM], at: [2851, 2917, 0] });
  const looked = await click(f, LOC.TOTEM_POLE, POLE);
  assert.deepEqual(boxes(f), ["This totem pole looks corrupted. You don't like to look at it for too<br>long."]);
  assert.deepEqual(shown(f, looked), [[0, LOC.TOTEM_POLE_EVIL]]);
  await H.continueLine(f);
  await click(f, LOC.TOTEM_POLE_EVIL, POLE);
  await useOn(f, ITEM.YOMMI_TOTEM, LOC.TOTEM_POLE_EVIL, POLE);
  assert.deepEqual(texts(f), ["Nothing interesting happens.", "Nothing interesting happens."]);
  assert.equal(stage(f), STAGE.TOTEM);
  H.ticks(f, looked + 20 - f.tick);
  assert.deepEqual(shown(f, looked).slice(-1), [[19, LOC.TOTEM_POLE]]);
  assert.ok(core.MapObjects.get(LOC.TOTEM_POLE, new core.Location(...POLE, 0), null), "the world's pole is untouched");
});

test("the totem on the pole: the box, then stage 32 and the demon called for at the pole (t8012-8014)", async (t) => {
  const f = player(t, { stage: STAGE.TOTEM, items: [ITEM.YOMMI_TOTEM], at: [2851, 2917, 0] });
  await useOn(f, ITEM.YOMMI_TOTEM, LOC.TOTEM_POLE, POLE);
  assert.deepEqual(boxes(f), [TEXT.POLE_SUMMON]);
  assert.equal(stage(f), STAGE.TOTEM);
  await H.continueLine(f);
  assert.equal(stage(f), STAGE.DEMON_TOTEM);
  assert.equal(count(f, ITEM.YOMMI_TOTEM), 1);
  if (STAND_IN) assert.deepEqual(f.calledOut, [{ tick: f.tick, name: "summon", where: "totem", tile: POLE }]);
});

test("after the fight: the box and the good pole, then a tick on stage 40, the totem gone and Gujuo (t8156-8159)", async (t) => {
  const f = player(t, { stage: STAGE.DEMON_FINAL, items: [ITEM.YOMMI_TOTEM], at: [2851, 2917, 0] });
  const used = await useOn(f, ITEM.YOMMI_TOTEM, LOC.TOTEM_POLE, POLE);
  assert.deepEqual(boxes(f), [TEXT.POLE_REPLACE]);
  assert.deepEqual(shown(f, used), [[0, LOC.TOTEM_POLE_GOOD]]);
  await H.continueLine(f);
  assert.equal(stage(f), STAGE.DEMON_FINAL);
  H.tick(f);
  assert.equal(stage(f), STAGE.REPLACED);
  assert.equal(count(f, ITEM.YOMMI_TOTEM), 0);
  if (STAND_IN) {
    const gujuo = standInCommon.findSpawn(f.player, NPC.GUJUO);
    assert.deepEqual(H.xy(gujuo.getLocation()), [POLE[0] + 2, POLE[1] + 2, 0]);
    assert.deepEqual(f.calledOut, [{ tick: f.tick, name: "gujuoTotem", npc: gujuo }]);
  }
  H.ticks(f, used + 20 - f.tick);
  assert.deepEqual(shown(f, used).slice(-1), [[19, LOC.TOTEM_POLE]]);
  const looked = await click(f, LOC.TOTEM_POLE, POLE);
  assert.equal(boxes(f).at(-1), TEXT.POLE_GOOD);
  assert.deepEqual(shown(f, looked).slice(-1), [[0, LOC.TOTEM_POLE_GOOD]]);
});

test("a totem carved after the pole was replaced does nothing on it (Wiki)", async (t) => {
  const f = player(t, { stage: STAGE.COMPLETE, items: [ITEM.YOMMI_TOTEM], at: [2851, 2917, 0] });
  await useOn(f, ITEM.YOMMI_TOTEM, LOC.TOTEM_POLE, POLE);
  assert.deepEqual(texts(f), ["Nothing interesting happens."]);
  assert.deepEqual(boxes(f), []);
  assert.equal(count(f, ITEM.YOMMI_TOTEM), 1);
});
