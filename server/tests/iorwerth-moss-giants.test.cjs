// The Iorwerth Dungeon moss giants: melee and a magic attack used only within melee range
// (Wiki: Moss Giant (Iorwerth Dungeon)); both attacks look and land as in rsprox 1104 (rev 237),
// per the reviewer's reading of it on PR #7511: 4658, spotanim 339 at height 92 on the player,
// synth 448, the player's block and the hit on the attack tick.
// Run after `yarn build`: node --test tests/iorwerth-moss-giants.test.cjs
const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { NPC } = require('../dist/game/entity/impl/npc/NPC');
const { CombatFactory } = require('../dist/game/content/combat/CombatFactory');
const { PendingHit } = require('../dist/game/content/combat/hit/PendingHit');
const { AccuracyFormulasDpsCalc } = require('../dist/game/content/combat/formula/AccuracyFormulasDpsCalc');
const core = PluginManager.getCoreApi();
let giants;

const MOSS_GIANT = 8736;
/** Open floor by the giants' spawns in the Iorwerth Dungeon. */
const AT = { x: 3250, y: 12462 };
/** A real spawn tile (npc-spawns.json), with open floor to its east (walls to its west). */
const SPAWN = { x: 3247, y: 12464 };

before(async () => {
  await CachePipeline.initialize(process.cwd());
  new (require('../dist/game/definition/loader/impl/NpcDefinitionLoader').NpcDefinitionLoader)().load();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(SPAWN.x, SPAWN.y);
  giants = require('../plugins/npcs/IorwerthMossGiants.plugin');
  giants.register(PluginManager.createApi('IorwerthMossGiants'));
});

function player(t) {
  const p = new Player(null);
  t.mock.method(p, 'getSession', () => ({ sendClientPacket: () => true, write() {} }));
  t.mock.method(p, 'isRegistered', () => true);
  // Enough hitpoints that a hit's damage isn't capped by them.
  p.getSkillManager().setMaxLevel(core.Skill.HITPOINTS, 99);
  p.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 99, false);
  p.setLocation(new core.Location(AT.x, AT.y, 0));
  return p;
}

/** A 2x2 giant whose south-west tile is (dx, dy) from the player. */
function fight(t, { dx = 0, dy = 1 } = {}) {
  const p = player(t);
  const npc = new NPC(MOSS_GIANT, new core.Location(AT.x + dx, AT.y + dy, 0));
  npc.getCombat().setTarget(p);
  return { p, npc };
}

/** Forces the giant's melee/magic pick (randomInclusive(0, 1)) and leaves every other roll alone. */
function pickAttack(t, magic) {
  const original = core.Misc.randomInclusive;
  return t.mock.method(core.Misc, 'randomInclusive', (min, max) =>
    (min === 0 && max === 1 ? (magic ? 0 : 1) : original.call(core.Misc, min, max)));
}

/** One attack through the real Combat.executeAttack, its pick forced to magic or melee. */
function attack(t, npc, p, { magic, accurate = true } = {}) {
  t.mock.method(core.TaskManager, 'submit', () => {});
  const pick = pickAttack(t, magic);
  const accuracy = t.mock.method(PendingHit.prototype, 'isAccurate', () => accurate);
  const method = CombatFactory.getMethod(npc);
  const types = [];
  const original = method.hits;
  method.hits = function (...args) {
    types.push(this.type());
    return original.apply(this, args);
  };
  npc.getCombat().executeAttack(method, p, true, npc.getCombat().generation ?? 0, false);
  delete method.hits;
  accuracy.mock.restore();
  pick.mock.restore();
  return { method, types };
}

test('the dump gives melee and magic, max hit 14 and a 6-tick attack; the engine alone resolves it to melee', () => {
  const definition = core.NpcDefinition.forId(MOSS_GIANT);
  assert.equal(definition.getAttackType(), core.CombatType.MELEE);
  assert.equal(definition.getMaxHit(), 14);
  assert.equal(definition.getAttackSpeed(), 6);
  assert.equal(definition.getAttackAnim(), 4658, 'giant_update_moss_attack');
});

