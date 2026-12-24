// From server/: node --test tests/legends-quest-jungle.test.cjs (after yarn build).
//
// Legends' Quest above ground in the Kharazi Jungle against the user's capture "Legends' Quest" (rev 243)
// and the Wiki: the Radimus notes and the mapping, hacking through the thicket, the bullroarer and Gujuo,
// the mossy rocks, the reeds and the pool, the seeds, the bravery potion. Message text and kind, boxes and
// menus, animations, sounds, loc changes, tiles, items, the stage and the tick each lands on. Clicks, uses
// and answers go through the real packet path. Ticks in the comments are the capture's.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const H = require("./between-a-rock-harness.cjs");
const QuestRuntime = require("../plugins/quests/QuestRuntime");
const { STAGE, LOC, NPC, ITEM, ATTR } = require("../plugins/quests/legendsquest/Common.LegendsQuest");
const { registeredCommon } = require("../plugins/quests/legendsquest/TalkGuild.LegendsQuest");
const Jungle = require("../plugins/quests/legendsquest/Jungle.LegendsQuest");

const { TEXT, SEQ, SFX, statusSheet } = Jungle;
const BUSY = 12393;
const MESBOX_TEXT = (229 << 16) | 3;
const OBJBOX_TEXT = (193 << 16) | 2;
const DOUBLE_TEXT = (11 << 16) | 2;
const RUNE_AXE = 1359;

let core;
let common;
const quest = () => QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === "legends_quest");

before(async () => {
  core = await H.boot();
  common = registeredCommon();
  for (const [x, y] of [[2798, 2940], [2866, 2938], [2781, 2936], [2772, 9341], [2837, 2915], [2863, 2928], [2728, 3349]]) {
    core.RegionManager.loadMapFiles(x, y);
  }
});
after(() => H.shutdown());

function player(t, { stage = STAGE.STARTED, items = [], at = [2863, 2928, 0], worn = [], levels = {}, attributes = {} } = {}) {
  // A stump left by the test before grows back on the world's clock: let it, before recording starts.
  for (let i = 0; i < 8; i++) { core.World.processCycle++; core.TaskManager.process(); }
  const f = H.actor(t, { items, at, worn });
  f.spam = [];
  f.sounds = [];
  const sender = f.player.getPacketSender();
  const typed = sender.sendTypedMessage.bind(sender);
  sender.sendTypedMessage = (type, text, ...rest) => {
    if (type === core.ChatType.SPAM) f.spam.push({ tick: f.tick, text });
    return typed(type, text, ...rest);
  };
  const effect = sender.sendSoundEffect.bind(sender);
  sender.sendSoundEffect = (id, ...rest) => { f.sounds.push({ tick: f.tick, id }); return effect(id, ...rest); };
  // World loc changes go to every client with the tile in its scene: here, this one.
  t.mock.method(core.World, "forEachNetworkPlayer", (visit) => visit(f.player));
  t.mock.method(f.player.getSession(), "isTileInScene", () => true);
  const skills = f.player.getSkillManager();
  for (const [name, value] of Object.entries({ HITPOINTS: 60, WOODCUTTING: 64, CRAFTING: 60, AGILITY: 60, HERBLORE: 50, ...levels })) {
    skills.setMaxLevels(core.Skill[name], value);
    skills.setCurrentLevel(core.Skill[name], value, false);
  }
  if (stage) quest().setStage(f.player, stage);
  for (const [key, value] of Object.entries(attributes)) f.player.setAttribute(key, value);
  H.tick(f);
  return f;
}

const KIT = [ITEM.RADIMUS_NOTES, RUNE_AXE, ITEM.MACHETE];
const at = (f) => H.xy(f.player.getLocation());
const stage = (f) => quest().getStage(f.player);
const count = (f, id) => f.player.getInventory().getAmount(id);
/** Game messages, without the music unlocks a first visit to a region sends. */
const msgs = (f) => f.messages.filter((m) => !m.text.startsWith("You have unlocked a new music track"));
const texts = (f) => msgs(f).map((m) => m.text);
const strings = (f, uid) => H.callsNamed(f, "sendString").filter((c) => c.args[1] === uid).map((c) => c.args[0]);
const boxes = (f) => strings(f, MESBOX_TEXT);
const itemBoxes = (f) => strings(f, OBJBOX_TEXT);
const doubleBoxes = (f) => strings(f, DOUBLE_TEXT);
const anims = (f, from = 0) => f.animations.filter((a) => a.tick >= from).map((a) => a.id);
const tickOf = (f, text) => msgs(f).find((m) => m.text === text)?.tick;
const locs = (f, ids) => H.callsNamed(f, "sendObject").filter((c) => ids.includes(c.args[0].getId()))
  .map((c) => ({ tick: c.tick, id: c.args[0].getId(), at: H.xy(c.args[0].getLocation()).slice(0, 2) }));
const busyValues = (f) => H.callsNamed(f, "sendVarbit").filter((c) => c.args[0] === BUSY).map((c) => c.args[1]);
const shownText = (f) => H.shown(f)?.text;

function random(t, value) {
  const original = Math.random;
  Math.random = typeof value === "function" ? value : () => value;
  t.after(() => { Math.random = original; });
  return () => { Math.random = original; };
}

/** Clicks a loc and plays ticks until `seen` changes (the walk to it is the engine's). */
async function click(f, id, tile, clickType = 1, limit = 8) {
  const seen = () => f.messages.length + f.calls.length + f.animations.length;
  const start = seen();
  await f.connection.dispatch([{ type: "object_option", id, x: tile[0], y: tile[1], clickType }]);
  for (let i = 0; i < limit && seen() === start; i++) H.tick(f);
  return f.tick;
}
async function useOn(f, itemId, objectId, [x, y], limit = 8) {
  const seen = () => f.messages.length + f.calls.length + f.animations.length;
  const start = seen();
  const slot = f.player.getInventory().getSlotForItemId(itemId);
  await f.connection.dispatch([{ type: "item_on_object", objectId, x, y, itemId, slot, widgetId: core.Inventory.INTERFACE_ID }]);
  for (let i = 0; i < limit && seen() === start; i++) H.tick(f);
  return f.tick;
}
async function useItems(f, itemId, onItemId) {
  const inventory = f.player.getInventory();
  await f.connection.dispatch([{
    type: "inventory_use_on", slot: inventory.getSlotForItemId(itemId), itemId,
    target: { kind: "inventory", slot: inventory.getSlotForItemId(onItemId), itemId: onItemId },
  }]);
  H.tick(f);
}
const press = (f) => H.continueLine(f);
function assertFree(f) {
  assert.equal(f.player.getMovementQueue().isMovementBlocked?.() ?? false, false, "free to walk on");
  assert.equal(f.player.getAttribute("agility.obstacle") ?? null, null, "not busy");
}

