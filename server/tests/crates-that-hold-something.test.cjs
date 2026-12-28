// Run after `yarn build`: node --test tests/crates-that-hold-something.test.cjs
//
// Crates that say they are empty on main and hold something on live (docs/scenery-search.md): Armadyl's Eyrie, Land's End,
// the Ruins of Unkah, the Crash Site, the Elemental Workshop, Dishop Dennis's house, Wydin's chickens and Ape Atoll. Real
// Player, PlayerSession and ClientConnection, every plugin, the cache map; everything is clicked with the client's packets.
// No client ran.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");

const EYRIE = { loc: "godwars_crate", tile: [2875, 5265], from: [2874, 5265, 2] };
const EMPTY = "There is nothing in the crate.";
const BOTH = "Inside the crate you find a bronze crossbow and a grappling hook.";
const CROSSBOW_LINE = "You notice a bronze crossbow in the crate, which you add to the stuff in your backpack.";
const GRAPPLE_LINE = "You notice a grappling hook in the crate, which you add to the stuff in your backpack.";
const FULL = "Not enough space in your inventory.";
const GOT_ONE = "You find a hunter trap, but you've already got one.";
const SEARCHED = "You search the crate.";
const RUMMAGE = ["You rummage around in the crates...", "...and find an egg. It feels damp."];

/** [loc, tile, from, item, found, again (null: it gives another), quest it takes] */
const GIVES = [
  ["lands_end_hunter_crate", [1505, 3436], [1505, 3435, 0], "hunting_box_trap", ["You find a box trap."], [GOT_ONE]],
  ["lands_end_hunter_crate", [1500, 3425], [1500, 3424, 0], "hunting_butterfly_net", ["You find an insect net."], [GOT_ONE]],
  ["lands_end_hunter_crate", [1509, 3415], [1509, 3416, 0], "hunting_ojibway_bird_snare", ["You find a bird snare."], [GOT_ONE]],
  ["tempoross_lobby_egg_crate", [3168, 2830], [3168, 2829, 0], "tempoross_damp_egg", RUMMAGE, [...RUMMAGE, "Since you already have a damp egg, you leave this one be."]],
  ["anl_crate_stacked", [1297, 3725], [1297, 3724, 0], "bowl_empty", ["You find a bowl."], null],
  ["mm2_crashsite_monkeycrate", [2030, 5609], [2029, 5609, 0], "mm2_monkey", ["There's a sweet little monkey hiding in the warm crate. You gently pick it up."], ["The crate is empty."], "monkey_madness_ii"],
  ["elemental_workshop_box_8", [2709, 9880], [2709, 9879, 0], "thread", ["You find some thread."], ["It's empty."], "elemental_workshop_ii"],
];

/** [loc, tile, from, item, what the box asks] */
const STOCK = [
  ["mm_eye_of_gnome_crate", [2769, 2770], [2769, 2769, 0], "mm_eye_of_gnome", "This crate is full of... slimy gnome eyes!  Do you wish to take one?"],
  ["mm_needle_crate", [2793, 9172], [2792, 9172, 0], "needle", "This crate is full of... needles.  Do you wish to take one?"],
  ["mm_thread_crate", [2782, 9171], [2782, 9170, 0], "thread", "This crate is full of... crafting thread.  Do you wish to take some?"],
  ["mm_tinderbox_crate", [2783, 9172], [2783, 9171, 0], "tinderbox", "This crate is full of... tinderboxes.  Do you wish to take one?"],
  ["mm_bronze_scimitar_crate", [2800, 9169], [2799, 9169, 0], "bronze_scimitar", "This crate is full of... bronze scimitars!  Do you wish to take one?"],
  ["mm_iron_scimitar_crate", [2760, 2769], [2759, 2769, 0], "iron_scimitar", "This crate is full of... iron scimitars!  Do you wish to take one?"],
  ["mm_chisel_crate", [2783, 9174], [2783, 9173, 0], "chisel", "This crate is full of... chisels.  Do you wish to take one?"],
  ["mm_hammer_crate", [2781, 9173], [2782, 9173, 0], "hammer", "This crate is full of... hammers.  Do you wish to take one?"],
];

let core, quests;
let next = 1;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  PM.emitServerStartup({});
  quests = require("../plugins/quests/QuestRuntime").getRegisteredQuests();
});
after(() => PM.emitServerShutdown({}));

