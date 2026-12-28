// Run after `yarn build`: node --test tests/shared-bank-placeholders.test.cjs
const assert = require("node:assert/strict");
const { before, test } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { ItemDefinition } = require("../dist/game/definition/ItemDefinition");
const { Item } = require("../dist/game/model/Item");
const { Inventory } = require("../dist/game/model/container/impl/Inventory");
const { Bank } = require("../dist/game/model/container/impl/Bank");
const { PlayerStatus } = require("../dist/game/model/PlayerStatus");
const { PluginManager } = require("../dist/plugins/PluginManager");

const FAMILIES = require("../plugins/items/data/shared-bank-placeholders.json");

before(async () => {
  await require("../dist/game/cache/CachePipeline").CachePipeline.initialize(process.cwd());
});

const handlers = [];
require("../plugins/items/SharedBankPlaceholders.plugin").register({
  core: { Bank },
  onCustomEvent: (name, handler) => handlers.push([name, handler]),
});

function withPlugin(t) {
  const emit = PluginManager.emitCustomEvent;
  t.mock.method(PluginManager, "emitCustomEvent", function (name, event) {
    emit.call(this, name, event);
    for (const [wanted, handler] of handlers) if (wanted === name) handler(event);
  });
}

function createPlayer() {
  const messages = [];
  const sender = new Proxy({}, {
    get: (_, key) => (...args) => {
      if (key === "sendTypedMessage") messages.push(args[1]);
      return sender;
    },
  });
  const player = {
    messages,
    placeholders: true,
    getUsername: () => "test",
    getPacketSender: () => sender,
    getStatus: () => PlayerStatus.BANKING,
    getInterfaceId: () => Bank.MAIN_INTERFACE_ID,
    getCurrentBankTab: () => 0,
    isSearchingBank: () => false,
    isPlaceholders: () => player.placeholders === true,
    isPlayerBot: () => false,
    withdrawAsNote: () => false,
    insertModeReturn: () => false,
    getBankCustomQuantity: () => 0,
    getBankQuantityMode: () => 0,
    sendMessage: () => {},
  };
  player.inventory = new Inventory(player).resetItems();
  player.banks = Array.from({ length: Bank.TOTAL_BANK_TABS }, () => new Bank(player).resetItems());
  player.getInventory = () => player.inventory;
  player.getBank = (tab = 0) => player.banks[tab];
  player.setBank = (tab, bank) => { player.banks[tab] = bank; };
  return player;
}

test("every family lends a real cache placeholder to items that have none", (t) => {
  withPlugin(t);
  const seen = new Set();
  for (const { name, placeholderOf, items } of FAMILIES) {
    assert.ok(!seen.has(placeholderOf), `${placeholderOf} is listed twice`);
    seen.add(placeholderOf);
    assert.equal(CacheDefinitions.getItem(placeholderOf).name, name);
    assert.ok(ItemDefinition.forId(placeholderOf).getPlaceholderId() >= 0, name);
    for (const id of items) {
      assert.ok(!seen.has(id), `${id} is listed twice`);
      seen.add(id);
      assert.equal(ItemDefinition.forId(id).getPlaceholderId(), -1, `${id} has its own`);
      assert.equal(Bank.placeholderBankId(id), placeholderOf, `${id}`);
      assert.ok(Bank.sharesPlaceholder(placeholderOf, id), `${id}`);
    }
  }
});

test("observed and part-built forms resolve to the placeholder seen on live", (t) => {
  withPlugin(t);
  assert.equal(Bank.placeholderBankId(22486), 22325, "uncharged Scythe of Vitur");
  assert.equal(Bank.placeholderBankId(31095), 31097, "Avernic treads (pr)(et)");
  assert.equal(Bank.placeholderBankId(1829), 1823, "Waterskin(1)");
  assert.equal(Bank.placeholderBankId(31088), 31088, "the base treads keep their own");
});

