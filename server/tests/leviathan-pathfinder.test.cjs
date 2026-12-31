const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const H = require("./helpers/leviathan.cjs");
before(H.initialize);

function origin(h, npc) { return h.session.sourceTile(npc.getLocation()).slice(0, 2); }

function walk(h, ticks = 1) {
  for (let tick = 0; tick < ticks; tick++) {
    h.step();
    const npc = h.fight.hazards.pathfinder;
    if (npc?.isRegistered()) npc.getMovementQueue().process();
  }
}

test('registered pathfinder aura refreshes the recorded one-tick player tint through the native packet encoder', t => {
  const h = H.harness(t), hazards = h.fight.hazards;
  h.fight.nextAttack = Infinity;
  hazards.process();
  assert.equal(h.p.getTint(), null);
  hazards.spawnPathfinder();
  h.move([2075,6378]);
  hazards.pathfinder.__testRemoved = true;
  hazards.process();
  assert.equal(h.p.getTint(), null);
  hazards.pathfinder.__testRemoved = false;
  hazards.process();
  assert.deepEqual(h.p.getTint(), { startCycle: 0, endCycle: 30, hue: 9, saturation: 7, lightness: 70, weight: 70 });
  const { createPlayerSyncState, encodePlayerSync } = require('../dist/net/protocol/ClientProtocol');
  const tile = { x: 2075, y: 6378, level: 0 };
  const packet = encodePlayerSync(1, 0, 0, 0, [{ index: 1, ...tile, tint: h.p.getTint() }], createPlayerSyncState(1, tile));
  // The packet appends its two-byte loop-cycle trailer after the update block.
  assert.deepEqual([...packet.subarray(-10, -2)], [0,0,30,0,119,7,198,186]);
});

test('aura tint follows actual movement and expires after leaving or stopping without a persistent recolour', t => {
  const h = H.harness(t), hazards = h.fight.hazards;
  h.fight.nextAttack = Infinity;
  hazards.spawnPathfinder(); h.move([2073,6378]);
  h.step(3);
  assert.equal(h.p.getTint()?.endCycle, 30, 'queued east movement does not shift the glow early');
  h.p.resetUpdating();
  hazards.pathfinder.getMovementQueue().process();
  hazards.process();
  assert.equal(hazards.inAura(), false);
  assert.equal(h.p.getTint(), null, 'outside the aura no new tint extends its thirty-cycle lifetime');
  h.move(hazards.pathfinderCentre()); hazards.process();
  assert.equal(h.p.getTint()?.weight, 70);
  h.p.resetUpdating(); h.fight.stop(); hazards.process();
  assert.equal(h.p.getTint(), null, 'stopping removes the pathfinder and stops refreshing the tint');
});

test("pathfinder follows captured clockwise rectangle with ordinary walking packets", t => {
  const h = H.harness(t), hazards = h.fight.hazards;
  h.fight.nextAttack = Infinity;
  hazards.spawnPathfinder();
  const npc = hazards.pathfinder;
  assert.equal(npc.getSize(), 3);
  assert.deepEqual(origin(h, npc), [2074, 6377]);
  assert.deepEqual(hazards.pathCentre, [2075, 6378]);
  walk(h, 2);
  assert.deepEqual(origin(h, npc), [2074, 6377]);
  const corners = [[2086, 6377], [2086, 6365], [2074, 6365], [2074, 6377]];
  let previous = origin(h, npc);
  for (const corner of corners) {
    for (let step = 0; step < 12; step++) {
      walk(h);
      const current = origin(h, npc);
      assert.equal(Math.abs(current[0] - previous[0]) + Math.abs(current[1] - previous[1]), 1);
      assert.equal(npc.getExactMove(), null, "walk direction, not exact-move mask");
      const expectedDirection = current[0] > previous[0] ? 4 : current[0] < previous[0] ? 3 : current[1] < previous[1] ? 6 : 1;
      assert.equal(npc.getWalkingDirection().getId(), expectedDirection);
      assert.equal(npc.getRunningDirection().getId(), -1);
      assert.deepEqual(hazards.pathCentre, [current[0] + 1, current[1] + 1]);
      previous = current;
    }
    assert.deepEqual(origin(h, npc), corner);
  }
});

test("rubble on the track and destination never detours or stalls the pathfinder", t => {
  const h = H.harness(t), hazards = h.fight.hazards;
  h.fight.nextAttack = Infinity;
  hazards.spawnPathfinder();
  for (const tile of [[2076, 6378], [2082, 6379], [2087, 6378], [2087, 6366]]) hazards.place(tile);
  walk(h, 14);
  assert.deepEqual(origin(h, hazards.pathfinder), [2086, 6377]);
  walk(h, 12);
  assert.deepEqual(origin(h, hazards.pathfinder), [2086, 6365]);
  walk(h);
  assert.deepEqual(origin(h, hazards.pathfinder), [2085, 6365]);
});

