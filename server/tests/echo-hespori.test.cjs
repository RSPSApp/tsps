// From server/: node --test tests/echo-hespori.test.cjs (after yarn build).
//
// The Leagues VI Echo Hespori on the real engine: every plugin loaded, a real Demonic Pacts character
// with the Kourend echo orb answering the orb's Yes, the real Echo service, world ticks, the real hit
// queue and NPC death. Only the network is stubbed. Expected values are the Wiki's (Hespori (Echo)) and,
// where it says nothing, the recorded Leagues V fights' (docs/echo-hespori.md).
process.env.DISABLE_PLAYER_BOTS = '1';
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');

const PROJECTILES_PACKET = 84; // ServerPacketId.PROJECTILES (a TypeScript const enum).
const SOUTH = [[1243, 10083], [1245, 10080], [1247, 10083], [1249, 10080], [1251, 10083]];
const NORTH = [[1243, 10091], [1245, 10094], [1247, 10091], [1249, 10094], [1251, 10091]];
const EAST = [[1253, 10087], [1254, 10086], [1254, 10087], [1254, 10088]];
const IMMUNE = 'The Hespori is currently immune to your attacks.';
let core, Hespori, Patches, Data, patch, ids, next = 2300;

before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PM.getCoreApi();
  new (require('../dist/game/definition/loader/impl/NpcDefinitionLoader').NpcDefinitionLoader)().load();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(1246, 10085);
  PM.emitServerStartup({});
  Hespori = require('../plugins/skills/farming/Hespori.Farming');
  Patches = require('../plugins/skills/farming/Patches.Farming');
  Data = require('../plugins/skills/farming/Data.Farming');
  patch = Data.CACHE.patches.find(p => p.type === 'HESPORI');
  const C = core.CacheDefinitions;
  ids = {
    ranged: C.getSpotanimId('leagues_6_hespori_range_proj'), magic: C.getSpotanimId('leagues_6_hespori_magic_proj'),
    impact: C.getSpotanimId('leagues_6_hespori_magic_impact'), vine: C.getSpotanimId('leagues_6_hespori_vine_proj'),
    burst: C.getSpotanimId('leagues_6_hespori_vine_impact'), shadow: C.getSpotanimId('gargboss_debris_shadow_90'),
    dormant: C.getNpcId('hespori_healer_inactive'), awake: C.getNpcId('hespori_healer_active'),
  };
});
after(() => PM.emitServerShutdown({}));

const tick = (n = 1) => { for (let i = 0; i < n; i++) core.World.process(); };
const now = () => core.World.getProcessCycle();

