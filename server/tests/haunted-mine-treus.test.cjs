// Run after `yarn build`: node --test tests/haunted-mine-treus.test.cjs
//
// Treus Dayth's fight against the public recordings docs/haunted-mine-treus-dayth.md lists: the encounter with the real cache,
// collision, NPCs, Players and hit types, a tick at a time.
const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const path = require('node:path');
require('../dist/Server').Server.installProductionPathResolver();
const RECORDED = require('./data/haunted-mine-treus-fights.json').fights;

before(async () => {
  await require('../dist/game/cache/CachePipeline').CachePipeline.initialize(path.resolve(__dirname, '..'));
  const { RegionManager } = require('../dist/game/collision/RegionManager');
  RegionManager.init();
  RegionManager.loadMapFiles(2788, 4454);
});

const SPAWNS = require('../data/definitions/npc-spawns.json').filter(({ x, y, level }) => level === 0 && x >= 2778 && x <= 2798 && y >= 4443 && y <= 4463);
let treusIndex = 2400;
function treusFixture(t, { machinery = true, observeHits = true, pick } = {}) {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const real = PluginManager.getCoreApi();
  const tasks = [], npcs = [], removed = [], retired = [], hooks = {}, animations = [], sounds = [], graphics = [];
  let cycle = 100;
  t.mock.method(real.World, 'getProcessCycle', () => cycle);
  t.mock.method(real.World, 'getNpcs', () => npcs);
  const core = { ...real, TaskManager: { submit(task) { task.setRunning(true); tasks.push(task); } } };
  const actor = (id, x, y, owner = null) => {
    const n = core.NPC.create(id, new core.Location(x, y, 0));
    n.setIndex(treusIndex++); n.setRegistered(true); if(owner)n.setOwner(owner);
    const animate = n.performAnimation.bind(n);
    t.mock.method(n, 'performAnimation', animation => { animations.push({ npc: n, cycle, id: animation.getId() }); return animate(animation); });
    npcs.push(n); return n;
  };
  // The chamber's own spawns.
  if (machinery) for (const row of SPAWNS) {
    if ([core.NpcIdentifiers.LOADING_CRANE, core.CacheDefinitions.getNpcId('hauntedmine_boss_cart')].includes(row.id)) actor(row.id, row.x, row.y);
  }
  const api = {
    core,
    registerArea(area) { hooks.area = area; },
    registerNpcCombatMethodProvider(ids, Method) { hooks.controlledIds = ids; hooks.Method = Method; },
    onNpcHitModify(fn) { hooks.hit = fn; },
    onPlayerLogout(fn) { hooks.logout = fn; },
    onServerShutdown(fn) { hooks.shutdown = fn; },
    removeNpc(n) { n.setRegistered(false); removed.push(n); },
  };
  const encounter = require('../plugins/quests/hauntedmine/Encounter.HauntedMine').createTreusEncounter(api, {
    onRetire: player => retired.push(player), pick,
  });
  const {Player} = require('../dist/game/entity/impl/player/Player');
  const {PlayerSession} = require('../dist/net/PlayerSession');
  function player(x = 2798, y = 4453) {
    const channel={kind:'test',remoteAddress:'127.0.0.1',isOpen:()=>true,send:()=>true,close(){},onData(){},onError(){},onClose(){}};
    const p = new Player(new PlayerSession(channel));
    p.setIndex(treusIndex++); p.setUsername('treus'+p.getIndex()); p.setRegistered(true); p.setLocation(new core.Location(x,y,0)); p.setNeedsPlacement(false);
    p.setAttribute('bot-skip-persistence',true);
    p.getSkillManager().setCurrentLevels(core.Skill.HITPOINTS,99).setMaxLevel(core.Skill.HITPOINTS,99);
    return p;
  }
  const p = player(), boss = actor(core.NpcIdentifiers.TREUS_DAYTH,2788,4458,p);
  const damage = [], rolled = [], projectiles = [];
  function record(target) {
    t.mock.method(target.getCombat().getHitQueue(),'addPendingDamage',hits=>damage.push(...hits.map(hit=>({player:target,damage:hit.getDamage()}))));
    t.mock.method(target.getCombat().getHitQueue(),'addPendingHit',hit=>rolled.push({player:target,hit}));
  }
  if (observeHits) record(p);
  t.mock.method(p.getPacketSender(),'sendProjectile',(...args)=>projectiles.push(args));
  t.mock.method(p.getPacketSender(),'sendSoundEffect',(...args)=>sounds.push({ cycle, args }));
  t.mock.method(p.getPacketSender(),'sendGraphic',(...args)=>graphics.push({ cycle, args }));
  /** The next cycle's tasks and NPCs' turn: what lands on Treus lands before the player's own. */
  function next() { cycle++; }
  function tick(advance = 1, target = p) { cycle+=advance; if (!observeHits) target.getCombat().getHitQueue().process(cycle); hooks.area.process(target); }
  t.after(()=>{hooks.shutdown();for(const n of npcs)n.setRegistered(false);p.setRegistered(false);});
  return {core,api,encounter,hooks,tasks,npcs,removed,retired,actor,player,record,p,boss,damage,rolled,projectiles,animations,sounds,graphics,tick,next,cycle:()=>cycle};
}

