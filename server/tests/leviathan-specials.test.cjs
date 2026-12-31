const assert = require('node:assert/strict');
const { test, before } = require('node:test');
const H = require('./helpers/leviathan.cjs');
before(H.initialize);
/**
 * Every tile a recorded rock fell on, north to south: [y, from x, to x, ...]. 17,976 rocks: rsprox 100, 550, 555, 788, 1750, 1751,
 * 1754 and 3285 (ordinary and awakened) and 1703 (Desert Treasure II's boss).
 */
const RECORDED = [
  [6382, 2075, 2077, 2083, 2088], [6381, 2072, 2089], [6380, 2072, 2090], [6379, 2072, 2090], [6378, 2072, 2090], [6377, 2071, 2090],
  [6376, 2071, 2077, 2085, 2091], [6375, 2071, 2076, 2086, 2090], [6374, 2071, 2076, 2086, 2090], [6373, 2071, 2076, 2086, 2091],
  [6372, 2071, 2076, 2086, 2091], [6371, 2071, 2076, 2086, 2091], [6370, 2071, 2076, 2086, 2090], [6369, 2071, 2076, 2086, 2090],
  [6368, 2071, 2077, 2085, 2090], [6367, 2071, 2090], [6366, 2072, 2090], [6365, 2072, 2090], [6364, 2072, 2090],
  [6363, 2073, 2082, 2087, 2089], [6362, 2076, 2076, 2080, 2080],
].flatMap(([y, ...spans]) => spans.flatMap((from, n) => n % 2 ? [] : Array.from({ length: spans[n + 1] - from + 1 }, (_, i) => `${from + i},${y}`))).sort();

test('the rocks that shatter fall on every tile they were recorded on, the edge rows too, and on no other', t => {
  const h = H.harness(t), fell = new Set();
  h.fight.nextAttack = Infinity;
  const sender = new Proxy({}, { get: (_, name) => name === 'sendGraphic'
    ? (graphic, at) => { if ([2475, 2476].includes(graphic.getId())) fell.add(h.session.sourceTile(at).slice(0, 2).join()); } : () => sender });
  h.p.getPacketSender = () => sender;
  assert.equal(RECORDED.length, 303);
  // 11 to 30 a roar: the chance that 500 roars miss one of the 303 is about one in 10^12.
  for (let roar = 0; roar < 500; roar++) {
    h.fight.hazards.fallingBreaks();
    h.step(9);
  }
  assert.deepEqual([...fell].sort(), RECORDED);
});

test('the awakened boss drops as many rocks that shatter as in one of its recorded falls, the ordinary boss and the quest\'s 11 to 30', t => {
  // rsprox 100, 788, 1751 and 3285, 38 falls: [rocks, falls].
  const recorded = [[9, 1], [11, 1], [12, 1], [13, 2], [14, 2], [15, 7], [16, 2], [17, 1], [18, 2], [19, 3], [20, 1], [21, 3], [22, 1], [24, 2], [25, 1], [26, 3], [28, 2], [29, 1], [31, 1], [32, 1]];
  const { awakened, normal, questFight } = require('../plugins/bosses/data/leviathan.json');
  assert.deepEqual(awakened.fallingBreakCounts, recorded.flatMap(([rocks, falls]) => Array(falls).fill(rocks)));
  assert.deepEqual([normal.fallingBreakCounts, questFight.fallingBreakCounts], [undefined, undefined]);
  // The chance that 1,000 falls miss a count is below one in 10^10.
  for (const [mode, counts] of [[true, recorded.map(([rocks]) => rocks)], [false, Array.from({ length: 20 }, (_, n) => 11 + n)]]) {
    const h = H.harness(t, mode), seen = new Set();
    h.fight.nextAttack = Infinity;
    let rocks = 0;
    const sender = new Proxy({}, { get: (_, name) => name === 'sendGraphic' ? graphic => { if ([2475, 2476].includes(graphic.getId())) rocks++; } : () => sender });
    h.p.getPacketSender = () => sender;
    for (let fall = 0; fall < 1000; fall++) {
      rocks = 0;
      h.fight.hazards.fallingBreaks();
      seen.add(rocks);
      h.step(9);
    }
    assert.deepEqual([...seen].sort((a, b) => a - b), counts, mode ? 'awakened' : 'ordinary');
  }
});

