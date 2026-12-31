const assert = require('node:assert/strict');
const { test, before } = require('node:test');
const H = require('./helpers/leviathan.cjs');
before(H.initialize);

/** Records what the player is sent: tile graphics, synths, area sounds and camera shakes. */
function record(h) {
  const sent = { graphics: [], sounds: [], areaSounds: [], shakes: [] };
  const sender = new Proxy({}, { get: (_, name) => {
    if (name === 'getVarbit' || name === 'getVarp') return () => 0;
    if (name === 'sendGraphic') return (g, at) => { sent.graphics.push({ tick: h.fight.tick, id: g.getId(), delay: g.getDelay(), height: g.getHeight(), at: h.session.sourceTile(at).slice(0, 2) }); return sender; };
    if (name === 'sendSoundEffect') return (id, loops, delay) => { sent.sounds.push({ tick: h.fight.tick, id, loops, delay }); return sender; };
    if (name === 'sendAreaSound') return (id, x, y, z, loops, delay, radius) => { sent.areaSounds.push({ tick: h.fight.tick, id, radius }); return sender; };
    if (name === 'sendCameraShake') return (slot, random) => { sent.shakes.push({ tick: h.fight.tick, slot, random }); return sender; };
    return () => sender;
  } });
  h.p.getPacketSender = () => sender;
  return sent;
}
function animations(t, h) {
  const seen = [];
  const animate = h.fight.boss.performAnimation.bind(h.fight.boss);
  t.mock.method(h.fight.boss, 'performAnimation', animation => { seen.push([h.fight.tick, animation.getId()]); return animate(animation); });
  return seen;
}

test('enrage telegraphs the pathfinder corner with 2298, then spawns it there with the message three ticks later', t => {
  const h = H.harness(t), sent = record(h);
  t.mock.method(Math, 'random', () => 0);
  h.fight.nextAttack = Infinity;
  h.fight.boss.setHitpoints(180);
  h.step();
  assert.equal(h.fight.enraged, true);
  const telegraph = sent.graphics.filter(g => g.id === 2298);
  assert.equal(telegraph.length, 20, 'five tiles at four delays');
  assert.deepEqual([...new Set(telegraph.map(g => g.delay))], [0, 30, 60, 90]);
  assert.ok(telegraph.every(g => g.height === 124 && g.tick === 1));
  assert.deepEqual([...new Set(telegraph.map(g => g.at.join(',')))].sort(), ['2074,6378', '2075,6377', '2075,6378', '2075,6379', '2076,6378']);
  assert.deepEqual(sent.sounds.map(({ id, loops, delay }) => [id, loops, delay]), [[7043, 1, 5], [7043, 1, 5], [1678, 5, 0]],
    'the roar for the hit and the enrage\'s own (rsprox 1703 tick 8569)');
  const focus = m => m.includes('focuses on you intensely');
  assert.equal(h.messages.some(focus), false, 'no message on the roar tick');
  assert.equal(h.fight.hazards.pathfinder, null);
  h.step(2);
  assert.equal(h.messages.some(focus), false);
  h.step();
  assert.equal(h.messages.filter(focus).length, 1);
  assert.deepEqual(h.fight.hazards.pathCentre, [2075, 6378], 'the telegraphed corner');
});

test("the awakened boss's enrage: the hit's roar with the loop's end and the rocks, the roar a tick later, the first orb six ticks after the rocks", t => {
  // rsprox 227/01751 ticks 12819 and 13093, 234/00788 23399 and 23663, 234/03285 17983.
  const h = H.harness(t, true), seen = animations(t, h), sent = record(h);
  const orbs = [], launches = [];
  const orb = h.fight.orb.bind(h.fight);
  t.mock.method(h.fight, 'orb', (...args) => { orbs.push(h.fight.tick); launches.push(args); return orb(...args); });
  h.fight.nextAttack = Infinity;
  h.fight.boss.setHitpoints(h.fight.stats.hitpoints * 0.2);
  h.step(7);
  assert.deepEqual(seen.filter(([, id]) => id === 10280 || id === 10282), [[1, 10280], [2, 10282]]);
  const heard = id => sent.sounds.filter(s => s.id === id).map(s => s.tick);
  assert.deepEqual([heard(7043), heard(1678)], [[1, 2], [1]]);
  assert.deepEqual(sent.shakes.map(s => s.tick), [1, 1, 1]);
  assert.deepEqual([...new Set(sent.graphics.filter(g => g.id >= 2475 && g.id <= 2480).map(g => g.tick))], [1], 'one set of rocks');
  assert.deepEqual(orbs, [7]);
  assert.ok(launches[0][1] === 3, 'awakened enraged orbs use the captured three-tick flight (endtime 90)');
  assert.ok(['magic', 'ranged'].includes(launches[0][0]));
});

