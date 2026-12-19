// From server/: node --test tests/legends-quest-lower.test.cjs (after yarn build).
//
// Legends' Quest in the Viyeldi caves (stages 16-25) against the user's capture "Legends' Quest"
// (rev 243) and the Wiki: messages and their kind, boxes, menus, animations, sounds, locs shown,
// tiles, inventory, the stage and the tick each lands on. Clicks, uses and answers go through the
// real packet path. Ticks in the comments are the capture's.
//
// The unit is registered here on its own, in place of the quest's entry file, so the test does not
// depend on which units that file wires; the Talk and Demon units are recorded stand-ins.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { createCommon, STAGE, NPC, ITEM, LOC, ATTR } = require("../plugins/quests/legendsquest/Common.LegendsQuest");
const Lower = require("../plugins/quests/legendsquest/Lower.LegendsQuest");

const { TEXT, HEROES } = Lower;
const BUSY = 12393;
let common;
const calls = [];
const ENTRY = require.resolve("../plugins/quests/quests/LegendsQuest.Quest.js");
require.cache[ENTRY] = { id: ENTRY, filename: ENTRY, loaded: true, exports: function registerLowerOnly(api) {
  const { registerQuest } = require("../plugins/quests/QuestRuntime");
  common = createCommon(api);
  common.setQuest(registerQuest(api, {
    key: "legends_quest", name: "Legends' Quest", varpId: 139, startedValue: STAGE.STARTED, completionValue: STAGE.COMPLETE,
    questPoints: 4, xpRewards: [], otherRewards: [], buildJournal: () => [], onReward: () => {},
  }));
  for (const key of Object.values(ATTR)) api.persistAttribute(key, 0);
  common.units.talk = {
    viyeldi: (player, npc) => calls.push({ unit: "talk.viyeldi", player, npc }),
    echned: (player, npc) => calls.push({ unit: "talk.echned", player, npc }),
  };
  common.units.demon = { summon: (player, where, tile, options) => calls.push({ unit: "demon.summon", player, where, tile, options }) };
  Lower.register(api, common);
} };

const H = require("./between-a-rock-harness.cjs");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
let core;

before(async () => {
  core = await H.boot();
  for (const [x, y] of [[2380, 4700], [2420, 4700], [2380, 4740], [2420, 4740], [2380, 4680], [2420, 4680], [2761, 9328]]) {
    core.RegionManager.loadMapFiles(x, y);
  }
});
after(() => H.shutdown());

function player(t, { stage = STAGE.LOWER_CAVES, items = [], at, hitpoints = 70, agility = 99, crafting = 60, attributes = {} } = {}) {
  const f = H.actor(t, { items, at });
  f.sounds = [];
  f.says = [];
  f.gfx = [];
  const sender = f.player.getPacketSender();
  const effect = sender.sendSoundEffect.bind(sender);
  sender.sendSoundEffect = (id, ...rest) => { f.sounds.push({ tick: f.tick, id, rest }); return effect(id, ...rest); };
  const graphic = sender.sendGraphic.bind(sender);
  sender.sendGraphic = (g, where) => { f.gfx.push({ tick: f.tick, id: g.id, height: g.height, at: H.xy(where) }); return graphic(g, where); };
  const force = f.player.forceChat.bind(f.player);
  f.player.forceChat = (text, ...rest) => { f.says.push({ tick: f.tick, text }); return force(text, ...rest); };
  const skills = f.player.getSkillManager();
  for (const [skill, value] of [[core.Skill.HITPOINTS, hitpoints], [core.Skill.AGILITY, agility], [core.Skill.CRAFTING, crafting]]) {
    skills.setMaxLevels(skill, value);
    skills.setCurrentLevel(skill, value, false);
  }
  common.quest().setStage(f.player, stage);
  for (const [key, value] of Object.entries(attributes)) f.player.setAttribute(key, value);
  t.after(() => common.despawn(f.player));
  step(f, 0);
  return f;
}

function step(f, count = 1) {
  for (let i = 0; i < count; i++) H.tick(f);
  AreaManager.process(f.player);
}
const ticks = (f, count) => { for (let i = 0; i < count; i++) step(f); };
const MUSIC = "You have unlocked a new music track";
const texts = (f, from = 0) => f.messages.filter((entry) => entry.tick >= from && !entry.text.startsWith(MUSIC)).map((entry) => entry.text);
const tickOf = (f, text) => f.messages.find((entry) => entry.text === text)?.tick;
const count = (f, id) => f.player.getInventory().getAmount(id);
const at = (f) => H.xy(f.player.getLocation());
const hp = (f) => f.player.getHitpoints();
const anims = (f) => f.animations.map((a) => a.id);
const soundIds = (f) => f.sounds.map((s) => s.id);
const stage = (f) => common.stage(f.player);
const busyValues = (f) => H.callsNamed(f, "sendVarbit").filter((c) => c.args[0] === BUSY).map((c) => c.args[1]);
const objects = (f) => H.callsNamed(f, "sendObject").map((c) => ({ tick: c.tick, id: c.args[0].getId(), at: H.xy(c.args[0].getLocation()), type: c.args[0].getType() }));
const removals = (f) => H.callsNamed(f, "sendObjectRemoval").map((c) => ({ tick: c.tick, id: c.args[0].getId(), at: H.xy(c.args[0].getLocation()) }));
const called = (f, unit) => calls.filter((c) => c.unit === unit && c.player === f.player);

async function click(f, id, tile, clickType = 1) {
  await f.connection.dispatch([{ type: "object_option", id, x: tile[0], y: tile[1], clickType }]);
  step(f);
}
async function useOn(f, itemId, objectId, [x, y]) {
  const slot = f.player.getInventory().getSlotForItemId(itemId);
  await f.connection.dispatch([{ type: "item_on_object", objectId, x, y, itemId, slot, widgetId: core.Inventory.INTERFACE_ID }]);
  step(f);
}
async function choose(f, text) { await H.choose(f, text); AreaManager.process(f.player); }
async function proceed(f) { await H.continueLine(f); AreaManager.process(f.player); }
async function clickNpc(f, npc, clickType = 1) {
  await f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType }]);
  step(f);
}
/** One value for every roll: a crossing takes a single roll (at 99 Agility it fails under 0.105). */
function withRandom(t, value) {
  const original = Math.random;
  Math.random = () => value;
  t.after(() => { Math.random = original; });
}
const box = (f) => H.shown(f);

