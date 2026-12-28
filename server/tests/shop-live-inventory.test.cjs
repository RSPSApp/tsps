// Run after `yarn build`: node --test tests/shop-live-inventory.test.cjs
//
// Shops opened under their live inventory (data/definitions/shop-inventories.json): the cache's
// shop scripts are given it, and script 5022 draws an inventory that enums 4824/5412 mark with no
// counts (infinite stock). Farming Supplies (the Fossil Island squirrels' shop, every item at
// stock inf on the Wiki) is farmer_supplies; every other shop keeps the shared 516.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { ShopDefinition } = require("../dist/game/definition/ShopDefinition");
const { ShopDefinitionLoader } = require("../dist/game/definition/loader/impl/ShopDefinitionLoader");
const { ShopManager } = require("../dist/game/model/container/shop/ShopManager");
const { Item } = require("../dist/game/model/Item");
const { decodeShopOpen } = require("./helpers/shop-open-packet.cjs");

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("../plugins/items/ItemDefinitionLoader.plugin").register({ log() {}, onPlayerLogin() {}, registerContentEndpoint() {} });
  assert.equal(new ShopDefinitionLoader().load(), true, "the server's shops");
  ShopManager.initialize();
});

/** Shops a plugin registers on first use, which shops.json does not list (tests/dt2-finale-bandit.test.cjs opens it). */
const PLUGIN_SHOPS = new Set([1950]); // the Mysterious Bandit's

const shopId = (name) => ShopDefinition.all().find((entry) => entry.getName() === name).getId();

/** Opens a shop for a real player, recording the client scripts run and the SHOP_OPEN packet. */
function open(name) {
  const p = new Player(null);
  p.setUsername(`shopinv${Math.floor(Math.random() * 1e6)}`);
  const scripts = [];
  const packets = [];
  const sender = new Proxy({}, {
    get: (_target, key) => (key === "sendInterfaceScript" ? (id, args) => (scripts.push([id, args]), sender)
      : key === "getVarbit" ? () => 1 : () => sender),
  });
  p.getPacketSender = () => sender;
  p.getSession = () => ({ sendClientPacket: (packet) => (packets.push(Buffer.from(packet)), true) });
  assert.equal(ShopManager.open(p, shopId(name)), true, `${name} opens`);
  const init = scripts.find(([id]) => id === 1074);
  const decoded = decodeShopOpen(packets.at(-1));
  return { player: p, packets, args: init[1], scriptInventory: init[1][0], packetInventory: decoded.inventoryId, stock: decoded.stock };
}

test("the cache marks farmer_supplies as infinite stock: its items draw with no counts", () => {
  const inventory = CacheDefinitions.getInventoryId("farmer_supplies");
  assert.equal(inventory, 894);
  assert.equal(CacheDefinitions.getEnumValues(4824).get(inventory), 1);
  assert.notEqual(CacheDefinitions.getEnumValues(4824).get(516), 1, "the shared 516 is not");
  assert.notEqual(CacheDefinitions.getEnumValues(5412).get(516), 1);
});

test("Farming Supplies opens under farmer_supplies: the shop scripts and the SHOP_OPEN packet name it", () => {
  const farming = open("Farming Supplies");
  assert.equal(farming.scriptInventory, 894);
  assert.equal(farming.packetInventory, 894);
  assert.equal(ShopManager.inventoryId(shopId("Farming Supplies")), 894);
});

test("a shop without a live inventory keeps the shared 516", () => {
  const general = open("Lumbridge General Store");
  assert.equal(general.scriptInventory, 516);
  assert.equal(general.packetInventory, 516);
});

test("recorded pub titles reach script 1074 without changing shop or inventory ids", () => {
  for (const [id, title, inventory] of [
    [1026, "The Auburn Pub", "pub_auburnvale"],
    [1415, "The Pandemonium", "pub_pandemonium_2"],
  ]) {
    assert.equal(shopId(title), id);
    const result = open(title);
    assert.equal(result.args[1], title, "the client border receives the recorded title");
    assert.equal(result.scriptInventory, CacheDefinitions.getInventoryId(inventory));
    assert.equal(result.packetInventory, result.scriptInventory);
  }
});

