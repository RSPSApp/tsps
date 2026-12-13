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

let membersWorld = true;
const cache = {
  getEnumValues(id) {
    if (id === 2074) return new Map([[2076, 'quest_demonslayer']]);
    if (id === 2075) return new Map([[2077, 'quest_membersexample']]);
    if (id === 2076) return new Map([[0, 123], [1, 456]]);
    if (id === 2077) return new Map([[0, 789]]);
    return new Map();
  },
  getDbRowId: () => 25,
  getDbRow: () => ({ columns: new Map([[1, ['Demon Slayer']]]) }),
  getVarbitId: () => 5000,
};

const eventHandlers = new Map();
const api = {
  core: { CacheDefinitions: cache, WorldDefinition: { isMembersWorld: () => membersWorld } },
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
  // The item tasks (wiseoldman/Tasks.WiseOldMan.js), covered by wise-old-man.test.cjs.
  persistAttribute() {},
  onBeforeNpcInteraction() {},
};
WiseOldMan.register(api);
const {
  answerCondition, filterCapeOptions, questForRow, junkItemIds, clearBankItems, confirmRecycling,
  openRecycling, handleDialogueAction, handleRecyclingButton, handleRecyclingItem,
  CONFIRM_LAYER, REMOVE_SOUND,
} = WiseOldMan._test;

function playerWith(items, bankItems, interfaceId = 371) {
  const inventoryItems = new Map(items);
  const bank = new Map(bankItems);
  const messages = [];
  const packets = [];
  let currentInterface = interfaceId;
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
      sendInterfaceDisplayState: (id, hidden) => packets.push(['display', id, hidden]),
      sendSound: (...args) => packets.push(['sound', ...args]),
    }),
    setInterfaceId: (id) => { currentInterface = id; },
    getInterfaceId: () => currentInterface,
    sendMessage: (message) => messages.push(message),
  };
}

test('the Wise Old Man answers the members-world condition and hides cape options on F2P', () => {
  const event = { definition: { getName: () => 'Wise Old Man' }, text: 'If the player is in a members world:' };
  assert.equal(answerCondition(event), true);
  assert.equal(answerCondition({ ...event, text: 'If the player is in a F2P world:' }), false);
  assert.equal(answerCondition({ ...event, text: 'If the player has no inventory space:' }), null);

  membersWorld = false;
  const f2p = {
    definition: { getName: () => 'Wise Old Man' },
    options: [
      { text: 'Can I get another hood for my Quest Point Cape?' },
      { text: 'Can I buy a Quest Point Cape, please?' },
      { text: 'More...', steps: [{ type: 'choice', options: [{ text: 'Could you check my items for junk, please?' }] }] },
    ],
  };
  filterCapeOptions(f2p);
  assert.deepEqual(f2p.options.map((option) => option.text), ['More...']);
  assert.equal(f2p.direct, true);
  membersWorld = true;
  const members = {
    definition: { getName: () => 'Wise Old Man' },
    options: [{ text: 'Can I buy a Quest Point Cape, please?' }, { text: 'More...' }],
  };
  filterCapeOptions(members);
  assert.equal(members.options.length, 2);
});

test('junk items come from quest-complete cache enums and are cleared from the bank only', () => {
  assert.equal(questForRow('quest_demonslayer')?.key, 'demon_slayer');
  membersWorld = true;
  const player = playerWith([[123, 2], [999, 1]], [[456, 3], [999, 4], [789, 1]]);
  assert.deepEqual([...junkItemIds(player)].sort(), [123, 456, 789]);
  assert.equal(clearBankItems(player, junkItemIds(player)), 2);
  assert.equal(player.bank.get(456), 0);
  assert.equal(player.bank.get(789), 0);
  assert.equal(player.inventoryItems.get(123), 2, 'the interface clears the bank, not the inventory');
  assert.equal(player.inventoryItems.get(999), 1);
  assert.equal(player.bank.get(999), 4);

  membersWorld = false;
  assert.deepEqual([...junkItemIds(player)].sort(), [123, 456], 'the members quest enum is skipped on F2P');
  membersWorld = true;
});

