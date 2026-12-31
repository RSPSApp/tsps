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

test("a move takes no more than the destination has room for", () => {
  const { bank, inventory } = banker(new Item(COINS, 100), new Item(COINS, 100));
  inventory.setItem(0, new Item(COINS, 2147483647 - 100));
  bank.switchItem(inventory, new Item(COINS, 150), false, 0, false);
  assert.equal(inventory.getAmount(COINS), 2147483647);
  assert.equal(bank.getAmount(COINS), 100);
});

test("a move of single items stops at the free slots", () => {
  const LOBSTER = 379;
  const { bank, inventory } = banker(new Item(LOBSTER, 3), new Item(LOBSTER, 3));
  for (let slot = 3; slot < inventory.capacity(); slot++) inventory.setItem(slot, new Item(COINS, 1));
  bank.switchItem(inventory, new Item(LOBSTER, 5), false, 0, false);
  assert.equal(inventory.getAmount(LOBSTER), 3);
  assert.equal(bank.getAmount(LOBSTER), 3);
});

test("a request that is one of the stored stacks loses nothing", () => {
  const second = new Item(COINS, 100);
  const { bank, inventory } = banker(new Item(COINS, 40), second);
  bank.switchItem(inventory, second, false, 0, false);
  assert.equal(bank.getAmount(COINS) + inventory.getAmount(COINS), 140);
  assert.equal(inventory.getAmount(COINS), 100);

  const again = new Item(COINS, 100);
  const next = banker(new Item(COINS, 40), again);
  next.bank.deletedItem(again, 0, false);
  assert.equal(next.bank.getAmount(COINS), 40);
});

test("what arrives keeps the metadata of the stacks it came from", () => {
  const { bank, inventory } = banker(new Item(COINS, 100, { marked: true }), new Item(COINS, 100, { marked: true }));
  bank.switchItem(inventory, new Item(COINS, 150), false, 0, false);
  assert.equal(inventory.getAmount(COINS), 150);
  assert.deepEqual(inventory.getItems()[0].getMeta(), { marked: true });
});

/** Coins in two inventory slots, and whatever the first bank tab starts with. */
function depositor(first, second, held) {
  const made = banker(held ?? new Item(-1, 0), new Item(-1, 0));
  made.inventory.setItem(0, first);
  made.inventory.setItem(1, second);
  return made;
}
const total = ({ bank, inventory }, id) => bank.getAmount(id) + inventory.getAmount(id);

test("a partial deposit of a stored stack loses nothing", () => {
  const second = new Item(COINS, 100);
  const made = depositor(new Item(COINS, 40), second, new Item(COINS, 2147483647 - 30));
  const before = total(made, COINS);
  made.inventory.switchItem(made.bank, second, false, 0, false);
  assert.equal(total(made, COINS), before);
  assert.equal(made.bank.getAmount(COINS), 2147483647);
});

test("a refused deposit leaves the stored stack as it was", () => {
  const second = new Item(COINS, 100);
  const made = depositor(new Item(COINS, 40), second, new Item(COINS, 2147483647));
  made.inventory.switchItem(made.bank, second, false, 0, false);
  assert.equal(second.getAmount(), 100);
  assert.equal(made.inventory.getAmount(COINS), 140);
});

test("a deposit of a stored banknote leaves what stays behind as notes", () => {
  const { ItemDefinition } = require("../dist/game/definition/ItemDefinition");
  const NOTE = ItemDefinition.forId(1515).getNoteId(); // yew logs
  const second = new Item(NOTE, 100);
  const made = depositor(new Item(NOTE, 40), second, new Item(1515, 2147483647 - 30));
  made.inventory.switchItem(made.bank, second, false, 0, false);
  assert.equal(made.bank.getAmount(1515), 2147483647);
  assert.equal(made.inventory.getAmount(NOTE), 110);
});

test("room for a deposit is measured with the selected stack's metadata", () => {
  const made = depositor(new Item(COINS, 100, { marked: true }), new Item(-1, 0), new Item(COINS, 2147483647));
  made.inventory.switchItem(made.bank, new Item(COINS, 100), false, 0, false);
  assert.equal(made.bank.getAmount(COINS), 2147483647 + 100);
  assert.equal(made.inventory.getAmount(COINS), 0);
});

/** An inventory with no free slot, whose only coins carry other metadata than the bank's. */
function fullInventory() {
  const made = banker(new Item(COINS, 100), new Item(-1, 0));
  made.inventory.setItem(0, new Item(COINS, 5, { marked: true }));
  for (let slot = 1; slot < made.inventory.capacity(); slot++) made.inventory.setItem(slot, new Item(379, 1));
  return made;
}

for (const [name, amount] of [["part of a slot", 40], ["exactly the slot", 100]]) {
  test(`a full inventory with another stack of the id takes nothing: ${name}`, () => {
    const made = fullInventory();
    made.bank.switchItem(made.inventory, new Item(COINS, amount), false, 0, false);
    assert.equal(made.bank.getAmount(COINS), 100);
    assert.equal(made.inventory.getAmount(COINS), 5);
  });
}

test("a move from one slot takes no more than the matching stack has room for", () => {
  const { bank, inventory } = banker(new Item(COINS, 100), new Item(-1, 0));
  inventory.setItem(0, new Item(COINS, 2147483647 - 30));
  bank.switchItem(inventory, new Item(COINS, 40), false, 0, false);
  assert.equal(inventory.getAmount(COINS), 2147483647);
  assert.equal(bank.getAmount(COINS), 70);
});

const WHOLE_LOBSTER = 379;
for (const first of [0, 1]) {
  test(`individual items each keep their metadata, starting from slot ${first}`, () => {
    for (const into of ["bank", "inventory"]) {
      const { bank, inventory } = banker(new Item(-1, 0), new Item(-1, 0));
      inventory.setItem(0, new Item(WHOLE_LOBSTER, 1, { charges: 1 }));
      inventory.setItem(1, new Item(WHOLE_LOBSTER, 1, { charges: 2 }));
      const to = into === "bank" ? bank : banker(new Item(-1, 0), new Item(-1, 0)).inventory;
      inventory.switchItem(to, new Item(WHOLE_LOBSTER, 2), false, first, false);
      assert.equal(inventory.getAmount(WHOLE_LOBSTER), 0, into);
      const arrived = to.getItems().filter((held) => held.getId() === WHOLE_LOBSTER);
      assert.deepEqual(arrived.map((held) => [held.getAmount(), held.getMeta().charges]).sort((a, b) => a[1] - b[1]), [[1, 1], [1, 2]], into);
    }
  });
}