/** The task manager's pass between two world cycles: delays are honoured, finished tasks dropped. */
function runTasks(f){for(const task of f.tasks.splice(0))if(task.isRunning()&&task.tick())f.tasks.push(task);}
const { PLACES } = require('../plugins/quests/hauntedmine/Encounter.HauntedMine');
const tileOf = (mobile) => [mobile.getLocation().getX(), mobile.getLocation().getY()];
const same = (a, b) => a[0] === b[0] && a[1] === b[1];
const move = (f, player, [x, y]) => player.setLocation(new f.core.Location(x, y, 0));

/** What the fixture saw on this cycle: his fades, and what his attack was. */
function seen(f) {
  const { ids } = f.encounter, now = (list) => list.filter((entry) => entry.cycle === f.cycle());
  const played = now(f.animations).filter(({ npc }) => npc === f.boss).map(({ id }) => id), heard = now(f.sounds).map(({ args }) => args[0]);
  const swung = now(f.animations).some(({ npc, id }) => npc !== f.boss && id === ids.craneAttack);
  return {
    out: played.includes(ids.fadeOut), in: played.includes(ids.fadeIn),
    attack: swung ? 'crane' : heard.includes(1602) ? 'cart' : now(f.graphics).length ? 'pickaxe' : played.includes(ids.summon) ? 'cart rolling' : null,
  };
}
/** An attack of the player's landing on Treus, which sends him off or not. */
function strike(f, leaves, attacker = f.p) {
  const { random } = Math, hit = { damage: 7, getAttacker: () => attacker, setTotalDamage(value) { this.damage = value; } };
  Math.random = () => (leaves ? 0 : 0.999);
  f.hooks.hit({ npc: f.boss, hit });
  Math.random = random;
  return hit.damage;
}
/** The tile each glide of a recorded fight ended on, by the tick he faded out: the last he was seen on before he left it. */
function landings(ticks) {
  const found = new Map(), end = Math.max(...Object.keys(ticks).map(Number));
  let out = null, at = null;
  for (const [tick, row] of Object.entries(ticks)) {
    if (row.out) {
      if (out !== null) found.set(out, at);
      out = Number(tick);
    }
    at = row.at ?? row.seen ?? at;
    if (row.in) found.set(out, at);
  }
  if (end - out > 17) found.set(out, at);
  return found;
}