test('enraged volleys fly three ticks in awakened and five in normal, one every tick in awakened (5 of 5 public enrages)', t => {
  for (const [awakened, flight, interval] of [[false, 5, 2], [true, 3, 1]]) {
    const h = H.harness(t, awakened), launches = [];
    h.fight.nextAttack = Infinity;
    t.mock.method(h.Common, 'biteCheck', () => false);
    h.move([2072, 6370]);
    h.fight.enraged = true; h.fight.nextEnrageDebris = Infinity; h.fight.nextAttack = 1;
    t.mock.method(h.fight, 'orb', (style, flightSeen) => launches.push([h.fight.tick, style, flightSeen]));
    h.step(3);
    assert.deepEqual(launches.map(([tick, , f]) => [tick, f]), awakened ? [[1,3],[2,3],[3,3]] : [[1,5],[3,5]]);
    assert.ok(launches.every(([, style]) => style === 'magic' || style === 'ranged'));
  }
});

test("a volley a stun has cancelled doesn't end: the enrage on its tick still sounds both roars", t => {
  for (const before of [1, 2]) { // stunned before and after the loop would have ended
    const h = H.harness(t), sent = record(h);
    h.fight.tier = 5;
    h.fight.shots = h.fight.volley().shots - 1;
    h.fight.nextAttack = 1;
    h.step(before);
    assert.equal(h.fight.stun(), true);
    h.fight.boss.setHitpoints(180);
    h.step();
    assert.equal(h.fight.enraged, true);
    assert.equal(sent.sounds.filter(s => s.id === 7043 && s.tick === before + 1).length, 2, `stunned after tick ${before}`);
    h.fight.stop();
  }
});

test('entering enrage forces the boss to face the player as an entity even when its interaction already is the player (rsprox 243: 1258)', t => {
  const h = H.harness(t), calls = [];
  t.mock.method(Math, 'random', () => 0.5);
  const force = h.fight.boss.forceMobileInteraction.bind(h.fight.boss);
  t.mock.method(h.fight.boss, 'forceMobileInteraction', mobile => { calls.push(mobile === h.p); return force(mobile); });
  h.fight.nextAttack = Infinity;
  h.fight.boss.setMobileInteraction(h.p);
  h.fight.boss.setHitpoints(180);
  h.step();
  assert.equal(h.fight.enraged, true);
  assert.deepEqual(calls, [true]);
  assert.equal(h.fight.boss.getForcedInteractionUpdate(), true);
});

/** A fight in the server's own order (tasks, the boss's turn, the player's) and a hit of `damage` due on the boss next tick. */
function dueHit(t, { awakened = false, left = 200, damage = 30 } = {}) {
  const h = H.harness(t, awakened, 99, { productionTasks: true });
  h.fight.nextAttack = Infinity;
  h.fight.hazards.firstRoar = false;
  t.mock.method(h.Common, 'biteCheck', () => false);
  h.move([2072, 6370]);
  h.step(2);
  const sent = record(h), seen = animations(t, h), orbs = [];
  const orb = h.fight.orb.bind(h.fight);
  t.mock.method(h.fight, 'orb', (...args) => { orbs.push(h.fight.tick); return orb(...args); });
  h.fight.boss.setHitpoints(h.fight.stats.hitpoints * 0.2 + left - 180);
  const queue = () => h.fight.boss.getCombat().getHitQueue().addPendingDamage([new h.core.HitDamage(damage, h.core.HitMask.RED)]);
  const heard = id => sent.sounds.filter(s => s.id === id).map(s => s.tick);
  return { h, sent, seen, orbs, queue, heard };
}

test("the enrage comes on the tick of the hit that starts it, and stops the orb due then (302 of 302)", t => {
  const { h, sent, seen, orbs, queue, heard } = dueHit(t);
  const tick = h.fight.tick + 1;
  h.fight.nextAttack = tick;
  queue();
  h.step();
  assert.equal(h.fight.boss.getHitpoints(), 170);
  assert.equal(h.fight.enraged, true);
  assert.deepEqual([heard(7043), heard(1678)], [[tick, tick], [tick]], 'both roars and one rumble');
  assert.deepEqual(seen.filter(([, id]) => id === 10282), [[tick, 10282]]);
  assert.ok(sent.graphics.some(g => g.id === 2298 && g.tick === tick), "the pathfinder's corner is marked");
  h.step(5);
  assert.deepEqual(orbs, [tick + 5], 'none on the hit tick, the first five after it');
  assert.deepEqual([heard(7043).length, heard(1678).length], [2, 1], 'and it enrages once');
});

