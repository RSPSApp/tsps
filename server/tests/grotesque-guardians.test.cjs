// From server/: node --test tests/grotesque-guardians.test.cjs (after yarn build).
//
// The Grotesque Guardians against the OSRS Wiki (Grotesque_Guardians, /Strategies, Dusk, Dawn):
// the roof's key and bell, who can be hurt by what in each phase, the phase changes at half
// health, the rockfall, spheres and prison, enraged Dusk's style switches, and the kill.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { before, test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { AccuracyFormulasDpsCalc } = require('../dist/game/content/combat/formula/AccuracyFormulasDpsCalc');
const core = PluginManager.getCoreApi();

let Common, Fight, Roof, Combat, Kills, tasks, onTaskAnswer, prayers, killTotal, dropEvents, heldEchoEntry;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  new NpcDefinitionLoader().load();
  Common = require('../plugins/bosses/grotesqueguardians/Common.GrotesqueGuardians');
  ({ Fight } = require('../plugins/bosses/grotesqueguardians/Fight.GrotesqueGuardians'));
  Roof = require('../plugins/bosses/grotesqueguardians/Roof.GrotesqueGuardians');
  Combat = require('../plugins/bosses/grotesqueguardians/Combat.GrotesqueGuardians');
  Kills = require('../plugins/bosses/grotesqueguardians/Kills.GrotesqueGuardians');
  tasks = [];
  onTaskAnswer = () => true;
  prayers = new Set();
  killTotal = undefined;
  dropEvents = [];
  const api = new Proxy({
    core: { ...core, TaskManager: { submit: (task) => tasks.push(task) } },
    persistAttribute: () => {},
    onCombatHitRoll: PluginManager.createApi('GuardiansTests').onCombatHitRoll,
    getPrayerHandler: () => ({
      PROTECT_FROM_MELEE: 'melee', PROTECT_FROM_MISSILES: 'missiles',
      isActivated: (_player, prayer) => prayers.has(prayer),
    }),
    emitCustomEvent(name, event) {
      if (name === 'slayer:on-task') event.onTask = onTaskAnswer(event);
      if (name === 'combat-achievements:count') event.total = killTotal;
      if (name.startsWith('npc-drops:')) dropEvents.push({ name, event });
      if (name === 'echo-boss:entry' && heldEchoEntry !== undefined) { event.handled = true; heldEchoEntry = event; }
    },
  }, { get: (target, key) => target[key] ?? (() => {}) });
  Common.init(api);
  Roof.attach(api);
  Combat.attach(api);
});

/** Runs every queued one-shot task. */
function flush() {
  const due = tasks;
  tasks = [];
  for (const task of due) task.execute();
}

const loc = (x, y) => new core.Location(x, y, 0);

function fakeGuardian(id, x, y, hp = 450) {
  let transform = -1;
  const npc = {
    hitpoints: hp, anims: [], sheltered: false, dying: false,
    setTakesNoDamage: (sheltered) => { npc.sheltered = sheltered; },
    isDyingFunction: () => npc.dying,
    getId: () => (transform !== -1 ? transform : id),
    setNpcTransformationId: (to) => { transform = to; },
    getLocation: () => loc(x, y),
    getSize: () => (npc.getId() >= Common.ids.npcs.duskPhase4Spawn ? 6 : 4),
    getHitpoints: () => npc.hitpoints,
    setHitpoints: (value) => { npc.hitpoints = value; },
    getMaxHitpoints: () => 450,
    performAnimation: (anim) => npc.anims.push(anim.getId?.() ?? anim),
    getCombat: () => ({ reset: () => {}, setAttackDelay: () => {} }),
    visible: true, untargetable: false, movedTo: null,
    setVisible: (visible) => { npc.visible = visible; },
    setUntargetable: (untargetable) => { npc.untargetable = untargetable; },
    moveTo: (to) => { npc.movedTo = to; },
  };
  return npc;
}

function fakePlayer(x = 1695, y = 4575) {
  let tile = loc(x, y);
  const player = {
    damage: [], messages: [], blocked: false, attributes: {}, varbits: {}, items: new Map(),
    getLocation: () => tile,
    moveTo: (to) => { tile = to; },
    isRegistered: () => true,
    isPlayer: () => true,
    getAsPlayer: () => player,
    getHitpoints: () => 99,
    sendMessage: (m) => player.messages.push(m),
    said: [], forced: null,
    forceChat: (text) => player.said.push(text),
    getForceMovement: () => player.forced,
    setForceMovement: (forced) => { player.forced = forced; },
    getAttribute: (key) => player.attributes[key],
    setAttribute: (key, value) => { player.attributes[key] = value; },
    boxes: [], anims: [], sounds: [], locAnims: [], faded: [], graphics: [], tileGraphics: [], areaSounds: [],
    performGraphic: (graphic) => player.graphics.push(graphic),
    getBlockAnim: () => 424,
    getPacketSender: () => ({
      sendGraphic: (graphic, tile) => player.tileGraphics.push({ id: graphic.getId(), delay: graphic.getDelay(), tile }),
      sendAreaSound: (id, x, y, level, loops, delay, radius) => player.areaSounds.push({ id, x, y, delay, radius }),
      sendVarbit: (id, value) => { player.varbits[id] = value; },
      sendObjectAnimation: (object, anim) => player.locAnims.push([object, anim.getId?.() ?? anim]),
      sendSound: (id, volume, delay) => player.sounds.push([id, delay]),
      sendSubInterface: () => player.faded.push('fade'),
      closeSubInterface: () => player.faded.push('close'),
    }),
    getDialogueManager: () => ({ startDialogues: (chain) => player.boxes.push(chain) }),
    performAnimation: (anim) => player.anims.push(anim.getId?.() ?? anim),
    getInventory: () => ({
      contains: (id) => (player.items.get(id) ?? 0) > 0,
      deleteNumber: (id, n) => player.items.set(id, (player.items.get(id) ?? 0) - n),
    }),
    getCombat: () => ({ reset: () => {}, holdFullStall: () => {}, getHitQueue: () => ({ addPendingDamage: (hits) => player.damage.push(...hits.map((h) => h.getDamage())) }) }),
    getMovementQueue: () => ({ reset() { return this; }, setBlockMovement: (value) => { player.blocked = value; } }),
    delayFor: () => {},
  };
  return player;
}

function fakeRoof(player) {
  const [minX, maxX, minY, maxY] = Common.data.roof.floor;
  return {
    players: () => (player ? [player] : []),
    area: new core.PrivateArea([]),
    contains: (l) => l.getX() >= minX && l.getX() <= maxX && l.getY() >= minY && l.getY() <= maxY,
  };
}

function newFight(player = fakePlayer()) {
  const { npcs } = Common.ids;
  const dusk = fakeGuardian(npcs.duskPhase1, 1689, 4573);
  const dawn = fakeGuardian(npcs.dawnPhase1, 1701, 4573);
  return { fight: new Fight(fakeRoof(player), dusk, dawn, () => 0), dusk, dawn, player };
}

/** A PendingHit-shaped hit from the player of `type`, with `damages` per splat. */
function fakeHit(attacker, type, damages) {
  const parts = damages.map((value) => {
    let damage = value;
    return { getDamage: () => damage, setDamage: (v) => { damage = v; } };
  });
  return { parts, getAttacker: () => attacker, getCombatType: () => type, getHits: () => parts, updateTotalDamage: () => {} };
}

/** Rolls the hit at the guardian and lands it, as the engine does. */
function strike({ npc, hit }) {
  const event = { npc, hit, combatType: hit.getCombatType(), attacker: hit.getAttacker(), immune: false };
  Roof.guardianImmune(event);
  hit.getBlockedDamage = () => (event.immune ? 1 : undefined);
  if (event.immune) for (const part of hit.parts) part.setDamage(0);
  Roof.guardianHit({ npc, hit });
}

