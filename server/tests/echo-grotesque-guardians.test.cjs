// From server/: node --test tests/echo-grotesque-guardians.test.cjs (after yarn build).
//
// The Leagues VI Echo Grotesque Guardians against the Wiki (Grotesque Guardians (Echo)) and the
// Leagues VI recordings (docs/echo-grotesque-guardians.md): Dusk (Echo)'s cone and orbs, Dawn and
// Definitely Not Dusk joining, phase 2's leap and echoing flames, the trample, and the kill.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
const core = PluginManager.getCoreApi();

let Common, EchoFight, Kills, Roof, tasks, objects, events;
let answers = {};

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  new NpcDefinitionLoader().load();
  Common = require('../plugins/bosses/grotesqueguardians/Common.GrotesqueGuardians');
  EchoFight = require('../plugins/bosses/grotesqueguardians/EchoFight.GrotesqueGuardians');
  Kills = require('../plugins/bosses/grotesqueguardians/Kills.GrotesqueGuardians');
  Roof = require('../plugins/bosses/grotesqueguardians/Roof.GrotesqueGuardians');
  tasks = [];
  objects = [];
  events = [];
  const api = new Proxy({
    core: {
      ...core,
      TaskManager: { submit: (task) => tasks.push(task) },
      ObjectManager: { register: (object) => objects.push(object), deregister: (object) => { objects = objects.filter((o) => o !== object); } },
    },
    persistAttribute: () => {},
    emitCustomEvent(name, event) { events.push({ name, event }); answers[name]?.(event); },
  }, { get: (target, key) => target[key] ?? (() => {}) });
  Common.init(api);
});

const loc = (x, y) => new core.Location(x, y, 0);
const DUSK = [1694, 4575];

function fakeNpc(id, x, y, { hp, max = hp, size = 4 } = {}) {
  let tile = loc(x, y);
  let transform = -1;
  const npc = {
    hitpoints: hp, anims: [], untargetable: false, interacting: null, exact: null,
    getId: () => (transform !== -1 ? transform : id),
    setNpcTransformationId: (to) => { transform = to; },
    getLocation: () => tile,
    moveTo: (to) => { tile = to; },
    exactMove: (to, options) => { npc.exact = { to, options }; tile = to; },
    glides: 0,
    teleportInView: (to) => { npc.glides += 1; tile = to; },
    getSize: () => size,
    getHitpoints: () => npc.hitpoints,
    setHitpoints: (value) => { npc.hitpoints = value; },
    getMaxHitpoints: () => max,
    performAnimation: (anim) => npc.anims.push(anim.getId?.() ?? anim),
    setUntargetable: (value) => { npc.untargetable = value; },
    faceAngle: undefined,
    setFaceAngle: (angle) => { npc.faceAngle = angle; },
    setFace: (direction) => { npc.spawnFace = direction; },
    setMobileInteraction: (mobile) => { npc.interacting = mobile; },
    setTakesNoDamage: () => {},
    getCombat: () => ({ reset: () => {} }),
    getMovementQueue: () => ({ setBlockMovement: () => {} }),
    isRegistered: () => true,
  };
  return npc;
}

function fakePlayer(x, y) {
  let tile = loc(x, y);
  const player = {
    damage: [], messages: [], said: [], varbits: {}, sounds: [], tileGraphics: [], graphics: [], locAnims: [], attributes: {}, prayers: new Set(),
    getLocation: () => tile,
    moveTo: (to) => { tile = to; },
    isRegistered: () => true,
    getHitpoints: () => 99,
    sendMessage: (m) => player.messages.push(m),
    forceChat: (text) => player.said.push(text),
    getAttribute: (key) => player.attributes[key],
    setAttribute: (key, value) => { player.attributes[key] = value; },
    performGraphic: (graphic) => player.graphics.push(graphic.getId()),
    performAnimation: () => {},
    getBlockAnim: () => 424,
    getPrayerActive: () => [...Array(40)].map((_, i) => player.prayers.has(i)),
    setForceMovement: (movement) => { player.forced = movement; },
    getForceMovement: () => player.forced ?? null,
    getPacketSender: () => ({
      sendGraphic: (graphic, at) => player.tileGraphics.push({ id: graphic.getId(), delay: graphic.getDelay(), x: at.getX(), y: at.getY() }),
      sendAreaSound: () => {},
      sendVarbit: (id, value) => { player.varbits[id] = value; },
      sendObjectAnimation: (object, anim) => player.locAnims.push([object, anim.getId?.() ?? anim]),
      sendSound: (id, volume, delay) => player.sounds.push([id, delay]),
    }),
    getCombat: () => ({ reset: () => {}, getHitQueue: () => ({ addPendingDamage: (hits) => player.damage.push(...hits.map((h) => h.getDamage())) }) }),
    getMovementQueue: () => ({ reset: () => {}, setBlockMovement: () => {} }),
  };
  return player;
}