// The inns and Efaritay's Supplies (enum 5412's pub_* and 4824's efaritay_weapon_shop): each live
// inventory is an infinite-stock one (its size equals the shop's item count), and the shop opens under it.
test("every mapped live inventory is infinite stock and named on open", () => {
  const { inventories } = require("../data/definitions/shop-inventories.json");
  const shops = require("../data/definitions/shops.json");
  assert.ok(Object.keys(inventories).length >= 16);
  for (const [id, name] of Object.entries(inventories)) {
    const inventory = CacheDefinitions.getInventoryId(name);
    assert.ok([4824, 5412].some((e) => CacheDefinitions.getEnumValues(e).get(inventory) === 1), `${name} is infinite stock`);
    if (PLUGIN_SHOPS.has(Number(id))) continue;
    const shop = shops.find((entry) => entry.id === Number(id));
    assert.equal(ShopManager.inventoryId(shop.id), inventory, shop.name);
  }
  assert.equal(open("Deepfin Inn").scriptInventory, CacheDefinitions.getInventoryId("pub_deepfin"));
  assert.equal(open("The Pandemonium").packetInventory, CacheDefinitions.getInventoryId("pub_pandemonium_2"));
});

test("every live inventory in shop-inventories.json names a real shop and a cache inventory", () => {
  const { inventories } = require("../data/definitions/shop-inventories.json");
  for (const [id, name] of Object.entries(inventories)) {
    assert.ok(PLUGIN_SHOPS.has(Number(id)) || ShopDefinition.all().some((shop) => shop.getId() === Number(id)), `shop ${id}`);
    assert.notEqual(CacheDefinitions.getInventoryId(name), null, name);
  }
});

// shop_main_init's obj, int and boolean (highlighted item, extra "Buy N", "Buy 50"), as recorded:
// every call passes -1 and 0; Farming Supplies passes false (rsprox_transcripts/227/00127.txt),
// The Pandemonium false (229/00672.txt), every other shop true (e.g. 233 general stores, Oziach).
test("script 1074 gets obj -1 and int 0, and no Buy 50 only for an infinite-stock shop", () => {
  const farming = open("Farming Supplies");
  assert.deepEqual(farming.args.slice(2), [-1, 0, 0]);
  assert.equal(ShopManager.offersBuyFifty(shopId("Farming Supplies")), false);
  const general = open("Lumbridge General Store");
  assert.deepEqual(general.args.slice(2), [-1, 0, 1]);
  assert.equal(ShopManager.offersBuyFifty(shopId("Lumbridge General Store")), true);
});

test("the Buy-50 button leaves the quantity unchanged in a shop without it (script 2231)", () => {
  const farming = open("Farming Supplies");
  ShopManager.handleWidgetAction(farming.player, { groupId: 300, childId: 14, buttonNum: 1 });
  assert.equal(Number(farming.player.getAttribute("shop:quantity-mode") ?? 0), 0);
  ShopManager.handleWidgetAction(farming.player, { groupId: 300, childId: 12, buttonNum: 1 });
  assert.equal(farming.player.getAttribute("shop:quantity-mode"), 3, "Buy 10 still selects");
  const general = open("Lumbridge General Store");
  ShopManager.handleWidgetAction(general.player, { groupId: 300, childId: 14, buttonNum: 1 });
  assert.equal(general.player.getAttribute("shop:quantity-mode"), 4);
});