// ---- ledges and rocks ----------------------------------------------------------------------------------------

test("ledge 2959 going down: box, menu, No stays (t4839-4843); Yes steps on, over two ticks later (t4847-4849)", async (t) => {
  const f = player(t, { at: [2378, 4717, 0] });
  withRandom(t, 0.99);
  await click(f, 2959, [2377, 4717]);
  assert.deepEqual([box(f).who, box(f).text], ["StatementDialogue", "This walkway looks dangerous. Are you sure you want to take this path?"]);
  await proceed(f);
  assert.equal(box(f).title, "Walk along dangerous path?");
  assert.equal(box(f).text, "Yes, I can think of nothing more exciting! | No, I'm having second thoughts.");
  await choose(f, "No, I'm having second thoughts.");
  assert.deepEqual(texts(f), ["You decide to stay where you are."]);
  assert.deepEqual(at(f), [2378, 4717, 0]);

  await click(f, 2959, [2377, 4717]);
  await proceed(f);
  const from = f.tick;
  await choose(f, "Yes, I can think of nothing more exciting!");
  assert.equal(tickOf(f, "You carefully step forward onto the pathway."), from + 1);
  assert.deepEqual(at(f), [2377, 4717, 0]);
  ticks(f, 2);
  assert.equal(tickOf(f, "You climb confidently over the rocks and hold your balance well."), from + 3);
  assert.deepEqual(at(f), [2376, 4717, 0]);
  assert.deepEqual(busyValues(f), [1, 0]);
  assert.equal(hp(f), 70);
});

test("ledges 2960 and 2961 wait two more ticks on the ledge and two after it (t4860-4866, t4874-4880)", async (t) => {
  withRandom(t, 0.99);
  for (const [id, loc, from, on, off, start, text] of [
    [2960, [2377, 4728], [2377, 4727, 0], [2377, 4728, 0], [2378, 4728, 0], "You start to climb the precarious rocks.",
      "This walkway looks dangerous, are you sure you want to take this path?"],
    [2961, [2382, 4729], [2382, 4730, 0], [2382, 4729, 0], [2382, 4728, 0], "You carefully step forward onto the pathway.",
      "This walkway looks dangerous, are you sure you want to take this path?"],
  ]) {
    const f = player(t, { at: from });
    await click(f, id, loc);
    assert.equal(box(f).text, text);
    await proceed(f);
    const yes = f.tick + 1;
    await choose(f, "Yes");
    assert.equal(tickOf(f, start), yes);
    assert.deepEqual(at(f), on);
    ticks(f, 2);
    assert.equal(tickOf(f, TEXT.LEDGE_OVER), yes + 2);
    assert.deepEqual(at(f), on);
    ticks(f, 2);
    assert.deepEqual(at(f), off, "walks off four ticks after stepping on");
    assert.deepEqual(busyValues(f), [1]);
    ticks(f, 2);
    assert.deepEqual(busyValues(f), [1, 0]);
  }
});

test("rocks going down: box, menu, No (Wiki); Yes on, over and off two ticks later, free two after (t6760-6787)", async (t) => {
  withRandom(t, 0.99);
  const f = player(t, { at: [2387, 4727, 0] });
  await click(f, 2962, [2387, 4728]);
  assert.equal(box(f).text, "There's a sharp drop on either side of the path. Are you sure you want to risk climbing over these rocks?");
  await proceed(f);
  assert.deepEqual([box(f).title, box(f).text], ["Climb over rocks?", "Yes, I want to climb over the rocks. | No thanks, I've changed my mind."]);
  await choose(f, "No thanks");
  assert.deepEqual(texts(f), ["You decide not to climb the rocks."]);
  await click(f, 2962, [2387, 4728]);
  await proceed(f);
  const yes = f.tick + 1;
  await choose(f, "Yes");
  assert.equal(tickOf(f, "You attempt to climb over the rocks."), yes);
  assert.deepEqual(at(f), [2387, 4728, 0]);
  ticks(f, 2);
  assert.equal(tickOf(f, "You climb over the rocks quite easily."), yes + 2);
  assert.deepEqual(at(f), [2388, 4728, 0]);
  assert.deepEqual(busyValues(f), [1]);
  ticks(f, 2);
  assert.deepEqual(busyValues(f), [1, 0]);

  // 2964 steps east of the rock and comes off it two tiles on in one tick (t6783-6785).
  const g = player(t, { at: [2390, 4719, 0] });
  await click(g, 2964, [2390, 4718]);
  await proceed(g);
  await choose(g, "Yes");
  assert.deepEqual(at(g), [2391, 4719, 0]);
  ticks(g, 2);
  assert.deepEqual(at(g), [2390, 4717, 0]);
});

test("going up asks nothing: rock 2964 as recorded (t5616-5620), the others with the Wiki's lines", async (t) => {
  const f = player(t, { at: [2390, 4717, 0], agility: 1 });
  withRandom(t, 0);
  await click(f, 2964, [2390, 4718]);
  assert.equal(box(f), null);
  const on = tickOf(f, "You easily climb over the rocks...");
  assert.equal(on, f.tick);
  assert.deepEqual(at(f), [2390, 4718, 0]);
  ticks(f, 2);
  assert.deepEqual(at(f), [2390, 4719, 0]);
  assert.deepEqual(busyValues(f), [1]);
  ticks(f, 2);
  assert.deepEqual(busyValues(f), [1, 0]);
  assert.equal(hp(f), 70);

  const g = player(t, { at: [2376, 4717, 0], agility: 1 });
  await click(g, 2959, [2377, 4717]);
  ticks(g, 4);
  assert.deepEqual(texts(g), ["You step confidently onto the rocky ledge."]);
  assert.deepEqual(at(g), [2378, 4717, 0]);
});

