// Run after `yarn build`: node --test tests/deadman-skull-points.test.cjs
//
// Where Skull Points come from (docs/deadman-sigils.md, Wiki: Deadman: Annihilation/Points): levelling (5, 10, and 300 at 99, each level
// once), new collection log slots (10), clue caskets (the first of a tier five times), diary tasks (15/25/40/60), combat achievement
// tasks, and nothing for quests. Real engine: every plugin loaded with DeadmanMode:enabled, the real Collection Log and diary plugins.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const DATA = require("../plugins/items/sigils/data/sigils.json");

const SKULL = 33065;
let core;
let next = 9300;
before(async () => {
  PluginManager.pluginConfigCache = { "DeadmanMode:enabled": true, "DeadmanMode:iteration": "annihilation" };
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PluginManager.getCoreApi();
  PluginManager.emitServerStartup({});
});
after(() => PluginManager.emitServerShutdown({}));


function actor(t) {
  const transport = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(transport));
  player.setIndex(next++);
  player.setUsername("points" + player.getIndex());
  player.setProfile("deadman");
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(3234, 3222, 0));
  player.needsPlacement = false;
  PluginManager.emitPlayerLogin({ player, username: player.getUsername(), isNewAccount: false, profile: "deadman" });
  // The two diary tasks of a first login pay 30 (deadman-completed-quests.test.cjs); these tests count from zero.
  player.setAttribute("deadman:skull-points-earned", 0);
  t.after(() => player.setRegistered(false));
  const balance = () => { const q = { player, balance: null }; PluginManager.emitCustomEvent("deadman:skull-points-balance", q); return q.balance; };
  return { player, balance };
}
const levelled = (player, skill, from, to) => PluginManager.emitPlayerLevelUp({ player, skill, oldLevel: from, newLevel: to });

test("levelling pays 5 up to 49, 10 from 50, 300 at 99, and each level only once", (t) => {
  const { player, balance } = actor(t);
  const { Skill } = core;
  levelled(player, Skill.WOODCUTTING, 1, 2);
  assert.equal(balance(), 5);
  levelled(player, Skill.WOODCUTTING, 2, 10);
  assert.equal(balance(), 5 + 8 * 5, "levels 3-10");
  levelled(player, Skill.WOODCUTTING, 10, 51);
  assert.equal(balance(), 45 + 39 * 5 + 2 * 10, "11-49 at 5, 50 and 51 at 10");
  const before = balance();
  levelled(player, Skill.WOODCUTTING, 10, 51);
  levelled(player, Skill.WOODCUTTING, 1, 30);
  assert.equal(balance(), before, "a level regained after a reset pays nothing");
  levelled(player, Skill.MINING, 98, 99);
  assert.equal(balance(), before + 300, "level 99 is 300, not 10");
});

test("a new collection log slot pays 10, a slot already filled nothing", (t) => {
  const { player, balance } = actor(t);
  const Log = require("../plugins/achievements/collectionlog/Data.CollectionLog");
  const [first] = Log.tabs().flatMap((tab) => tab.categories).flatMap((category) => category.items);
  PluginManager.emitCustomEvent("collection-log:obtain", { player, itemId: first, amount: 1, silent: true });
  assert.equal(balance(), 10);
  PluginManager.emitCustomEvent("collection-log:obtain", { player, itemId: first, amount: 1, silent: true });
  assert.equal(balance(), 10, "the same slot again");
});

test("a clue casket pays by tier and five times that for the first of a tier", (t) => {
  const { player, balance } = actor(t);
  const casket = (tier) => PluginManager.emitCustomEvent("treasure-trails:casket-opened", { player, tier });
  casket("hard");
  assert.equal(balance(), 100);
  casket("hard");
  assert.equal(balance(), 120);
  casket("master");
  assert.equal(balance(), 120 + 275);
  casket("beginner");
  casket("beginner");
  assert.equal(balance(), 395 + 25 + 5);
});