function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A Demonic Pacts character with the Kourend echo orb and a spade outside the cave, recording what the server sends. */
function character(t) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setUsername(`echohespori${next++}`);
  player.setAttribute('bot-skip-persistence', true);
  player.setProfile('league');
  player.setAttribute('league:type', 6);
  // A league character is sent home from an area it hasn't unlocked: unlock the Farming Guild's and the cave's.
  const { areaAt } = require('../plugins/modes/leagueareas/Regions.LeagueAreaUnlocks');
  player.setAttribute('league:areas', [...new Set([areaAt(6, 1230, 3730), areaAt(6, 1246, 10085)].filter(a => a !== null))]);
  player.setLocation(new core.Location(1230, 3730, 0));
  for (const skill of [core.Skill.HITPOINTS, core.Skill.DEFENCE, core.Skill.PRAYER]) player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  player.setHitpoints(99);
  assert.equal(core.World.getPlayers().add(player), true);
  player.setNeedsPlacement(false);
  player.getInventory().add(new core.Item(core.ItemIdentifiers.KOUREND_ECHO_ORB, 1));
  player.getInventory().add(new core.Item(Data.itemId('Spade'), 1));
  const log = { messages: [], projectiles: [], graphics: [], tileGraphics: [], sounds: [], splats: [], scripts: [] };
  t.mock.method(player, 'sendMessage', text => log.messages.push([now(), text]));
  const perform = player.performGraphic.bind(player);
  t.mock.method(player, 'performGraphic', g => { log.graphics.push([now(), g.getId(), g.getDelay(), g.getHeight()]); perform(g); });
  const sender = player.getPacketSender();
  const sound = sender.sendSound.bind(sender);
  t.mock.method(sender, 'sendSound', (id, volume, delay) => { log.sounds.push([now(), id, delay]); return sound(id, volume, delay); });
  const typed = sender.sendTypedMessage.bind(sender);
  t.mock.method(sender, 'sendTypedMessage', (type, text, ...rest) => { log.messages.push([now(), text]); return typed(type, text, ...rest); });
  const tileGraphic = sender.sendGraphic.bind(sender);
  t.mock.method(sender, 'sendGraphic', (g, at) => { log.tileGraphics.push([now(), g.getId(), g.getDelay(), at.getX(), at.getY()]); return tileGraphic(g, at); });
  const sub = sender.sendSubInterface.bind(sender);
  t.mock.method(sender, 'sendSubInterface', (uid, id, type, options) => { log.scripts.push([now(), id, options?.postScripts?.[0]?.args]); return sub(uid, id, type, options); });
  const tickHit = player.addTickHit.bind(player);
  t.mock.method(player, 'addTickHit', hit => { log.splats.push([now(), hit.getDamage(), hit.getHitmask?.()]); tickHit(hit); });
  t.mock.method(player.getSession(), 'sendClientPacket', frame => {
    if (frame[0] === PROJECTILES_PACKET) {
      const count = frame.readUInt16BE(3);
      for (let i = 0; i < count; i++) {
        const shot = frame.subarray(5 + i * 23);
        log.projectiles.push([now(), { id: shot.readUInt16BE(0), start: shot.readUInt16BE(19), end: shot.readUInt16BE(21),
          angle: shot[16], startHeight: shot.readUInt16BE(7), endHeight: shot.readUInt16BE(14) }]);
      }
    }
    return true;
  });
  t.after(() => {
    Hespori.hesporiLogout({ player, logout: true });
    player.getArea()?.leave(player, true);
    core.TaskManager.cancelTasks(player);
    if (player.isRegistered()) core.World.getPlayers().removes(player);
    tick();
  });
  return { player, log };
}

/** Answers the orb's Yes; the next tick the Echo is up. */
function enter(f, seed = 7) {
  f.yes = now();
  PM.emitCustomEvent('echo-boss:start', { player: f.player, boss: 'hespori', handled: false, random: seeded(seed) });
  tick();
  const fight = Hespori.ECHO_FIGHTS.get(f.player);
  assert.ok(fight?.boss, 'the Echo Hespori is up a tick after the Yes');
  f.fight = fight;
  f.boss = fight.boss;
  f.spawn = now();
  return fight;
}

/** A player's attack on `target` through the real hit queue, landing `delay` ticks later. */
function queue(f, target, damage, type = core.CombatType.MELEE, delay = 0, hitAmount = 1) {
  const method = new (class extends core.CombatMethod { type() { return type; } })();
  core.CombatFactory.addPendingHit(new core.PendingHit(f.player, target, method, { delay, damage, hitAmount, rollAccuracy: false, experience: false, handleAfterHitEffects: false }));
}

/** A player's hit landing on `target` this tick. */
function strike(f, target, damage, type = core.CombatType.MELEE) {
  queue(f, target, damage, type);
  tick();
}

const flowerTiles = (fight) => fight.echo.flowers.map(npc => [npc.getLocation().getX(), npc.getLocation().getY()]).sort();
const sorted = (tiles) => [...tiles].sort();