test('recorded roar rubble uses falling-stay graphics and lands seven ticks later with permanent first-roar tells', t => {
  const h = H.harness(t), graphics = [];
  h.fight.nextAttack = Infinity;
  h.move([2077, 6378]);
  h.fight.nextSpecial = 'smoke';
  t.mock.method(Math, 'random', () => 0.5);
  const sender = new Proxy({}, { get: (_, name) => name === 'sendGraphic' ? (g, at) => graphics.push([g.getId(), g.getDelay(), h.session.sourceTile(at).slice(0, 2)]) : () => sender });
  h.p.getPacketSender = () => sender;
  h.fight.hazards.roar();
  const stays = () => graphics.filter(([id]) => id >= 2477 && id <= 2480);
  assert.deepEqual(stays(), [[2479, 50, [2077,6378]], [2479, 50, [2082,6365]], [2479, 50, [2081,6379]]]);
  // Shattering rocks (2475/2476 at 20/50/80 cycles; recorded 7 to 38, here 11 to 30) fall beside the staying ones.
  const breaks = graphics.filter(([id]) => id === 2475 || id === 2476);
  assert.equal(breaks.length, 21);
  assert.ok(breaks.every(([, delay, at]) => [20, 50, 80].includes(delay) && h.fight.hazards.floor.has(at.join(','))));
  assert.equal(new Set(breaks.map(([, , at]) => at.join(','))).size, breaks.length, 'one shattering rock a tile');
  assert.ok(breaks.every(([, , at]) => !['2077,6378', '2082,6365', '2081,6379'].includes(at.join(','))));
  h.move([2076, 6378]);
  h.step(6);
  assert.equal(h.fight.hazards.blockers.size, 0);
  h.step();
  assert.deepEqual([...h.fight.hazards.blockers].sort(), ['2077,6378', '2081,6379', '2082,6365']);
  assert.deepEqual([...h.fight.hazards.objects.values()].map(o => o.getFace()), [2,2,2]);
  assert.equal(stays().length, 3, 'the falling-stay graphic already contains the impact');
  assert.equal(graphics.length, 3 + 21, 'nothing more is sent when the rocks land');
});
test('the first-roar side tell is not repeated by later volleys or enrage debris', t => {
  const h = H.harness(t);
  h.fight.nextAttack = Infinity;
  t.mock.method(Math, 'random', () => 0.5);
  h.move([2077, 6378]);
  h.fight.hazards.roar(); h.step(7);
  assert.equal(h.fight.hazards.blockers.size, 3);
  h.move([2076, 6378]);
  h.fight.hazards.roar(); h.step(7);
  assert.equal(h.fight.hazards.blockers.size, 4);
});
test('first-roar lightning tells use the recorded west/east regions and preserve rubble rotation', t => {
  const h = H.harness(t), graphics = [];
  h.fight.nextAttack = Infinity;
  h.fight.nextSpecial = 'lightning';
  h.move([2077, 6378]);
  t.mock.method(Math, 'random', () => 0.999);
  const sender = new Proxy({}, { get: (_, name) => name === 'sendGraphic' ? (g, at) => graphics.push([g.getId(), g.getDelay(), h.session.sourceTile(at).slice(0, 2)]) : () => sender });
  h.p.getPacketSender = () => sender;
  h.fight.hazards.roar();
  assert.deepEqual(graphics.filter(([id]) => id >= 2477 && id <= 2480), [[2480, 50, [2077,6378]], [2480, 50, [2074,6373]], [2480, 50, [2090,6373]]]);
  h.move([2076, 6378]); h.step(7);
  assert.deepEqual([...h.fight.hazards.objects.values()].map(o => o.getFace()), [3,3,3]);
});
/** Where the smoke attack's first boulder shoves a player who stands at 2075,6379, with rocks on these tiles, at this roll. */
function smokeShove(t, roll, rocks = []) {
  const h = H.harness(t), [x, y] = [2075, 6379], random = t.mock.method(Math, 'random', () => 0);
  h.move([x, y]);
  for (const tile of rocks) assert.ok(h.fight.hazards.place(tile));
  h.fight.nextSpecial = 'smoke';
  h.fight.beginSpecial();
  h.step(5);
  assert.deepEqual(h.session.sourceTile(h.p.getLocation()).slice(0, 2), [x, y]);
  random.mock.mockImplementation(() => roll);
  h.step(1);
  random.mock.restore();
  assert.ok(h.fight.hazards.smokeCover.has(`${x},${y}`));
  return h.session.sourceTile(h.p.getLocation()).slice(0, 2).join();
}
test('a smoke boulder shoves the player to a random free tile round it (Wiki strategy page)', t => {
  const eighths = [...Array(8).keys()].map(i => (i + 0.5) / 8);
  assert.deepEqual(eighths.map(roll => smokeShove(t, roll)).sort(),
    ['2074,6378', '2074,6379', '2074,6380', '2075,6378', '2075,6380', '2076,6378', '2076,6379', '2076,6380']);
  // Not one a rock lies on: every other tile round it takes one, the diagonals stay.
  const sides = [[2074, 6379], [2076, 6379], [2075, 6380], [2075, 6378]];
  assert.deepEqual([...new Set(eighths.map(roll => smokeShove(t, roll, sides)))].sort(), ['2074,6378', '2074,6380', '2076,6378', '2076,6380']);
  // Nor one that rocks close off, here the south-west: the first in a roar rock's order.
  const pocket = [[2074, 6379], [2075, 6378], [2073, 6378], [2074, 6377]];
  assert.deepEqual([...new Set(eighths.map(roll => smokeShove(t, roll, pocket)))].sort(), ['2074,6380', '2075,6380', '2076,6378', '2076,6379', '2076,6380']);
});
test('a roar\'s rock shoves south-west at any roll', t => {
  for (const roll of [0, 0.5, 0.999]) {
    const h = H.harness(t), random = t.mock.method(Math, 'random', () => roll);
    h.fight.nextAttack = Infinity;
    h.move([2075, 6379]);
    h.fight.hazards.dropRoar([2075, 6379]); h.step(7);
    random.mock.restore();
    assert.deepEqual(h.session.sourceTile(h.p.getLocation()).slice(0, 2), [2074, 6378]);
  }
});
test('a smoke boulder shoves only the player it lands on, and a lightning orb leaves no rock', t => {
  const h = H.harness(t), at = () => h.session.sourceTile(h.p.getLocation()).slice(0, 2);
  h.fight.nextAttack = Infinity;
  h.move([2075, 6379]);
  t.mock.method(Math, 'random', () => 0);
  h.fight.hazards.smokeBoulder([2075, 6379]); h.step(2);
  assert.deepEqual(at(), [2074, 6378]);
  // Beside them it does not, and an orb of the barrage leaves no rock to be shoved by.
  h.fight.hazards.smokeBoulder([2074, 6379]); h.step(2);
  h.fight.hazards.lightningOrbs(); h.step(6);
  assert.deepEqual(at(), [2074, 6378]);
  assert.deepEqual([...h.fight.hazards.blockers].sort(), ['2074,6379', '2075,6379']);
});
test('a landed boulder from the current smoke wave blocks its final blast', t => {
  const h = H.harness(t);
  let random = 0;
  t.mock.method(Math, 'random', () => random);
  h.move([2075, 6371]);
  h.fight.nextSpecial = 'smoke';
  h.fight.beginSpecial();
  h.step(4);                       // first boulder thrown at +4, covering its own tile from +6
  h.move([2074, 6379]);
  h.step(9);                       // the last boulder is thrown at +13
  h.move([2074, 6371]);            // behind the new rock, on the boss's line
  random = 0.999;
  h.step(3);                       // the blast at +16
  assert.equal(h.p.getHitpoints(), 99);
  assert.ok(h.fight.hazards.blockers.has('2075,6371'));
  assert.equal(h.fight.perfect, true);
  h.step(6);
  assert.equal(h.fight.special, null);
});

