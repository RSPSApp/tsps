// Run after yarn build: node --test tests/random-event-rewards.test.cjs
// The shared reward helper against a real Inventory, whose add() clamps a stack at its maximum.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
require('../dist/game/cache/CachePipeline').CachePipeline.initialize();
const { Item } = require('../dist/game/model/Item');
const { Location } = require('../dist/game/model/Location');
const { Inventory } = require('../dist/game/model/container/impl/Inventory');
const { ItemIdentifiers: I } = require('../dist/util/ItemIdentifiers');
const Rewards = require('../plugins/npcs/random-events/Rewards.RandomEvents');

const MAX = 2_147_483_647;

function fixture() {
  const messages = [], drops = [], obtains = [];
  const player = { getUsername: () => 'RewardTest', getLocation: () => new Location(3222, 3218),
    sendMessage: text => messages.push(text), isPlayerBot: () => false,
    getPacketSender: () => ({ sendItemContainer() {}, sendRunEnergy() {} }) };
  const inventory = new Inventory(player); player.getInventory = () => inventory;
  const api = { core: { Item }, getItemOnGroundManager: () => ({
    registerLocation(owner, item, position, privateArea, options) { drops.push({ item, options }); } }),
    emitCustomEvent(name, event) { if (name === 'collection-log:obtain') obtains.push(event); } };
  return { player, inventory, messages, drops, obtains, api };
}

test('a reward that would overflow an existing stack is placed on the ground whole', () => {
  const f = fixture();
  f.inventory.add(new Item(I.COINS, MAX - 1));
  Rewards.give(f.api, f.player, [{ id: I.COINS, amount: 80 }]);
  assert.equal(f.inventory.getAmount(I.COINS), MAX - 1);
  assert.deepEqual(f.drops.map(drop => [drop.item.getId(), drop.item.getAmount(), drop.options.despawnDelay]),
    [[I.COINS, 80, Rewards.LIFETIME_TICKS]]);
  assert.deepEqual(f.messages, ['Your reward is: <col=ff0000>80</col> x <col=ff0000>Coins</col> - it has been placed <col=ff0000>on the ground</col>.']);
});

test('a reward that exactly fills an existing stack joins it', () => {
  const f = fixture();
  f.inventory.add(new Item(I.COINS, MAX - 80));
  Rewards.give(f.api, f.player, [{ id: I.COINS, amount: 80 }]);
  assert.equal(f.inventory.getAmount(I.COINS), MAX);
  assert.deepEqual(f.drops, []);
  assert.deepEqual(f.messages, ['Your reward is: <col=ff0000>80</col> x <col=ff0000>Coins</col>.']);
});


test('a random event reward is credited to the collection log once, even when it lands on the ground', () => {
  const f = fixture();
  f.inventory.add(new Item(I.COINS, MAX - 1));
  Rewards.give(f.api, f.player, [{ id: 6654, amount: 1 }, { id: I.COINS, amount: 80 }]);
  assert.deepEqual(f.obtains.map((event) => [event.itemId, event.amount]), [[6654, 1], [I.COINS, 80]]);
});

test('a dropped reward that players can trade is shown to others after 100 ticks, on the Exchange or not', () => {
  // The definition loader brings the Wiki's player-tradeability.
  require('../plugins/items/ItemDefinitionLoader.plugin').register({ log() {}, onPlayerLogin() {}, registerContentEndpoint() {} });
  const { ItemOnGroundManager } = require('../dist/game/entity/impl/grounditem/ItemOnGroundManager');
  const FLYER = 956, CAMO_TOP = 6654; // a mystery box's flyer; the Drill Demon's untradeable top
  assert.equal(new Item(FLYER, 1).isTradeable(), false, 'the flyer is not on the Exchange');

  function publicAfterReveal(id, options) {
    const f = fixture();
    f.player.getPrivateArea = () => null;
    f.api.getItemOnGroundManager = () => ItemOnGroundManager;
    for (let slot = 0; slot < 28; slot++) f.inventory.add(new Item(I.BRONZE_DAGGER));
    Rewards.give(f.api, f.player, [id], options);
    const [stack] = ItemOnGroundManager.ownedBy('RewardTest').filter(item => item.getItem().getId() === id);
    const other = { getUsername: () => 'Passer', getLocation: () => new Location(3222, 3219), getPrivateArea: () => null };
    const before = ItemOnGroundManager.canSee(other, stack);
    for (let tick = 0; tick <= ItemOnGroundManager.PUBLIC_REVEAL_DELAY; tick++) stack.process();
    const after = ItemOnGroundManager.canSee(other, stack);
    ItemOnGroundManager.deregister(stack);
    return [before, after];
  }

  assert.deepEqual(publicAfterReveal(FLYER), [false, true]);
  assert.deepEqual(publicAfterReveal(I.KEBAB), [false, true]);
  assert.deepEqual(publicAfterReveal(CAMO_TOP), [false, false]);
  assert.deepEqual(publicAfterReveal(I.STRANGE_FRUIT, { alwaysPrivate: true }), [false, false]);
});
