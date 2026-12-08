// From server/: node --test tests/tzhaar-fight-cave-attacks.test.cjs (after yarn build).
//
// The Fight Cave monsters' attacks against an RSProx recording of a full live run (rev 243): the Tok-Xil's and Ket-Zek's
// missiles and when they hit, the Yt-MejKot's heals, and TzTok-Jad's tells and hits. A second live run (rev 243) for the
// Yt-MejKot healing others, and the Wiki for when Jad's protection prayer is read.
//
// Real: the monsters' combat methods, NPCs from the cache, the task loop. Seams: projectiles and pending hits are
// recorded instead of sent; Jad's style roll is fixed; the target is a cave NPC standing in for the player.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const core = PluginManager.getCoreApi();

const methods = new Map();
const N = () => core.NpcIdentifiers;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  const api = new Proxy({
    core,
    registerNpcCombatMethodProvider: (ids, Method) => [].concat(ids).forEach((id) => methods.set(id, Method)),
  }, { get: (target, key) => target[key] ?? (() => {}) });
  require('../plugins/minigames/tzhaar/Monsters.TzhaarFightCaves')(api);
});

const loc = (x, y) => new core.Location(x, y, 0);

function npcAt(id, x, y) {
  const npc = core.NPC.create(id, loc(x, y));
  npc.isRegistered = () => true;
  return npc;
}

/** Records the projectiles the methods build: [id, start, end, startHeight, endHeight, progress]. */
function recordProjectiles(t) {
  const shots = [];
  t.mock.method(core.Projectile, 'createProjectile', (source, victim, id, delay, end, startHeight, endHeight) => {
    const shot = [id, delay, end, startHeight, endHeight, 64];
    shots.push(shot);
    const chain = { withProgress: (progress) => { shot[5] = progress; return chain; }, sendProjectile() {} };
    return chain;
  });
  return shots;
}

test('a Ket-Zek 6 tiles from its centre: delay 28, 8 a tile, height 128 to 31, progress 32, the hit 2 ticks on', (t) => {
  const shots = recordProjectiles(t);
  // Recorded at tick 1142: Ket-Zek on 2403,5071, the player on 2403,5079; the shot ends at 76, the hit at 1144.
  const ketZek = npcAt(N().KET_ZEK, 2403, 5071);
  const target = npcAt(N().TZ_KIH_3, 2403, 5079);
  const method = new (methods.get(N().KET_ZEK))();
  method.start(ketZek, target);
  assert.deepEqual(shots, [[445, 28, 76, 128, 31, 32]]);
  const [hit] = method.hits(ketZek, target);
  assert.equal(hit.getDelay(), 2);
  assert.equal(target.getGraphic().id, 446, 'its impact, sent with the shot');
  assert.equal(target.getGraphic().delay, 76, 'and timed to its end');
});

test('a Tok-Xil 13 tiles from its centre: delay 32, height 64 to 31, the hit 4 ticks on', (t) => {
  const shots = recordProjectiles(t);
  // Recorded at tick 188: Tok-Xil on 2378,5071, the player on 2392,5080; the shot ends at 136, the hit at 192.
  const tokXil = npcAt(N().TOK_XIL_4, 2378, 5071);
  const target = npcAt(N().TZ_KIH_3, 2392, 5080);
  const method = new (methods.get(N().TOK_XIL_4))();
  method.start(tokXil, target);
  assert.deepEqual(shots, [[443, 32, 136, 64, 31, 32]]);
  assert.equal(method.hits(tokXil, target)[0].getDelay(), 4);
});

test('a Yt-MejKot under half health heals itself 10, then attacks twice before it heals again', () => {
  const mejKot = npcAt(N().YT_MEJKOT, 2400, 5080);
  const target = npcAt(N().TZ_KIH_3, 2400, 5079);
  const method = new (methods.get(N().YT_MEJKOT))();
  const max = mejKot.getDefinition().getHitpoints();
  mejKot.setHitpoints(10);
  const turns = [];
  for (let i = 0; i < 5; i++) {
    const before = mejKot.getHitpoints();
    method.start(mejKot, target);
    const healed = method.hits(mejKot, target).length === 0;
    turns.push(healed ? `heal ${mejKot.getHitpoints() - before}` : 'attack');
  }
  assert.ok(10 + 20 < max / 2, 'control: still under half after two heals');
  assert.deepEqual(turns, ['heal 10', 'attack', 'attack', 'heal 10', 'attack']);
  assert.equal(mejKot.getGraphic().id, 444);
  assert.equal(mejKot.getGraphic().height, 256, 'the heal graphic at its recorded height');
});