// ---- Radimus notes ------------------------------------------------------------------------------------------

test("Read on the notes: the item box, the menu and the three briefing boxes (t290-302)", async (t) => {
  const f = player(t, { items: [ITEM.RADIMUS_NOTES], at: [2728, 3349, 0] });
  await H.itemOption(f, ITEM.RADIMUS_NOTES, "Read");
  assert.deepEqual(itemBoxes(f), [TEXT.NOTES_LOOK]);
  assert.equal(H.shown(f).who, "ItemStatementDialogue");
  await press(f);
  assert.deepEqual([H.shown(f).title, H.shown(f).text], ["Select an option", "Read Mission Briefing. | Start Mapping Kharazi Jungle."]);
  await H.choose(f, "Read Mission Briefing.");
  assert.equal(shownText(f), TEXT.BRIEFING[0]);
  await press(f);
  assert.equal(shownText(f), "completed your task.");
  await press(f);
  assert.equal(shownText(f), TEXT.BRIEFING[2]);
  await press(f);
  assert.equal(H.shown(f), null);
  assert.deepEqual(texts(f), [], "nothing goes to the chat as a game message");
});

test("Start Mapping outside the jungle refuses with a box (t304-307)", async (t) => {
  const f = player(t, { items: [ITEM.RADIMUS_NOTES, ITEM.PAPYRUS, ITEM.CHARCOAL], at: [2728, 3349, 0] });
  await H.itemOption(f, ITEM.RADIMUS_NOTES, "Read");
  await press(f);
  await H.choose(f, "Start Mapping Kharazi Jungle.");
  assert.equal(shownText(f), TEXT.NOT_IN_JUNGLE);
  assert.equal(count(f, ITEM.PAPYRUS), 1);
  await press(f);
  assert.equal(H.shown(f), null);
});

test("Complete maps a section: the boxes, the mapping animation, a papyrus, the status sheet (t530-539)", async (t) => {
  random(t, 0.9);
  const f = player(t, { items: [ITEM.RADIMUS_NOTES, [ITEM.PAPYRUS, 1], ITEM.CHARCOAL, ITEM.PAPYRUS], at: [2790, 2925, 0] });
  await H.itemOption(f, ITEM.RADIMUS_NOTES, "Complete");
  assert.deepEqual(boxes(f), [TEXT.MAP_PREPARE]);
  assert.deepEqual(anims(f), []);
  const papyrus = count(f, ITEM.PAPYRUS);
  await press(f);
  const drawn = f.tick;
  assert.deepEqual(f.animations, [{ tick: drawn, id: SEQ.MAPPING }]);
  assert.equal(count(f, ITEM.PAPYRUS), papyrus, "the papyrus goes with the result, a tick on");
  H.tick(f);
  assert.equal(shownText(f), TEXT.MAP_ADDED);
  assert.equal(count(f, ITEM.PAPYRUS), papyrus - 1);
  assert.equal(count(f, ITEM.CHARCOAL), 1);
  await press(f);
  assert.deepEqual(f.animations.map((a) => a.id), [SEQ.MAPPING, SEQ.MAPPING]);
  assert.deepEqual(texts(f), []);
  H.tick(f);
  assert.deepEqual(msgs(f).map((m) => [m.tick, m.text]), [[f.tick, TEXT.MAP_MORE]]);
  assert.equal(shownText(f), "*** Mapping the Kharazi Jungle ***<br><col=ff0000>Eastern Kharazi Jungle - *** Incomplete ***<br>"
    + "<col=ff0000>Middle Kharazi Jungle- *** Incomplete ***<br><col=0000ff>Western Kharazi Jungle- *** Completed ***");
  assert.equal(H.shown(f).who, "ItemStatementDialogue");
  await press(f);
  assert.equal(H.shown(f), null);
  assert.equal(stage(f), STAGE.STARTED);
  assert.equal(Number(f.player.getAttribute(ATTR.MAP)), 1);
});

test("the last section: Well done with the finished notes, then the swap, stage 2 and the full sheet (t639-648)", async (t) => {
  random(t, 0.9);
  const f = player(t, { items: [ITEM.PAPYRUS, ITEM.RADIMUS_NOTES, ITEM.CHARCOAL], at: [2913, 2925, 0], attributes: { [ATTR.MAP]: 3 } });
  const slot = f.player.getInventory().getSlotForItemId(ITEM.RADIMUS_NOTES);
  await H.itemOption(f, ITEM.RADIMUS_NOTES, "Read");
  await press(f);
  await H.choose(f, "Start Mapping Kharazi Jungle.");
  assert.equal(shownText(f), TEXT.MAP_PREPARE);
  await press(f);
  H.tick(f);
  await press(f);
  H.tick(f);
  assert.equal(shownText(f), TEXT.MAP_DONE);
  assert.equal(H.callsNamed(f, "sendItemOnInterface").at(-1)?.args.includes(ITEM.RADIMUS_NOTES_COMPLETE) ?? true, true);
  assert.equal(stage(f), STAGE.STARTED, "the stage waits for the box");
  assert.equal(count(f, ITEM.RADIMUS_NOTES), 1);
  await press(f);
  assert.equal(stage(f), STAGE.STARTED);
  H.tick(f);
  assert.equal(stage(f), STAGE.MAPPED);
  assert.equal(count(f, ITEM.RADIMUS_NOTES), 0);
  assert.equal(f.player.getInventory().getSlotForItemId(ITEM.RADIMUS_NOTES_COMPLETE), slot, "swapped in its own slot");
  assert.equal(shownText(f), statusSheet(7));
  assert.ok(!shownText(f).includes("ff0000"));
  assert.deepEqual(texts(f), [], "no 'still have some sections' on the last one");
  await press(f);
  assert.equal(H.shown(f), null);
});