test('the Yes resets the patch and fades; a tick later the Echo stands on the patch with fourteen dormant flowers', (t) => {
  const f = character(t);
  Object.assign(Patches.stateFor(f.player, patch), { crop: 'HESPORI', status: 'growing', stage: 1, nextAt: Number.MAX_SAFE_INTEGER });
  f.yes = now();
  PM.emitCustomEvent('echo-boss:start', { player: f.player, boss: 'hespori', handled: false, random: seeded(1) });
  assert.deepEqual(f.log.scripts.map(([at, , args]) => [at - f.yes, args]), [[0, [0, 255, 0, 0, 50]]]);
  tick();
  assert.notEqual(Patches.stateFor(f.player, patch).crop, 'HESPORI', 'Wiki: fighting it resets the patch, discarding the seed');
  const fight = Hespori.ECHO_FIGHTS.get(f.player);
  const boss = fight.boss;
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], [1243, 10085]);
  assert.deepEqual([boss.getLocation().getX(), boss.getLocation().getY()], [1246, 10086]);
  assert.equal(boss.getMaxHitpoints(), 900);
  assert.equal(boss.getHitpoints(), 900);
  assert.deepEqual(flowerTiles(fight), sorted([...SOUTH, ...NORTH, ...EAST]));
  assert.ok(fight.echo.flowers.every(npc => npc.getId() === ids.dormant && npc.getNpcTransformationId() === -1));
  assert.ok(f.log.sounds.some(([at, id]) => at === now() && id === 4059));
  tick();
  assert.deepEqual(f.log.scripts.map(([at, , args]) => [at - f.yes, args]).slice(0, 2), [[0, [0, 255, 0, 0, 50]], [2, [0, 0, 0, 255, 50]]]);
  // A dormant flower's tile can't be walked on.
  assert.notEqual(fight.area.getClip(new core.Location(1243, 10083, 0)), 0);
  // Except one north flower's tile, which live leaves walkable.
  assert.equal(fight.area.getClip(new core.Location(1251, 10091, 0)), 0);
});

test('a teleport during the fade leaves the Echo unstarted, and the patch keeps its seed', (t) => {
  const f = character(t);
  Object.assign(Patches.stateFor(f.player, patch), { crop: 'HESPORI', status: 'growing', stage: 1, nextAt: Number.MAX_SAFE_INTEGER });
  PM.emitCustomEvent('echo-boss:start', { player: f.player, boss: 'hespori', handled: false, random: seeded(1) });
  // Walking is held, but a teleport cast in the fade's tick still moves the player.
  f.player.moveTo(new core.Location(1233, 3728, 0));
  tick();
  assert.equal(Hespori.ECHO_FIGHTS.has(f.player), false);
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], [1233, 3728]);
  assert.equal(Patches.stateFor(f.player, patch).crop, 'HESPORI');
  assert.ok(f.log.messages.some(([, text]) => text === 'The Echo encounter could not be started.'));
});

test('its first attack comes 8 ticks after it appears, then one every 6 ticks (Wiki)', (t) => {
  const f = character(t);
  enter(f);
  tick(30);
  const turns = [...new Set(f.log.projectiles.filter(([, p]) => p.id === ids.ranged || p.id === ids.magic).map(([at]) => at - f.spawn))];
  assert.deepEqual(turns.slice(0, 4), [8, 14, 20, 26]);
});

test('spores: 25 cycles plus 5 a tile in flight, two a turn, hitting 2 and 2-3 ticks later; Protect from Missiles caps each at 2', (t) => {
  const f = character(t);
  const fight = enter(f, 3);
  // Two spores every turn: no magic, no vine, no poison.
  fight.echo.random = () => 0.9;
  f.player.getPrayerActive()[core.PrayerHandler.PROTECT_FROM_MISSILES] = true;
  // One tile from its east edge.
  f.player.moveTo(new core.Location(1249, 10087, 0));
  // The teleport drops the boss's target, and the hunt that would take it back needs a sight line to the boss's south-west
  // tile, which the patch's own solid tiles cut off from the east. A player who walked here would still be its target.
  tick();
  fight.boss.getCombat().attack(f.player);
  tick(40);
  const shots = f.log.projectiles.filter(([, p]) => p.id === ids.ranged);
  assert.ok(shots.length >= 4);
  for (const [, shot] of shots) {
    assert.ok([30, 55].includes(shot.start));
    assert.equal(shot.end - shot.start, 25 + 5 * 1);
    assert.equal(shot.angle, 8);
  }
  // Spores, not poison (green) or a vine (30+).
  const spores = f.log.splats.filter(([at, damage, mask]) => at > f.spawn && mask !== core.HitMask.GREEN && damage < 30);
  assert.ok(spores.length > 0);
  assert.ok(spores.every(([, damage]) => damage <= 2), `spore splats ${JSON.stringify(spores)}`);
});

