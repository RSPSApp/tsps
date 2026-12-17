// Run after `yarn build`: node --test tests/diary-cape-options-wiring.test.cjs
// The cape's options as the game dispatches them. Every plugin is loaded, so a click reaches
// CapeOptions only through the diaries plugin's attach line and the cache's option names: the
// inventory actions, and worn params 451/452 with their submenu params. The handlers themselves
// are covered against a fake API in diary-cape-options.test.cjs.
const assert = require('node:assert/strict');
const path = require('node:path');
const { after, before, test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();

const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { ItemActionPacketListener } = require('../dist/net/packet/impl/ItemActionPacketListener');
const SkillCapeTeleports = require('../plugins/items/skillcapes/Teleports.SkillCapes');
const Data = require('../plugins/achievements/diaries/Data.AchievementDiaries');
const Progress = require('../plugins/achievements/diaries/Progress.AchievementDiaries');
const { DESTINATIONS, MENU_TITLE, NEEDS_QUESTS } = require('../plugins/achievements/diaries/CapeOptions.AchievementDiaries')._test;

let core;
const oldBots = process.env.DISABLE_PLAYER_BOTS;
before(async () => {
  process.env.DISABLE_PLAYER_BOTS = '1';
  const root = path.resolve(__dirname, '..');
  await CachePipeline.initialize(root);
  PluginManager.loadFromDirectory(path.join(root, 'plugins'));
  core = PluginManager.getCoreApi();
  core.RegionManager.init();
  // A worn swap reaches the Warped sceptre's equipment:changed listener, which its startup sets up.
  for (const hook of PluginManager.serverStartupHooks) if (hook.pluginName === 'WarpedSceptre') hook.handler({});
});
after(() => {
  if (oldBots === undefined) delete process.env.DISABLE_PLAYER_BOTS;
  else process.env.DISABLE_PLAYER_BOTS = oldBots;
});

/** A player in Lumbridge with every diary task done, and the messages it is sent. */
function diaryPlayer(t) {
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
  player.setIndex(1900);
  player.setUsername('diarycapewiring');
  player.setRegistered(true);
  player.setLocation(new core.Location(3222, 3218, 0));
  player.needsPlacement = false;
  const record = {};
  for (const diary of Data.DIARIES) record[diary.key] = Data.TIERS.flatMap((tier) => diary.tiers[tier].tasks.map((task) => task.key));
  player.setAttribute(Progress.TASKS_ATTRIBUTE, record);
  const messages = [];
  t.mock.method(player.getPacketSender(), 'sendMessage', (text) => { messages.push(text); return player.getPacketSender(); });
  return { player, messages };
}

test('carried and worn clicks reach the cape options through the item-action listener', (t) => {
  const { player, messages } = diaryPlayer(t);
  const request = { player, complete: false };
  PluginManager.emitCustomEvent('diary:all-complete', request);
  assert.equal(request.complete, true, 'every diary is done');

  // A hook that throws is caught and logged; none may throw for these clicks.
  const errors = [];
  t.mock.method(console, 'error', (...args) => { errors.push(args.map(String).join(' ')); });
  const menus = t.mock.method(SkillCapeTeleports, 'openMenu');
  t.mock.method(core.TeleportHandler, 'checkReqs', () => true);
  const confirm = t.mock.method(core.TeleportHandler, 'confirm', () => {});

  const CAPE = core.ItemIdentifiers.ACHIEVEMENT_DIARY_CAPE;
  const TRIMMED = core.ItemIdentifiers.ACHIEVEMENT_DIARY_CAPE_T_;
  const INVENTORY = core.Inventory.INTERFACE_ID;
  const WORN = core.Equipment.INVENTORY_INTERFACE_ID;
  const SLOT = core.Equipment.CAPE_SLOT;
  const inventoryOp = (id, option) => core.CacheDefinitions.getItem(id).inventoryActions.indexOf(option) + 1;
  const click = (interfaceId, id, slot, clickType) => ItemActionPacketListener.handleAction(player, interfaceId, id, slot, clickType);
  const carried = () => player.getInventory().getItems()[0].getId();
  const worn = () => player.getEquipment().getItems()[SLOT].getId();

  // Carried, by the inventory's option numbers.
  player.getInventory().setItem(0, new core.Item(TRIMMED, 1));
  assert.equal(click(INVENTORY, TRIMMED, 0, inventoryOp(TRIMMED, 'Teleport')), true);
  assert.equal(menus.mock.callCount(), 1);
  assert.equal(menus.mock.calls[0].arguments[1], MENU_TITLE);
  assert.deepEqual(menus.mock.calls[0].arguments[2], DESTINATIONS.map((place) => place.name));
  assert.equal(click(INVENTORY, TRIMMED, 0, inventoryOp(TRIMMED, 'Untrim')), true);
  assert.equal(carried(), CAPE);

  // Worn, by the equipment tab's op numbers: op 2 is param 451 (Trim or Untrim), op 3 is param 452 (Teleport).
  player.getEquipment().setItem(SLOT, new core.Item(TRIMMED, 1));
  assert.equal(click(WORN, TRIMMED, SLOT, 2), true);
  assert.equal(worn(), CAPE);
  assert.equal(click(WORN, CAPE, SLOT, 3), true);
  assert.equal(menus.mock.callCount(), 2);
  // Trim stays refused: this account has done no quests.
  assert.equal(click(WORN, CAPE, SLOT, 2), true);
  assert.equal(worn(), CAPE);
  assert.deepEqual(messages, [NEEDS_QUESTS]);

  // A worn submenu entry, sent as the equipment tab sends it (NetworkBuilder passes the click's subOpId).
  const varrock = DESTINATIONS.findIndex((place) => place.region === 'Varrock');
  const item = player.getEquipment().getItems()[SLOT];
  assert.equal(PluginManager.emitItemAction({
    player, interfaceId: WORN, item, itemId: CAPE, slot: SLOT, clickType: 3, subOpId: varrock + 1, handled: false,
  }), true);
  assert.equal(menus.mock.callCount(), 2, 'a submenu entry opens no menu');
  assert.equal(confirm.mock.callCount(), 1);
  const [, target, , level] = confirm.mock.calls[0].arguments;
  const [x, y, z] = DESTINATIONS[varrock].tile;
  assert.ok(Math.abs(target.getX() - x) <= 1 && Math.abs(target.getY() - y) <= 1 && target.getZ() === z,
    `landed at ${target.getX()}, ${target.getY()}, ${target.getZ()}`);
  assert.equal(level, 20);
  assert.deepEqual(errors, []);
});
