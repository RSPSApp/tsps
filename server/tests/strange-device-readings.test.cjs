"use strict";

// The strange devices (beginner_device, master_device) answer Feel with live OSRS's exact game
// messages, which RuneLite's hot/cold solver parses (HotColdTemperature: "The device is " then the
// temperature; HotColdTemperatureChange: ", and warmer than" / ", but colder than" / ", and the same
// temperature as" ... " last time."). Lines from rsprox 235/1043, 236/3931 and 227/1862.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
CachePipeline.initialize();
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerStatus } = require("../dist/game/model/PlayerStatus");
const core = PluginManager.getCoreApi();
const BeginnerPlugin = require("../plugins/treasuretrails/BeginnerTreasureTrails.plugin");
const Beginner = require("../plugins/treasuretrails/beginner/Runtime.BeginnerTreasureTrails");
const TrailsPlugin = require("../plugins/treasuretrails/TreasureTrails.plugin");
const Runtime = require("../plugins/treasuretrails/trails/Runtime.TreasureTrails");
const { byName } = require("../plugins/treasuretrails/trails/Tiers.TreasureTrails");
const MASTER = byName.get("master");
const C = core.CacheDefinitions;

// RuneLite 1.13.6 HotColdTemperature.getFromTemperatureSet and HotColdTemperatureChange.of, as the
// ported client plugin reads a game message.
const TEMPERATURES = ["ice cold", "very cold", "cold", "warm", "hot", "very hot", "incredibly hot", "visibly shaking"];
const CHANGES = { WARMER: "and warmer than", SAME: "and the same temperature as", COLDER: "but colder than" };
function runeLiteReads(message) {
  if (!message.startsWith("The device is ")) return null;
  const start = message.split(",")[0];
  const temperature = TEMPERATURES.filter(text => start.includes(text)).sort((a, b) => b.length - a.length)[0] ?? null;
  const change = message.endsWith(" last time.") ? Object.keys(CHANGES).find(key => message.includes(CHANGES[key])) ?? null : null;
  return { temperature, change };
}

/** Registers the plugin, keeping its item action handlers; the other hooks it attaches are no-ops, anything else throws. */
function attach(plugin) {
  const actions = new Map();
  const api = { core, persistAttribute() {}, emitCustomEvent() {}, onItemAction: (name, handlers) => actions.set(name, { ...actions.get(name), ...handlers }) };
  for (const hook of ["onBeforeNpcInteraction", "onItemOnNpc", "onBeforeObjectInteraction", "onCanUseItem", "onInterfaceActionButton", "onCustomEvent",
    "onPlayerLogout", "onPlayerDisconnect", "onPlayerLogin", "onPlayerDeath", "onNpcDeath", "registerNpcCombatMethodProvider", "onObjectInteraction", "onCanAttack"]) api[hook] = () => {};
  plugin.register(new Proxy(api, { get: (target, key) => { if (key in target) return target[key]; throw new Error(`unexpected api.${String(key)}`); } }));
  return actions;
}

/** A real player with a real inventory; only the network is stubbed. */
function login() {
  const player = new Player(null);
  player.setUsername("Tester");
  const messages = [], sounds = [], boxes = [], scripts = [], vars = {};
  const calls = { sendSoundEffect: id => sounds.push(id), sendClientScript: (...args) => scripts.push(args),
    sendConfig: (id, value) => { vars[id] = value; }, sendVarbit: (id, value) => { vars[`bit ${id}`] = value; } };
  const sender = new Proxy({}, { get: (_target, key) => (...args) => { calls[key]?.(...args); return sender; } });
  player.getPacketSender = () => sender;
  player.sendMessage = text => messages.push(text);
  player.getDialogueManager = () => ({ startDialogues: chain => boxes.push(...[...chain.getDialogues().values()]
    .filter(entry => entry.getText?.()).map(entry => [entry.constructor.name, entry.getText()])) });
  return Object.assign(player, { messages, sounds, boxes, scripts, vars });
}

const at = (player, target, dx) => player.setLocation(new core.Location(target.x + dx, target.y, target.z));

