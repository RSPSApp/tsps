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
const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
const { NPCDeathTask } = require('../dist/game/task/impl/NPCDeathTask');
const { World } = require('../dist/game/World');
const { encodeSound } = require('../dist/net/protocol/ClientProtocol');
const Barrows = require('../plugins/minigames/Barrows.plugin');
const Wyrms = require('../plugins/npcs/Wyrms.plugin');

const HOME = [3222, 3218];
const NPC_ID = 448;
const HIT_SOUND = 379;
let core;
let next = 2300;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  new NpcDefinitionLoader().load();
  core = PluginManager.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...HOME);
  Barrows.register(PluginManager.createApi('barrows-combat-sounds-test'));
  Wyrms.register(PluginManager.createApi('wyrms-combat-sounds-test'));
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
  const heardWithDelay = [];
  const sender = player.getPacketSender();
  const send = sender.sendSoundEffect.bind(sender);
  sender.sendSoundEffect = (id, ...rest) => {
    heard.push(id);
    heardWithDelay.push([id, rest[1] ?? 0]);
    return send(id, ...rest);
  };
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
  return { player, npc, heard, heardWithDelay, frames };
}

test('a melee hit on the NPC plays its hit sound to the attacker', (t) => {
  const f = fighter(t);
  CombatFactory.executeHit(new PendingHit(f.player, f.npc, CombatFactory.MELEE_COMBAT, 0));
  assert.deepEqual(f.heard, [HIT_SOUND]);
});

