// Run after `yarn build`: node --test tests/container-two-stacks.test.cjs
// One id in two stacks of one container: taking more than the named slot holds must lower the total by what was taken.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { Item } = require("../dist/game/model/Item");
const { Bank } = require("../dist/game/model/container/impl/Bank");

const COINS = 995;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
});

/** A player with two coin stacks in the first bank tab and nothing in the inventory. */
function banker(first, second) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(1);
  player.setUsername("twostacks");
  player.getInventory().resetItems();
  const bank = player.getBank(0);
  bank.resetItems();
  bank.setItem(0, first);
  bank.setItem(1, second);
  return { player, bank, inventory: player.getInventory() };
}

test("a delete that needs both stacks takes from both", () => {
  const { bank } = banker(new Item(COINS, 100), new Item(COINS, 100));
  bank.deletedItem(new Item(COINS, 150), 0, false);
  assert.equal(bank.getAmount(COINS), 50);
});

test("a move that needs both stacks takes what it adds", () => {
  const { bank, inventory } = banker(new Item(COINS, 100), new Item(COINS, 100));
  bank.switchItem(inventory, new Item(COINS, 150), false, 0, false);
  assert.equal(inventory.getAmount(COINS), 150);
  assert.equal(bank.getAmount(COINS), 50);
});

test("a move keeps to stacks with the same metadata", () => {
  const { bank, inventory } = banker(new Item(COINS, 100), new Item(COINS, 100, { marked: true }));
  bank.switchItem(inventory, new Item(COINS, 150), false, 0, false);
  assert.equal(inventory.getAmount(COINS), 100);
  assert.equal(bank.getAmount(COINS), 100);
});

test("one stack is taken from as before", () => {
  const { bank, inventory } = banker(new Item(COINS, 100), new Item(-1, 0));
  bank.switchItem(inventory, new Item(COINS, 40), false, 0, false);
  assert.equal(inventory.getAmount(COINS), 40);
  assert.equal(bank.getAmount(COINS), 60);
});