test('one at full health never heals', () => {
  const mejKot = npcAt(N().YT_MEJKOT, 2400, 5080);
  const target = npcAt(N().TZ_KIH_3, 2400, 5079);
  const method = new (methods.get(N().YT_MEJKOT))();
  for (let i = 0; i < 3; i++) {
    method.start(mejKot, target);
    assert.equal(method.hits(mejKot, target).length, 1);
  }
});

/** A private cave with these NPCs in it, as the run's instance is. */
function inCave(...npcs) {
  const area = new (class extends core.PrivateArea {})([new core.Boundary(2368, 2431, 5056, 5119, 0)]);
  for (const npc of npcs) area.add(npc);
  return area;
}

// Recorded (third live run, ticks 1098 and 1102): a Tok-Xil under half health on 2385,5090. The Yt-MejKot attacked
// from 2389,5097 (5 tiles edge to edge, 7 from the Tok-Xil's own tile), then healed it from 2388,5096 (4 and 6).
test('a Yt-MejKot heals a monster whose own tile is up to 6 tiles from its edge, not 7', () => {
  for (const [x, y, reach, heals] of [[2389, 5097, 5, false], [2388, 5096, 4, true]]) {
    const mejKot = npcAt(N().YT_MEJKOT, x, y);
    const tokXil = npcAt(N().TOK_XIL_4, 2385, 5090);
    const player = npcAt(N().TZ_KIH_4, x, y + 4);
    inCave(mejKot, tokXil, player);
    assert.equal(mejKot.calculateDistance(tokXil), reach, 'control: edge to edge');
    tokXil.setHitpoints(17);
    const method = new (methods.get(N().YT_MEJKOT))();
    method.start(mejKot, player);
    assert.equal(tokXil.getHitpoints(), heals ? 27 : 17, `from ${x},${y}`);
    assert.equal(method.hits(mejKot, player).length, heals ? 0 : 1);
  }
});

// Recorded (third live run): itself and another monster under half health in reach, it healed the other at ticks 507
// and 649 and itself at 592 and 1026.
test('with itself and another monster under half health in reach, a Yt-MejKot heals one of them at random', (t) => {
  for (const [pick, healed] of [[0, 'itself'], [1, 'the Tz-Kih']]) {
    const mejKot = npcAt(N().YT_MEJKOT, 2400, 5080); // 2400-2403 x 5080-5083
    const tzKih = npcAt(N().TZ_KIH_3, 2400, 5089); // 6 tiles off
    const player = npcAt(N().TZ_KEK_3, 2398, 5080);
    inCave(mejKot, tzKih, player);
    mejKot.setHitpoints(30);
    tzKih.setHitpoints(4);
    const random = t.mock.method(core.Misc, 'getRandom', () => pick);
    new (methods.get(N().YT_MEJKOT))().start(mejKot, player);
    assert.deepEqual(random.mock.calls.map((call) => call.arguments), [[1]], 'one of two');
    assert.deepEqual([mejKot.getHitpoints(), tzKih.getHitpoints()], pick ? [30, 10] : [40, 4], healed);
    random.mock.restore();
  }
});

test('out of the player\'s reach it heals on its attack turn, which then waits 4 ticks', (t) => {
  let cycle = 100;
  t.mock.method(core.World, 'getProcessCycle', () => cycle);
  const Monsters = require('../plugins/minigames/tzhaar/Monsters.TzhaarFightCaves');
  const mejKot = npcAt(N().YT_MEJKOT, 2411, 5079);
  const tzKih = npcAt(N().TZ_KIH_3, 2405, 5079); // 6 tiles off
  const player = npcAt(N().TZ_KIH_4, 2400, 5070);
  inCave(mejKot, tzKih, player);
  tzKih.setHitpoints(2);
  mejKot.getCombat().setAttackDelay(1);
  Monsters.mejKotTurn(mejKot, player);
  assert.equal(tzKih.getHitpoints(), 2, 'not before its turn');
  cycle++;
  Monsters.mejKotTurn(mejKot, player);
  assert.equal(tzKih.getHitpoints(), 10, 'healed to its 10');
  assert.equal(mejKot.getCombat().getAttackDelay(), 4, 'its next attack 4 ticks on');
  tzKih.setHitpoints(2);
  cycle += 4;
  Monsters.mejKotTurn(mejKot, player);
  assert.equal(tzKih.getHitpoints(), 2, 'two attacks before the next heal');
  assert.equal(Monsters.isMejKot(mejKot), true);
  assert.equal(Monsters.isMejKot(tzKih), false);
});