test('roar rubble shelters the player from smoke and remains a movement blocker', t => {
  const h = H.harness(t);
  let random = 0;
  t.mock.method(Math, 'random', () => random);
  h.fight.hazards.dropRoar([2075, 6371]);
  h.fight.nextSpecial = 'smoke'; h.fight.beginSpecial();
  h.move([2074, 6379]); h.step(15);
  assert.ok(h.fight.hazards.blockers.has('2075,6371'));
  assert.ok(h.area.getClip(h.session.tile([2075,6371])) & h.core.RegionManager.BLOCKED_TILE);
  h.move([2074, 6371]); random = 0.999; h.step(1);
  assert.equal(h.p.getHitpoints(), 99);
  assert.equal(h.fight.perfect, true);
});

test('a previous smoke wave shelters the player from a later smoke blast', t => {
  const h = H.harness(t);
  let random = 0;
  t.mock.method(Math, 'random', () => random);
  h.move([2075, 6371]);
  h.fight.nextSpecial = 'smoke'; h.fight.beginSpecial(); h.step(22);
  assert.ok(h.fight.hazards.blockers.has('2075,6371'));
  h.move([2088, 6378]);
  h.fight.nextSpecial = 'smoke'; h.fight.beginSpecial(); h.step(13);
  h.move([2074, 6371]); random = 0.999; h.step(3);
  assert.equal(h.p.getHitpoints(), 99);
  assert.equal(h.fight.perfect, true);
  assert.ok(h.fight.hazards.blockers.has('2075,6371'), 'old smoke rocks still block movement');
});