test('the magic wave: 90 to 150 cycles, its impact and sound on landing, a hit 5 ticks after; Protect from Magic stops it, and it poisons', (t) => {
  const f = character(t);
  // A seed that casts magic first.
  const fight = enter(f, 11);
  fight.echo.random = () => 0.01;
  tick(9);
  const cast = f.log.projectiles.find(([, p]) => p.id === ids.magic);
  assert.ok(cast, 'a magic attack');
  const castAt = cast[0];
  assert.deepEqual([cast[1].start, cast[1].end], [90, 150]);
  assert.ok(f.log.graphics.some(([at, id, delay, height]) => at === castAt && id === ids.impact && delay === 150 && height === 124));
  assert.ok(f.log.sounds.some(([at, id, delay]) => at === castAt && id === 4063 && delay === 150));
  tick(6);
  const landed = f.log.splats.filter(([at]) => at === castAt + 5);
  assert.equal(landed.length, 1, `wave splat ${JSON.stringify(f.log.splats)}`);
  if (landed[0][1] > 0) assert.ok(f.player.getPoisonDamage() > 0 || f.player.isPoisoned?.(), 'a damaging wave poisons');
  // Prayed against.
  f.player.getPrayerActive()[core.PrayerHandler.PROTECT_FROM_MAGIC] = true;
  f.log.projectiles.length = 0; f.log.splats.length = 0;
  tick(12);
  const next = f.log.projectiles.find(([, p]) => p.id === ids.magic);
  assert.ok(next);
  tick(6);
  assert.deepEqual(f.log.splats.filter(([at]) => at === next[0] + 5).map(([, d]) => d), [0]);
});

test('the vine wave: a one-spore turn, the vine and shadow 2 ticks later, the burst over that quarter 4 ticks after and 30-38 to a player still on it', (t) => {
  const f = character(t);
  const fight = enter(f, 5);
  // Ranged with a vine every eligible turn.
  fight.echo.random = (() => { let i = 0; return () => (i++ % 2 === 0 ? 0.9 : 0.1); })();
  f.player.moveTo(new core.Location(1244, 10086, 0)); // west of it
  tick(40);
  const vine = f.log.projectiles.find(([, p]) => p.id === ids.vine);
  assert.ok(vine, 'a vine thrown');
  const thrown = vine[0];
  const turn = f.log.projectiles.filter(([at, p]) => p.id === ids.ranged && at === thrown - 2);
  assert.equal(turn.length, 1, 'one spore on the turn before the vine');
  assert.deepEqual([vine[1].start, vine[1].end], [0, 145]);
  assert.ok(f.log.tileGraphics.some(([at, id, delay, x, y]) => at === thrown && id === ids.shadow && delay === 55 && x === 1242 && y === 10087));
  assert.ok(f.log.sounds.some(([at, id]) => at === thrown && id === 4062));
  const bursts = f.log.tileGraphics.filter(([at, id]) => at === thrown + 4 && id === ids.burst);
  assert.equal(bursts.length, 44, 'the west pattern');
  assert.ok(f.log.sounds.some(([at, id, delay]) => at === thrown + 4 && id === 9884 && delay === 6));
  assert.ok(f.log.sounds.some(([at, id, delay]) => at === thrown + 4 && id === 9883 && delay === 86));
  const hit = f.log.splats.filter(([at, damage]) => at === thrown + 5 && damage >= 30 && damage <= 38);
  assert.equal(hit.length, 1, `a vine hit ${JSON.stringify(f.log.splats.filter(([at]) => at > thrown))}`);
  // Never twice within 20 ticks.
  const vines = f.log.projectiles.filter(([, p]) => p.id === ids.vine).map(([at]) => at);
  for (let i = 1; i < vines.length; i++) assert.ok(vines[i] - vines[i - 1] >= 20);
});

