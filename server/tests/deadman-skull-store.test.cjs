// Run after `yarn build`: node --test tests/deadman-skull-store.test.cjs
//
// The Deadman's skull and Skull Store (docs/deadman-sigils.md): the skull at login, Shop opening the cache's omnishop
// `deadman_skull_shop`, purchases at the cache's prices out of the Skull Point balance, lamps and the Ruinous tome refused,
// and sell-back (used on the skull, or on the shop's side panel) of a duplicate at its price, never the free starting sigil.
// Real engine: every plugin loaded with DeadmanMode:enabled, the real Omnishop packets and item action hook.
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
let next = 9400;
before(async () => {
  PluginManager.pluginConfigCache = { "DeadmanMode:enabled": true, "DeadmanMode:iteration": "annihilation" };
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PluginManager.getCoreApi();
  PluginManager.emitServerStartup({});
});
after(() => PluginManager.emitServerShutdown({}));

const sigil = (name) => DATA.sigils.find((entry) => entry.name === `Sigil of ${name}`);

function shopper(t, points = 0) {
  const transport = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(transport));
  player.setIndex(next++);
  player.setUsername("skull" + player.getIndex());
  player.setProfile("deadman");
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(3234, 3222, 0));
  player.needsPlacement = false;
  const messages = [];
  const send = player.sendMessage.bind(player);
  player.sendMessage = (text, ...rest) => (messages.push(String(text)), send(text, ...rest));
  const connection = new ClientConnection(transport);
  connection.player = player;
  PluginManager.emitPlayerLogin({ player, username: player.getUsername(), isNewAccount: false, profile: "deadman" });
  // The two diary tasks of a first login pay 30 (deadman-completed-quests.test.cjs); these tests count from zero.
  player.setAttribute("deadman:skull-points-earned", 0);
  if (points) PluginManager.emitCustomEvent("deadman:skull-points", { player, amount: points, source: "test" });
  t.after(() => player.setRegistered(false));
  const balance = () => { const q = { player, balance: null }; PluginManager.emitCustomEvent("deadman:skull-points-balance", q); return q.balance; };
  const click = async (component, slot, op = 2) => {
    const widgetId = core.CacheDefinitions.getComponentId(component);
    await connection.dispatch([{ type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 0xffff, slot, buttonNum: op }]);
    connection.processTurnPackets();
  };
  const stockIndex = (item) => {
    const C = core.CacheDefinitions;
    const shop = C.getDbRow(C.getDbRowId("deadman_skull_shop"));
    const stocks = shop.column(C.getDbColumn(C.getDbTableId("omnishop_shop_data"), "omnishop_shop_stock"));
    const obj = C.getDbColumn(C.getDbTableId("omnishop_stock_data"), "omnishop_stock_obj");
    return stocks.findIndex((id) => Number(C.getDbRow(Number(id)).column(obj)[0]) === item);
  };
  const buy = (item) => click("omnishop_main:list", stockIndex(item) * 12);
  const sellSlot = (slot) => click("omnishop_side:items", slot);
  const useOnSkull = (itemId) => {
    const inv = player.getInventory();
    return PluginManager.emitItemOnItem({ player, usedItem: inv.getItems()[inv.getSlotForItemId(itemId)], usedItemId: itemId, usedItemSlot: inv.getSlotForItemId(itemId),
      usedWithItem: inv.getItems()[inv.getSlotForItemId(SKULL)], usedWithItemId: SKULL, usedWithItemSlot: inv.getSlotForItemId(SKULL), handled: false });
  };
  const shop = () => {
    const item = player.getInventory().getItems()[player.getInventory().getSlotForItemId(SKULL)];
    const index = core.CacheDefinitions.getItem(SKULL).inventoryActions.indexOf("Shop");
    return PluginManager.emitItemAction({ player, interfaceId: core.Inventory.INTERFACE_ID, item, itemId: SKULL, slot: player.getInventory().getSlotForItemId(SKULL), clickType: index + 1, option: "Shop", handled: false });
  };
  return { stockIndex, player, messages, balance, buy, sellSlot, useOnSkull, shop };
}

test("login gives the skull once, and Shop opens the Deadman's Skull Store", (t) => {
  const f = shopper(t);
  assert.equal(f.player.getInventory().getAmount(SKULL), 1);
  PluginManager.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false, profile: "deadman" });
  assert.equal(f.player.getInventory().getAmount(SKULL), 1, "not a second one");
  assert.equal(f.shop(), true);
  assert.equal(f.player.getInterfaceId(), 819);
  assert.equal(f.player.getAttribute("omnishop:shop"), core.CacheDefinitions.getDbRowId("deadman_skull_shop"));
});