for (const { recording, tick: from, from: start, carts, ticks } of RECORDED) {
  test(`${recording.slice(0, 8)} t${from}: a whole fight, his every step, fade and attack on its tick`, (t) => {
    const ends = landings(ticks), last = Math.max(...Object.keys(ticks).map(Number));
    let end = null;
    // The recording's choices: the place he goes to and his tile there. The last glide of a fight left by teleport heads west.
    const pick = (list) => typeof list[0] === 'string' ? list.find((name) => end === null ? name === 'west' || name === 'east' : PLACES[name].stands.some((tile) => same(tile, end)))
      : Array.isArray(list[0]) ? list.find((tile) => end === null || same(tile, end)) : list[0];
    const f = treusFixture(t, { pick });
    t.mock.method(Math, 'random', () => 0.999); // no melee: none is recorded
    move(f, f.p, start);
    f.encounter.start(f.p, f.boss);
    // Each cart from the end the recording found it at.
    for (const cart of f.encounter.carts) {
      const lane = (at) => (cart.dx ? at[1] === cart.home.getY() && at[0] - cart.home.getX() : at[0] === cart.home.getX() && at[1] - cart.home.getY());
      const at = carts.map(lane).find((n) => n !== false && n * (cart.dx || cart.dy) >= cart.near && n * (cart.dx || cart.dy) <= cart.far);
      if (at === undefined) continue;
      cart.at = Math.abs(at);
      cart.heading = cart.at === cart.far ? -1 : 1;
    }
    let at = [2788, 4458], unseen = false;
    for (let k = 1; k <= last; k++) {
      const row = ticks[k] ?? {}, label = `t${from + k}`;
      if (row.me) move(f, f.p, row.me);
      f.next();
      if (row.lands) assert.equal(strike(f, Boolean(row.out)), 7, `${label}: the hit counts`);
      if (row.out) end = ends.get(k) ?? null;
      if (row.dies) { f.boss.setHitpoints(0); f.encounter.fall(f.p); }
      f.tick(0);
      f.p.setNeedsPlacement(false);
      if (row.shoved) assert.deepEqual(tileOf(f.p), row.shoved, `${label}: shoved`);
      if (row.gone) unseen = true;
      if (row.seen) unseen = false;
      at = row.at ?? row.seen ?? at;
      if (!unseen) assert.deepEqual(tileOf(f.boss), at, `${label}: his tile`);
      const now = seen(f);
      if (!unseen) assert.deepEqual([now.out, now.in], [Boolean(row.out), Boolean(row.in)], `${label}: fades`);
      // His flinch, or his being out of sight, hides an attack that shows nothing else.
      if (!((row.struck || unseen) && !row.attack && now.attack === 'cart rolling')) assert.equal(now.attack, row.attack ?? null, `${label}: attack`);
      runTasks(f);
    }
  });
}

/** Runs the fight to `clock` ticks from his spawn. */
function runTo(f, clock) {
  const state = f.encounter.get(f.p);
  for (let i = 0; i < 60 && state.clock < clock; i++) { f.tick(); f.p.setNeedsPlacement(false); runTasks(f); }
  assert.equal(state.clock, clock);
  return state;
}
/** Treus on the west side, visible and just past his fade-in, with the player on `at`. */
function visible(t, at = [2779, 4457], options = {}) {
  const f = treusFixture(t, options);
  move(f, f.p, at);
  f.encounter.start(f.p, f.boss);
  const state = runTo(f, 13);
  assert.equal(state.phase, 'visible');
  return { f, state };
}
/** One of his attacks on a player who stands on `at`: the five ticks to it. */
function attackOn(f, at) {
  move(f, f.p, at);
  f.tick();
  const state = f.encounter.get(f.p);
  for (let i = 0; i < 6 && state.attackIn < 5; i++) f.tick();
  assert.equal(state.attackIn, 5);
  return seen(f).attack;
}
const cartAt = (f, x, y) => f.npcs.find((npc) => npc.getId() === f.encounter.ids.cart && same(tileOf(npc), [x, y]));

test('the summon: his spawn tile, the arrow and the first fade seven ticks later, open to attack from the thirteenth', (t) => {
  const f = treusFixture(t), sent = [], sender = f.p.getPacketSender();
  t.mock.method(sender, 'sendVarbit', (id, value) => { sent.push(['varbit', id, value]); return sender; });
  t.mock.method(sender, 'clearHintArrow', () => { sent.push(['reset']); return sender; });
  t.mock.method(sender, 'sendEntityHint', (npc) => { sent.push(['npc', npc === f.boss]); return sender; });
  move(f, f.p, [2788, 4454]);
  f.encounter.start(f.p, f.boss);
  assert.deepEqual(f.hooks.controlledIds, [f.core.NpcIdentifiers.TREUS_DAYTH]);
  assert.equal(f.hooks.area.canFreeze(f.boss), false);
  assert.equal(f.hooks.area.canNpcStep(f.boss), false);
  runTo(f, 6);
  assert.deepEqual([tileOf(f.boss), sent], [[2788, 4458], []]);
  runTo(f, 7);
  assert.deepEqual(sent, [['varbit', 14192, 7], ['reset'], ['npc', true]]);
  for (let clock = 8; clock <= 12; clock++) {
    runTo(f, clock);
    assert.deepEqual([f.hooks.area.canAttack(f.p, f.boss), f.boss.isUntargetable(), f.boss.getNpcTransformationId()], [false, true, f.encounter.ids.faded], `+${clock}`);
    assert.equal(f.boss.isTeleportingWithoutJump(), true, 'kept in view');
  }
  runTo(f, 13);
  assert.deepEqual([f.hooks.area.canAttack(f.p, f.boss), f.boss.isUntargetable(), f.boss.getNpcTransformationId()], [null, false, -1]);
  sent.length = 0;
  f.hooks.area.postLeave(f.p, false);
  assert.deepEqual(sent, [['reset']]);
});