test("Wiki: a failed attempt keeps the papyrus; a mapped section says so and shows the sheet", async (t) => {
  const restore = random(t, 0);
  const f = player(t, { items: [ITEM.RADIMUS_NOTES, ITEM.PAPYRUS, ITEM.CHARCOAL], at: [2853, 2925, 0] });
  await H.itemOption(f, ITEM.RADIMUS_NOTES, "Complete");
  await press(f);
  H.tick(f);
  assert.equal(shownText(f), TEXT.MAP_MESS);
  assert.equal(count(f, ITEM.PAPYRUS), 1);
  assert.equal(Number(f.player.getAttribute(ATTR.MAP) ?? 0), 0);
  await press(f);
  assert.equal(H.shown(f), null);
  restore();

  f.player.setAttribute(ATTR.MAP, 2);
  await H.itemOption(f, ITEM.RADIMUS_NOTES, "Complete");
  assert.equal(shownText(f), TEXT.MAP_ALREADY);
  await press(f);
  assert.equal(shownText(f), statusSheet(2));
  assert.equal(count(f, ITEM.PAPYRUS), 1);
});

test("mapping needs papyrus, charcoal and 50 Crafting (Wiki)", async (t) => {
  const f = player(t, { items: [ITEM.RADIMUS_NOTES, ITEM.CHARCOAL], at: [2853, 2925, 0] });
  await H.itemOption(f, ITEM.RADIMUS_NOTES, "Complete");
  assert.equal(shownText(f), TEXT.MAP_NO_MATERIALS);
  const g = player(t, { items: [ITEM.RADIMUS_NOTES, ITEM.CHARCOAL, ITEM.PAPYRUS], at: [2853, 2925, 0], levels: { CRAFTING: 49 } });
  await H.itemOption(g, ITEM.RADIMUS_NOTES, "Complete");
  assert.equal(shownText(g), TEXT.MAP_NO_CRAFTING);
  assert.deepEqual(anims(g), []);
});

test("Read on the finished notes: its box, the menu, the briefing and Close (t1840-1850)", async (t) => {
  const f = player(t, { stage: STAGE.MAPPED, items: [ITEM.RADIMUS_NOTES_COMPLETE] });
  await H.itemOption(f, ITEM.RADIMUS_NOTES_COMPLETE, "Read");
  assert.equal(shownText(f), "The map of the Kharazi Jungle is complete! Radimus<br>Erkle will be pleased.");
  await press(f);
  assert.equal(shownText(f), "Read Mission Briefing. | Close.");
  await H.choose(f, "Read Mission Briefing.");
  assert.equal(shownText(f), TEXT.BRIEFING[0]);
  await H.finishChat(f);
  await H.itemOption(f, ITEM.RADIMUS_NOTES_COMPLETE, "Read");
  await press(f);
  await H.choose(f, "Close.");
  assert.equal(H.shown(f), null);
  assert.deepEqual(texts(f), [TEXT.NOTES_AWAY]);
});

// ---- hacking into the jungle --------------------------------------------------------------------------------

test("a jungle tree: the swing, through on the roll two ticks in, the landing, the stump for 7 ticks (t485-494)", async (t) => {
  random(t, 0.2); // through on the first roll, no wood (0.2 < 0.25 passes both; wood needs < 0.25 too)
  const f = player(t, { items: KIT, at: [2798, 2944, 0] });
  const swing = await click(f, LOC.JUNGLE_TREE_2, [2798, 2942]);
  assert.equal(tickOf(f, TEXT.SWING_TREE), swing);
  assert.deepEqual(f.animations.filter((a) => a.id === 867).map((a) => a.tick), [swing]);
  const from = at(f);
  H.ticks(f, 2);
  assert.equal(tickOf(f, TEXT.THROUGH_TREE), swing + 2);
  assert.equal(tickOf(f, TEXT.DEEPER), swing + 2, "the landing tile is another plant's");
  assert.deepEqual(at(f), [2798, 2942 + Math.sign(2942 - from[1]), 0]);
  assert.deepEqual(f.sounds, [], "a tree makes no chopping sound");
  assert.deepEqual(locs(f, [LOC.JUNGLE_STUMP_2]), [{ tick: swing + 2, id: LOC.JUNGLE_STUMP_2, at: [2798, 2942] }]);
  assert.equal(count(f, ITEM.LOGS), 1);
  assert.deepEqual(texts(f).slice(-4), [TEXT.SWING_TREE, TEXT.WOOD, TEXT.THROUGH_TREE, TEXT.DEEPER]);
  H.ticks(f, 6);
  assert.deepEqual(locs(f, [LOC.JUNGLE_TREE_2]), []);
  H.tick(f);
  assert.deepEqual(locs(f, [LOC.JUNGLE_TREE_2]), [{ tick: swing + 9, id: LOC.JUNGLE_TREE_2, at: [2798, 2942] }]);
  assertFree(f);
});

test("a tree that holds: the axe again two ticks in and then every four (t791-821)", async (t) => {
  random(t, 0.99);
  const f = player(t, { items: KIT, at: [2798, 2944, 0] });
  const swing = await click(f, LOC.JUNGLE_TREE_2, [2798, 2942]);
  H.ticks(f, 11);
  assert.deepEqual(f.animations.filter((a) => a.id === 867).map((a) => a.tick - swing), [0, 2, 6, 10]);
  assert.deepEqual(texts(f), [TEXT.SWING_TREE]);
  // Walking off ends it.
  f.player.setLocation(new core.Location(2798, 2946, 0));
  H.ticks(f, 6);
  assert.deepEqual(f.animations.filter((a) => a.id === 867).map((a) => a.tick - swing), [0, 2, 6, 10]);
});

