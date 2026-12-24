// From server/: node --test tests/treasure-trails-easy-tool-leprechaun.test.cjs (after yarn build).
//
// The easy cryptic clue "Belladonna, my dear..." targets the Tool Leprechaun at Draynor Manor's
// belladonna patch by cache id 12109 (cluehelper_target_npc). The world spawns that NPC with the
// same id, so talking to him plays the clue transcript and advances the trail.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, test } = require('node:test');
process.env.DISABLE_PLAYER_BOTS = '1';
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const SPAWNS = require('../data/definitions/npc-spawns.json');

let core, Runtime, EASY, step, next = 1;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  core = PM.getCoreApi();
  require('../plugins/npcs/NpcDialogues.plugin').register(PM.createApi('ToolLeprechaunClueDialogues'));
  require('../plugins/treasuretrails/TreasureTrails.plugin').register(PM.createApi('ToolLeprechaunClueTrails'));
  Runtime = require('../plugins/treasuretrails/trails/Runtime.TreasureTrails');
  EASY = require('../plugins/treasuretrails/trails/Tiers.TreasureTrails').byName.get('easy');
  step = Runtime.data(EASY).steps.find(entry => entry.key === 'cluehelper_cryptic_easy_tool_leprechaun');
  assert.ok(step, 'the easy catalogue has the Belladonna clue step');
});

const DRAYNOR_TILE = { x: 3088, y: 3357, level: 0 };
const SPAWN = () => {
  const row = SPAWNS.find(entry => entry.name === 'Tool Leprechaun'
    && entry.x === DRAYNOR_TILE.x && entry.y === DRAYNOR_TILE.y && entry.level === DRAYNOR_TILE.level);
  assert.ok(row, 'npc-spawns.json has the Draynor Manor Tool Leprechaun');
  return row;
};

function fixture(t, spawn) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setIndex(9700 + next++);
  player.setUsername(`clue-leprechaun${next}`);
  player.setRegistered(true);
  player.needsPlacement = false;
  const location = new core.Location(spawn.x, spawn.y, spawn.level);
  const npc = core.NPC.create(spawn.id, location);
  player.setLocation(location.clone());
  const inventory = player.getInventory();
  inventory.setItem(0, new core.Item(step.itemId, 1).setMetaValue(Runtime.metaKey(EASY),
    { version: 1, token: `leprechaun-${next}`, revision: 0, completed: 0, length: 2, row: step.row }));
  inventory.refreshItems();
  t.after(() => {
    core.TaskManager.cancelTasks(player.getIndex());
    player.setRegistered(false);
  });
  const talk = () => PM.emitNpcInteraction({ player, npc, npcId: spawn.id, action: 'Talk-to',
    clickType: 1, definition: npc.getCurrentDefinition(player), handled: false });
  const finishDialogue = () => {
    for (let i = 0; i < 20 && player.getDialogueManager().isActive(); i++) player.getDialogueManager().advance();
  };
  const choose = text => {
    const pending = core.MultiChatboxPrompt.getPending(player);
    assert.ok(pending, 'a choice is open');
    const index = pending.options.indexOf(text);
    assert.ok(index >= 0, `offers "${text}": ${pending.options.join(' | ')}`);
    assert.equal(PM.emitInterfaceActionClick({ player,
      buttonId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, action: index + 1, slot: index + 1,
      groupId: core.MultiChatboxPrompt.INTERFACE_ID, handled: false }), true);
  };
  const completed = () => inventory.getItems()[0]?.getMetaValue(Runtime.metaKey(EASY))?.completed;
  return { player, inventory, talk, finishDialogue, choose, completed };
}

test('Draynor Manor belladonna patch spawns the clue target Tool Leprechaun id (12109)', () => {
  const spawn = SPAWN();
  assert.ok(step.npcIds.includes(spawn.id),
    `the spawn id ${spawn.id} is one of the clue's target NPCs ${step.npcIds}`);
  assert.equal(core.CacheDefinitions.getNpc(spawn.id)?.name, 'Tool Leprechaun');
});

test('talking to the Draynor Tool Leprechaun completes the Belladonna clue and gives the next clue', t => {
  const f = fixture(t, SPAWN());
  assert.equal(f.completed(), 0);
  f.talk();
  assert.ok(f.player.getDialogueManager().isActive(), 'the clue transcript opens');
  assert.equal(f.completed(), 0, 'the clue advances after the dialogue, not on the click');
  f.finishDialogue();
  assert.equal(f.player.getDialogueManager().isActive(), false, 'the clue dialogue ended');
  assert.equal(f.completed(), 1, 'the Belladonna step completed and handed over the next clue');
  assert.equal(f.inventory.getItems()[0]?.getAmount(), 1);
});

test('a different Tool Leprechaun does not complete the Draynor Manor clue', t => {
  const other = SPAWNS.find(row => row.name === 'Tool Leprechaun'
    && !(row.x === DRAYNOR_TILE.x && row.y === DRAYNOR_TILE.y && row.level === DRAYNOR_TILE.level));
  assert.ok(other, 'another Tool Leprechaun spawn exists');
  const f = fixture(t, other);
  f.talk();
  f.player.getDialogueManager().advance();
  f.choose("No thanks, I'll keep hold of my stuff.");
  f.finishDialogue();
  assert.equal(f.completed(), 0, 'only the clue target completes the step');
});