test("the slip on ledge 2959: hang, climb back eight ticks on, 9 damage and 6 Agility two after (t6715-6727)", async (t) => {
  const f = player(t, { at: [2378, 4717, 0], agility: 74 });
  await click(f, 2959, [2377, 4717]);
  await proceed(f);
  withRandom(t, 0); // fails, and slips
  const yes = f.tick + 1;
  await choose(f, "Yes");
  ticks(f, 2);
  assert.equal(tickOf(f, "You slip and fall!"), yes + 2);
  assert.deepEqual(f.says, [{ tick: yes + 2, text: "Ahhhhhhhhhh!" }]);
  assert.deepEqual(at(f), [2377, 4718, 0]);
  assert.ok(f.animations.some((a) => a.id === 795 && a.tick === yes + 2));
  assert.ok(f.sounds.some((s) => s.id === 2493 && s.tick === yes + 2 && s.rest[0] === 10), "stumble_loop, 10 loops");
  const move = f.player.getForceMovement();
  assert.deepEqual([move.getSpeed?.() ?? move.speed, move.getReverseSpeed?.() ?? move.reverseSpeed], [37, 70]);
  ticks(f, 8);
  assert.equal(tickOf(f, "You feel a little nervous from your near fall..."), yes + 10);
  assert.deepEqual(at(f), [2376, 4718, 0]);
  assert.ok(f.animations.some((a) => a.id === 797 && a.tick === yes + 10));
  ticks(f, 2);
  assert.deepEqual(texts(f).slice(-2), ["You lose some Agility!", "You wrench your arm as you grab for a handhold."]);
  assert.equal(tickOf(f, "You lose some Agility!"), yes + 12);
  assert.equal(f.player.getSkillManager().getCurrentLevel(core.Skill.AGILITY), 68);
  assert.deepEqual(busyValues(f), [1, 0]);
  ticks(f, 1);
  assert.equal(hp(f), 61);
  assert.equal(f.player.getMovementQueue().isMovementBlocked?.() ?? false, false);
});

test("the fall off rock 2962: thrown to (2385,4730), half the hitpoints left three ticks on (t4887-4892)", async (t) => {
  const f = player(t, { at: [2387, 4727, 0], hitpoints: 49 });
  await click(f, 2962, [2387, 4728]);
  await proceed(f);
  withRandom(t, 0.1); // fails, falls, major damage
  const yes = f.tick + 1;
  await choose(f, "Yes");
  ticks(f, 2);
  assert.equal(tickOf(f, "You slip and fall!"), yes + 2);
  assert.deepEqual(at(f), [2385, 4730, 0]);
  assert.ok(f.animations.some((a) => a.id === 770 && a.tick === yes + 2));
  assert.ok(soundIds(f).includes(2493));
  assert.deepEqual(f.says, []);
  ticks(f, 3);
  assert.deepEqual(texts(f).slice(-2), ["You take a nasty fall down the side of the cliff...", "...and take major damage."]);
  assert.equal(tickOf(f, "...and take major damage."), yes + 5);
  assert.deepEqual(busyValues(f), [1, 0]);
  ticks(f, 1);
  assert.equal(hp(f), 25);
});

test("a fall can also do light or no damage (Wiki)", async (t) => {
  for (const [roll, line, lost] of [[0.06, "...but you use your Agility to avoid any damage.", 0], [0.08, "...and take light damage.", 8]]) {
    const f = player(t, { at: [2390, 4725, 0] });
    await click(f, 2963, [2390, 4724]);
    await proceed(f);
    withRandom(t, roll);
    await choose(f, "Yes");
    ticks(f, 6);
    assert.equal(texts(f).at(-1), line);
    assert.deepEqual(at(f), [2390, 4723, 0]);
    assert.equal(hp(f), 70 - lost);
  }
});

// ---- the hat and Viyeldi -------------------------------------------------------------------------------------

async function takeHat(f) {
  const hat = common.privateItem(f.player, ITEM.BLUE_HAT, Lower.HAT_TILE, 500);
  await f.connection.dispatch([{ type: "ground_item_action", itemId: ITEM.BLUE_HAT, x: Lower.HAT_TILE[0], y: Lower.HAT_TILE[1], option: "Take", stackId: hat?.getId?.() }]);
  step(f);
}

test("taking the hat: Viyeldi a tick later, the step north, the box three ticks on, then his speech (t4811-4830)", async (t) => {
  const f = player(t, { at: [2379, 4712, 0] });
  await takeHat(f);
  const taken = f.tick;
  assert.equal(count(f, ITEM.BLUE_HAT), 0);
  assert.equal(common.findSpawn(f.player, NPC.VIYELDI), null);
  ticks(f, 1);
  const viyeldi = common.findSpawn(f.player, NPC.VIYELDI);
  assert.deepEqual(H.xy(viyeldi.getLocation()), [2379, 4712, 0]);
  assert.deepEqual(at(f), [2379, 4713, 0]);
  assert.equal(box(f), null);
  ticks(f, 3);
  assert.equal(box(f).text, TEXT.HAT);
  assert.equal(f.said.at(-1).tick, taken + 4);
  assert.equal(count(f, ITEM.BLUE_HAT), 0, "the hat is never picked up");
  await proceed(f);
  assert.deepEqual(called(f, "talk.viyeldi").map((c) => c.npc), [viyeldi]);

  // The hat again while he is out (Wiki).
  await takeHat(f);
  ticks(f, 2);
  assert.equal(box(f).text, "Your hand passes through the hat as though it wasn't there at all.");
  await proceed(f);

  common.units.lower.viyeldiLeaves(f.player);
  assert.equal(texts(f).at(-1), "The clothes slump to the floor again after he has finished.");
  assert.equal(common.findSpawn(f.player, NPC.VIYELDI), null);
  common.units.lower.viyeldiLeaves(f.player, { again: true });
  assert.equal(texts(f).at(-1), "The clothes slump to the floor again.");
  assert.equal(f.player.getMovementQueue().isMovementBlocked?.() ?? false, false);
});