test('every id resolves from the cache', () => {
  const { npcs, locs, items, varbits } = Common.ids;
  assert.deepEqual(Common.duskForms(), [7851, 7854, 7882, 7883, 7886, 7887, 7888, 7889]);
  assert.deepEqual(Common.dawnForms(), [7852, 7853, 7884, 7885]);
  assert.equal(npcs.duskPhase4, 7888);
  assert.equal(locs.entrance, 31681);
  assert.equal(locs.exit, 31674);
  assert.ok(locs.bell.includes(31669), 'the bell is clicked as its multiloc parent');
  assert.equal(items.key, 21724);
  assert.equal(varbits.unlocked, 2468);
});

test('phase 1: only Dawn can be hurt; at half health she flies up and Dusk fights alone', () => {
  const { fight, dusk, dawn } = newFight();
  assert.equal(fight.vulnerable(dawn), true);
  assert.equal(fight.vulnerable(dusk), false);
  dawn.hitpoints = 225;
  assert.equal(fight.checkPhase(), true);
  assert.equal(fight.phase, 2);
  assert.equal(dawn.getId(), Common.ids.npcs.dawnFlying);
  assert.equal(dusk.getId(), Common.ids.npcs.duskPhase2);
  assert.equal(fight.vulnerable(dawn), false);
  assert.equal(fight.vulnerable(dusk), true);
});

test('at half health Dawn flies up and leaves the roof, and comes back down for phase 3 (rsprox)', () => {
  const { fight, dusk, dawn, player } = newFight();
  const flyUp = Common.ids.seqs.dawnFlyUp;
  dawn.hitpoints = 225;
  fight.tick([player]);
  assert.equal(dawn.getId(), Common.ids.npcs.dawnFlying);
  const attack = { attacker: player, target: dawn, allow: null };
  Roof.flownOff(attack);
  assert.equal(attack.allow, false, 'nobody attacks her as she leaves');
  assert.equal(dawn.untargetable, false, 'a hit on its way still reaches her');
  assert.equal(dawn.anims.includes(flyUp), false);
  for (let i = 0; i < 2; i++) fight.tick([player]);
  assert.equal(dawn.anims.includes(flyUp), false);
  fight.tick([player]);
  assert.equal(dawn.anims.at(-1), flyUp, '3 ticks after taking her flying form');
  assert.equal(dawn.visible, true);
  fight.tick([player]);
  assert.equal(dawn.visible, true);
  fight.tick([player]);
  assert.equal(dawn.visible, false, '2 ticks after the climb');
  assert.equal(dawn.untargetable, true);

  dusk.hitpoints = 220;
  fight.tick([player]);
  assert.equal(fight.phase, 3);
  assert.equal(dawn.visible, true);
  assert.equal(dawn.untargetable, false);
  assert.deepEqual([dawn.movedTo.getX(), dawn.movedTo.getY()], Common.data.roof.dawnPerch);
  assert.equal(dawn.anims.at(-1), Common.ids.seqs.dawnFlyDown);
  assert.equal(dawn.hitpoints, 225, 'the same Dawn, with the health she left with');
});

test('Echo Guardians need the roof unlocked and 75 Slayer (the cache\'s leagues_echo_grotesque_guardians row)', () => {
  const Echo = require('../plugins/bosses/grotesqueguardians/Echo.GrotesqueGuardians');
  const player = fakePlayer();
  player.setAttribute(Common.UNLOCKED_ATTRIBUTE, true);
  player.getSkillManager = () => ({ getMaxLevel: () => 74 });
  const events = [], previous = Common.api.emitCustomEvent;
  Common.api.emitCustomEvent = (name, payload) => events.push({ name, payload });
  try { Echo.start({ player, boss: 'grotesque-guardians', handled: false }); }
  finally { Common.api.emitCustomEvent = previous; }
  assert.deepEqual(player.messages, ['You need a Slayer level of 75 to fight the Echo of the Grotesque Guardians.']);
  assert.equal(events.some((event) => event.name === 'echo-boss:claim'), false, 'refused before claiming a session');
});

test('phase 3 at half Dusk: Dawn comes down, safe until the lightning ends, then the spheres', () => {
  const { fight, dusk, dawn, player } = newFight();
  fight.phase = 2;
  dusk.hitpoints = 220;
  fight.tick([player]);
  assert.equal(fight.phase, 3);
  assert.equal(dusk.getId(), Common.ids.npcs.duskPhase3);
  assert.equal(dawn.getId(), Common.ids.npcs.dawnPhase3);
  assert.equal(fight.vulnerable(dawn), false);
  assert.equal(fight.vulnerable(dusk), false);
  while (fight.tickCount < fight.lightningUntil) fight.tick([player]);
  assert.equal(fight.vulnerable(dawn), true);
  assert.equal(fight.spheres.length, Common.data.spheres.count);
  assert.ok(player.damage.length > 0, 'a vortex always falls on the player');
});

test('lightning vortices in one batch never share a tile (recordings: no two of 16 ever did)', (t) => {
  const { fight, player } = newFight();
  t.mock.method(Common, 'randomInt', () => 1);
  fight.lightningUntil = fight.tickCount + 10;
  fight.tickLightning([player]);
  const tiles = fight.vortices.map((v) => [v.tile.getX(), v.tile.getY()]);
  assert.equal(new Set(tiles.map((tile) => tile.join(','))).size, tiles.length, 'no tile twice in the batch');
  assert.deepEqual(tiles, [[1695, 4575], [1696, 4576]], 'the player tile plus the one repeated offset, once');
});

test('two lightning vortices covering a player deal two hits on the landing tick (rsprox 2228)', () => {
  const { fight, player } = newFight();
  const tile = player.getLocation();
  fight.vortices = [
    { tile, lands: fight.tickCount },
    { tile: tile.transform(1, 0), lands: fight.tickCount },
  ];
  fight.tickVortices([player]);
  assert.equal(player.damage.length, 2, 'one damage roll per covering vortex');
  assert.equal(fight.vortices.length, 0);
});

test('a sphere left alone heals Dawn 90; one walked into is taken', () => {
  const { fight, dawn, player } = newFight(fakePlayer(1690, 4570));
  fight.phase = 3;
  dawn.hitpoints = 100;
  fight.spheres = [
    { tile: loc(1690, 4570), arrives: 5 },
    { tile: loc(1700, 4580), arrives: 5 },
  ];
  fight.tick([player]);
  assert.equal(fight.spheres.length, 1);
  fight.tickCount = 5;
  fight.tickSpheres([player]);
  assert.equal(dawn.hitpoints, 190);
  assert.equal(fight.spheres.length, 0);
});

test('Dawn finished: Dusk takes her essence, enrages and opens with a prison', () => {
  const { fight, dusk, dawn, player } = newFight();
  fight.phase = 3;
  dawn.hitpoints = 0;
  fight.tick([player]);
  assert.equal(fight.phase, 3, 'at 0 she waits for the rock hammer');
  dawn.dying = true;
  fight.tick([player]);
  assert.equal(fight.phase, 4);
  assert.equal(dusk.getId(), Common.ids.npcs.duskToPhase4);
  const ticks = (n) => { for (let i = 0; i < n; i++) fight.tick([player]); };
  ticks(6);
  assert.equal(dusk.getId(), Common.ids.npcs.duskPhase4Spawn);
  assert.equal(fight.prison, null);
  ticks(4);
  assert.ok(fight.prison, 'the prison closes round the player');
  assert.equal(fight.vulnerable(dusk), false, 'Dusk cannot be hurt during the first prison');
  ticks(10);
  assert.equal(fight.vulnerable(dusk), false);
  ticks(1);
  assert.equal(dusk.getId(), Common.ids.npcs.duskPhase4);
  assert.equal(fight.vulnerable(dusk), true, 'nor until he stands');
  fight.dawnDied();
  assert.equal(fight.prisons, 1, 'a second death report changes nothing');
});