/** The roof as EchoFight sees it: its player, its floor, and the Guardians it spawns. */
function fakeRoof(player) {
  const [minX, maxX, minY, maxY] = Common.data.roof.floor;
  const roof = {
    player, spawned: [], removed: [], completed: 0, bell: { bell: true }, area: null,
    players: () => [player],
    contains: (l) => l.getX() >= minX && l.getX() <= maxX && l.getY() >= minY && l.getY() <= maxY,
    spawn: (id, [x, y], role) => {
      const npc = fakeNpc(id, x, y, { hp: 450 });
      npc.__ggRole = role;
      roof.spawned.push({ id, x, y, role, npc });
      return npc;
    },
    removeNpc: (npc) => roof.removed.push(npc),
    redressed: [],
    redressEcho: (npc, role) => roof.redressed.push(role),
    completeEcho: () => { roof.completed += 1; },
    startedAt: 0,
  };
  return roof;
}

function newFight(px = 1696, py = 4574) {
  const player = fakePlayer(px, py);
  const roof = fakeRoof(player);
  const dusk = fakeNpc(Common.echoIds.npcs.dusk, ...DUSK, { hp: 1080, size: 6 });
  const fight = new EchoFight.EchoFight(roof, dusk, () => 0);
  roof.fight = fight;
  roof.dusk = dusk;
  dusk.__ggRoof = roof;
  return { fight, roof, dusk, player };
}

/** Runs `n` of the fight's ticks. */
function ticks(fight, player, n) {
  for (let i = 0; i < n; i++) fight.tick([player]);
}

const rel = (tiles, [x0, y0]) => tiles.map(({ x, y, delay }) => [x - x0, y - y0, delay]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);

test('every Echo name resolves from the cache', () => {
  const { npcs, locs, spotanims } = Common.echoIds;
  assert.deepEqual([npcs.dusk, npcs.dawnSpawn, npcs.dawn, npcs.dndSpawn, npcs.dnd], [7888, 7850, 7852, 7849, 7882]);
  assert.equal(locs.fire, 55909);
  assert.equal(locs.bell, 55814);
  assert.equal(spotanims.cone, 3641);
  assert.equal(spotanims.line, 3645);
});

test("the cone: a row of 3 then 5 centred on a player beside a side, a fan out of a corner (recorded shapes)", () => {
  const fp = { x: 0, y: 0, size: 6 };
  // South side, x 3: the recorded tiles relative to Dusk's south-west corner.
  assert.deepEqual(rel(EchoFight.coneTiles(fp, 3, -1), [0, 0]),
    [[1, -2, 20], [2, -2, 20], [2, -1, 10], [3, -2, 20], [3, -1, 10], [4, -2, 20], [4, -1, 10], [5, -2, 20]]);
  // Beside the south-east corner tile, from the south or the east: the same fan.
  const fan = [[5, -3, 30], [5, -2, 20], [5, -1, 10], [6, -2, 30], [6, -1, 20], [6, 0, 10], [7, -1, 30], [7, 0, 20], [8, 0, 30]];
  assert.deepEqual(rel(EchoFight.coneTiles(fp, 5, -1), [0, 0]), fan);
  assert.deepEqual(rel(EchoFight.coneTiles(fp, 6, 0), [0, 0]), fan);
  // The north-west corner, and the west side.
  assert.deepEqual(rel(EchoFight.coneTiles(fp, -1, 5), [0, 0]),
    [[-3, 5, 30], [-2, 5, 20], [-2, 6, 30], [-1, 5, 10], [-1, 6, 20], [-1, 7, 30], [0, 6, 10], [0, 7, 20], [0, 8, 30]]);
  assert.deepEqual(rel(EchoFight.coneTiles(fp, -1, 4), [0, 0]),
    [[-2, 2, 20], [-2, 3, 20], [-2, 4, 20], [-2, 5, 20], [-2, 6, 20], [-1, 3, 10], [-1, 4, 10], [-1, 5, 10]]);
});

test('the echoing flames run 8 steps from his middle toward the player, 10 cycles a step (recorded lines)', () => {
  const fp = { x: 0, y: 0, size: 6 };
  assert.deepEqual(rel(EchoFight.lineTiles(fp, 2, -1), [0, 0]),
    [[2, -5, 70], [2, -4, 60], [2, -3, 50], [2, -2, 40], [2, -1, 30], [2, 0, 20], [2, 1, 10], [2, 2, 0]]);
  assert.deepEqual(rel(EchoFight.lineTiles(fp, -1, 2), [0, 0]),
    [[-5, 2, 70], [-4, 2, 60], [-3, 2, 50], [-2, 2, 40], [-1, 2, 30], [0, 2, 20], [1, 2, 10], [2, 2, 0]]);
  // Off the axes, two tiles a step, as recorded for a player north-west and north-east of him.
  assert.deepEqual(rel(EchoFight.lineTiles(fp, -1, 5), [0, 0]),
    [[-5, 7, 70], [-5, 8, 70], [-4, 7, 60], [-3, 6, 50], [-3, 7, 50], [-2, 5, 40], [-2, 6, 40], [-1, 5, 30], [0, 4, 20], [0, 5, 20], [1, 3, 10], [1, 4, 10], [2, 3, 0]]);
  assert.deepEqual(rel(EchoFight.lineTiles(fp, 4, 6), [0, 0]),
    [[3, 3, 0], [3, 4, 10], [3, 5, 20], [4, 4, 10], [4, 5, 20], [4, 6, 30], [4, 7, 40], [4, 8, 50], [5, 7, 40], [5, 8, 50], [5, 9, 60], [5, 10, 70], [6, 10, 70]]);
});