test('the cleanup option opens the cache recycling interface behind the bank PIN', () => {
  const player = playerWith([], []);
  handleDialogueAction({
    player, definition: { getName: () => 'Wise Old Man' },
    action: 'open_interface', target: "Wise Old Man's Recycling Center",
  });
  assert.deepEqual(player.packets, [
    ['varbit', 5000, 0], ['bank'], ['interface', 371], ['display', CONFIRM_LAYER, true],
  ]);

  const locked = playerWith([], []);
  const guard = (request) => { request.locked = true; };
  eventHandlers.set('bank-pin:guard', [guard]);
  openRecycling(locked);
  assert.deepEqual(locked.packets, []);
  eventHandlers.delete('bank-pin:guard');
});

test('Remove All only reveals the confirm layer; Confirm clears the bank with message and sound', () => {
  const player = playerWith([[123, 2]], [[456, 3], [999, 4]]);
  player.packets.length = 0;
  assert.equal(handleRecyclingButton({ player, buttonId: (371 << 16) | 26 }), true);
  assert.deepEqual(player.packets, [['display', CONFIRM_LAYER, false]]);
  assert.equal(player.bank.get(456), 3, 'nothing is deleted before Confirm');

  player.packets.length = 0;
  assert.equal(handleRecyclingButton({ player, buttonId: (371 << 16) | 33 }), true);
  assert.equal(player.bank.get(456), 0);
  assert.equal(player.inventoryItems.get(123), 2);
  assert.match(player.messages.at(-1), /^You have removed 1 item\.$/);
  assert.deepEqual(player.packets, [['sound', REMOVE_SOUND, 1, 0], ['display', CONFIRM_LAYER, true]]);

  player.packets.length = 0;
  assert.equal(handleRecyclingButton({ player, buttonId: (371 << 16) | 34 }), true);
  assert.deepEqual(player.packets, [['display', CONFIRM_LAYER, true]]);
});

test('a second Confirm removes nothing and says nothing', () => {
  const player = playerWith([], [[456, 3]]);
  player.messages.length = 0;
  handleRecyclingButton({ player, buttonId: (371 << 16) | 33 });
  assert.match(player.messages[0], /^You have removed 1 item\.$/);
  handleRecyclingButton({ player, buttonId: (371 << 16) | 33 });
  assert.equal(player.messages.length, 1);
});

test('371 buttons and item ops do nothing while the interface is closed', () => {
  const player = playerWith([], [[456, 3]], -1);
  assert.equal(handleRecyclingButton({ player, buttonId: (371 << 16) | 26 }), false);
  assert.equal(handleRecyclingButton({ player, buttonId: (371 << 16) | 33 }), false);
  assert.equal(handleRecyclingItem({ player, groupId: 371, itemId: 456, action: 1 }), false);
  assert.equal(player.bank.get(456), 3);
  assert.equal(player.messages.length, 0);
  assert.deepEqual(player.packets, []);

  // Once open, the same handlers work.
  player.setInterfaceId(371);
  assert.equal(handleRecyclingButton({ player, buttonId: (371 << 16) | 33 }), true);
  assert.equal(player.bank.get(456), 0);
});

test('one junk item graphic clears every bank copy, but only from Remove', () => {
  const examined = playerWith([[123, 1]], []);
  assert.equal(handleRecyclingItem({ player: examined, groupId: 371, itemId: 123, action: 2 }), false);
  assert.equal(examined.inventoryItems.get(123), 1);

  const player = playerWith([[123, 3], [999, 1]], [[123, 2]]);
  const handled = handleRecyclingItem({ player, groupId: 371, itemId: 123, action: 1 });
  assert.equal(handled, true);
  assert.equal(player.inventoryItems.get(123), 3);
  assert.equal(player.bank.get(123), 0);
  assert.equal(player.inventoryItems.get(999), 1);
  assert.match(player.messages.at(-1), /^You have removed 1 item\.$/);
});

after(() => {
  QuestRuntime.questNamed = originalQuestNamed;
});