test("a hit that leaves the boss above a fifth neither enrages it nor stops its orb", t => {
  const { h, orbs, queue } = dueHit(t, { damage: 19 });
  const tick = h.fight.nextAttack = h.fight.tick + 1;
  queue();
  h.step();
  assert.equal(h.fight.enraged, false);
  assert.deepEqual(orbs, [tick]);
});

for (const [when, before] of [['the tick before', 1], ['on the tick itself', 0]]) test(`a volley's roar ${when} leaves the enrage's sounds as they are`, t => {
  const { h, queue, heard } = dueHit(t);
  const tick = h.fight.tick + 1 + before;
  h.fight.at(1, () => h.fight.roar());
  if (before) h.step();
  queue();
  h.step();
  assert.equal(h.fight.enraged, true);
  assert.equal(heard(7043).filter(at => at === tick).length, 2, 'two roars (8 of 8 after a roar the tick before)');
  assert.equal(heard(1678).filter(at => at === tick).length, 1, 'one rumble');
});

test("the awakened boss enrages on the hit's tick too, its roar a tick later (4 of 5)", t => {
  const { h, seen, orbs, queue, heard } = dueHit(t, { awakened: true });
  const tick = h.fight.nextAttack = h.fight.tick + 1;
  queue();
  h.step(7);
  assert.deepEqual(seen.filter(([, id]) => id === 10280 || id === 10282), [[tick, 10280], [tick + 1, 10282]]);
  assert.deepEqual([heard(7043), heard(1678)], [[tick, tick + 1], [tick]]);
  assert.deepEqual(orbs, [tick + 6]);
});

test('a wound hit that also starts the enrage still leaves it to the next tick (rsprox 243: 1257, 1258)', t => {
  const { h, queue, heard } = dueHit(t);
  const tick = h.fight.tick + 1;
  h.fight.nextSpecial = 'smoke';
  h.fight.stunnedUntil = h.fight.tick + 10;
  h.fight.stunHealth = h.fight.boss.getHitpoints();
  const { land } = h.fight;
  t.mock.method(h.fight, 'land', function () { if (this.tick === tick) this.afterDamage(30, true); return land.call(this); });
  queue();
  h.step();
  assert.equal(h.fight.enraged, false);
  h.step();
  assert.equal(h.fight.enraged, true);
  assert.deepEqual([heard(7043), heard(1678)], [[tick, tick, tick + 1], [tick + 1]]);
});

for (const special of ['lightning', 'smoke']) test(`a ${special} wound hit crossing enrage keeps its presentation but schedules no special attacks`, t => {
  const h = H.harness(t), sent = record(h), seen = animations(t, h);
  t.mock.method(Math, 'random', () => 0.5);
  h.fight.nextAttack = Infinity;
  h.fight.nextSpecial = special;
  h.fight.events = []; // discard the spawn's initial facing event; this test starts at the wound hit
  h.fight.stunnedUntil = h.fight.tick + 10;
  h.fight.stunHealth = h.fight.boss.getHitpoints();
  h.fight.boss.setHitpoints(180);
  h.fight.afterDamage(1, true); // the wound hit leaves it at a fifth or less
  const soundsAt = tick => sent.sounds.filter(s => s.tick === tick).map(s => s.id);
  assert.deepEqual(soundsAt(0), special === 'lightning' ? [7043, 7486, 7043] : [7043, 7043],
    'wound roar, recorded warning sound, enrage extra roar');
  assert.equal(h.fight.special, null, 'the crossing wound does not start a special');
  assert.equal(h.fight.events.length, 0, 'the wound adds no delayed special event');
  assert.equal(h.fight.boss.getAnimation().getId(), h.Common.ids.seqs.stun, 'the wound animation is accepted');
  h.step(); // tick 1: enrage
  assert.equal(h.fight.enraged, true);
  assert.deepEqual(soundsAt(1), [7043, 1678], 'the enrage roar and rumble, no third extra 7043');
  h.step(50);
  assert.equal(seen.some(([, id]) => [10285, 10288].includes(id)), false, 'the wound special never starts');
  assert.equal(h.messages.filter(m => m.includes('focuses on you intensely')).length, 1, 'one focus message per enrage');
});