test("cutting in with the full bowl can dry it, before the swing's message (t7626); the bowl keeps its slot", async (t) => {
  let roll = 0.99;
  random(t, () => roll);
  const f = player(t, { items: [...KIT, ITEM.BLESSED_BOWL_PURE], at: [2798, 2944, 0], attributes: { [ATTR.BOWL_USES]: 3 } });
  await click(f, LOC.JUNGLE_TREE_2, [2798, 2942]);
  assert.deepEqual(texts(f), [TEXT.SWING_TREE], "a chance, not a rule");
  roll = 0;
  await click(f, LOC.JUNGLE_TREE_2, [2798, 2942]);
  assert.deepEqual(texts(f).slice(1, 4), [...TEXT.EVAPORATES, TEXT.SWING_TREE]);
  assert.equal(f.player.getInventory().getItems()[KIT.length].getId(), ITEM.BLESSED_BOWL);
  assert.equal(f.player.getAttribute(ATTR.BOWL_USES), 0);
});

test("a teleport mid-chop ends it: no crossing, the tree still standing, no wood and no XP", async (t) => {
  let roll = 0.99; // every roll fails until the teleport, then every roll would get through with wood
  random(t, () => roll);
  const f = player(t, { items: KIT, at: [2798, 2944, 0] });
  const swing = await click(f, LOC.JUNGLE_TREE_2, [2798, 2942]);
  H.ticks(f, 4);
  core.TeleportHandler.teleport(f.player, new core.Location(2728, 3349, 0), core.TeleportType.NORMAL, false);
  roll = 0;
  H.ticks(f, 12);
  assert.deepEqual(at(f), [2728, 3349, 0]);
  assert.deepEqual(texts(f), [TEXT.SWING_TREE]);
  assert.deepEqual(f.animations.filter((a) => a.id === 867).map((a) => a.tick - swing), [0, 2]);
  assert.deepEqual(locs(f, [LOC.JUNGLE_STUMP_2]), []);
  assert.ok(core.MapObjects.get(LOC.JUNGLE_TREE_2, new core.Location(2798, 2942, 0), null), "the tree stands");
  assert.equal(count(f, ITEM.LOGS), 0);
  assert.deepEqual(f.xp, []);
});

test("placed elsewhere in one tick mid-chop (an admin's teleport): likewise, and not pulled back", async (t) => {
  let roll = 0.99;
  random(t, () => roll);
  const g = player(t, { items: KIT, at: [2798, 2944, 0] });
  await click(g, LOC.JUNGLE_TREE_2, [2798, 2942]);
  H.ticks(g, 1);
  roll = 0;
  g.player.moveTo(new core.Location(2728, 3349, 0));
  H.ticks(g, 8);
  assert.deepEqual(at(g), [2728, 3349, 0], "not pulled back through the tree");
  assert.deepEqual(texts(g), [TEXT.SWING_TREE]);
  assert.deepEqual(locs(g, [LOC.JUNGLE_STUMP_2]), []);
  assert.deepEqual([count(g, ITEM.LOGS), g.xp], [0, []]);
});

test("a jungle bush: the machete and its sound every tick, wood, through on a roll (t492-498)", async (t) => {
  random(t, 0.4); // wood and through on the first roll
  const f = player(t, { items: KIT, at: [2798, 2941, 0] });
  const swing = await click(f, LOC.JUNGLE_PLANT_1, [2798, 2940]);
  H.ticks(f, 3);
  assert.deepEqual(msgs(f).map((m) => [m.tick - swing, m.text]), [
    [0, TEXT.SWING_BUSH], [2, TEXT.WOOD], [2, TEXT.THROUGH_BUSH], [2, TEXT.DEEPER],
  ]);
  assert.deepEqual(f.animations.filter((a) => a.id === SEQ.MACHETE).map((a) => a.tick - swing), [1]);
  assert.deepEqual(f.sounds.map((s) => [s.tick - swing, s.id]), [[0, SFX.WOODCHOP], [1, SFX.WOODCHOP], [2, SFX.WOODCHOP], [2, SFX.WOODCHOP]]);
  assert.deepEqual(at(f), [2798, 2939, 0]);
  assert.equal(count(f, ITEM.LOGS), 1);
  assert.deepEqual(f.xp.map((x) => x.amount), [25]);
  assert.deepEqual(locs(f, [LOC.JUNGLE_PLANT_SLASHED]), [{ tick: swing + 2, id: LOC.JUNGLE_PLANT_SLASHED, at: [2798, 2940] }]);
  H.ticks(f, 6);
  assert.deepEqual(locs(f, [LOC.JUNGLE_PLANT_1]), [{ tick: swing + 9, id: LOC.JUNGLE_PLANT_1, at: [2798, 2940] }]);
  assertFree(f);
});

test("a bush that holds: a second sound on the rolls at two ticks and every four; a second click keeps the clock (t699-705, t3098)", async (t) => {
  random(t, 0.99);
  const f = player(t, { items: KIT, at: [2866, 2936, 0] });
  const swing = await click(f, LOC.JUNGLE_PLANT_1, [2866, 2935]);
  H.ticks(f, 3);
  await f.connection.dispatch([{ type: "object_option", id: LOC.JUNGLE_PLANT_1, x: 2866, y: 2935, clickType: 1 }]);
  H.ticks(f, 4);
  const perTick = (list) => [0, 1, 2, 3, 4, 5, 6, 7].map((dt) => list.filter((entry) => entry.tick - swing === dt).length);
  assert.deepEqual(perTick(f.animations.filter((a) => a.id === SEQ.MACHETE)), [0, 1, 1, 1, 1, 1, 1, 1]);
  assert.equal(f.sounds.length, perTick(f.sounds).reduce((sum, n) => sum + n, 0));
  assert.equal(f.sounds.length, 8 + 2 + 1, "one a tick, a second on the two rolls, one for the second click");
  assert.equal(perTick(f.sounds)[2], 2);
  assert.equal(perTick(f.sounds)[6], 2);
  assert.deepEqual(texts(f), [TEXT.SWING_BUSH, TEXT.SWING_BUSH]);
  assert.deepEqual(at(f), [2866, 2936, 0]);
});

test("out onto open ground there is no 'deeper' line (t1269: (2866,2936) to (2866,2934))", async (t) => {
  random(t, 0.6); // no wood, through
  const f = player(t, { items: KIT, at: [2866, 2936, 0] });
  const swing = await click(f, LOC.JUNGLE_PLANT_1, [2866, 2935]);
  H.ticks(f, 2);
  assert.deepEqual(texts(f), [TEXT.SWING_BUSH, TEXT.THROUGH_BUSH]);
  assert.deepEqual(at(f), [2866, 2934, 0]);
  assert.equal(tickOf(f, TEXT.THROUGH_BUSH), swing + 2);
});

