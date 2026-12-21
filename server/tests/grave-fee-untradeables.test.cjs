// Run after `yarn build`: node --test tests/grave-fee-untradeables.test.cjs
// What untradeables are worth when a grave or Death's Office prices them (docs/gravestones.md, "Item values"):
// real deaths with the items lost in live recordings.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, after } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");

const { PlayerSession } = require("../dist/net/PlayerSession");

let core;
let Fees;
let Grave;
let PlayerDeathTask;
let next = 1;
const restorePrices = [];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PluginManager.getCoreApi();
  Fees = require("../plugins/world/gravestones/Fees.Gravestones");
  Grave = require("../plugins/world/gravestones/Grave.Gravestones");
  ({ PlayerDeathTask } = require("../dist/game/task/impl/PlayerDeath"));
  // The Grand Exchange snapshot, as the server loads it.
  for (const def of core.ItemDefinition.definitions.values()) restorePrices.push([def, def.grandExchangeValue, def.grandExchangeSellValue]);
  require("../plugins/items/ItemDefinitionLoader.plugin")._test.loadItemPrices();
});

after(() => {
  for (const [def, buy, sell] of restorePrices) [def.grandExchangeValue, def.grandExchangeSellValue] = [buy, sell];
});

/** A real, registered player of ironman `mode` ("none", "ironman" or "ultimate"). */
function account(t, mode = "none") {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername("gravefee" + player.getIndex());
  player.setRegistered(true);
  player.needsPlacement = false;
  player.setAttribute("ironman:mode", mode);
  t.after(() => core.TaskManager.cancelTasks(player));
  return player;
}

/** A skulled PvM death (nothing kept) in Lumbridge, carrying `items` ([id, amount]). Returns the ids that fell to the floor. */
function die(t, player, items) {
  const floor = [];
  const drop = t.mock.method(core.ItemOnGroundManager, "registerLocation", (owner, item) => floor.push(item.getId()));
  player.setLocation(new core.Location(3222, 3218, 0));
  player.setSkullTimer(100);
  for (const [id, amount] of items) assert.ok(player.getInventory().add(new core.Item(id, amount)), "carried " + id);
  PlayerDeathTask.dropItems(player, null, player.getLocation());
  drop.mock.restore();
  return floor;
}

const graveOf = (player) => player.getAttribute("gravestones:grave");
const paidSlots = (player) => Fees.threshold(graveOf(player).items, Fees.FREE_UNDER) - 1;

// 243/940003 t478: lost at Yama (the three kept items were worn too).
const YAMA_940003 = [
  [24271, 1], // Neitiznot faceguard
  [21295, 1], // Infernal cape
  [29589, 1], // Emberlight
  [10551, 1], // Fighter torso
  [12954, 1], // Dragon defender
  [29039, 1], // Frost moon tassets (degraded)
  [22981, 1], // Ferocious gloves
  [22947, 1], // Rada's blessing 4
];

test("243/940003: live charges an infernal cape, a fighter torso and a dragon defender, as ours now does", (t) => {
  const player = account(t, "ironman");
  die(t, player, YAMA_940003);
  assert.equal(graveOf(player).items.length, 8);
  // Live: gravestone_feethreshold_under100k = 8 (t485), seven paid slots. Ours charged four of them.
  assert.equal(paidSlots(player), 7);
  assert.equal(Grave.fee(player), 3500, "seven paid items at 1,000 each, halved for an Ironman");
});

test("the same death: a normal account pays the full fee, an Ultimate Ironman has no grave", (t) => {
  const normal = account(t);
  die(t, normal, YAMA_940003);
  assert.equal(Grave.fee(normal), 7000);
  const ultimate = account(t, "ultimate");
  const floor = die(t, ultimate, YAMA_940003);
  assert.equal(graveOf(ultimate), undefined);
  assert.equal(floor.length, 8, "everything falls where an Ultimate Ironman dies");
});

// 243/930009 lost 13 prayer potions; one is carried here so the rest fits an inventory (potions go to the supply pile).
test("243/930009 t1152 and 237/01196 t963: the breakables in them are paid for", (t) => {
  const colosseum = account(t, "ironman");
  die(t, colosseum, [
    [1478, 1], [23983, 1], [12697, 1], [169, 1], [29796, 1], [2434, 1], [3028, 1], [13441, 3], [10925, 1], [27281, 1],
    [24271, 1], [28951, 1], [23975, 1], [27232, 1], [7462, 1], [31095, 1], [13202, 1], [22947, 1],
  ]);
  const quiver = graveOf(colosseum).items.find(({ id }) => id === 28951);
  assert.ok(quiver && Fees.isPaid(quiver.id), "Dizana's quiver is worth its 270,000 repair cost");
  const leagues = account(t, "ironman");
  die(t, leagues, [
    [13441, 1], [23691, 1], [23685, 1], [3024, 7], [3144, 1], [23991, 1], [28945, 1], [9075, 32], [560, 16], [29824, 1],
    [12791, 1], [23946, 1], [995, 13276527], [27729, 1], [21295, 1], [24780, 1], [12006, 1], [21736, 1], [30384, 1],
  ]);
  assert.ok(Fees.isPaid(21295), "the infernal cape is paid for");
  // Live charged 201,500 and 111,000 (Ironmen); ours is lower still: docs/gravestones.md, "Item values".
  assert.ok(Grave.fee(colosseum) < 201500 && Grave.fee(leagues) < 111000);
});

test("243/924000 t69: Death's Office charges the breakables as live; Barrows gloves are the 5,000 left over", (t) => {
  const boots = core.ItemDefinition.forId(11840);
  const previous = boots.grandExchangeValue;
  boots.grandExchangeValue = 181940; // Dragon boots: live's price then is the one tradeable over 100,000 here
  t.after(() => { boots.grandExchangeValue = previous; });
  const player = account(t);
  die(t, player, [
    [28790, 1], [8007, 1], [143, 1], [2434, 2], [6739, 1], [11111, 1], [10828, 1], [6570, 1], [11976, 1],
    [10551, 1], [12954, 1], [7462, 1], [11840, 1],
  ]);
  PluginManager.emitCustomEvent("gravestones:expire", { player });
  const state = { player };
  PluginManager.emitCustomEvent("gravestones:state", state);
  const office = state.office.filter(Boolean);
  const fee = (id) => office.find((entry) => entry.id === id).fee;
  assert.deepEqual([fee(6570), fee(10551), fee(12954)], [7500, 7500, 12000],
    "fire cape, fighter torso and dragon defender at 5% of their repair cost");
  // Live charged 36,097 in all: these three, and 9,097 for the dragon boots. Ours also charges 5,000 for Barrows
  // gloves (store value 100,000), which live leaves free.
  assert.equal(fee(7462), 5000);
  assert.equal(office.reduce((sum, { amount, fee }) => sum + amount * fee, 0), 36097 + 5000);
});

test("234/03276 t6354: an Ironman pays Death's Office 6,000 for a dragon defender", () => {
  assert.equal(Fees.officeFee(12954, true), 6000);
});
