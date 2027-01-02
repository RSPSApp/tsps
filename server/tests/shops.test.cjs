// Run after `yarn build`: node --test tests/shops.test.cjs
const assert = require("node:assert/strict");
const { test } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { ItemDefinition } = require("../dist/game/definition/ItemDefinition");
const { ShopDefinition } = require("../dist/game/definition/ShopDefinition");
const { Item } = require("../dist/game/model/Item");
const { PlayerStatus } = require("../dist/game/model/PlayerStatus");
const { Inventory } = require("../dist/game/model/container/impl/Inventory");
const { ShopManager } = require("../dist/game/model/container/shop/ShopManager");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { PluginManager } = require("../dist/plugins/PluginManager");

const COINS = 995;
const BRONZE_AXE = 1351;
const STEEL_AXE = 1353;
const STEEL_AXE_NOTE = 1354;

// Item definitions normally come from the cache; stub the few this test uses.
const DEFINITIONS = {
  [COINS]: { name: "Coins", stackable: true, value: 1 },
  [BRONZE_AXE]: { name: "Bronze axe", value: 16 },
  [STEEL_AXE]: { name: "Steel axe", value: 200, note: STEEL_AXE_NOTE },
  [STEEL_AXE_NOTE]: { name: "Steel axe", stackable: true, value: 200, noteOf: STEEL_AXE },
};
ItemDefinition.forId = (id) => {
  const def = DEFINITIONS[id] ?? { name: "null", value: 0 };
  return {
    getId: () => id,
    getName: () => def.name,
    getExamine: () => "",
    isStackable: () => def.stackable === true,
    isNoted: () => def.noteOf != null,
    unNote: () => def.noteOf ?? id,
    getNoteId: () => def.note ?? -1,
    getValue: () => def.value,
    isTradeable: () => true,
    isSellable: () => true,
  };
};

const AXE_SHOP = 900;
const GENERAL_STORE = 901;

function loadShops(steelStock = 1) {
  ShopDefinition.replace([
    new ShopDefinition(AXE_SHOP, "Bob's Brilliant Axes", "COINS", [
      { id: BRONZE_AXE, amount: 2, restockTicks: null, price: null },
      { id: STEEL_AXE, amount: steelStock, restockTicks: null, price: null },
    ], 100, 100, 100, "test"),
    new ShopDefinition(GENERAL_STORE, "Lumbridge General Store", "COINS", [
      { id: BRONZE_AXE, amount: 3, restockTicks: null, price: null },
    ], 1, 1, 1, "test"),
  ]);
  ShopManager.initialize();
}

function createPlayer() {
  // Every packet-sender call is a chainable no-op; varbits are recorded.
  const varbits = new Map();
  const sender = new Proxy({}, {
    get: (_target, key) => key === "sendVarbit"
      ? (id, value) => { varbits.set(id, value); return sender; }
      : () => sender,
  });
  const messages = [];
  const attributes = new Map();
  let status = PlayerStatus.NONE;
  let interfaceId = -1;
  const player = {
    messages,
    varbits,
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getUsername: () => "alice",
    sendMessage: (message) => messages.push(message),
    getPacketSender: () => sender,
    getSession: () => ({ sendClientPacket: () => true }),
    getStatus: () => status,
    setStatus: (next) => { status = next; },
    getInterfaceId: () => interfaceId,
    setInterfaceId: (next) => { interfaceId = next; },
    isPlayerBot: () => false,
  };
  player.inventory = new Inventory(player);
  player.inventory.resetItems();
  player.getInventory = () => player.inventory;
  return player;
}

function openShop(coins = 10000, shopId = AXE_SHOP) {
  loadShops();
  const player = createPlayer();
  if (coins > 0) player.getInventory().add(new Item(COINS, coins), false);
  ShopManager.open(player, shopId);
  return player;
}

function buy(player, displaySlot, itemId, option = "Buy 1") {
  ShopManager.handleWidgetAction(player, {
    groupId: ShopManager.MAIN_INTERFACE_ID, childId: 16, buttonNum: 0, option, slot: displaySlot + 1, itemId,
  });
}

test("a specialist shop sells its last item", () => {
  const player = openShop();

  buy(player, 1, STEEL_AXE);

  assert.equal(player.getInventory().getAmount(STEEL_AXE), 1);
});

function stockOf(shopId = AXE_SHOP) {
  const shop = ShopManager.shopsById.get(shopId);
  return ShopManager.displayEntries(shop).map(({ itemId, amount }) => [itemId, amount]);
}

test("a sold-out item keeps its slot with 0 stock", () => {
  const player = openShop();

  buy(player, 0, BRONZE_AXE, "Buy 5");

  assert.equal(player.getInventory().getAmount(BRONZE_AXE), 2);
  assert.deepEqual(stockOf(), [[BRONZE_AXE, 0], [STEEL_AXE, 1]]);
  buy(player, 1, STEEL_AXE);
  assert.equal(player.getInventory().getAmount(STEEL_AXE), 1);
});

test("a click whose item no longer matches the slot buys nothing", () => {
  const player = openShop();

  buy(player, 1, BRONZE_AXE);

  assert.equal(player.getInventory().getAmount(BRONZE_AXE), 0);
  assert.equal(player.getInventory().getAmount(STEEL_AXE), 0);
});

test("shop:purchase reports only paid, delivered quantities", (t) => {
  const purchases = [];
  t.mock.method(PluginManager, "emitCustomEvent", (name, event) => {
    if (name === "shop:purchase") purchases.push(event);
  });
  const player = openShop();
  buy(player, 0, BRONZE_AXE, "Buy 5");
  assert.deepEqual(purchases, [{ player, shopId: AXE_SHOP, shopName: "Bob's Brilliant Axes", currency: "COINS", itemId: BRONZE_AXE, amount: 2, originalStock: true }]);
  buy(player, 0, BRONZE_AXE);
  buy(player, 1, BRONZE_AXE);
  assert.equal(purchases.length, 1, "sold-out and stale requests do not report a purchase");
  const broke = openShop(0);
  buy(broke, 0, BRONZE_AXE);
  assert.equal(purchases.length, 1, "an unaffordable purchase does not report acquisition");
});

