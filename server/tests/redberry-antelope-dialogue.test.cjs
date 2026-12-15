// Run after yarn build: node --test tests/redberry-antelope-dialogue.test.cjs
// The real NpcDialogues engine over the generated Marla and Viero transcripts: a lost dish can be
// remade (Marla's "{{tact|above}}"), and Viero takes it only once the player continues past his verdict.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, test } = require('node:test');
process.env.DISABLE_PLAYER_BOTS = '1';
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { ClientConnection } = require('../dist/net/NetworkBuilder');
const VIERO = 14002, MARLA = 13999, RAW = 29116, BERRIES = 1951;
const completed = [];
let core, api;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  core = PM.getCoreApi();
  require('../plugins/npcs/NpcDialogues.plugin').register(PM.createApi('NpcDialogues'));
  require('../plugins/npcs/RedberryAntelope.plugin').register(PM.createApi('RedberryAntelope'));
  api = PM.createApi('Fixture');
  api.onCustomEvent('league:complete-task', ({ id }) => completed.push(id));
});

test('a lost dish is remade, and Viero takes it after the verdict line', async () => {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setUsername('redberry');
  p.setAttribute('bot-skip-persistence', true);
  const connection = new ClientConnection(channel); connection.player = p;
  const send = (packet) => connection.dispatch([packet]).then(() => connection.processTurnPackets());
  const current = () => p.getDialogueManager().getCurrent();
  const menu = () => core.MultiChatboxPrompt.getPending(p);
  const resume = () => {
    const group = p.getPacketSender().getChatboxGroupId();
    return send({ type: 'dialogue_continue', widgetId: (group << 16) | (group === 229 ? 4 : group === 193 ? 3 : 5), childIndex: -1 });
  };
  /** Continues to the next menu or the end of the conversation, calling `each` before every continue. */
  const readOn = async (each = () => {}) => {
    for (let i = 0; i < 40 && current() && !menu(); i++) { each(); await resume(); }
  };
  const talk = (npcId) => {
    const request = { player: p, npcId };
    api.emitCustomEvent('npc-dialogue:start', request);
    assert.ok(request.handled, 'no transcript');
  };
  const count = (id) => p.getInventory().getAmount(id);
  const dish = core.ItemIdentifiers.REDBERRY_ANTELOPE;

  p.setAttribute('viero:redberry-antelope', 2); // made once, then lost
  p.getInventory().adds(RAW, 1);
  p.getInventory().adds(BERRIES, 1);
  talk(MARLA);
  await readOn();
  const titles = menu().options;
  await send({ type: 'dialogue_continue', widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: titles.indexOf('I need another redberry antelope.') + 1 });
  await readOn();
  assert.equal(count(dish), 1);
  assert.equal(count(RAW) + count(BERRIES), 0);

  talk(VIERO);
  const held = [];
  await readOn(() => held.push([count(dish), completed.length]));
  assert.ok(held.length > 3);
  assert.deepEqual(held[1], [1, 0], 'still held after the first continue');
  assert.equal(count(dish), 0);
  assert.deepEqual(completed, ['give-a-dwarf-redberry-antelope']);
});