test("Dusk attacks 6 ticks after the player arrives, then every 6: the cone beside a side, which hits a player still in it", () => {
  const { fight, dusk, player } = newFight(1696, 4574);
  const ids = Common.echoIds;
  ticks(fight, player, 5);
  assert.deepEqual(dusk.anims, [], 'nothing before tick 6');
  ticks(fight, player, 1);
  assert.deepEqual(dusk.anims, [ids.seqs.slash]);
  const cone = player.tileGraphics.filter((g) => g.id === ids.spotanims.cone);
  assert.equal(cone.length, 8, 'a row of 3 and a row of 5');
  assert.ok(cone.some((g) => g.x === 1696 && g.y === 4574 && g.delay === 10), "the player's own tile, in the first row");
  ticks(fight, player, 1);
  assert.equal(player.damage.length, 1, 'still in the cone at the end of the tick after: queued, so it shows the tick after that');
  assert.ok(player.damage[0] >= 25 && player.damage[0] <= 32, `25-32 (Wiki): ${player.damage[0]}`);
  ticks(fight, player, 5);
  assert.equal(dusk.anims.length, 2, 'the next attack 6 ticks on');
  player.moveTo(loc(1691, 4570));
  ticks(fight, player, 1);
  assert.equal(player.damage.length, 1, 'stepped out of it: no hit');
});

test('Dusk throws two orbs at a player diagonal to him or 2+ tiles away', () => {
  const { fight, dusk, player } = newFight(1692, 4573);
  ticks(fight, player, 6);
  assert.deepEqual(dusk.anims, [Common.echoIds.seqs.ranged]);
  assert.equal(EchoFight.besideSide({ x: 1694, y: 4575, size: 6 }, 1693, 4574), false, 'diagonal to a corner');
  assert.equal(EchoFight.besideSide({ x: 1694, y: 4575, size: 6 }, 1694, 4574), true);
  fight.stop();
});

test('Dawn appears below 90% to the east, lands on her perch and blasts three tiles round the player', () => {
  const { fight, dusk, roof, player } = newFight(1696, 4574);
  const ids = Common.echoIds;
  fight.nextDuskAttack = Infinity;
  dusk.hitpoints = 973;
  ticks(fight, player, 1);
  assert.equal(roof.spawned.length, 0, 'at 90% still alone');
  dusk.hitpoints = 970;
  ticks(fight, player, 1);
  const [{ id, x, y, role, npc: dawn }] = roof.spawned;
  assert.deepEqual([id, x, y, role], [ids.npcs.dawnSpawn, 1705, 4573, 'dawn']);
  assert.equal(player.varbits[Common.ids.varbits.dawnStatueHidden], 1, 'her statue goes');
  assert.equal(dawn.untargetable, true);
  ticks(fight, player, 8);
  assert.equal(dawn.getLocation().getX(), 1701, '4 tiles west, off her plinth');
  assert.equal(dawn.getId(), ids.npcs.dawn);
  assert.equal(dawn.untargetable, false, 'attackable once landed');
  ticks(fight, player, 8);
  assert.equal(dawn.anims.at(-1), ids.seqs.dawnStun, 'her first blasts 8 ticks after she lands');
  const shadows = player.tileGraphics.filter((g) => [ids.spotanims.shadow90, ids.spotanims.shadow120, ids.spotanims.shadow150].includes(g.id));
  assert.equal(shadows.length, 3);
  assert.ok(shadows.some((g) => g.x === 1696 && g.y === 4574), "one on the player's tile");
  ticks(fight, player, 6);
  assert.ok(player.messages.includes(Common.message('stoned')), 'standing still: trapped in stone');
  assert.ok(player.graphics.includes(ids.spotanims.stoned), 'with the stoning graphic on the player');
  assert.ok(player.damage.every((d) => d <= 12));
});

