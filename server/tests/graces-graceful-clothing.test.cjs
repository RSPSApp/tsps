// Run after `yarn build`: node --test tests/graces-graceful-clothing.test.cjs
// Grace's Graceful Clothing on the cache's omnishop, with all plugins, the real cache and real widget packets.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const ROOT = path.resolve(__dirname, "..");
const GRACE = { x: 3050, y: 4961, z: 1 };
/** The cache's stock order: hood, top, legs, gloves, boots, cape, amylase pack. */
const ENTRY = { HOOD: 0, TOP: 1, LEGS: 2, GLOVES: 3, BOOTS: 4, CAPE: 5, AMYLASE: 6 };
const PIECES = [11850, 11854, 11856, 11858, 11860, 11852];
const MARK = 11849;
const COINS = 995;
let core, Grace;
let actorIndex = 700;

before(async () => {
  await CachePipeline.initialize(ROOT);
  PluginManager.loadFromDirectory(path.join(ROOT, "plugins"));
  core = PluginManager.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(GRACE.x, GRACE.y);
  Grace = require("../plugins/npcs/GracesGracefulClothing.plugin")._test;
});

function channel() {
  return {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
}

function shopper(t, inventory = []) {
  const transport = channel();
  const p = new Player(new PlayerSession(transport));
  p.setUsername("graceqa" + actorIndex);
  p.setIndex(actorIndex++);
  p.setRegistered(true);
  p.setLocation(new core.Location(GRACE.x - 1, GRACE.y, GRACE.z));
  p.needsPlacement = false;
  const messages = [];
  t.mock.method(p.getPacketSender(), "sendMessage", (text) => {
    messages.push(text);
    return p.getPacketSender();
  });
  for (const [id, amount] of inventory) p.getInventory().add(new core.Item(id, amount), false);
  const npc = core.NPC.create(core.NpcIdentifiers.GRACE, new core.Location(GRACE.x, GRACE.y, GRACE.z));
  const connection = new ClientConnection(transport);
  connection.player = p;
  const trade = () => PluginManager.emitNpcInteraction({
    player: p, npc, definition: npc.getDefinition(), option: "Trade", clickType: 3, handled: false,
  });
  async function click(name, slot, op) {
    const uid = core.CacheDefinitions.getComponentId(name);
    await connection.dispatch([{ type: "widget_action", widgetId: uid, groupId: uid >>> 16, childId: uid & 65535, slot, buttonNum: op }]);
    connection.processTurnPackets();
  }
  return {
    p, messages, trade,
    buy: (entry, op = 2) => click("omnishop_main:list", entry * 12, op),
    sell: (slot) => click("omnishop_side:items", slot, 2),
    shop: () => core.CacheDefinitions.getDbRowName(p.getAttribute("omnishop:shop")),
    amount: (id) => p.getInventory().getAmount(id),
    log: () => p.getAttribute("clog.items") ?? {},
    choice: () => p.getDialogueManager().getCurrent(),
  };
}

test("Trade opens the cache's marks shop while any piece is missing from the collection log", (t) => {
  const f = shopper(t);
  assert.equal(f.trade(), true);
  assert.equal(f.p.getInterfaceId(), 819, "omnishop_main");
  assert.equal(f.shop(), "rooftops_shop_data");
});

test("marks buy one piece each, log it, and pieces can't be sold back; amylase can", async (t) => {
  const f = shopper(t, [[MARK, 300]]);
  f.trade();
  await f.buy(ENTRY.HOOD, 5); // Buy 50: the cache sells one piece a purchase.
  assert.equal(f.amount(11850), 1);
  assert.equal(f.amount(MARK), 265, "35 marks");
  assert.equal(f.log()[11850], 1, "the hood is green-logged");
  await f.buy(ENTRY.AMYLASE);
  assert.equal(f.amount(12641), 1);
  assert.equal(f.amount(MARK), 255, "10 marks a pack");
  const hoodSlot = f.p.getInventory().getSlotForItemId(11850);
  await f.sell(hoodSlot);
  assert.equal(f.amount(11850), 1, "Grace keeps no graceful");
  assert.equal(f.amount(MARK), 255);
  await f.sell(f.p.getInventory().getSlotForItemId(12641));
  assert.equal(f.amount(12641), 0, `amylase sells: ${f.messages.join(" | ")}`);
  assert.equal(f.amount(MARK), 263, "at 80%");
});

test("with the whole outfit logged, Grace asks which shop; coins buy duplicates at the cache's prices", async (t) => {
  const f = shopper(t, [[COINS, 1_000_000]]);
  for (const id of PIECES) PluginManager.emitCustomEvent("collection-log:obtain", { player: f.p, itemId: id, amount: 1 });
  f.trade();
  assert.notEqual(f.p.getInterfaceId(), 819, "the choice comes first");
  const choice = f.choice();
  assert.deepEqual(choice.getOptions(), ["Buy Graceful with Marks.", "Buy Graceful with Coins."]);
  assert.equal(choice.getTitle(), "Select an option");
  assert.equal(f.p.getDialogueManager().handleResume((219 << 16) | 1, 2), true, "the second option");
  assert.equal(f.shop(), "rooftops_shop_data_coins");
  for (const [entry, price] of [[ENTRY.HOOD, 60_000], [ENTRY.TOP, 90_000], [ENTRY.LEGS, 100_000], [ENTRY.GLOVES, 50_000], [ENTRY.BOOTS, 65_000], [ENTRY.CAPE, 65_000]]) {
    const before = f.amount(COINS);
    await f.buy(entry);
    assert.equal(before - f.amount(COINS), price, `entry ${entry}`);
  }
  assert.equal(1_000_000 - f.amount(COINS), 430_000, "the full outfit");
  for (const id of PIECES) assert.equal(f.amount(id), 1);
});

test("five of six logged pieces is not enough: no choice, and a coin purchase is refused", async (t) => {
  const f = shopper(t, [[COINS, 100_000]]);
  for (const id of PIECES.slice(0, 5)) PluginManager.emitCustomEvent("collection-log:obtain", { player: f.p, itemId: id, amount: 1 });
  assert.equal(Grace.coinsUnlocked(f.p), false);
  f.trade();
  assert.equal(f.shop(), "rooftops_shop_data");
  const check = { player: f.p, shop: Grace.COINS_SHOP, stock: "rooftops_shop_data_graceful_hood_coins", cancel: false };
  Grace.canBuy(check);
  assert.equal(check.cancel, true);
});

test("the info panel shows the piece's examine", () => {
  const request = { shop: Grace.MARKS_SHOP, stock: "rooftops_shop_data_graceful_hood", description: "" };
  Grace.describe(request);
  assert.equal(request.description, "A sign of your grace.");
});

test("her transcript's \"Can I see what you're selling?\" opens the shop a tick later", (t) => {
  const f = shopper(t);
  const request = { player: f.p, action: "open_shop", target: "Grace's Graceful Clothing", handled: false };
  Grace.openFromDialogue(request);
  assert.equal(request.handled, true);
  for (let i = 0; i < 2; i++) core.TaskManager.process();
  assert.equal(f.shop(), "rooftops_shop_data");
});