test('the first swing is held back: its crane turns and swings at +4 and hits at +7; the later ones hit a tick on, wherever the player goes', (t) => {
  const f = treusFixture(t, { observeHits: false });
  t.mock.method(Math, 'random', () => 0.999);
  move(f, f.p, [2788, 4454]);
  f.encounter.start(f.p, f.boss);
  const crane = f.npcs.find((npc) => npc.getId() === f.encounter.ids.crane && same(tileOf(npc), [2787, 4451]));
  runTo(f, 4);
  assert.equal(crane.getAnimation().getDelay(), 50);
  assert.deepEqual(crane.getFaceAngle(), { angle: 1024, instant: true }, 'north, at the player');
  assert.deepEqual(f.sounds.filter((s) => s.cycle === f.cycle()).map((s) => s.args[0]), [1594]);
  runTo(f, 6);
  assert.equal(f.p.getHitpoints(), 99);
  runTo(f, 7);
  assert.equal(f.p.getHitpoints(), 89);
  for (const [at, angle] of [[[2786, 4447], 512], [[2790, 4447], 1536], [[2788, 4445], 0], [[2788, 4449], 1024]]) {
    const { f: g } = visible(t, [2779, 4457], { observeHits: false });
    g.p.setHitpoints(99);
    assert.equal(attackOn(g, at), 'crane');
    const south = g.npcs.find((npc) => npc.getId() === g.encounter.ids.crane && same(tileOf(npc), [2787, 4446]));
    assert.deepEqual(south.getFaceAngle(), { angle, instant: true }, `${at}`);
    assert.ok(g.sounds.some((s) => s.args[0] === 1608 && s.cycle === g.cycle()));
    const before = g.p.getHitpoints();
    move(g, g.p, [2779, 4457]);
    g.tick();
    assert.equal(g.p.getHitpoints(), before - 10, 'it lands on a player who has gone');
  }
});

test("a crane's corners, and the tiles beside a cart's run, get a pickaxe; the runs their cart", (t) => {
  const { f } = visible(t);
  for (const [at, kind] of [[[2786, 4445], 'pickaxe'], [[2781, 4461], 'pickaxe'], [[2796, 4461], 'pickaxe'], [[2785, 4454], 'pickaxe'], [[2793, 4455], 'pickaxe'],
    [[2782, 4456], 'cart'], [[2785, 4448], 'cart'], [[2793, 4454], 'cart'], [[2791, 4456], 'cart'], [[2783, 4462], 'cart']]) {
    f.encounter.get(f.p).phase = 'visible';
    assert.equal(attackOn(f, at), kind, `${at}`);
  }
});

test('a cart set off rolls from the next tick to the other end, whoever is on its run, and rests there', (t) => {
  const { f } = visible(t), cart = cartAt(f, 2783, 4446), ys = [];
  assert.equal(attackOn(f, [2783, 4450]), 'cart');
  move(f, f.p, [2779, 4457]);
  assert.deepEqual(tileOf(cart), [2783, 4446]);
  for (let i = 0; i < 10; i++) { f.tick(); ys.push(tileOf(cart)[1]); }
  assert.deepEqual(ys, [4447, 4448, 4449, 4450, 4451, 4452, 4453, 4453, 4453, 4453]);
  assert.equal(cart.isTeleportingWithoutJump(), true);
  assert.equal(f.animations.filter((a) => a.npc === cart).length, 0);
  assert.equal(f.damage.length, 0);
  f.hooks.shutdown();
  assert.deepEqual(tileOf(cart), [2783, 4453], 'it stays there after the fight');
});

test('running across a run between his attacks sets no cart off', (t) => {
  const { f } = visible(t), cart = cartAt(f, 2783, 4446);
  attackOn(f, [2779, 4457]);
  for (const at of [[2783, 4450], [2784, 4450], [2779, 4457], [2779, 4457], [2779, 4457], [2779, 4457], [2779, 4457]]) { move(f, f.p, at); f.tick(); }
  assert.deepEqual(tileOf(cart), [2783, 4446]);
});