// Live sends an infinite-stock shop's items a fixed count that a purchase never lowers: Farming
// Supplies shows every item at 500 and buying a compost leaves it at 500 (rsprox 231/03030 t3339,
// a normal world); the pubs show 100 (232/03127 pub_auburnvale, 235/00910 pub_pandemonium_2).
test("an infinite-stock shop shows its fixed count, and buying never lowers it", () => {
  const farming = open("Farming Supplies");
  const { player, packets } = farming;
  const compost = 6032;
  const before = decodeShopOpen(packets.at(-1)).stock;
  assert.ok(before.length > 0);
  for (const entry of before) assert.equal(entry.quantity, 500, `item ${entry.itemId} shows 500`);
  const slot = before.find((entry) => entry.itemId === compost).slot;
  player.getInventory().add(new Item(995, 1000), true);
  ShopManager.handleWidgetAction(player, { groupId: 300, childId: 16, buttonNum: 2, slot: slot + 1, itemId: compost });
  assert.equal(player.getInventory().getAmount(compost), 1, "the compost was bought");
  const after = decodeShopOpen(packets.at(-1)).stock;
  assert.equal(after.find((entry) => entry.itemId === compost).quantity, 500, "still 500 after the purchase");
  assert.equal(open("Farming Supplies").stock.find((entry) => entry.itemId === compost).quantity, 500, "a new viewer sees 500");

  const examined = [];
  player.sendMessage = (message) => examined.push(message);
  ShopManager.handleWidgetAction(player, { groupId: 300, childId: 16, buttonNum: 10, slot: slot + 1, itemId: compost });
  assert.ok(examined.some((line) => /^Price of 500 x /.test(line)), `the examine price counts 500: ${examined.join(" | ")}`);

  const pub = open("The Auburn Pub");
  for (const entry of pub.stock) assert.equal(entry.quantity, 100, `pub item ${entry.itemId} shows 100`);
  const general = open("Lumbridge General Store");
  assert.ok(general.stock.every((entry) => entry.quantity < 500), "a shop with real stock keeps its own counts");
});

// The count is the inventory's, not the enum's: dt2_vault_shop is in enum 4824 with farmer_supplies,
// yet live shows the Mysterious Bandit's ring at 1, still 1 after a purchase (rsprox 232/03168
// t13638 and t13994, a normal world). His shop is a plugin's, so a listed shop is mapped to it here.
test("an infinite-stock inventory shows its own count: dt2_vault_shop shows 1, not enum 4824's 500", () => {
  const id = shopId("Bandit Bargains");
  ShopManager.inventoryId(id);
  ShopManager.liveInventories.set(id, "dt2_vault_shop");
  try {
    assert.equal(ShopManager.infiniteStockCount(id), 1);
    const vault = open("Bandit Bargains");
    assert.equal(vault.packetInventory, CacheDefinitions.getInventoryId("dt2_vault_shop"));
    assert.ok(vault.stock.length > 0);
    for (const entry of vault.stock) assert.equal(entry.quantity, 1, `item ${entry.itemId} shows 1`);
    const { itemId, slot } = vault.stock[0];
    vault.player.getInventory().add(new Item(995, 100000), true);
    ShopManager.handleWidgetAction(vault.player, { groupId: 300, childId: 16, buttonNum: 2, slot: slot + 1, itemId });
    assert.equal(vault.player.getInventory().getAmount(itemId), 1, "the item was bought");
    assert.equal(decodeShopOpen(vault.packets.at(-1)).stock.find((entry) => entry.itemId === itemId).quantity, 1, "still 1");
    assert.equal(ShopManager.getOpenShop(vault.player).stock.find((entry) => entry.itemId === itemId).amount, 1);
  } finally {
    ShopManager.liveInventories.delete(id);
  }
  assert.equal(ShopManager.infiniteStockCount(id), null, "unmapped, it has real stock again");
});

// The agent MCP `shop` tool lists getOpenShop's amounts: they are the counts the client is sent.
test("getOpenShop lists the count the client is sent", () => {
  const farming = open("Farming Supplies");
  const listed = ShopManager.getOpenShop(farming.player).stock;
  assert.deepEqual(listed.map((entry) => entry.amount), farming.stock.map((entry) => entry.quantity));
  assert.ok(listed.every((entry) => entry.amount === 500), "Farming Supplies lists 500");
  const pub = open("The Auburn Pub");
  assert.ok(ShopManager.getOpenShop(pub.player).stock.every((entry) => entry.amount === 100), "a pub lists 100");
  const general = open("Lumbridge General Store");
  assert.deepEqual(ShopManager.getOpenShop(general.player).stock.map((entry) => entry.amount), general.stock.map((entry) => entry.quantity));
});