/** The prison, up to the player landing in it. */
function imprisoned(fight, player) {
  fight.imprison(player);
  for (let i = 0; i < Common.data.prison.throwTicks; i++) fight.tick([player]);
  flush();
}

test('Dusk grows about his middle for the last phase and stays on the roof (rsprox)', () => {
  for (const [from, to] of [
    [[1695, 4570], [1694, 4569]], [[1691, 4569], [1690, 4568]], [[1697, 4579], [1696, 4577]], [[1700, 4578], [1699, 4577]],
    // Live has him a tile past the corner here.
    [[1689, 4567], [1689, 4567]],
  ]) {
    const { fight } = newFight();
    const dusk = fight.dusk = fakeGuardian(Common.ids.npcs.duskPhase1, ...from);
    fight.phase = 3;
    fight.dawnDied();
    for (let i = 0; i <= Common.data.enrage.grows; i++) fight.tick([]);
    assert.deepEqual([dusk.movedTo.getX(), dusk.movedTo.getY()], to, `from ${from}`);
  }
});

test('the prison throws the player, and its flames are up as they land (rsprox)', () => {
  const player = fakePlayer(1695, 4575);
  const { fight } = newFight(player);
  fight.phase = 4;
  const flames = () => player.tileGraphics.filter(({ id }) => id === Common.ids.spotanims.enragedLightning).length;
  fight.imprison(player);
  const { centre } = fight.prison;
  assert.deepEqual(player.said, ['Arghhh!']);
  assert.deepEqual(player.sounds, [[3201, 0]]);
  assert.equal(player.forced.getAnimation(), 1157);
  assert.deepEqual([player.forced.getEnd().getX(), player.forced.getEnd().getY()], [centre.getX() - 1695, centre.getY() - 4575]);
  fight.tick([player]);
  assert.equal(flames(), 0);
  fight.tick([player]);
  assert.equal(flames(), 15);
  flush();
  assert.equal(Common.chebyshev(player.getLocation(), centre), 0);
  for (let i = 0; i < 3; i++) fight.tick([player]);
  assert.ok(fight.prison);
  fight.tick([player]);
  assert.equal(fight.prison, null, '4 ticks after they went up');
});

test('a thrown player faces away from Dusk, and south or west from a diagonal (rsprox 228/02215 to 02217, 02224)', () => {
  const [north, east, south, west] = [0, 1, 2, 3];
  for (const [duskAt, from, facing] of [
    [[1696, 4574], [1693, 4576], west], [[1696, 4574], [1692, 4574], west], [[1696, 4574], [1695, 4574], west],
    [[1696, 4574], [1696, 4573], south], [[1690, 4567], [1695, 4575], north], [[1690, 4567], [1699, 4573], east],
    [[1691, 4574], [1695, 4569], south],
    // The opening throws.
    [[1694, 4569], [1695, 4569], south], [[1690, 4568], [1691, 4568], south],
    // As far from him on both axes: north-west of him (an opening throw too), and south-east.
    [[1693, 4573], [1694, 4578], west], [[1693, 4569], [1698, 4570], south],
  ]) {
    const player = fakePlayer(...from);
    const { fight, dusk } = newFight(player);
    fight.phase = 4;
    dusk.setNpcTransformationId(Common.ids.npcs.duskPhase4);
    dusk.getLocation = () => loc(...duskAt);
    fight.imprison(player);
    assert.equal(player.forced.getDirection(), facing, `Dusk at ${duskAt}, thrown from ${from}`);
  }
  tasks = [];
});

test('every prison is wholly on the roof and clear of Dusk, its opening never a corner (rsprox)', () => {
  const { player, fight, dusk } = newFight();
  dusk.setNpcTransformationId(Common.ids.npcs.duskPhase4);
  const roof = fakeRoof(player);
  for (let x = 1689; x <= 1699; x++) for (let y = 4567; y <= 4577; y++) {
    dusk.getLocation = () => loc(x, y);
    for (const roll of [0, 0.25, 0.5, 0.75, 0.999]) {
      fight.random = () => roll;
      fight.imprison(player);
      const { centre, gap, wall } = fight.prison;
      const cell = [...wall, gap];
      assert.notEqual(Common.chebyshev(centre, player.getLocation()), 0, 'thrown somewhere else');
      assert.equal(new Set(cell.map((tile) => `${tile.getX()},${tile.getY()}`)).size, 16);
      assert.ok(cell.every((tile) => roof.contains(tile) && Common.chebyshev(tile, centre) === 2), `Dusk at ${x},${y}`);
      const under = (tile) => tile.getX() >= x && tile.getX() < x + 6 && tile.getY() >= y && tile.getY() < y + 6;
      assert.ok(!cell.some(under) && !under(centre), `Dusk at ${x},${y}`);
      assert.notEqual(Math.abs(gap.getX() - centre.getX()), Math.abs(gap.getY() - centre.getY()));
    }
  }
  tasks = [];
});

test('the prison hits whoever is still inside when it closes, and heals Dusk by as much', () => {
  const player = fakePlayer(1695, 4575);
  const { fight, dusk } = newFight(player);
  fight.phase = 4;
  dusk.hitpoints = 200;
  imprisoned(fight, player);
  for (let i = 0; i < Common.data.prison.escapeTicks; i++) fight.tick([player]);
  assert.equal(fight.prison, null);
  const hit = player.damage.at(-1);
  assert.ok(hit >= 0 && hit <= Common.data.prison.max);
  assert.equal(dusk.hitpoints, 200 + hit);
  assert.equal(fight.vulnerable(dusk), true, 'after the first prison Dusk can be hurt');
});

test('stepping onto the gap escapes the prison', () => {
  const player = fakePlayer(1695, 4575);
  const { fight, dusk } = newFight(player);
  fight.phase = 4;
  imprisoned(fight, player);
  player.moveTo(fight.prison.gap);
  const before = player.damage.length;
  for (let i = 0; i < Common.data.prison.escapeTicks; i++) fight.tick([player]);
  assert.equal(player.damage.length, before);
  assert.equal(dusk.hitpoints, 450);
});

test('phase 2 rocks: 3 near the player, the rest across the roof, each shadowed for as long as it falls', t => {
  const sent = [];
  t.mock.method(core.Projectile.prototype, 'sendProjectile', function () { sent.push(this); });
  const { rockfall } = Common.data;
  let onPlayer = 0;
  for (let fall = 0; fall < 200; fall++) {
    sent.length = 0;
    const { fight, player } = newFight(fakePlayer(1695, 4575));
    fight.dropRocks(player);
    assert.ok(fight.rocks.length >= 9 && fight.rocks.length <= 10, `Wiki: 9 or 10 rocks, got ${fight.rocks.length}`);
    assert.ok(fight.rocks.every((rock) => fakeRoof(null).contains(rock.tile)));
    assert.ok(fight.rocks.filter((rock) => Common.chebyshev(rock.tile, player.getLocation()) <= 3).length >= 3);
    if (fight.rocks.some((rock) => Common.chebyshev(rock.tile, player.getLocation()) === 0)) onPlayer += 1;
    assert.equal(sent.length, fight.rocks.length);
    assert.equal(player.areaSounds.length, fight.rocks.length);
    fight.rocks.forEach((rock, i) => {
      const speed = rockfall.speeds.find((s) => s.ticks === rock.lands - fight.tickCount);
      const shot = sent[i];
      assert.ok(speed, 'lands in 6 to 9 ticks');
      assert.ok(shot.delay >= 90 && shot.delay <= 106);
      assert.deepEqual([shot.speed, shot.startHeight, shot.endHeight], [speed.endCycles, 200, 2]);
      assert.deepEqual([shot.end.getX(), shot.end.getY()], [rock.tile.getX(), rock.tile.getY()]);
      const shadow = player.tileGraphics[i];
      assert.deepEqual([shadow.id, shadow.delay], [Common.ids.spotanims[speed.shadow], shot.delay - 90]);
    });
  }
  assert.ok(onPlayer > 0 && onPlayer < 60, `a rock on the player's own tile is chance, not aim (${onPlayer}/200)`);
});