test('a cart shoves the player a tile a tick, one past its end and onto a blocked tile too, with a hit of up to 10 and cart_hit each time', (t) => {
  t.mock.method(Math, 'random', () => 0.999);
  const { f } = visible(t), stumble = f.core.CacheDefinitions.getSeqId('human_stumble_back_continuous');
  assert.equal(attackOn(f, [2783, 4448]), 'cart');
  f.damage.length = 0;
  const rows = [];
  for (let i = 0; i < 9; i++) {
    f.tick();
    const slide = f.p.getForceMovement();
    rows.push([tileOf(f.p)[1], f.damage.length, slide ? [slide.getSpeed(), slide.getReverseSpeed(), slide.getDirection()] : null]);
    if (slide) assert.equal(f.p.getMovementQueue().getMobility().canMove(), false, 'walk clicks do nothing');
    runTasks(f);
  }
  const held = [10, 30, 2]; // facing back at the cart: pushed north, south
  assert.deepEqual(rows.slice(0, 7), [[4448, 0, null], [4449, 1, held], [4450, 2, held], [4451, 3, held], [4452, 4, held], [4453, 5, held], [4454, 6, held]]);
  assert.ok(f.damage.slice(0, 6).every((hit) => hit.damage === 10));
  assert.equal(f.sounds.filter((s) => s.args[0] === 1603).length, 6);
  assert.equal(f.p.getAnimation().getId(), stumble);
  assert.equal(f.p.getForceMovement(), null, 'free once the cart has stopped');

  // 8904ca58 t5984: from 2794,4456 onto 2795,4456, which the map blocks, and off it again.
  const { f: g } = visible(t);
  assert.equal(g.core.RegionManager.blocked(new g.core.Location(2795, 4456, 0), null), true);
  attackOn(g, [2793, 4456]);
  for (let i = 0; i < 2; i++) { g.tick(); runTasks(g); }
  assert.deepEqual(tileOf(g.p), [2795, 4456]);
  runTasks(g); g.p.setNeedsPlacement(false);
  assert.equal(g.p.getMovementQueue().canWalkTo(new g.core.Location(2794, 4457, 0), g.p.getLocation()), true);
});

test('a player held by a cart is let go as they leave the room, die, or Treus falls', (t) => {
  for (const [how, leave] of Object.entries({
    left: (f) => f.hooks.area.postLeave(f.p, false),
    logout: (f) => f.hooks.logout({ player: f.p }),
    fallen: (f) => f.encounter.fall(f.p),
  })) {
    const { f } = visible(t);
    attackOn(f, [2783, 4448]);
    f.tick(); f.tick();
    assert.notEqual(f.p.getForceMovement(), null, `${how}: held`);
    leave(f);
    assert.equal(f.p.getForceMovement(), null, how);
  }
});

test('a pickaxe: its flash and sound, 36 to 68 cycles by distance, and the hit when they are over; two thirds behind Protect from Missiles', (t) => {
  for (const prayer of [false, true]) {
    const { f } = visible(t);
    t.mock.method(f.core.CombatFactory, 'applyStyleDamage', (hit, max, options) => {
      assert.deepEqual([max, options.bypassProtectionPrayer], [15, true]);
      hit.setTotalDamage(max);
    });
    t.mock.method(f.core.PrayerHandler, 'isActivated', (_, id) => prayer && id === f.core.PrayerHandler.PROTECT_FROM_MISSILES);
    f.rolled.length = f.projectiles.length = f.graphics.length = 0;
    assert.equal(attackOn(f, [2779, 4457]), 'pickaxe');
    const [from, to, , end, id, , , , start, , , source] = f.projectiles.at(-1);
    const distance = Math.max(Math.abs(from.getX() - 2779), Math.abs(from.getY() - 4457));
    assert.deepEqual([[to.getX(), to.getY()], id, start, end, source], [[2779, 4457], f.encounter.ids.pickaxe, 20, 28 + 8 * distance, undefined]);
    assert.ok(distance >= 1 && distance <= 5);
    assert.ok(f.graphics.at(-1).args[1].equals(from));
    const rolled = f.rolled.length, flight = Math.floor(end / 30);
    for (let i = 1; i < flight; i++) f.tick();
    assert.equal(f.rolled.length, rolled);
    f.tick();
    assert.equal(f.rolled.length, rolled + 1);
    assert.deepEqual([f.rolled.at(-1).hit.getCombatType(), f.rolled.at(-1).hit.getTotalDamage()], [f.core.CombatType.RANGED, prayer ? 10 : 15]);
    t.mock.restoreAll();
  }
});