test("a casket that becomes the Mimic pays as it is opened, once; its chest pays nothing after", async (t) => {
  const { player, balance } = actor(t);
  const I = core.ItemIdentifiers;
  player.setAttribute("mimic:opted-in", true);
  player.setAttribute(require("../plugins/treasuretrails/trails/Tiers.TreasureTrails").completedAttribute({ name: "elite" }), 24); // the 25th elite casket is a sure first Mimic
  player.getInventory().setItem(0, new core.Item(I.REWARD_CASKET_ELITE_, 1));
  // Skull Points of the caskets alone: the reward items may fill Collection Log slots.
  const paid = [];
  const opened = [];
  const emit = PluginManager.emitCustomEvent.bind(PluginManager);
  t.mock.method(PluginManager, "emitCustomEvent", (name, event) => {
    if (name === "deadman:skull-points" && event.source === "clue") paid.push(event.amount);
    if (name === "treasure-trails:casket-opened") opened.push(event.tier);
    return emit(name, event);
  });
  const connection = new ClientConnection({ kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} });
  connection.player = player;
  const click = async (itemId) => {
    await connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, itemId, slot: 0, option: "Open", optionIndex: 1 }]);
    connection.processTurnPackets();
  };
  await click(I.REWARD_CASKET_ELITE_);
  const mimic = player.getInventory().getItems()[0];
  assert.equal(mimic?.getId(), I.MIMIC, "setup: the casket became the Mimic");
  assert.deepEqual(paid, [150], "the first elite casket");
  assert.ok(balance() >= 150);
  assert.deepEqual(opened, [], "the League rolls for an opened casket stay out of it");

  require("../plugins/bosses/mimic/Shared.Mimic").markDefeated(player, require("../plugins/bosses/mimic/Shared.Mimic").rewardState(player, mimic).id);
  await click(I.MIMIC);
  assert.notEqual(player.getInventory().getItems()[0]?.getId?.(), I.MIMIC, "setup: the Mimic's chest is opened");
  assert.deepEqual(paid, [150], "the same casket pays once");
});

test("a diary task pays by its tier, once, and a quest pays nothing", (t) => {
  const { player, balance } = actor(t);
  PluginManager.emitCustomEvent("diary:task", { player, diary: "varrock", task: "steal-from-the-tea-stall-in-varrock" });
  assert.equal(balance(), 15, "an easy task");
  PluginManager.emitCustomEvent("diary:task", { player, diary: "varrock", task: "steal-from-the-tea-stall-in-varrock" });
  assert.equal(balance(), 15, "done already");
  PluginManager.emitCustomEvent("quest:completed", { player, key: "cooks_assistant", name: "Cook's Assistant" });
  assert.equal(balance(), 15, "quest points give none");
});

test("a combat achievement pays by tier", (t) => {
  const { player, balance } = actor(t);
  PluginManager.emitCustomEvent("combat-achievements:completed", { player, silent: false, task: { id: 1, name: "x", tier: 3 } });
  PluginManager.emitCustomEvent("combat-achievements:completed", { player, silent: false, task: { id: 2, name: "y", tier: 6 } });
  assert.equal(balance(), 25 + 75);
});

test("caskets stop paying after 100 of a tier", (t) => {
  const { player, balance } = actor(t);
  const casket = () => PluginManager.emitCustomEvent("treasure-trails:casket-opened", { player, tier: "master" });
  for (let i = 0; i < 150; i++) casket();
  assert.equal(balance(), 5720);
});

const kill = (player, name) => PluginManager.emitNpcDeath({ npc: { getCurrentDefinition: () => ({ getName: () => name }) }, killer: player });
const BOSS_POINTS = require("../plugins/modes/deadman/data/boss-points.json");

test("a boss pays its first-kill figure once and then its per-kill points; Barrows pays 5 a brother", (t) => {
  const { player, balance } = actor(t);
  const zulrah = BOSS_POINTS.Zulrah;
  kill(player, "Zulrah");
  assert.equal(balance(), zulrah.first);
  kill(player, "Zulrah");
  assert.equal(balance(), zulrah.first + zulrah.perKill);
  const before = balance();
  kill(player, "Dharok the Wretched");
  kill(player, "Verac the Defiled");
  kill(player, "Goblin");
  kill(player, "Dawn");
  assert.equal(balance() - before, BOSS_POINTS.Barrows.first + 5);
});

test("a boss pays nothing past its 100th kill", (t) => {
  const { player, balance } = actor(t);
  const zulrah = BOSS_POINTS.Zulrah;
  for (let i = 0; i < 101; i++) kill(player, "Zulrah");
  assert.equal(balance(), zulrah.first + 99 * zulrah.perKill);
});

test("the Grotesque Guardians pay on Dusk", (t) => {
  const { player, balance } = actor(t);
  kill(player, "Dusk");
  assert.equal(balance(), BOSS_POINTS["Grotesque Guardians"].first);
});

test("the fights that end without an NPC death pay from their own kill events", (t) => {
  const { player } = actor(t);
  const emit = PluginManager.emitCustomEvent.bind(PluginManager);
  const paid = [];
  t.mock.method(PluginManager, "emitCustomEvent", (name, event) => {
    if (name === "deadman:skull-points" && event.source === "boss") paid.push(event.amount);
    return emit(name, event);
  });
  const rows = ["Nex", "The Hueycoatl", "The Nightmare", "Phosani's Nightmare"];
  for (const monster of ["Nex", "Hueycoatl, The", "The Nightmare", "Phosani's Nightmare", "Zulrah"]) emit("combat-achievements:kill", { player, monster, count: 1 });
  emit("doom:delve-defeated", { player, level: 7 });
  emit("doom:delve-defeated", { player, level: 8 });
  assert.deepEqual(paid, [...rows, "Doom of Mokhaiotl"].map((row) => BOSS_POINTS[row].first), "Zulrah pays on death, Doom from level 8");
});