// Walking a reading sequence: first feel, then warmer, same, colder, then on the dig spot. Each
// Feel plays its band's history_key synth (rsprox 235/01034, 235/01043, 236/03929).
const WALK = [
  [120, "The device is warm.", "WARM", null, 1202],
  [60, "The device is very hot, and warmer than last time.", "VERY_HOT", "WARMER", 1200],
  [60, "The device is very hot, and the same temperature as last time.", "VERY_HOT", "SAME", 1200],
  [600, "The device is ice cold, but colder than last time.", "ICE_COLD", "COLDER", 1199],
  [2, "The device is visibly shaking and burns to the touch. This must be the spot.", "VISIBLY_SHAKING", null, 1197],
];
/** What the clue helper is told of the walk: here, the last Feel's tile, the distance now and then (rsprox 235/1043, 236/3931). */
const packed = (target, dx) => (target.z << 28) | ((target.x + dx) << 14) | target.y;
const HELPER = (target, before) => WALK.map(([dx], i) => [6473, packed(target, dx), i ? packed(target, WALK[i - 1][0]) : before, dx, i ? WALK[i - 1][0] : 0]);
const LAST_COORD = C.getVarpId("trail_hotcold_last_check_coord"), PREV_DISTANCE = `bit ${C.getVarbitId("master_clue_prev_distance")}`;
const word = key => key.toLowerCase().replace("_", " ");

test("the beginner strange device sends live OSRS's readings, which RuneLite's hot/cold solver reads", () => {
  const feel = attach(BeginnerPlugin).get("Strange device").Feel;
  const player = login();
  const scroll = player.getInventory().setItem(0, new core.Item(Beginner.data().scroll, 1)).getItems()[0];
  const step = Beginner.data().steps.find(entry => entry.kind === "hotcold");
  const target = Beginner.data().hotcold[0];
  scroll.setMetaValue(Beginner.TRAIL_META, { ...Beginner.stateOf(scroll), row: step.row, completed: 0, task: null, hotcold: target.row, previous: null });
  const device = new core.Item(C.getObjId("beginner_device"), 1);
  player.getInventory().setItem(1, device);
  const event = { player, slot: 1, item: device, itemId: device.getId() };
  for (const [dx, said, temperature, change, sound] of WALK) {
    player.messages.length = 0;
    player.sounds.length = 0;
    at(player, target.location, dx);
    assert.equal(feel(event), true);
    assert.deepEqual(player.sounds, [sound]);
    assert.deepEqual(player.messages, [said]);
    assert.deepEqual(runeLiteReads(said), { temperature: word(temperature), change });
  }
  assert.equal(scroll.getMetaValue(Beginner.TRAIL_META).previous, 2, "the last distance is kept on the clue");
  assert.deepEqual(player.scripts, HELPER(target.location, -1));
  assert.equal(player.vars[LAST_COORD], packed(target.location, 2));
});

test("the master strange device sends the same readings before it hurts", () => {
  const feel = attach(TrailsPlugin).get("Strange device").Feel;
  const player = login();
  const jorral = Runtime.data(MASTER).steps.find(entry => entry.key === "cluehelper_cryptic_master_jorral");
  const target = Runtime.data(MASTER).hotcold[0];
  const scroll = new core.Item(jorral.itemId, 1).setMetaValue(Runtime.metaKey(MASTER),
    { version: 1, token: "master-device", revision: 0, completed: 1, length: 7, row: jorral.row, hotcold: target.row, previous: null });
  player.getInventory().setItem(0, scroll);
  const device = new core.Item(C.getObjId("master_device"), 1);
  player.getInventory().setItem(1, device);
  const event = { player, slot: 1, item: device, itemId: device.getId() };
  player.setAttribute("treasure-trails:last-feel", 41864379); // felt on an earlier clue
  for (const [dx, said, temperature, change, sound] of WALK) {
    player.messages.length = 0;
    player.sounds.length = 0;
    at(player, target.location, dx);
    assert.equal(feel(event), true);
    assert.deepEqual([player.vars[LAST_COORD], player.vars[PREV_DISTANCE]], [packed(target.location, dx), dx]);
    assert.deepEqual(player.sounds, [sound]);
    assert.deepEqual(player.messages, [said, "The power of the strange device hurts you in the process."]);
    assert.deepEqual(runeLiteReads(said), { temperature: word(temperature), change });
  }
  assert.deepEqual(player.scripts, HELPER(target.location, 41864379));
});