test("Dawn's blast traps only a player on its tile both the tick before it lands and as it lands", () => {
  const away = loc(1696, 4581);
  const run = (onBefore, onLanding) => {
    const { fight, dusk, player } = newFight(1696, 4574);
    fight.nextDuskAttack = Infinity;
    dusk.hitpoints = 970;
    ticks(fight, player, 9);
    fight.dawn.__ggNextAttack = Infinity;
    const centre = loc(1696, 4574);
    fight.lastTile = centre;
    fight.dawnAttack(player);
    // Centre to Dawn's middle is 7 tiles: lands 35 + 70 = 105 cycles on, the 4th tick after the
    // attack's (sent outside the fight's tick here, so one more).
    player.moveTo(onBefore ? centre : away);
    ticks(fight, player, 4);
    player.moveTo(onLanding ? centre : away);
    ticks(fight, player, 1);
    return player.messages.filter((m) => m === Common.message('stoned')).length > 0;
  };
  assert.equal(run(true, true), true, 'stood still');
  assert.equal(run(true, false), false, 'stepped off as it lands');
  assert.equal(run(false, true), false, 'stepped on as it lands');
});

test('Definitely Not Dusk appears below two thirds (recorded) to the west and brings down debris 4 ticks after he lands, knocking out a player under a rock', () => {
  const { fight, dusk, roof, player } = newFight(1696, 4574);
  const ids = Common.echoIds;
  fight.nextDuskAttack = Infinity;
  dusk.hitpoints = 720;
  ticks(fight, player, 1);
  assert.equal(fight.dnd, null, 'two thirds exactly: not yet');
  assert.equal(roof.spawned.some((s) => s.role === 'definitely-not-dusk'), false);
  dusk.hitpoints = 719;
  ticks(fight, player, 1);
  const dnd = roof.spawned.find((s) => s.role === 'definitely-not-dusk');
  assert.deepEqual([dnd.id, dnd.x, dnd.y], [ids.npcs.dndSpawn, 1685, 4573]);
  assert.equal(player.varbits[Common.ids.varbits.duskStatueHidden], 1);
  ticks(fight, player, 8);
  fight.dawn.__ggNextAttack = Infinity;
  assert.equal(dnd.npc.getLocation().getX(), 1689);
  assert.equal(dnd.npc.getId(), ids.npcs.dnd);
  const before = player.tileGraphics.length;
  ticks(fight, player, 4);
  assert.equal(dnd.npc.anims.at(-1), ids.seqs.dndDebris);
  const rocks = player.tileGraphics.slice(before).filter((g) => String(Object.entries(Common.ids.spotanims).find(([, v]) => v === g.id)?.[0]).startsWith('shadow'));
  assert.ok(rocks.length >= 9 && rocks.length <= 14, `9-11 rocks and up to 3 aimed: ${rocks.length}`);
  assert.ok(rocks.every((g) => Common.data.roof.floor[0] <= g.x && g.x <= Common.data.roof.floor[1]), 'all on the roof');
  // Under one as it lands: 10-17 and knocked out (Wiki), each rock on its one tile.
  const under = (g) => g.x >= DUSK[0] && g.x < DUSK[0] + 6 && g.y >= DUSK[1] && g.y < DUSK[1] + 6;
  const rock = rocks.find((g) => !under(g));
  player.moveTo(loc(rock.x, rock.y));
  fight.dnd.__ggNextAttack = Infinity;
  player.damage.length = 0;
  ticks(fight, player, 9);
  assert.ok(player.messages.includes(Common.message('knockedOut')));
  assert.ok(player.damage.some((d) => d >= 10 && d <= 17), `10-17: ${player.damage}`);
});

test("Definitely Not Dusk's line sits where Leagues VI put it: not at 732 of Dusk's 1,098, but at 727 (recorded)", () => {
  // Dusk's bar fills in 237/01144, 01150 and 01156 fit 1,098 hitpoints and nothing else. A hit leaving
  // 732 (exactly two thirds) did not bring him (01144 t6158, the tick's first hitsplat); one leaving 727 did (01144 t6703), as did
  // 722 (01156 t8199) and 720 (01144 t5736), which 65% would have missed.
  const { dndBelow } = Common.data.echo.phases;
  assert.ok(dndBelow > 727 / 1098 && dndBelow <= 732 / 1098, `within the recorded bounds: ${dndBelow}`);
  for (const [left, comes] of [[732, false], [727, true], [722, true], [720, true]]) {
    const { fight, dusk, player } = newFight(1696, 4574);
    fight.nextDuskAttack = Infinity;
    dusk.getMaxHitpoints = () => 1098;
    dusk.hitpoints = left;
    ticks(fight, player, 1);
    assert.equal(fight.dnd != null, comes, `${left} of 1,098`);
  }
});