function sell(player, slot, option = "Sell 1") {
  ShopManager.handleWidgetAction(player, {
    groupId: ShopManager.SIDE_INTERFACE_ID, childId: 0, buttonNum: 0, option, slot,
  });
}

test("Sell N sells unstackable items from every slot, skipping ones that can't be sold", () => {
  const player = openShop(0);
  player.getInventory().add(new Item(STEEL_AXE, 1), false);
  player.getInventory().add(new Item(STEEL_AXE, 1, { [Item.UNTRADEABLE_META]: true }), false);
  player.getInventory().add(new Item(STEEL_AXE, 1), false);

  sell(player, 2, "Sell 5");

  assert.equal(player.getInventory().getAmount(STEEL_AXE), 1);
  assert.equal(player.getInventory().getItems()[1].isUntradeable(), true);
  assert.deepEqual(stockOf(), [[BRONZE_AXE, 2], [STEEL_AXE, 3]]);
});

test("notes sell as the item they stand for", () => {
  const player = openShop(0);
  player.getInventory().add(new Item(STEEL_AXE_NOTE, 3), false);

  sell(player, 0, "Sell 5");

  assert.equal(player.getInventory().getAmount(STEEL_AXE_NOTE), 0);
  assert.equal(player.getInventory().getAmount(COINS), 3 * Math.floor(200 * 0.85));
  assert.deepEqual(stockOf(), [[BRONZE_AXE, 2], [STEEL_AXE, 4]]);
});