test("the jungle refuses without the notes, an axe or a machete; after the quest the notes are not needed", async (t) => {
  const f = player(t, { items: [RUNE_AXE, ITEM.MACHETE], at: [2866, 2936, 0] });
  await click(f, LOC.JUNGLE_PLANT_1, [2866, 2935]);
  assert.equal(shownText(f), TEXT.NO_NOTES);
  assert.deepEqual(texts(f), []);
  const g = player(t, { items: [ITEM.RADIMUS_NOTES, ITEM.MACHETE], at: [2866, 2936, 0] });
  await click(g, LOC.JUNGLE_PLANT_1, [2866, 2935]);
  assert.deepEqual(texts(g), [TEXT.NO_AXE]);
  const h = player(t, { items: [ITEM.RADIMUS_NOTES, RUNE_AXE], at: [2866, 2936, 0] });
  await click(h, LOC.JUNGLE_PLANT_1, [2866, 2935]);
  assert.deepEqual(texts(h), [TEXT.NO_MACHETE]);
  const done = player(t, { stage: STAGE.COMPLETE, items: [RUNE_AXE], worn: [ITEM.MACHETE], at: [2866, 2936, 0] });
  await click(done, LOC.JUNGLE_PLANT_1, [2866, 2935]);
  assert.deepEqual(texts(done), [TEXT.SWING_BUSH]);
});

// ---- bullroarer -------------------------------------------------------------------------------------------

test("the first swing: three ticks of lines, Gujuo walks up, 'Gujuo approaches.' and stage 4 as he arrives (t1283-1289)", async (t) => {
  const f = player(t, { stage: STAGE.BULLROARER, items: [ITEM.BULLROARER], at: [2863, 2928, 0] });
  random(t, 0.5);
  await H.itemOption(f, ITEM.BULLROARER, "Swing");
  const swing = tickOf(f, TEXT.SWING[0]);
  assert.deepEqual(msgs(f).map((m) => [m.tick - swing, m.text]), [[0, TEXT.SWING[0]], [0, TEXT.SWING[1]]]);
  assert.deepEqual(f.animations.map((a) => [a.tick - swing, a.id]), [[0, SEQ.BULLROARER]]);
  assert.deepEqual(f.sounds.map((s) => [s.tick - swing, s.id]), [[0, SFX.BULLROARER]]);
  H.ticks(f, 2);
  assert.deepEqual(msgs(f).slice(2).map((m) => [m.tick - swing, m.text]), [[1, TEXT.MOVEMENT], [2, TEXT.MAN]]);
  assert.deepEqual(busyValues(f), [1, 0]);
  const gujuo = common.findSpawn(f.player, NPC.GUJUO);
  assert.ok(gujuo, "Gujuo is there");
  const [gx, gy] = H.xy(gujuo.getLocation());
  assert.ok(Math.abs(gx - 2863) >= 3 && Math.abs(gx - 2863) <= 5 && Math.abs(gy - 2928) >= 3 && Math.abs(gy - 2928) <= 5, "a few tiles off");
  assert.equal(stage(f), STAGE.BULLROARER);
  H.ticks(f, 13);
  assert.equal(stage(f), STAGE.MET_GUJUO);
  const approach = tickOf(f, TEXT.APPROACHES);
  assert.ok(approach > swing + 2 && approach <= swing + 14);
  assert.equal(common.findSpawn(f.player, NPC.GUJUO), gujuo);
  assert.equal(f.said[0].tick, approach, "his conversation opens as he arrives");
  assert.deepEqual([H.shown(f).who, H.shown(f).npcId], ["NpcDialogue", NPC.GUJUO]);
  assertFree(f);
});

test("later swings bring Gujuo without the line or a conversation (t1405-1411)", async (t) => {
  const f = player(t, { stage: STAGE.AGREED, items: [ITEM.BULLROARER], at: [2863, 2928, 0] });
  random(t, 0.5);
  await H.itemOption(f, ITEM.BULLROARER, "Swing");
  H.ticks(f, 16);
  assert.deepEqual(texts(f), [...TEXT.SWING, TEXT.MOVEMENT, TEXT.MAN]);
  assert.equal(stage(f), STAGE.AGREED);
  assert.deepEqual(f.said, []);
  const [gx, gy] = H.xy(common.findSpawn(f.player, NPC.GUJUO).getLocation());
  assert.ok(Math.max(Math.abs(gx - 2863), Math.abs(gy - 2928)) <= 1, "he stands beside the player, waiting to be talked to");
});

test("with the pool just found dry Gujuo opens the conversation himself (t3811)", async (t) => {
  const f = player(t, { stage: STAGE.POOL_DRIED, items: [ITEM.BULLROARER], at: [2863, 2928, 0] });
  random(t, 0.5);
  await H.itemOption(f, ITEM.BULLROARER, "Swing");
  H.ticks(f, 16);
  assert.ok(texts(f).includes("Gujuo approaches."));
});

test("the bullroarer in combat, outside the jungle and near an Oomlie bird (t6179, Wiki, t6148-6149)", async (t) => {
  const f = player(t, { stage: STAGE.AGREED, items: [ITEM.BULLROARER], at: [2863, 2928, 0] });
  const combat = t.mock.method(core.CombatFactory, "inCombat", () => true);
  await H.itemOption(f, ITEM.BULLROARER, "Swing");
  assert.deepEqual(texts(f), [TEXT.TOO_BUSY]);
  assert.deepEqual(anims(f), []);
  combat.mock.restore();

  const out = player(t, { stage: STAGE.AGREED, items: [ITEM.BULLROARER], at: [2728, 3349, 0] });
  await H.itemOption(out, ITEM.BULLROARER, "Swing");
  H.ticks(out, 3);
  assert.deepEqual(texts(out), [...TEXT.SWING, TEXT.NOTHING_MUCH]);
  assert.equal(tickOf(out, TEXT.NOTHING_MUCH), tickOf(out, TEXT.SWING[0]) + 1);

  const bird = player(t, { stage: STAGE.AGREED, items: [ITEM.BULLROARER], at: [2863, 2928, 0] });
  const oomlie = H.spawn(bird, 2062, [2865, 2928, 0]);
  const attacked = [];
  oomlie.getCombat().attack = (target) => attacked.push(target);
  random(t, 0);
  await H.itemOption(bird, ITEM.BULLROARER, "Swing");
  H.ticks(bird, 3);
  assert.deepEqual(texts(bird), [...TEXT.SWING, "The roaring sound attracts a nearby Oomlie Bird!"]);
  assert.equal(tickOf(bird, "The roaring sound attracts a nearby Oomlie Bird!"), tickOf(bird, TEXT.SWING[0]) + 1);
  assert.deepEqual(attacked, [bird.player]);
  assert.deepEqual(busyValues(bird), [1, 0]);
});