test('a rock on the player knocks them out with stars, block and sound; one beside them only hurts', () => {
  const { fight, player } = newFight(fakePlayer(1695, 4575));
  fight.phase = 2;
  fight.rocks = [{ tile: loc(1696, 4575), lands: 1 }];
  fight.tick([player]);
  assert.equal(player.damage.length, 1);
  assert.equal(player.blocked, false);
  fight.rocks = [{ tile: loc(1695, 4575), lands: 2 }];
  fight.tick([player]);
  assert.equal(player.blocked, true);
  const [stars] = player.graphics;
  assert.deepEqual([stars.getId(), stars.getHeight()], [245, 124]);
  assert.equal(player.anims.at(-1), 424);
  assert.deepEqual(player.sounds.at(-1), [2727, 0]);
});

test('a player who never moves is never held from one rockfall into the next', t => {
  t.mock.method(core.Projectile.prototype, 'sendProjectile', () => {});
  const { rockfall } = Common.data;
  const { fight, player } = newFight(fakePlayer(1695, 4575));
  const drop = fight.dropRocks.bind(fight);
  const falls = [];
  // Every rockfall puts its slowest rocks right on the player.
  fight.dropRocks = (target) => {
    falls.push(fight.tickCount);
    drop(target);
    for (const rock of fight.rocks) Object.assign(rock, { tile: target.getLocation(), lands: fight.tickCount + 9 });
  };
  fight.dawn.hitpoints = 225;
  let releaseAt = Infinity;
  let knockouts = 0;
  for (let i = 0; i < 400; i++) {
    const free = !player.blocked;
    const seen = player.graphics.length;
    fight.tick([player]);
    if (player.graphics.length > seen) {
      if (releaseAt === Infinity) assert.equal(free, true, `free again before the knockout at tick ${fight.tickCount}`);
      releaseAt = fight.tickCount + rockfall.stunTicks;
      knockouts += 1;
    }
    if (fight.tickCount >= releaseAt) { flush(); releaseAt = Infinity; }
  }
  assert.ok(knockouts > 10);
  assert.equal(falls[0], 1 + rockfall.firstAfter, 'the first fall 16 ticks after Dawn takes off');
  const gaps = falls.slice(1).map((tick, i) => tick - falls[i]);
  assert.ok(gaps.length > 10 && gaps.every((gap) => gap >= 15 && gap <= 30), `gaps ${gaps}`);
  tasks = [];
});

test('Dusk only takes melee; Dawn takes ranged or a halberd, never other melee', () => {
  const { fight, dusk, dawn } = newFight();
  const player = fakePlayer();
  player.getWeapon = () => core.WeaponInterfaces.WHIP;
  fight.phase = 2;
  const ranged = fakeHit(player, core.CombatType.RANGED, [20]);
  strike({ npc: dusk, hit: ranged });
  assert.equal(ranged.parts[0].getDamage(), 0);
  const earth = fakeHit(player, core.CombatType.MAGIC, [20]);
  earth.getSpell = () => core.CombatSpells.EARTH_STRIKE;
  strike({ npc: dusk, hit: earth });
  assert.equal(earth.parts[0].getDamage(), 0, 'Earth spells do not bypass Dusk\'s Magic immunity');
  const melee = fakeHit(player, core.CombatType.MELEE, [20]);
  strike({ npc: dusk, hit: melee });
  assert.equal(melee.parts[0].getDamage(), 20);

  fight.phase = 1;
  const whip = fakeHit(player, core.CombatType.MELEE, [20]);
  strike({ npc: dawn, hit: whip });
  assert.equal(whip.parts[0].getDamage(), 0);
  player.getWeapon = () => core.WeaponInterfaces.HALBERD;
  const halberd = fakeHit(player, core.CombatType.MELEE, [20]);
  strike({ npc: dawn, hit: halberd });
  assert.equal(halberd.parts[0].getDamage(), 20);
  const bow = fakeHit(player, core.CombatType.RANGED, [20]);
  strike({ npc: dawn, hit: bow });
  assert.equal(bow.parts[0].getDamage(), 20);
});

test('a hit stops at half health, so the phase change comes before any more damage', () => {
  const { dawn } = newFight();
  const player = fakePlayer();
  dawn.hitpoints = 240;
  const hit = fakeHit(player, core.CombatType.RANGED, [10, 10]);
  Roof.guardianHit({ npc: dawn, hit });
  assert.deepEqual(hit.parts.map((p) => p.getDamage()), [10, 5]);
});

test('neither Guardian takes anything outside a fight', () => {
  const dusk = fakeGuardian(Common.ids.npcs.duskPhase2, 1689, 4573);
  const hit = fakeHit(fakePlayer(), core.CombatType.MELEE, [30]);
  Roof.guardianHit({ npc: dusk, hit });
  assert.equal(hit.parts[0].getDamage(), 0);
});

test('enraged Dusk opens on the style the player is not praying against, then mostly keeps it', () => {
  const npc = {};
  const target = fakePlayer();
  prayers = new Set(['melee']);
  assert.equal(Combat.nextEnragedStyle(npc, target, () => 0.1), 'ranged');
  assert.equal(Combat.nextEnragedStyle(npc, target, () => 0.5), 'ranged', 'no switch above 1 in 6');
  prayers = new Set(['missiles']);
  assert.equal(Combat.nextEnragedStyle(npc, target, () => 0.3), 'melee', 'praying against it: 1 in 3');
  prayers = new Set();
});

/** Real combat entities, cache-backed definitions, PendingHit and the registered prayer hook. */
function realCombat() {
  const player = new Player(null), graphics = [];
  const sender = new Proxy({}, { get: (_, key) => key === 'sendGraphic'
    ? (_graphic, tile) => graphics.push(tile) : () => sender });
  player.getPacketSender = () => sender;
  player.setRegistered(true);
  player.setHitpoints(99);
  player.moveTo(loc(1695, 4575));
  const dusk = core.NPC.create(Common.ids.npcs.duskPhase1, loc(1689, 4573));
  const dawn = core.NPC.create(Common.ids.npcs.dawnPhase1, loc(1701, 4573));
  const fight = new Fight({ players: () => [player], area: new core.PrivateArea([]) }, dusk, dawn, () => 0);
  return { player, dusk, dawn, fight, graphics };
}

test('real PendingHits preserve Dawn full protection and Dusk partial melee protection', t => {
  t.mock.method(AccuracyFormulasDpsCalc, 'rollAccuracy', () => true);
  t.mock.method(Math, 'random', () => 0.999);
  const { player, dusk, dawn, fight } = realCombat();
  const { DuskCombat, DawnCombat } = Combat.methods();
  for (const [npc, method, phase, tile, prayer, unprotected, protectedDamage] of [
    [dusk, new DuskCombat(), 1, loc(1693,4574), core.PrayerHandler.PROTECT_FROM_MELEE, [15], [3]],
    [dusk, new DuskCombat(), 4, loc(1693,4574), core.PrayerHandler.PROTECT_FROM_MELEE, [26], [5]],
    [dawn, new DawnCombat(), 1, loc(1695,4575), core.PrayerHandler.PROTECT_FROM_MISSILES, [9,9], [0,0]],
    [dawn, new DawnCombat(), 1, loc(1700,4574), core.PrayerHandler.PROTECT_FROM_MELEE, [15], [0]],
  ]) {
    fight.phase = phase;
    if (phase === 4) {
      dusk.setNpcTransformationId(Common.ids.npcs.duskPhase4);
      dusk.__ggLastStyle = 'melee';
    }
    player.moveTo(tile);
    for (const active of [false, true]) {
      player.setPrayerActive(prayer, active);
      method.start(npc, player);
      const hits = method.hits(npc, player);
      assert.ok(hits.every(hit => hit instanceof core.PendingHit && hit.isAccurate()));
      for (const hit of hits) core.CombatFactory.applyHitTimeDefences(hit);
      assert.deepEqual(hits.map(hit => hit.getTotalDamage()), active ? protectedDamage : unprotected);
    }
    player.setPrayerActive(prayer, false);
  }
});

