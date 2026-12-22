const assert = require('node:assert/strict');
const { test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const QuestRuntime = require('../plugins/quests/QuestRuntime');
const attachQuestCape = require('../plugins/quests/QuestCape.QuestCape');

const answers = { quests: true, unfinished: null, diaries: true, equipmentRequirements: true };
const eventHandlers = new Map();
const api = new Proxy({
  core: PluginManager.getCoreApi(),
  getPluginConfig: (key, fallback) => key === "quests:equipment-requirements" ? answers.equipmentRequirements : fallback,
  emitCustomEvent(name, request) {
    if (name === 'quest:is-complete') request.complete = answers.quests && request.key !== answers.unfinished;
    else if (name === 'diary:all-complete') request.complete = answers.diaries;
    else for (const handler of eventHandlers.get(name) ?? []) handler(request);
  },
  onCustomEvent(name, handler) {
    eventHandlers.set(name, [...(eventHandlers.get(name) ?? []), handler]);
  },
}, { get: (target, key) => key in target ? target[key] : () => {} });

const canonicalRows = [
  { name: 'Animal Magnetism', type: 0, points: 1, subquests: 0 },
  { name: 'Ascent of Arceuus, The', type: 0, points: 1, subquests: 0 },
  { name: 'Recipe for Disaster', type: 0, points: 0, subquests: 1 },
  { name: 'Bear Your Soul', type: 1, points: 1, subquests: 0 },
  { name: '.', type: 0, points: 1, subquests: 0 },
].map(({ name, type, points, subquests }) => ({
  int(column) { return ({ 4: type, 17: points, 22: subquests })[column] ?? 0; },
  column() { return []; },
  string(column) { return column === 1 ? name : ''; },
}));
api.core.CacheDefinitions.getDbTableRows = (tableId) => tableId === 0 ? canonicalRows : [];
const registered = [
  { key: 'animal_magnetism', name: 'Animal Magnetism' },
  { key: 'ascent_of_arceuus', name: 'The Ascent of Arceuus' },
  { key: 'recipe_for_disaster', name: 'Recipe for Disaster' },
];
QuestRuntime.getRegisteredQuests = () => registered;
attachQuestCape(api);
const {
  allQuestsComplete, allDiariesComplete, onQuestCompleted, answerCapeRequirement, buyCape, sellCape, ownsCape,
  filterCapeMenu, answerCapeCondition, handleCapeAction, trimCape, untrimCape, removeInvalidCape,
} = attachQuestCape._test;

function playerWithInventory(coins = 99000, freeSlots = 1) {
  const items = [];
  const messages = [];
  const inventory = {
    getAmount: () => coins,
    getFreeSlots: () => freeSlots,
    deleteNumber(_id, amount) { coins -= amount; },
    adds(id, amount) { items.push([id, amount]); },
    refreshItems() {},
  };
  return {
    items, messages, inventory,
    getInventory: () => inventory,
    getEquipment: () => ({ refreshItems() {} }),
    sendMessage: (message) => messages.push(message),
  };
}

test('cape eligibility needs every main quest the server has', (t) => {
  t.after(() => { answers.unfinished = null; });
  assert.equal(allQuestsComplete({}), true);
  for (const { key } of registered) {
    answers.unfinished = key;
    assert.equal(allQuestsComplete({}), false, key);
  }
});

test('a miniquest does not count towards the cape', (t) => {
  t.after(() => { answers.unfinished = null; registered.pop(); });
  registered.push({ key: 'bear_your_soul', name: 'Bear Your Soul' });
  answers.unfinished = 'bear_your_soul';
  assert.equal(allQuestsComplete({}), true);
});

test('a cache quest counts only once the server has it', (t) => {
  const removed = registered.pop();
  t.after(() => { answers.unfinished = null; });
  assert.equal(allQuestsComplete({}), true);
  registered.push(removed);
  answers.unfinished = removed.key;
  assert.equal(allQuestsComplete({}), false);
});

test('cape eligibility fails closed for a duplicate quest and without any quest', () => {
  registered.push({ key: 'duplicate', name: 'The Ascent of Arceuus' });
  assert.equal(allQuestsComplete({}), false);
  registered.pop();
  const removed = registered.splice(0);
  assert.equal(allQuestsComplete({}), false);
  registered.push(...removed);
  assert.equal(allQuestsComplete({}), true);
});

test('trim asks whether every diary is complete', () => {
  assert.equal(allDiariesComplete({}), true);
  answers.diaries = false;
  assert.equal(allDiariesComplete({}), false);
  answers.diaries = true;
});

test('only the last main quest announces the cape', (t) => {
  t.after(() => { answers.unfinished = null; });
  const messages = [];
  const player = { sendMessage: (message) => messages.push(message) };
  answers.unfinished = 'recipe_for_disaster';
  onQuestCompleted({ player, quest: registered[0] });
  assert.deepEqual(messages, []);
  answers.unfinished = null;
  onQuestCompleted({ player, quest: registered[2] });
  assert.equal(messages.length, 1);
  assert.match(messages[0], /completed every quest/);
  onQuestCompleted({ player, quest: { key: 'bear_your_soul', name: 'Bear Your Soul' } });
  assert.equal(messages.length, 1, 'a miniquest finished later says nothing');
});

test('cape purchase requires every quest and accepts the freed coin slot', () => {
  const player = playerWithInventory();
  buyCape(player);
  assert.deepEqual(player.items, [[api.core.ItemIdentifiers.QUEST_POINT_CAPE, 1], [api.core.ItemIdentifiers.QUEST_POINT_HOOD, 1]]);
  assert.equal(player.inventory.getAmount(), 0);
  assert.deepEqual(player.messages, ['The Wise Old Man sells you a Quest point cape and hood for 99,000 coins.']);
});


test('cape purchase refuses an unfinished quest without taking coins', (t) => {
  t.after(() => { answers.unfinished = null; });
  answers.unfinished = 'recipe_for_disaster';
  const player = playerWithInventory();
  buyCape(player);
  assert.deepEqual(player.items, []);
  assert.equal(player.inventory.getAmount(), 99000);
  assert.match(player.messages[0], /complete every quest/);
});

function menuPlayer({ cape = false, purchased = false } = {}) {
  const ids = new Set([api.core.ItemIdentifiers.QUEST_POINT_CAPE, api.core.ItemIdentifiers.QUEST_POINT_CAPE_T_]);
  return {
    getInventory: () => ({ contains: (id) => cape && ids.has(id) }),
    getEquipment: () => ({ contains: () => false }),
    getBanks: () => [],
    getAttribute: (key) => key === attachQuestCape._test.PURCHASED_ATTRIBUTE ? (purchased || undefined) : undefined,
  };
}

function capeMenu(player) {
  return {
    player,
    definition: { getName: () => 'Wise Old Man' },
    options: [
      { text: 'Can I get another hood for my Quest Point Cape?' },
      { text: 'Can I buy a Quest Point Cape, please?' },
      { text: 'More...' },
    ],
  };
}

test('the Wise Old Man menu only shows cape options the player can use', () => {
  answers.quests = false;
  const newPlayer = menuPlayer();
  const newNotice = capeMenu(newPlayer);
  filterCapeMenu(newNotice);
  assert.deepEqual(newNotice.options.map((option) => option.text), ['More...']);

  const owner = menuPlayer({ cape: true });
  const ownerNotice = capeMenu(owner);
  filterCapeMenu(ownerNotice);
  assert.deepEqual(ownerNotice.options.map((option) => option.text), [
    'Can I get another hood for my Quest Point Cape?', 'More...',
  ]);

  answers.quests = true;
  const completeNotice = capeMenu(menuPlayer());
  filterCapeMenu(completeNotice);
  assert.deepEqual(completeNotice.options.map((option) => option.text), [
    'Can I buy a Quest Point Cape, please?', 'More...',
  ]);

  // The recording offers the hood, not the purchase, to a cape owner.
  const bothNotice = capeMenu(owner);
  filterCapeMenu(bothNotice);
  assert.deepEqual(bothNotice.options.map((option) => option.text), [
    'Can I get another hood for my Quest Point Cape?', 'More...',
  ]);

  // With no cape option left the More menu is taken directly instead of paging.
  answers.quests = false;
  const direct = capeMenu(menuPlayer());
  direct.options.at(-1).steps = [{ type: 'choice', options: [{ text: 'Could you check my items for junk, please?' }] }];
  filterCapeMenu(direct);
  assert.deepEqual(direct.options.map((option) => option.text), ['More...']);
  assert.equal(direct.direct, true);
  answers.quests = true;
});

test('a purchased quest cape allows a hood reissue after the cape is gone', () => {
  assert.equal(ownsCape(menuPlayer({ purchased: true })), true);
  assert.equal(ownsCape(menuPlayer()), false);
  assert.equal(ownsCape(menuPlayer({ cape: true })), true);
});

test('the transcript hand-outs reissue the hood and sell the cape with its hood', () => {
  answers.quests = true;
  const hoodPlayer = playerWithInventory(0, 1);
  const hoodEvent = {
    player: hoodPlayer, definition: { getName: () => 'Wise Old Man' },
    text: 'The Wise Old Man hands you a free hood.',
  };
  handleCapeAction(hoodEvent);
  assert.deepEqual(hoodPlayer.items, [[api.core.ItemIdentifiers.QUEST_POINT_HOOD, 1]]);
  assert.deepEqual(hoodEvent.box.items, [api.core.ItemIdentifiers.QUEST_POINT_HOOD]);

  const salePlayer = playerWithInventory();
  const saleEvent = {
    player: salePlayer, definition: { getName: () => 'Wise Old Man' },
    text: 'The Wise Old Man sells you a Quest Point Cape and a hood to wear with it.',
  };
  handleCapeAction(saleEvent);
  assert.deepEqual(salePlayer.items, [
    [api.core.ItemIdentifiers.QUEST_POINT_CAPE, 1], [api.core.ItemIdentifiers.QUEST_POINT_HOOD, 1],
  ]);
  assert.equal(salePlayer.inventory.getAmount(), 0);
  assert.deepEqual(saleEvent.box.items, [
    api.core.ItemIdentifiers.QUEST_POINT_CAPE, api.core.ItemIdentifiers.QUEST_POINT_HOOD,
  ]);
});

test('the transcript refuses a hood or cape without room, coins or quests', () => {
  answers.quests = true;
  const full = playerWithInventory(0, 0);
  const fullEvent = {
    player: full, definition: { getName: () => 'Wise Old Man' },
    text: 'The Wise Old Man hands you a free hood.',
  };
  handleCapeAction(fullEvent);
  assert.deepEqual(full.items, []);
  assert.equal(fullEvent.box, undefined);
  assert.equal(fullEvent.handled, true);
  // The transcript's own condition then speaks the refusal.
  assert.equal(answerCapeCondition({
    player: full, definition: { getName: () => 'Wise Old Man' },
    text: 'If the player has no inventory space:',
  }), true);

  // One free slot is enough: the hood fills it and no refusal follows.
  const oneSlot = playerWithInventory(0, 1);
  const oneSlotEvent = {
    player: oneSlot, definition: { getName: () => 'Wise Old Man' },
    text: 'The Wise Old Man hands you a free hood.',
  };
  handleCapeAction(oneSlotEvent);
  assert.deepEqual(oneSlot.items, [[api.core.ItemIdentifiers.QUEST_POINT_HOOD, 1]]);
  assert.equal(answerCapeCondition({
    player: oneSlot, definition: { getName: () => 'Wise Old Man' },
    text: 'If the player has no inventory space:',
  }), false);

  const noRoom = playerWithInventory(99000, 0);
  const noRoomEvent = {
    player: noRoom, definition: { getName: () => 'Wise Old Man' },
    text: 'The Wise Old Man sells you a Quest Point Cape and a hood to wear with it.',
  };
  handleCapeAction(noRoomEvent);
  assert.deepEqual(noRoom.items, []);
  assert.equal(noRoom.inventory.getAmount(), 99000);
  assert.equal(noRoomEvent.box, undefined);
  assert.match(noRoomEvent.steps[0].npc, /hold them now/);
  assert.equal(noRoomEvent.steps.at(-1).type, 'end');

  const noCoins = playerWithInventory(0, 1);
  const noCoinsEvent = {
    player: noCoins, definition: { getName: () => 'Wise Old Man' },
    text: 'The Wise Old Man sells you a Quest Point Cape and a hood to wear with it.',
  };
  handleCapeAction(noCoinsEvent);
  assert.deepEqual(noCoins.items, []);
  assert.match(noCoinsEvent.steps[0].player, /come back another time/i);
  assert.equal(noCoinsEvent.steps.at(-1).type, 'end');

  answers.quests = false;
  const missing = playerWithInventory();
  const missingEvent = {
    player: missing, definition: { getName: () => 'Wise Old Man' },
    text: 'The Wise Old Man sells you a Quest Point Cape and a hood to wear with it.',
  };
  handleCapeAction(missingEvent);
  assert.deepEqual(missing.items, []);
  assert.match(missingEvent.steps[0].npc, /complete every quest/);
  answers.quests = true;
});

test('the transcript conditions use real space and coin counts', () => {
  answers.quests = true;
  const full = playerWithInventory(0, 0);
  handleCapeAction({
    player: full, definition: { getName: () => 'Wise Old Man' },
    text: 'The Wise Old Man hands you a free hood.',
  });
  assert.equal(answerCapeCondition({
    player: full, definition: { getName: () => 'Wise Old Man' },
    text: 'If the player has no inventory space:',
  }), true);
  assert.equal(answerCapeCondition({
    player: playerWithInventory(0, 1), definition: { getName: () => 'Wise Old Man' },
    text: 'If the player has no inventory space:',
  }), false);
  assert.equal(answerCapeCondition({
    player: playerWithInventory(0, 0), definition: { getName: () => 'Wise Old Man' },
    text: 'If the player only has one or no inventory space open:',
  }), true);
  assert.equal(answerCapeCondition({
    player: playerWithInventory(99000, 1), definition: { getName: () => 'Wise Old Man' },
    text: 'If the player only has one or no inventory space open:',
  }), false);
  assert.equal(answerCapeCondition({
    player: playerWithInventory(0, 5), definition: { getName: () => 'Wise Old Man' },
    text: "If the player doesn't have enough coins:",
  }), true);
});

test('cape trim follows completed diary progress, not cape ownership', () => {
  let id = api.core.ItemIdentifiers.QUEST_POINT_CAPE;
  const item = { setId(next) { id = next; } };
  answers.diaries = false;
  trimCape({ player: playerWithInventory(), item, itemId: id });
  assert.equal(id, api.core.ItemIdentifiers.QUEST_POINT_CAPE);
  answers.diaries = true;
  answers.quests = false;
  trimCape({ player: playerWithInventory(), item, itemId: id });
  assert.equal(id, api.core.ItemIdentifiers.QUEST_POINT_CAPE_T_);
  answers.diaries = true;
  untrimCape({ player: playerWithInventory(), item, itemId: id });
  assert.equal(id, api.core.ItemIdentifiers.QUEST_POINT_CAPE);
  answers.diaries = true;
  answers.quests = true;
});

test('quest completion event fires once after the stage and rewards are applied', () => {
  const { registerQuest } = QuestRuntime;
  let completion;
  const questApi = new Proxy({
    emitCustomEvent(name, payload) {
      if (name === 'quest:completed') completion?.(payload);
    },
  }, { get: (target, key) => key in target ? target[key] : () => {} });
  const quest = registerQuest(questApi, {
    key: 'cape_event_test', name: 'Cape Event Test', varpId: 9100,
    completionValue: 2, questPoints: 1,
  });
  const attrs = new Map();
  const sender = new Proxy({}, { get: () => () => sender });
  const player = {
    getAttribute: (key) => attrs.get(key),
    setAttribute: (key, value) => attrs.set(key, value),
    getPacketSender: () => sender,
    getFrameUpdater: () => ({ clear() {} }),
    getInventory: () => ({ adds() {} }),
    sendMessage() {},
  };
  let count = 0;
  completion = ({ player: completedPlayer, key }) => {
    count++;
    assert.equal(completedPlayer, player);
    assert.equal(key, quest.key);
    assert.equal(quest.isComplete(player), true);
    assert.equal(attrs.get('quest.points'), 1);
  };
  assert.equal(quest.complete(player), true);
  assert.equal(quest.complete(player), false);
  assert.equal(count, 1);
});

test('cape use query is the shared fail-closed eligibility gate', () => {
  answers.quests = true;
  const request = { player: {} };
  answerCapeRequirement(request);
  assert.equal(request.canUse, true);
  answers.unfinished = 'recipe_for_disaster';
  const unfinished = { player: {} };
  answerCapeRequirement(unfinished);
  assert.equal(unfinished.canUse, false);
  answers.unfinished = null;
});


test('invalid equipped cape is banked or removed with appearance and bonuses refreshed', () => {
  const originalBonusManager = api.getBonusManager;
  let bonusRefreshes = 0;
  api.getBonusManager = () => ({ update: () => bonusRefreshes++ });
  answers.quests = false;
  const makePlayer = (mode, freeBankSlots) => {
    const cape = {
      getId: () => api.core.ItemIdentifiers.QUEST_POINT_CAPE,
      getAmount: () => 1,
      getDefinition: () => ({ isStackable: () => false }),
    };
    const slots = [];
    slots[api.core.Equipment.CAPE_SLOT] = cape;
    let removed = false;
    const equipment = {
      capacity: () => 14,
      getItems: () => slots,
      set(slot, item) { slots[slot] = item; removed = item.getId() < 0; },
      refreshItems() {},
    };
    const bank = {
      added: null,
      getFreeSlots: () => freeBankSlots,
      add(item) { this.added = item; },
      refreshItems() {},
    };
    let appearance = false;
    const player = {
      getHitpoints: () => 99,
      getEquipment: () => equipment,
      getInventory: () => ({ getAmount: () => 0, getEmptySlot: () => -1, full() {}, refreshItems() {} }),
      getBanks: () => freeBankSlots > 0 ? [bank] : [],
      getAttribute: (key) => key === 'ironman:mode' ? mode : undefined,
      getUpdateFlag: () => ({ flag(value) { appearance = value === api.core.Flag.APPEARANCE; } }),
      // The unequip refusal names the full inventory (EquipPacketListener.UNEQUIP_NO_SPACE_MESSAGE).
      sendMessage() {},
    };
    return { player, bank, removed: () => removed, appearance: () => appearance };
  };

  const standard = makePlayer('none', 1);
  removeInvalidCape({ player: standard.player });
  assert.ok(standard.bank.added);
  assert.equal(standard.removed(), true);
  assert.equal(standard.appearance(), true);

  const fullBank = makePlayer('none', 0);
  removeInvalidCape({ player: fullBank.player });
  assert.equal(fullBank.bank.added, null);
  assert.equal(fullBank.removed(), true);
  assert.equal(fullBank.appearance(), true);

  const ultimate = makePlayer('ultimate', 1);
  removeInvalidCape({ player: ultimate.player });
  assert.equal(ultimate.bank.added, null);
  assert.equal(ultimate.removed(), true);
  assert.equal(ultimate.appearance(), true);
  assert.equal(bonusRefreshes, 3);
  answers.quests = true;
  api.getBonusManager = originalBonusManager;
});

test('Quest point cape skillcape emote requires every quest and uses its cache animation', () => {
  const { resolveSkillcapeEmote, resolveEmote } = require('../plugins/interface/Emotes.plugin')._test;
  const cape = { getId: () => api.core.ItemIdentifiers.QUEST_POINT_CAPE_T_, getDefinition: () => ({ getName: () => 'Quest point cape (t)' }) };
  const slots = [];
  slots[api.core.Equipment.CAPE_SLOT] = cape;
  const player = { getEquipment: () => ({ getItems: () => slots }) };
  answers.quests = true;
  assert.deepEqual(resolveSkillcapeEmote(player, api), { sequence: 4945, graphic: 816, stallTicks: 15 });
  answers.quests = false;
  assert.equal(resolveSkillcapeEmote(player, api), undefined);
  answers.quests = true;
  let musicUnlocked = false;
  const musicApi = new Proxy({
    core: api.core,
    emitCustomEvent(name, request) {
      if (name === 'music:air-guitar-unlocked') request.unlocked = musicUnlocked;
    },
  }, { get: (target, key) => key in target ? target[key] : () => {} });
  assert.equal(resolveEmote(player, 44, 1, musicApi), undefined);
  musicUnlocked = true;
  assert.deepEqual(resolveEmote(player, 44, 1, musicApi), { sequence: 4751, graphic: 1239 });
  const musicCape = { getId: () => api.core.ItemIdentifiers.MUSIC_CAPE };
  slots[api.core.Equipment.CAPE_SLOT] = musicCape;
  musicUnlocked = false;
  assert.equal(resolveSkillcapeEmote(player, musicApi), undefined);
  musicUnlocked = true;
  assert.deepEqual(resolveSkillcapeEmote(player, musicApi), { sequence: 4751, graphic: 1239 });
});

test('disabled requirements keep an unearned cape equipped without bypassing purchase eligibility', () => {
  answers.quests = false;
  try {
    answers.equipmentRequirements = false;
    const player = {};
    const event = { player, item: { getId: () => api.core.ItemIdentifiers.QUEST_POINT_CAPE }, allow: true };
    attachQuestCape._test.canEquip(event);
    assert.equal(event.allow, true);
    removeInvalidCape({ player }); // No equipment access or removal when bypassed.
    assert.equal(allQuestsComplete(player), false);
  } finally {
    answers.quests = true;
    answers.equipmentRequirements = true;
  }
});
