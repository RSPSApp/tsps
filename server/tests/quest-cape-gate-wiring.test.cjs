// Run after `yarn build`: node --test tests/quest-cape-gate-wiring.test.cjs
// The every-quest check against the real cache and the real quest registry, with every plugin loaded,
// and the capes it gates clicked through the item-action listener. A main quest with no definition here
// keeps the check at no, so the tests of a yes add stand-ins for those. quest-cape.test.cjs covers the
// check against a made-up catalogue.
const assert = require('node:assert/strict');
const path = require('node:path');
const { after, before, test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();

const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { ItemActionPacketListener } = require('../dist/net/packet/impl/ItemActionPacketListener');
const QuestRuntime = require('../plugins/quests/QuestRuntime');
const { canonicalQuestName, countsTowardsCape, getRequiredQuestNames } = require('../plugins/quests/QuestCape.QuestCape')._test;
const { NEEDS_QUESTS } = require('../plugins/achievements/diaries/CapeOptions.AchievementDiaries')._test;

// Cache DB table `quest`: the name and type columns; type 1 is a miniquest.
const QUEST_TABLE_ID = 0;
const NAME_COLUMN = 1;
const TYPE_COLUMN = 4;
const MINIQUEST = 1;
const EVERY_QUEST = /You have completed every quest/;
const STAND_IN = 'stand-in:';
const definedQuests = QuestRuntime.getRegisteredQuests;

let core;
const oldBots = process.env.DISABLE_PLAYER_BOTS;
before(async () => {
  process.env.DISABLE_PLAYER_BOTS = '1';
  const root = path.resolve(__dirname, '..');
  await CachePipeline.initialize(root);
  PluginManager.loadFromDirectory(path.join(root, 'plugins'));
  core = PluginManager.getCoreApi();
  core.RegionManager.init();
  // QuestRuntime answers only for its own quests, so a stand-in's completion is answered here.
  PluginManager.createApi('QuestCapeGateWiringTest').onCustomEvent('quest:is-complete', (request) => {
    if (String(request?.key).startsWith(STAND_IN)) request.complete = true;
  });
  // A worn swap reaches the Warped sceptre's equipment:changed listener, which its startup sets up.
  for (const hook of PluginManager.serverStartupHooks) if (hook.pluginName === 'WarpedSceptre') hook.handler({});
});
after(() => {
  if (oldBots === undefined) delete process.env.DISABLE_PLAYER_BOTS;
  else process.env.DISABLE_PLAYER_BOTS = oldBots;
});

const mainQuests = () => definedQuests().filter(countsTowardsCape);
const miniquests = () => definedQuests().filter((quest) => !countsTowardsCape(quest));
const finish = (player, quest) => quest.setStage(player, quest.completionValue ?? 2);

/** The cache's main quests with no definition here. */
function missingQuests() {
  const defined = new Set(definedQuests().map((quest) => canonicalQuestName(quest.name)));
  return getRequiredQuestNames().filter((name) => !defined.has(canonicalQuestName(name)));
}

/** Registers a completed stand-in for each missing main quest except `without`, for one test. */
function defineMissingQuests(t, without) {
  const standIns = missingQuests().filter((name) => name !== without).map((name) => ({ key: STAND_IN + name, name }));
  return t.mock.method(QuestRuntime, 'getRegisteredQuests', () => [...definedQuests(), ...standIns]);
}

/** A player in Lumbridge with every main quest defined here done and no miniquest, and the messages it is sent. */
function questPlayer(t) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  t.after(() => {
    try {
      player.closeInterruptibleInterfaces();
      core.GameConstants.PLAYER_PERSISTENCE.cancelRequestedSave(player);
      core.TaskManager.cancelTasks(player);
    } finally { player.setRegistered(false); }
  });
  player.setAttribute('bot-skip-persistence', true);
  player.setIndex(1901);
  player.setUsername('questcapegate');
  player.setRegistered(true);
  player.setLocation(new core.Location(3222, 3218, 0));
  player.needsPlacement = false;
  for (const quest of mainQuests()) finish(player, quest);
  const messages = [];
  t.mock.method(player.getPacketSender(), 'sendMessage', (text) => { messages.push(text); return player.getPacketSender(); });
  return { player, messages };
}

function canUse(player) {
  const request = { player, canUse: false };
  PluginManager.emitCustomEvent('quest-cape:can-use', request);
  return request.canUse;
}