const loc = (name) => core.CacheDefinitions.getLocId(name);
const obj = (name) => core.CacheDefinitions.getObjId(name);

function actor(t, start) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername("crates" + next++);
  player.setLongUsername(core.Misc.stringToLongBigInt(player.getUsername()));
  player.setAttribute("bot-skip-persistence", true);
  core.RegionManager.loadMapFiles(start[0], start[1]);
  player.setLocation(new core.Location(...start));
  player.needsPlacement = false;
  assert.equal(core.World.getPlayers().add(player), true, "the test player joins the world list");
  const sent = { messages: [], sounds: [], boxes: [] };
  const send = player.sendMessage.bind(player);
  player.sendMessage = (text, ...rest) => { sent.messages.push(text); return send(text, ...rest); };
  const sender = player.getPacketSender();
  for (const [method, list, pick] of [
    ["sendTypedMessage", sent.messages, (_type, text) => text],
    ["sendSound", sent.sounds, (id) => id],
    ["sendSoundEffect", sent.sounds, (id) => id],
    ["sendItemOnInterfaces", sent.boxes, (_uid, id) => id],
  ]) {
    const original = sender[method].bind(sender);
    sender[method] = (...args) => { list.push(pick(...args)); return original(...args); };
  }
  const connection = new ClientConnection(channel);
  connection.player = player;
  session.setTurnPacketProcessor(() => connection.processTurnPackets(), () => connection.hasTurnInput(), () => connection.lastQueuedWorldClick());
  t.after(() => {
    core.World.getPlayers().remove(player);
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    core.TaskManager.cancelTasks(player.getIndex());
    core.TaskManager.cancelTasks(player);
  });
  return { player, connection, sent };
}

const ticks = (count) => { for (let i = 0; i < count; i++) core.World.process(); };
const press = (id, [x, y]) => ({ type: "object_option", id, x, y, clickType: 1 });
const amount = (f, id) => f.player.getInventory().getAmount(id);
const amounts = (f, ids) => ids.map((id) => amount(f, id));
const give = (f, ...ids) => ids.forEach((id) => f.player.getInventory().adds(id, 1));
const fill = (f, free = 0) => { while (f.player.getInventory().getFreeSlots() > free) give(f, core.ItemIdentifiers.BRONZE_DAGGER); };
/** What the player has been told since the last look (a box sends its line to chat too). */
const told = (f) => f.sent.messages.splice(0).filter((text) => !/^(You have unlocked a new music track|Congratulations, )/.test(text));

async function click(f, id, tile, { presses = 1, wait = 6 } = {}) {
  ticks(2);
  f.sent.messages.length = 0;
  await f.connection.dispatch(Array(presses).fill(press(id, tile)));
  ticks(wait);
}
const setStage = (f, key, done) => {
  const quest = quests.find((entry) => entry.key === key);
  if (done) quest.complete(f.player, { silent: true });
  else quest.setStage(f.player, 1);
};
/** Presses a button of the open item box: 0 is No, 1 is Yes. */
const answer = async (f, slot) => { await f.connection.dispatch([{ type: "dialogue_continue", widgetId: 193 << 16, childIndex: slot }]); ticks(1); };

test("Armadyl's Eyrie: the crate gives the crossbow and the grapple the player lacks", async (t) => {
  const { BRONZE_CROSSBOW, MITH_GRAPPLE_2, RUNE_CROSSBOW, BRONZE_CROSSBOW_U_, CROSSBOW_STRING } = core.ItemIdentifiers;
  const id = loc(EYRIE.loc);
  const state = (f) => amounts(f, [BRONZE_CROSSBOW, MITH_GRAPPLE_2]);
  const f = actor(t, EYRIE.from);
  await click(f, id, EYRIE.tile);
  assert.deepEqual([state(f), told(f), f.sent.boxes, f.sent.sounds], [[1, 1], [BOTH], [BRONZE_CROSSBOW], []]);
  await click(f, id, EYRIE.tile);
  assert.deepEqual([state(f), told(f)], [[1, 1], [EMPTY]]);
  for (const [carried, line, gained] of [
    [[RUNE_CROSSBOW], GRAPPLE_LINE, [0, 1]],
    [[MITH_GRAPPLE_2], CROSSBOW_LINE, [1, 1]],
    [[BRONZE_CROSSBOW_U_, CROSSBOW_STRING, MITH_GRAPPLE_2], CROSSBOW_LINE, [1, 1]],
  ]) {
    const g = actor(t, EYRIE.from);
    give(g, ...carried);
    await click(g, id, EYRIE.tile);
    assert.deepEqual([state(g), told(g)], [gained, [line]]);
  }
  const worn = actor(t, EYRIE.from);
  worn.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(RUNE_CROSSBOW, 1));
  worn.player.getEquipment().setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(MITH_GRAPPLE_2, 1));
  await click(worn, id, EYRIE.tile);
  assert.deepEqual([state(worn), told(worn)], [[0, 0], [EMPTY]]);
});