test("a purchase pays the cache's price in Skull Points and hands over the sigil", async (t) => {
  const f = shopper(t, 250);
  f.shop();
  const resistance = 28490;
  await f.buy(resistance);
  assert.equal(f.player.getInventory().getAmount(resistance), 1);
  assert.equal(f.balance(), 150, "Resistance is 100");
  await f.buy(26132); // Aggression, 10,000 points
  assert.equal(f.player.getInventory().getAmount(26132), 0);
  assert.equal(f.balance(), 150, "too poor: nothing is taken");
  assert.ok(f.messages.some((text) => /don't have enough/.test(text)), "the shop says so");
});

test("quest lamps and the Ruinous Powers tome are refused and keep the points", async (t) => {
  const f = shopper(t, 6000);
  f.shop();
  for (const item of [28551, 33010]) {
    await f.buy(item);
    assert.equal(f.player.getInventory().getAmount(item), 0, `item ${item}`);
  }
  assert.equal(f.balance(), 6000);
  assert.ok(f.messages.includes("That is not available yet."));
});

test("a duplicate used on the skull sells back at its price; a single copy, an attuned form and the free sigil do not", async (t) => {
  const f = shopper(t, 0);
  const resistance = sigil("Resistance");
  const inv = f.player.getInventory();
  inv.add(new core.Item(resistance.unattuned, 1), true);
  f.useOnSkull(resistance.unattuned);
  assert.equal(inv.getAmount(resistance.unattuned), 1, "a lone sigil is not a duplicate");
  assert.match(f.messages.at(-1), /duplicate/);
  inv.add(new core.Item(resistance.unattuned, 1), true);
  f.useOnSkull(resistance.unattuned);
  assert.equal(inv.getAmount(resistance.unattuned), 1);
  assert.equal(f.balance(), 100, "its purchase price");
  // An attuned copy elsewhere makes the held one a duplicate.
  f.player.getBank(0).add(new core.Item(resistance.attuned, 1), false);
  f.useOnSkull(resistance.unattuned);
  assert.equal(inv.getAmount(resistance.unattuned), 0);
  assert.equal(f.balance(), 200);
  // The free starting sigil never sells back.
  const starter = sigil("the Ruthless Ranger");
  PluginManager.emitCustomEvent("deadman:grant-starter-sigil", { player: f.player, itemId: starter.unattuned });
  f.useOnSkull(starter.unattuned);
  assert.equal(inv.getAmount(starter.unattuned), 1);
  assert.match(f.messages.at(-1), /free starting sigil/);
  assert.equal(f.balance(), 200);
  // Once attuned, that is the free copy: a bought duplicate sells.
  f.player.getBank(0).add(new core.Item(starter.attuned, 1), false);
  f.useOnSkull(starter.unattuned);
  assert.equal(inv.getAmount(starter.unattuned), 0);
});

test("the Skull Store's side panel sells a duplicate back and buys nothing else", async (t) => {
  const f = shopper(t, 0);
  const alchemaniac = sigil("Barrows");
  const inv = f.player.getInventory();
  inv.add(new core.Item(alchemaniac.unattuned, 2), true);
  inv.add(new core.Item(4151, 1), true);
  f.shop();
  await f.sellSlot(inv.getSlotForItemId(alchemaniac.unattuned));
  assert.equal(inv.getAmount(alchemaniac.unattuned), 1, "one sold, the last is no duplicate");
  assert.equal(f.balance(), 500, "Barrows is 500");
  await f.sellSlot(inv.getSlotForItemId(alchemaniac.unattuned));
  assert.equal(inv.getAmount(alchemaniac.unattuned), 1);
  await f.sellSlot(inv.getSlotForItemId(4151));
  assert.equal(inv.getAmount(4151), 1, "a whip is not the store's");
  assert.equal(f.balance(), 500, "Barrows is 500");
});

test("the coin Sigil Shop and the coin cash-out are gone", () => {
  assert.equal(require("../data/definitions/custom-shops.json").some((shop) => shop.name === "Sigil Shop"), false);
  assert.equal("cashOutCoins" in DATA, false);
});

test("a sigil the Sigils plugin does not know is refused, and the skull stays out of the bank", async (t) => {
  const f = shopper(t, 30000);
  f.shop();
  const C = core.CacheDefinitions;
  const stocks = C.getDbRow(C.getDbRowId("deadman_skull_shop")).column(C.getDbColumn(C.getDbTableId("omnishop_shop_data"), "omnishop_shop_stock"));
  const column = C.getDbColumn(C.getDbTableId("omnishop_stock_data"), "omnishop_stock_obj");
  const unknown = stocks.map((id) => Number(C.getDbRow(Number(id)).column(column)[0]))
    .find((obj) => /^Sigil of /.test(C.getItem(obj).name) && !DATA.sigils.some((entry) => entry.unattuned === obj) && !/Ruinous/.test(C.getItem(obj).name));
  await f.buy(unknown);
  assert.equal(f.player.getInventory().getAmount(unknown), 0);
  assert.equal(f.balance(), 30000);
  assert.equal(PluginManager.emitCanBankItem(f.player, new core.Item(SKULL, 1), { quiet: true }), false);
});