test("a listed item's form leaves the family placeholder and refills that slot", (t) => {
  withPlugin(t);
  const player = createPlayer();
  const bank = player.getBank(0);
  bank.add(new Item(22486, 1), false);

  Bank.withdraw(player, 22486, 0, 1, 0);
  assert.equal(bank.getValidItems().length, 1);
  assert.equal(bank.getItems()[0].getId(), 22325, "the uncharged Scythe leaves the charged Scythe's placeholder");
  assert.equal(bank.getItems()[0].getAmount(), 0);
  assert.equal(Bank.displayItemId(bank.getItems()[0]), 22485);

  Bank.deposits(player, 22486, player.getInventory().getSlotForItemId(22486), 1);
  assert.equal(bank.getValidItems().length, 1, "the uncharged Scythe refills its family's placeholder");
  assert.equal(bank.getItems()[0].getId(), 22486);
  assert.equal(bank.getItems()[0].getAmount(), 1);

  bank.add(new Item(31095, 1), false);
  const slot = bank.getSlotForItemId(31095);
  Bank.withdraw(player, 31095, slot, 1, 0);
  assert.equal(bank.getItems()[slot].getId(), 31097, "Avernic treads (pr)(et) use the max placeholder");
  assert.equal(bank.getItems()[slot].getAmount(), 0);
  assert.equal(Bank.displayItemId(bank.getItems()[slot]), 31098);
});

const ALREADY = "You already have a placeholder for that item.";
const banked = (player) => player.banks.flatMap((bank, tab) =>
  bank.getValidItems().map((item) => `${tab}:${item.getId()}x${item.getAmount()}`));
const withdraw = (player, id, tab = 0) => Bank.withdraw(player, id,
  player.getBank(tab).getItems().findIndex((item) => item.getId() === id && item.getAmount() > 0), 1, tab);

test("a bank keeps one placeholder per family, whichever form is withdrawn second", (t) => {
  withPlugin(t);
  for (const [first, second, placeholder] of [[1825, 1827, 1823], [22325, 22486, 22325], [22486, 22325, 22325]]) {
    const player = createPlayer();
    player.getBank(0).add(new Item(first, 1), false);
    player.getBank(0).add(new Item(second, 1), false);
    withdraw(player, first);
    assert.deepEqual(player.messages, [], "the first form leaves the placeholder silently");
    withdraw(player, second);
    assert.deepEqual(banked(player), [`0:${placeholder}x0`], `${first} then ${second}`);
    assert.deepEqual(player.messages, [ALREADY]);
    assert.equal(player.getInventory().getAmount(second), 1);

    Bank.deposits(player, second, player.getInventory().getSlotForItemId(second), 1);
    assert.deepEqual(banked(player), [`0:${second}x1`], "either form refills the one placeholder");
  }
});

test("the family's placeholder counts from another tab, and part of a stack leaves nothing to say", (t) => {
  withPlugin(t);
  const player = createPlayer();
  player.getBank(0).add(new Item(1825, 1), false);
  player.getBank(1).add(new Item(1827, 2), false);
  player.getBank(1).add(new Item(995, 1), false);
  withdraw(player, 1825);
  withdraw(player, 1827, 1);
  assert.deepEqual(player.messages, [], "one of two is still banked");
  withdraw(player, 1827, 1);
  assert.deepEqual(banked(player), ["0:1823x0", "1:995x1"]);
  assert.deepEqual(player.messages, [ALREADY]);
});

test("an item with its own placeholder leaves one per stack, as live does for two abyssal tentacles", (t) => {
  withPlugin(t);
  const TENTACLE = 12006, PLACEHOLDER = 14006;
  const player = createPlayer();
  // Different charges keep the two tentacles in separate stacks; live leaves two placeholders
  // (rsprox 233/738 t147, t152; 233/771 t39, t383).
  player.getBank(0).add(new Item(TENTACLE, 1).setMetaValue("abyssal-tentacle", 10000), false);
  player.getBank(0).add(new Item(TENTACLE, 1).setMetaValue("abyssal-tentacle", 8858), false);
  assert.equal(player.getBank(0).getValidItems().length, 2);
  withdraw(player, TENTACLE);
  assert.deepEqual(player.messages, []);
  const second = player.getBank(0).getItems().findIndex((item) => item.getId() === TENTACLE && item.getAmount() > 0);
  Bank.withdraw(player, TENTACLE, second, 1, 0);
  assert.deepEqual(player.messages, []);
  assert.deepEqual(banked(player).sort(), [`0:${TENTACLE}x0`, `0:${TENTACLE}x0`]);
  assert.deepEqual(player.getBank(0).getItems().filter((item) => item.getId() >= 0 && item.getAmount() === 0)
    .map((item) => Bank.displayItemId(item)), [PLACEHOLDER, PLACEHOLDER]);
});