test('the vine wave misses a player off its tiles, and its quarter follows the player', (t) => {
  const { sideOf, patternTiles } = require('../plugins/skills/farming/EchoHespori.Farming');
  assert.equal(sideOf(1244, 10086), 'west');
  assert.equal(sideOf(1251, 10088), 'east');
  assert.equal(sideOf(1247, 10081), 'south');
  assert.equal(sideOf(1245, 10093), 'north');
  // Recorded diagonals: south-west and south-east of it went south.
  assert.equal(sideOf(1244, 10084), 'south');
  assert.equal(sideOf(1250, 10084), 'south');
  assert.deepEqual(['west', 'east', 'south', 'north'].map(side => patternTiles(side).length), [44, 44, 46, 46]);
  const f = character(t);
  const fight = enter(f, 5);
  fight.echo.random = (() => { let i = 0; return () => (i++ % 2 === 0 ? 0.9 : 0.1); })();
  f.player.moveTo(new core.Location(1244, 10086, 0));
  tick(14);
  const vine = f.log.projectiles.find(([, p]) => p.id === ids.vine);
  assert.ok(vine);
  // Step off the west tiles before the burst.
  f.player.moveTo(new core.Location(1247, 10095, 0));
  tick(8);
  assert.equal(f.log.splats.filter(([at, d]) => at === vine[0] + 5 && d >= 30).length, 0);
});

test('at 75% all fourteen flowers wake with their prayers; the Hespori is immune and never casts magic until they are dead', (t) => {
  const f = character(t);
  const fight = enter(f, 9);
  const boss = f.boss;
  strike(f, boss, 230);
  assert.equal(boss.getHitpoints(), 670);
  assert.equal(fight.echo.awake.size, 14);
  const icon = (x, y) => fight.echo.flowers.find(n => n.getLocation().getX() === x && n.getLocation().getY() === y).getHeadIcon();
  for (const [x, y] of [...NORTH, ...SOUTH]) assert.equal(icon(x, y), 6, `north/south ${x},${y}`);
  for (const [x, y] of EAST) assert.equal(icon(x, y), 0, `east ${x},${y}`);
  assert.ok(fight.echo.flowers.every(n => n.getNpcTransformationId() === ids.awake && n.getHitpoints() === 10));
  // Immune: the hit lands as 0 and the player is told.
  strike(f, boss, 50);
  assert.equal(boss.getHitpoints(), 670);
  assert.ok(f.log.messages.some(([, text]) => text === IMMUNE));
  // A north flower prays against missiles and magic: ranged takes 6 of its 10, the next hit the rest.
  const north = fight.echo.flowers.find(n => n.getLocation().getX() === 1243 && n.getLocation().getY() === 10091);
  strike(f, north, 3, core.CombatType.RANGED);
  assert.equal(north.getHitpoints(), 4);
  strike(f, north, 3, core.CombatType.RANGED);
  assert.equal(north.getHitpoints(), 0);
  // A south one dies to one melee hit.
  const south = fight.echo.flowers.find(n => n.getLocation().getX() === 1243 && n.getLocation().getY() === 10083);
  strike(f, south, 1, core.CombatType.MELEE);
  assert.equal(south.getHitpoints(), 0);
  // Its tile gets a dormant flower 3 ticks after the fatal hit.
  tick(3);
  const replaced = fight.echo.flowers.find(n => n.getLocation().getX() === 1243 && n.getLocation().getY() === 10091);
  assert.notEqual(replaced, north);
  assert.equal(replaced.getId(), ids.dormant);
  // No magic while any is awake.
  f.log.projectiles.length = 0;
  fight.echo.random = () => 0.01;
  tick(30);
  assert.equal(f.log.projectiles.filter(([, p]) => p.id === ids.magic).length, 0);
  // Kill the rest by the style each doesn't pray against; then the Hespori takes damage again.
  for (const npc of [...fight.echo.awake]) strike(f, npc, 1, npc.getHeadIcon() === 0 ? core.CombatType.RANGED : core.CombatType.MELEE);
  assert.equal(fight.echo.awake.size, 0);
  strike(f, boss, 10);
  assert.equal(boss.getHitpoints(), 660);
});