test('away from melee reach it walks in: its reach is melee, and it never uses magic from range', (t) => {
  const idle = new NPC(MOSS_GIANT, new core.Location(AT.x, AT.y + 1, 0));
  const method = CombatFactory.getMethod(idle);
  assert.equal(method.attackDistance(idle), 1);
  assert.equal(method.type(), core.CombatType.MELEE);

  const { p, npc } = fight(t, { dy: 4 });
  const engaged = CombatFactory.getMethod(npc);
  assert.equal(engaged.attackDistance(npc), 1);
  assert.equal(core.CombatRange.canReach(npc, engaged, p), false, 'three tiles away is out of reach');
});

for (const magic of [false, true]) {
  const kind = magic ? 'magic' : 'melee';
  test(`in melee reach the ${kind} attack plays 4658, puts 339 at height 92 on the player and rolls ${kind}`, (t) => {
    const { p, npc } = fight(t);
    const { method, types } = attack(t, npc, p, { magic });
    assert.equal(npc.getAnimation().getId(), 4658, 'giant_update_moss_attack for both');
    assert.deepEqual(types, [magic ? core.CombatType.MAGIC : core.CombatType.MELEE]);
    assert.equal(p.getGraphic()?.getId(), giants._test.IMPACT_GRAPHIC, 'roving_mossgiant_impact');
    assert.equal(p.getGraphic()?.getHeight(), 92);
    // A melee block plays at launch; the magic one when the hit lands (the engine test below).
    if (!magic) assert.equal(p.getAnimation()?.getId(), p.getBlockAnim(), 'the player blocks');
    assert.equal(method.type(), core.CombatType.MELEE, 'and the next attack starts as melee again');
    assert.equal(method.playsOwnAttackSound(), true);
  });
}

test('the magic attack hits up to the Wiki max hit of 14', (t) => {
  const { p, npc } = fight(t);
  const method = CombatFactory.getMethod(npc);
  method.magic = true;
  t.mock.method(AccuracyFormulasDpsCalc, 'rollAccuracy', () => true);
  let max = 0;
  for (let i = 0; i < 400; i++) {
    const [hit] = method.hits(npc, p);
    assert.equal(hit.getCombatType(), core.CombatType.MAGIC);
    max = Math.max(max, hit.getTotalDamage());
  }
  method.magic = false;
  assert.ok(max > 10 && max <= 14, `max ${max}`);
});

test('it uses magic or melee at even odds', () => {
  let casts = 0;
  for (let i = 0; i < 400; i++) if (giants._test.picksMagic()) casts++;
  assert.ok(casts > 150 && casts < 250, `about half are magic (${casts}/400)`);
});

// Engine level: the real map, a real spawn tile, the giant's own combat finding the player, and the
// world's hit queue, ticked as tests/safespot-combat.test.cjs does.
function scene(t, { playerAt = { x: SPAWN.x + 6, y: SPAWN.y } } = {}) {
  let cycle = 1000;
  t.mock.method(core.World, 'getProcessCycle', () => cycle);
  const tasks = [];
  t.mock.method(core.TaskManager, 'submit', (task) => { task.setRunning(true); tasks.push(task); });
  const sounds = [];
  const p = new Player(null);
  p.setUsername('iorwerth-moss');
  const sender = new Proxy({}, {
    get: (_, key) => (key === 'sendSound' ? (id, volume, delay) => { sounds.push({ id, delay, cycle }); return sender; } : () => sender),
  });
  p.getPacketSender = () => sender;
  p.getSession = () => ({ sendClientPacket: () => true, processPackets: () => {} });
  t.mock.method(p, 'sendMessage', () => {});
  p.setLocation(new core.Location(playerAt.x, playerAt.y, 0));
  p.setRegistered(true);
  p.setNeedsPlacement(false);
  for (const skill of core.Skill.values()) {
    p.getSkillManager().setMaxLevel(skill, 99);
    p.getSkillManager().setCurrentLevel(skill, 99, false);
  }
  const npc = core.NPC.create(MOSS_GIANT, new core.Location(SPAWN.x, SPAWN.y, 0));
  npc.isRegistered = () => true;
  npc.setNeedsPlacement(false);
  npc.setHitpoints(5000); // the player retaliates; keep the giant up for the whole run
  const attacks = [];
  const perform = npc.performAnimation.bind(npc);
  npc.performAnimation = (animation) => {
    if (animation?.getId?.() === 4658) attacks.push({ cycle, distance: npc.getLocation().getDistance?.(p.getLocation()) });
    return perform(animation);
  };
  const damage = [];
  function tick() {
    cycle++;
    for (let i = tasks.length - 1; i >= 0; i--) {
      const task = tasks[i];
      if (!(task.isRunning() && task.execute() !== false)) tasks.splice(i, 1);
    }
    const before = p.getHitpoints();
    npc.process();
    const combat = p.getCombat(), movement = p.getMovementQueue();
    combat.getHitQueue().process(cycle);
    p.getTimers().process();
    movement.beginCycle();
    if (combat.hasPendingWork()) combat.preMovementProcess();
    if (movement.hasPendingWork()) movement.process();
    if (combat.hasPendingWork()) combat.postMovementProcess();
    if (p.getHitpoints() < before) damage.push({ cycle, amount: before - p.getHitpoints() });
    if (p.getHitpoints() < 50) p.setHitpoints(99);
  }
  t.after(() => {
    core.World.unregisterNpcPosition(npc);
    core.World.unregisterPlayerPosition(p);
  });
  return { p, npc, attacks, damage, sounds, tick, ticks: (n) => { for (let i = 0; i < n; i++) tick(); }, cycle: () => cycle };
}