test("Gujuo leaves: the message, the NPC gone and his parting line in one tick (t1393)", async (t) => {
  const f = player(t, { stage: STAGE.AGREED, items: [ITEM.BULLROARER], at: [2863, 2928, 0] });
  random(t, 0.5);
  await H.itemOption(f, ITEM.BULLROARER, "Swing");
  H.ticks(f, 3);
  assert.ok(common.findSpawn(f.player, NPC.GUJUO));
  common.units.jungle.gujuoLeaves(f.player, { line: TEXT.GUJUO_LEAVING[0] });
  assert.equal(texts(f).at(-1), "Gujuo disappears into the Kharazi Jungle as swiftly as he appeared...");
  assert.equal(common.findSpawn(f.player, NPC.GUJUO), null);
  assert.deepEqual([H.shown(f).who, H.shown(f).text, H.shown(f).npcId], ["NpcDialogue", "I am tired, Bwana, I must go and rest...", NPC.GUJUO]);
  await press(f);
  assert.equal(H.shown(f), null);
  common.units.jungle.gujuoLeaves(f.player);
  assert.ok(TEXT.GUJUO_LEAVING.includes(shownText(f)));
});

// ---- the cave entrance --------------------------------------------------------------------------------------

test("the first search of the mossy rocks: '...at first.' three ticks on with stage 6, the box, the menu, No (t1470-1479)", async (t) => {
  const f = player(t, { stage: STAGE.AGREED, at: [2783, 2937, 0] });
  const search = await click(f, LOC.CAVE_ROCK_1, [2781, 2936]);
  assert.deepEqual(msgs(f).map((m) => [m.tick - search, m.text]), [[0, TEXT.ROCKS_FIRST]]);
  assert.equal(stage(f), STAGE.AGREED);
  H.ticks(f, 3);
  assert.deepEqual(msgs(f).map((m) => [m.tick - search, m.text]), [[0, TEXT.ROCKS_FIRST], [3, "...at first."]]);
  assert.equal(stage(f), STAGE.FOUND_CAVE);
  assert.deepEqual(boxes(f), [TEXT.CREVICE]);
  await press(f);
  assert.deepEqual([H.shown(f).title, H.shown(f).text], ["Crawl through hole?", "Yes, I'll crawl through. I'm very athletic. | No, I'm a bit claustrophobic."]);
  await H.choose(f, "No, I'm a bit claustrophobic.");
  assert.equal(shownText(f), TEXT.CREVICE_NO);
  await press(f);
  assert.equal(H.shown(f), null);
  assertFree(f);
});

test("a later search goes straight to the crevice; the crawl lands in the cave four ticks in (t1481-1491)", async (t) => {
  random(t, 0.9);
  const f = player(t, { stage: STAGE.FOUND_CAVE, at: [2783, 2937, 0] });
  await click(f, LOC.CAVE_ROCK_1, [2781, 2936]);
  assert.deepEqual(texts(f), []);
  assert.equal(shownText(f), TEXT.CREVICE);
  await press(f);
  await H.choose(f, "Yes, I'll crawl through.");
  const crawl = tickOf(f, TEXT.CRAWL[0]);
  H.ticks(f, 9);
  assert.deepEqual(msgs(f).map((m) => [m.tick - crawl, m.text]), [
    [0, "You try to crawl through..."], [1, "You contort your body to fit the crevice."],
    [2, "You adroitly squeeze, serpent-like, into the crevice."], [4, "You find a small narrow tunnel that goes for some distance."],
    [6, "After some time, you find a small cave opening... and walk through."],
  ]);
  assert.deepEqual(at(f), [2772, 9341, 0]);
  assert.deepEqual(busyValues(f), [1, 0]);
  assert.equal(H.callsNamed(f, "sendVarbit").filter((c) => c.args[0] === BUSY).at(-1).tick, crawl + 8);
  assertFree(f);
});

test("a failed crawl: five lines two ticks apart, 5 damage, still outside (t1870-1882)", async (t) => {
  random(t, 0);
  const f = player(t, { stage: STAGE.VESSEL, at: [2781, 2935, 0] });
  await click(f, LOC.CAVE_ROCK_1, [2781, 2936]);
  await press(f);
  await H.choose(f, "Yes, I'll crawl through.");
  const crawl = tickOf(f, TEXT.CRAWL[0]);
  const where = at(f);
  H.ticks(f, 14);
  assert.deepEqual(msgs(f).map((m) => [m.tick - crawl, m.text]), [
    [0, TEXT.CRAWL[0]], [1, TEXT.CRAWL[1]], [2, TEXT.CRAWL_FAIL[0]], [4, TEXT.CRAWL_FAIL[1]], [6, TEXT.CRAWL_FAIL[2]],
    [8, TEXT.CRAWL_FAIL[3]], [10, TEXT.CRAWL_FAIL[4]],
  ]);
  assert.equal(f.player.getHitpoints(), 55);
  assert.deepEqual(at(f), where);
  assertFree(f);
});

test("the rocks before agreeing to help, and below 50 Agility (Wiki)", async (t) => {
  const f = player(t, { stage: STAGE.MET_GUJUO, at: [2783, 2937, 0] });
  await click(f, LOC.CAVE_ROCK_1, [2781, 2936]);
  H.ticks(f, 4);
  assert.deepEqual(texts(f), ["You search the rocks but see nothing significant."]);
  assert.equal(H.shown(f), null);
  assert.equal(stage(f), STAGE.MET_GUJUO);

  const g = player(t, { stage: STAGE.FOUND_CAVE, at: [2783, 2937, 0], levels: { AGILITY: 49 } });
  await click(g, LOC.CAVE_ROCK_1, [2781, 2936]);
  await press(g);
  await H.choose(g, "Yes, I'll crawl through.");
  H.ticks(g, 6);
  assert.equal(shownText(g), TEXT.CRAWL_NO_AGILITY);
  assert.deepEqual(at(g), [2783, 2937, 0]);
  assert.deepEqual(texts(g), []);
});