/** Jad attacks once in `style`; returns the ticks of his tell's projectiles and graphic and of the hit being queued. */
function jadAttack(t, style) {
  const shots = recordProjectiles(t);
  const hits = [];
  t.mock.method(core.CombatFactory, 'addPendingHit', (hit) => hits.push(hit));
  t.mock.method(core.Misc, 'getRandom', () => (style === 'ranged' ? 0 : 1));
  // Recorded at tick 3060: Jad on 2403,5071, the player on 2406,5079 (6 tiles from his centre).
  const jad = npcAt(N().TZTOK_JAD, 2403, 5071);
  const target = npcAt(N().TZ_KIH_3, 2406, 5079);
  const method = new (methods.get(N().TZTOK_JAD))();
  method.start(jad, target);
  assert.deepEqual(method.hits(jad, target), [], 'the hit is held back');
  const seen = { shots: [], graphic: null, hit: null };
  for (let tick = 1; tick <= 6; tick++) {
    core.TaskManager.process();
    if (shots.length && !seen.shots.length) seen.shots = shots.map((shot) => [tick, ...shot]);
    if (seen.graphic == null && jad.getGraphic()) seen.graphic = [tick, jad.getGraphic().id, jad.getGraphic().height];
    if (seen.hit == null && hits.length) seen.hit = tick;
  }
  return { ...seen, jad, target, hits };
}

test("Jad's magic: three fireballs 3 ticks after his animation, the hit queued with them, landing 4 ticks after it", (t) => {
  const { shots, graphic, hit, hits, target } = jadAttack(t, 'magic');
  assert.deepEqual(shots, [[3, 448, 2, 50, 128, 31, 32], [3, 449, 6, 54, 128, 31, 32], [3, 450, 10, 60, 128, 31, 32]]);
  assert.deepEqual(graphic, [3, 447, 512]);
  assert.equal(target.getGraphic().id, 157, 'the firewave impact on the target');
  assert.equal(target.getGraphic().delay, 50, 'as the first fireball lands');
  assert.equal(hit, 3, 'queued as the fireballs show: the prayer up then is the one that counts');
  assert.equal(hits[0].getDelay(), 1, 'it lands a tick later, 4 after the animation');
  assert.equal(hits[0].getCombatType(), core.CombatType.MAGIC);
});

test("Jad's ranged: no projectile, the impact 3 ticks after his animation with the hit queued, landing 5 ticks after it", (t) => {
  const { shots, hit, hits, target } = jadAttack(t, 'ranged');
  assert.deepEqual(shots, []);
  assert.equal(target.getGraphic().id, 157);
  assert.equal(target.getGraphic().delay, 60);
  assert.equal(hit, 3, 'queued as the rock shows');
  assert.equal(hits[0].getDelay(), 2, 'it lands 5 ticks after the animation');
  assert.equal(hits[0].getCombatType(), core.CombatType.RANGED);
});

test("Jad's attack is dropped if he is removed before it lands (a run ended by logout)", (t) => {
  recordProjectiles(t);
  const hits = [];
  t.mock.method(core.CombatFactory, 'addPendingHit', (hit) => hits.push(hit));
  t.mock.method(core.Misc, 'getRandom', () => 0);
  const jad = npcAt(N().TZTOK_JAD, 2403, 5071);
  const target = npcAt(N().TZ_KIH_3, 2406, 5079);
  const method = new (methods.get(N().TZTOK_JAD))();
  method.start(jad, target);
  method.hits(jad, target);
  jad.isRegistered = () => false;
  for (let tick = 0; tick < 6; tick++) core.TaskManager.process();
  assert.deepEqual(hits, []);
});