test('phase 2 on the hit that takes Dusk below a third (recorded): he leaps south, the player is flung to the bell, and flames follow every attack', () => {
  const { fight, dusk, roof, player } = newFight(1696, 4574);
  const ids = Common.echoIds;
  fight.nextDuskAttack = Infinity;
  fight.dawn = fakeNpc(0, 0, 0, { hp: 0 });
  fight.dnd = fakeNpc(0, 0, 0, { hp: 0 });
  dusk.hitpoints = 360;
  ticks(fight, player, 1);
  assert.equal(fight.phase, 1, 'a third exactly: not yet');
  dusk.hitpoints = 359;
  ticks(fight, player, 1);
  assert.equal(fight.phase, 2);
  player.moveTo(loc(...Common.data.echo.arena.flungTo));
  assert.deepEqual([dusk.exact.to.getX(), dusk.exact.to.getY()], [1694, 4572]);
  assert.equal(dusk.anims.at(-1), ids.seqs.special);
  assert.deepEqual(player.said, ['Arghhh!']);
  assert.equal(tasks.length > 0, true, 'the fling is a forced movement');
  assert.equal(player.forced.getDirection(), 2, 'live sends angle 0 (south), which is direction 2');
  ticks(fight, player, 2);
  assert.deepEqual(player.locAnims.at(-1), [roof.bell, ids.seqs.bell], 'the bell swings');
  // His next attack 11 ticks after the leap: beside his new south side, the cone and the flames toward the player.
  player.moveTo(loc(1696, 4571));
  ticks(fight, player, 8);
  assert.equal(dusk.anims.at(-1), ids.seqs.special, 'nothing yet');
  ticks(fight, player, 1);
  assert.equal(dusk.anims.at(-1), ids.seqs.slash);
  const line = player.tileGraphics.filter((g) => g.id === ids.spotanims.line);
  assert.equal(line.length, 8, 'straight down: one tile a step');
  assert.equal(player.damage.length, 0);
  const rolls = [];
  const roll = Common.randomInt;
  Common.randomInt = (a, b) => { rolls.push([a, b]); return roll(a, b); };
  try { ticks(fight, player, 1); } finally { Common.randomInt = roll; }
  assert.ok(rolls.some(([a, b]) => a === 25 && b === 34), 'the phase-2 cone rolls up to 34 (237/01156 hits 29-37)');
  assert.equal(player.damage.length, 3, "in the cone and on the line: the cone's one hit and two flames (237/01156 t8074: 18, 29, 19)");
  assert.ok(player.damage[0] >= 25 && player.damage[0] <= 34, 'the cone: 25-34 in phase 2 (Wiki)');
  assert.ok(player.damage.slice(1).every((d) => d >= 15 && d <= 20), 'the flames: 15-20 each');
  // On the line but out of the cone: the flames alone.
  player.damage.length = 0;
  fight.orbs = () => {}; // Two or more tiles out he throws orbs; only the flames matter here.
  player.moveTo(loc(1696, 4568));
  ticks(fight, player, 6);
  assert.equal(player.damage.length, 2, 'two flame hits, no cone');
  assert.ok(player.damage.every((d) => d >= 15 && d <= 20));
  assert.ok(objects.some((o) => o.getId() === ids.locs.fire), 'fire rises on the line');
  const fires = objects.length;
  ticks(fight, player, 20);
  assert.ok(objects.length < fires + 8, 'and goes 15 ticks after it rose');
  fight.stop();
  assert.equal(objects.filter((o) => o.getId() === ids.locs.fire).length, 0, 'none left when the fight stops');
});

test("standing under Dusk tramples the player", () => {
  const { fight, player } = newFight(1696, 4577);
  fight.nextDuskAttack = Infinity;
  ticks(fight, player, 1);
  assert.deepEqual(player.messages, [Common.message('trampled')]);
  assert.ok(player.damage[0] >= 20 && player.damage[0] <= 32);
});

test("Dusk's death takes the other two with him, sends the duration, and his own death completes the encounter", () => {
  const { fight, dusk, roof, player } = newFight(1696, 4574);
  const ids = Common.echoIds;
  fight.nextDuskAttack = Infinity;
  const dawn = fakeNpc(ids.npcs.dawn, 1701, 4573, { hp: 300 });
  const dnd = fakeNpc(ids.npcs.dnd, 1689, 4573, { hp: 300 });
  dawn.__ggActive = true;
  dnd.__ggActive = true;
  fight.dawn = dawn;
  fight.dnd = dnd;
  dusk.hitpoints = 0;
  const cycle = core.World.getProcessCycle;
  core.World.getProcessCycle = () => 1129;
  roof.startedAt = 1000;
  try { ticks(fight, player, 1); } finally { core.World.getProcessCycle = cycle; }
  assert.equal(fight.over, true);
  assert.deepEqual(player.messages, ['Fight duration: <col=ff0000>1:17.4</col> (new personal best)']);
  assert.deepEqual([dawn.anims, dnd.anims], [[], []], 'theirs a tick after his');
  ticks(fight, player, 1);
  assert.equal(dawn.anims[0], ids.seqs.dawnDeath);
  assert.equal(dawn.getId(), ids.npcs.dawnDying);
  assert.equal(dnd.anims[0], ids.seqs.duskSmash);
  assert.equal(dnd.getId(), ids.npcs.duskDeath);
  ticks(fight, player, 1);
  assert.equal(dawn.anims[1], ids.seqs.dawnSmash);
  // Each queued a tick early: the world drains removals at the start of the next tick, the recorded one.
  ticks(fight, player, 2);
  assert.deepEqual(roof.removed, [dnd], 'Definitely Not Dusk queued at 4, gone at 5');
  ticks(fight, player, 1);
  assert.deepEqual(roof.removed, [dnd, dawn], 'Dawn queued at 5, gone at 6');
  assert.equal(dusk.getId(), ids.npcs.duskDeath, 'his smash at 3');
  assert.deepEqual(roof.redressed, ['definitely-not-dusk-death', 'dawn-death', 'dusk-death'], 'each in its Echo death model');
  const claim = { npc: dawn, handled: false };
  roof.echo = { token: 'tok' };
  dawn.__ggRoof = roof;
  Kills.claimEchoDrops(claim);
  assert.equal(claim.handled, true, 'an Echo gargoyle drops nothing through NpcDrops');
  assert.equal(roof.completed, 0);
  ticks(fight, player, 1);
  assert.deepEqual(roof.removed, [dnd, dawn, dusk], 'Dusk queued at 6, gone at 7');
  assert.equal(roof.completed, 0);
  ticks(fight, player, 1);
  assert.equal(roof.completed, 1, 'his death played out (7 ticks): the encounter completes');
  assert.equal(dusk.anims[0], ids.seqs.duskDeath, "his own death animation, not the core's");
});