test("the hat once Viyeldi is slain says so and raises nobody (Wiki); attacked or stabbed he goes without the slump line", async (t) => {
  const slain = player(t, { at: [2379, 4712, 0], stage: STAGE.DAGGER, attributes: { [ATTR.VIYELDI]: 1 } });
  await takeHat(slain);
  ticks(slain, 5);
  assert.equal(box(slain).text, TEXT.HAT_SLAIN);
  assert.equal(common.findSpawn(slain.player, NPC.VIYELDI), null);

  const f = player(t, { at: [2379, 4712, 0] });
  await takeHat(f);
  ticks(f, 4);
  await proceed(f);
  common.units.lower.viyeldiLeaves(f.player, { attacked: true });
  assert.deepEqual(texts(f), []);
  assert.equal(common.findSpawn(f.player, NPC.VIYELDI), null);
});

// ---- the heroes ------------------------------------------------------------------------------------------------

function hero(f, id, tile) {
  const npc = H.spawn(f, id, tile);
  npc.says = [];
  const force = npc.forceChat.bind(npc);
  npc.forceChat = (text, ...rest) => { npc.says.push({ tick: f.tick, text }); return force(text, ...rest); };
  return npc;
}

test("Talk-to a hero: the overhead, then his two lines and the attack a tick later (t4920-4921, t5059-5060)", async (t) => {
  const f = player(t, { at: [2411, 4725, 0] });
  const irvig = hero(f, NPC.IRVIG_SENAY, [2412, 4725, 0]);
  await clickNpc(f, irvig);
  assert.deepEqual(irvig.says.map((s) => s.text), ["Your destiny awaits, adventurer..."]);
  assert.deepEqual(texts(f), []);
  ticks(f, 1);
  assert.deepEqual(texts(f), ["Irvig Senay: Greetings brave warrior, your destiny has arrived.", "Irvig Senay: Ready your weapon and defend yourself."]);
  assert.deepEqual(irvig.says.map((s) => [s.tick - irvig.says[0].tick, s.text]), [[0, "Your destiny awaits, adventurer..."], [1, "Ready your weapon and defend yourself."]]);
  assert.equal(irvig.getCombat().getTarget(), f.player);
  assert.equal(box(f), null);

  const g = player(t, { at: [2417, 4699, 0] });
  const ranalph = hero(g, NPC.RANALPH_DEVERE, [2416, 4699, 0]);
  await clickNpc(g, ranalph);
  ticks(g, 1);
  assert.deepEqual(texts(g), ["Ranalph Devere: Upon my honour, I will defend the source to the bitter end.", "Ranalph Devere: May your aim be true, challenger..."]);
  assert.equal(ranalph.says.at(-1).text, "May your aim be true, challenger...");
});

test("a hero whose piece the player has says his other line and does not attack (Wiki)", async (t) => {
  const f = player(t, { at: [2411, 4725, 0], items: [ITEM.HUNK_OF_CRYSTAL] });
  const irvig = hero(f, NPC.IRVIG_SENAY, [2412, 4725, 0]);
  await clickNpc(f, irvig);
  ticks(f, 2);
  assert.deepEqual(irvig.says.map((s) => s.text), ["You have bested me. Go forth, and discover the source."]);
  assert.deepEqual(texts(f), []);
  assert.notEqual(irvig.getCombat().getTarget(), f.player);
  // A piece in the furnace counts, and so does the cavern already opened.
  const placed = player(t, { at: [2398, 4719, 0], attributes: { [ATTR.CRYSTALS]: 1 } });
  const san = hero(placed, NPC.SAN_TOJALON, [2397, 4719, 0]);
  await clickNpc(placed, san);
  assert.deepEqual(san.says.map((s) => s.text), ["You have defeated me in battle, and still you search for the source?"]);
  const later = player(t, { at: [2417, 4699, 0], stage: STAGE.RECESS });
  const ranalph = hero(later, NPC.RANALPH_DEVERE, [2416, 4699, 0]);
  await clickNpc(later, ranalph);
  assert.deepEqual(ranalph.says.map((s) => s.text), ["My duty is done. I hope the source brings you all that you hoped for..."]);
});

test("attacked directly, a hero's opening lines come with the first swing only (t5199)", async (t) => {
  const f = player(t, { at: [2398, 4719, 0] });
  const san = hero(f, NPC.SAN_TOJALON, [2397, 4719, 0]);
  H.PM.emitCombatHitPrepare({ attacker: f.player, target: san, combatType: core.CombatType?.MELEE });
  assert.deepEqual(texts(f), ["San Tojalon: Prepare yourself...", "San Tojalon will test your mettle."]);
  assert.deepEqual(san.says.map((s) => s.text), ["Prepare yourself..."]);
  H.PM.emitCombatHitPrepare({ attacker: f.player, target: san, combatType: core.CombatType?.MELEE });
  assert.equal(texts(f).length, 2);
  // His own swings at the player say nothing.
  H.PM.emitCombatHitPrepare({ attacker: san, target: f.player, combatType: core.CombatType?.MELEE });
  assert.equal(texts(f).length, 2);
});

function die(f, npc) {
  const before = { npc, preventDeath: false, animateAtOnce: false };
  H.PM.emitNpcBeforeDeath(before);
  H.PM.emitNpcDeath({ killer: f.player, npc, npcId: npc.getContentId(f.player), location: {} });
  return before;
}

