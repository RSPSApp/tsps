// Run after `yarn build`. Supply stored contents as a save would, then click the native bank widget.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { HeadlessBinaryChannel } = require("../dist/net/BinaryChannel");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { encodeBankSnapshot } = require("../dist/net/protocol/ClientProtocol");
const { MAX_STACK_AMOUNT } = require("../dist/game/model/container/StackType");

let Bank, Equipment, Item, CacheDefinitions, ItemIdentifiers, PlayerStatus;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  ({ Bank, Equipment, Item, CacheDefinitions, ItemIdentifiers, PlayerStatus } = PluginManager.getCoreApi());
});

function obj(name) {
  const id = CacheDefinitions.getObjId(name);
  assert.ok(Number.isInteger(id), `cache item ${name}`);
  return id;
}

function actor() {
  const channel = new HeadlessBinaryChannel();
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  const connection = new ClientConnection(channel);
  connection.player = player;
  player.getBank(0).open();
  const inventory = player.getInventory();
  const bank = player.getBank(0);
  const click = () => {
    const widgetId = CacheDefinitions.getComponentId("bankmain:depositcontainers");
    return connection.dispatch([{ type: "widget_action", widgetId, groupId: widgetId >>> 16,
      childId: widgetId & 0xffff, buttonNum: 1 }], true);
  };
  return { player, inventory, bank, click };
}

function storage(f, key, itemName, contentName, worn = false) {
  const attribute = `storage-items:${key}`;
  const item = new Item(obj(itemName), 1);
  const container = worn ? f.player.getEquipment() : f.inventory;
  const slot = worn ? Equipment.CAPE_SLOT : 0;
  container.setItem(slot, item);
  const id = ItemIdentifiers[contentName] ?? obj(contentName);
  f.player.setAttribute(attribute, [[id, 3]]);
  return { attribute, container, item, slot, id };
}

for (const [family, variants, content, wornVariants = []] of [
  ["coal-bag", ["coal_bag", "coal_bag_open"], "coal"],
  ["gem-bag", ["gem_bag", "gem_bag_open"], "uncut_sapphire"],
  ["gem-pouch", ["gem_pouch", "gem_pouch_open", "gem_satchel", "gem_satchel_open", "gem_tote", "gem_tote_open"], "uncut_opal"],
  ["gem-sack", ["gem_sack", "gem_sack_open"], "uncut_ruby"],
  ["fish-barrel", ["fish_barrel_closed", "fish_barrel_open", "fish_sack_barrel_closed", "fish_sack_barrel_open"], "raw_shark",
    ["fish_sack_barrel_closed", "fish_sack_barrel_open"]],
  ["log-basket", ["log_basket_closed", "log_basket_open", "forestry_basket_closed", "forestry_basket_open"], "logs",
    ["log_basket_closed", "log_basket_open", "forestry_basket_closed", "forestry_basket_open"]],
  ["plank-sack", ["plank_sack"], "PLANK"],
  ["reagent-pouch", ["mm_secondary_pouch", "mm_secondary_pouch_open"], "eye_of_newt"],
  ["meat-pouch", ["hg_meatpouch_small", "hg_meatpouch_small_open", "hg_meatpouch_large", "hg_meatpouch_large_open"], "RAW_WILD_KEBBIT"],
  ["fur-pouch", ["hg_furpouch_small", "hg_furpouch_small_open", "hg_furpouch_med", "hg_furpouch_med_open", "hg_furpouch_large", "hg_furpouch_large_open"], "LARUPIA_FUR"],
]) {
  test(`bank button empties ${family} variants and leaves loose items alone`, async () => {
    const positions = [...variants.map((name) => [name, false]), ...wornVariants.map((name) => [name, true])];
    for (const [name, worn] of positions) {
      const f = actor();
      const { attribute, container, item, slot, id } = storage(f, family, name, content, worn);
      f.inventory.setItem(1, new Item(id, 1));
      await f.click();
      await f.click();
      assert.equal(f.bank.getAmount(id), 3, name);
      assert.deepEqual(f.player.getAttribute(attribute) ?? null, null, name);
      assert.equal(container.forSlot(slot), item, name);
      assert.equal(f.inventory.getAmount(id), 1, name);
    }
  });
}

test("a forestry basket only deposits leaves on a click that starts without logs", async () => {
  const f = actor();
  storage(f, "log-basket", "forestry_basket_open", "logs", true);
  const { OAK_LEAVES } = PluginManager.getCoreApi().ItemIdentifiers;
  const bark = obj("forestry_currency");
  f.player.setAttribute("storage-items:forestry-kit", [[OAK_LEAVES, 4], [bark, 5]]);
  await f.click();
  assert.equal(f.bank.getAmount(obj("logs")), 3);
  assert.equal(f.bank.getAmount(OAK_LEAVES), 0);
  await f.click();
  assert.equal(f.bank.getAmount(OAK_LEAVES), 4);
  assert.deepEqual(f.player.getAttribute("storage-items:forestry-kit"), [[bark, 5]]);
});