test("an Echo gargoyle's death is the fight's: the core's is prevented, and one killed first dies as it does with Dusk", () => {
  const { fight, dusk, roof, player } = newFight(1696, 4574);
  const ids = Common.echoIds;
  fight.nextDuskAttack = Infinity;
  roof.echo = { token: 'tok' };
  roof.fight = fight;
  const dawn = fakeNpc(ids.npcs.dawn, 1701, 4573, { hp: 0 });
  Object.assign(dawn, { __ggActive: true, __ggRoof: roof });
  fight.dawn = dawn;
  const event = { npc: dawn, preventDeath: false };
  Kills.echoBeforeDeath(event);
  assert.equal(event.preventDeath, true, 'no core death: it would turn her back to her base form as she leaves');
  Kills.echoBeforeDeath({ npc: dawn, preventDeath: false });
  ticks(fight, player, 1);
  assert.deepEqual(dawn.anims, [ids.seqs.dawnDeath], 'once, at once');
  ticks(fight, player, 1);
  assert.deepEqual(dawn.anims, [ids.seqs.dawnDeath, ids.seqs.dawnSmash]);
  assert.deepEqual(roof.redressed, ['dawn-death']);
  ticks(fight, player, 4);
  assert.deepEqual(roof.removed, [dawn]);
  assert.equal(fight.over, false, 'Dusk fights on');
  const other = { npc: fakeNpc(1, 0, 0, { hp: 0 }), preventDeath: false };
  Kills.echoBeforeDeath(other);
  assert.equal(other.preventDeath, false, 'anything else dies as usual');
});

test('Dawn and Definitely Not Dusk glide off their plinths over the 4 ticks of their jump or flight', () => {
  const { fight, dusk, roof, player } = newFight(1696, 4574);
  const { arena } = Common.data.echo;
  fight.nextDuskAttack = Infinity;
  dusk.hitpoints = 640;
  ticks(fight, player, 9);
  for (const { npc, role } of roof.spawned) {
    const dawn = role === 'dawn';
    assert.equal(npc.glides, 0, `${role}: no tile-a-tick walk held behind the sequence`);
    assert.deepEqual([npc.exact.to.getX(), npc.exact.to.getY()], dawn ? [1701, 4573] : [1689, 4573]);
    assert.deepEqual(npc.exact.options, { endCycles: 120, angle: dawn ? arena.dawnFaceAngle : arena.dndFaceAngle });
  }
  // Added facing along their way down, as live's spawn angle: Dawn west, Definitely Not Dusk east.
  const face = (role) => roof.spawned.find((s) => s.role === role).npc.spawnFace;
  assert.equal(face('dawn'), core.Direction.WEST);
  assert.equal(face('definitely-not-dusk'), core.Direction.EAST);
});

test('the completion completes the Echo encounter once, then rolls the normal table on his middle tile', () => {
  const player = fakePlayer(1696, 4574);
  const dusk = fakeNpc(Common.echoIds.npcs.dusk, 1694, 4572, { hp: 0, size: 6 });
  const roof = { fight: { stop: () => {} }, player, echo: { token: 'tok' }, dusk, guardians: () => [dusk], clearGuardians: () => { roof.cleared = true; } };
  events = [];
  answers = { 'echo-boss:completed': (event) => { event.completed = true; } };
  try {
    Roof.Roof.prototype.completeEcho.call(roof, roof.fight);
    Roof.Roof.prototype.completeEcho.call(roof, roof.fight);
  } finally {
    answers = {};
  }
  const names = events.map((e) => e.name);
  assert.deepEqual(names, ['echo-boss:completed', 'npc-drops:roll-table', 'npc-drops:roll', 'npc-drops:place', 'echo-boss:release']);
  assert.equal(events[4].event.token, 'tok', 'released, so the next Yes can claim another');
  const place = events[3].event;
  assert.deepEqual([place.location.getX(), place.location.getY()], [1697, 4575], "on Dusk's middle tile");
  assert.equal(events[0].event.token, 'tok');
  assert.equal(roof.echo.token, null);
  assert.equal(roof.cleared, true);
});