test('the 18 recorded smoke blasts, replayed: the same tiles get the graphic and the same players are hurt', t => {
  const { blasts } = require('./fixtures/leviathan-smoke-blasts.json');
  for (const { recording, tick, player, hit, rubble, reached } of blasts) {
    const h = H.harness(t), drawn = new Set(), name = `${recording} ${tick}`;
    t.mock.method(h.fight.hazards, 'smokeBoulder', () => {});
    for (const [x, y] of rubble) h.fight.hazards.place([2081 + x, 6372 + y]);
    h.move([2081 + player[0], 6372 + player[1]]);
    h.fight.nextSpecial = 'smoke'; h.fight.beginSpecial();
    h.step(15);
    const before = h.p.getHitpoints(), graphic = h.fight.hazards.graphic;
    t.mock.method(h.fight.hazards, 'graphic', function ([x, y], which, ...rest) { if (/^explosion\d/.test(which)) drawn.add(`${x - 2081},${y - 6372}`); return graphic.call(this, [x, y], which, ...rest); });
    h.step();
    assert.equal(h.p.getHitpoints() < before, hit, `${name}: the player`);
    const live = new Set();
    reached.forEach((row, down) => [...row].forEach((mark, across) => { if (mark === 'x') live.add(`${across - 9},${9 - down}`); }));
    assert.deepEqual([...drawn].sort(), [...live].sort(), name);
  }
});

for (const [roll, damage] of [[0, 51], [0.999, 60]]) test(`an uncovered smoke blast deals ${damage} at ${roll ? 'the highest' : 'the lowest'} roll: 51 to 60 in 11 of 11 recorded hits`, t => {
  const h = H.harness(t);
  t.mock.method(h.fight.hazards, 'smokeBoulder', () => {});
  h.move([2074, 6379]);
  h.fight.nextSpecial = 'smoke'; h.fight.beginSpecial();
  h.step(15);
  const before = h.p.getHitpoints();
  t.mock.method(Math, 'random', () => roll);
  h.step(1);
  assert.equal(before - h.p.getHitpoints(), damage);
});

test('uncovered smoke applies damage and is not cancelled by entering enrage', t => {
  const h = H.harness(t);
  let random = 0;
  t.mock.method(Math, 'random', () => random);
  h.fight.nextSpecial = 'smoke'; h.fight.beginSpecial();
  h.move([2074, 6379]);
  h.fight.boss.setHitpoints(180);
  h.step();
  assert.equal(h.fight.enraged, true);
  assert.equal(h.fight.special, 'smoke');
  h.step(12);                      // to +13, the last throw
  h.move([2074, 6371]);            // a tile no boulder of this wave was aimed at
  random = 0.999;
  h.step(3);                       // the blast at +16, with no rock on the line
  // 60 from the blast, after the enrage roar's own 4 a tick after it.
  assert.equal(h.p.getHitpoints(), 35);
  assert.equal(h.fight.perfect, false);
  h.step(6);
  assert.equal(h.fight.special, null);
});

for (const awakened of [false, true]) test(`${awakened ? 'awakened' : 'normal'} smoke plays the recorded stages: roar, 10288, ten boulders, explosion_start then 10287 at the blast, recovery at +22`, t => {
  const h = H.harness(t, awakened), throws = [], charges = [], blasts = [], sounds = [];
  t.mock.method(Math, 'random', () => 0);
  const sender = new Proxy({}, { get: (_, name) => name === 'sendProjectile' ? (...args) => {
    if (args[4] === 2472) throws.push(h.fight.tick);
  } : name === 'sendSoundEffect' ? (id) => sounds.push([h.fight.tick, id]) : () => sender });
  h.p.getPacketSender = () => sender;
  const show = h.fight.boss.performGraphic.bind(h.fight.boss);
  t.mock.method(h.fight.boss, 'performGraphic', graphic => {
    if (graphic.getId() === 2494) charges.push(h.fight.tick);
    if (graphic.getId() === 2505) blasts.push(h.fight.tick);
    return show(graphic);
  });
  t.mock.method(h.core.World, 'forEachNetworkPlayer', callback => callback(h.p));
  h.fight.tier = 1;
  h.move([2074, 6379]);
  h.fight.nextSpecial = 'smoke'; h.fight.beginSpecial();
  assert.equal(h.fight.boss.getAnimation().getId(), 10282, 'the wound hit roars');
  assert.ok(sounds.some(([tick, id]) => tick === 0 && id === 7043), 'with 7043');
  h.step(3);
  assert.equal(h.fight.boss.getAnimation().getId(), 10288);
  assert.deepEqual(throws, []);
  h.step(10);
  assert.deepEqual(throws, [4,5,6,7,8,9,10,11,12,13]);
  assert.equal(h.fight.boss.getAnimation().getId(), 10290, 'explosion_start at +13');
  assert.deepEqual(charges, [13], 'with its boss graphic 2494');
  assert.ok(sounds.some(([tick, id]) => tick === 13 && id === 7044), 'and 7044');
  assert.deepEqual(blasts, []);
  h.step(3);
  assert.deepEqual(blasts, [16], 'the blast graph at +16');
  assert.equal(h.fight.boss.getAnimation().getId(), 10287);
  assert.ok(sounds.some(([tick, id]) => tick === 16 && id === 7045));
  h.step(5);
  assert.equal(h.fight.special, 'smoke');
  h.step();
  assert.equal(h.fight.special, null, 'recovery at +22');
});