test("the crevice shortcut turns an unfinished quest back with a box (t1496-1497)", async (t) => {
  const f = player(t, { stage: STAGE.FOUND_CAVE, at: [2770, 9340, 0] });
  await click(f, LOC.CAVE_SHORTCUT, [2769, 9340]);
  assert.deepEqual(boxes(f), ["You try to crawl through the gap, but you aren't familiar enough with this cave so get lost and come back out."]);
  H.ticks(f, 3);
  assert.deepEqual(at(f), [2770, 9340, 0]);
  const done = player(t, { stage: STAGE.COMPLETE, at: [2770, 9340, 0], levels: { AGILITY: 60 } });
  await click(done, LOC.CAVE_SHORTCUT, [2769, 9340]);
  assert.deepEqual(boxes(done).filter((text) => text === TEXT.SHORTCUT), [], "after the quest it is the Agility shortcut's");
});

// ---- reeds and the pool -------------------------------------------------------------------------------------

test("tall reeds: Take asks for a knife; the machete cuts a reed a tick later (t3239, t3245-3246)", async (t) => {
  const f = player(t, { stage: STAGE.VESSEL, items: [ITEM.MACHETE], at: [2836, 2917, 0] });
  await click(f, LOC.TALL_REEDS, [2837, 2917]);
  assert.deepEqual(boxes(f), ["You need a knife to cut these reeds to size."]);
  await press(f);
  const used = await useOn(f, ITEM.MACHETE, LOC.TALL_REEDS, [2837, 2917]);
  assert.deepEqual(f.animations, [{ tick: used, id: SEQ.MACHETE }]);
  assert.equal(count(f, ITEM.HOLLOW_REED), 0);
  H.tick(f);
  assert.deepEqual(msgs(f).map((m) => [m.tick, m.text]), [[used + 1, "You use your machete to cut down a reed."]]);
  assert.equal(count(f, ITEM.HOLLOW_REED), 1);
  assertFree(f);
});

test("the reed on the pool with the blessed bowl: stage 10, pure water, the reed gone, two item boxes (t3250-3258)", async (t) => {
  const f = player(t, { stage: STAGE.VESSEL, items: [ITEM.BLESSED_BOWL, ITEM.HOLLOW_REED], at: [2836, 2916, 0] });
  await useOn(f, ITEM.HOLLOW_REED, LOC.SACRED_WATER, [2837, 2915]);
  assert.equal(stage(f), STAGE.SACRED_WATER);
  assert.equal(count(f, ITEM.BLESSED_BOWL_PURE), 1);
  assert.equal(count(f, ITEM.BLESSED_BOWL), 0);
  assert.equal(count(f, ITEM.HOLLOW_REED), 0);
  assert.deepEqual(itemBoxes(f), [TEXT.SIPHON_BLESSED]);
  await press(f);
  assert.equal(shownText(f), "The hollow reed is soaked through with water.");
  assert.equal(H.shown(f).who, "ItemStatementDialogue");
  await press(f);
  assert.equal(H.shown(f), null);
  assert.deepEqual(texts(f), []);
  assert.deepEqual(locs(f, [LOC.SACRED_WATER_POLLUTED]), []);
});

test("Wiki: an unblessed bowl takes plain water and the quest does not move; Look and Investigate", async (t) => {
  const f = player(t, { stage: STAGE.VESSEL, items: [ITEM.GOLD_BOWL, ITEM.HOLLOW_REED], at: [2836, 2916, 0] });
  await useOn(f, ITEM.HOLLOW_REED, LOC.SACRED_WATER, [2837, 2915]);
  assert.equal(stage(f), STAGE.VESSEL);
  assert.equal(count(f, ITEM.BOWL_WATER), 1);
  assert.deepEqual(itemBoxes(f), [TEXT.SIPHON_PLAIN]);
  await H.finishChat(f);
  await click(f, LOC.SACRED_WATER, [2837, 2915], 1);
  assert.equal(shownText(f), TEXT.POOL_LOOK);
  await press(f);
  await click(f, LOC.SACRED_WATER, [2837, 2915], 2);
  assert.equal(shownText(f), TEXT.POOL_INVESTIGATE);
});

test("after the seeds germinate the pool is dry: stage 14, the box, the sludge for this player for 29 ticks (t3800-3829)", async (t) => {
  const f = player(t, { stage: STAGE.GERMINATED, items: [ITEM.BLESSED_BOWL, ITEM.HOLLOW_REED], at: [2836, 2916, 0] });
  const used = await useOn(f, ITEM.HOLLOW_REED, LOC.SACRED_WATER, [2837, 2915]);
  assert.equal(stage(f), STAGE.POOL_DRIED);
  assert.deepEqual(boxes(f), [TEXT.POOL_DRIED]);
  assert.equal(count(f, ITEM.HOLLOW_REED), 1, "the reed stays");
  assert.equal(count(f, ITEM.BLESSED_BOWL), 1);
  assert.deepEqual(locs(f, [LOC.SACRED_WATER_POLLUTED]), [{ tick: used, id: LOC.SACRED_WATER_POLLUTED, at: [2837, 2915] }]);
  assert.ok(core.MapObjects.get(LOC.SACRED_WATER, new core.Location(2837, 2915, 0), null), "the world's pool is untouched");
  await press(f);
  // The sludge is this player's own loc: its Look answers, and the pool's options answer for it too.
  await click(f, LOC.SACRED_WATER_POLLUTED, [2837, 2915], 1);
  assert.equal(shownText(f), TEXT.POLLUTED_LOOK);
  await press(f);
  H.ticks(f, 30);
  assert.deepEqual(locs(f, [LOC.SACRED_WATER]).map((l) => l.at), [[2837, 2915]], "the pool is back on this client");
  await click(f, LOC.SACRED_WATER, [2837, 2915], 2);
  assert.equal(shownText(f), TEXT.POLLUTED_INVESTIGATE);
});