test('a looped one-tick volley ends with 10280 the next tick and roars the tick after, five before the next orb', t => {
  const h = H.harness(t), seen = animations(t, h), sent = record(h);
  const orbs = [], launches = [];
  const orb = h.fight.orb.bind(h.fight);
  t.mock.method(h.fight, 'orb', (...args) => { orbs.push(h.fight.tick); launches.push(args); return orb(...args); });
  h.fight.bites = 1; h.fight.tier = 3; h.fight.shots = 11; h.fight.nextAttack = 1;
  h.move([2072, 6370]);
  h.step(9);
  const seq = id => seen.filter(([, s]) => s === id).map(([tick]) => tick);
  assert.deepEqual(orbs.slice(0, 2), [1, 8]);
  assert.deepEqual(seq(10280), [2]);
  assert.deepEqual(seq(10282), [3]);
  // The rumble and the shake start with the loop's end (rsprox 100, ticks 4835 and 4851).
  const heard = id => sent.sounds.filter(s => s.id === id).map(s => s.tick);
  assert.deepEqual([heard(1678), heard(7043)], [[2], [3]]);
  assert.deepEqual(sent.shakes.map(s => s.tick), [2, 2, 2]);
});

test('roars send their synths and a three-axis camera shake; orbs send their launch synth', t => {
  const h = H.harness(t), sent = record(h);
  t.mock.method(Math, 'random', () => 0.5);
  h.fight.nextAttack = Infinity;
  h.fight.roar();
  assert.deepEqual(sent.sounds.map(({ id, loops, delay }) => [id, loops, delay]), [[7043, 1, 5], [1678, 5, 0]]);
  assert.deepEqual(sent.shakes.map(s => s.slot), [0, 1, 2]);
  assert.ok(sent.shakes.every(s => s.random >= 5 && s.random <= 8));
  sent.sounds.length = 0;
  for (const style of ['magic', 'ranged', 'melee']) h.fight.orb(style, 5);
  assert.deepEqual(sent.sounds.map(s => s.id), [7030, 7041, 7040]);
});

test('each roar shake is stopped by cam_reset five ticks later (rsprox 550, 555, 1703)', t => {
  const h = H.harness(t), resets = [];
  const sender = new Proxy({}, { get: (_, name) => {
    if (name === 'getVarbit' || name === 'getVarp') return () => 0;
    if (name === 'sendCameraReset') return () => { resets.push(h.fight.tick); return sender; };
    return () => sender;
  } });
  h.p.getPacketSender = () => sender;
  h.fight.nextAttack = Infinity;
  h.fight.roar();
  h.step(4);
  assert.deepEqual(resets, [], 'not before the fifth tick');
  h.step();
  assert.deepEqual(resets, [5], 'five ticks after the shake');
});

test('the Leviathan has no block animation: live plays only the area sound on hits (rsprox 100, 550, 555, 1703, 1750, 1751, 1754, 788, 3285)', t => {
  const h = H.harness(t);
  assert.equal(h.fight.boss.getDefinition().getDefenceAnim(), -1);
  const quest = h.core.NPC.create(h.Common.ids.npcs.questBoss, h.fight.boss.getLocation());
  assert.equal(quest.getDefinition().getDefenceAnim(), -1);
});

test('the boss spawns facing the player tile and turns to the player as an entity a tick later, never re-aiming a tile per attack', t => {
  const h = H.harness(t);
  const at = h.fight.boss.getLocation();
  assert.equal(h.fight.boss.getFace().getDirection(), h.core.Direction.WEST, 'entry spawn faces west (rsprox 1703, 550, 555)');
  assert.deepEqual(h.fight.boss.getFaceTile(), { x: at.getX() - 14, y: at.getY() }, 'face_coord 14 tiles west of the boss (rsprox west feed)');
  assert.ok(!h.fight.boss.getInteractingMobile());
  h.step();
  assert.equal(h.fight.boss.getInteractingMobile(), h.p, 'face_pathingentity player= one tick after the add');
  h.fight.nextAttack = 1;
  h.step(2);
  assert.ok(!h.fight.boss.getPositionToFace(), 'no face_coord per attack');
  assert.equal(h.fight.boss.getInteractingMobile(), h.p);
});

test('the leviathan_sector varbit follows the player tile around the arena centre (rsprox 100, 550, 555, 1703, 1750, 1751, 1754, 788, 3285)', t => {
  const h = H.harness(t), sent = [];
  let sector = 0;
  const id = h.Common.ids.varbits.sector;
  const sender = new Proxy({}, { get: (_, name) => {
    if (name === 'getVarbit') return which => which === id ? sector : 0;
    if (name === 'getVarp') return () => 0;
    if (name === 'sendVarbit') return (which, value) => { sent.push([which, value]); if (which === id) sector = value; return sender; };
    return () => sender;
  } });
  h.p.getPacketSender = () => sender;
  h.fight.nextAttack = Infinity;
  for (const [tile, value] of [[[2080, 6377], 0], [[2076, 6378], 7], [[2078, 6375], 7], [[2086, 6374], 2], [[2072, 6364], 5], [[2077, 6380], 0]]) {
    h.move(tile);
    h.step();
    assert.equal(sector, value, `${tile}`);
  }
  assert.ok(sent.every(([which]) => which === id));
});

