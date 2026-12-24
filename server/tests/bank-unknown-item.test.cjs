// Run after `yarn build`: node --test tests/bank-unknown-item.test.cjs
// An item the server has no definition for: a custom item whose plugin was removed. Banking it used to
// replace it with an entry without an id, so it was gone even once the plugin was back.
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { ItemDefinition } = require("../dist/game/definition/ItemDefinition");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { Item } = require("../dist/game/model/Item");
const { Bank } = require("../dist/game/model/container/impl/Bank");
const { ItemIdentifiers: I } = require("../dist/util/ItemIdentifiers");

const UNKNOWN = 63018, OTHER = 65016;
const CHANNEL = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };

before(async () => {
  await CachePipeline.initialize(process.cwd());
});

const banked = (player) => player.getBank(0).getValidItems().map((item) => [item.getId(), item.getAmount()]);

for (const [way, deposit] of [
  ["Deposit inventory", (player) => Bank.depositItems(player, player.getInventory(), true)],
  ["one slot at a time", (player) => {
    for (let slot = 0; slot < 3; slot++) player.getInventory().switchItem(player.getBank(0), player.getInventory().getItems()[slot].clone(), false, slot, false);
  }],
  ["by id", (player) => {
    for (const id of [UNKNOWN, OTHER, I.ABYSSAL_WHIP]) player.getInventory().switchItems(player.getBank(0), new Item(id, 1), false, false);
  }],
]) {
  test(`unknown items keep their ids when banked: ${way}`, () => {
    const player = new Player(new PlayerSession(CHANNEL));
    for (const id of [UNKNOWN, OTHER, I.ABYSSAL_WHIP]) player.getInventory().add(new Item(id, 1), false);
    deposit(player);
    assert.deepEqual(banked(player), [[UNKNOWN, 1], [OTHER, 1], [I.ABYSSAL_WHIP, 1]]);
    assert.equal(player.getInventory().getValidItems().length, 0);
  });
}

test("a note still banks as its item", () => {
  const note = ItemDefinition.forId(I.ABYSSAL_WHIP).getNoteId();
  assert.equal(ItemDefinition.unnotedId(note), I.ABYSSAL_WHIP);
  assert.equal(ItemDefinition.unnotedId(I.ABYSSAL_WHIP), I.ABYSSAL_WHIP);
});