// ---- items --------------------------------------------------------------------------------------------------

test("the seeds in the bowl: the double box, then a tick on the shoots, the empty bowl and stage 13 (t3713-3716)", async (t) => {
  const f = player(t, { stage: STAGE.DEMON_FIRE, items: [ITEM.BLESSED_BOWL_PURE, ITEM.BLESSED_BOWL_PURE, [ITEM.YOMMI_SEEDS, 3]] });
  await useItems(f, ITEM.BLESSED_BOWL_PURE, ITEM.YOMMI_SEEDS);
  assert.deepEqual(doubleBoxes(f), ["You place the seeds into the golden bowl of pure sacred<br>water."]);
  assert.equal(count(f, ITEM.YOMMI_SEEDS), 3);
  await press(f);
  assert.equal(stage(f), STAGE.DEMON_FIRE);
  H.tick(f);
  assert.equal(stage(f), STAGE.GERMINATED);
  assert.equal(count(f, ITEM.YOMMI_SEEDS_GERMINATED), 3);
  assert.equal(count(f, ITEM.YOMMI_SEEDS), 0);
  assert.equal(count(f, ITEM.BLESSED_BOWL), 2, "Wiki: every bowl is emptied");
  assert.equal(count(f, ITEM.BLESSED_BOWL_PURE), 0);
  assert.deepEqual(boxes(f), ["You start to see little shoots growing on the seeds. They're germinating!"]);
  await press(f);
  assert.equal(H.shown(f), null);
});

test("the bravery potion: Ardrigal in the vial, then snake weed, the two boxes (t4040-4048)", async (t) => {
  const f = player(t, { stage: STAGE.SOURCE, items: [ITEM.VIAL_OF_WATER, ITEM.ARDRIGAL, ITEM.SNAKE_WEED] });
  await useItems(f, ITEM.ARDRIGAL, ITEM.VIAL_OF_WATER);
  const used = f.tick;
  H.ticks(f, 2);
  assert.deepEqual(f.spam.map((m) => [m.tick - used, m.text]), [[1, "You mix the Ardrigal into the Vial of Water."]]);
  assert.deepEqual(f.animations.map((a) => [a.tick - used, a.id]), [[1, SEQ.HERB_VIAL]]);
  assert.equal(count(f, ITEM.ARDRIGAL_MIXTURE), 1);
  assert.equal(count(f, ITEM.ARDRIGAL), 0);
  assert.equal(count(f, ITEM.VIAL_OF_WATER), 0);
  assert.deepEqual(f.xp, []);
  assertFree(f);
  await useItems(f, ITEM.SNAKE_WEED, ITEM.ARDRIGAL_MIXTURE);
  assert.deepEqual(doubleBoxes(f), ["You mix the two ingredients together"]);
  assert.equal(count(f, ITEM.BRAVERY_POTION), 0);
  await press(f);
  assert.equal(count(f, ITEM.BRAVERY_POTION), 1);
  assert.equal(count(f, ITEM.SNAKE_WEED), 0);
  assert.equal(f.animations.at(-1).id, SEQ.HERB_VIAL);
  assert.equal(shownText(f), TEXT.BREW);
  await press(f);
  assert.equal(H.shown(f), null);
  assert.deepEqual(texts(f), []);
});

test("Wiki: the potion cannot be mixed before Gujuo has told how", async (t) => {
  const f = player(t, { stage: STAGE.POOL_DRIED, items: [ITEM.VIAL_OF_WATER, ITEM.ARDRIGAL] });
  await useItems(f, ITEM.ARDRIGAL, ITEM.VIAL_OF_WATER);
  H.ticks(f, 3);
  assert.equal(count(f, ITEM.ARDRIGAL_MIXTURE), 0);
  assert.deepEqual(f.spam, []);
});

test("Drink: the question, No keeps it, Yes leaves a vial and the bravery (t4767-4779)", async (t) => {
  const f = player(t, { stage: STAGE.SOURCE, items: [ITEM.BRAVERY_POTION] });
  await H.itemOption(f, ITEM.BRAVERY_POTION, "Drink");
  assert.deepEqual(itemBoxes(f), [TEXT.POTION_ASK]);
  await press(f);
  assert.deepEqual([H.shown(f).title, H.shown(f).text], ["Drink the so-called 'Bravery Potion'?",
    "Yes, I'll bravely drink the Bravery Potion. | Actually, let me think it over a while longer; it smells a bit odd."]);
  await H.choose(f, "Actually, let me think it over");
  assert.equal(shownText(f), TEXT.POTION_NO);
  assert.equal(count(f, ITEM.BRAVERY_POTION), 1);
  assert.equal(Number(f.player.getAttribute(ATTR.BRAVERY) ?? 0), 0);
  await press(f);
  await H.itemOption(f, ITEM.BRAVERY_POTION, "Drink");
  await press(f);
  await H.choose(f, "Yes, I'll bravely drink the Bravery Potion.");
  assert.equal(shownText(f), TEXT.POTION_YES);
  assert.equal(count(f, ITEM.BRAVERY_POTION), 0);
  assert.equal(count(f, ITEM.VIAL), 1);
  assert.equal(Number(f.player.getAttribute(ATTR.BRAVERY)), 1);
  await press(f);
  assert.equal(H.shown(f), null);
  assert.deepEqual(anims(f), []);
});

test("Look on the sketch and on the seeds, germinated or not (t1852, t7712, Wiki)", async (t) => {
  const f = player(t, { stage: STAGE.VESSEL, items: [ITEM.SKETCH, ITEM.YOMMI_SEEDS, ITEM.YOMMI_SEEDS_GERMINATED] });
  await H.itemOption(f, ITEM.SKETCH, "Look");
  assert.equal(shownText(f), TEXT.SKETCH);
  assert.equal(H.shown(f).who, "ItemStatementDialogue");
  await press(f);
  await H.itemOption(f, ITEM.YOMMI_SEEDS_GERMINATED, "Look");
  assert.equal(shownText(f), "These seeds have been germinated in pure sacred water<br>and are ready to be planted in fertile soil.");
  await press(f);
  await H.itemOption(f, ITEM.YOMMI_SEEDS, "Look");
  assert.equal(shownText(f), TEXT.SEEDS_LOOK);
});