test('the startup orb can follow a higher cache-priority sequence without suppressing a later wound or death animation', t => {
  const h = H.harness(t);
  h.fight.nextAttack = Infinity;
  h.Common.animate(h.fight.boss, 'orbEnd');
  h.fight.orb('magic', 5);
  assert.equal(h.fight.boss.getAnimation().getId(), h.Common.ids.seqs.orbStart, 'startup orb accepted after orbEnd');
  assert.equal(h.fight.boss.getAnimation().getPriority(), h.core.Priority.LOW, 'no persistent priority raise');
  h.fight.nextSpecial = 'smoke';
  h.fight.beginSpecial();
  assert.equal(h.fight.boss.getAnimation().getId(), h.Common.ids.seqs.stun, 'wound animation accepted after startup orb');
  h.Common.animate(h.fight.boss, 'orbStart');
  h.kill();
  assert.equal(h.fight.boss.getAnimation().getId(), h.Common.ids.seqs.death, 'real death task animation accepted after startup orb');
});

for (const testCase of [
  { name: 'same tick before quake', roarOffset: 0, quake: false, newAnimations: 0, sounds: 1, rumbles: 1 },
  { name: 'same tick after quake', roarOffset: 0, quake: true, newAnimations: 0, sounds: 1, rumbles: 0 },
  { name: 'previous tick', roarOffset: -1, quake: true, newAnimations: 1, sounds: 2, rumbles: 1 },
  { name: 'independent', roarOffset: -2, quake: false, newAnimations: 1, sounds: 2, rumbles: 1 },
]) test(`scheduled-roar enrage: ${testCase.name}`, t => {
  const h = H.harness(t), sent = record(h), seen = animations(t, h);
  t.mock.method(Math, 'random', () => 0.5);
  t.mock.method(h.fight.hazards, 'roar', () => {});
  h.fight.nextAttack = Infinity;
  h.fight.roarTick = h.fight.tick + testCase.roarOffset;
  if (testCase.quake) h.fight.quakeTick = h.fight.tick + testCase.roarOffset;
  sent.sounds.length = 0;
  seen.length = 0;
  h.fight.enterEnrage();
  assert.equal(h.fight.enraged, true);
  assert.equal(seen.filter(([, id]) => id === h.Common.ids.seqs.roar).length, testCase.newAnimations,
    'a same-tick roar already supplied its animation; enrage adds no duplicate');
  assert.equal(sent.sounds.filter(s => s.id === h.Common.data.sounds.roar).length, testCase.sounds);
  assert.equal(sent.sounds.filter(s => s.id === h.Common.data.sounds.roarRumble).length, testCase.rumbles);
});

test('the island arrival replaces the template handhold instead of leaving both locs', t => {
  const { h, session } = site(t);
  const at = session.tile([2091, 6380]);
  const ids = h.core.ObjectManager.objectsAt(at).filter(o => o.getPrivateArea() === session.area).map(o => o.getId());
  assert.deepEqual(ids, [h.Common.ids.locs.climbNoop]);
  assert.notEqual(session.area.getTemplateObject(at, 10)?.getId(), 47594, 'template lookup cannot resolve the old handhold');
  const visible = h.core.MapObjects.getObjectsAt(at, session.area).filter(o => o.getType() === 10);
  assert.deepEqual(visible.map(o => [o.getId(), o.getFace()]), [[h.Common.ids.locs.climbNoop, 2]], 'combined runtime/template lookup has one no-op loc');
  assert.equal(h.core.MapObjects.getPrivateArea(h.p, 47594, at), null, 'a queued old-ID click cannot resolve the old handhold');
  assert.equal(h.core.MapObjects.getPrivateArea(h.p, h.Common.ids.locs.climbNoop, at)?.getId(), h.Common.ids.locs.climbNoop);
});

