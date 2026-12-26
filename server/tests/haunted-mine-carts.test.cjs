// From server/: node --test tests/haunted-mine-carts.test.cjs (after yarn build).
// The Abandoned Mine's level carts: rsprox 3062, 3063, 1846 (Leagues V) and the rev 243 Haunted Mine run.
const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const path = require('node:path');
require('../dist/Server').Server.installProductionPathResolver();

before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(path.resolve(__dirname, '..'));
  const { RegionManager } = require('../dist/game/collision/RegionManager');
  RegionManager.init();
  for (const [x, y] of [[2697, 4498], [2727, 4500], [2739, 4530], [2715, 4520]]) RegionManager.loadMapFiles(x, y);
});

let nextIndex = 3400;
function fixture(t, { random = 0 } = {}) {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const real = PluginManager.getCoreApi();
  const { ROUTES } = require('../plugins/quests/hauntedmine/Carts.HauntedMine');
  const tasks = [], npcs = [], sounds = [], damage = [];
  let cycle = 500, area = null;
  t.mock.method(real.World, 'getProcessCycle', () => cycle);
  t.mock.method(real.World, 'getNpcs', () => npcs);
  t.mock.method(Math, 'random', () => random);
  const core = { ...real, TaskManager: { submit(task) { task.setRunning(true); tasks.push(task); } } };
  const cartNpcs = {};
  for (const route of ROUTES) {
    const npc = core.NPC.create(core.CacheDefinitions.getNpcId(route.npc), new core.Location(route.home[0], route.home[1], 0));
    npc.setIndex(nextIndex++); npc.setRegistered(true);
    npcs.push(npc); cartNpcs[route.npc] = npc;
  }
  const carts = require('../plugins/quests/hauntedmine/Carts.HauntedMine').createMineCarts({
    core, registerArea(registered) { area = registered; },
  });
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  function player(x, y) {
    const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
    const p = new Player(new PlayerSession(channel));
    p.setIndex(nextIndex++); p.setUsername('cart' + p.getIndex()); p.setRegistered(true);
    p.setLocation(new core.Location(x, y, 0)); p.setNeedsPlacement(false);
    p.setAttribute('bot-skip-persistence', true);
    p.getSkillManager().setCurrentLevels(core.Skill.HITPOINTS, 99).setMaxLevel(core.Skill.HITPOINTS, 99);
    t.mock.method(p.getCombat().getHitQueue(), 'addPendingDamage', hits => damage.push(...hits.map(hit => ({ player: p, cycle, damage: hit.getDamage() }))));
    t.mock.method(p.getPacketSender(), 'sendSoundEffect', id => sounds.push({ player: p, cycle, id }));
    return p;
  }
  /** One world cycle: every player's area turn, then the task manager's pass that opens the next. */
  function tick(...players) {
    cycle++;
    for (const p of players) area.process(p);
    for (const task of tasks.splice(0)) if (task.isRunning() && task.tick()) tasks.push(task);
  }
  t.after(() => { for (const npc of npcs) npc.setRegistered(false); });
  return { core, carts, area: () => area, cartNpcs, player, tick, damage, sounds, cycle: () => cycle };
}
const y = npc => npc.getLocation().getY(), x = npc => npc.getLocation().getX();

test('each cart patrols its recorded run a tile a tick and stands at each end', t => {
  const f = fixture(t), watcher = f.player(2700, 4490);
  const seen = { hauntedmine_cart1: [], hauntedmine_cart2: [], hauntedmine_cart3: [], hauntedmine_cart4: [] };
  for (let n = 0; n < 40; n++) {
    f.tick(watcher);
    for (const name of Object.keys(seen)) seen[name].push(name === 'hauntedmine_cart2' ? x(f.cartNpcs[name]) : y(f.cartNpcs[name]));
  }
  // Cart 1: 2727,4509 to 4491 in 18 ticks, 2 ticks still, back; a 40-tick round (rev 243 run).
  assert.deepEqual(seen.hauntedmine_cart1.slice(0, 22), [4508, 4507, 4506, 4505, 4504, 4503, 4502, 4501, 4500, 4499, 4498, 4497,
    4496, 4495, 4494, 4493, 4492, 4491, 4491, 4491, 4492, 4493]);
  assert.equal(seen.hauntedmine_cart1[37], 4509);
  assert.equal(seen.hauntedmine_cart1[39], 4509, 'still at home on the 40th tick');
  // Cart 2: 2697-2711 on y 4498.
  assert.deepEqual(seen.hauntedmine_cart2.slice(12, 18), [2710, 2711, 2711, 2711, 2710, 2709]);
  // Cart 3: 2715, 4516-4530.
  assert.deepEqual(seen.hauntedmine_cart3.slice(12, 18), [4529, 4530, 4530, 4530, 4529, 4528]);
  // Cart 4: 2739, 4528-4531, a tick longer at its home end (rsprox 3062).
  assert.deepEqual(seen.hauntedmine_cart4.slice(0, 14), [4529, 4530, 4531, 4531, 4531, 4530, 4529, 4528, 4528, 4528, 4528, 4529, 4530, 4531]);
  for (const npc of Object.values(f.cartNpcs)) assert.equal(npc.isTeleportingWithoutJump(), true, 'walked on clients, not snapped');
});