test("a hero's death: no death animation, the piece in the inventory, his line, the item box (t5031, t5170-5173, t5313-5316)", async (t) => {
  for (const [id, piece, chat, line, text] of [
    [NPC.RANALPH_DEVERE, ITEM.LUMP_OF_CRYSTAL, [], "You have proved yourself worthy of this prize.",
      "A hunk of crystal forms mid-air and falls to the floor. You place the crystal hunk into your inventory."],
    [NPC.SAN_TOJALON, ITEM.CHUNK_OF_CRYSTAL, ["San Tojalon: You have proved yourself an honourable foe."], "You have proved yourself an honourable foe.",
      "A chunk of crystal forms mid-air and falls to the floor. You place the crystal chunk into your Inventory."],
    [NPC.IRVIG_SENAY, ITEM.HUNK_OF_CRYSTAL, [], "I am humbled by your honourable deeds.",
      "A hunk of crystal forms mid-air and falls to the floor. You place the crystal hunk into your inventory."],
  ]) {
    const f = player(t, { at: [2411, 4725, 0] });
    const npc = hero(f, id, [2412, 4725, 0]);
    assert.equal(die(f, npc).animateAtOnce, true);
    assert.equal(count(f, piece), 1);
    assert.deepEqual(texts(f), chat);
    step(f, 0);
    assert.deepEqual([box(f).who, box(f).npcId, box(f).text], ["NpcDialogue", id, line]);
    await proceed(f);
    assert.deepEqual([box(f).who, box(f).text], ["ItemStatementDialogue", text]);
    await proceed(f);
    assert.equal(box(f), null);

    // Killed again with the piece held: his other line, no second piece (Wiki).
    die(f, npc);
    assert.equal(count(f, piece), 1);
    assert.equal(box(f).text, HEROES[id].beaten);
    await proceed(f);
    // The piece lost: the fight gives it again (Wiki).
    f.player.getInventory().delete(piece, 1);
    die(f, npc);
    assert.equal(count(f, piece), 1);
  }
});

test("the pieces never come from the drop table, and the heroes have their recorded animations", (t) => {
  const f = player(t, { at: [2411, 4725, 0] });
  const drops = [{ itemId: ITEM.HUNK_OF_CRYSTAL, amount: 1 }, { itemId: 526, amount: 1 }];
  H.PM.emitCustomEvent("npc-drops:roll", { player: f.player, npcId: NPC.IRVIG_SENAY, drops, damagers: [f.player] });
  assert.deepEqual(drops.map((d) => d.itemId), [526]);
  const defs = require("../data/definitions/npc-combat-defs.json").npcs;
  for (const [id, attack] of [[NPC.SAN_TOJALON, 5485], [NPC.IRVIG_SENAY, 5487], [NPC.RANALPH_DEVERE, 5485]]) {
    assert.deepEqual([defs[id].anims, defs[id].sounds, defs[id].deathTicks], [{ attack, block: 5489, death: -1 }, { hit: 779 }, 1], defs[id].name);
  }
});

// ---- the furnace and the heart crystal -------------------------------------------------------------------------

const FURNACE = [2426, 4726];

test("the furnace: Search by pieces placed, each piece's box, the last piece's fuse and stage 17 (t5337-5373)", async (t) => {
  const f = player(t, { at: [2427, 4725, 0], items: [ITEM.LUMP_OF_CRYSTAL, ITEM.CHUNK_OF_CRYSTAL, ITEM.HUNK_OF_CRYSTAL] });
  await click(f, LOC.FURNACE, FURNACE);
  assert.equal(box(f).text, TEXT.FURNACE_SEARCH);
  await proceed(f);
  assert.equal(box(f).text, "The compartment in the furnace looks like it should hold something. It's divided into three seperate sections.");
  await proceed(f);
  assert.equal(box(f), null);

  await useOn(f, ITEM.LUMP_OF_CRYSTAL, LOC.FURNACE, FURNACE);
  assert.deepEqual([box(f).who, box(f).text], ["ItemStatementDialogue", "You place the piece of crystal into a specially shaped compartment of the furnace."]);
  assert.deepEqual(anims(f), [832]);
  assert.equal(count(f, ITEM.LUMP_OF_CRYSTAL), 1, "the piece goes on Continue");
  await proceed(f);
  assert.equal(count(f, ITEM.LUMP_OF_CRYSTAL), 0);
  assert.deepEqual([box(f).who, box(f).text], ["StatementDialogue", TEXT.FURNACE_TWO]);
  await proceed(f);
  await click(f, LOC.FURNACE, FURNACE);
  await proceed(f);
  assert.equal(box(f).text, TEXT.FURNACE_TWO);
  await proceed(f);

  await useOn(f, ITEM.CHUNK_OF_CRYSTAL, LOC.FURNACE, FURNACE);
  assert.equal(box(f).text, "You place the piece of crystal into a specially-shaped compartment of the furnace.");
  await proceed(f);
  assert.equal(box(f).text, "The compartment in the furnace looks like it should hold something. It looks like it needs one more piece.");
  await proceed(f);
  assert.equal(stage(f), STAGE.LOWER_CAVES);

  await useOn(f, ITEM.HUNK_OF_CRYSTAL, LOC.FURNACE, FURNACE);
  await proceed(f);
  assert.equal(count(f, ITEM.HUNK_OF_CRYSTAL), 0);
  assert.equal(box(f).text, TEXT.FINAL);
  assert.deepEqual(anims(f).slice(-2), [832, 899]);
  await proceed(f);
  assert.equal(box(f).text, TEXT.HEAT);
  assert.deepEqual(anims(f).slice(-2), [899, 899]);
  assert.equal(count(f, ITEM.HEART_CRYSTAL), 0);
  await proceed(f);
  assert.equal(stage(f), STAGE.HEART_CRYSTAL);
  assert.equal(count(f, ITEM.HEART_CRYSTAL), 1);
  assert.ok(soundIds(f).includes(2655));
  assert.deepEqual([box(f).who, box(f).text], ["ItemStatementDialogue",
    "As the crystal touches your hands a voice inside of your head says... <col=ff0000>Bring life to the dragon's eye."]);
  await proceed(f);
  assert.equal(box(f), null);
  assert.equal(common.attr(f.player, ATTR.CRYSTALS), 0);
});

test("the last piece needs 50 Crafting (Wiki); a piece already placed has nowhere to go", async (t) => {
  const f = player(t, { at: [2427, 4725, 0], items: [ITEM.HUNK_OF_CRYSTAL, ITEM.CHUNK_OF_CRYSTAL], crafting: 49, attributes: { [ATTR.CRYSTALS]: 5 } });
  await useOn(f, ITEM.HUNK_OF_CRYSTAL, LOC.FURNACE, FURNACE);
  assert.equal(box(f).text, TEXT.NO_CRAFTING);
  await proceed(f);
  assert.equal(count(f, ITEM.HUNK_OF_CRYSTAL), 1);
  assert.equal(common.attr(f.player, ATTR.CRYSTALS), 5);
  await useOn(f, ITEM.CHUNK_OF_CRYSTAL, LOC.FURNACE, FURNACE);
  assert.equal(texts(f).at(-1), "Nothing interesting happens.");
  assert.equal(count(f, ITEM.CHUNK_OF_CRYSTAL), 1);
});