test('the sector varbit keeps following the player while the boss is down for respawn', t => {
  const h = H.harness(t), sent = [];
  let sector = 0;
  const id = h.Common.ids.varbits.sector;
  const sender = new Proxy({}, { get: (_, name) => {
    if (name === 'getVarbit') return which => which === id ? sector : 0;
    if (name === 'getVarp') return () => 0;
    if (name === 'sendVarbit') return (which, value) => { sent.push([which, value]); if (which === id) sector = value; return sender; };
    return () => sender;
  } });
  h.p.getPacketSender = () => sender;
  h.fight.nextAttack = Infinity;
  h.kill();
  assert.equal(h.fight.alive(), false);
  h.move([2072, 6364]);
  h.step();
  assert.equal(sector, 5, 'sector updates during the respawn wait');
  assert.ok(sent.some(([which, value]) => which === id && value === 5));
});

test('the wound hit sends its line and the special\'s warning, both in the highlight purple (rsprox 243)', t => {
  const h = H.harness(t);
  h.fight.nextAttack = Infinity;
  h.fight.nextSpecial = 'lightning';
  h.fight.beginSpecial();
  assert.deepEqual(h.messages.slice(-2), [
    '<col=06600c>You hit the Leviathan right in its weak spot!</col>',
    '<col=6800bf>The Leviathan charges up a lightning attack...</col>',
  ]);
  h.fight.endSpecial();
  h.fight.nextSpecial = 'smoke';
  h.fight.beginSpecial();
  assert.deepEqual(h.messages.slice(-2), [
    '<col=06600c>You hit the Leviathan right in its weak spot!</col>',
    '<col=6800bf>The Leviathan begins to spit out debris...</col>',
  ]);
});

test('enrage-phase debris shatters without the roar shake or synths', t => {
  const h = H.harness(t), sent = record(h);
  h.fight.nextAttack = Infinity;
  h.fight.enraged = true; h.fight.nextEnrageDebris = 1;
  h.step();
  assert.ok(sent.graphics.some(g => g.id === 2475 || g.id === 2476));
  assert.deepEqual(sent.shakes, []);
  assert.deepEqual(sent.sounds, []);
});

test('every volley roar drops debris (rsprox 1751 tick 14023, the third), and so does the enrage roar', t => {
  const h = H.harness(t), sent = record(h);
  h.fight.nextAttack = Infinity;
  const rocks = () => sent.graphics.filter(g => g.id >= 2475 && g.id <= 2480).length;
  for (let n = 1; n <= 5; n++) { sent.graphics.length = 0; h.fight.roar(); h.step(); assert.ok(rocks() > 0, `volley roar ${n}`); }
  h.fight.boss.setHitpoints(100); sent.graphics.length = 0;
  h.step();
  assert.equal(h.fight.enraged, true);
  assert.ok(rocks() > 0, 'enrage roar');
});

test('the boss hit sound goes out at its centre with radius 10, the death sound with radius 15 and delay 9 on the lethal tick', t => {
  const h = H.harness(t), sent = [], seqs = [];
  const sender = new Proxy({}, { get: (_, name) => {
    if (name === 'getVarbit' || name === 'getVarp') return () => 0;
    if (name === 'sendAreaSound') return (id, x, y, z, loops, delay, radius) => { sent.push({ id, delay, radius }); return sender; };
    return () => sender;
  } });
  h.p.getPacketSender = () => sender;
  h.fight.nextAttack = Infinity;
  const animate = h.fight.boss.performAnimation.bind(h.fight.boss);
  t.mock.method(h.fight.boss, 'performAnimation', animation => { if (animation.getId() === h.Common.ids.seqs.death) seqs.push(h.fight.tick); return animate(animation); });
  const hit = h.hit(20);
  h.dispatch('onNpcHitModify', { npc: h.fight.boss, hit });
  h.applyBoss(hit);
  assert.deepEqual(sent.map(s => [s.id, s.radius]), [[7031, 10]]);
  h.kill();
  assert.equal(seqs.length, 1, 'the death animation plays on the lethal tick (rsprox 1703 tick 8600, 550 tick 290)');
  assert.deepEqual(sent.find(s => s.id === 7034), { id: 7034, delay: 9, radius: 15 }, 'sound_area_v2 7034 delay 9 (310 of 310 kills)');
  h.step();
  assert.equal(seqs.length, 1, 'not played again on the next tick');
});

test('taking rubble damage fails Perfect Leviathan with the recorded reason, once', t => {
  const h = H.harness(t);
  record(h);
  t.mock.method(Math, 'random', () => 0.999);
  h.fight.nextAttack = Infinity;
  h.move([2077, 6378]);
  h.fight.hazards.roar();
  h.step(h.Common.data.roar.flightTicks + 1);
  const failed = h.emitted.filter(([name]) => name === 'combat-achievements:failed').map(([, e]) => [e.task, e.reason]);
  assert.deepEqual(failed, [['Perfect Leviathan', 'You took damage from the falling rubble.']]);
  assert.equal(h.fight.perfect, false);
  h.Common.damage(h.fight, 5, true, 'You took damage from the falling rubble.'); h.step();
  assert.equal(h.emitted.filter(([name]) => name === 'combat-achievements:failed').length, 1);
});