test("blocked spawn corners advance clockwise and all blocked corners fall back north-west", t => {
  const h = H.harness(t), hazards = h.fight.hazards;
  const corners = [[2075, 6378], [2087, 6378], [2087, 6366], [2075, 6366]];
  hazards.place(corners[0]);
  hazards.spawnPathfinder();
  assert.deepEqual(hazards.pathCentre, corners[1]);
  hazards.clear();
  for (const corner of corners) hazards.place(corner);
  hazards.spawnPathfinder();
  assert.deepEqual(hazards.pathCentre, corners[0]);
  walk(h, 3);
  assert.deepEqual(origin(h, hazards.pathfinder), [2075, 6377]);
});

test('awakened tornado spawns on the walkable floor on the hit that crosses half, never at the refuted fixed tile', t => {
  const h = H.harness(t, true), hazards = h.fight.hazards;
  h.fight.nextAttack = Infinity;
  h.fight.boss.setHitpoints(1351);
  h.fight.afterDamage(1, false);
  assert.equal(hazards.tornado, null, 'above half there is no tornado');
  const spawn = t.mock.method(h.Common, 'pick', () => [2085, 6380]);
  h.fight.boss.setHitpoints(1350);
  h.fight.afterDamage(1, false);
  assert.ok(hazards.tornado, 'the crossing hit spawns it on that hit handler');
  assert.deepEqual(origin(h, hazards.tornado), [2085, 6380]);
  assert.ok(hazards.floor.has('2085,6380'));
  assert.equal(hazards.tornadoNext, h.fight.tick + 1, 'first move the tick after spawning');
  spawn.mock.restore();
  hazards.clearActors();
  const seen = new Set();
  let roll = 0;
  const random = t.mock.method(Math, 'random', () => roll);
  for (let n = 0; n < 8; n++) {
    roll = (n * 0.11) % 1;
    hazards.spawnTornado();
    const tile = origin(h, hazards.tornado).join(',');
    assert.ok(hazards.floor.has(tile), `${tile} is a floor tile`);
    seen.add(tile);
    hazards.clearActors();
  }
  random.mock.restore();
  assert.ok(seen.size > 1, 'spawn tile is random over the floor, not fixed');
});

test('awakened tornado moves one tile each tick toward the player start tile, including through blockers', t => {
  const h = H.harness(t, true), hazards = h.fight.hazards;
  const cases = [
    [[[2076, 6377], [2081, 6379]], [2077, 6377]], // public 01751 13068: x longer, straight
    [[[2076, 6366], [2075, 6374]], [2076, 6367]], // public 01751 12797: y longer, straight
    [[[2078, 6377], [2081, 6379]], [2079, 6378]], // shorter over half -> diagonal
    [[[2081, 6372], [2085, 6370]], [2082, 6371]], // exact half, x longer NW/SE -> diagonal
    [[[2081, 6372], [2077, 6374]], [2080, 6373]],
    [[[2081, 6372], [2083, 6376]], [2082, 6373]], // exact half, y longer NE/SW -> diagonal
    [[[2081, 6372], [2079, 6368]], [2080, 6371]],
    [[[2081, 6372], [2083, 6368]], [2081, 6371]], // exact half, y longer other diagonal -> straight
    [[[2081, 6372], [2081, 6372]], [2081, 6372]],
  ];
  for (const [[from, to], expected] of cases)
    assert.deepEqual(hazards.stepTornadoToward(from, to), expected, `${from} -> ${to}`);
  assert.equal(hazards.place([2077, 6377]), true);
  assert.deepEqual(hazards.stepTornadoToward([2076, 6377], [2081, 6379]), [2077, 6377], 'rubble never blocks the tornado');
});