test("the button empties herb sacks and their upgrades while leaving a seed box alone", async () => {
  const f = actor();
  const { HERB_SACK, OPEN_HERB_SACK, SILKLINED_HERB_SACK, OPEN_SILKLINED_HERB_SACK, SEED_BOX,
    GRIMY_RANARR_WEED, POTATO_SEED } = PluginManager.getCoreApi().ItemIdentifiers;
  for (const [slot, id] of [HERB_SACK, OPEN_HERB_SACK, SILKLINED_HERB_SACK, OPEN_SILKLINED_HERB_SACK].entries()) {
    f.inventory.setItem(slot, new Item(id, 1, { "farming:stored": { [GRIMY_RANARR_WEED]: 3 } }));
  }
  f.inventory.setItem(4, new Item(SEED_BOX, 1, { "farming:stored": { [POTATO_SEED]: 5 } }));
  await f.click();
  assert.equal(f.bank.getAmount(GRIMY_RANARR_WEED), 12);
  for (let slot = 0; slot < 4; slot++) assert.deepEqual(f.inventory.forSlot(slot).getMetaValue("farming:stored"), {});
  assert.equal(f.bank.getAmount(POTATO_SEED), 0);
  assert.deepEqual(f.inventory.forSlot(4).getMetaValue("farming:stored"), { [POTATO_SEED]: 5 });
});

test("essence pouch variants share their stores, keep decay, and preserve unbankable guardian essence", async () => {
  const f = actor();
  const pouches = [
    ["small", "rcu_pouch_small", 1], ["medium", "rcu_pouch_medium", 2],
    ["large", "rcu_pouch_large_degrade", 3], ["giant", "rcu_pouch_giant_degrade", 2],
    ["colossal", "rcu_pouch_colossal_degrade", 4],
  ];
  const attribute = "runecrafting:pouches";
  f.player.setAttribute(attribute, Object.fromEntries(pouches.map(([key, , type]) => [key, { amount: 2, type, decay: 13 }])));
  pouches.forEach(([, name], slot) => f.inventory.setItem(slot, new Item(obj(name), 1)));
  f.inventory.setItem(5, new Item(obj("rcu_pouch_large"), 1));
  await f.click();
  assert.equal(f.bank.getAmount(obj("blankrune")), 2);
  assert.equal(f.bank.getAmount(obj("blankrune_high")), 4);
  assert.equal(f.bank.getAmount(obj("blankrune_daeyalt")), 2);
  assert.equal(f.bank.getAmount(obj("gotr_guardian_essence")), 0);
  for (const [key] of pouches.slice(0, -1)) {
    assert.deepEqual(f.player.getAttribute(attribute)[key], { amount: 0, type: 0, decay: 13 });
  }
  assert.deepEqual(f.player.getAttribute(attribute).colossal, { amount: 2, type: 4, decay: 13 });
});

test("closed bank, absent container and an excluded standalone Forestry kit keep their contents", async () => {
  const f = actor();
  const { item, id, attribute } = storage(f, "log-basket", "log_basket_closed", "logs");
  f.player.setStatus(PlayerStatus.NONE).setInterfaceId(-1);
  await f.click();
  assert.equal(f.bank.getAmount(id), 0);
  assert.deepEqual(f.player.getAttribute(attribute), [[id, 3]]);

  f.inventory.setItem(0, new Item(obj("forestry_kit"), 1));
  f.bank.setItem(0, item);
  const { OAK_LEAVES } = PluginManager.getCoreApi().ItemIdentifiers;
  f.player.setAttribute("storage-items:forestry-kit", [[OAK_LEAVES, 4]]);
  f.bank.open();
  await f.click();
  assert.equal(f.bank.getAmount(id), 0);
  assert.equal(f.bank.getAmount(OAK_LEAVES), 0);
  assert.deepEqual(f.player.getAttribute("storage-items:forestry-kit"), [[OAK_LEAVES, 4]]);
});

test("capacity and stack limits retain remainders without blocking a placeholder refill", async () => {
  const f = actor();
  const { attribute, id } = storage(f, "log-basket", "log_basket_open", "logs");
  PluginManager.emitCustomEvent("bank:set-deposit-locks", { player: f.player, locks: 1 });
  const lockQuery = { player: f.player };
  PluginManager.emitCustomEvent("bank:deposit-locks", lockQuery);
  assert.equal(lockQuery.settings.locks, 1, "the basket's inventory slot is locked");
  const oak = obj("oak_logs");
  const yew = obj("yew_logs");
  f.player.setAttribute(attribute, [[id, 3], [oak, 4], [yew, 2]]);
  f.bank.add(new Item(oak, MAX_STACK_AMOUNT - 1), false);
  f.bank.add(new Item(yew, 0), false);
  const api = PluginManager.createApi("BankEmptyCapacityTest");
  api.onCustomEvent(Bank.CAPACITY_EVENT, (event) => {
    if (event.player === f.player) event.capacity = 2;
  });
  await f.click();
  await f.click();
  assert.equal(f.bank.getAmount(id), 0);
  assert.equal(f.bank.getAmount(oak), MAX_STACK_AMOUNT);
  assert.equal(f.bank.getAmount(yew), 2);
  assert.deepEqual(f.player.getAttribute(attribute), [[id, 3], [oak, 3]]);
});

