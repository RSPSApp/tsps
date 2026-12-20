// Run after `yarn build`, from server/: node --test tests/npc-combat-sounds-hooks.test.cjs
//
// The hooks that play NPC combat sounds, on real engine objects: a real Player hitting a real NPC through
// CombatFactory.executeHit. A player's spell that splashes puts no hitsplat on the NPC and live plays no hit
// sound for it (rsprox 226/01696: a Sanguinesti splash is silent, the next accurate cast lands a hitsplat and
// the sound). NPC 448 has a captured hit sound (379).
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
process.env.DISABLE_PLAYER_BOTS = '1';
const { Server } = require('../dist/Server'); Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { CombatFactory } = require('../dist/game/content/combat/CombatFactory');
const { PendingHit } = require('../dist/game/content/combat/hit/PendingHit');
const { NpcCombatSounds } = require('../dist/game/definition/NpcCombatSounds');
const { World } = require('../dist/game/World');
const { encodeSound } = require('../dist/net/protocol/ClientProtocol');
const Barrows = require('../plugins/minigames/Barrows.plugin');

const HOME = [3222, 3218];
const NPC_ID = 448;
const HIT_SOUND = 379;
let core;
let next = 2300;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  core = PluginManager.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...HOME);
  Barrows.register(PluginManager.createApi('barrows-combat-sounds-test'));
});
after(() => PluginManager.emitServerShutdown({}));

function fighter(t, npcId = NPC_ID, playerPos = HOME, npcPos = [HOME[0] + 1, HOME[1], 0]) {
  const frames = [];
  const channel = {
    kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const session = new PlayerSession(channel);
  session.sendClientPacket = (frame) => { frames.push(frame); return true; };
  const player = new Player(session);
  player.setIndex(next++);
  player.setUsername('npcsnd' + player.getIndex());
  player.setRegistered(true);
  player.setAttribute('bot-skip-persistence', true);
  player.setLocation(new core.Location(playerPos[0], playerPos[1], playerPos[2] ?? 0));
  player.needsPlacement = false;
  const heard = [];
  const sender = player.getPacketSender();
  const send = sender.sendSoundEffect.bind(sender);
  sender.sendSoundEffect = (id, ...rest) => { heard.push(id); return send(id, ...rest); };
  const npc = new core.NPC(npcId, new core.Location(npcPos[0], npcPos[1], npcPos[2] ?? 0));
  npc.setIndex(next++);
  npc.setRegistered(true);
  npc.setHitpoints(200);
  t.after(() => {
    npc.setRegistered(false);
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
    core.TaskManager.cancelTasks(npc.getIndex());
  });
  return { player, npc, heard, frames };
}

test('a melee hit on the NPC plays its hit sound to the attacker', (t) => {
  const f = fighter(t);
  CombatFactory.executeHit(new PendingHit(f.player, f.npc, CombatFactory.MELEE_COMBAT, 0));
  assert.deepEqual(f.heard, [HIT_SOUND]);
});

test('a player\'s spell that splashes plays no hit sound', (t) => {
  const f = fighter(t);
  const splash = new PendingHit(f.player, f.npc, CombatFactory.MAGIC_COMBAT, 0);
  splash.accurate = false;
  const before = f.npc.getHitpoints();
  CombatFactory.executeHit(splash);
  assert.equal(f.npc.getHitpoints(), before, 'a splash does no damage');
  assert.deepEqual(f.heard, []);
});

test('Barrows melee brothers send their recorded private synth attack sounds on attack', (t) => {
  for (const [npcId, expectedSound] of [
    [1673, 1319], // Dharok
    [1674, 1325], // Guthan
    [1676, 1330], // Torag
    [1677, 1333], // Verac
  ]) {
    const f = fighter(t, npcId);
    f.npc.getCombat().setTarget(f.player);
    assert.equal(f.npc.getCombat().performNewAttack(true), true, `brother ${npcId} should perform attack`);
    assert.deepEqual(f.heard, [expectedSound], `brother ${npcId} attack sound`);
  }
});

test("Warriors' Guild basement Cyclopes 2137-2142 send hit 451, attack 448 and death 450", (t) => {
  for (const npcId of [2137, 2138, 2139, 2140, 2141, 2142]) {
    const f = fighter(t, npcId);
    CombatFactory.executeHit(new PendingHit(f.player, f.npc, CombatFactory.MELEE_COMBAT, 0));
    f.npc.getCombat().setTarget(f.player);
    assert.equal(f.npc.getCombat().performNewAttack(true), true, `cyclops ${npcId} should perform attack`);
    NpcCombatSounds.death(f.npc, [f.player]);
    assert.deepEqual(f.heard, [451, 448, 450], `cyclops ${npcId} hit/attack/death sounds`);
  }
});

test('Karil the Tainted (1675) sends area sound 2695 (loops=1, delay=0, range=5) at his tile on attack', (t) => {
  const karilTile = [HOME[0] + 2, HOME[1], 0];
  const f = fighter(t, 1675, HOME, karilTile);
  const bystander = fighter(t, 448, [HOME[0] + 4, HOME[1], 0], [HOME[0] + 5, HOME[1], 0]);
  const far = fighter(t, 448, [HOME[0] + 30, HOME[1], 0], [HOME[0] + 31, HOME[1], 0]);
  t.mock.method(World, 'getPlayers', () => [f.player, bystander.player, far.player]);

  const method = CombatFactory.getMethod(f.npc);
  assert.equal(method.playsOwnAttackSound?.(), true);
  f.frames.length = 0;
  bystander.frames.length = 0;
  far.frames.length = 0;

  f.npc.getCombat().setTarget(f.player);
  assert.equal(f.npc.getCombat().performNewAttack(true), true, 'Karil should perform ranged attack');

  const expectedArea = encodeSound(2695, {
    x: karilTile[0], y: karilTile[1], level: karilTile[2], loops: 1, delay: 0, radius: 5, attenuation: 0,
  });
  const areaSounds = (frames) => frames.filter((frame) => frame[0] === expectedArea[0]);
  assert.deepEqual(f.heard, [], 'Karil must not send a private synth attack sound');
  assert.deepEqual(areaSounds(f.frames), [expectedArea], 'target hears Karil crossbow area sound at Karil tile');
  assert.deepEqual(areaSounds(bystander.frames), [expectedArea], 'nearby bystander hears Karil crossbow area sound');
  assert.deepEqual(areaSounds(far.frames), [], 'distant player does not hear Karil crossbow area sound');
});