test('awakened tornado contact hits a tick later with 2507 on the player, hides its model, pauses seven ticks and re-hits', t => {
  const h = H.harness(t, true), hazards = h.fight.hazards, graphics = [];
  h.fight.nextAttack = Infinity;
  h.move([2081, 6379]);
  const floor = [...hazards.floor].map(key => key.split(',').map(Number));
  const spawn = floor.find(([x, y]) => Math.max(Math.abs(x - 2081), Math.abs(y - 6379)) === 1);
  const away = floor.find(([x, y]) => y === 6379 && x >= 2083);
  assert.ok(spawn && away, 'public tiles 2081,6379 and 2083,6379 are floor');
  t.mock.method(h.p, 'performGraphicInSlot', (slot, graphic) => graphics.push([h.fight.tick, slot, graphic.getId()]));
  const pick = t.mock.method(h.Common, 'pick', () => [...spawn]);
  hazards.spawnTornado();
  pick.mock.restore();
  assert.equal(graphics.length, 0, 'no 2507 on the tornado at spawn');
  h.step(); // tick 0 -> 1: moves onto the player's tile, contact at the end of the tick
  assert.deepEqual(hazards.tornadoTile, [2081, 6379]);
  assert.equal(hazards.tornadoHidden, false);
  assert.equal(h.p.getHitpoints(), 99, 'contact itself does not damage on the move tick');
  h.step(); // tick 2: contact hit lands
  assert.deepEqual(graphics, [[2, 4, 2507]], 'spotanim 2507 on the player in slot 4');
  assert.equal(h.p.getHitpoints(), 54, 'fixed 45 contact damage');
  assert.equal(hazards.tornadoHidden, true);
  assert.deepEqual(hazards.tornado.getTypeCustomisationForUpdate(), { models: [-1] }, 'tornado type model hidden with signed -1');
  assert.equal(hazards.tornado.getModelCustomisationForUpdate(), undefined, 'no unsigned slot model customisation');
  h.step(6);
  assert.equal(h.p.getHitpoints(), 54);
  assert.deepEqual(hazards.tornadoTile, [2081, 6379], 'hidden and standing still for the pause');
  h.step(); // tick 9: H+7, player still there -> re-hit, still hidden
  assert.equal(h.p.getHitpoints(), 9);
  assert.deepEqual(graphics, [[2, 4, 2507], [9, 4, 2507]]);
  assert.equal(hazards.tornadoHidden, true);
  h.move(away);
  h.step(6); // ticks 10..15 still paused
  assert.equal(hazards.tornadoHidden, true);
  h.step(); // tick 16: player left, tornado returns and moves toward their start tile
  assert.equal(hazards.tornadoHidden, false);
  assert.deepEqual(hazards.tornadoTile, [2082, 6379]);
  assert.deepEqual(hazards.tornado.getTypeCustomisationForUpdate(), { models: [hazards.tornadoModelId()] });
});

test('aura and enrage prayer piercing start with registered spawn, with no extra activation delay', t => {
  const h = H.harness(t), fight = h.fight, hazards = fight.hazards;
  fight.enraged = true; fight.nextAttack = Infinity;
  hazards.spawnPathfinder();
  h.move(hazards.pathCentre);
  assert.equal(hazards.pathfinder.isRegistered(), true);
  assert.equal(hazards.pathReady(), true);
  assert.equal(hazards.inAura(), true);
  h.prayer('magic');
  t.mock.method(Math, 'random', () => 0.999);
  fight.orb('magic', 1); h.step();
  assert.equal(h.p.getHitpoints(), 99, 'correct impact protection works inside registered aura');
  h.move([2089, 6365]);
  fight.orb('magic', 1); h.step();
  assert.equal(h.p.getHitpoints(), 91, 'outside registered aura protection is pierced immediately, for its share');
});

test('awakened enrage prayer piercing uses the explicitly fitted half share, not a quarter', t => {
  const h = H.harness(t, true), fight = h.fight, hazards = fight.hazards;
  fight.enraged = true; fight.nextAttack = Infinity;
  hazards.spawnPathfinder();
  h.move([2072, 6370]);
  h.prayer('magic');
  t.mock.method(Math, 'random', () => 0.999);
  fight.orb('magic', 1); h.step();
  assert.equal(fight.stats.enragePrayerShare, 0.5);
  assert.equal(h.p.getHitpoints(), 72, '55 roll * 0.5 = 27, where a quarter would be 13');
});

test('unregistered pathfinder grants no aura, preserves protection and does not move before registration', t => {
  const h = H.harness(t), fight = h.fight, hazards = fight.hazards;
  fight.enraged = true; fight.nextAttack = Infinity;
  hazards.spawnPathfinder();
  hazards.pathfinder.__testRemoved = true;
  const initial = [...hazards.pathCentre];
  h.move(initial); h.prayer('magic');
  t.mock.method(Math, 'random', () => 0.999);
  const accurate = () => {
    const event = { attacker: h.p, target: fight.boss, combatType: h.core.CombatType.RANGED, forceAccurate: false };
    h.dispatch('onCombatHitRoll', event);
    return event.forceAccurate;
  };
  assert.equal(hazards.inAura(), false);
  assert.equal(accurate(), false, 'unregistered aura does not grant ranged accuracy');
  fight.orb('magic', 1); h.step(6);
  assert.equal(h.p.getHitpoints(), 99);
  assert.deepEqual(hazards.pathCentre, initial, 'invisible NPC must not advance');
  hazards.pathfinder.__testRemoved = false;
  assert.equal(hazards.inAura(), true, 'registration activates the existing aura immediately');
  assert.equal(accurate(), true);
  h.step();
  assert.notDeepEqual(hazards.pathCentre, initial);
});