test("Armadyl's Eyrie: what the crate gives fires the grapple at the pillar", async (t) => {
  const { BRONZE_CROSSBOW, MITH_GRAPPLE_2 } = core.ItemIdentifiers;
  const f = actor(t, EYRIE.from);
  f.player.getSkillManager().setMaxLevel(core.Skill.RANGED, 70).setCurrentLevels(core.Skill.RANGED, 70);
  await click(f, loc(EYRIE.loc), EYRIE.tile);
  for (const itemId of [BRONZE_CROSSBOW, MITH_GRAPPLE_2]) {
    await f.connection.dispatch([{ type: "inventory_action", widgetId: core.Inventory.INTERFACE_ID, slot: f.player.getInventory().getSlotForItemId(itemId), itemId, option: "Wield" }]);
    ticks(2);
  }
  // Another grapple for the next pillar: this one breaks (Wiki: one in 25).
  const MithGrapple = require("../plugins/skills/agility/MithGrapple.Agility");
  const chance = MithGrapple.breakChance;
  t.after(() => { MithGrapple.breakChance = chance; });
  MithGrapple.breakChance = 1;
  await click(f, 26380, [2871, 5270], { wait: 25 });
  const lines = told(f);
  assert.ok(f.player.getLocation().getY() > 5274, `across: ${f.player.getLocation()} ${lines}`);
  assert.equal(lines.at(-1), MithGrapple.BROKEN);
  assert.ok(!(f.player.getEquipment().get(core.Equipment.AMMUNITION_SLOT)?.getId() > 0), "the ammunition slot is empty");
});

test("Armadyl's Eyrie: without room for both the crate keeps both", async (t) => {
  const { BRONZE_CROSSBOW, MITH_GRAPPLE_2 } = core.ItemIdentifiers;
  const f = actor(t, EYRIE.from);
  fill(f, 1);
  await click(f, loc(EYRIE.loc), EYRIE.tile);
  assert.deepEqual([amounts(f, [BRONZE_CROSSBOW, MITH_GRAPPLE_2]), told(f)], [[0, 0], [FULL]]);
  f.player.getInventory().deleteNumber(core.ItemIdentifiers.BRONZE_DAGGER, 1);
  await click(f, loc(EYRIE.loc), EYRIE.tile);
  assert.deepEqual([amounts(f, [BRONZE_CROSSBOW, MITH_GRAPPLE_2]), told(f)], [[1, 1], [BOTH]]);
});

test("each crate gives its item, and says so when the player has it", async (t) => {
  for (const [name, tile, from, item, found, again, quest] of GIVES) {
    const f = actor(t, from);
    const id = loc(name);
    if (quest) {
      await click(f, id, tile);
      assert.equal(amount(f, obj(item)), 0, `${name} before the quest`);
      setStage(f, quest, true);
      ticks(2);
    }
    f.sent.boxes.length = 0;
    await click(f, id, tile);
    assert.deepEqual([amount(f, obj(item)), told(f)], [1, found], name);
    await click(f, id, tile);
    assert.deepEqual([amount(f, obj(item)), told(f)], again ? [1, again] : [2, found], `${name} again`);
    f.player.getInventory().resetItems();
    fill(f);
    await click(f, id, tile);
    assert.deepEqual([amount(f, obj(item)), told(f)], [0, [FULL]], `${name}, full`);
    f.player.getInventory().resetItems();
    await click(f, id, tile);
    assert.equal(amount(f, obj(item)), 1, `${name}, once there is room`);
  }
});