test("every style hurts Dusk (Echo) and Definitely Not Dusk; plain melee can't reach Dawn (Wiki)", () => {
  const { fight, dusk } = newFight(1696, 4574);
  const { CombatType } = core;
  const attacker = { isPlayer: () => true, getAsPlayer: () => ({ getWeapon: () => null }) };
  const hit = (type) => {
    const parts = [12].map((value) => { let damage = value; return { getDamage: () => damage, setDamage: (v) => { damage = v; } }; });
    return { parts, getAttacker: () => attacker, getCombatType: () => type, getHits: () => parts, updateTotalDamage: () => {} };
  };
  const dawn = fakeNpc(Common.echoIds.npcs.dawn, 1701, 4573, { hp: 450 });
  const dnd = fakeNpc(Common.echoIds.npcs.dnd, 1689, 4573, { hp: 450 });
  Object.assign(dawn, { __ggFight: fight, __ggActive: true, __ggRole: 'dawn' });
  Object.assign(dnd, { __ggFight: fight, __ggActive: true, __ggRole: 'definitely-not-dusk' });
  fight.dawn = dawn;
  fight.dnd = dnd;
  for (const [npc, type, lands] of [[dusk, CombatType.MELEE, true], [dusk, CombatType.MAGIC, true], [dusk, CombatType.RANGED, true],
    [dawn, CombatType.MELEE, false], [dawn, CombatType.RANGED, true], [dnd, CombatType.MELEE, true], [dnd, CombatType.MAGIC, true]]) {
    const h = hit(type);
    const event = { npc, hit: h, combatType: type, attacker, immune: false };
    Roof.guardianImmune(event);
    Roof.guardianHit({ npc, hit: h });
    assert.equal(event.immune ? 0 : h.parts[0].getDamage(), lands ? 12 : 0, `${npc.__ggRole ?? 'dusk'} ${type}`);
  }
});

test("a player dead before Dusk (Echo)'s completion gets neither the Echo's credit nor the Guardians' table", () => {
  const player = Object.assign(fakePlayer(1696, 4574), { getHitpoints: () => 0 });
  const dusk = fakeNpc(Common.echoIds.npcs.dusk, 1694, 4572, { hp: 0, size: 6 });
  const fight = Object.assign(Object.create(EchoFight.EchoFight.prototype), { over: true, stopped: false, events: [], fires: new Map(), downCycle: 77 });
  const roof = Object.assign(Object.create(Roof.Roof.prototype), { player, echo: { token: 'tok' }, dusk, fight, bell: null,
    area: { destroy: () => {} }, clearGuardians: () => { roof.fight = null; } });
  events = [];
  // As EchoBosses answers: a dead player's completion is refused.
  answers = { 'echo-boss:completed': (event) => { event.completed = event.player.getHitpoints() > 0; } };
  try {
    roof.destroy();
  } finally {
    answers = {};
  }
  const names = events.map((e) => e.name);
  assert.ok(names.includes('echo-boss:completed'), 'asked');
  assert.equal(names.filter((n) => n.startsWith('npc-drops:')).length, 0, 'no table rolled onto the roof they left');
  assert.equal(names.filter((n) => n === 'echo-boss:release').length, 1, 'released once');
});

test('leaving during his death still completes the encounter', () => {
  const player = fakePlayer(1696, 4574);
  const dusk = fakeNpc(Common.echoIds.npcs.dusk, 1694, 4572, { hp: 0, size: 6 });
  const fight = Object.assign(Object.create(EchoFight.EchoFight.prototype), { over: true, stopped: false, events: [], fires: new Map(), downCycle: 77 });
  const roof = Object.assign(Object.create(Roof.Roof.prototype), { player, echo: { token: 'tok' }, dusk, fight, bell: null,
    area: { destroy: () => { roof.destroyed = true; } }, clearGuardians: () => { roof.fight = null; } });
  events = [];
  roof.destroy();
  const names = events.map((e) => e.name);
  assert.ok(names.includes('echo-boss:completed'), 'credited on the way out');
  assert.equal(events.find((e) => e.name === 'echo-boss:completed').event.endedAt, 77);
  assert.equal(names.filter((n) => n === 'echo-boss:release').length, 1, 'released once');
  assert.equal(roof.destroyed, true);
});