test('every registered quest is a main quest or a miniquest in the cache', () => {
  // A quest whose name matches no cache row would silently stop counting towards the cape.
  const miniquestNames = new Set(core.CacheDefinitions.getDbTableRows(QUEST_TABLE_ID)
    .filter((row) => row.int(TYPE_COLUMN) === MINIQUEST)
    .map((row) => canonicalQuestName(row.string(NAME_COLUMN))));
  assert.ok(mainQuests().length > 0);
  assert.deepEqual(miniquests().map((quest) => quest.name).filter((name) => !miniquestNames.has(canonicalQuestName(name))), []);
});

test('a main quest with no definition here keeps the every-quest check at no', (t) => {
  const { player } = questPlayer(t);
  const missing = missingQuests();
  assert.equal(canUse(player), missing.length === 0, `missing: ${missing.join(', ')}`);
  for (const name of missing) {
    const mocked = defineMissingQuests(t, name);
    assert.equal(canUse(player), false, name);
    mocked.mock.restore();
  }
  // The same for a quest that is built, so this still checks the rule once none is missing.
  defineMissingQuests(t);
  assert.equal(canUse(player), true);
  const all = QuestRuntime.getRegisteredQuests();
  t.mock.method(QuestRuntime, 'getRegisteredQuests', () => all.filter((quest) => quest.key !== 'cooks_assistant'));
  assert.equal(canUse(player), false);
});

test('the every-quest check passes with every main quest done, and no miniquest', (t) => {
  defineMissingQuests(t);
  const { player } = questPlayer(t);
  assert.ok(miniquests().length > 0);
  assert.ok(miniquests().every((quest) => !quest.isComplete(player)));
  assert.equal(canUse(player), true);
  for (const quest of mainQuests()) {
    const stage = quest.getStage(player);
    quest.setStage(player, 0);
    assert.equal(canUse(player), false, quest.name);
    quest.setStage(player, stage);
  }
  assert.equal(canUse(player), true);
});

test('the last main quest announces the cape once, and a later miniquest does not', (t) => {
  defineMissingQuests(t);
  const { player, messages } = questPlayer(t);
  const announced = () => messages.filter((message) => EVERY_QUEST.test(message)).length;
  const last = mainQuests().find((quest) => quest.key === 'cooks_assistant');
  const miniquest = miniquests().find((quest) => quest.key === 'curse_of_the_empty_lord');
  const quietly = { scroll: false, announce: false, prompts: false };
  last.setStage(player, 0);
  assert.equal(last.complete(player, quietly), true);
  assert.equal(announced(), 1);
  assert.equal(miniquest.complete(player, quietly), true);
  assert.equal(announced(), 1);
});

test('Trim swaps the Achievement diary cape, carried and worn, once every quest is done', (t) => {
  defineMissingQuests(t);
  const { player, messages } = questPlayer(t);
  // A hook that throws is caught and logged; none may throw for these clicks.
  const errors = [];
  t.mock.method(console, 'error', (...args) => { errors.push(args.map(String).join(' ')); });
  const CAPE = core.ItemIdentifiers.ACHIEVEMENT_DIARY_CAPE;
  const TRIMMED = core.ItemIdentifiers.ACHIEVEMENT_DIARY_CAPE_T_;
  const INVENTORY = core.Inventory.INTERFACE_ID;
  const WORN = core.Equipment.INVENTORY_INTERFACE_ID;
  const SLOT = core.Equipment.CAPE_SLOT;
  const inventoryOp = (id, option) => core.CacheDefinitions.getItem(id).inventoryActions.indexOf(option) + 1;
  const click = (interfaceId, id, slot, clickType) => ItemActionPacketListener.handleAction(player, interfaceId, id, slot, clickType);
  const carried = () => player.getInventory().getItems()[0].getId();
  const worn = () => player.getEquipment().getItems()[SLOT].getId();

  player.getInventory().setItem(0, new core.Item(CAPE, 1));
  assert.equal(click(INVENTORY, CAPE, 0, inventoryOp(CAPE, 'Trim')), true);
  assert.equal(carried(), TRIMMED);
  assert.equal(click(INVENTORY, TRIMMED, 0, inventoryOp(TRIMMED, 'Untrim')), true);
  assert.equal(carried(), CAPE);

  // The equipment tab's op 2 is param 451: Trim or Untrim.
  player.getEquipment().setItem(SLOT, new core.Item(CAPE, 1));
  assert.equal(click(WORN, CAPE, SLOT, 2), true);
  assert.equal(worn(), TRIMMED);
  assert.equal(click(WORN, TRIMMED, SLOT, 2), true);
  assert.equal(worn(), CAPE);
  assert.deepEqual(messages, []);

  mainQuests()[0].setStage(player, 0);
  assert.equal(click(WORN, CAPE, SLOT, 2), true);
  assert.equal(worn(), CAPE);
  assert.deepEqual(messages, [NEEDS_QUESTS]);
  assert.deepEqual(errors, []);
});
