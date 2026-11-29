const assert = require('node:assert/strict');
const { test, after } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const QuestRuntime = require('../plugins/quests/QuestRuntime');
const WiseOldMan = require('../plugins/npcs/WiseOldMan.plugin');

const originalQuestNamed = QuestRuntime.questNamed;
QuestRuntime.questNamed = (name) => /^demonslayer$/i.test(String(name).replace(/[^a-z]/gi, ''))
  ? { key: 'demon_slayer', name: 'Demon Slayer' }
  : originalQuestNamed(name);

const cache = {
  getEnumValues(id) {
    if (id === 2074) return new Map([[2076, 'quest_demonslayer']]);
    if (id === 2075) return new Map();
    if (id === 2076) return new Map([[0, 123], [1, 456]]);
    return new Map();
  },
  getDbRowId: () => 25,
  getDbRow: () => ({ columns: new Map([[1, ['Demon Slayer']]]) }),
  getVarbitId: () => 5000,
};

const eventHandlers = new Map();
const api = {
  core: { CacheDefinitions: cache, WorldDefinition: { isMembersWorld: () => true } },
  emitCustomEvent(name, request) {
    if (name === 'quest:is-complete') request.complete = true;
    for (const handler of eventHandlers.get(name) || []) handler(request);
  },
  onCustomEvent(name, handler) {
    eventHandlers.set(name, [...(eventHandlers.get(name) || []), handler]);
  },
  onNpcDialogueCondition() {},
  onInterfaceActionButton() {},
  onInterfaceActionClick() {},
};
WiseOldMan.register(api);
const {
  answerCondition, questForRow, junkItemIds, removeJunk, openRecycling, handleDialogueAction,
  handleRecyclingButton, handleRecyclingItem,
} = WiseOldMan._test;

function playerWith(items, bankItems) {
  const inventoryItems = new Map(items);
  const bank = new Map(bankItems);
  const messages = [];
  const packets = [];
  const inventory = {
    getAmount: (id) => inventoryItems.get(id) || 0,
    deleteNumber(id, amount) {
      inventoryItems.set(id, Math.max(0, (inventoryItems.get(id) || 0) - amount));
    },
    refreshItems() {},
  };
  const bankTab = {
    getAmount: (id) => bank.get(id) || 0,
    deleteNumber(id, amount) {
      bank.set(id, Math.max(0, (bank.get(id) || 0) - amount));
    },
    refreshItems() {},
  };
  return {
    inventoryItems, bank, messages, packets,
    getInventory: () => inventory,
    getBanks: () => [bankTab],
    getBank: () => ({ refreshItems() {} }),
    getPacketSender: () => ({
      sendVarbit: (...args) => packets.push(['varbit', ...args]),
      sendBankSnapshot: () => packets.push(['bank']),
      sendInterface: (id) => packets.push(['interface', id]),
    }),
    setInterfaceId() {},
    sendMessage: (message) => messages.push(message),
  };
}

test('the Wise Old Man answers the members-world condition', () => {
  const event = { definition: { getName: () => 'Wise Old Man' }, text: 'If the player is in a members world:' };
  assert.equal(answerCondition(event), true);
  assert.equal(answerCondition({ ...event, text: 'If the player is in a F2P world:' }), false);
  assert.equal(answerCondition({ ...event, text: 'If the player has no inventory space:' }), null);
});

test('junk items come from quest-complete cache enums and are cleared from inventory and bank', () => {
  assert.equal(questForRow('quest_demonslayer')?.key, 'demon_slayer');
  const player = playerWith([[123, 2], [999, 1]], [[456, 3], [999, 4]]);
  assert.deepEqual([...junkItemIds(player)].sort(), [123, 456]);
  assert.equal(removeJunk(player), 5);
  assert.equal(player.inventoryItems.get(123), 0);
  assert.equal(player.bank.get(456), 0);
  assert.equal(player.inventoryItems.get(999), 1);
  assert.equal(player.bank.get(999), 4);
  assert.match(player.messages[0], /clears 5 junk items/);
});

test('the cleanup option and Remove All button open the cache recycling interface', () => {
  const player = playerWith([], []);
  handleDialogueAction({
    player, definition: { getName: () => 'Wise Old Man' },
    action: 'open_interface', target: "Wise Old Man's Recycling Center",
  });
  assert.deepEqual(player.packets, [
    ['varbit', 5000, 0], ['bank'], ['interface', 371],
  ]);
  player.packets.length = 0;
  const handled = handleRecyclingButton({ player, buttonId: (371 << 16) | 26 });
  assert.equal(handled, true);
  assert.deepEqual(player.packets, [
    ['varbit', 5000, 0], ['bank'], ['interface', 371],
  ]);
  openRecycling(player);
  assert.deepEqual(player.packets.at(-1), ['interface', 371]);
});

test('one junk item graphic clears every copy of that item, but only from Remove', () => {
  const examined = playerWith([[123, 1]], []);
  assert.equal(handleRecyclingItem({ player: examined, groupId: 371, itemId: 123, action: 2 }), false);
  assert.equal(examined.inventoryItems.get(123), 1);

  const player = playerWith([[123, 3], [999, 1]], [[123, 2]]);
  const handled = handleRecyclingItem({ player, groupId: 371, itemId: 123, action: 1 });
  assert.equal(handled, true);
  assert.equal(player.inventoryItems.get(123), 0);
  assert.equal(player.bank.get(123), 0);
  assert.equal(player.inventoryItems.get(999), 1);
  assert.match(player.messages.at(-1), /clears 5 junk items/);
  assert.deepEqual(player.packets.at(-1), ['interface', 371]);
});

after(() => {
  QuestRuntime.questNamed = originalQuestNamed;
});