test('the immunity: an attack started while flowers are awake does nothing, one already on its way lands; a thrall does nothing, Vengeance gets through; no poison; a flower killed outside a combat hit is replaced', (t) => {
  const f = character(t);
  const fight = enter(f, 9);
  const boss = f.boss;
  // Started before the hit that wakes the flowers: it lands in full after it.
  queue(f, boss, 40, core.CombatType.MAGIC, 3);
  strike(f, boss, 230);
  assert.equal(fight.echo.awake.size, 14);
  assert.equal(f.log.messages.filter(([, text]) => text === IMMUNE).length, 0);
  tick(3);
  assert.equal(boss.getHitpoints(), 630);
  // Started after: nothing, and the player is told as it starts.
  const told = now();
  queue(f, boss, 50, core.CombatType.MAGIC, 3);
  assert.ok(f.log.messages.some(([at, text]) => at === told && text === IMMUNE));
  tick(4);
  assert.equal(boss.getHitpoints(), 630);
  boss.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(15, core.HitMask.RED).setOrigin('thrall')]);
  tick();
  assert.equal(boss.getHitpoints(), 630);
  boss.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(15, core.HitMask.RED).markReflected().setOrigin('vengeance').setSource(f.player)]);
  tick();
  assert.equal(boss.getHitpoints(), 615);
  // Wiki: immune to poison and venom.
  core.CombatFactory.poisonEntity(boss, 16);
  assert.equal(boss.isPoisoned(), false);
  const flower = [...fight.echo.awake][0];
  const tile = [flower.getLocation().getX(), flower.getLocation().getY()];
  flower.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(10, core.HitMask.RED)]);
  tick();
  assert.equal(flower.getHitpoints(), 0);
  // The fight's own tick sees it the tick after.
  tick();
  assert.equal(fight.echo.isAwake(flower), false);
  tick(3);
  const replaced = fight.echo.flowers.find(n => n.getLocation().getX() === tile[0] && n.getLocation().getY() === tile[1]);
  assert.notEqual(replaced, flower);
  assert.equal(replaced.getId(), ids.dormant);
  for (const npc of [...fight.echo.awake]) strike(f, npc, 1, npc.getHeadIcon() === 0 ? core.CombatType.RANGED : core.CombatType.MELEE);
  strike(f, boss, 10);
  assert.equal(boss.getHitpoints(), 605);
});

test('at 50% the east four and four to six of the others wake, all praying against melee; at 25% all fourteen again', (t) => {
  const f = character(t);
  const fight = enter(f, 13);
  const boss = f.boss;
  const clear = () => { for (const npc of [...fight.echo.awake]) strike(f, npc, 1, npc.getHeadIcon() === 0 ? core.CombatType.RANGED : core.CombatType.MELEE); };
  strike(f, boss, 225); clear(); tick(4);
  strike(f, boss, 225);
  const awake = [...fight.echo.awake];
  const at = n => `${n.getLocation().getX()},${n.getLocation().getY()}`;
  const east = new Set(EAST.map(([x, y]) => `${x},${y}`));
  assert.equal(awake.filter(n => east.has(at(n))).length, 4);
  const others = awake.filter(n => !east.has(at(n))).length;
  assert.ok(others >= 4 && others <= 6, `${others} north/south flowers`);
  assert.ok(awake.every(n => n.getHeadIcon() === 0));
  clear(); tick(4);
  strike(f, boss, 225);
  assert.equal(fight.echo.awake.size, 14);
});