test('rubble lasts through the death animation and crumbles with 2474 a tick after the kill message', t => {
  const h = H.harness(t), sent = record(h);
  require('../plugins/bosses/leviathan/Rewards.Leviathan').attach(h.api);
  h.fight.nextAttack = Infinity;
  h.move([2077, 6378]);
  h.fight.hazards.roar();
  h.move([2076, 6370]);
  h.step(h.Common.data.roar.flightTicks);
  const rubble = [...h.fight.hazards.blockers];
  assert.ok(rubble.length > 0);
  h.kill();
  for (let tick = 0; tick < 8 && !h.fight.rewarded; tick++) {
    h.step();
    if (!h.fight.rewarded) assert.deepEqual([...h.fight.hazards.blockers], rubble, 'still standing while the boss dies');
  }
  assert.equal(h.fight.rewarded, true);
  assert.deepEqual([...h.fight.hazards.blockers], rubble, 'not yet on the kill message tick');
  sent.graphics.length = 0;
  h.step();
  assert.equal(h.fight.hazards.blockers.size, 0);
  assert.deepEqual(sent.graphics.filter(g => g.id === 2474).map(g => g.at.join(',')).sort(), rubble.sort());
  // Live swaps each rubble loc for invisible_type8_nonblocking (29733), not a removal (rsprox 550 tick 297).
  for (const key of rubble) {
    const [x, y] = key.split(',').map(Number);
    const object = h.core.ObjectManager.objectsAt(h.session.tile([x, y, 0])).find(o => o.getType() === 10 && o.getPrivateArea() === h.session.area);
    assert.equal(object?.getId(), h.Common.ids.locs.rubbleCleared);
  }
});

test('the fight duration runs from the spawn to the kill message, not to the lethal hit', t => {
  const h = H.harness(t);
  record(h);
  require('../plugins/bosses/leviathan/Rewards.Leviathan').attach(h.api);
  h.fight.nextAttack = Infinity;
  h.step(10);
  h.kill();
  assert.equal(h.fight.over, true, 'the lethal hit is the death animation tick');
  const lethal = h.cycle;
  let rewarded = null;
  for (let tick = 0; tick < 10 && !h.fight.rewarded; tick++) { h.step(); if (h.fight.rewarded) rewarded = h.cycle; }
  assert.equal(h.fight.rewarded, true);
  assert.equal(h.fight.finishedTicks, h.cycle - h.fight.startCycle);
  assert.equal(rewarded - lethal, h.fight.boss.getCurrentDefinition().getDeathTicks(), 'the six-tick death animation counts');
});

test('the shadow stun message comes two ticks after the impact and is not repeated by a second impact', t => {
  const h = H.harness(t);
  h.fight.nextAttack = Infinity;
  const spell = h.core.CombatSpells.SHADOW_BARRAGE.getSpell();
  h.api.emitCustomEvent('magic:hit-effects', { attacker: h.p, target: h.fight.boss, spell });
  h.step();
  h.api.emitCustomEvent('magic:hit-effects', { attacker: h.p, target: h.fight.boss, spell });
  h.step(3);
  assert.equal(h.fight.stuns, 1);
  assert.equal(h.messages.filter(m => m.includes('stuns the Leviathan')).length, 1);
});

function site(t) {
  const h = H.harness(t), Site = require('../plugins/bosses/leviathan/Site.Leviathan');
  Site.attach(h.api);
  require('../plugins/bosses/leviathan/Rewards.Leviathan').attach(h.api);
  h.api.onCustomEvent('quest:is-complete', request => { request.complete = true; });
  t.mock.method(Math, 'random', () => 0);
  h.p.setLocation(h.Common.location(h.Common.data.site.campReturn));
  Site.travel({ player: h.p, objectId: 49212 });
  h.step(h.Common.data.site.rowOut.closeTicks);
  const session = Site.sessionOf(h.p);
  t.after(() => session.end());
  const locAt = tile => {
    const at = session.tile(tile);
    return h.core.ObjectManager.objectsAt(at).find(o => o.getType() === 10 && o.getPrivateArea() === session.area)?.getId()
      ?? session.area.getTemplateObject(at, 10)?.getId();
  };
  return { h, Site, session, locAt };
}