test("the same click again: a crate gives one, however often it is pressed", async (t) => {
  for (const [name, tile, from, item, , again, quest] of GIVES.filter(([, , , , , again]) => again)) {
    const twice = actor(t, from);
    if (quest) setStage(twice, quest, true);
    await click(twice, loc(name), tile, { presses: 2 });
    const spam = actor(t, from);
    if (quest) setStage(spam, quest, true);
    for (let i = 0; i < 6; i++) await click(spam, loc(name), tile, { wait: 1 });
    assert.deepEqual([amount(twice, obj(item)), amount(spam, obj(item))], [1, 1], name);
  }
  const both = actor(t, EYRIE.from);
  await click(both, loc(EYRIE.loc), EYRIE.tile, { presses: 2 });
  for (let i = 0; i < 6; i++) await click(both, loc(EYRIE.loc), EYRIE.tile, { wait: 1 });
  assert.deepEqual(amounts(both, [core.ItemIdentifiers.BRONZE_CROSSBOW, core.ItemIdentifiers.MITH_GRAPPLE_2]), [1, 1]);
});

test("the monkey comes with its sound (rsprox 237/01149 tick 8291); a banked one keeps the crate empty, a banked box trap doesn't", async (t) => {
  for (const [name, tile, from, item, , , quest, expected] of [[...GIVES[5], 0], [...GIVES[0], undefined, 1]]) {
    const f = actor(t, from);
    if (quest) setStage(f, quest, true);
    f.player.getBank(0).adds(obj(item), 1);
    await click(f, loc(name), tile);
    assert.equal(amount(f, obj(item)), expected, name);
  }
  const [name, tile, from, , , , quest] = GIVES[5];
  const f = actor(t, from);
  setStage(f, quest, true);
  await click(f, loc(name), tile);
  assert.deepEqual(f.sent.sounds, [1679]);
});

test("a death deletes the monkey (Wiki), carried or worn, also a player's kill; a safe one doesn't; the crate then gives another", async (t) => {
  const [name, tile, from, item, , , quest] = GIVES[5];
  const id = obj(item);
  const { GHOSTSPEAK_AMULET, RUNE_SCIMITAR } = core.ItemIdentifiers;
  const LUMBRIDGE = [3222, 3218, 0];
  for (const [what, place, { worn = false, pvp = false, left = 0 }] of [
    ["carried", LUMBRIDGE, {}],
    ["worn", LUMBRIDGE, { worn: true }],
    ["killed by a player", [3100, 3600, 0], { pvp: true }],
    ["in Ferox Enclave's free-for-all arena", [3327, 4760, 0], { left: 1 }],
  ]) {
    const f = actor(t, place);
    setStage(f, quest, true);
    give(f, GHOSTSPEAK_AMULET, RUNE_SCIMITAR, RUNE_SCIMITAR, RUNE_SCIMITAR, RUNE_SCIMITAR);
    if (worn) f.player.getEquipment().setItem(core.Equipment.CAPE_SLOT, new core.Item(id, 1));
    else give(f, id);
    const killer = pvp ? actor(t, place) : null;
    if (killer) f.player.getCombat().addDamage(killer.player, 50);
    const at = f.player.getLocation().clone();
    f.player.appendDeath();
    ticks(10);
    assert.equal(f.player.isDyingReturn(), false, `${what}: the death is over`);
    assert.notDeepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], place.slice(0, 2), `${what}: and respawned`);
    assert.equal(amount(f, id) + f.player.getEquipment().getAmount(id), left, `${what}: what the player has left`);
    const grave = f.player.getAttribute("gravestones:grave")?.items?.map((entry) => entry.id) ?? [];
    assert.equal(grave.includes(GHOSTSPEAK_AMULET), !left, `${what}: the amulet is in the grave`);
    assert.equal(grave.includes(id), false, `${what}: not in the grave`);
    for (const owner of [f, killer].filter(Boolean)) {
      assert.ok(!core.ItemOnGroundManager.getGroundItem(owner.player.getUsername(), id, at, null), `${what}: not on the ground`);
    }
    if (killer) assert.ok(core.ItemOnGroundManager.getGroundItem(killer.player.getUsername(), RUNE_SCIMITAR, at, null), "the killer's loot is there");
    f.player.moveTo(new core.Location(...from));
    core.RegionManager.loadMapFiles(from[0], from[1]);
    ticks(2);
    await click(f, loc(name), tile);
    assert.equal(amount(f, id), 1, `${what}: one monkey after the search`);
    assert.deepEqual(told(f).slice(-1), [left ? "The crate is empty." : GIVES[5][4][0]], what);
  }
  const { isNeverKept } = require("../plugins/items/NeverKeptOnDeath.plugin")._test;
  assert.equal(isNeverKept(new core.Item(core.ItemIdentifiers.MONKEY, 1)), false, "Monkey Madness I's Monkey is another item");
});

