// Run after `yarn build`: node --test tests/sigils-drops.test.cjs
//
// Deadman sigil drops and the Sigil Shop (SIGILS.md): the drop chance by hitpoints, which sigil by price, the NPCs
// that count, the world announcement and the shop's stock and prices. Real engine: every plugin loaded, real
// Players, the "npc-drops:add" event NpcDrops emits for every kill, the real ShopManager.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { NPC } = require("../dist/game/entity/impl/npc/NPC");
const { World } = require("../dist/game/World");
const { ShopManager } = require("../dist/game/model/container/shop/ShopManager");
const { ShopDefinitionLoader } = require("../dist/game/definition/loader/impl/ShopDefinitionLoader");
const Drops = require("../plugins/items/sigils/Drops.Sigils");
const DATA = require("../plugins/items/sigils/data/sigils.json");

let core;
let next = 9900;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PluginManager.pluginConfigCache = { "DeadmanMode:enabled": true };
  PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PluginManager.getCoreApi();
  PluginManager.emitServerStartup({});
});
after(() => PluginManager.emitServerShutdown({}));

function actor(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername("sigdrop" + player.getIndex());
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(3234, 3222, 0));
  t.mock.method(player.getPacketSender(), "sendMessage", () => player.getPacketSender());
  t.after(() => player.setRegistered(false));
  return player;
}

const npc = (hitpoints, owner = "npc-spawns") => ({ getMaxHitpoints: () => hitpoints, getSpawnLineage: () => ({ owner }) });

/** One kill's `npc-drops:add`, the event NpcDrops emits before it places the loot. */
function kill(player, monster) {
  const drops = [];
  PluginManager.emitCustomEvent("npc-drops:add", { player, npc: monster, npcId: 1, drops });
  PluginManager.emitCustomEvent("npc-drops:generated", { player, npc: monster, npcId: 1, drops, handled: false });
  return drops;
}

test("the chance is 1 in 100,000 divided by the hitpoints, between 1/20,000 and 1/100", () => {
  assert.equal(Math.round(1 / Drops.dropChance(35)), 2857, "a hill giant");
  assert.equal(Math.round(1 / Drops.dropChance(100)), 1000);
  assert.equal(Math.round(1 / Drops.dropChance(1000)), 100);
  assert.equal(Math.round(1 / Drops.dropChance(2500)), 100, "big bosses are the best possible");
  assert.equal(Math.round(1 / Drops.dropChance(1)), 20000, "very weak monsters");
  assert.equal(Math.round(1 / Drops.dropChance(35, 4)), 714, "the world's multiplier");
});

test("a 750K sigil is 20 times as likely as a 15M one, by weight 1 / price", (t) => {
  const counts = new Map();
  const steps = 200000;
  for (let i = 0; i < steps; i++) {
    const sigil = Drops.pickSigil((i + 0.5) / steps);
    counts.set(sigil.name, (counts.get(sigil.name) ?? 0) + 1);
  }
  assert.ok(Math.abs(counts.get("Sigil of the Ruthless Ranger") / counts.get("Sigil of Meticulousness") - 20) < 0.1);
  assert.equal(counts.size, DATA.sigils.length, "every sigil can drop");
});

test("a kill that rolls a sigil drops the unattuned item and announces it to the world", (t) => {
  const player = actor(t);
  const sent = [];
  t.mock.method(core.World, "sendMessage", (message) => sent.push(message));
  t.mock.method(Math, "random", () => 0);
  const drops = kill(player, npc(35));
  assert.equal(drops.length, 1);
  const sigil = DATA.sigils.find((entry) => entry.unattuned === drops[0].itemId);
  assert.ok(sigil, "an unattuned sigil");
  assert.equal(drops[0].amount, 1);
  assert.equal(sent.length, 1);
  assert.match(sent[0], new RegExp(`${player.getDisplayName()}.*${sigil.name}`));
});

test("a kill that misses the roll drops nothing and says nothing", (t) => {
  const player = actor(t);
  const sent = [];
  t.mock.method(core.World, "sendMessage", (message) => sent.push(message));
  t.mock.method(Math, "random", () => 0.5);
  assert.deepEqual(kill(player, npc(35)), []);
  assert.deepEqual(sent, []);
});

test("raids, minigames and events drop none, the world's NPCs and other plugins' do", (t) => {
  const player = actor(t);
  t.mock.method(core.World, "sendMessage", () => {});
  t.mock.method(Math, "random", () => 0);
  for (const owner of ["TheatreOfBlood", "Nightmare Zone", "PestControl", "Inferno", "Colosseum", "ChambersOfXeric", "Wintertodt"]) {
    assert.deepEqual(kill(player, npc(500, owner)), [], `${owner} drops none`);
  }
  for (const owner of ["npc-spawns", "Araxxor", "KingBlackDragon"]) assert.equal(kill(player, npc(500, owner)).length, 1, `${owner} counts`);
});