test("the heart crystal's Look-at (t5388), the mossy rock's Search (t5385) and the crystal on it (t5394)", async (t) => {
  const f = player(t, { at: [2412, 4716, 0], stage: STAGE.HEART_CRYSTAL, items: [ITEM.HEART_CRYSTAL, ITEM.HEART_CRYSTAL] });
  await H.itemOption(f, ITEM.HEART_CRYSTAL, "Look-at");
  assert.deepEqual([box(f).who, box(f).text], ["ItemStatementDialogue",
    "As the crystal touches your hands, a voice inside of your head says... <col=0000ff>'Bring life to the dragon's eye.'"]);
  await proceed(f);
  await click(f, LOC.DRAGONS_EYE_ROCK, [2410, 4715]);
  assert.deepEqual(texts(f), ["These rocks look somehow manufactured."]);
  await useOn(f, ITEM.HEART_CRYSTAL, LOC.DRAGONS_EYE_ROCK, [2410, 4715]);
  assert.deepEqual([count(f, ITEM.HEART_CRYSTAL), count(f, ITEM.HEART_CRYSTAL_GLOWING)], [1, 1]);
  assert.deepEqual(anims(f), [832]);
  assert.deepEqual([box(f).who, box(f).text], ["ItemStatementDialogue", TEXT.GLOW]);
  await proceed(f);
  await H.itemOption(f, ITEM.HEART_CRYSTAL_GLOWING, "Look-at");
  assert.equal(box(f).text, "This crystal seems to glow and has a mystical aura about it. It seems to be vaguely heart shaped.");
  await proceed(f);
  // A second crystal with a glowing one held (Wiki).
  await useOn(f, ITEM.HEART_CRYSTAL, LOC.DRAGONS_EYE_ROCK, [2410, 4715]);
  assert.deepEqual(texts(f).slice(-3), ["The magic in the stones doesn't seem to work.", "The glowing dragon heart crystal in your Inventory", "throbs and vibrates."]);
  assert.equal(count(f, ITEM.HEART_CRYSTAL), 1);
});

// ---- the recess and the shimmering field -----------------------------------------------------------------------

const RECESS = [2422, 4691];

test("the recess: Search, the glowing crystal's box, stage 18 and the effects on Continue, empty again 14 ticks on (t5411-5430)", async (t) => {
  const f = player(t, { at: [2421, 4691, 0], stage: STAGE.HEART_CRYSTAL, items: [ITEM.HEART_CRYSTAL, ITEM.HEART_CRYSTAL_GLOWING] });
  const other = player(t, { at: [2420, 4692, 0], stage: STAGE.HEART_CRYSTAL });
  await click(f, LOC.RECESS, RECESS);
  assert.equal(box(f).text, TEXT.RECESS);
  await proceed(f);
  await useOn(f, ITEM.HEART_CRYSTAL, LOC.RECESS, RECESS);
  assert.equal(box(f).text, "The crystal seems to fit into the recess perfectly, but nothing interesting happens.");
  await proceed(f);
  await useOn(f, ITEM.HEART_CRYSTAL_GLOWING, LOC.RECESS, RECESS);
  assert.deepEqual([box(f).who, box(f).text], ["StatementDialogue", TEXT.RECESS_PLACE]);
  assert.equal(stage(f), STAGE.HEART_CRYSTAL);
  assert.equal(count(f, ITEM.HEART_CRYSTAL_GLOWING), 1);
  await proceed(f);
  const placed = f.tick;
  assert.equal(stage(f), STAGE.RECESS);
  assert.equal(count(f, ITEM.HEART_CRYSTAL_GLOWING), 0);
  assert.deepEqual(anims(f), [832]);
  assert.deepEqual(f.gfx, [{ tick: placed, id: 68, height: 128, at: [2421, 4691, 0] }, { tick: placed, id: 68, height: 128, at: [2421, 4691, 0] }]);
  assert.deepEqual(soundIds(f), [2414]);
  assert.deepEqual(objects(f).filter((o) => o.id === LOC.RECESS_FULL), [{ tick: placed, id: LOC.RECESS_FULL, at: [2422, 4691, 0], type: 9 }]);
  assert.equal(box(f), null);
  assert.deepEqual(objects(other).filter((o) => o.id === LOC.RECESS_FULL), [], "nobody else sees it filled");
  // The filled recess is searched under its own id while it shows (Wiki).
  await click(f, LOC.RECESS_FULL, RECESS);
  assert.equal(box(f).text, "You see a magical, glowing crystal shape in the wall. It grants access to the cavern.");
  await proceed(f);
  ticks(f, RECESS_REMAINING(f, placed));
  assert.deepEqual(objects(f).filter((o) => o.id === LOC.RECESS).map((o) => o.tick), [placed + 14]);
  assert.ok(core.MapObjects.get(LOC.RECESS, new core.Location(2422, 4691, 0), null), "the world's recess is untouched");
  // The other player still finds it empty.
  await click(other, LOC.RECESS, RECESS);
  for (let i = 0; i < 6 && !box(other); i++) step(other);
  assert.equal(box(other).text, TEXT.RECESS);
});
const RECESS_REMAINING = (f, placed) => placed + 14 - f.tick;

test("the recess searched after it is filled: the box, and filled again for 14 ticks (t6818-6832)", async (t) => {
  const f = player(t, { at: [2421, 4691, 0], stage: STAGE.RECESS, items: [ITEM.HEART_CRYSTAL_GLOWING] });
  ticks(f, 2);
  await click(f, LOC.RECESS, RECESS);
  const searched = f.tick;
  assert.equal(box(f).text, "You've placed the dragon heart crystal in the wall, and now have access to the cavern.");
  assert.deepEqual(objects(f).filter((o) => o.id === LOC.RECESS_FULL).map((o) => o.tick), [searched]);
  await proceed(f);
  ticks(f, 13);
  assert.deepEqual(objects(f).filter((o) => o.id === LOC.RECESS).map((o) => o.tick), [searched + 14]);
  await useOn(f, ITEM.HEART_CRYSTAL_GLOWING, LOC.RECESS, RECESS);
  assert.equal(texts(f).at(-1), "The cave is already open to you.");
  assert.equal(count(f, ITEM.HEART_CRYSTAL_GLOWING), 1);
});