test("Melzar's Maze key rat sends one private hit and death sound (#4745)", (t) => {
  // Normal rev 243 ad3d17b3bc2a41959eb0c3ca0f646ab4, ticks 19126 and 19128.
  const f = fighter(t, 3969);
  const hit = encodeSound(713, { loops: 1, delay: 0 });
  const death = encodeSound(711, { loops: 1, delay: 0 });
  const sounds = () => f.frames.filter(frame => frame[0] === hit[0]);
  CombatFactory.executeHit(new PendingHit(f.player, f.npc, CombatFactory.MELEE_COMBAT, 0));
  assert.deepEqual(sounds(), [hit]);
  f.npc.getCombat().addDamage(f.player, 10);
  new NPCDeathTask(f.npc, true).execute();
  assert.deepEqual(sounds(), [hit, death]);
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

test("the Eagles' Peak kebbit (1494) sends its recorded hit 1504 and attack 1502, and no death sound", (t) => {
  const f = fighter(t, 1494);
  CombatFactory.executeHit(new PendingHit(f.player, f.npc, CombatFactory.MELEE_COMBAT, 0));
  f.npc.getCombat().setTarget(f.player);
  assert.equal(f.npc.getCombat().performNewAttack(true), true);
  f.npc.getCombat().addDamage(f.player, 10);
  new NPCDeathTask(f.npc, true).execute();
  assert.deepEqual(f.heardWithDelay, [[1504, 0], [1502, 0]]);
});

test('Greater Demons, Hellhounds (including POH 135 with zero duplicate death), Pyrefiends/Pyrelords, Fire Giants, Turoths and the maze key zombie send private SynthSound packets (delay 0), while 3130/7932/7935 send no NpcCombatSounds attack', (t) => {
  const cases = [
    [2027, 399, 397, 398],
    [3972, 779, 2548, 777],
    [3975, 3757, 3755, 3756],
    [7244, 399, 397, 398],
    [7871, 399, 397, 398],
    [104, 3719, 3717, 3718],
    [105, 3719, 3717, 3718],
    [135, 3719, 3717, 3718],
    [436, 698, 696, 697],
    [6795, 698, 696, 697],
    [3980, 3765, 3763, 3764],
    [2075, 451, 447, 450],
    [2082, 451, 447, 450],
    [2083, 451, 447, 450],
    [427, 875, 873, 874],
    [429, 875, 873, 874],
    [430, 875, 873, 874],
    [3982, 3748, 3746, 3747], // Melzar’s Maze lesser demon
  ];
  for (const [npcId, hit, attack, death] of cases) {
    const f = fighter(t, npcId);
    CombatFactory.executeHit(new PendingHit(f.player, f.npc, CombatFactory.MELEE_COMBAT, 0));
    f.npc.getCombat().setTarget(f.player);
    assert.equal(f.npc.getCombat().performNewAttack(true), true, `npc ${npcId} should perform attack`);
    f.npc.getCombat().addDamage(f.player, 10);
    new NPCDeathTask(f.npc, true).execute();
    assert.deepEqual(
      f.heardWithDelay,
      [[hit, 0], [attack, 0], [death, 0]],
      `npc ${npcId} hit/attack/death private SynthSound packets (delay 0)`,
    );
  }
  // POH Hellhound 135 also defines sounds.death=3718 in npc-combat-defs.json; verify NPCDeathTask plays it once.
  const poh = fighter(t, 135);
  assert.equal(poh.npc.getCurrentDefinition().getDeathSound(), 3718);
  poh.npc.getCombat().addDamage(poh.player, 10);
  new NPCDeathTask(poh.npc, true).execute();
  assert.deepEqual(poh.heardWithDelay, [[3718, 0]], 'POH Hellhound 135 must send exactly one death sound');

  // Plugin-owned attack sounds (Tstanon 3130, Revenant Pyrefiend 7932, Revenant Hellhound 7935) must not be duplicated by NpcCombatSounds.
  for (const npcId of [3130, 7932, 7935]) {
    const f = fighter(t, npcId);
    NpcCombatSounds.attack(f.npc, f.player);
    assert.deepEqual(f.heardWithDelay, [], `npc ${npcId} must not emit attack sound from NpcCombatSounds`);
  }
});

test('Spectres, Black Demons, Lesser Demons, Dust Devils, Wyrmlings and Wyrms send exact private SynthSound packets with zero double-play', (t) => {
  const fullCases = [
    [5, 275, 272, 274],
    [7402, 275, 272, 274],
    [2050, 404, 400, 403],
    [5874, 404, 400, 403],
    [7247, 404, 400, 403],
    [423, 416, 414, 415],
    [11238, 416, 414, 415],
    [13031, 4084, 4085, 4105],
    [16297, 4084, 4085, 4105],
  ];
  for (const [npcId, hit, attack, death] of fullCases) {
    const f = fighter(t, npcId);
    if (npcId === 13031 || npcId === 16297) {
      assert.equal(CombatFactory.getMethod(f.npc).playsOwnAttackSound?.(), false, `wyrmling ${npcId} delegates attack sound to NpcCombatSounds`);
    }
    CombatFactory.executeHit(new PendingHit(f.player, f.npc, CombatFactory.MELEE_COMBAT, 0));
    f.npc.getCombat().setTarget(f.player);
    assert.equal(f.npc.getCombat().performNewAttack(true), true, `npc ${npcId} should perform attack`);
    f.npc.getCombat().addDamage(f.player, 10);
    new NPCDeathTask(f.npc, true).execute();
    assert.deepEqual(
      f.heardWithDelay,
      [[hit, 0], [attack, 0], [death, 0]],
      `npc ${npcId} hit/attack/death private SynthSound packets`,
    );
  }

  // Wyrm (8611) adjacent melee: single [4085, 0] attack from Wyrms.plugin.js, single [4084, 0] hit (npc-combat-defs.json
  // also defines sounds.hit=4084, no double-play), and [4105, 0] death from npc-combat-sounds.json.
  const wyrmMelee = fighter(t, 8611, HOME, [HOME[0] + 1, HOME[1], 0]);
  assert.equal(CombatFactory.getMethod(wyrmMelee.npc).playsOwnAttackSound?.(), true, 'wyrm 8611 plays its own attack sounds');
  assert.equal(wyrmMelee.npc.getCurrentDefinition().getHitSound(), 4084);
  CombatFactory.executeHit(new PendingHit(wyrmMelee.player, wyrmMelee.npc, CombatFactory.MELEE_COMBAT, 0));
  assert.deepEqual(wyrmMelee.heardWithDelay, [[4084, 0]], 'wyrm 8611 hit must send a single [4084, 0]');
  wyrmMelee.heardWithDelay.length = 0;
  wyrmMelee.npc.getCombat().setTarget(wyrmMelee.player);
  assert.equal(wyrmMelee.npc.getCombat().performNewAttack(true), true, 'wyrm 8611 should perform adjacent melee attack');
  assert.deepEqual(wyrmMelee.heardWithDelay, [[4085, 0]], 'wyrm 8611 adjacent melee must send [[4085, 0]]');
  wyrmMelee.heardWithDelay.length = 0;
  wyrmMelee.npc.getCombat().addDamage(wyrmMelee.player, 10);
  new NPCDeathTask(wyrmMelee.npc, true).execute();
  assert.deepEqual(wyrmMelee.heardWithDelay, [[4105, 0]], 'wyrm 8611 death must send [[4105, 0]]');

  // Wyrm (8611) magic at distance: [[4085, 5], [1965, 20]] private SynthSound packets.
  const wyrmMagic = fighter(t, 8611, HOME, [HOME[0] + 4, HOME[1], 0]);
  wyrmMagic.npc.getCombat().setTarget(wyrmMagic.player);
  assert.equal(wyrmMagic.npc.getCombat().performNewAttack(true), true, 'wyrm 8611 should perform magic attack at range');
  assert.deepEqual(wyrmMagic.heardWithDelay, [[4085, 5], [1965, 20]], 'wyrm 8611 magic must send [[4085, 5], [1965, 20]]');

  // Shadow Wyrm (10399): single hit [[4084, 0]], death [[4105, 0]], and NpcCombatSounds.attack silent.
  const shadowWyrm = fighter(t, 10399, HOME, [HOME[0] + 1, HOME[1], 0]);
  assert.equal(shadowWyrm.npc.getCurrentDefinition().getHitSound(), 4084);
  CombatFactory.executeHit(new PendingHit(shadowWyrm.player, shadowWyrm.npc, CombatFactory.MELEE_COMBAT, 0));
  assert.deepEqual(shadowWyrm.heardWithDelay, [[4084, 0]], 'shadow wyrm 10399 hit must send a single [[4084, 0]]');
  shadowWyrm.heardWithDelay.length = 0;
  NpcCombatSounds.attack(shadowWyrm.npc, shadowWyrm.player);
  assert.deepEqual(shadowWyrm.heardWithDelay, [], 'shadow wyrm 10399 NpcCombatSounds.attack must stay silent');
  shadowWyrm.npc.getCombat().addDamage(shadowWyrm.player, 10);
  new NPCDeathTask(shadowWyrm.npc, true).execute();
  assert.deepEqual(shadowWyrm.heardWithDelay, [[4105, 0]], 'shadow wyrm 10399 death must send [[4105, 0]]');
});

test('Melzar the Mad sends a private hit and death cue without a generic attack sound (#4745)', (t) => {
  // Rev 243 ad3d17b3bc2a41959eb0c3ca0f646ab4, last hit at 19345 and death at 19346.
  const f = fighter(t, 823);
  const def = f.npc.getCurrentDefinition();
  assert.deepEqual([def.getAttackAnim(), def.getDefenceAnim(), def.getDeathAnim()], [423, 425, 836]);
  const hit = encodeSound(513, { loops: 1, delay: 0 });
  const death = encodeSound(512, { loops: 1, delay: 0 });
  const sounds = () => f.frames.filter(frame => frame[0] === hit[0]);
  NpcCombatSounds.attack(f.npc, f.player); // The quest handles kick and spell sounds.
  assert.deepEqual(sounds(), []);
  CombatFactory.executeHit(new PendingHit(f.player, f.npc, CombatFactory.MELEE_COMBAT, 0));
  const afterHit = sounds();
  f.npc.getCombat().addDamage(f.player, 10);
  new NPCDeathTask(f.npc, true).execute();
  assert.deepEqual({ afterHit, afterDeath: sounds() }, { afterHit: [hit], afterDeath: [hit, death] });
});

test('monsters that fought in silence play each recorded sound once, on its own event (#4745)', (t) => {
  // scripts/npc-recorded-sounds.json has the recording and tick of every row.
  const { rows } = require('../scripts/npc-recorded-sounds.json');
  const expected = new Map();
  for (const { npc, kind, sound, delay } of rows) {
    if (!expected.has(npc)) expected.set(npc, {});
    expected.get(npc)[kind] = [[sound, delay]];
  }
  assert.deepEqual(expected.get(10722), { hit: [[539, 0]], attack: [[537, 0]], death: [[538, 0]] }, 'Wilderness ice spider');
  assert.deepEqual(expected.get(3286), { attack: [[469, 0]] }, 'hobgoblin');
  assert.deepEqual(expected.get(4184), { attack: [[386, 0]], death: [[387, 0]] }, 'crocodile');
  assert.deepEqual(expected.get(7277), { hit: [[550, 0]], death: [[549, 0]] }, 'Catacombs jelly');
  assert.deepEqual(expected.get(2790), { attack: [[369, 0]] }, 'cow');
  for (const [npcId, kinds] of expected) {
    const f = fighter(t, npcId);
    const during = (event) => {
      const from = f.heardWithDelay.length;
      event();
      return f.heardWithDelay.slice(from);
    };
    const heard = {
      hit: during(() => CombatFactory.executeHit(new PendingHit(f.player, f.npc, CombatFactory.MELEE_COMBAT, 0))),
      attack: during(() => {
        f.npc.getCombat().setTarget(f.player);
        f.npc.getCombat().performNewAttack(true);
      }),
      death: during(() => {
        f.npc.getCombat().addDamage(f.player, 10);
        new NPCDeathTask(f.npc, true).execute();
      }),
    };
    for (const [kind, sounds] of Object.entries(kinds)) assert.deepEqual(heard[kind], sounds, `npc ${npcId} ${kind}`);
  }
});