test('a smoke landing sends rubble, blocking invisible, impact and sounds, then rubble, and crumbles once', t => {
  const h = H.harness(t), packets = [];
  h.fight.nextAttack = Infinity;
  h.move([2075, 6371]);
  const sender = new Proxy({}, { get: (_, name) => {
    if (name === 'sendObject') return object => { packets.push(['loc', h.fight.tick, object.getId(), object.getType(), object.getFace()]); return sender; };
    if (name === 'sendObjectRemoval') return object => { packets.push(['del', h.fight.tick, object.getId(), object.getType(), object.getFace()]); return sender; };
    if (name === 'sendGraphic') return (graphic, at) => { packets.push(['gfx', h.fight.tick, graphic.getId(), ...h.session.sourceTile(at).slice(0, 2)]); return sender; };
    if (name === 'sendAreaSound') return (id, x, y, z, loops, delay, radius) => { packets.push(['areaSound', h.fight.tick, id]); return sender; };
    if (name === 'sendSoundEffect') return id => { packets.push(['sound', h.fight.tick, id]); return sender; };
    return () => sender;
  } });
  h.p.getPacketSender = () => sender;
  t.mock.method(h.core.World, 'forEachNetworkPlayer', callback => callback(h.p));
  t.mock.method(h.session.area, 'getPlayers', () => [h.p]);
  h.fight.hazards.smokeBoulder([2075, 6371]);
  h.step(2);
  const at = h.session.tile([2075, 6371, 0]);
  const clip = h.area.getClip(at);
  const landing = packets.filter(([, tick]) => tick === 2);
  assert.deepEqual(landing.map(([kind, , id]) => [kind, id]), [
    ['loc', h.Common.ids.locs.debris],
    ['loc', h.Common.ids.locs.smokeBlocker],
    ['gfx', h.Common.ids.gfx.smokeBoulderImpact],
    ['areaSound', h.Common.data.sounds.rockLandRumble],
    ['areaSound', h.Common.data.sounds.rockLand],
    ['sound', h.Common.data.sounds.rubbleImpact],
    ['loc', h.Common.ids.locs.debris],
  ]);
  assert.equal(packets.some(([kind]) => kind === 'del'), false, 'replacement sends no loc_del');
  assert.ok(landing.filter(([kind]) => kind === 'loc').every(([, , , type, face]) => type === 10 && face === 0));
  const objects = h.core.ObjectManager.objectsAt(at).filter(o => o.getPrivateArea() === h.session.area && o.getType() === 10);
  assert.deepEqual(objects.map(o => o.getId()), [h.Common.ids.locs.debris], 'one final object occupies the client slot');
  assert.equal(h.core.MapObjects.getPrivateArea(h.p, h.Common.ids.locs.smokeBlocker, at), null, 'the transient blocker never becomes a server object');
  assert.equal(h.area.getClip(at), clip, 'the packet sequence never mutates the registered clipping');
  assert.ok(h.area.getClip(at) & h.core.RegionManager.BLOCKED_TILE, 'the landing remains blocking');
  packets.length = 0;
  h.fight.hazards.crumble();
  assert.equal(packets.filter(([kind, , id]) => kind === 'loc' && id === h.Common.ids.locs.rubbleCleared).length, 1);
  assert.equal(h.core.ObjectManager.objectsAt(at).filter(o => o.getPrivateArea() === h.session.area && o.getType() === 10)[0]?.getId(), h.Common.ids.locs.rubbleCleared);
});

test('smoke sends a native rock to the snapshotted tile and its stay impact lands two ticks later', t => {
  const h = H.harness(t), projectiles = [], graphics = [];
  t.mock.method(Math, 'random', () => 0);
  t.mock.method(h.core.World, 'forEachNetworkPlayer', callback => callback(h.p));
  const sender = new Proxy({}, { get: (_, name) => name === 'sendProjectile' ? (...args) => projectiles.push(args)
    : name === 'sendGraphic' ? (graphic, at) => graphics.push([h.fight.tick, graphic.getId(), h.session.sourceTile(at).slice(0, 2)]) : () => sender });
  h.p.getPacketSender = () => sender;
  h.move([2075, 6371]);
  h.fight.nextSpecial = 'smoke'; h.fight.beginSpecial(); h.step(4);
  assert.deepEqual(projectiles.length, 1);
  // projanim_brain_01 wire 0 -> 60 cycles, angle 40, progress 80, heights 600/100 (rsprox 243).
  assert.deepEqual([projectiles[0][4], projectiles[0][3], projectiles[0][8], projectiles[0][5] * 4, projectiles[0][6] * 4], [2472, 60, 0, 600, 100]);
  assert.deepEqual(h.session.sourceTile(projectiles[0][1]), [2075,6371,0]);
  h.move([2074, 6379]); h.step();
  assert.equal(graphics.some(([, id]) => id === 2473), false);
  h.step();
  assert.ok(graphics.some(([tick, id, at]) => tick === 6 && id === 2473 && at.join(',') === '2075,6371'));
  assert.ok(h.fight.hazards.blockers.has('2075,6371'));
  assert.equal(graphics.some(([, id]) => id === 2506 || id === 2505), false, 'smoke rocks are neither cyan orbs nor orange smoke columns');
});