test('the kill: the Echo service credits it, the player is back in the cave a tick later, and the patch holds the harvest (no Farming XP)', (t) => {
  const f = character(t);
  const fight = enter(f, 17);
  const boss = f.boss;
  // Past the flowers.
  fight.echo.phase = 3;
  boss.setHitpoints(5);
  const xp = f.player.getSkillManager().getExperience(core.Skill.FARMING);
  strike(f, boss, 5);
  const finalHit = now();
  let credited = null;
  for (let i = 0; i < 12 && !credited; i++) {
    tick();
    credited = f.log.messages.find(([, text]) => /Hespori \(Echo\)<\/col> kill count is/.test(text));
  }
  assert.ok(credited, `kill count line: ${JSON.stringify(f.log.messages)}`);
  assert.equal(credited[0] - finalHit, 4, 'the kill count comes 4 ticks after the final hit (recorded)');
  tick(2);
  assert.ok(!(f.player.getArea() === fight.area), 'out of the Echo instance');
  assert.ok(f.player.getArea() instanceof core.PrivateArea, 'in the Hespori cave');
  const state = Patches.stateFor(f.player, patch);
  assert.equal(state.status, 'grown');
  assert.ok(state.hesporiLoot.length >= 2, 'the table roll is in the patch');
  assert.equal(f.player.getPacketSender().getVarbit(patch.varbit), 8);
  // Clearing it with the spade hands the harvest out, without Farming XP.
  const before = f.player.getInventory().getFreeSlots();
  Hespori.harvestHespori(f.player, patch);
  tick(8);
  assert.ok(f.log.messages.some(([, text]) => text === 'You have successfully cleared this patch for new crops.'));
  assert.ok(f.player.getInventory().getFreeSlots() < before);
  assert.equal(f.player.getSkillManager().getExperience(core.Skill.FARMING), xp);
  assert.notEqual(Patches.stateFor(f.player, patch).crop, 'HESPORI');
});

test('a kill the Echo service refuses leaves no harvest; a kill by damage that is no combat hit is still credited', (t) => {
  const f = character(t);
  const fight = enter(f, 29);
  fight.echo.phase = 3;
  f.boss.setHitpoints(5);
  // Refused: a league without Echo bosses when the Echo is credited.
  f.player.setAttribute('league:type', 4);
  strike(f, f.boss, 5);
  tick(8);
  assert.equal(fight.accepted, false);
  assert.ok(!f.log.messages.some(([, text]) => /kill count is/.test(text)));
  assert.notEqual(Patches.stateFor(f.player, patch).status, 'grown', 'no harvest in the patch');
  // Typeless damage straight onto the hit queue, as a reflected hit lands.
  f.player.setAttribute('league:type', 6);
  f.player.moveTo(new core.Location(1230, 3730, 0));
  f.player.getArea()?.leave(f.player, false);
  tick();
  const again = enter(f, 31);
  again.echo.phase = 3;
  f.boss.setHitpoints(5);
  f.boss.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(5, core.HitMask.RED)]);
  let credited = null;
  for (let i = 0; i < 10 && !credited; i++) { tick(); credited = f.log.messages.find(([, text]) => /Hespori \(Echo\)<\/col> kill count is/.test(text)); }
  assert.ok(credited, 'credited');
  tick(2);
  assert.notEqual(f.player.getArea(), again.area, 'back in the cave');
  assert.equal(Hespori.ECHO_FIGHTS.has(f.player), false);
});

