// Leagues VI's shops that never deplete (leagues.json `shopStock`), through the real ShopManager and
// the real league plugin: a Demonic Pacts character's buy or sale leaves the shop's stock as it was,
// stock a main character sold it still goes, and a character of no league buys and sells as on any world.
// Plugins load with the player bots off: a booted bot plugin may rescan the map and write
// server/data/saves/bot-object-index.json, which a test has no need for.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { ShopDefinitionLoader } = require("../dist/game/definition/loader/impl/ShopDefinitionLoader");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { GameConstants } = require("../dist/game/GameConstants");

let core;
let ShopManager;
let next = 2300;
const SHOP = 1468; // TzHaar-Hur-Lek's Ore and Gem Store (Default)

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  GameConstants.setWorldProfile("league");
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
  ({ ShopManager } = require("../dist/game/model/container/shop/ShopManager"));
  assert.equal(new ShopDefinitionLoader().load(), true, "the server's shops");
});
after(() => PM.emitServerShutdown({}));

function character(t, profile) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`shop${next}`);
  player.setProfile(profile);
  player.setRegistered(true);
  player.setLocation(new core.Location(2475, 5144, 0));
  player.needsPlacement = false;
  PM.emitPlayerLogin({ player, username: player.getUsername(), isNewAccount: true, profile });
  for (let i = 0; i < 3; i++) core.TaskManager.process();
  player.setAttribute("league:tutorial-stage", 14);
  player.getInventory().resetItems();
  player.getPacketSender().sendInterfaceRemoval();
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
  });
  return player;
}

const onyx = () => core.ItemIdentifiers.UNCUT_ONYX;
const shop = () => ShopManager.shopsById.get(SHOP);
const stock = () => shop().stock.get(onyx()) ?? 0;

function buy(player, option = "Buy 1") {
  player.getInventory().add(new core.Item(core.ItemIdentifiers.TOKKUL, 2000000000), true);
  ShopManager.open(player, SHOP);
  const slot = ShopManager.displayEntries(shop()).findIndex(({ itemId }) => itemId === onyx());
  ShopManager.handleWidgetAction(player, { groupId: ShopManager.MAIN_INTERFACE_ID, childId: 16, buttonNum: 0, option, slot: slot + 1, itemId: onyx() });
}

function fresh() {
  ShopManager.initialize();
  return stock();
}

test("a Demonic Pacts character's purchase leaves the shop's own stock as it was", (t) => {
  const original = fresh();
  assert.ok(original > 0);
  const league = character(t, "league");
  for (let i = 0; i < 3; i++) buy(league);
  assert.equal(league.getInventory().getAmount(onyx()), 3, "bought three");
  assert.equal(stock(), original, "the stock never went down");
});

test("stock players sold the shop still goes, down to the shop's own amount", (t) => {
  const original = fresh();
  shop().stock.set(onyx(), original + 2); // two sold to it
  const league = character(t, "league");
  for (let i = 0; i < 3; i++) buy(league);
  assert.equal(league.getInventory().getAmount(onyx()), 3, "bought three");
  assert.equal(stock(), original, "the sold two went, the shop's own stayed");
});

function sell(player) {
  player.getInventory().add(new core.Item(onyx(), 1), false);
  ShopManager.open(player, SHOP);
  const slot = player.getInventory().getItems().findIndex((item) => item?.getId() === onyx());
  ShopManager.handleWidgetAction(player, { groupId: ShopManager.SIDE_INTERFACE_ID, childId: 0, buttonNum: 0, option: "Sell 1", slot });
}

test("a Demonic Pacts character's sale is paid for and leaves the stock as it was; a main character's adds", (t) => {
  const original = fresh();
  const league = character(t, "league");
  sell(league);
  assert.equal(league.getInventory().getAmount(onyx()), 0, "sold");
  assert.ok(league.getInventory().getAmount(core.ItemIdentifiers.TOKKUL) > 0, "paid");
  assert.equal(stock(), original, "the stock never went up (237/01102)");
  const main = character(t, "main");
  sell(main);
  assert.equal(main.getInventory().getAmount(onyx()), 0, "sold");
  assert.equal(stock(), original + 1, "a main character's sale adds as on any world");
});

test("Trailblazer Reloaded shops restock after every transaction (Wiki)", (t) => {
  const original = fresh();
  const league = character(t, "league");
  league.setAttribute("league:type", 4);
  buy(league);
  assert.equal(stock(), original);
});

