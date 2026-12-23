// Mourning's End Part II: varbit 1103 must carry the live values (rsprox 243/960001), which Quest
// Helper keys its steps on, while the saved stages stay 1-11 and 60.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, test } = require('node:test');
process.env.DISABLE_PLAYER_BOTS = '1';
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { GameObject } = require('../dist/game/entity/impl/object/GameObject');
const { Item } = require('../dist/game/model/Item');

const STAGE = 1103, ARIANWYN_TOLD = 1104, ALTAR_DOOR_PASSED = 1330;
const OBSIDIAN_CRYSTAL = 9750, DEATH_ALTAR = 34770;
let core, quest, index = 4700;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  core = PM.getCoreApi();
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  quest = require('../plugins/quests/QuestRuntime').getRegisteredQuests().find(q => q.key === 'mournings_end_part_ii');
});

function actor(t, stage) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(index++); player.setUsername(`lightgate${index}`);
  player.setAttribute('bot-skip-persistence', true); player.setRegistered(true); player.setNeedsPlacement(false);
  t.after(() => {
    player.closeInterruptibleInterfaces(); player.setRegistered(false);
    core.TaskManager.cancelTasks(player); core.TaskManager.cancelTasks(player.getIndex());
  });
  quest.setStage(player, stage);
  return player;
}
const varbit = (player, id) => player.getPacketSender().getVarbit(id);
const held = (player, id) => player.getInventory().getAmount(id);
function use(player, itemId, objectId, x, y, z) {
  const event = { player, itemId, item: new Item(itemId, 1), objectId, location: { x, y, z }, handled: false,
    itemSlot: player.getInventory().getSlot(itemId), definition: core.ObjectDefinition.forPlayer(objectId, player),
    object: new GameObject(objectId, new core.Location(x, y, z), 10, 0, null) };
  PM.emitItemOnObject(event);
  return event.handled;
}

test('each saved stage sends its live value and keeps its saved value', t => {
  const player = actor(t, 0);
  // saved, live 1103, live 1104 (told what the crystal is for), live 1330 (been through the altar door)
  const rows = [[0, 0, 0, 0], [1, 5, 0, 0], [2, 10, 0, 0], [3, 20, 0, 0], [4, 20, 0, 0], [5, 40, 1, 0], [6, 40, 1, 0],
    [7, 40, 1, 1], [8, 40, 1, 1], [9, 40, 1, 1], [10, 40, 1, 1], [11, 50, 1, 1], [60, 60, 1, 1]];
  for (const [saved, live, told, passed] of rows) {
    quest.setStage(player, saved);
    assert.deepEqual([varbit(player, STAGE), varbit(player, ARIANWYN_TOLD), varbit(player, ALTAR_DOOR_PASSED)],
      [live, told, passed], `saved stage ${saved}`);
    assert.equal(quest.getStage(player), saved);
    assert.equal(quest.isComplete(player), saved === 60);
  }
});

test('walking up to the temple finds the dig team (tick 256), only with tunnel access', t => {
  const step = player => {
    const previous = new core.Location(1944, 4635, 0), location = new core.Location(1942, 4635, 0);
    player.setLocation(location);
    PM.emitPlayerLocationChange({ player, previous, location });
  };
  const early = actor(t, 1);
  step(early);
  assert.equal(quest.getStage(early), 1);
  const player = actor(t, 2);
  step(player);
  assert.equal(quest.getStage(player), 3);
  assert.equal(varbit(player, STAGE), 20);
  assert.equal(player.getDialogueManager().isActive(), true, 'the player speaks about the dig team');
});

test('the crystal is chipped and resealed at 9750 and charged on the Death Altar 34770', t => {
  const { CHISEL, BLACKENED_CRYSTAL, NEWLY_MADE_CRYSTAL, NEWLY_MADE_CRYSTAL_2 } = core.ItemIdentifiers;
  const sampler = actor(t, 3);
  sampler.getInventory().add(new Item(CHISEL, 1), false);
  assert.equal(use(sampler, CHISEL, OBSIDIAN_CRYSTAL, 1908, 4638, 2), true);
  assert.equal(held(sampler, BLACKENED_CRYSTAL), 1);
  assert.equal(quest.getStage(sampler), 4);

  const charger = actor(t, 6); // brought a talisman of their own, so never spoke to Thorgel
  charger.getInventory().add(new Item(NEWLY_MADE_CRYSTAL, 1), false);
  assert.equal(use(charger, NEWLY_MADE_CRYSTAL, DEATH_ALTAR, 2204, 4835, 0), true);
  assert.equal(held(charger, NEWLY_MADE_CRYSTAL_2), 1);
  assert.equal(quest.getStage(charger), 10);
  charger.closeInterruptibleInterfaces();
  assert.equal(use(charger, NEWLY_MADE_CRYSTAL_2, OBSIDIAN_CRYSTAL, 1908, 4638, 2), true);
  assert.equal(held(charger, NEWLY_MADE_CRYSTAL_2), 0);
  assert.equal(varbit(charger, STAGE), 50);
});