test('logging out between the kill count and the move back still leaves the harvest in the patch', (t) => {
  const f = character(t);
  const fight = enter(f, 37);
  fight.echo.phase = 3;
  f.boss.setHitpoints(5);
  strike(f, f.boss, 5);
  let credited = null;
  for (let i = 0; i < 10 && !credited; i++) { tick(); credited = f.log.messages.find(([, text]) => /kill count is/.test(text)); }
  assert.ok(credited);
  // The same tick as the kill count: gone before the move back.
  Hespori.hesporiLogout({ player: f.player, logout: true });
  tick(3);
  const state = Patches.stateFor(f.player, patch);
  assert.equal(state.status, 'grown');
  assert.ok(state.hesporiLoot.length >= 2, `harvest ${JSON.stringify(state.hesporiLoot)}`);
});

test('dying in the Echo ends it: no completion, and Arno holds what the death dropped', (t) => {
  const f = character(t);
  const fight = enter(f, 19);
  f.player.getInventory().add(new core.Item(core.ItemIdentifiers.RUNE_SCIMITAR, 1));
  let completed = 0;
  const api = PM.createApi('EchoHesporiDeathTest');
  api.onCustomEvent('echo-boss:completed', () => completed++);
  Hespori.hesporiDeathDrop({ player: f.player, dropEligible: true, item: new core.Item(core.ItemIdentifiers.RUNE_SCIMITAR, 1) });
  Hespori.hesporiPlayerDeath({ player: f.player, killer: null });
  assert.equal(completed, 0);
  assert.equal(Hespori.ECHO_FIGHTS.has(f.player), false);
  assert.ok(fight.echo.stopped, 'the fight stops');
  assert.deepEqual(Patches.farmFor(f.player).deathbank.map(i => i.id), [core.ItemIdentifiers.RUNE_SCIMITAR]);
});

test('leaving by the exit ends it and leaves the patch reset', (t) => {
  const f = character(t);
  const fight = enter(f, 23);
  const exit = fight.area;
  Hespori.hesporiLogout({ player: f.player });
  exit.leave(f.player, false);
  tick(2);
  assert.equal(Hespori.ECHO_FIGHTS.has(f.player), false);
  assert.ok(fight.echo.stopped);
  assert.ok(fight.echo.flowers.length === 0);
  assert.notEqual(Patches.stateFor(f.player, patch).status, 'grown');
});

test('::echohesporihp sets the Echo Hespori\'s hitpoints, and ::echohespori brings the orb and a spade', (t) => {
  const Commands = require('../plugins/skills/farming/Commands.Farming');
  const f = character(t);
  f.player.getInventory().resetItems();
  Commands.toCave({ player: f.player });
  assert.ok(f.player.getInventory().contains(core.ItemIdentifiers.KOUREND_ECHO_ORB));
  assert.ok(f.player.getInventory().contains(Data.itemId('Spade')));
  tick();
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], [1230, 3730]);
  enter(f);
  Commands.setHitpoints({ player: f.player, parts: ['echohesporihp', '300'] });
  assert.equal(f.boss.getHitpoints(), 300);
  Commands.setHitpoints({ player: f.player, parts: ['echohesporihp', '5000'] });
  assert.equal(f.boss.getHitpoints(), 900);
});

test('one attack of several splats takes what a single splat would from a flower: 6 of 10 from a praying one, no more than it has from the rest', (t) => {
  const f = character(t);
  const fight = enter(f, 9);
  strike(f, f.boss, 230);
  const north = fight.echo.flowers.find(n => n.getLocation().getX() === 1243 && n.getLocation().getY() === 10091);
  queue(f, north, 3, core.CombatType.RANGED, 0, 2);
  tick();
  assert.equal(north.getHitpoints(), 4);
  const south = fight.echo.flowers.find(n => n.getLocation().getX() === 1243 && n.getLocation().getY() === 10083);
  queue(f, south, 1, core.CombatType.MELEE, 0, 3);
  tick();
  assert.equal(south.getHitpoints(), 0);
});