test("Leagues IV to VI add their shop stock; the charter ship crossbow only at Sunset Coast", (t) => {
  const getConfig = PM.getPluginConfig.bind(PM);
  let leagueType = 0;
  t.mock.method(PM, "getPluginConfig", (key, fallback) => key === "league:type" ? leagueType : getConfig(key, fallback));
  const I = core.ItemIdentifiers;
  const player = character(t, "league");
  const stocked = (type, name, x = 3222, y = 3218) => {
    leagueType = type;
    assert.equal(new ShopDefinitionLoader().load(), true);
    ShopManager.reload();
    player.setLocation(new core.Location(x, y, 0));
    const { id } = core.ShopDefinition.all().find((definition) => definition.getName() === name);
    assert.equal(ShopManager.open(player, id), true);
    const rows = ShopManager.getOpenShop(player).stock;
    ShopManager.close(player);
    return (item) => rows.find(({ itemId }) => itemId === item)?.amount ?? 0;
  };
  const lumbridge = "Lumbridge General Store";
  assert.deepEqual([4, 5, 0].map((type) => stocked(type, lumbridge)(I.BOX_TRAP)), [5, 5, 0]);
  assert.deepEqual([4, 5, 0].map((type) => stocked(type, "Varrock General Store")(I.BOX_TRAP)), [5, 5, 0], "every general store (the Wiki)");
  assert.deepEqual([4, 5].map((type) => stocked(type, lumbridge)(I.FISHING_BAIT)), [0, 1500]);
  assert.equal(stocked(4, "Horvik's Armour Shop.")(I.BLACK_PLATELEGS), 1);
  assert.equal(stocked(5, "General Store (Canifis)")(I.BLOOD_TALISMAN), 0, "Demonic Pacts only (the Wiki)");
  assert.deepEqual([4, 5].map((type) => stocked(type, "Slayer Equipment (shop)")(I.ELEMENTAL_SHIELD)), [50, 50]);
  const trader = "Trader Stan's Trading Post";
  assert.deepEqual([4, 5, 6, 0].map((type) => stocked(type, trader, 1514, 2973)(I.HUNTERS_CROSSBOW)), [0, 2, 2, 0]);
  assert.equal(stocked(6, trader, 1742, 3133)(I.HUNTERS_CROSSBOW), 0, "Civitas illa Fortis's traders (rsprox 237/01098)");
  // Stock a player sold in shows at the ship that has it: only the league's own two are hidden away from Sunset Coast.
  const crossbowRow = (amount) => {
    stocked(5, trader, 1742, 3133);
    const { id: traderId } = core.ShopDefinition.all().find((definition) => definition.getName() === trader);
    const { emitCustomEvent } = PM;
    let port = null; // Trade opens the port's own shop, not the one asked for
    PM.emitCustomEvent = (name, event) => { if (name === "shop:opened") port = event.shopId; return emitCustomEvent.call(PM, name, event); };
    try { ShopManager.open(player, traderId); } finally { PM.emitCustomEvent = emitCustomEvent; }
    ShopManager.shopsById.get(port).stock.set(I.HUNTERS_CROSSBOW, amount);
    assert.equal(ShopManager.open(player, traderId), true);
    const rows = ShopManager.getOpenShop(player).stock;
    ShopManager.close(player);
    return rows.some(({ itemId }) => itemId === I.HUNTERS_CROSSBOW);
  };
  assert.deepEqual([2, 3].map(crossbowRow), [false, true]);
  // Trailblazer League's granite: Port Khazard and Catherby's traders only (Wiki).
  const visitor = character(t, "main"); // free of the league's locked areas, which would bounce the move to Kandarin
  const granite = (type, x, y) => {
    stocked(type, trader, 1742, 3133);
    visitor.setLocation(new core.Location(x, y, 0));
    const { id: traderId } = core.ShopDefinition.all().find((definition) => definition.getName() === trader);
    assert.equal(ShopManager.open(visitor, traderId), true);
    const rows = ShopManager.getOpenShop(visitor).stock;
    ShopManager.close(visitor);
    return rows.find(({ itemId }) => itemId === I.GRANITE_2KG_)?.amount ?? 0;
  };
  assert.deepEqual([[2674, 3144], [2795, 3414], [1514, 2973]].map(([x, y]) => granite(2, x, y)), [5, 5, 0]);
  assert.equal(granite(5, 2674, 3144), 0);
});