for (const awakened of [false, true]) test(`${awakened ? 'awakened' : 'normal'} lightning: spin facing, one grid step per pulse, 2*Chebyshev ground delays, spoke orb bursts and facing back at +43 (rsprox 243)`, t => {
  const h = H.harness(t, awakened), data = require('../plugins/bosses/data/leviathan.json'), M = require('../plugins/bosses/leviathan/Model.Leviathan');
  const graphics = [], loop = [], like = [], facings = [], forced = [];
  t.mock.method(Math, 'random', () => 0.999);
  t.mock.method(h.Common, 'biteCheck', () => false);
  t.mock.method(h.core.World, 'forEachNetworkPlayer', callback => callback(h.p));
  const sender = new Proxy({}, { get: (_, name) =>
    name === 'sendGraphic' ? (graphic, at) => graphics.push([h.fight.tick, graphic.getId(), h.session.sourceTile(at).slice(0, 2), graphic.getDelay()])
    : name === 'sendProjectile' ? (...args) => { if (args[4] === 2506) like.push([h.fight.tick, args]); }
    : () => sender });
  h.p.getPacketSender = () => sender;
  const animate = h.fight.boss.performAnimation.bind(h.fight.boss);
  t.mock.method(h.fight.boss, 'performAnimation', animation => { loop.push([h.fight.tick, animation.getId(), animation.getDelay()]); return animate(animation); });
  const face = h.fight.boss.faceTile.bind(h.fight.boss);
  t.mock.method(h.fight.boss, 'faceTile', location => { facings.push([h.fight.tick, location.getX(), location.getY()]); return face(location); });
  const force = h.fight.boss.forceMobileInteraction.bind(h.fight.boss);
  t.mock.method(h.fight.boss, 'forceMobileInteraction', mobile => { forced.push([h.fight.tick, mobile === h.p]); return force(mobile); });
  const { ring, ringAnchor: anchor, cones, orbTargets } = data.lightning, centre = data.arena.centre;
  const bearing = tile => (Math.atan2(tile[0] - centre[0], tile[1] - centre[1]) * 180 / Math.PI + 360) % 360;
  const key = tile => tile.join(',');
  const coneKey = tick => {
    const lit = graphics.filter(([at, id]) => at === tick && id === 2503).map(([, , tile]) => key(tile)).sort().join('|');
    return Object.keys(cones).find(k => cones[k].map(key).sort().join('|') === lit);
  };
  const groundIndex = tick => ring.findIndex(r => key(r) === coneKey(tick));
  const faceSource = ([, x, y]) => h.session.sourceTile(new h.core.Location(x, y, 0)).slice(0, 2);
  const facingAt = tick => {
    const found = facings.find(([at]) => at === tick);
    if (!found) return -1;
    const source = faceSource(found);
    return ring.findIndex(([dx, dy]) => anchor[0] + dx === source[0] && anchor[1] + dy === source[1]);
  };
  const startTiles = { 7: [2087, 6374], 8: [2087, 6374] };
  h.fight.nextAttack = Infinity;
  h.fight.tier = 1;
  h.fight.nextSpecial = 'lightning';
  h.move([2087, 6374]);
  h.fight.beginSpecial(); // wound tick 0
  h.step(3);
  assert.deepEqual(loop.filter(([, id]) => id === 10285), [[3, 10285, 30]], '360_start at +3 with delay 30');
  const spinTile = h.session.tile([2087, 6374]);
  assert.deepEqual(facings, [[3, spinTile.getX(), spinTile.getY()]], 'the spin faces the player tile in the area instance coordinate space');
  assert.equal(h.fight.boss.getInteractingMobile(), null, 'persistent player interaction cannot override tile facing');
  assert.equal(h.fight.boss.hasFlag('combat:keep-facing'), true, 'auto-retaliation cannot restore player facing during the special');
  assert.deepEqual(faceSource(facings[0]), [2087, 6374], 'which is source tile 2087,6374');
  h.step(4); // tick 7, first pulse
  assert.equal(groundIndex(7), M.beamFirstIndex(bearing([2087, 6374])), 'first beam just behind the spin bearing');
  assert.equal(coneKey(7), '16,16');
  assert.equal(h.p.getHitpoints(), 99, 'the first beam starts behind the player');
  h.step(); // tick 8, second pulse: the ground is the previous facing
  assert.equal(groundIndex(8), 3);
  assert.equal(coneKey(8), '16,8');
  assert.ok(h.p.getHitpoints() < 99, 'the beam hurts 17 to 22 on the pulse tick it catches the player');
  assert.equal(h.fight.perfect, false);
  t.mock.method(h.Common, 'damage', () => {}); // keep the player alive to watch the remaining pulses
  let current = [2087, 6374];
  const path = [[2076, 6372], [2072, 6380], [2080, 6382], [2090, 6372], [2078, 6364]];
  for (let tick = 9; tick <= 41; tick++) {
    if ((tick - 9) % 5 === 0) { current = path[((tick - 9) / 5) % path.length]; h.move(current); }
    h.step();
    startTiles[tick] = current.slice();
  }
  assert.equal(loop.filter(([, id]) => id === 10286).length, 35, 'thirty-five pulses, +7 to +41');
  for (let tick = 7; tick <= 41; tick++) {
    const g = groundIndex(tick), f = facingAt(tick);
    assert.ok(g >= 0, `a recorded cone at ${tick}`);
    assert.equal(f, M.turnBeam(g, M.beamNearestIndex(bearing(startTiles[tick]))), `turn at ${tick}`);
    if (tick < 41) assert.equal(groundIndex(tick + 1), f, `ground at ${tick + 1} is ${tick}'s facing`);
  }
  const ground = graphics.filter(([, id]) => id === 2503);
  for (const [, , tile, delay] of ground)
    assert.equal(delay, 2 * Math.max(Math.abs(tile[0] - centre[0]), Math.abs(tile[1] - centre[1])), `delay ${tile}`);
  assert.ok(new Set(Array.from({ length: 35 }, (_, n) => facingAt(7 + n))).size > 3, 'the beam turns across directions');
  assert.ok(facings.every(([, x, y]) => Math.abs(x - spinTile.getX()) <= 32 && Math.abs(y - spinTile.getY()) <= 32),
    'face coords are in the area instance space near the boss, not raw source coords');
  const wave = [...new Set(like.map(([tick]) => tick))];
  const spokes = [];
  for (let tick = 7; tick <= 41; tick++) if (groundIndex(tick) % 4 === 0) spokes.push(tick);
  assert.deepEqual(wave, spokes, 'an orb burst on every spoke direction, and only there');
  assert.ok(wave.length > 0);
  for (const tick of wave) {
    const n = like.filter(([at]) => at === tick).length;
    assert.ok(n >= 1 && n <= 14, `a burst of 1 to 14 orbs on ${tick}`);
  }
  for (const [, args] of like) {
    assert.equal(args[5] * 4, 800, 'wire startheight 800');
    assert.equal(args[6] * 4, 0, 'wire endheight 0');
    assert.equal(args[9], 3); assert.equal(args[10], 200);
    assert.ok([[20,120],[40,150],[60,180]].some(([s,e]) => s === args[8] && e === args[3]));
  }
  const strikes = graphics.filter(([, id]) => id === 2504);
  assert.ok(strikes.length >= 1, 'orbs land with 2504');
  assert.ok(orbTargets.length === 28);
  h.step(1); // tick 42
  assert.equal(h.fight.boss.getAnimation().getId(), 10287, '360_end at +42');
  h.step(1); // tick 43
  assert.ok(forced.some(([at, self]) => at === 43 && self), 'facing returns to the player as a forced entity face at +43');
  assert.equal(h.fight.boss.hasFlag('combat:keep-facing'), false, 'the tile-facing hold ends with the special');
  h.step(3); // tick 46
  assert.equal(h.fight.special, null, 'recovery at +46');
  h.step(2); // tick 48
  assert.equal(loop.find(([at, id]) => at === 48 && id === 10278)?.[1], 10278, 'next orb at +48');
});

