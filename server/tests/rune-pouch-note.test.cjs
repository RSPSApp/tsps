'use strict';
// Run after `yarn build`: node --test tests/rune-pouch-note.test.cjs
// Issue 4257: the Rune pouch note (24587), used on a banker or bank booth, becomes a Rune pouch
// (OSRS Wiki Rune_pouch_note), or says "You already have one of those." when one is owned.
const assert = require('node:assert/strict');
const path = require('node:path');
const { test, before } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(path.resolve(__dirname, '..'));
});

const { PluginManager } = require('../dist/plugins/PluginManager');
const { NpcDefinition } = require('../dist/game/definition/NpcDefinition');
const { Item } = require('../dist/game/model/Item');
const { Inventory } = require('../dist/game/model/container/impl/Inventory');
const { Bank } = require('../dist/game/model/container/impl/Bank');

const BANKER = 2897;
const NOTE = 24587;
const POUCH = 12791;

function register() {
  const hooks = {};
  const api = new Proxy(PluginManager.createApi('BankBooths'), {
    get(target, property) {
      if (typeof property === 'string' && /^on[A-Z]/.test(property)) {
        return (handler) => { (hooks[property] ??= []).push(handler); };
      }
      const value = target[property];
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  require('../plugins/objects/BankBooths.plugin').register(api);
  return hooks;
}

function makePlayer({ inventory = [], bank = [] } = {}) {
  const sender = new Proxy({}, { get: () => () => sender });
  const messages = [];
  const player = {
    messages,
    sendMessage: (message) => messages.push(message),
    getDialogueManager: () => ({ getCurrent: () => null, startDialogues() { messages.push('dialogue'); } }),
    getPacketSender: () => sender,
  };
  const container = new Inventory(player);
  inventory.forEach((item, slot) => { container.getItems()[slot] = item; });
  player.getInventory = () => container;
  // The real Bank, so ownership is judged by its own amount logic (placeholders are amount 0).
  const tab = new Bank(player).resetItems();
  bank.forEach((item, slot) => { tab.getItems()[slot] = item; });
  player.getBanks = () => [tab];
  return player;
}

function useOnBanker(hooks, player, slot = 0, itemId = NOTE) {
  const event = {
    player, definition: NpcDefinition.forId(BANKER), npcId: BANKER, target: {}, targetIndex: 1, interfaceId: 149,
    item: player.getInventory().forSlot(slot), itemId, slot, handled: false,
  };
  for (const handler of hooks.onItemOnNpc) if (!event.handled) handler(event); // the manager skips hooks once handled
  return event;
}

function useOnBooth(hooks, player, slot = 0, itemId = NOTE) {
  const event = {
    player, object: { getDefinition: () => ({ getName: () => 'Bank booth', getInteractions: () => [null, 'Bank', 'Collect'] }) }, objectId: 10355,
    item: player.getInventory().forSlot(slot), itemId, itemSlot: slot, handled: false,
  };
  for (const handler of hooks.onItemOnObject) if (!event.handled) handler(event);
  return event;
}

for (const [name, use] of [['banker', useOnBanker], ['bank booth', useOnBooth]]) {
  test(`the note used on a ${name} becomes a rune pouch`, () => {
    const player = makePlayer({ inventory: [new Item(NOTE, 1)] });
    const event = use(register(), player);
    assert.equal(event.handled, true);
    assert.equal(player.getInventory().getAmount(NOTE), 0);
    assert.equal(player.getInventory().getAmount(POUCH), 1);
    assert.deepEqual(player.messages, ['You exchange the promissory note.']);
  });

  test(`one note of a stack is exchanged at a ${name}`, () => {
    const player = makePlayer({ inventory: [new Item(NOTE, 3)] });
    use(register(), player);
    assert.equal(player.getInventory().getAmount(NOTE), 2);
    assert.equal(player.getInventory().getAmount(POUCH), 1);
  });

  test(`the note is kept at a ${name} when a pouch is carried`, () => {
    const player = makePlayer({ inventory: [new Item(NOTE, 1), new Item(POUCH, 1)] });
    const event = use(register(), player);
    assert.equal(event.handled, true);
    assert.equal(player.getInventory().getAmount(NOTE), 1);
    assert.equal(player.getInventory().getAmount(POUCH), 1);
    assert.deepEqual(player.messages, ['You already have one of those.']);
  });

  test(`the note is kept at a ${name} when a pouch is in the bank`, () => {
    const player = makePlayer({ inventory: [new Item(NOTE, 1)], bank: [new Item(POUCH, 1)] });
    use(register(), player);
    assert.equal(player.getInventory().getAmount(NOTE), 1);
    assert.equal(player.getInventory().getAmount(POUCH), 0);
    assert.deepEqual(player.messages, ['You already have one of those.']);
  });
}

for (const [name, use] of [['banker', useOnBanker], ['bank booth', useOnBooth]]) {
  test(`the looting bag note used on a ${name} becomes a looting bag, unless one is owned (Wiki)`, (t) => {
    const BAG_NOTE = 24585;
    const BAG = 11941;
    let owned = false;
    const emit = PluginManager.emitCustomEvent;
    t.mock.method(PluginManager, 'emitCustomEvent', function (event, payload) {
      if (event === 'looting-bag:owned') { payload.owned = owned; return undefined; }
      return emit.call(this, event, payload);
    });
    const hooks = register();
    const player = makePlayer({ inventory: [new Item(BAG_NOTE, 2)] });
    assert.equal(use(hooks, player, 0, BAG_NOTE).handled, true);
    assert.equal(player.getInventory().getAmount(BAG_NOTE), 1);
    assert.equal(player.getInventory().getAmount(BAG), 1);
    assert.equal(player.getInventory().getAmount(POUCH), 0);
    owned = true;
    assert.equal(use(hooks, player, 0, BAG_NOTE).handled, true);
    assert.equal(player.getInventory().getAmount(BAG_NOTE), 1);
    assert.equal(player.getInventory().getAmount(BAG), 1);
    assert.deepEqual(player.messages, ['You exchange the promissory note.', 'You already have one of those.']);
  });
}

test('a stack of notes in a full inventory is refused without losing a note', () => {
  const filler = Array.from({ length: 27 }, () => new Item(4151, 1));
  const player = makePlayer({ inventory: [new Item(NOTE, 2), ...filler] });
  useOnBanker(register(), player);
  assert.equal(player.getInventory().getAmount(NOTE), 2);
  assert.deepEqual(player.messages, ["You don't have enough inventory space."]);
});

for (const [name, use] of [['banker', useOnBanker], ['bank booth', useOnBooth]]) {
  test(`an empty pouch placeholder in the bank does not block the exchange at a ${name}`, () => {
    const player = makePlayer({ inventory: [new Item(NOTE, 1)], bank: [new Item(POUCH, 0)] });
    use(register(), player);
    assert.equal(player.getInventory().getAmount(NOTE), 0);
    assert.equal(player.getInventory().getAmount(POUCH), 1);
    assert.deepEqual(player.messages, ['You exchange the promissory note.']);
  });
}