test("the hook is the league's: a character of no league keeps nothing", (t) => {
  const request = { player: { isPlayer: () => true, getAttribute: () => undefined, getProfile: () => "main" }, shopId: SHOP, itemId: onyx(), amount: 1, keep: false };
  PM.emitCustomEvent("shop:keep-stock", request);
  assert.equal(request.keep, false);
  const league = character(t, "league");
  const asked = { player: league, shopId: SHOP, itemId: onyx(), amount: 1, keep: false };
  PM.emitCustomEvent("shop:keep-stock", asked);
  assert.equal(asked.keep, true);
});

test("Demonic Pacts adds its shop stock at the published quantities and normal prices", (t) => {
  const getConfig = PM.getPluginConfig.bind(PM);
  let leagueType = 6;
  t.mock.method(PM, "getPluginConfig", (key, fallback) => key === "league:type" ? leagueType : getConfig(key, fallback));
  const I = core.ItemIdentifiers;
  const shops = [
    ["Fortis Blacksmith", [
      [I.BRONZE_DAGGER, 5, 10], [I.IRON_DAGGER, 3, 35], [I.STEEL_DAGGER, 2, 125],
      [I.BRONZE_HALBERD, 5, 80], [I.IRON_HALBERD, 3, 280], [I.STEEL_HALBERD, 2, 1000],
    ]],
    ["Arcuani's Archery Supplies", [[I.BRONZE_KNIFE, 2000, 1], [I.IRON_KNIFE, 1000, 3], [I.STEEL_KNIFE, 800, 11]]],
    ["Slayer Equipment (shop)", [[I.ELEMENTAL_SHIELD, 50, 20], [I.ANTI_DRAGON_SHIELD, 50, 20]]],
    ["Fortis General Store", [[I.PESTLE_AND_MORTAR, 10, 5], [I.BOX_TRAP, 5, 41], [I.BIRD_SNARE, 5, 6]]],
    ["Outer Fortis General Store", [[I.PESTLE_AND_MORTAR, 10, 5], [I.BOX_TRAP, 5, 41], [I.BIRD_SNARE, 5, 6]]],
    ["Auburnvale General Store", [[I.FISHING_ROD, 5, 6]]],
    ["General Store (Canifis)", [[I.BLOOD_TALISMAN, 1, 8]]],
    ["Aemad's Adventuring Supplies.", [[I.WRATH_TALISMAN, 1, 130], [I.RAW_CAVE_EEL, 100, 19]]],
  ];
  const league = character(t, "league");
  const main = character(t, "main");
  const loader = new ShopDefinitionLoader();
  for (const type of [6, 5, 0]) {
    leagueType = type;
    assert.equal(loader.load(), true);
    ShopManager.reload();
    const player = type === 0 ? main : league;
    for (const [name, rows] of shops) {
      const shop = core.ShopDefinition.all().find((definition) => definition.getName() === name);
      assert.ok(shop, name);
      assert.equal(ShopManager.open(player, shop.getId()), true);
      const wanted = new Set(rows.map(([itemId]) => itemId));
      const entries = ShopManager.getOpenShop(player).stock
        .filter(({ itemId }) => wanted.has(itemId))
        .map(({ itemId, amount, price }) => [itemId, amount, price]);
      // Leagues V had the elemental shield in the Slayer shops, and box traps in its general stores.
      const past = type !== 5 ? [] : name === "Slayer Equipment (shop)" ? rows.slice(0, 1) : /General Store/.test(name) ? rows.filter(([item]) => item === I.BOX_TRAP) : [];
      assert.deepEqual(entries, type === 6 ? rows : past, name);
      ShopManager.close(player);
    }
  }
});

test("Aemad's pays a Demonic Pacts character 40 for a wrath talisman", (t) => {
  const getConfig = PM.getPluginConfig.bind(PM);
  t.mock.method(PM, "getPluginConfig", (key, fallback) => key === "league:type" ? 6 : getConfig(key, fallback));
  assert.equal(new ShopDefinitionLoader().load(), true);
  ShopManager.reload();
  const { id } = core.ShopDefinition.all().find((definition) => definition.getName() === "Aemad's Adventuring Supplies.");
  const player = character(t, "league");
  player.getInventory().add(new core.Item(core.ItemIdentifiers.WRATH_TALISMAN, 1), false);
  assert.equal(ShopManager.open(player, id), true);
  ShopManager.handleWidgetAction(player, { groupId: ShopManager.SIDE_INTERFACE_ID, childId: 0, buttonNum: 0, option: "Sell 1", slot: 0 });
  assert.equal(player.getInventory().getAmount(core.ItemIdentifiers.COINS), 40);
});