test("the shimmering field: refused before the recess is filled (Wiki); in with its three messages (t5420-5422); out silently (t5580)", async (t) => {
  const early = player(t, { at: [2421, 4691, 0], stage: STAGE.HEART_CRYSTAL });
  await click(early, LOC.FORCE_BARRIER, [2421, 4690]);
  assert.equal(box(early).text, TEXT.BARRIER_REFUSED);
  assert.deepEqual(at(early), [2421, 4691, 0]);

  const f = player(t, { at: [2421, 4691, 0], stage: STAGE.RECESS });
  await click(f, LOC.FORCE_BARRIER, [2421, 4690]);
  const clicked = f.tick;
  assert.deepEqual(f.messages.filter((m) => !m.text.startsWith(MUSIC)), [{ tick: clicked, text: "" }, { tick: clicked, text: "You walk carefully through the magical barrier and" }]);
  assert.deepEqual(at(f), [2421, 4690, 0]);
  ticks(f, 2);
  assert.deepEqual(f.messages.at(-1), { tick: clicked + 2, text: "into the darkness of the cavern." });
  assert.deepEqual(busyValues(f), [1, 0]);
  const before = texts(f).length;
  f.player.setLocation(new core.Location(2420, 4690, 0));
  await click(f, LOC.FORCE_BARRIER, [2420, 4690]);
  ticks(f, 2);
  assert.deepEqual(at(f), [2421, 4691, 0]);
  assert.equal(texts(f).length, before);
});

// ---- the Boulders ----------------------------------------------------------------------------------------------

const BOULDER = [2386, 4689, 0];

test("the first push: the box, Echned Zekin three tiles off on Continue, the message and stage 19 a tick later (t5441-5446)", async (t) => {
  const f = player(t, { at: [2388, 4690, 0], stage: STAGE.RECESS });
  const boulder = H.spawn(f, NPC.BOULDER, BOULDER);
  await clickNpc(f, boulder);
  assert.deepEqual(texts(f), ["You attempt to push the boulder out of the way."]);
  assert.deepEqual(anims(f), [810]);
  assert.deepEqual([box(f).who, box(f).text], ["StatementDialogue", TEXT.MIST]);
  assert.equal(common.findSpawn(f.player, NPC.ECHNED_ZEKIN), null);
  assert.equal(stage(f), STAGE.RECESS);
  await proceed(f);
  const echned = common.findSpawn(f.player, NPC.ECHNED_ZEKIN);
  const [ex, ey] = H.xy(echned.getLocation());
  assert.equal(Math.max(Math.abs(ex - 2388), Math.abs(ey - 4690)), 3);
  assert.equal(stage(f), STAGE.RECESS);
  assert.deepEqual(called(f, "talk.echned"), []);
  ticks(f, 1);
  assert.equal(texts(f).at(-1), "The shapeless form slowly floats towards you.");
  assert.equal(stage(f), STAGE.ECHNED);
  assert.deepEqual(called(f, "talk.echned").map((c) => c.npc), [echned]);

  common.units.lower.echnedLeaves(f.player, { fades: true });
  assert.equal(texts(f).at(-1), "The spirit slowly fades and then disappears.");
  assert.equal(common.findSpawn(f.player, NPC.ECHNED_ZEKIN), null);
  const lines = texts(f).length;
  common.units.lower.echnedLeaves(f.player);
  assert.equal(texts(f).length, lines);
  assert.equal(f.player.getMovementQueue().isMovementBlocked?.() ?? false, false);

  // Pushed again at stage 20: he forms again (t6843-6845).
  common.quest().setStage(f.player, STAGE.DAGGER);
  await clickNpc(f, boulder);
  await proceed(f);
  ticks(f, 1);
  assert.equal(stage(f), STAGE.DAGGER);
  assert.equal(called(f, "talk.echned").length, 2);
});

test("a Boulder does not budge before the cavern is open or while the demon is out (Wiki)", async (t) => {
  const f = player(t, { at: [2388, 4690, 0], stage: STAGE.HEART_CRYSTAL });
  const boulder = H.spawn(f, NPC.BOULDER, BOULDER);
  await clickNpc(f, boulder);
  assert.deepEqual(texts(f), ["The rock is motionless and impossible to budge."]);
  common.quest().setStage(f.player, STAGE.DAGGER);
  common.spawn(f.player, NPC.NEZIKCHENED, [2383, 4690, 0]);
  await clickNpc(f, boulder);
  assert.deepEqual(texts(f), ["The rock is motionless and impossible to budge.", "The rock is motionless and impossible to budge."]);
  assert.equal(box(f), null);
});