test('an attack landing on him can send him off, hit or miss, and nothing else does; a hit counts on that tick and not after it', (t) => {
  const { f, state } = visible(t);
  for (let i = 0; i < 60; i++) f.tick();
  assert.equal(state.phase, 'visible', 'left alone he stays');
  assert.equal(strike(f, false), 7);
  f.tick();
  assert.equal(state.phase, 'visible');
  assert.equal(strike(f, true, f.player()), 0, "another player's");
  f.tick();
  assert.equal(state.phase, 'visible');
  strike(f, true);
  f.tick();
  assert.deepEqual([state.phase, f.boss.isUntargetable()], ['fading', false]);
  assert.ok(f.sounds.some((s) => s.args[0] === 1598 && s.cycle === f.cycle()));
  assert.equal(strike(f, true), 7, 'a second hit on the tick of the fade');
  f.tick();
  assert.equal(strike(f, true), 0);
  const was = state.place;
  for (let i = 0; i < 20 && state.phase !== 'visible'; i++) f.tick();
  assert.equal(state.phase, 'visible');
  assert.ok(PLACES[was].stands.some((tile) => same(tile, tileOf(f.boss))));
});

test('he goes to a place across the room, never to the one next to his own', (t) => {
  const offered = {};
  const pick = (list) => {
    if (typeof list[0] !== 'string') return list[0];
    (offered[wanted[0]] ??= new Set()).add(list.join());
    return list.includes(wanted[1]) ? wanted[1] : list[0];
  };
  let wanted = ['west', 'south'];
  const { f, state } = visible(t, [2779, 4457], { pick });
  for (const next of ['south', 'north', 'southWest', 'northEast', 'west', 'east', 'west']) {
    wanted = [state.place, next];
    strike(f, true);
    for (let i = 0; i < 20 && (i === 0 || state.phase !== 'visible'); i++) f.tick();
    assert.equal(state.place, next);
  }
  const across = (list) => list.join();
  assert.deepEqual(Object.fromEntries(Object.entries(offered).map(([from, lists]) => [from, [...lists].map((list) => across(list.split(',').sort()))])), {
    west: ['east,northEast,south'], south: ['north,northEast,west'], north: ['east,south,southWest'],
    southWest: ['east,north,northEast'], northEast: ['south,southWest,west'], east: ['north,southWest,west'],
  });
});

test('he may club a player beside him, rarely (Wiki); one further off never', (t) => {
  const { f } = visible(t, [2779, 4457], { pick: (list) => list[0] });
  assert.deepEqual(tileOf(f.boss), [2779, 4459]);
  t.mock.method(Math, 'random', () => 0);
  attackOn(f, [2779, 4458]);
  assert.ok(f.animations.some((a) => a.npc === f.boss && a.id === f.encounter.ids.attack && a.cycle === f.cycle()));
  f.rolled.length = 0;
  f.tick();
  assert.equal(f.rolled[0].hit.getCombatType(), f.core.CombatType.MELEE);
  f.animations.length = 0;
  assert.equal(attackOn(f, [2779, 4457]), 'pickaxe');
});

test('two fighters: the carts step once a tick, each is shoved on their own turn, and a bystander on the run is left alone', (t) => {
  const { f } = visible(t), p2 = f.player(2779, 4457), other = f.player(2783, 4449);
  f.record(p2); f.record(other);
  f.encounter.start(p2, f.actor(f.core.NpcIdentifiers.TREUS_DAYTH, 2788, 4458, p2));
  assert.equal(f.hooks.area.canAttack(p2, f.boss), false);
  assert.equal(f.hooks.area.npcAggression(p2, f.boss), false);
  const cart = cartAt(f, 2783, 4446);
  attackOn(f, [2783, 4448]);
  move(f, p2, [2783, 4448]);
  f.damage.length = 0;
  f.tick(); f.tick(0, p2); f.tick(0, other);
  assert.deepEqual(tileOf(cart), [2783, 4447]);
  move(f, f.p, [2779, 4457]);
  f.tick();
  assert.deepEqual(tileOf(cart), [2783, 4448]);
  assert.equal(f.damage.length, 0, 'the first is off the run');
  f.tick(0, p2); f.tick(0, other);
  assert.deepEqual([tileOf(p2), tileOf(other), f.damage.map((hit) => hit.player === p2)], [[2783, 4449], [2783, 4449], [true]]);
});