test('enraged ranged orbs use the 60% cap, a fixed first hit and two rolls for the second', t => {
  let accuracyChecks = 0;
  t.mock.method(AccuracyFormulasDpsCalc, 'rollAccuracy', () => { accuracyChecks++; return true; });
  t.mock.method(Math, 'random', () => 0.999);
  const { player, dusk, fight } = realCombat();
  fight.phase = 4;
  dusk.setNpcTransformationId(Common.ids.npcs.duskPhase4);
  const method = new (Combat.methods().DuskCombat)();
  const rolls = [];
  t.mock.method(Common, 'randomInt', (min, max) => {
    rolls.push([min, max]);
    return Math.min(rolls.length === 1 ? 10 : 3, max);
  });
  for (const active of [false, true]) {
    player.setPrayerActive(core.PrayerHandler.PROTECT_FROM_MISSILES, active);
    rolls.length = 0;
    method.start(dusk, player);
    const hits = method.hits(dusk, player);
    for (const hit of hits) core.CombatFactory.applyHitTimeDefences(hit);
    assert.deepEqual(hits.map(hit => hit.getTotalDamage()), active ? [7,3] : [15,3]);
    assert.deepEqual(rolls, active ? [[0,7],[0,7]] : [[0,15],[0,10]]);
  }
  assert.equal(accuracyChecks, 4, 'each orb has its own accuracy check');
  let incoming = 0;
  PluginManager.createApi('GuardiansIncomingDamageTest').registerIncomingDamageModifier((target, damage) => {
    if (target !== player) return;
    incoming++;
    damage.multiplyDamage(0.5);
  });
  rolls.length = 0;
  const orbs = method.hits(dusk, player);
  for (const hit of orbs) core.CombatFactory.applyHitTimeDefences(hit);
  assert.deepEqual(orbs.map(hit => hit.getTotalDamage()), [3,1]);
  assert.equal(incoming, 2, 'incoming damage modifiers apply once per orb at impact, after partial prayer protection');
});

test('the fixed ranged orb still misses and respects the real PendingHit HP cap', t => {
  const accuracy = t.mock.method(AccuracyFormulasDpsCalc, 'rollAccuracy', () => false);
  t.mock.method(Math, 'random', () => 0.999);
  const { player, dusk, fight } = realCombat();
  fight.phase = 4;
  dusk.setNpcTransformationId(Common.ids.npcs.duskPhase4);
  const method = new (Combat.methods().DuskCombat)();
  method.start(dusk, player);
  assert.deepEqual(method.hits(dusk, player).map(hit => hit.getTotalDamage()), [0,0]);
  accuracy.mock.mockImplementation(() => true);
  player.setHitpoints(2);
  assert.equal(method.hits(dusk, player)[0].getTotalDamage(), 2);
});

test('the 5x5 prison keeps its closed wall inside and its gap safe in the real hit queue', t => {
  t.mock.method(Math, 'random', () => 0.999);
  for (const [offset, damaged] of [[[2,0],true], [[1,0],true], [null,false], [[3,0],false]]) {
    const { player, dusk, fight, graphics } = realCombat();
    fight.phase = 4;
    dusk.setTakesNoDamage(false);
    dusk.setHitpoints(200);
    fight.imprison(player);
    const { centre, gap, lands, closes } = fight.prison;
    fight.tickCount = lands;
    fight.tickPrison();
    assert.equal(graphics.length, 15);
    assert.ok(graphics.every(tile => Common.chebyshev(tile, centre) === 2));
    assert.ok(graphics.every(tile => Common.chebyshev(tile, gap) > 0));
    assert.equal(Common.chebyshev(gap, centre), 2);
    player.moveTo(offset ? centre.transform(...offset) : gap);
    fight.tickCount = closes;
    fight.tickPrison();
    assert.equal(player.getCombat().getHitQueue().getQueuedDamage(), damaged ? 65 : 0);
    assert.equal(dusk.getHitpoints(), damaged ? 265 : 200);
  }
});

test('the brittle key used on the Roof Entrance is absorbed and opens it for good; a click does not use it', () => {
  const player = fakePlayer(3427, 3541);
  const { entrance } = Common.ids.locs;
  const key = Common.ids.items.key;
  player.items.set(key, 1);
  Roof.entrance({ player, objectId: entrance });
  assert.equal(player.items.get(key), 1, 'clicking it does not take the key');
  assert.equal(player.getAttribute(Common.UNLOCKED_ATTRIBUTE), undefined);
  const use = { player, objectId: entrance, itemId: key, handled: false };
  Roof.keyOnEntrance(use);
  assert.equal(use.handled, true);
  assert.equal(player.getAttribute(Common.UNLOCKED_ATTRIBUTE), true);
  assert.equal(player.varbits[Common.ids.varbits.unlocked], 1);
  assert.equal(player.items.get(key), 0);
  assert.equal(player.boxes.length, 1, 'an objectbox with the key');
  assert.equal(Common.message('unlocked'), 'You use the key and it is absorbed by the gateway as<br>it activates...');
  assert.equal(Roof.entrance({ player, objectId: 1 }), false);
});

test('going through needs the task at the entrance; then up 5 ticks later, with a fade, at (1697, 4567)', () => {
  const player = fakePlayer(3427, 3541);
  player.attributes[Common.UNLOCKED_ATTRIBUTE] = true;
  player.getIndex = () => 1;
  player.getArea = () => null;
  player.setArea = () => {};
  tasks = [];
  onTaskAnswer = () => false;
  Roof.entrance({ player, objectId: Common.ids.locs.entrance });
  assert.equal(player.boxes.length, 1, 'refused in a mesbox');
  assert.equal(Common.message('noTask'), 'You must have an assigned slayer task of Gargoyles or Grotesque Guardians to access the roof.');
  assert.equal(tasks.length, 0, 'and not taken up');
  onTaskAnswer = () => true;
  Roof.entrance({ player, objectId: Common.ids.locs.entrance });
  assert.equal(player.boxes.length, 2, '"You enter the passageway..."');
  assert.equal(player.blocked, true);
  const due = tasks.map((task) => task.getDelay?.() ?? task.delay);
  assert.ok(due.includes(Common.data.travel.upTicks));
  for (let i = 0; i < 3 && tasks.length; i++) flush();
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [1697, 4567]);
  assert.ok(player.faded.includes('fade'));
  assert.equal(player.blocked, false);
  Roof.leaveRoof(player);
  tasks = [];
});

// Both options tick by tick, in a whole world: grotesque-guardians-bell.test.cjs.
test('the bell: the player strikes it, the bell loc swings with sound 3879, and ringing again while the Guardians wake does nothing', () => {
  const player = fakePlayer();
  const roof = new Roof.Roof(player);
  let started = 0;
  roof.players = () => [player];
  roof.standGuardians = () => {};
  roof.start = () => { started += 1; };
  player.attributes[Roof.ROOF_ATTRIBUTE] = roof;
  tasks = [];
  const bell = { id: 31669 };
  // A click's option comes lower-cased.
  Roof.ringBell({ player, objectId: 31669, object: bell, option: 'quick-start' });
  assert.deepEqual(player.anims, [Common.ids.seqs.ringBell]);
  assert.deepEqual(player.locAnims, [[bell, Common.ids.seqs.bell]], 'the swing is the bell loc\'s');
  assert.deepEqual(player.sounds, [[3879, 20]]);
  assert.equal(player.boxes.length, 0, 'Quick-start has no message');
  assert.equal(player.blocked, true, 'held');
  assert.equal(started, 0, 'not straight away');
  Roof.ringBell({ player, objectId: 31669, object: bell, option: 'ring' });
  assert.equal(player.anims.length, 1, 'ringing again while they wake does nothing');
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].getDelay?.() ?? tasks[0].delay, Common.data.bell.quick.standTicks);
  flush();
  assert.equal(started, 1);
  tasks = [];
});

