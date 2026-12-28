// Run after `yarn build`: node --test tests/defender-of-varrock-monk-shout.test.cjs
//
// The invaded palace's Monk of Zamorak shouts one of his random "upon arrival" lines
// overhead on his own, every 12 ticks, as rsprox recording 1636 (rev 226) sends them
// (ticks 3647, 3659, 3671, 3683, 3695, 3707). Every plugin loaded, a real player standing
// by his cage tile (3917, 4948) in the invaded copy, his forced chat captured.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
process.env.DISABLE_PLAYER_BOTS = '1';
require('../dist/Server').Server.installProductionPathResolver();
require('./helpers/isolated-plugin-runtime.cjs')('defender-of-varrock-monk-shout');
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { ClientConnection } = require('../dist/net/NetworkBuilder');

const LINES = [
  'Ha! Mash those guards!',
  "Hey, zombies! I'm on your side!",
  "Let me out! I'll help with your invasion!",
  "Let me out! I'm a bad guy too!",
  'Oi, zombies! Care to let me out?',
  'So, are any of you zombies gonna break me out?',
];
const MONK_TILE = [3917, 4948];
const MONK_ID = 'dov_chaosmonk';

let core;
let serial = 0;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...MONK_TILE);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const tick = (count = 1) => { for (let n = 0; n < count; n++) core.World.process(); };

/** A real player standing by the monk's cage, awake in the invaded copy. */
function join(t) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setUsername('monkqa' + ++serial);
  player.setAttribute('bot-skip-persistence', true);
  player.setLocation(new core.Location(...MONK_TILE, 0));
  assert.equal(core.World.getPlayers().add(player), true);
  player.needsPlacement = false;
  const connection = new ClientConnection(channel);
  connection.player = player;
  player.getSession().setTurnPacketProcessor(() => connection.processTurnPackets(), () => connection.hasTurnInput(), () => connection.lastQueuedWorldClick());
  t.after(() => {
    player.getPacketSender().sendInterfaceRemoval();
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    core.World.getPlayers().remove(player);
  });
  return player;
}

test("the invaded palace's Monk of Zamorak shouts a random line overhead every 12 ticks (rsprox 1636)", (t) => {
  join(t);
  const id = core.CacheDefinitions.getNpcId(MONK_ID);
  assert.ok(id, 'dov_chaosmonk is in the cache');
  PM.createApi('DefenderOfVarrockMonkShoutTest').spawnNpc({ id, x: MONK_TILE[0], y: MONK_TILE[1], z: 0, wanderRadius: 0 });
  tick();
  core.World.wakeRegions();

  const monks = core.World.getActiveNpcsForUpdate().filter((npc) => npc?.getId?.() === id && npc.isRegistered());
  assert.ok(monks.length >= 1, 'the monk is active beside the player');
  const shouts = new Map(monks.map((npc) => [npc, []]));
  for (const npc of monks) {
    const say = npc.forceChat.bind(npc);
    npc.forceChat = (text) => { shouts.get(npc).push({ cycle: core.World.processCycle, text }); return say(text); };
  }

  tick(30);
  for (const [npc, said] of shouts) {
    assert.equal(said.length, 2, `one shout every 12 ticks in 30 ticks, got ${said.length}`);
    assert.equal(said[1].cycle - said[0].cycle, 12, 'the shouts are 12 ticks apart');
    for (const { text } of said) assert.ok(LINES.includes(text), `a recorded upon-arrival line: ${text}`);
  }
});

test("he shuffles between his cage's two tiles (rsprox 1636, ticks 3554-3703)", (t) => {
  join(t);
  const id = core.CacheDefinitions.getNpcId(MONK_ID);
  const row = require('../data/definitions/npc-spawns.json').find((spawn) => spawn.id === id);
  assert.deepEqual([row.x, row.y], MONK_TILE);
  const monk = PM.createApi('DefenderOfVarrockMonkWalkTest').spawnNpc({ id, x: row.x, y: row.y, z: 0, wanderRadius: row.wanderRadius });
  core.World.wakeRegions();
  const seen = new Set();
  for (let i = 0; i < 400; i++) { tick(); seen.add(`${monk.getLocation().getX()},${monk.getLocation().getY()}`); }
  assert.deepEqual([...seen].sort(), ['3916,4948', '3917,4948']);
});