test("once the demon is beaten: the wrong angle (t7126), from the east the pool a tick later for 29 ticks (t7133-7162)", async (t) => {
  const f = player(t, { at: [2387, 4691, 0], stage: STAGE.DEMON_SPRING, items: [ITEM.BLESSED_BOWL] });
  const other = player(t, { at: [2389, 4691, 0], stage: STAGE.DEMON_SPRING });
  const boulder = H.spawn(f, NPC.BOULDER, BOULDER);
  await clickNpc(f, boulder);
  assert.deepEqual(f.messages.filter((m) => !m.text.startsWith(MUSIC)), [{ tick: f.tick, text: "You attempt to push the boulder out of the way." },
    { tick: f.tick, text: "You don't seem to be able to push it from this angle." }]);
  assert.deepEqual(anims(f), [810]);
  assert.deepEqual(objects(f), []);

  f.player.setLocation(new core.Location(2388, 4690, 0));
  await clickNpc(f, boulder);
  const pushed = f.tick;
  assert.equal(texts(f).at(-1), "You attempt to push the boulder out of the way.");
  ticks(f, 1);
  assert.deepEqual(f.messages.at(-1), { tick: pushed + 1, text: "You push the boulder out of the way." });
  assert.deepEqual(f.animations.slice(-2), [{ tick: pushed, id: 810 }, { tick: pushed + 1, id: 810 }]);
  assert.deepEqual(objects(f), [{ tick: pushed + 1, id: LOC.SOURCE_POOL, at: [2386, 4689, 0], type: 10 }]);
  assert.deepEqual(f.sounds.map((s) => [s.tick, s.id]), [[pushed + 1, 69]]);
  assert.deepEqual(objects(other), [], "the pool is this player's");
  // Pushed again while the pool shows (Wiki).
  ticks(f, 1);
  await clickNpc(f, boulder);
  assert.deepEqual(texts(f).slice(-3), ["You attempt to push the boulder out of the way.", "This boulder has already", "been pushed as far as it can go."]);
  ticks(f, pushed + 1 + 28 - f.tick);
  assert.deepEqual(removals(f), []);
  ticks(f, 1);
  assert.deepEqual(removals(f).map((r) => [r.tick, r.id]), [[pushed + 30, LOC.SOURCE_POOL]]);
  assert.equal(stage(f), STAGE.DEMON_SPRING);
});

test("the bowl in the pool: the item box, stage 25, the bowl swapped in its slot, the pool gone (t7193); Look (Wiki)", async (t) => {
  const f = player(t, { at: [2388, 4690, 0], stage: STAGE.DEMON_SPRING, items: [995, ITEM.BLESSED_BOWL], attributes: { [ATTR.BOWL_USES]: 3 } });
  const boulder = H.spawn(f, NPC.BOULDER, BOULDER);
  await clickNpc(f, boulder);
  ticks(f, 2);
  f.player.setLocation(new core.Location(2385, 4689, 0));
  await click(f, LOC.SOURCE_POOL, [2386, 4689]);
  assert.deepEqual([box(f).who, box(f).text], ["StatementDialogue", "You see some sparkling, effervescent water, just like the kind you saw above ground."]);
  await proceed(f);
  await useOn(f, ITEM.BLESSED_BOWL, LOC.SOURCE_POOL, [2386, 4689]);
  assert.equal(stage(f), STAGE.SOURCE_WATER);
  assert.equal(f.player.getInventory().getItems()[1].getId(), ITEM.BLESSED_BOWL_PURE);
  assert.equal(count(f, ITEM.BLESSED_BOWL), 0);
  assert.deepEqual([box(f).who, box(f).text], ["ItemStatementDialogue", "You scoop some sacred water into the golden blessed bowl."]);
  assert.deepEqual(removals(f).map((r) => [r.tick, r.id]), [[f.tick, LOC.SOURCE_POOL]]);
  await proceed(f);
  assert.equal(box(f), null);
  ticks(f, 30);
  assert.equal(removals(f).length, 1);
});

// ---- items ---------------------------------------------------------------------------------------------------

test("Holy force with Echned Zekin out: its two lines, he goes, the demon is summoned west of the Boulder, the scroll stays (t6872)", async (t) => {
  const f = player(t, { at: [2388, 4690, 0], stage: STAGE.DAGGER, items: [ITEM.HOLY_FORCE] });
  const boulder = H.spawn(f, NPC.BOULDER, BOULDER);
  await H.itemOption(f, ITEM.HOLY_FORCE, "Cast Spell");
  assert.deepEqual(texts(f), ["Nothing interesting happens."]);
  await clickNpc(f, boulder);
  await proceed(f);
  ticks(f, 1);
  f.messages.length = 0;
  await H.itemOption(f, ITEM.HOLY_FORCE, "Cast Spell");
  assert.deepEqual(texts(f), ["The spirit lets out an unearthly, blood-curdling scream.", "A terrible fear comes over you... "]);
  assert.equal(common.findSpawn(f.player, NPC.ECHNED_ZEKIN), null);
  assert.deepEqual(called(f, "demon.summon").map((c) => [c.where, c.tile, c.options]), [["spring", [2383, 4690, 0], { holyForce: true }]]);
  assert.equal(count(f, ITEM.HOLY_FORCE), 1);
});

test("the dark dagger's Investigate (t5665); after the quest it switches the dagger's look (Wiki)", async (t) => {
  const f = player(t, { at: [2388, 4690, 0], stage: STAGE.DAGGER, items: [ITEM.DARK_DAGGER] });
  await H.itemOption(f, ITEM.DARK_DAGGER, "Investigate");
  assert.deepEqual([box(f).who, box(f).text], ["ItemStatementDialogue", "Although the dagger does not look particularly strong, it instils you with a sense of dread."]);
  await proceed(f);
  common.quest().setStage(f.player, STAGE.COMPLETE);
  await H.itemOption(f, ITEM.DARK_DAGGER, "Investigate");
  assert.equal(count(f, ITEM.GLOWING_DAGGER), 1);
  await H.itemOption(f, ITEM.GLOWING_DAGGER, "Investigate");
  assert.deepEqual([count(f, ITEM.DARK_DAGGER), count(f, ITEM.GLOWING_DAGGER)], [1, 0]);
  assert.equal(box(f), null);
});

test("the climbing rope goes back up to the winch (Ours)", async (t) => {
  const f = player(t, { at: [2377, 4712, 0] });
  await click(f, LOC.CLIMBING_ROPE, [2377, 4711]);
  ticks(f, 1);
  assert.deepEqual(at(f), Lower.WINCH_TOP);
});

test("arrive clears what an earlier visit left", async (t) => {
  const f = player(t, { at: [2388, 4690, 0], stage: STAGE.DEMON_SPRING });
  const boulder = H.spawn(f, NPC.BOULDER, BOULDER);
  await clickNpc(f, boulder);
  ticks(f, 2);
  common.spawn(f.player, NPC.VIYELDI, Lower.HAT_TILE);
  common.units.lower.arrive(f.player);
  assert.equal(common.findSpawn(f.player, NPC.VIYELDI), null);
  assert.equal(removals(f).length, 1);
});