test("aura follows actual NPC position when queued movement has not executed", t => {
  const h = H.harness(t), hazards = h.fight.hazards;
  h.fight.nextAttack = Infinity;
  hazards.spawnPathfinder();
  h.move([2073, 6378]);
  assert.equal(hazards.inAura(), true);
  h.step(3);
  assert.deepEqual(origin(h, hazards.pathfinder), [2074, 6377]);
  assert.equal(hazards.inAura(), true, "queued east step must not move the west aura boundary early");
  hazards.pathfinder.getMovementQueue().process();
  assert.equal(hazards.inAura(), false);
});

test("deferred registration matches spawn-to-walk delay in world task order", t => {
  const h = H.harness(t), hazards = h.fight.hazards;
  h.fight.nextAttack = Infinity;
  hazards.spawnPathfinder();
  hazards.pathfinder.__testRemoved = true;
  hazards.process();
  assert.equal(hazards.pathfinder.getMovementQueue().size(), 0);
  // World registers the queued NPC after tasks, before NPC movement and sync.
  hazards.pathfinder.__testRemoved = false;
  walk(h, 2);
  assert.deepEqual(origin(h, hazards.pathfinder), [2074, 6377]);
  walk(h);
  assert.deepEqual(origin(h, hazards.pathfinder), [2075, 6377]);
});

test('recorded normal pathfinder keeps its north-west base beside landed rubble and takes its first step after three ticks', t => {
  const h = H.harness(t), hazards = h.fight.hazards;
  h.fight.nextAttack = Infinity;
  hazards.place([2076, 6378]);
  hazards.spawnPathfinder();
  assert.deepEqual(h.session.sourceTile(hazards.pathfinder.getLocation()), [2074, 6377, 0]);
  walk(h, 2);
  assert.deepEqual(h.session.sourceTile(hazards.pathfinder.getLocation()), [2074, 6377, 0]);
  walk(h);
  assert.deepEqual(h.session.sourceTile(hazards.pathfinder.getLocation()), [2075, 6377, 0]);
  walk(h);
  assert.deepEqual(h.session.sourceTile(hazards.pathfinder.getLocation()), [2076, 6377, 0]);
});

test('normal corner selection ignores diagonal or neighboring rubble and advances only past blocked centres', t => {
  const h = H.harness(t), hazards = h.fight.hazards;
  h.fight.nextAttack = Infinity;
  for (const tile of [[2076,6379], [2088,6378], [2088,6366], [2076,6366]]) assert.equal(hazards.place(tile), true);
  hazards.spawnPathfinder();
  assert.deepEqual(hazards.pathCentre, [2075,6378]);
  hazards.clear();
  hazards.place([2075,6378]); hazards.place([2088,6378]);
  hazards.spawnPathfinder();
  assert.deepEqual(hazards.pathCentre, [2087,6378]);
});

test('awakened pathfinder uses the same centre-tile corner selection as normal mode (5 of 5 public enrages)', t => {
  const h = H.harness(t, true), hazards = h.fight.hazards;
  hazards.place([2076,6378]); // rubble beside the NW centre, inside its 3x3/5x5
  hazards.place([2075,6379]);
  hazards.spawnPathfinder();
  assert.deepEqual(hazards.pathCentre, [2075,6378]);
  hazards.clear();
  hazards.place([2075,6378]); hazards.spawnPathfinder();
  assert.deepEqual(hazards.pathCentre, [2087,6378]);
});

test('awakened pathfinder keeps its 7x7 prayer aura while the player tint glow stays 5x5', t => {
  const h = H.harness(t, true), hazards = h.fight.hazards;
  h.fight.nextAttack = Infinity;
  hazards.spawnPathfinder();
  h.move([2078, 6378]); // three tiles from centre 2075,6378
  hazards.process();
  assert.equal(hazards.inAura(), true, '7x7 aura reaches the third tile');
  assert.equal(hazards.inGlow(), false, 'glow does not');
  assert.equal(h.p.getTint(), null);
  h.move([2077, 6378]);
  hazards.process();
  assert.equal(hazards.inGlow(), true);
  assert.ok(h.p.getTint(), 'tint starts at two tiles');
});

test('recorded ethereal pathfinder crosses debris in its route without a collision detour', t => {
  const h = H.harness(t), hazards = h.fight.hazards;
  h.fight.nextAttack = Infinity;
  hazards.place([2077, 6378]);
  hazards.spawnPathfinder();
  assert.deepEqual(h.session.sourceTile(hazards.pathfinder.getLocation()), [2074, 6377, 0]);
  walk(h, 4);
  assert.deepEqual(hazards.pathCentre, [2077, 6378]);
});