test("a banked master clue keeps its steps left, won fight and last distance for the clue helper", () => {
  attach(TrailsPlugin);
  const player = login();
  const jorral = Runtime.data(MASTER).steps.find(entry => entry.key === "cluehelper_cryptic_master_jorral");
  const scroll = new core.Item(jorral.itemId, 1).setMetaValue(Runtime.metaKey(MASTER),
    { version: 1, token: "banked", revision: 0, completed: 2, length: 7, row: jorral.row, defeated: true, previous: 42 });
  player.getInventory().setItem(0, scroll);
  const sent = () => ["trail_length_master", "master_clue_progress", "master_clue_prev_distance"].map(name => player.vars[`bit ${C.getVarbitId(name)}`]);
  const login_ = () => { for (const key of Object.keys(player.vars)) delete player.vars[key]; Runtime.restore({ player }); };
  login_();
  assert.deepEqual(sent(), [5, 1, 42], "carried");
  core.Bank.deposit(player, jorral.itemId, 0, 1, true);
  assert.equal(player.getInventory().getAmount(jorral.itemId), 0);
  login_();
  assert.deepEqual(sent(), [5, 1, 42], "banked");
  const tab = core.Bank.getTabForItem(player, jorral.itemId);
  player.getInterfaceId = () => core.Bank.MAIN_INTERFACE_ID;
  player.setStatus(PlayerStatus.BANKING);
  core.Bank.withdraw(player, jorral.itemId, player.getBank(tab).getSlotForItemId(jorral.itemId), 1, tab);
  assert.equal(player.getInventory().getAmount(jorral.itemId), 1);
  assert.deepEqual(sent(), [5, 1, 42], "nothing to correct on the way out");
  login_();
  assert.deepEqual(sent(), [5, 1, 42], "carried again");
});

test("each temperature band plays its recorded history_key synth", () => {
  for (const [distance, sound] of [[0, 1197], [3, 1197], [29, 1197], [30, 1200], [99, 1200], [100, 1202], [149, 1202],
    [150, 1198], [199, 1198], [200, 1199], [499, 1199], [500, 1199], [Infinity, 1199]]) {
    assert.equal(Beginner.feelSound(distance), sound, `distance ${distance}`);
  }
});

test("both devices show 'The strange device is inactive.' as an item box with the device", () => {
  const beginnerFeel = attach(BeginnerPlugin).get("Strange device").Feel;
  const beginner = login();
  const scroll = beginner.getInventory().setItem(0, new core.Item(Beginner.data().scroll, 1)).getItems()[0];
  const step = Beginner.data().steps.find(entry => entry.kind !== "hotcold");
  scroll.setMetaValue(Beginner.TRAIL_META, { ...Beginner.stateOf(scroll), row: step.row, completed: 0, task: null });
  const beginnerDevice = new core.Item(C.getObjId("beginner_device"), 1);
  beginner.getInventory().setItem(1, beginnerDevice);
  assert.equal(beginnerFeel({ player: beginner, slot: 1, item: beginnerDevice, itemId: beginnerDevice.getId() }), true);
  assert.deepEqual(beginner.boxes, [["ItemStatementDialogue", "The strange device is inactive."]]);
  assert.deepEqual(beginner.messages, []);
  assert.deepEqual(beginner.sounds, []);

  const masterFeel = attach(TrailsPlugin).get("Strange device").Feel;
  const master = login();
  // No master clue at all (rsprox 1042 ticks 31 and 131); on Jorral's clue the first Feel sets its target.
  const masterDevice = new core.Item(C.getObjId("master_device"), 1);
  master.getInventory().setItem(1, masterDevice);
  assert.equal(masterFeel({ player: master, slot: 1, item: masterDevice, itemId: masterDevice.getId() }), true);
  assert.deepEqual(master.boxes, [["ItemStatementDialogue", "The strange device is inactive."]]);
  assert.deepEqual(master.sounds, []);
});