test('a stun ending during lightning cannot restore player facing over the beam tile', t => {
  const h = H.harness(t);
  h.fight.nextAttack = Infinity;
  h.fight.nextSpecial = 'lightning';
  h.fight.beginSpecial();
  h.fight.stunnedUntil = h.fight.tick + 1;
  h.step(3);
  assert.equal(h.fight.special, 'lightning');
  assert.equal(h.fight.boss.getInteractingMobile(), null);
  assert.equal(h.fight.boss.hasFlag('combat:keep-facing'), true);
  assert.ok(h.fight.boss.getFaceTile(), 'the beam tile facing remains active');
  h.fight.boss.getCombat().faceTarget(h.p, true);
  assert.equal(h.fight.boss.getInteractingMobile(), null, 'a real hit cannot restore entity facing');
  h.fight.endStunPose();
  assert.equal(h.fight.boss.hasFlag('combat:keep-facing'), true, 'stun cleanup does not release Lightning ownership');
  h.fight.boss.getCombat().faceTarget(h.p, true);
  assert.equal(h.fight.boss.getInteractingMobile(), null);
});

test('awakened smoke shares the normal staging and reaches its awakened 75 smoke maximum', t => {
  const h = H.harness(t, true), animations = [];
  let random = 0;
  t.mock.method(Math, 'random', () => random);
  const animate = h.fight.boss.performAnimation.bind(h.fight.boss);
  t.mock.method(h.fight.boss, 'performAnimation', animation => { animations.push([h.fight.tick, animation.getId()]); return animate(animation); });
  h.fight.nextAttack = Infinity;
  h.fight.nextSpecial = 'smoke';
  h.fight.beginSpecial();
  h.move([2074, 6379]);
  h.step(13);
  assert.equal(h.fight.boss.getAnimation().getId(), 10290, 'explosion_start at +13');
  h.move([2074, 6371]);
  random = 0.999;
  h.step(3);
  assert.equal(h.p.getHitpoints(), 24, 'the blast rolls its awakened 75 maximum, not the normal 60');
  assert.equal(h.fight.perfect, false);
  assert.ok(animations.some(([tick, id]) => tick === 3 && id === 10288) && animations.some(([tick, id]) => tick === 16 && id === 10287));
});

