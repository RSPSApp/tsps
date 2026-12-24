// Run after `yarn build`, from server/: node --test tests/grotesque-guardians-echo-attack-sound.test.cjs
//
// The Echo gargoyles attack on their fight's tick and play their own sounds (EchoFight.GrotesqueGuardians.js),
// but the combat hooks still start them: their combat methods only hold the attack delay. On a real Player and a
// real Dusk (7888) through the real combat path, the Echo's swing must not add the table's attack sound
// (npc-combat-sounds.json 7888: 428 or 1471; 7851: 428); the normal fight's Dusk shares the ids and keeps it.
// Dawn's forms have no table attack sound, so only Dusk can be heard.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
process.env.DISABLE_PLAYER_BOTS = '1';
const { Server } = require('../dist/Server'); Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');

const HOME = [3222, 3218];
const DUSK = 7888;
const DUSK_PHASE1 = 7851;
const TABLE_ATTACK = new Set([428, 1471]);
let core;
let next = 2400;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  new NpcDefinitionLoader().load();
  core = PluginManager.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...HOME);
  const api = PluginManager.createApi('GuardiansEchoSoundTest');
  require('../plugins/bosses/grotesqueguardians/Common.GrotesqueGuardians').init(api);
  require('../plugins/bosses/grotesqueguardians/Combat.GrotesqueGuardians').attach(api);
});
after(() => PluginManager.emitServerShutdown({}));

function duel(t, echo, id = DUSK) {
  const channel = {
    kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername('ggsnd' + player.getIndex());
  player.setRegistered(true);
  player.setAttribute('bot-skip-persistence', true);
  player.setLocation(new core.Location(HOME[0] - 1, HOME[1], 0));
  player.needsPlacement = false;
  const heard = [];
  const sender = player.getPacketSender();
  const send = sender.sendSoundEffect.bind(sender);
  sender.sendSoundEffect = (id, ...rest) => { heard.push(id); return send(id, ...rest); };
  const npc = new core.NPC(id, new core.Location(HOME[0], HOME[1], 0));
  npc.setHitpoints(450);
  // The normal fight in phase 3 with the player out of reach: Dusk's start() plans no hit, so only the
  // core's attack sound is left to hear. The Echo fight's flag makes start() return after the delay.
  npc.__ggFight = { stopped: false, phase: 3, attacks: { dawn: 0, dusk: 0 } };
  if (echo) npc.__ggEcho = true;
  t.after(() => {
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
  });
  return { player, npc, heard };
}

function swing(f) {
  const combat = f.npc.getCombat();
  const method = core.CombatFactory.getMethod(f.npc);
  assert.match(method.constructor.name, /DuskCombat/, 'the plugin provides the method');
  combat.executeAttack(method, f.player, true, combat.generation, false);
  return f.heard.filter((id) => TABLE_ATTACK.has(id));
}

test('the Echo Dusk\'s hook swing plays no table attack sound', (t) => {
  const f = duel(t, true);
  assert.deepEqual(swing(f), []);
});

test('the Echo Dusk\'s first form plays no table attack sound either', (t) => {
  const f = duel(t, true, DUSK_PHASE1);
  assert.deepEqual(swing(f), []);
});

test('the normal fight\'s Dusk still plays the table attack sound', (t) => {
  const f = duel(t, false);
  assert.equal(swing(f).length, 1);
});