test("invalid shop:sell-price responses preserve the default refund", (t) => {
  let override;
  t.mock.method(PluginManager, "emitCustomEvent", (name, request) => {
    if (name === "shop:sell-price") request.price = override;
  });
  for (const price of [NaN, Infinity, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    override = price;
    const player = openShop(0);
    player.getInventory().add(new Item(STEEL_AXE, 1), false);
    sell(player, 0);
    assert.equal(player.getInventory().getAmount(COINS), Math.floor(200 * 0.85));
  }
});

test("a sale whose payment wouldn't fit is refused, unless selling frees the slot", () => {
  const player = openShop(0);
  player.getInventory().add(new Item(STEEL_AXE_NOTE, 5), false);
  for (let slot = 1; slot < 28; slot++) player.getInventory().add(new Item(20000 + slot, 1), false);

  sell(player, 0, "Sell 1");
  assert.equal(player.getInventory().getAmount(STEEL_AXE_NOTE), 5);
  assert.ok(player.messages.includes("You don't have enough inventory space."));

  sell(player, 0, "Sell 5");
  assert.equal(player.getInventory().getAmount(STEEL_AXE_NOTE), 0);
  assert.equal(player.getInventory().getAmount(COINS), 5 * Math.floor(200 * 0.85));
});

test("a specialist shop buys an item it lists at 0 stock, which then depletes back to 0", () => {
  loadShops(0);
  const player = createPlayer();
  ShopManager.open(player, AXE_SHOP);
  assert.deepEqual(stockOf(), [[BRONZE_AXE, 2], [STEEL_AXE, 0]]);
  for (let tick = 0; tick < 200; tick++) ShopManager.restockAll();
  assert.deepEqual(stockOf(), [[BRONZE_AXE, 2], [STEEL_AXE, 0]], "no restock above a base of 0");

  player.getInventory().add(new Item(STEEL_AXE, 1), false);
  sell(player, 0);
  assert.equal(player.getInventory().getAmount(COINS), Math.floor(200 * 0.85));
  assert.deepEqual(stockOf(), [[BRONZE_AXE, 2], [STEEL_AXE, 1]]);

  for (let tick = 0; tick < 100; tick++) ShopManager.restockAll();
  assert.deepEqual(stockOf(), [[BRONZE_AXE, 2], [STEEL_AXE, 0]], "keeps its slot once depleted");
});

test("every general store buys items it doesn't stock and restocks its own", () => {
  const player = openShop(10000, GENERAL_STORE);
  player.getInventory().add(new Item(STEEL_AXE, 1), false);

  sell(player, 1);
  buy(player, 0, BRONZE_AXE, "Buy 5");
  assert.deepEqual(stockOf(GENERAL_STORE), [[BRONZE_AXE, 0], [STEEL_AXE, 1]]);

  for (let tick = 0; tick < 3; tick++) ShopManager.restockAll();
  assert.equal(stockOf(GENERAL_STORE)[0][1], 3);
});

test("shop:keep-stock asked with selling on a sale: kept, the item is paid for and not added", (t) => {
  const asked = [];
  let keep = true;
  t.mock.method(PluginManager, "emitCustomEvent", (name, request) => {
    if (name !== "shop:keep-stock") return;
    asked.push({ ...request, player: undefined });
    request.keep = keep;
  });
  const player = openShop(0, GENERAL_STORE);
  player.getInventory().add(new Item(STEEL_AXE_NOTE, 3), false);
  sell(player, 0, "Sell 1");
  assert.deepEqual(asked, [{ player: undefined, shopId: GENERAL_STORE, itemId: STEEL_AXE, amount: 1, keep: false, selling: true }]);
  assert.equal(player.getInventory().getAmount(COINS), Math.floor(200 * 0.85), "paid");
  assert.deepEqual(stockOf(GENERAL_STORE), [[BRONZE_AXE, 3]], "nothing added");
  keep = false;
  sell(player, 0, "Sell 1");
  assert.deepEqual(stockOf(GENERAL_STORE), [[BRONZE_AXE, 3], [STEEL_AXE, 1]], "not kept: added as before");
});

test("the quantity buttons set what an item's left-click buys, and the choice is saved", () => {
  const player = openShop();
  const clickButton = (childId) => ShopManager.handleWidgetAction(player, {
    groupId: ShopManager.MAIN_INTERFACE_ID, childId, buttonNum: 1, option: undefined,
  });

  clickButton(10); // Buy-5
  assert.equal(player.varbits.get(6348), 2);
  assert.equal(player.getAttribute("shop:quantity-mode"), 2);
  assert.ok(PlayerSave.persistentAttributeKeys.has("shop:quantity-mode"));

  ShopManager.handleWidgetAction(player, {
    groupId: ShopManager.MAIN_INTERFACE_ID, childId: 16, buttonNum: 1, slot: 1, itemId: BRONZE_AXE,
  });
  assert.equal(player.getInventory().getAmount(BRONZE_AXE), 2, "buys up to 5, capped at the 2 in stock");
});

test("the sell inventory is a side modal, so the shop never replaces the inventory tab", () => {
  // rsprox 235/03438 t79: 300 on the main modal and 301 on the side modal (164:71, which is
  // 161:74), both type 0. Closing the shop closes both; the inventory tab is never touched.
  const { PacketSender } = require("../dist/net/packet/PacketSender");
  const MAIN_MODAL = (161 << 16) | 16, SIDE_MODAL = (161 << 16) | 74, INVENTORY_TAB = (161 << 16) | 79;
  loadShops();
  const player = createPlayer();
  player.getFrameUpdater = () => ({ clear() {}, clearGroup() {} });
  const sender = new PacketSender(player);
  sender.sendVarbit = () => sender; // varbits need the cache, which this file doesn't load
  player.getPacketSender = () => sender;
  sender.sendSubInterface(INVENTORY_TAB, 149, 1); // as login mounts it
  const mounts = () => [MAIN_MODAL, SIDE_MODAL, INVENTORY_TAB].map((target) => sender.getSubInterfaceAt(target)?.groupId);
  const open = [ShopManager.MAIN_INTERFACE_ID, ShopManager.SIDE_INTERFACE_ID, 149];

  ShopManager.open(player, AXE_SHOP);
  assert.deepEqual(sender.getSubInterfaceAt(SIDE_MODAL), { targetUid: SIDE_MODAL, groupId: ShopManager.SIDE_INTERFACE_ID, type: 0 });
  assert.deepEqual(mounts(), open);
  // A quantity button reopens the shop to rebuild each item's left-click: the same places.
  ShopManager.handleWidgetAction(player, { groupId: ShopManager.MAIN_INTERFACE_ID, childId: 10, buttonNum: 1, option: undefined });
  assert.deepEqual(mounts(), open);
  sender.sendInterfaceRemoval();
  assert.deepEqual(mounts(), [undefined, undefined, 149]);
});

test("a currency with a unit uses OSRS's wording: costs, buy-back and too few", () => {
  const STICKS = 6306;
  DEFINITIONS[STICKS] = { name: "Trading sticks", stackable: true, value: 1 };
  ShopManager.registerItemCurrency(STICKS, { name: "Trading sticks", unit: "trade sticks" });
  ShopDefinition.replace([
    new ShopDefinition(902, "Stick shop", "TRADING STICKS", [
      { id: STEEL_AXE, amount: 5, restockTicks: null, price: null },
    ], 100, 100, 100, "test"),
  ]);
  ShopManager.initialize();
  const player = createPlayer();
  player.getInventory().add(new Item(STICKS, 100), false);
  player.getInventory().add(new Item(STEEL_AXE, 1), false);
  ShopManager.open(player, 902);
  ShopManager.handleItemContainerAction(player, { kind: "value", containerId: ShopManager.ITEMS_INTERFACE_ID, slot: 0, itemId: STEEL_AXE, amount: 0 });
  ShopManager.handleItemContainerAction(player, { kind: "value", containerId: ShopManager.INVENTORY_INTERFACE_ID, slot: 1, itemId: STEEL_AXE, amount: 0 });
  buy(player, 0, STEEL_AXE);
  assert.deepEqual(player.messages, [
    "Steel axe: currently costs 200 trade sticks.",
    "Steel axe: shop will buy for 170 trade sticks.",
    "You don't have enough trade sticks.",
  ]);
});


// rsprox 712: "Merfolk trident: currently costs 400 mermaid tears." The tear shop names its
// currency in the unit, not as "400 x Mermaid's tear."
test("mermaid tears use OSRS's wording: costs and too few", (t) => {
  const Shopkeepers = require("../plugins/npcs/Shopkeepers.plugin");
  mockShopFiles(t, [], []);
  const TEARS = 21656;
  DEFINITIONS[TEARS] = { name: "Mermaid's tear", stackable: true, value: 1 };
  Shopkeepers.register({
    core: { ShopManager: { open: () => true }, NpcDefinition: { forId: () => ({ getActions: () => [] }) } },
    registerItemShopCurrency: (id, options) => ShopManager.registerItemCurrency(id, options),
    registerShopCurrency: () => {},
    persistAttribute: () => {},
    registerNpcInteraction: () => {},
    onAnyNpcInteraction: () => {},
    emitCustomEvent: () => {},
  });
  ShopDefinition.replace([
    new ShopDefinition(906, "Tear shop", "MERMAID'S TEAR", [
      { id: STEEL_AXE, amount: 5, restockTicks: null, price: null },
    ], 100, 100, 100, "test"),
  ]);
  ShopManager.initialize();
  const player = createPlayer();
  ShopManager.open(player, 906);
  ShopManager.handleItemContainerAction(player, { kind: "value", containerId: ShopManager.ITEMS_INTERFACE_ID, slot: 0, itemId: STEEL_AXE, amount: 0 });
  buy(player, 0, STEEL_AXE);
  assert.deepEqual(player.messages, [
    "Steel axe: currently costs 200 mermaid tears.",
    "You don't have enough mermaid tears.",
  ]);
});

// rsprox 233/03239 ticks 3410-3420: Belona's Mining Guild Mineral Exchange prices in unidentified
// minerals ("Mining gloves: currently costs 40 unidentified minerals."), not "40 x Unidentified minerals."
test("unidentified minerals use OSRS's wording: costs, too few, and a purchase spends them", (t) => {
  const Shopkeepers = require("../plugins/npcs/Shopkeepers.plugin");
  mockShopFiles(t, [], []);
  const MINERALS = 21341;
  const GLOVES = 21343;
  DEFINITIONS[MINERALS] = { name: "Unidentified minerals", stackable: true, value: 1 };
  DEFINITIONS[GLOVES] = { name: "Mining gloves", value: 75 };
  Shopkeepers.register({
    core: { ShopManager: { open: () => true }, NpcDefinition: { forId: () => ({ getActions: () => [] }) } },
    registerItemShopCurrency: (id, options) => ShopManager.registerItemCurrency(id, options),
    registerShopCurrency: () => {},
    persistAttribute: () => {},
    registerNpcInteraction: () => {},
    onAnyNpcInteraction: () => {},
    emitCustomEvent: () => {},
  });
  ShopDefinition.replace([
    new ShopDefinition(907, "Mining Guild Mineral Exchange", "UNIDENTIFIED MINERALS", [
      { id: GLOVES, amount: 5, restockTicks: null, price: 40 },
    ], 100, 100, 100, "test"),
  ]);
  ShopManager.initialize();
  const player = createPlayer();
  ShopManager.open(player, 907);
  ShopManager.handleItemContainerAction(player, { kind: "value", containerId: ShopManager.ITEMS_INTERFACE_ID, slot: 0, itemId: GLOVES, amount: 0 });
  buy(player, 0, GLOVES);
  assert.deepEqual(player.messages, [
    "Mining gloves: currently costs 40 unidentified minerals.",
    "You don't have enough unidentified minerals.",
  ]);
  player.getInventory().add(new Item(MINERALS, 40), false);
  buy(player, 0, GLOVES);
  assert.equal(player.getInventory().getAmount(GLOVES), 1, "the gloves are bought");
  assert.equal(player.getInventory().getAmount(MINERALS), 0, "40 unidentified minerals are spent");
});

// rsprox: "Blood rune: currently costs 400 coins.", "Empty plant pot: currently costs 1 coin.", "Steel axe: shop will
// buy for 80 coins.", "You don't have enough coins." (186 recordings).
test("coins use the same wording: N coins, 1 coin, and too few", () => {
  const POT = 5350;
  DEFINITIONS[POT] = { name: "Empty plant pot", value: 1 };
  ShopDefinition.replace([
    new ShopDefinition(903, "Coin shop", "COINS", [
      { id: STEEL_AXE, amount: 5, restockTicks: null, price: null },
      { id: POT, amount: 5, restockTicks: null, price: null },
    ], 100, 100, 100, "test"),
  ]);
  ShopManager.initialize();
  const player = createPlayer();
  player.getInventory().add(new Item(STEEL_AXE, 1), false);
  ShopManager.open(player, 903);
  ShopManager.handleItemContainerAction(player, { kind: "value", containerId: ShopManager.ITEMS_INTERFACE_ID, slot: 0, itemId: STEEL_AXE, amount: 0 });
  ShopManager.handleItemContainerAction(player, { kind: "value", containerId: ShopManager.ITEMS_INTERFACE_ID, slot: 1, itemId: POT, amount: 0 });
  ShopManager.handleItemContainerAction(player, { kind: "value", containerId: ShopManager.INVENTORY_INTERFACE_ID, slot: 0, itemId: STEEL_AXE, amount: 0 });
  buy(player, 0, STEEL_AXE);
  assert.deepEqual(player.messages, [
    "Steel axe: currently costs 200 coins.",
    "Empty plant pot: currently costs 1 coin.",
    "Steel axe: shop will buy for 170 coins.",
    "You don't have enough coins.",
  ]);
});

// A shop that buys nothing: "You cannot sell to this shop." on Value and Sell (rsprox 234/03299 Mairin's Market,
// 227/01840 Temple Supplies). One that buys some things: "You can't sell this item to this shop." (cache script9714).
test("sell refusals: a shop that buys nothing, and an item a buying shop doesn't take", () => {
  const TEARS = 21656;
  DEFINITIONS[TEARS] = { name: "Mermaid's tear", stackable: true, value: 1 };
  ShopManager.registerItemCurrency(TEARS, { name: "Mermaid's tear" });
  ShopDefinition.replace([
    new ShopDefinition(904, "Tear shop", "MERMAID'S TEAR", [{ id: STEEL_AXE, amount: 5, restockTicks: null, price: null }], 100, 100, 100, "test"),
    new ShopDefinition(905, "Axe shop", "COINS", [{ id: STEEL_AXE, amount: 5, restockTicks: null, price: null }], 100, 100, 100, "test"),
  ]);
  ShopManager.initialize();
  const tears = createPlayer();
  tears.getInventory().add(new Item(STEEL_AXE, 1), false);
  ShopManager.open(tears, 904);
  ShopManager.handleItemContainerAction(tears, { kind: "value", containerId: ShopManager.INVENTORY_INTERFACE_ID, slot: 0, itemId: STEEL_AXE, amount: 0 });
  sell(tears, 0);
  assert.deepEqual(tears.messages, ["You cannot sell to this shop.", "You cannot sell to this shop."]);
  assert.equal(tears.getInventory().getAmount(STEEL_AXE), 1);

  const axes = createPlayer();
  axes.getInventory().add(new Item(BRONZE_AXE, 1), false);
  ShopManager.open(axes, 905);
  ShopManager.handleItemContainerAction(axes, { kind: "value", containerId: ShopManager.INVENTORY_INTERFACE_ID, slot: 0, itemId: BRONZE_AXE, amount: 0 });
  sell(axes, 0);
  assert.deepEqual(axes.messages, ["You can't sell this item to this shop.", "You can't sell this item to this shop."]);
});

function fallbackActions(labels) {
  let actions;
  const opened = [];
  const api = {
    core: {
      ShopManager: { open: (_player, shopId) => { opened.push(shopId); return true; } },
      NpcDefinition: { forId: (npcId) => ({ getActions: () => labels[npcId] ?? [] }) },
    },
    registerItemShopCurrency() {}, registerShopCurrency() {}, persistAttribute() {}, registerNpcInteraction() {},
    onAnyNpcInteraction: (next) => { actions = next; },
    onNpcInteraction: () => { throw new Error("default shop bindings must not use pre-named hooks"); },
    emitCustomEvent() {},
  };
  return { api, opened, actions: () => actions };
}

test("Trade on an NPC with shop versions opens the version the player's progress unlocks", () => {
  const Shopkeepers = require("../plugins/npcs/Shopkeepers.plugin");
  const shops = require("../data/definitions/shops.json");
  const nameOf = (id) => shops.find((shop) => shop.id === id).name;
  const labels = {
    3837: [null, null, "Trade"],
    5250: [null, null, "Trade"],
    822: [null, null, "Trade"],
    4280: ["Talk-to", null, "Trade"],
  };
  const { api, opened, actions } = fallbackActions(labels);
  let picked = null;
  api.emitCustomEvent = (name, request) => { if (name === "npc-dialogue:shop") request.shop = picked; };
  Shopkeepers.register(api);
  assert.ok([...Shopkeepers.sharedTraders().get("3837:3")].length >= 2, "Baba Yaga's Trade is shared by two versions");
  const trade = (npcId, clickType = 3) => {
    const label = labels[npcId]?.[clickType - 1];
    const handler = label && actions()?.[label];
    if (!handler) return false;
    const event = { player: {}, npcId, clickType, handled: false };
    handler(event);
    return event.handled;
  };

  picked = "Baba Yaga's Magic Shop. (After Lunar Diplomacy)";
  assert.equal(trade(3837), true);
  assert.equal(nameOf(opened.pop()), picked);
  picked = null;
  assert.equal(trade(5250), true, "no version applies: Daga's Default shop");
  assert.equal(nameOf(opened.pop()), "Daga's Scimitar Smithy (Default)");
  assert.equal(trade(3837), false, "no version and no Default: Baba Yaga stays shut");
  assert.equal(trade(822), true, "an NPC with one shop uses the ordinary fallback");
  assert.equal(nameOf(opened.pop()), "Oziach (shop)");
  assert.equal(opened.length, 0);

  assert.equal(trade(4280), true, "Ned's Trade opens his default rope shop");
  assert.equal(nameOf(opened.pop()), "Ned's Handmade Rope (100% Wool) (Default)");
  picked = "Ned's Handmade Rope (100% Wool) (Fremennik Isles)";
  assert.equal(trade(4280), true);
  assert.equal(nameOf(opened.pop()), picked);
  assert.equal(trade(4280, 1), false, "Ned's Talk-to still belongs to his dialogue");
});

test("a custom shop's npcInteractions bind its NPC, over shops.json on the same option", (t) => {
  const fs = require("node:fs");
  const { shopkeepers } = require("../plugins/npcs/Shopkeepers.plugin");
  const trader = (id, npcId, optionSlot) => ({ id, npcInteractions: [{ npcIds: [npcId], optionSlot }] });
  const files = {
    "shops.json": [trader(100, 1, 3), trader(101, 2, 3), trader(102, 2, 3), trader(103, 3, 3)],
    "custom-shops.json": [trader(7, 3, 3), trader(8, 4, 1), trader(9, 5, 9), { id: 10, originalStock: [] }],
  };
  const readFileSync = fs.readFileSync;
  t.mock.method(fs, "readFileSync", (file, ...args) => {
    const name = Object.keys(files).find((candidate) => require("node:path").basename(String(file)) === candidate);
    return name ? JSON.stringify(files[name]) : readFileSync(file, ...args);
  });
  assert.deepEqual([...shopkeepers()], [["1:3", 100], ["2:3", null], ["3:3", 7], ["4:1", 8]],
    "shops.json keeps its bindings and ambiguity; custom shops add theirs; an out-of-range slot is ignored");
});

function mockShopFiles(t, defaults, custom = []) {
  const fs = require("node:fs");
  const path = require("node:path");
  const readFileSync = fs.readFileSync;
  t.mock.method(fs, "readFileSync", (file, ...args) => {
    const name = path.basename(String(file));
    if (name === "shops.json") return JSON.stringify(defaults);
    if (name === "custom-shops.json") return JSON.stringify(custom);
    return readFileSync(file, ...args);
  });
}

function trader(id, npcId, optionSlot, name = `Shop ${id}`) {
  return { id, name, npcInteractions: [{ npcIds: [npcId], optionSlot }] };
}

test("generated defaults are a post-name fallback behind custom hard bindings", (t) => {
  const Shopkeepers = require("../plugins/npcs/Shopkeepers.plugin");
  mockShopFiles(t, [
    trader(100, 1, 3),
    trader(101, 2, 4, "Version (Default)"),
    trader(102, 2, 4, "Version (Other)"),
    trader(103, 3, 2, "Customized (Default)"),
    trader(104, 4, 5),
    trader(105, 7, 3, "No Default A"),
    trader(106, 7, 3, "No Default B"),
  ], [trader(103, 3, 2, "Custom shop"), trader(8, 5, 1, "Other custom shop")]);
  const labels = {
    1: [null, null, "Trade"],
    2: [null, null, null, "Trade"],
    3: [null, "Buy"],
    4: [null, null, null, null, "Trade-Co-op"],
    7: [null, null, "Trade"],
    99: [null, null, "Trade"],
  };
  const hard = [];
  const opened = [];
  let actions;
  let picked = null;
  Shopkeepers.register({
    core: {
      ShopManager: { open: (_player, shopId) => { opened.push(shopId); return true; } },
      NpcDefinition: { forId: (npcId) => ({ getActions: () => labels[npcId] ?? [] }) },
    },
    registerItemShopCurrency() {}, registerShopCurrency() {}, persistAttribute() {},
    registerNpcInteraction: (npcId, definition) => hard.push([npcId, definition]),
    onAnyNpcInteraction: (next) => { actions = next; },
    onNpcInteraction: () => { throw new Error("defaults must not use pre-named hooks"); },
    emitCustomEvent: (name, request) => { if (name === "npc-dialogue:shop") request.shop = picked; },
  });
  const fire = (npcId, clickType) => {
    const label = labels[npcId]?.[clickType - 1];
    const handler = label && actions?.[label];
    if (!handler) return { handled: false, result: false };
    const event = { player: {}, npcId, clickType, handled: false };
    const result = handler(event);
    return { handled: event.handled, result };
  };

  assert.deepEqual(hard, [
    [3, { secondClick: { shopId: 103 } }],
    [5, { firstClick: { shopId: 8 } }],
  ], "only custom shops keep hard definitions, and they override the generated option");
  assert.equal(actions.Buy, undefined, "a custom option is not also a generated fallback");
  assert.equal(fire(1, 3).handled, true, "an ordinary generated shop still opens");
  assert.deepEqual(opened.splice(0), [100]);
  assert.equal(fire(4, 5).handled, true, "the fallback uses the cache's non-Trade label");
  assert.deepEqual(opened.splice(0), [104]);
  assert.equal(fire(2, 4).handled, true, "a shared option opens its Default version");
  assert.deepEqual(opened.splice(0), [101]);
  picked = "Version (Other)";
  assert.equal(fire(2, 4).handled, true);
  assert.deepEqual(opened.splice(0), [102]);
  picked = null;
  assert.deepEqual(fire(7, 3), { handled: false, result: false }, "no chosen version stays unhandled");
  assert.deepEqual(fire(99, 3), { handled: false, result: false }, "an unbound NPC returns false explicitly");
  assert.deepEqual(opened, []);
});

test("native named owners beat the post-name fallback in either registration order", (t) => {
  const { NpcDefinition } = require("../dist/game/definition/NpcDefinition");
  const Shopkeepers = require("../plugins/npcs/Shopkeepers.plugin");
  mockShopFiles(t, [trader(200, 9101, 3), trader(201, 9102, 3), trader(202, 9103, 3),
    trader(203, 9104, 3, "Shared (Default)"), trader(204, 9104, 3, "Shared (Unlocked)")]);
  const labels = {
    9101: [null, null, "Trade"],
    9102: [null, null, "Trade"],
    9103: [null, null, "Trade"],
    9104: [null, null, "Trade"],
    9105: [null, null, "Trade"],
  };
  t.mock.method(NpcDefinition, "forId", (npcId) => ({ getActions: () => labels[npcId] ?? [] }));
  const opened = [];
  const native = [];
  const hooks = PluginManager.npcInteractionHooks.length;
  const fallbackHooks = PluginManager.npcAnyInteractionHooks.length;
  t.after(() => {
    PluginManager.npcInteractionHooks.length = hooks;
    PluginManager.npcAnyInteractionHooks.length = fallbackHooks;
  });
  t.mock.method(ShopManager, "open", (_player, shopId) => { opened.push(shopId); return true; });

  PluginManager.createApi("NativeOwnerBefore").onNpcInteraction("Owner Before", {
    Trade: (event) => { native.push("before"); event.handled = true; },
  });
  Shopkeepers.register(PluginManager.createApi("ShopkeepersFallbackDispatch"));
  PluginManager.createApi("NativeOwnerAfter").onNpcInteraction("Owner After", {
    Trade: (event) => { native.push("after"); event.handled = true; },
  });
  PluginManager.createApi("LaterGenericOwner").onAnyNpcInteraction({
    Trade: (event) => {
      if (event.npcId !== 9105) return false;
      native.push("generic");
    },
  });

  const dispatch = (npcId, name) => {
    const definition = { getName: () => name, getActions: () => labels[npcId] };
    const npc = { getCurrentDefinition: () => definition };
    return PluginManager.emitNpcInteraction({ player: {}, npc, definition, npcId, clickType: 3, handled: false });
  };

  assert.equal(dispatch(9101, "Owner Before"), true);
  assert.deepEqual(native, ["before"], "an owner registered before Shopkeepers still wins");
  assert.equal(dispatch(9102, "Owner After"), true);
  assert.deepEqual(native, ["before", "after"], "an owner registered after Shopkeepers wins too");
  assert.equal(dispatch(9104, "Owner Before"), true);
  assert.equal(dispatch(9104, "Owner After"), true);
  assert.deepEqual(native, ["before", "after", "before", "after"], "shared versions also yield to named owners in either order");
  assert.deepEqual(opened, []);
  assert.equal(dispatch(9103, "Ordinary Shopkeeper"), true);
  assert.deepEqual(opened, [202], "an unowned generated shop still opens through the fallback");
  assert.equal(dispatch(9104, "Ordinary Shopkeeper"), true);
  assert.deepEqual(opened, [202, 203], "an unowned shared shop retains its Default version");
  assert.equal(dispatch(9105, "Other Trade NPC"), true);
  assert.equal(native.at(-1), "generic", "an unbound Trade remains available to later generic owners");
});

test("custom shop definitions loaded by the production loader take precedence", (t) => {
  const Shopkeepers = require("../plugins/npcs/Shopkeepers.plugin");
  mockShopFiles(t, [trader(300, 20, 3)], [trader(400, 20, 3, "Custom shop")]);
  const opened = [];
  t.mock.method(ShopManager, "open", (_player, shopId) => { opened.push(shopId); return true; });
  const { NpcInteractionDefinition } = require("../dist/game/definition/NpcInteractionDefinition");
  const { NpcInteractionDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcInteractionDefinitionLoader");
  const { NpcInteractionManager } = require("../dist/game/entity/impl/npc/NpcInteractionManager");
  const previous = NpcInteractionDefinition.all();
  t.mock.method(console, "debug", () => {});
  try {
    Shopkeepers.register(PluginManager.createApi("ShopkeepersCustomBindingTest"));
    new NpcInteractionDefinitionLoader().load();
    const definition = NpcInteractionDefinition.forNpcId(20);
    assert.equal(definition.getThirdClick().args.shopId, 400, "the custom shop is the hard definition");
    assert.equal(NpcInteractionManager.handle({}, { getContentId: () => 20 }, 0, 3), true);
    assert.deepEqual(opened, [400]);
  } finally {
    NpcInteractionDefinition.replace(previous);
  }
});

const CustomShops = require("../plugins/interface/CustomShops.entry");
const CUSTOM_GROUP = 30009;
const NOTED_TOGGLE_UID = (CUSTOM_GROUP << 16) | 6;
const BUY_NOTED_ATTRIBUTE = "custom-shops:buy-noted";

function customShopHarness(t, steelStock = 50) {
  const fs = require("node:fs");
  const readFileSync = fs.readFileSync;
  t.mock.method(fs, "readFileSync", (file, ...args) => String(file).endsWith("custom-shops.json")
    ? JSON.stringify([
      { id: GENERAL_STORE, icon: BRONZE_AXE, showInShopsMenu: false },
      { id: AXE_SHOP, icon: STEEL_AXE },
    ])
    : readFileSync(file, ...args));
  const { Wilderness } = require("../dist/game/content/wilderness/Wilderness");
  t.mock.method(Wilderness, "isIn", () => false);
  let command, definition, delivery, startup;
  const buttons = new Map();
  const persisted = new Map();
  CustomShops.register({
    core: require("../dist/plugins/PluginManager").PluginManager.getCoreApi(),
    onServerStartup: (handler) => { startup = handler; },
    getCombatFactory: () => ({ inCombat: () => false }),
    persistAttribute: (key, value) => {
      persisted.set(key, value);
      PlayerSave.persistAttribute(key, value);
    },
    registerCustomInterface: (group) => { definition = group; },
    registerCommand: (_name, handler) => { command = handler; },
    onInterfaceActionButton: (ids, handler) => {
      for (const id of Array.isArray(ids) ? ids : [ids]) buttons.set(id, handler);
    },
    onCustomEvent: (_name, handler) => { delivery = handler; },
  });
  t.mock.method(PluginManager, "emitCustomEvent", (name, request) => {
    if (name === "shop:delivery") delivery(request);
  });
  startup();
  loadShops(steelStock);
  const texts = new Map();
  const player = createPlayer();
  player.busy = () => false;
  const sender = player.getPacketSender();
  player.getPacketSender = () => new Proxy(sender, {
    get: (target, key) => key === "sendString"
      ? (text, id) => { texts.set(id, text); return target; } : target[key],
  });
  player.getInventory().add(new Item(COINS, 10000), false);
  const toggle = () => buttons.get(NOTED_TOGGLE_UID)({ player });
  const open = () => command({ player });
  open();
  return { player, toggle, open, texts, persisted, definition, delivery, buttons };
}

test("an NPC-only shop is skipped when opening ::shops", t => {
  const { player } = customShopHarness(t);
  assert.equal(ShopManager.getOpenShop(player).name, "Bob's Brilliant Axes");
});

test("custom shops offer a saved noted toggle with unnoted purchases by default", t => {
  const h = customShopHarness(t);
  assert.equal(h.persisted.get(BUY_NOTED_ATTRIBUTE), false);
  assert.ok(PlayerSave.persistentAttributeKeys.has(BUY_NOTED_ATTRIBUTE));
  assert.match(h.texts.get(NOTED_TOGGLE_UID), /Off/);
  const widget = h.definition.widgets.find(({ id }) => id === NOTED_TOGGLE_UID);
  assert.equal(widget.flags & 2, 2, "the toggle transmits its click");
  assert.deepEqual(widget.actions, ["Toggle"]);
  buy(h.player, 1, STEEL_AXE);
  assert.equal(h.player.getInventory().getAmount(STEEL_AXE), 1);
  h.toggle();
  assert.equal(h.player.getAttribute(BUY_NOTED_ATTRIBUTE), true);
  assert.match(h.texts.get(NOTED_TOGGLE_UID), /On/);
  h.open();
  assert.match(h.texts.get(NOTED_TOGGLE_UID), /On/, "reopening preserves the choice");
  buy(h.player, 1, STEEL_AXE, "Buy 5");
  assert.equal(h.player.getInventory().getAmount(STEEL_AXE_NOTE), 5);
  assert.equal(h.player.getInventory().getAmount(COINS), 8800);
  assert.equal(stockOf().find(([id]) => id === STEEL_AXE)[1], 44);
  h.toggle();
  buy(h.player, 1, STEEL_AXE);
  assert.equal(h.player.getInventory().getAmount(STEEL_AXE), 2);
  assert.equal(h.player.getInventory().getAmount(STEEL_AXE_NOTE), 5);
  h.player.setInterfaceId(-1);
  h.toggle();
  assert.equal(h.player.getAttribute(BUY_NOTED_ATTRIBUTE), false, "a stale click cannot change it");
});

test("noted purchases use one slot, can extend a full inventory stack, and preserve payment on refusal", t => {
  const h = customShopHarness(t);
  h.toggle();
  for (let slot = 1; slot < 28; slot++) h.player.getInventory().add(new Item(20000 + slot), false);
  buy(h.player, 1, STEEL_AXE, "Buy 5");
  assert.equal(h.player.getInventory().getAmount(COINS), 10000);
  assert.equal(stockOf().find(([id]) => id === STEEL_AXE)[1], 50);
  h.player.getInventory().deleteAtSlot(27, 1, false);
  buy(h.player, 1, STEEL_AXE, "Buy 5");
  assert.equal(h.player.getInventory().getAmount(STEEL_AXE_NOTE), 5);
  assert.equal(h.player.getInventory().getFreeSlots(), 0);
  buy(h.player, 1, STEEL_AXE, "Buy 5");
  assert.equal(h.player.getInventory().getAmount(STEEL_AXE_NOTE), 10);
  assert.equal(h.player.getInventory().getAmount(COINS), 8000);
  assert.equal(stockOf().find(([id]) => id === STEEL_AXE)[1], 40);
});

test("noted mode leaves other shops, stackable/non-noteable items and other plugin delivery intact", t => {
  const h = customShopHarness(t);
  h.toggle();
  for (const [shopId, itemId, deliverId] of [[GENERAL_STORE, STEEL_AXE, STEEL_AXE],
    [AXE_SHOP, BRONZE_AXE, BRONZE_AXE], [AXE_SHOP, COINS, COINS],
    [AXE_SHOP, STEEL_AXE, BRONZE_AXE], [AXE_SHOP, STEEL_AXE, STEEL_AXE_NOTE]]) {
    const request = { player: h.player, shopId, itemId, deliverId };
    h.delivery(request);
    assert.equal(request.deliverId, deliverId);
  }
  const original = DEFINITIONS[STEEL_AXE].note;
  try {
    DEFINITIONS[STEEL_AXE].note = BRONZE_AXE;
    const request = { player: h.player, shopId: AXE_SHOP, itemId: STEEL_AXE, deliverId: STEEL_AXE };
    h.delivery(request);
    assert.equal(request.deliverId, STEEL_AXE, "a nonreciprocal note id cannot substitute another item");
  } finally {
    DEFINITIONS[STEEL_AXE].note = original;
  }
});

// Issue 1909: Fadli's menu is Talk-to, Bank, Collect, Buy, so his shop is option 5; the dump used to
// bind both rotten tomato shops to Collect (4), and the two cancelled each other out.
test("Fadli's Buy opens the Shop of Distaste on option 5, and no NPC opens Pelters' Veg Stall", () => {
  const { shopkeepers } = require("../plugins/npcs/Shopkeepers.plugin");
  const shops = require("../data/definitions/shops.json");
  const shopId = (name) => shops.find((shop) => shop.name === name).id;
  const FADLI = 3340;
  const bindings = shopkeepers();
  assert.equal(bindings.get(`${FADLI}:5`), shopId("Shop of Distaste"));
  assert.equal(bindings.has(`${FADLI}:4`), false, "Collect stays the collection box");
  assert.equal([...bindings.values()].includes(shopId("Pelters' Veg Stall")), false);
});

test("a shop bound to NPC option 5 reaches the shop through the plugin API and loader", (t) => {
  const { NpcInteractionManager } = require("../dist/game/entity/impl/npc/NpcInteractionManager");
  const { NpcInteractionDefinition } = require("../dist/game/definition/NpcInteractionDefinition");
  const { NpcInteractionDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcInteractionDefinitionLoader");
  const NPC = 3340;
  const previous = NpcInteractionDefinition.all();
  const opened = [];
  t.mock.method(ShopManager, "open", (_player, shopId) => { opened.push(shopId); return true; });
  t.mock.method(console, "debug", () => {});
  try {
    PluginManager.createApi("FifthClickShop").registerNpcInteraction(NPC, { fifthClick: { shopId: AXE_SHOP } });
    new NpcInteractionDefinitionLoader().load();
    const npc = { getContentId: () => NPC };
    assert.equal(NpcInteractionManager.handle({}, npc, 1, 4), false);
    assert.equal(NpcInteractionManager.handle({}, npc, 1, 5), true);
    assert.deepEqual(opened, [AXE_SHOP]);
    assert.equal(NpcInteractionManager.all().find((entry) => entry.npcId === NPC).fifthClick.method, "core.shops.open");
  } finally {
    NpcInteractionDefinition.replace(previous);
  }
});

test("the rotten tomato crates' Buy opens Pelters' Veg Stall", () => {
  const RottenTomatoCrate = require("../plugins/objects/RottenTomatoCrate.plugin");
  const PELTERS = 1267;
  const hooks = new Map();
  const opened = [];
  RottenTomatoCrate.register({
    core: {
      ShopDefinition: { all: () => [{ getName: () => "Shop of Distaste", getId: () => 1257 }, { getName: () => "Pelters' Veg Stall", getId: () => PELTERS }] },
      ShopManager: { open: (player, shopId) => opened.push([player, shopId]) },
    },
    onObjectInteraction: (name, actions) => hooks.set(name, actions),
  });
  assert.equal(RottenTomatoCrate.members, true);
  const player = {};
  hooks.get("Crate").Buy({ player });
  assert.deepEqual(opened, [[player, PELTERS]]);
});
