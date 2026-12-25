const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { Item } = require("../dist/game/model/Item");
const NpcDrops = require("../plugins/npcs/NpcDrops.plugin");

before(async () => CachePipeline.initialize(require("node:path").resolve(__dirname, "..")));

const grounded = [];
const noop = () => undefined;
NpcDrops.register(new Proxy({
  core: {},
  getItemOnGroundManager: () => ({ registerLocation: (_player, item) => grounded.push({ id: item.getId(), amount: item.getAmount() }) }),
}, { get: (target, key) => (key in target ? target[key] : noop) }));

const Monsters = require("../plugins/minigames/gauntlet/Monsters.Gauntlet");
const Items = require("../plugins/minigames/gauntlet/Items.Gauntlet");

for (const [mode, rat] of [["regular", 9026], ["corrupted", 9040]]) {
  for (const [bag, initial, collected] of [
    ["open", 0, 27], ["full", 0, 0], ["full", 3, 27], ["full", 2147483640, 7],
  ]) {
    test(`${mode} monster shards with ${bag} bag and ${initial} shards (#8954)`, () => {
      grounded.length = 0;
      const player = new Player(new PlayerSession({ kind: "test", isOpen: () => true, send: () => true,
        close() {}, onData() {}, onError() {}, onClose() {} }));
      const inventory = player.getInventory();
      const { shards, frame } = Items.itemsFor(mode);
      if (initial) inventory.adds(shards, initial);
      if (bag === "full") {
        for (let slot = initial ? 1 : 0; slot < 28; slot++) inventory.setItem(slot, new Item(1511, 1));
      }
      // First weak kill guarantees a frame. Roll 24 base shards and 3 bonus shards.
      const rolls = [0.4, 0.5, 0];
      const drops = Monsters.rollDrops({ mode, kills: {} }, player, rat, () => rolls.shift());
      NpcDrops.__internals.placeDrops(player, drops, null);
      assert.equal(inventory.getAmount(shards), initial + collected);
      assert.deepEqual(grounded.filter(d => d.id !== shards), [{ id: frame, amount: 1 }]);
      assert.equal(grounded.reduce((n, d) => n + (d.id === shards ? d.amount : 0), 0), 27 - collected);
      // Placement must leave the full roll for the loot tracker.
      assert.deepEqual(drops.filter(d => d.itemId === shards).map(d => d.amount), [24, 3]);
    });
  }
}