test('the Roof Exit: "You escape down..." and down to (3426, 3541, 2) 3 ticks later', () => {
  const player = fakePlayer();
  const roof = new Roof.Roof(player);
  player.attributes[Roof.ROOF_ATTRIBUTE] = roof;
  tasks = [];
  assert.equal(Roof.escape({ player, objectId: Common.ids.locs.exit }), true);
  assert.equal(player.boxes.length, 1);
  assert.ok(tasks.some((task) => (task.getDelay?.() ?? task.delay) === Common.data.travel.downTicks));
  for (let i = 0; i < 3 && tasks.length; i++) flush();
  const at = player.getLocation();
  assert.deepEqual([at.getX(), at.getY(), at.getZ()], [3426, 3541, 2]);
  assert.equal(Roof.roofOf(player), null);
  assert.equal(Roof.escape({ player, objectId: Common.ids.locs.exit }), false, 'only from the roof');
  tasks = [];
});

test("the world's own Dusk on the roof is kept out; elsewhere spawns are untouched", () => {
  const roofSpawn = { npcId: Common.ids.npcs.duskPhase2, location: loc(1695, 4573), allow: true };
  Roof.blockWorldSpawn(roofSpawn);
  assert.equal(roofSpawn.allow, false);
  const elsewhere = { npcId: Common.ids.npcs.duskPhase2, location: loc(3200, 3200), allow: true };
  Roof.blockWorldSpawn(elsewhere);
  assert.equal(elsewhere.allow, true);
});

test('the kill: Dusk gives the pair 1,350 Slayer XP and the kill count; Dawn gives none', () => {
  const dusk = fakeGuardian(Common.ids.npcs.duskPhase4, 1689, 4573);
  const dawn = fakeGuardian(Common.ids.npcs.dawnPhase3, 1701, 4573);
  const duskKill = { npc: dusk, xp: 450 };
  Kills.slayerXp(duskKill);
  assert.equal(duskKill.xp, 1350);
  // The pair is one kill on the task: Dawn's death isn't eligible, Dawn alive still is (helmet).
  const alive = { npc: dawn, eligible: true };
  Kills.dawnKillEligible(alive);
  assert.equal(alive.eligible, true);
  dawn.hitpoints = 0;
  const dead = { npc: dawn, eligible: true };
  Kills.dawnKillEligible(dead);
  assert.equal(dead.eligible, false);
  const duskQuery = { npc: dusk, eligible: true };
  dusk.hitpoints = 0;
  Kills.dawnKillEligible(duskQuery);
  assert.equal(duskQuery.eligible, true);

  const player = fakePlayer();
  killTotal = 4;
  Kills.guardianDeath({ npc: dusk, killer: player });
  flush();
  assert.equal(player.getAttribute(Common.KILLS_ATTRIBUTE), 1);
  assert.equal(player.messages.at(-1), Common.message('killCount', { kills: 4 }));
  killTotal = undefined;
});

test("Dusk's kill rolls the Wiki drop table, and Noon is one 1/3,000 tertiary", () => {
  const drops = Common.data.drops;
  assert.equal(drops.rolls, 2, 'two rolls, tertiary excluded (Wiki)');
  assert.equal(drops.main_max_roll, 284);
  const main = drops.entries.filter((entry) => entry.weight !== undefined && !entry.separate_roll && !entry.always);
  assert.ok(main.every((entry) => Number.isInteger(entry.weight)), 'rollOnce drops fractional main weights');
  assert.equal(main.reduce((sum, entry) => sum + entry.weight, 0), 284, 'the scaled 284-slot pool');
  const noon = drops.tertiary.filter((entry) => entry.item_id === 21748);
  assert.equal(noon.length, 1);
  assert.deepEqual([noon[0].weight, noon[0].out_of], [1, 3000]);

  const dusk = fakeGuardian(Common.ids.npcs.duskPhase4, 1689, 4573);
  const player = fakePlayer();
  const { __internals } = require('../plugins/npcs/NpcDrops.plugin');
  const original = Math.random;
  Math.random = () => 0;
  try {
    const rolled = __internals.rollTable(drops, player, dusk);
    assert.ok(rolled.some((drop) => drop.itemId === 21726), 'granite dust is 100%');
    assert.ok(rolled.some((drop) => drop.itemId === 21748), 'Noon rolls from the data');
  } finally {
    Math.random = original;
  }

  dropEvents = [];
  Kills.guardianDeath({ npc: dusk, killer: player });
  assert.equal(dropEvents.length, 0, "the loot is rolled in NpcDrops' death roll for her");
  const generated = { player, npc: dusk, npcId: dusk.getId(), drops: [], handled: false };
  Kills.duskGenerated(generated);
  assert.equal(generated.handled, true);
  assert.deepEqual(dropEvents.map((event) => event.name), ['npc-drops:roll-table', 'npc-drops:roll', 'npc-drops:place']);
  assert.equal(dropEvents[0].event.table, drops);
  assert.equal(dropEvents[2].event.npcId, Common.ids.npcs.duskDeath, 'reported as gargboss_dusk_death');
  flush();
});

test('the main pool is all integers, coins are 995, and every row including the tail rolls', () => {
  const drops = Common.data.drops;
  const main = drops.entries.filter((entry) => entry.weight !== undefined && !entry.separate_roll && !entry.always);
  assert.ok(main.every((entry) => Number.isInteger(entry.weight)), 'rollOnce admits only integer main weights');
  assert.equal(main.reduce((sum, entry) => sum + entry.weight, 0), drops.main_max_roll);

  const { __internals } = require('../plugins/npcs/NpcDrops.plugin');
  const player = fakePlayer();
  const roll = (entry) => {
    let before = 0;
    for (const candidate of main) {
      if (candidate === entry) break;
      before += candidate.weight;
    }
    const original = Math.random;
    Math.random = () => (before + entry.weight / 2) / drops.main_max_roll;
    try {
      return __internals.rollOnce({ main_max_roll: drops.main_max_roll }, main, player, true, null, []);
    } finally {
      Math.random = original;
    }
  };
  const byName = (name) => main.find((entry) => entry.name === name);
  const coinRows = main.filter((entry) => entry.name === 'Coins');
  assert.equal(coinRows.length, 2);
  assert.ok(coinRows.every((entry) => entry.item_id === 995), 'gameplay currency, not cache item 617');
  const coinRoll = roll(coinRows[0]);
  assert.equal(coinRoll.length, 1);
  assert.equal(coinRoll[0].itemId, 995);
  assert.ok(coinRoll[0].amount >= 10000 && coinRoll[0].amount <= 20000);

  for (const name of ['Raw shark', 'Shark lure', 'Raw sea turtle']) {
    const entry = byName(name);
    assert.ok(entry, name);
    assert.ok(roll(entry).some((drop) => drop.itemId === entry.item_id), `${name} is reachable`);
  }
  const tail = main.at(-1);
  assert.equal(tail.name, 'Raw sea turtle');
  assert.ok(roll(tail).some((drop) => drop.itemId === tail.item_id), 'the tail of the pool is not an empty slot');

  // The production placement boundary: a 995 stack is one ground registration, not 15,000.
  const registrations = [];
  const NpcDrops = require('../plugins/npcs/NpcDrops.plugin');
  NpcDrops.register(new Proxy({
    core,
    getItemOnGroundManager: () => ({
      registerLocation: (owner, item, location) => registrations.push({ owner, item, location }),
    }),
    onCustomEvent() {}, onNpcDeath() {}, registerCommand() {}, log() {},
  }, { get: (target, key) => target[key] ?? (() => {}) }));
  NpcDrops.__internals.placeDrops(player, coinRoll, player.getLocation());
  assert.equal(registrations.length, 1, 'one currency stack');
  assert.equal(registrations[0].item.getId(), 995);
  assert.equal(registrations[0].item.getAmount(), coinRoll[0].amount);
});