test('the carts step once a world cycle however many players are on the level', t => {
  const f = fixture(t), a = f.player(2700, 4490), b = f.player(2701, 4490);
  f.tick(a, b); f.tick(a, b); f.tick(b, a);
  assert.equal(y(f.cartNpcs.hauntedmine_cart1), 4506);
});

test('a cart rolling onto a player shoves them down its route and one tile past its end', t => {
  const f = fixture(t), p = f.player(2727, 4500), rows = [];
  const stumble = f.core.CacheDefinitions.getSeqId('human_stumble_back_continuous');
  for (let n = 0; n < 21; n++) {
    f.tick(p);
    const slide = p.getForceMovement();
    rows.push([y(f.cartNpcs.hauntedmine_cart1), y(p), slide ? [slide.getSpeed(), slide.getReverseSpeed(), slide.getDirection()] : null]);
  }
  assert.deepEqual(rows.slice(7, 10).map(r => r.slice(0, 2)), [[4501, 4500], [4500, 4499], [4499, 4498]], 'shoved on the tick the cart reaches their tile');
  assert.deepEqual(rows[8][2], [25, 45, 0], 'exact move cycles 25 to 45, facing north: back at the cart (ticks 714-731)');
  assert.equal(p.getAnimation().getId(), stumble);
  assert.equal(p.getMovementQueue().getMobility().canMove(), false, 'held while the cart keeps coming');
  assert.deepEqual(rows[17].slice(0, 2), [4491, 4490], 'one tile past the cart\'s last tile');
  assert.deepEqual(rows[20].slice(0, 2), [4492, 4490], 'left behind when the cart turns back');
  assert.equal(p.getForceMovement(), null);
  p.setNeedsPlacement(false);
  assert.equal(p.getMovementQueue().getMobility().canMove(), true, 'free once the cart has stopped');
});

test('a head-on meeting is a shove too, and a cart beside the player is not', t => {
  const f = fixture(t), p = f.player(2727, 4500), beside = f.player(2726, 4500);
  for (let n = 0; n < 7; n++) f.tick(p, beside);
  // The player steps north onto the tile the cart rolls onto this tick (tick 988 of the run).
  p.setLocation(new f.core.Location(2727, 4501, 0));
  f.tick(p, beside);
  assert.equal(y(f.cartNpcs.hauntedmine_cart1), 4501);
  assert.equal(y(p), 4500, 'pushed back south');
  for (let n = 0; n < 4; n++) f.tick(p, beside);
  assert.deepEqual([x(beside), y(beside)], [2726, 4500], 'a player off the track is never moved');
  assert.ok(!beside.getForceMovement());
});

test('shoves hit for 0 to 2 only some of the time, with cart_hit on the hits', t => {
  const hit = fixture(t, { random: 0.5 }), p = hit.player(2727, 4500);
  for (let n = 0; n < 12; n++) hit.tick(p);
  assert.equal(hit.damage.length, 4, 'a roll under the hit chance hits on each shove');
  assert.ok(hit.damage.every(row => row.damage === 1), 'Math.random 0.5 of 0-2');
  assert.equal(hit.sounds.filter(row => row.id === 1603).length, 4);
  t.mock.restoreAll();
  const miss = fixture(t, { random: 0.9 }), q = miss.player(2727, 4500);
  for (let n = 0; n < 12; n++) miss.tick(q);
  assert.equal(q.getLocation().getY(), 4496, 'still shoved');
  assert.equal(miss.damage.length, 0);
  assert.equal(miss.sounds.length, 0);
});

test('five in six: a roll just below the threshold hits and one at it misses', t => {
  for (const [random, hits] of [[5 / 6 - Number.EPSILON, 1], [5 / 6, 0]]) {
    const f = fixture(t, { random }), p = f.player(2727, 4500);
    for (let n = 0; n < 9; n++) f.tick(p);
    assert.equal(y(p), 4499);
    assert.equal(f.damage.length, hits);
    t.mock.restoreAll();
  }
});

test('a player taken off the track, dead or gone from the level is let go', t => {
  const f = fixture(t), p = f.player(2727, 4500);
  for (let n = 0; n < 9; n++) f.tick(p);
  assert.notEqual(p.getForceMovement(), null);
  f.area().postLeave(p, false);
  assert.equal(p.getForceMovement(), null, 'leaving the level (a teleport, the ladder) releases the hold');

  const g = fixture(t), dying = g.player(2727, 4500);
  for (let n = 0; n < 9; n++) g.tick(dying);
  dying.getSkillManager().setCurrentLevel(g.core.Skill.HITPOINTS, 0, false);
  const at = dying.getLocation().clone();
  g.tick(dying);
  assert.ok(dying.getLocation().equals(at), 'a dying player is not shoved');
  assert.equal(dying.getForceMovement(), null);
});

// The chamber's carts are recorded doing it (rsprox.com 8904ca58 t5984); this level's would.
test('a blocked tile ahead stops no shove', t => {
  const f = fixture(t), p = f.player(2727, 4500);
  t.mock.method(f.core.RegionManager, 'blocked', at => at.getY() === 4498);
  for (let n = 0; n < 12; n++) f.tick(p);
  assert.ok(y(p) < 4498, `${y(p)}`);
});