test('out by the door he waits as he is, his thrown pickaxes gone; ten minutes later he leaves', (t) => {
  const { f, state } = visible(t);
  f.boss.setHitpoints(61);
  attackOn(f, [2779, 4457]);
  assert.ok(state.pending.length);
  const clock = state.clock;
  move(f, f.p, [2800, 4453]);
  f.hooks.area.postLeave(f.p, false);
  assert.deepEqual([state.suspended, state.pending.length, f.boss.isRegistered(), f.boss.getCombat().getTarget()], [true, 0, true, null]);
  f.tick(30);
  move(f, f.p, [2798, 4453]);
  f.tick();
  assert.deepEqual([state.suspended, state.clock, f.boss.getHitpoints(), f.boss.getCombat().getTarget() === f.p], [false, clock + 1, 61, true]);
  f.tasks[0].execute();
  assert.ok(f.encounter.get(f.p), 'the old clock no longer counts');
  f.hooks.area.postLeave(f.p, false);
  f.tasks.at(-1).execute();
  assert.deepEqual([f.encounter.get(f.p), f.boss.isRegistered(), f.retired.length], [undefined, false, 1]);
});

test('8904ca58 t3217, ade3a5a1 t1585: a teleport out ends the fight', (t) => {
  const { f } = visible(t);
  f.p.moveTo(new f.core.Location(3213, 3425, 0));
  f.hooks.area.postLeave(f.p, false);
  assert.deepEqual([f.encounter.get(f.p), f.boss.isRegistered(), f.retired.length], [undefined, false, 1]);
});

for (const reason of ['logout', 'death', 'shutdown']) test(`${reason} takes him away without quest progress`, (t) => {
  const { f } = visible(t);
  if (reason === 'logout') f.hooks.logout({ player: f.p });
  if (reason === 'death') { f.p.getSkillManager().setCurrentLevel(f.core.Skill.HITPOINTS, 0, false); f.tick(); }
  if (reason === 'shutdown') f.hooks.shutdown();
  assert.deepEqual([f.encounter.get(f.p), f.boss.isRegistered(), f.retired.length, f.p.getAttribute('quest.haunted_mine.stage')], [undefined, false, 1, undefined]);
});

test('a new fight in place of a suspended one is not ended by its clock', (t) => {
  const { f } = visible(t);
  f.hooks.area.postLeave(f.p, false);
  const next = f.actor(f.core.NpcIdentifiers.TREUS_DAYTH, 2788, 4458, f.p), [old] = f.tasks;
  f.encounter.start(f.p, next);
  old.execute();
  assert.deepEqual([f.boss.isRegistered(), next.isRegistered(), f.encounter.get(f.p).npc === next, f.retired.length], [false, true, true, 0]);
});

test('he keeps the player as his target while he can be seen, through the ordinary combat turns, with no attack of its own', (t) => {
  const { f } = visible(t), method = new f.hooks.Method();
  t.mock.method(f.core.CombatFactory, 'getMethod', () => method);
  t.mock.method(f.boss, 'faceTile', () => assert.fail('no facing tile a tick'));
  for (let i = 0; i < 5; i++) {
    f.boss.setNeedsPlacement(false); f.boss.setTeleporting(false);
    f.boss.getCombat().preMovementProcess(); f.boss.getCombat().postMovementProcess();
    f.tick();
    assert.deepEqual([f.boss.getCombat().getTarget() === f.p, f.boss.getInteractingMobile() === f.p], [true, true]);
  }
  assert.deepEqual(method.hits(f.boss, f.p), []);
  strike(f, true);
  f.tick();
  assert.equal(f.boss.getCombat().getTarget(), null);
});

test('the key stays on its crate', (t) => {
  const f = treusFixture(t), key = f.actor(f.encounter.ids.key, 2788, 4455);
  key.getMovementCoordinator().setRadius(5);
  f.hooks.area.postEnter(key);
  assert.deepEqual([key.getMovementCoordinator().getRadius(), f.hooks.area.canNpcStep(key), tileOf(key)], [0, false, [2788, 4455]]);
});