test('both are finished at 9 or below, with the same hammers as the gargoyles', () => {
  const file = path.join(__dirname, '..', 'plugins', 'skills', 'data', 'slayer-finishers.json');
  const finishers = JSON.parse(fs.readFileSync(file, 'utf8'));
  const list = Array.isArray(finishers) ? finishers : finishers.finishers;
  const entry = list.find((f) => f.names?.includes('Dusk'));
  const gargoyle = list.find((f) => f.names?.includes('Gargoyle'));
  const dawn = list.find((f) => f.names?.includes('Dawn'));
  assert.ok(entry && dawn);
  for (const [finisher, name] of [[entry, 'Dusk'], [dawn, 'Dawn']]) {
    assert.deepEqual(finisher.names, [name]);
    assert.equal(finisher.threshold, Common.data.phases.finishThreshold);
    assert.deepEqual(finisher.items, gargoyle.items);
    assert.equal(finisher.finished, `${name} cracks apart.`, 'rsprox');
  }
  assert.equal(entry.tooStrong, "Dusk isn't weak enough to be harmed by the hammer.");
});

test('a stun ends after its ticks; a shorter one inside a longer one leaves the longer release', () => {
  const { bind } = require('../plugins/bosses/grotesqueguardians/Fight.GrotesqueGuardians');
  const player = fakePlayer();
  bind(player, 10);
  bind(player, 3);
  assert.equal(player.blocked, true);
  assert.equal(tasks.length, 1, 'only the longer stun schedules a release');
  flush();
  assert.equal(player.blocked, false);
});

test('a Guardian that cannot be hurt takes no damage of any kind', () => {
  const { fight, dusk, dawn, player } = newFight();
  assert.equal(dusk.sheltered, true);
  assert.equal(dawn.sheltered, false);
  dawn.hitpoints = 225;
  fight.tick([player]);
  assert.equal(dusk.sheltered, false);
  assert.equal(dawn.sheltered, true, 'Dawn in the sky');
  fight.stop();
  assert.equal(dusk.sheltered, false);
  assert.equal(dawn.sheltered, false);
});

test('Dusk down to the hammer takes nothing back from a prison', () => {
  const player = fakePlayer(1695, 4575);
  const { fight, dusk } = newFight(player);
  fight.phase = 4;
  imprisoned(fight, player);
  dusk.hitpoints = 0;
  for (let i = 0; i < Common.data.prison.escapeTicks; i++) fight.tick([player]);
  assert.equal(dusk.hitpoints, 0);
});

test('a bell rung straight after the kill keeps its new fight', () => {
  const dusk = fakeGuardian(Common.ids.npcs.duskPhase4, 1689, 4573);
  const old = { stop: () => {} };
  let cleared = 0;
  const roof = { fight: old, clearGuardians: () => { cleared += 1; } };
  dusk.__ggFight = old;
  dusk.__ggRoof = roof;
  Kills.guardianDeath({ npc: dusk, killer: null });
  roof.fight = { stop: () => {} };
  flush();
  assert.equal(cleared, 0);
  roof.fight = old;
  dusk.__ggFight = old;
  Kills.guardianDeath({ npc: dusk, killer: null });
  flush();
  assert.equal(cleared, 1);
});

test("the fight's own lines: knocked out by a rock, an energy sphere absorbed, trampled under Dusk", () => {
  const { fight, dusk, dawn, player } = newFight(fakePlayer(1695, 4575));
  dawn.hitpoints = 225;
  fight.tick([player]);
  assert.equal(fight.phase, 2);
  fight.rocks = [{ tile: player.getLocation(), lands: fight.tickCount + 1 }];
  fight.tick([player]);
  assert.ok(player.messages.includes(Common.message('knockedOut')));
  assert.equal(Common.message('knockedOut'), 'You have been knocked out!');

  const under = fakePlayer(1690, 4574);
  const alone = newFight(under);
  alone.dawn.hitpoints = 225;
  const before = under.damage.length;
  alone.fight.tick([under]);
  assert.equal(alone.fight.phase, 2, "Dusk alone");
  alone.fight.tick([under]);
  assert.equal(under.messages.at(-1), "You get trampled under Dusk's massive body.");
  const trample = under.damage.slice(before);
  assert.ok(trample.length === 1 && trample[0] >= 30 && trample[0] <= 40, 'Wiki: 30-40');
  alone.fight.tick([under]);
  assert.equal(under.damage.length, before + 1, 'not every tick');

  const third = newFight(fakePlayer(1695, 4575));
  third.fight.phase = 3;
  third.fight.spheres = [{ tile: third.player.getLocation(), arrives: 999 }];
  third.fight.tickSpheres([third.player]);
  assert.equal(third.player.messages.at(-1), 'You absorb the energy sphere.');
  tasks = [];
});

test("Dusk's blocked hits say why: his stone armour against ranged and magic, his wing against melee", () => {
  const { fight, dusk, player } = newFight();
  dusk.__ggFight = fight;
  strike({ npc: dusk, hit: fakeHit(player, core.CombatType.RANGED, [10]) });
  assert.equal(player.messages.at(-1), 'Dusk is defending himself with his wing! He absorbs the attack.', 'protected, his wing takes a shot too');
  fight.phase = 2;
  const ranged = fakeHit(player, core.CombatType.RANGED, [10]);
  strike({ npc: dusk, hit: ranged });
  assert.equal(player.messages.at(-1), "Dusk's stone armour absorbs all magic and ranged based attacks.");
  fight.phase = 1;
  const melee = fakeHit(player, core.CombatType.MELEE, [10]);
  strike({ npc: dusk, hit: melee });
  assert.equal(player.messages.at(-1), 'Dusk is defending himself with his wing! He absorbs the attack.');
});

// The line itself, from a real kill: grotesque-guardians-combat-achievements.test.cjs.
test('a duration of 100 ticks reads 1:00.0', () => {
  assert.equal(Common.formatTicks(100), '1:00.0');
});

test('Dawn\'s and enraged Dusk\'s ranged hits land with well-formed projectiles (#1862)', t => {
  t.mock.method(AccuracyFormulasDpsCalc, 'rollAccuracy', () => true);
  // Enraged Dusk keeps throwing: he picks melee at random when the player is beside him.
  t.mock.method(Math, 'random', () => 0.99);
  const sent = [];
  t.mock.method(core.Projectile.prototype, 'sendProjectile', function () { sent.push(this); });
  const { player, dusk, dawn, fight } = realCombat();
  const { DuskCombat, DawnCombat } = Combat.methods();
  for (const [phase, npc, Method, xs] of [[1, dawn, DawnCombat, [1699, 1695, 1692]], [4, dusk, DuskCombat, [1694, 1695, 1701]]]) {
    fight.phase = phase;
    if (phase === 4) dusk.setNpcTransformationId(Common.ids.npcs.duskPhase4);
    for (const x of xs) {
      fight.attacks.dawn = 0;
      fight.attacks.dusk = 0;
      player.moveTo(loc(x, 4575));
      const method = new Method();
      method.start(npc, player);
      const shot = sent.at(-1);
      assert.ok(shot.speed > shot.delay + 1, `phase ${phase} from ${x} is drawn as a flight`);
      const hits = method.hits(npc, player);
      assert.equal(hits.length, 2);
      for (const hit of hits) assert.equal(hit.getDelay(), Math.ceil(shot.speed / 30), `phase ${phase} from ${x}`);
    }
  }
  assert.equal(Combat.flightEnd('ranged', 2), 45);
  assert.equal(Combat.flightEnd('ranged', 3), 60);
});