test("the Echo's Dawn and Definitely Not Dusk never count as a Slayer kill; Dusk (Echo) is the encounter's", () => {
  const roof = { echo: { token: 't' } };
  const dusk = fakeNpc(Common.echoIds.npcs.dusk, ...DUSK, { hp: 0, size: 6 });
  const dnd = fakeNpc(Common.echoIds.npcs.dnd, 1689, 4573, { hp: 0 });
  roof.dusk = dusk;
  dusk.__ggRoof = roof;
  dnd.__ggRoof = roof;
  const asked = (npc) => { const query = { npc, eligible: true }; Kills.dawnKillEligible(query); return query.eligible; };
  assert.equal(asked(dnd), false);
  assert.equal(asked(dusk), true);
});

test('the passage up gives the encounter up when the claim is gone or the player moved', () => {
  const Echo = require('../plugins/bosses/grotesqueguardians/Echo.GrotesqueGuardians');
  const player = fakePlayer(3426, 3541);
  player.getLocation = (() => { const at = new core.Location(3426, 3541, 2); return () => at; })();
  player.getDialogueManager = () => ({ startDialogues: () => {} });
  player.getPacketSender = () => ({ sendSubInterface: () => {}, closeSubInterface: () => {} });
  events = [];
  tasks = [];
  Echo.goUp(player, 'gone');
  for (const task of tasks) for (let i = 0; i < 5; i++) task.execute?.();
  const names = events.map((e) => e.name);
  assert.ok(names.includes('echo-boss:validate'));
  assert.ok(names.includes('echo-boss:release'), 'not valid: released, not taken up');
});

test("Dusk turns to the player after his arrival tick, and the others once they land: no angle is held after that", () => {
  const { fight, dusk, roof, player } = newFight(1696, 4574);
  dusk.setFaceAngle(2033);
  fight.nextDuskAttack = Infinity;
  ticks(fight, player, 1);
  assert.equal(dusk.faceAngle, null, 'a held angle would snap him back every tick');
  assert.equal(dusk.interacting, player);
  dusk.hitpoints = 960;
  ticks(fight, player, 1);
  const dawn = roof.spawned[0].npc;
  ticks(fight, player, 8);
  assert.equal(dawn.faceAngle, null);
  assert.equal(dawn.interacting, player);
});

test('a rock hits the player who stood on its tile at the end of the tick before it lands', () => {
  const { fight, dusk, player } = newFight(1690, 4568);
  fight.nextDuskAttack = Infinity;
  dusk.hitpoints = 640;
  ticks(fight, player, 12);
  fight.dawn.__ggNextAttack = Infinity;
  fight.dnd.__ggNextAttack = fight.tickCount + 1;
  const before = player.tileGraphics.length;
  const random = Math.random;
  Math.random = () => 0; // one rock, 3 tiles south-west of the player, the 6-tick fall
  try { ticks(fight, player, 1); } finally { Math.random = random; }
  fight.dnd.__ggNextAttack = Infinity;
  const shadow = player.tileGraphics.slice(before).find((g) => g.id === Common.ids.spotanims.shadow180);
  assert.ok(shadow, 'a 6-tick rock');
  // Onto it on the landing tick itself: too late, as recorded.
  ticks(fight, player, 5);
  player.moveTo(loc(shadow.x, shadow.y));
  ticks(fight, player, 1);
  assert.equal(player.messages.includes(Common.message('knockedOut')), false, 'stepped on as it landed');
  // Standing there at the end of the tick before the next one lands: hit.
  Math.random = () => 0;
  fight.dnd.__ggNextAttack = fight.tickCount + 1;
  try { ticks(fight, player, 1); } finally { Math.random = random; }
  fight.dnd.__ggNextAttack = Infinity;
  const next = player.tileGraphics.filter((g) => g.id === Common.ids.spotanims.shadow180).at(-1);
  player.moveTo(loc(next.x, next.y));
  ticks(fight, player, 6);
  assert.equal(player.messages.includes(Common.message('knockedOut')), true);
});

test("an Echo visit's bell does nothing: a new Echo starts at the entrance", () => {
  const player = fakePlayer(1696, 4582);
  let started = false;
  const roof = Object.assign(Object.create(Roof.Roof.prototype), { player, echo: { token: null }, area: { isDestroyed: () => false },
    fighting: () => false, start: () => { started = true; } });
  player.attributes[Roof.ROOF_ATTRIBUTE] = roof;
  const handled = Roof.ringBell({ player, objectId: Common.ids.locs.bell[0], object: null, option: 'Ring' });
  assert.equal(handled, true);
  assert.equal(started, false);
});

test('Echo gargoyles need no rock hammer', () => {
  const Finishers = require('../plugins/skills/slayer/Finishers.Slayer');
  Finishers.init?.({ core, onNpcBeforeDeath: () => {}, onItemOnNpc: () => {}, onCustomEvent: () => {} });
  const npc = { getCurrentDefinition: () => ({ getName: () => 'Dusk' }), getAttribute: (key) => (key === 'echo-boss:encounter' ? { token: 't' } : undefined),
    getCombat: () => ({ getKiller: () => null }) };
  const event = { npc, preventDeath: false };
  Finishers.beforeDeath(event);
  assert.equal(event.preventDeath, false);
});