test("the world's multiplier makes the roll likelier", (t) => {
  const player = actor(t);
  t.mock.method(core.World, "sendMessage", () => {});
  t.mock.method(Math, "random", () => 0.0009);
  assert.deepEqual(kill(player, npc(35)), [], "0.0009 misses 35/100,000");
  const config = PluginManager.getPluginConfig;
  t.mock.method(PluginManager, "getPluginConfig", (key, fallback) => (key === Drops.MULTIPLIER_CONFIG ? 4 : config.call(PluginManager, key, fallback)));
  assert.equal(kill(player, npc(35)).length, 1, "4x makes it 1 in 714");
});

test("the Sigil Shop sells every sigil for its price in coins", (t) => {
  const player = actor(t);
  assert.equal(new ShopDefinitionLoader().load(), true);
  ShopManager.initialize();
  const shop = require("../data/definitions/custom-shops.json").find((entry) => entry.name === "Sigil Shop");
  assert.ok(shop, "a custom shop, listed by ::shops");
  assert.deepEqual(shop.originalStock.map((entry) => entry.id), DATA.sigils.map((sigil) => sigil.unattuned));
  for (const sigil of DATA.sigils) assert.equal(shop.prices[sigil.unattuned], sigil.price, sigil.name);
  const resilience = DATA.sigils.find((sigil) => sigil.name === "Sigil of Resilience");
  const slot = DATA.sigils.indexOf(resilience);
  player.getInventory().add(new core.Item(core.ItemIdentifiers.COINS, resilience.price - 1), true);
  assert.equal(ShopManager.open(player, shop.id), true);
  const buy = () => ShopManager.handleItemContainerAction(player, { kind: "buy_sell", containerId: ShopManager.ITEMS_INTERFACE_ID, slot, amount: 1, itemId: 0 });
  buy();
  assert.equal(player.getInventory().getAmount(resilience.unattuned), 0, "a coin short");
  player.getInventory().add(new core.Item(core.ItemIdentifiers.COINS, 1), true);
  buy();
  assert.equal(player.getInventory().getAmount(resilience.unattuned), 1);
  assert.equal(player.getInventory().getAmount(core.ItemIdentifiers.COINS), 0);
});

test("a drop another listener removes before the roll ends is not announced", (t) => {
  const player = actor(t);
  const sent = [];
  t.mock.method(core.World, "sendMessage", (message) => sent.push(message));
  t.mock.method(Math, "random", () => 0);
  const drops = [];
  const monster = npc(35);
  PluginManager.emitCustomEvent("npc-drops:add", { player, npc: monster, npcId: 1, drops });
  assert.equal(drops.length, 1);
  drops.length = 0;
  PluginManager.emitCustomEvent("npc-drops:generated", { player, npc: monster, npcId: 1, drops, handled: false });
  assert.deepEqual(sent, []);
});

test("an NPC made without the plugin API still counts as a minigame's by the area it or its killer stands in", (t) => {
  const player = actor(t);
  t.mock.method(core.World, "sendMessage", () => {});
  t.mock.method(Math, "random", () => 0);
  const inArea = (pluginName) => ({ ...npc(500), getArea: () => ({ pluginName }) });
  assert.deepEqual(kill(player, inArea("PestControl")), [], "the NPC's area");
  assert.equal(kill(player, inArea("Zulrah")).length, 1, "a boss instance isn't a minigame");
  player.getArea = () => ({ pluginName: "NightmareZone" });
  assert.deepEqual(kill(player, npc(500)), [], "the killer's area");
});

test("a real hill giant kill puts a sigil on the ground for the killer and announces it", (t) => {
  const player = actor(t);
  const sent = [];
  t.mock.method(core.World, "sendMessage", (message) => sent.push(message));
  const giant = NPC.create(2098 /* Hill giant */, new core.Location(3117, 9857, 0));
  assert.equal(giant.getMaxHitpoints(), 35);
  t.mock.method(Math, "random", () => 0);
  PluginManager.emitNpcDeath({ killer: player, damagers: [player], lastDamager: player, npc: giant, npcId: giant.getId(), location: { x: 3117, y: 9857, z: 0 }, remains: null });
  const sigil = World.getItems().find((item) => DATA.sigils.some((entry) => entry.unattuned === item.getItem().getId()) && item.getOwner() === player.getUsername());
  t.after(() => sigil && require("../dist/game/entity/impl/grounditem/ItemOnGroundManager").ItemOnGroundManager.deregister(sigil));
  assert.ok(sigil, "the sigil is on the ground, the killer's");
  assert.equal(sent.length, 1);
});

test("the Sigil Shop buys nothing back: selling a sigil to it is refused and keeps the sigil", (t) => {
  const player = actor(t);
  assert.equal(new ShopDefinitionLoader().load(), true);
  ShopManager.initialize();
  assert.equal(ShopManager.open(player, 29), true);
  const sigil = DATA.sigils[0].unattuned;
  player.getInventory().add(new core.Item(sigil, 1), true);
  const slot = player.getInventory().getItems().findIndex((item) => item && item.getId() === sigil);
  ShopManager.handleItemContainerAction(player, { kind: "buy_sell", containerId: 3823, slot, amount: 1, itemId: sigil });
  assert.equal(player.getInventory().getAmount(sigil), 1, "the sigil is still held");
  assert.equal(player.getInventory().getAmount(core.ItemIdentifiers.COINS), 0);
});