test('the lightning orb targets are the recorded rim tiles, and a direct orb impact deals a fixed 10', t => {
  const h = H.harness(t), data = require('../plugins/bosses/data/leviathan.json');
  assert.equal(data.lightning.orbTargets.length, 28);
  // Every target is four to seven tiles from the centre on the walkable rim (rsprox 243).
  for (const [x, y] of data.lightning.orbTargets) assert.ok(Math.max(Math.abs(x - 2081), Math.abs(y - 6372)) >= 6);
  h.fight.nextAttack = Infinity;
  const target = data.lightning.orbTargets[0];
  h.move(target);
  t.mock.method(h.Common, 'pick', list => list === data.lightning.orbTargets ? target : list[0]);
  t.mock.method(h.Common, 'weightedPick', () => 0);
  h.fight.hazards.lightningOrbs();
  h.step(6);
  assert.equal(h.p.getHitpoints(), 89, 'a direct recorded orb impact deals 10, independent of the roll');
});

for (const [roll, damage] of [[0, 18], [0.999, 22]]) test(`the beam deals ${damage} at ${roll ? 'the highest' : 'the lowest'} roll: 18 to 22 in 27 of 27 recorded hits`, t => {
  const h = H.harness(t);
  h.fight.nextAttack = Infinity;
  h.fight.nextSpecial = 'lightning';
  h.fight.beginSpecial();
  h.move([2087, 6374]);
  t.mock.method(Math, 'random', () => roll);
  h.step(8);
  assert.equal(99 - h.p.getHitpoints(), damage, 'one pulse, not the orb\'s fixed 10');
});

test('the documented low-health lightning launches a tick earlier than its normal-health counterpart', t => {
  const h = H.harness(t, false, 25), strikes = [];
  t.mock.method(Math, 'random', () => 0);
  const sender = new Proxy({}, { get: (_, name) => name === 'sendGraphic' ? (graphic) => {
    if (graphic.getId() === 2503) strikes.push(h.fight.tick);
  } : () => sender });
  h.p.getPacketSender = () => sender;
  h.fight.nextSpecial = 'lightning'; h.fight.beginSpecial();
  h.step(5);
  assert.deepEqual([...new Set(strikes)], []);
  h.step();
  assert.deepEqual([...new Set(strikes)], [6]);
});

test('normal specials reduce all incoming damage by one third; magic rear boost preserves accuracy rules', t => {
  const h = H.harness(t);
  const normal = h.hit(45);
  h.fight.special = 'lightning';
  h.dispatch('onNpcHitModify', { npc: h.fight.boss, hit: normal });
  assert.equal(normal.getTotalDamage(), 30);
  h.fight.special = null;
  h.fight.stun(); h.move([2090, 6371]);
  const magic = h.hit(40, h.core.CombatType.MAGIC);
  h.dispatch('onNpcHitModify', { npc: h.fight.boss, hit: magic });
  assert.equal(magic.getTotalDamage(), 80);
  const roll = { attacker: h.p, target: h.fight.boss, combatType: h.core.CombatType.MAGIC, forceAccurate: false };
  h.dispatch('onCombatHitRoll', roll);
  assert.equal(roll.forceAccurate, false);
});