test("Dawn's death never rolls drops or tallies a kill; only Dusk's death does", () => {
  const dawn = fakeGuardian(Common.ids.npcs.dawnPhase1, 1701, 4573);
  const dusk = fakeGuardian(Common.ids.npcs.duskPhase4, 1689, 4573);
  const player = fakePlayer();
  dropEvents = [];
  Kills.guardianDeath({ npc: dawn, killer: player });
  const dawnGenerated = { player, npc: dawn, npcId: dawn.getId(), drops: [], handled: false };
  Kills.duskGenerated(dawnGenerated);
  assert.equal(dropEvents.length, 0, "Dawn's death is not the kill and gives nothing");
  assert.equal(dawnGenerated.handled, false);
  assert.equal(player.getAttribute(Common.KILLS_ATTRIBUTE), undefined);
  Kills.guardianDeath({ npc: dusk, killer: player });
  Kills.duskGenerated({ player, npc: dusk, npcId: dusk.getId(), drops: [], handled: false });
  assert.deepEqual(dropEvents.map((event) => event.name), ['npc-drops:roll-table', 'npc-drops:roll', 'npc-drops:place']);
  assert.equal(player.getAttribute(Common.KILLS_ATTRIBUTE), 1, "only Dusk's death counts the kill");
  flush();
});

test("the echo orb menu's later No asks for the task again before going up", () => {
  const player = fakePlayer(3427, 3541);
  player.attributes[Common.UNLOCKED_ATTRIBUTE] = true;
  player.getIndex = () => 1;
  player.getArea = () => null;
  player.setArea = () => {};
  tasks = [];
  heldEchoEntry = null;
  try {
    onTaskAnswer = () => true;
    Roof.entrance({ player, objectId: Common.ids.locs.entrance });
    const entry = heldEchoEntry;
    assert.equal(entry?.boss, 'grotesque-guardians');
    assert.equal(tasks.length, 0, 'nothing until it is answered');
    onTaskAnswer = () => false; // the task ends while the menu waits
    entry.enter();
    assert.equal(tasks.length, 0, 'No: not taken up');
    assert.equal(player.boxes.length, 1, 'the usual refusal');
    onTaskAnswer = () => true;
    entry.enter();
    assert.ok(tasks.length > 0, 'still on task: up it goes');
  } finally {
    heldEchoEntry = undefined;
    onTaskAnswer = () => true;
  }
});

test('left idle on the roof: warned at 1 minute and 30 seconds left, closed after 5 minutes; a fight stops the timer (rsprox 227/910264)', (t) => {
  let now = 1000;
  t.mock.method(core.World, 'getProcessCycle', () => now);
  const player = fakePlayer();
  const roof = new Roof.Roof(player);
  player.attributes[Roof.ROOF_ATTRIBUTE] = roof;
  const run = (until) => { for (; now <= until; now++) roof.area.process(player); };
  run(1399);
  assert.deepEqual(player.messages, [], 'nothing before four minutes');
  run(1400);
  assert.deepEqual(player.messages, ['<col=ff0000>The instance will close automatically in 1 minute.']);
  run(1450);
  assert.equal(player.messages.at(-1), '<col=ff0000>The instance will close automatically in 30 seconds.');
  assert.equal(player.messages.length, 2);
  run(1499);
  assert.ok(Roof.roofOf(player), 'still open at 499 ticks');
  run(1500);
  assert.equal(player.boxes.length, 1, '"The instance has closed."');
  const at = player.getLocation();
  assert.deepEqual([at.getX(), at.getY(), at.getZ()], [3426, 3541, 2]);
  assert.equal(Roof.roofOf(player), null);

  // A fight in between: no warnings while it runs, and the timer starts over once it ends.
  const busy = fakePlayer();
  now = 5000;
  const other = new Roof.Roof(busy);
  busy.attributes[Roof.ROOF_ATTRIBUTE] = other;
  now = 5390;
  other.fight = { stopped: false, stop() { this.stopped = true; } };
  other.idleSince = null;
  for (; now < 6000; now++) other.tickIdle();
  assert.deepEqual(busy.messages, [], 'the fight stopped the timer');
  other.reset();
  for (; now < 6399; now++) other.area.process(busy);
  assert.deepEqual(busy.messages, [], 'started over at the kill');
  now = 6400;
  other.area.process(busy);
  assert.equal(busy.messages.length, 1);
  other.destroy();
});

test('the roof plays Tempest from the Guardians coming down until the statues are back; silence otherwise', () => {
  const { Music } = require('../dist/game/Music');
  const player = fakePlayer();
  const roof = new Roof.Roof(player);
  const [x, , y] = Common.data.roof.bounds;
  assert.deepEqual(Music.tracksAt(x + 15, y + 15, 0, false), [518], "the roof's own tiles: Tempest from arrival");
  assert.equal(roof.area.getMusicTrack(player), Music.SILENCE_TRACK);
  roof.standGuardians();
  roof.start(Common.data.bell.quick);
  assert.equal(roof.area.getMusicTrack(player), 518, 'Tempest from the fight');
  roof.reset();
  assert.equal(roof.area.getMusicTrack(player), Music.SILENCE_TRACK, 'silence once the statues are back');
  roof.destroy();
  tasks = [];
});

test('a later prison: his special animation, the throw 3 ticks on, and his next swing 15 ticks after it (rsprox 228/02215)', () => {
  const player = fakePlayer(1695, 4575);
  const { fight, dusk } = newFight(player);
  const delays = [];
  dusk.getCombat = () => ({ reset: () => {}, setAttackDelay: (ticks) => delays.push(ticks) });
  let blocked = false;
  dusk.getMovementQueue = () => ({ setBlockMovement: (value) => { blocked = value; } });
  fight.phase = 4;
  fight.windUp(player);
  assert.deepEqual(dusk.anims, [Common.ids.seqs.enragedSpecial]);
  assert.deepEqual(delays, [18], 'his next swing is 15 ticks after the throw');
  assert.equal(blocked, true, 'he stays where he is');
  assert.equal(fight.prison, null);
  assert.equal(fight.prisons, 0);
  assert.equal(fight.vulnerable(dusk), true, 'hurt as usual meanwhile');
  // His swing comes ahead of the tick's fight tick.
  for (let i = 0; i < 3; i++) fight.tick([player]);
  assert.equal(fight.prison, null);
  assert.deepEqual(player.said, []);
  fight.tick([player]);
  assert.ok(fight.prison, 'thrown 3 ticks after the swing began');
  assert.deepEqual(player.said, ['Arghhh!']);
  assert.equal(fight.prisons, 1);
});

for (const [how, change] of [
  ['Dusk dying', ({ dusk }) => { dusk.hitpoints = 0; }],
  ['the player dying', ({ player }) => { player.getHitpoints = () => 0; }],
  ['the player leaving the roof', ({ fight }) => { fight.roof.players = () => []; }],
  ['the fight ending', ({ fight }) => fight.stop()],
]) {
  test(`${how} during a later prison's wind-up: no throw, no cell, and he is free again`, () => {
    const player = fakePlayer(1695, 4575);
    const { fight, dusk } = newFight(player);
    let blocked = false;
    dusk.getMovementQueue = () => ({ setBlockMovement: (value) => { blocked = value; } });
    fight.phase = 4;
    fight.windUp(player);
    change({ fight, dusk, player });
    const present = fight.stopped ? [] : fight.roof.players();
    for (let i = 0; i < 5; i++) fight.tick(present);
    flush();
    assert.equal(fight.prison, null);
    assert.equal(fight.prisons, 0);
    assert.deepEqual(player.said, []);
    assert.equal(player.forced, null);
    assert.equal(blocked, false);
  });
}