/** Accurate hits that roll high, so every hit that isn't prayed against does damage. */
function pinRolls(t) {
  t.mock.method(AccuracyFormulasDpsCalc, 'rollAccuracy', () => true);
  t.mock.method(Math, 'random', () => 0.99);
}

for (const magic of [false, true]) {
  const kind = magic ? 'magic' : 'melee';
  test(`engine: from a real spawn the giant walks in, then its ${kind} attacks land on the attack tick with 339, 448 and a block`, (t) => {
    const s = scene(t);
    pinRolls(t);
    pickAttack(t, magic);
    const graphics = [];
    const blocks = [];
    const graphic = s.p.performGraphic.bind(s.p);
    s.p.performGraphic = (g) => { graphics.push({ id: g.getId(), height: g.getHeight(), cycle: s.cycle() }); return graphic(g); };
    const animate = s.p.performAnimation.bind(s.p);
    s.p.performAnimation = (a) => { if (a?.getId?.() === s.p.getBlockAnim()) blocks.push(s.cycle()); return animate(a); };
    s.npc.getCombat().attack(s.p);
    s.ticks(30);
    assert.ok(s.attacks.length >= 3, `it reached the player and attacked (${s.attacks.length})`);
    for (let i = 1; i < s.attacks.length; i++) assert.equal(s.attacks[i].cycle - s.attacks[i - 1].cycle, 6, 'every 6 ticks');
    const attackCycles = s.attacks.map((a) => a.cycle);
    assert.deepEqual(s.damage.map((d) => d.cycle), attackCycles, 'each hit lands on its attack tick');
    assert.deepEqual(graphics.filter((g) => g.id === 339).map((g) => g.cycle), attackCycles);
    assert.ok(graphics.filter((g) => g.id === 339).every((g) => g.height === 92));
    assert.deepEqual(s.sounds.filter((x) => x.id === 448).map((x) => x.cycle), attackCycles, 'synth 448, once per attack');
    assert.deepEqual(blocks, attackCycles, 'the player blocks every attack, once, on its attack tick');
  });
}

test('engine: Protect from Magic stops the magic attack and not the melee one; Protect from Melee the reverse', (t) => {
  for (const [prayer, magic, expectDamage] of [
    [core.PrayerHandler.PROTECT_FROM_MAGIC, true, false],
    [core.PrayerHandler.PROTECT_FROM_MAGIC, false, true],
    [core.PrayerHandler.PROTECT_FROM_MELEE, false, false],
    [core.PrayerHandler.PROTECT_FROM_MELEE, true, true],
  ]) {
    t.mock.restoreAll();
    const s = scene(t, { playerAt: { x: SPAWN.x + 2, y: SPAWN.y } });
    pinRolls(t);
    pickAttack(t, magic);
    s.p.setPrayerActive(prayer, true);
    s.npc.getCombat().attack(s.p);
    s.ticks(14);
    assert.ok(s.attacks.length >= 2, 'it attacked');
    assert.equal(s.damage.length > 0, expectDamage, `prayer ${prayer}, magic ${magic}: damage ${JSON.stringify(s.damage)}`);
    core.World.unregisterNpcPosition(s.npc);
    core.World.unregisterPlayerPosition(s.p);
  }
});
