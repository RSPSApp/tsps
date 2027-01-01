// Run after `yarn build`: node --test tests/imp-in-a-box-minigames.test.cjs
// The imp-in-a-box refuses to bank inside the Mage Training Arena rooms, during
// Trouble Brewing and during Soul Wars, with its transcript line (Wiki:
// Imp-in-a-box; Transcript:Imp-in-a-box, attempting-to-bank-unbankable-items).
// Outside those areas it banks. Real plugins, a real Player, the native
// inventory_use_on packet.
process.env.DISABLE_PLAYER_BOTS = '1';
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { ClientConnection } = require('../dist/net/NetworkBuilder');

let core;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins')); core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const LINE = "Sorry, guv'nor, I seem to 'ave caught meself; I can't do nuffink right now.";
let next = 2850;
async function useOnBox(t, { at = [3222, 3218, 0], prepare = () => {} } = {}) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel)); p.setIndex(next++); p.setUsername('impbox' + p.getIndex());
  p.setRegistered(true); p.setLocation(new core.Location(...at)); p.needsPlacement = false;
  const c = new ClientConnection(channel); c.player = p;
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p.getIndex()); });
  prepare(p);
  const messages = [];
  t.mock.method(p.getPacketSender(), 'sendMessage', (message) => { messages.push(message); return p.getPacketSender(); });
  const whip = core.ItemIdentifiers.ABYSSAL_WHIP;
  p.getInventory().add(new core.Item(whip, 1), true);
  p.getInventory().add(new core.Item(core.ItemIdentifiers.IMP_IN_A_BOX_2_, 1), true);
  await c.dispatch([{ type: 'inventory_use_on', itemId: whip, slot: 0, target: { kind: 'inventory', slot: 1 } }]);
  c.processTurnPackets(); core.TaskManager.process();
  return { banked: p.getInventory().getAmount(whip) === 0, messages };
}

test('refused in a Mage Training Arena room and in the Trouble Brewing arena, banked outside', async (t) => {
  const mta = await useOnBox(t, { at: [3350, 9700, 0] });
  assert.equal(mta.banked, false);
  assert.ok(mta.messages.includes(LINE), mta.messages.join(' | '));
  const lobby = await useOnBox(t, { at: [3363, 3310, 0] });
  assert.equal(lobby.banked, true, lobby.messages.join(' | '));

  for (const z of [0, 1, 2]) {
    const tb = await useOnBox(t, { at: [3800, 2970, z] });
    assert.equal(tb.banked, false, `floor ${z}`);
    assert.ok(tb.messages.includes(LINE), tb.messages.join(' | '));
  }
});

test('refused during a Soul Wars match, banked with no match', async (t) => {
  const Match = require('../plugins/minigames/soulwars/Match.SoulWars');
  const original = Match.gameOf;
  Match.gameOf = () => ({});
  try {
    const inMatch = await useOnBox(t);
    assert.equal(inMatch.banked, false);
    assert.ok(inMatch.messages.includes(LINE), inMatch.messages.join(' | '));
  } finally {
    Match.gameOf = original;
  }
  const outside = await useOnBox(t);
  assert.equal(outside.banked, true, outside.messages.join(' | '));
});

test('while teleblocked the imp gives the caught-myself line', async (t) => {
  const refused = await useOnBox(t, { prepare: (p) => core.TeleBlock.apply(p, 'mage') });
  assert.equal(refused.banked, false);
  assert.ok(refused.messages.includes(LINE), refused.messages.join(' | '));
});