test("a bank policy veto preserves refused stacks and lets other containers empty", async () => {
  const f = actor();
  const { attribute, id: coal } = storage(f, "coal-bag", "coal_bag", "coal");
  const { HERB_SACK, GRIMY_RANARR_WEED } = ItemIdentifiers;
  const sack = new Item(HERB_SACK, 1, { "farming:stored": { [GRIMY_RANARR_WEED]: 4 } });
  f.inventory.setItem(1, sack);
  f.inventory.setItem(2, new Item(obj("log_basket_closed"), 1));
  const logs = obj("logs");
  f.player.setAttribute("storage-items:log-basket", [[logs, 5]]);
  const checked = [];
  PluginManager.createApi("BankEmptyItemPolicyTest").onCanBankItem((event) => {
    if (event.player !== f.player) return;
    const id = event.item.getId();
    if (id !== coal && id !== GRIMY_RANARR_WEED) return;
    checked.push(id);
    event.allow = false;
  });
  await f.click();
  assert.deepEqual(new Set(checked), new Set([coal, GRIMY_RANARR_WEED]));
  assert.equal(f.bank.getAmount(coal), 0);
  assert.equal(f.bank.getAmount(GRIMY_RANARR_WEED), 0);
  assert.equal(f.bank.getAmount(logs), 5);
  assert.deepEqual(f.player.getAttribute(attribute), [[coal, 3]]);
  assert.deepEqual(sack.getMetaValue("farming:stored"), { [GRIMY_RANARR_WEED]: 4 });
});

test("the bank button sends the updated bank snapshot without closing search", async (t) => {
  const f = actor();
  const { HERB_SACK, GRIMY_RANARR_WEED, PURE_ESSENCE } = ItemIdentifiers;
  f.inventory.setItem(0, new Item(HERB_SACK, 1, { "farming:stored": { [GRIMY_RANARR_WEED]: 4 } }));
  f.inventory.setItem(1, new Item(obj("rcu_pouch_small"), 1));
  f.player.setAttribute("runecrafting:pouches", { small: { amount: 3, type: 2, decay: 0 } });
  Bank.search(f.player, "ranarr");

  const session = f.player.getSession();
  const expected = encodeBankSnapshot(Bank.MAX_SLOTS, [
    { slot: 0, itemId: GRIMY_RANARR_WEED, quantity: 4 },
    { slot: 1, itemId: PURE_ESSENCE, quantity: 3 },
  ]);
  const opcode = expected[0];
  const snapshots = [];
  const send = session.sendClientPacket;
  t.mock.method(session, "sendClientPacket", function (packet) {
    if (packet[0] === opcode) snapshots.push(packet);
    return send.call(this, packet);
  });
  await f.click();

  assert.equal(f.player.isSearchingBank(), true);
  assert.equal(f.player.getSearchSyntax(), "ranarr");
  assert.deepEqual(snapshots.at(-1), expected);
});

test("the bank button respects free-world restrictions on members containers", async (t) => {
  const { WorldDefinition } = PluginManager.getCoreApi();
  t.mock.method(WorldDefinition, "isMembersWorld", () => false);
  require("../plugins/modes/FreeToPlay.plugin").register(PluginManager.createApi("BankEmptyFreeToPlayTest"));
  const f = actor();
  const attribute = "runecrafting:pouches";
  f.player.setAttribute(attribute, { small: { amount: 3, type: 2, decay: 0 } });
  f.inventory.setItem(0, new Item(obj("rcu_pouch_small"), 1));
  const { HERB_SACK, OPEN_HERB_SACK, SILKLINED_HERB_SACK, OPEN_SILKLINED_HERB_SACK, GRIMY_RANARR_WEED,
    LOOTING_BAG, COINS } = ItemIdentifiers;
  const sacks = [HERB_SACK, OPEN_HERB_SACK, SILKLINED_HERB_SACK, OPEN_SILKLINED_HERB_SACK].map((id) =>
    new Item(id, 1, { "farming:stored": { [GRIMY_RANARR_WEED]: 4 } }));
  sacks.forEach((sack, index) => f.inventory.setItem(index + 1, sack));
  const loot = new Item(LOOTING_BAG, 1, { lootingBag: [{ id: COINS, amount: 5 }] });
  f.inventory.setItem(5, loot);
  await f.click();
  assert.equal(f.bank.getAmount(obj("blankrune_high")), 0);
  assert.equal(f.player.getAttribute(attribute).small.amount, 3);
  assert.equal(f.bank.getAmount(GRIMY_RANARR_WEED), 0);
  for (const sack of sacks) assert.deepEqual(sack.getMetaValue("farming:stored"), { [GRIMY_RANARR_WEED]: 4 });
  assert.equal(f.bank.getAmount(COINS), 0);
  assert.deepEqual(loot.getMetaValue("lootingBag"), [{ id: COINS, amount: 5 }]);
});