test('the island rowboat is the Escape boat until a kill turns it into the Travel boat', t => {
  const { h, Site, session, locAt } = site(t);
  const boat = h.Common.data.site.islandBoat;
  assert.equal(locAt(boat), 49215);
  Site.climb({ player: h.p, objectId: 47593 });
  h.step(h.Common.data.site.climb.spawnTicks);
  const fight = session.fight;
  fight.boss.getCombat().addDamage(h.p, 1); fight.boss.setHitpoints(0);
  for (let tick = 0; tick < 8 && !fight.rewarded; tick++) {
    h.step();
    if (!fight.rewarded) assert.equal(locAt(boat), 49215);
  }
  assert.equal(locAt(boat), 49214);
  h.step(31);
  assert.notEqual(session.fight, fight, 'respawned');
  assert.equal(locAt(boat), 49214, 'stays the Travel boat after the respawn');
  assert.equal(Site.travel({ player: h.p, objectId: 49214 }), true);
  assert.equal(session.ended, true);
});

test('the handholds become a wall once climbed and cannot be climbed back out', t => {
  const { h, Site, session, locAt } = site(t);
  const handholds = h.Common.data.site.handholds;
  assert.notEqual(locAt(handholds), 49224);
  Site.climb({ player: h.p, objectId: 47593 });
  h.step(h.Common.data.site.climb.spawnTicks);
  assert.equal(locAt(handholds), 49224);
  const fight = session.fight;
  assert.equal(Site.climb({ player: h.p, objectId: 47593 }), true);
  assert.equal(session.fight, fight);
  assert.equal(fight.stopped, false);
  assert.ok(session.sourceTile(h.p.getLocation())[0] >= h.Common.data.site.arenaArrival[0], 'still in the arena');
});

test('the rowboat is used from the arena floor, where the sealed handholds leave no walk back to it', t => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { h, Site, session } = site(t);
  t.mock.method(PluginManager, 'emitObjectRoute', event => h.dispatch('onObjectRoute', event));
  const boatAt = session.tile(h.Common.data.site.islandBoat);
  const boat = () => h.core.ObjectManager.objectsAt(boatAt).find(o => o.getType() === 10 && o.getPrivateArea() === session.area);
  // Off the arena floor (on the island) the boat still routes normally.
  const island = { player: h.p, objectId: 49215, destination: null };
  Site.boatFromArena(island);
  assert.equal(island.destination, null);
  Site.climb({ player: h.p, objectId: 47593 });
  h.step(h.Common.data.site.climb.spawnTicks);
  const fight = session.fight;
  fight.boss.getCombat().addDamage(h.p, 1); fight.boss.setHitpoints(0);
  for (let tick = 0; tick < 8 && !fight.rewarded; tick++) h.step();
  assert.equal(boat().getId(), 49214);
  h.p.setLocation(session.tile([2071, 6372]));
  const from = h.p.getLocation();
  let operated = false;
  h.p.getMovementQueue().walkToObject(boat(), { execute: () => { operated = Site.travel({ player: h.p, objectId: boat().getId() }); } });
  assert.equal(operated, true, 'the Travel op runs from the arena tile, not "I can\'t reach that!"');
  assert.equal(session.ended, true);
  assert.notDeepEqual(h.p.getLocation(), from);
});

test('the post-kill boat uses a ten-tile approach range from the arena floor; the Escape boat keeps its normal route', t => {
  const { h, Site } = site(t);
  Site.climb({ player: h.p, objectId: 47593 });
  h.step(h.Common.data.site.climb.spawnTicks);
  const pre = { player: h.p, objectId: 49215, destination: null, approachRange: undefined };
  Site.boatFromArena(pre);
  assert.equal(pre.destination, null);
  assert.equal(pre.approachRange, undefined);
  const post = { player: h.p, objectId: 49214, destination: null };
  Site.boatFromArena(post);
  assert.equal(post.destination, null);
  assert.equal(post.approachRange, 10);
});

test('Escape asks "Are you sure you want to leave?" and Quick-escape leaves at once', t => {
  const { h, Site, session } = site(t);
  const prompts = [];
  h.api.sendMultiChatboxPrompt = (player, title, ...options) => prompts.push([title, options]);
  assert.equal(Site.escape({ player: h.p, objectId: 49215 }), true);
  assert.equal(prompts.length, 1);
  const [title, options] = prompts[0];
  assert.equal(title, 'Are you sure you want to leave?');
  assert.deepEqual([options[0], options[2]], ['Yes.', 'No.']);
  options[3]();
  assert.equal(session.ended, false, 'No. stays');
  options[1]();
  assert.equal(session.ended, true);
  const again = site(t);
  assert.equal(again.Site.quickEscape({ player: again.h.p, objectId: 49215 }), true);
  assert.equal(again.session.ended, true);
});