test("the Elemental Workshop's needle crate: empty before the second quest, a needle during it, and the bowl too after it", async (t) => {
  const [id, tile, from] = [loc("elemental_workshop_box_7"), [2713, 9898], [2713, 9897, 0]];
  const [needle, bowl] = [obj("needle"), obj("elemental_workshop_lava_bowl")];
  const f = actor(t, from);
  await click(f, id, tile);
  assert.deepEqual([amounts(f, [needle, bowl]), told(f)], [[0, 0], ["It's empty."]]);
  setStage(f, "elemental_workshop_ii", false);
  await click(f, id, tile);
  assert.deepEqual([amounts(f, [needle, bowl]), told(f)], [[1, 0], ["You find a needle."]]);
  await click(f, id, tile);
  assert.deepEqual([amounts(f, [needle, bowl]), told(f)], [[1, 0], ["It's empty."]]);
  setStage(f, "elemental_workshop_ii", true);
  ticks(2);
  await click(f, id, tile);
  assert.deepEqual([amounts(f, [needle, bowl]), told(f)], [[1, 1], ["You find a stone bowl."]]);
  await click(f, id, tile);
  assert.deepEqual([amounts(f, [needle, bowl]), told(f)], [[1, 1], ["It's empty."]]);
});

test("Ape Atoll's crates ask three ticks after the search: Yes gives one, No gives none", async (t) => {
  for (const [name, tile, from, item, ask] of STOCK) {
    const f = actor(t, from);
    await click(f, loc(name), tile, { wait: 1 });
    assert.deepEqual(told(f), [SEARCHED], name);
    ticks(2);
    assert.deepEqual(told(f), [], `${name}: nothing for two more ticks`);
    ticks(1);
    assert.deepEqual([told(f), amount(f, obj(item)), f.sent.boxes], [[ask], 0, [obj(item)]], name);
    await answer(f, 1);
    await answer(f, 1);
    assert.deepEqual([amount(f, obj(item)), f.sent.sounds], [1, [2582]], `${name}: one for one Yes`);
    await click(f, loc(name), tile);
    f.sent.messages.length = 0;
    await answer(f, 0);
    assert.deepEqual([amount(f, obj(item)), told(f)], [1, name === "mm_eye_of_gnome_crate" ? ["Good choice."] : []], `${name}: No`);
    f.player.getInventory().resetItems();
    fill(f);
    await click(f, loc(name), tile);
    f.sent.messages.length = 0;
    await answer(f, 1);
    assert.deepEqual([amount(f, obj(item)), told(f)], [0, [FULL]], `${name}: full`);
  }
});

test("Ape Atoll: a second click while the search runs asks once, and leaving the crate with the question open gives nothing", async (t) => {
  const [name, tile, from, item, ask] = STOCK[1];
  const f = actor(t, from);
  ticks(2);
  for (let i = 0; i < 3; i++) {
    await f.connection.dispatch([press(loc(name), tile)]);
    ticks(1);
  }
  ticks(8);
  assert.deepEqual(told(f), [SEARCHED, ask]);
  f.player.moveTo(new core.Location(from[0], from[1] + 5, 0));
  await answer(f, 1);
  assert.equal(amount(f, obj(item)), 0);
});

test("Wydin's raw chickens come one at a time, as his potatoes do (rsprox 233/00465 ticks 7498-7505)", async (t) => {
  const f = actor(t, [3009, 3208, 0]);
  const yes = async () => { await f.connection.dispatch([{ type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: 1 }]); ticks(1); };
  for (const count of [1, 2]) {
    await click(f, loc("chicken_crate"), [3009, 3209], { wait: 8 });
    assert.deepEqual(told(f), ["There are a lot of raw chickens in the crate."]);
    await yes();
    assert.deepEqual([amount(f, core.ItemIdentifiers.RAW_CHICKEN), told(f)], [count, ["You take a raw chicken."]]);
  }
});
