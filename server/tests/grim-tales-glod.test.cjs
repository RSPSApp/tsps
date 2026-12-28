// Grim Tales: the climbs and Glod's fight, against rsprox fa746e61c0834004a78ca44d04ed3a17 (t11986-12175).
// From server/: node --test tests/grim-tales-glod.test.cjs (after yarn build).
// Every plugin, the real map, NPC and drop data, and a real player; ticked in the server's order (tasks,
// NPCs, players). Quest stages are supplied, and Math.random is scripted where a roll has to come out.
process.env.DISABLE_PLAYER_BOTS = '1';
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const Runtime = require('../plugins/quests/QuestRuntime');

const FADE_OUT = [0, 255, 0, 0, 50], FADE_IN = [0, 0, 0, 255, 50];
const GLOD = 5129, GOLDEN_GOBLIN = 11210, BUSY = 12393;
const STAGE = { GROWN: 9, GOBLIN: 10, GOBLIN_GIVEN: 11 };
/** Rolls: 0.99 fails every chance and lands no hit; 0 passes every chance. */
const NEVER = 0.99, ALWAYS = 0;
let core, quest, serial = 0, cycle = 5000;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PM.getCoreApi();
  core.RegionManager.init();
  const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
  new NpcDefinitionLoader().load();
  core.RegionManager.loadMapFiles(2921, 3424);
  core.RegionManager.loadMapFiles(2142, 5530);
  quest = Runtime.getRegisteredQuests().find(entry => entry.key === 'grim_tales');
});

function scene(t, { stage = STAGE.GROWN, at = [2920, 3426, 0], login = true } = {}) {
  let random = NEVER;
  t.mock.method(core.World, 'getProcessCycle', () => cycle);
  t.mock.method(Math, 'random', () => random);
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel), p = new Player(session);
  session.setPlayer(p);
  p.setUsername(`glod${++serial}`); p.setLongUsername(core.Misc.stringToLongBigInt(p.getUsername()));
  p.setAttribute('bot-skip-persistence', true);
  assert.equal(core.World.getPlayers().add(p), true);
  p.setRegistered(true);
  for (const skill of core.Skill.values()) {
    p.getSkillManager().setCurrentLevel(skill, 99, true);
    p.getSkillManager().setMaxLevel(skill, 99);
  }
  p.setAutoRetaliate(false);
  quest.setStage(p, stage);
  p.setLocation(new core.Location(...at));
  p.setNeedsPlacement(false);

  const log = [];
  const note = (kind, value) => log.push({ tick: cycle, kind, value });
  const sender = p.getPacketSender();
  const varbit = sender.sendVarbit.bind(sender), sound = sender.sendSoundEffect.bind(sender);
  t.mock.method(sender, 'sendVarbit', (id, value) => { if (id === BUSY) note('busy', value); return varbit(id, value); });
  t.mock.method(sender, 'sendSoundEffect', (id, ...rest) => { note('sound', id); return sound(id, ...rest); });
  const shake = sender.sendCameraShake.bind(sender);
  t.mock.method(sender, 'sendCameraShake', (...args) => { note('shake', args.join()); return shake(...args); });
  const mount = sender.mountSubInterface.bind(sender), unmount = sender.closeSubInterfaceMount.bind(sender);
  t.mock.method(sender, 'mountSubInterface', (target, group, type, options) => {
    if (group === 174) note('fade', options.postScripts[0].args);
    return mount(target, group, type, options);
  });
  t.mock.method(sender, 'closeSubInterfaceMount', handle => {
    const closed = unmount(handle);
    if (closed) note('fade', 'closed');
    return closed;
  });
  t.mock.method(p, 'sendMessage', message => { note('message', String(message)); return p; });
  if (login) PM.emitPlayerLogin({ player: p, username: p.getUsername() });

  const glods = () => [...core.World.getNpcs()].filter(npc => npc?.getId() === GLOD && npc.getOwner?.() === p);
  const watched = new WeakSet();
  function watch() {
    for (const npc of glods()) {
      if (watched.has(npc)) continue;
      watched.add(npc);
      npc.isRegistered = () => true; // the world adds him in a phase this loop leaves out
      npc.setNeedsPlacement(false);
      note('glod', [npc.getLocation().getX(), npc.getLocation().getY(), npc.getLocation().getZ()]);
      const say = npc.forceChat.bind(npc), animate = npc.performAnimation.bind(npc);
      npc.forceChat = text => { note('say', text); return say(text); };
      npc.performAnimation = animation => { note('animation', animation.getId()); return animate(animation); };
    }
  }
  function tick(n = 1) {
    for (let i = 0; i < n; i++) {
      cycle++;
      p.setNeedsPlacement(false); // sent to the client at the end of the last tick
      core.TaskManager.process();
      watch();
      for (const npc of glods()) npc.process();
      const combat = p.getCombat(), movement = p.getMovementQueue();
      combat.getHitQueue().process(cycle);
      p.getTimers().process();
      movement.beginCycle();
      if (combat.hasPendingWork()) combat.preMovementProcess();
      if (movement.hasPendingWork()) movement.process();
      if (combat.hasPendingWork()) combat.postMovementProcess();
      const removed = core.World.getRemoveNPCQueue();
      while (removed.length) core.World.getNpcs().remove(removed.shift());
    }
  }
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    for (const npc of glods()) PM.removeNpc(npc);
    core.World.getPlayers().remove(p);
    core.World.unregisterPlayerPosition(p);
    core.TaskManager.process();
  });
  const place = () => { const l = p.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
  function click(objectId, tile) {
    const location = new core.Location(...tile);
    const object = core.MapObjects.get(objectId, location, null) ?? new core.GameObject(objectId, location, 10, 0, null);
    PM.emitObjectInteraction({ player: p, object, objectId, definition: core.ObjectDefinition.forPlayer(objectId, p), location, clickType: 1, handled: false });
  }
  return {
    p, log, tick, glods, place, click,
    roll(value) { random = value; },
    glod: () => glods()[0],
    climbUp() { click(24884, [2921, 3424, 0]); },
    climbDown() { click(core.ObjectIdentifiers.BEANSTALK_7, [2148, 5530, 3]); },
    of: (kind, from = 0) => log.filter(entry => entry.kind === kind && entry.tick >= from),
    ticksOf: (kind, value) => log.filter(entry => entry.kind === kind && entry.value === value).map(entry => entry.tick),
    prayer: () => p.getSkillManager().getCurrentLevel(core.Skill.PRAYER),
    protect() { core.PrayerHandler.activatePrayerPrayerId(p, core.PrayerHandler.PROTECT_FROM_MELEE); },
    protecting: () => core.PrayerHandler.isActivated(p, core.PrayerHandler.PROTECT_FROM_MELEE),
  };
}

/** Up on the cloud at the recorded tile, on the tick Glod appears. */
function fight(t, options) {
  const s = scene(t, options);
  s.climbUp();
  s.tick(6);
  assert.equal(s.glods().length, 1);
  return Object.assign(s, { spawned: cycle, timer: n => s.tick(s.spawned + 9 * n - cycle) });
}

/** [ticks after `from`, on or off] of each camera shake change that matters: starts, and the stop that ends one. */
function shakes(s, from = 0) {
  const changes = [];
  for (const { tick, value } of s.of('shake', from)) {
    if (!value.startsWith('2,')) continue;
    const on = value !== '2,0,0,0';
    if (on !== (changes.at(-1)?.[1] ?? false)) changes.push([tick - from, on]);
  }
  return changes;
}

test('the climb up takes the recorded ticks, and Glod appears when it ends', t => {
  const s = scene(t);
  const start = cycle;
  s.climbUp();
  assert.deepEqual(s.place(), [2920, 3426, 0]);
  const input = { player: s.p, packet: { type: 'move' }, handled: false };
  PM.emitCustomEvent('player:world-input', input);
  assert.equal(input.handled, true, 'clicks are ignored on the way up');
  s.tick(2);
  assert.deepEqual(s.place(), [2920, 3426, 0]);
  s.tick();
  assert.deepEqual(s.place(), [2142, 5530, 3]);
  assert.equal(s.p.getPacketSender().getChatboxGroupId(), 229, 'You climb the huge stalk...');
  s.tick(2);
  assert.equal(s.glods().length, 0);
  s.tick();
  assert.deepEqual(s.of('glod'), [{ tick: start + 6, kind: 'glod', value: [2139, 5534, 3] }]);
  assert.deepEqual(s.of('busy').map(e => [e.tick - start, e.value]), [[0, 1], [6, 0]]);
  const free = { player: s.p, packet: { type: 'move' }, handled: false };
  PM.emitCustomEvent('player:world-input', free);
  assert.equal(free.handled, false);
  assert.equal(s.p.getPacketSender().getChatboxGroupId(), -1, 'the box closes by itself');
  s.tick(2);
  assert.deepEqual(s.of('fade').map(e => [e.tick - start, e.value]), [[0, FADE_OUT], [6, FADE_IN], [8, 'closed']]);
});

test('Glod walks up and swings every 4 ticks with his recorded animation and sound', t => {
  const s = fight(t);
  s.tick(3);
  assert.deepEqual([s.glod().getLocation().getX(), s.glod().getLocation().getY()], [2142, 5531], 'the three recorded steps south-east');
  s.tick(20);
  const swings = s.ticksOf('animation', 6501);
  assert.ok(swings.length >= 4);
  assert.deepEqual(swings.slice(1).map((tick, i) => tick - swings[i]), swings.slice(1).map(() => 4));
  assert.deepEqual(s.ticksOf('sound', 3674), swings);
});

test('9 ticks in, he grows stronger: up to 13 before, up to 25 after', t => {
  const s = fight(t);
  const stats = () => s.glod().getCurrentDefinition().getStats().slice(0, 3);
  assert.deepEqual([stats(), s.glod().getCurrentDefinition().getMaxHit()], [[115, 120, 110], 13]);
  s.timer(1);
  assert.deepEqual(s.of('say'), [{ tick: s.spawned + 9, kind: 'say', value: 'Gods, give Glod strength!' }]);
  assert.equal(s.ticksOf('message', 'Glod appears to have more Strength and Attack power than before!')[0], s.spawned + 9);
  assert.deepEqual([stats(), s.glod().getCurrentDefinition().getMaxHit()], [[230, 240, 110], 25]);
  s.timer(4);
  assert.equal(s.of('say').length, 1, 'once');
  assert.deepEqual(core.NpcDefinition.forId(GLOD).getStats().slice(0, 3), [115, 120, 110], 'other Glods keep theirs');
});

test('under 75 hitpoints he can heal 20, on a timer tick only', t => {
  const s = fight(t);
  s.timer(1);
  s.tick();
  s.glod().setHitpoints(74);
  s.p.setHitpoints(99);
  s.tick(7);
  assert.equal(s.glod().getHitpoints(), 74);
  s.roll(ALWAYS);
  s.tick();
  assert.equal(s.glod().getHitpoints(), 94);
  assert.deepEqual(s.of('say').at(-1), { tick: s.spawned + 18, kind: 'say', value: 'Glod not die so easily!' });
  assert.ok(s.ticksOf('message', 'Glod heals himself slightly.').includes(s.spawned + 18));
});

test('at 75 hitpoints or more he shouts instead of healing', t => {
  const s = fight(t);
  s.timer(1);
  s.glod().setHitpoints(75);
  s.tick(8);
  s.roll(ALWAYS);
  s.tick();
  assert.equal(s.glod().getHitpoints(), 75);
  assert.equal(s.of('say').at(-1).value, 'Glod bash!');
});

/** Ticks on, the boost behind him, until just before a swing that lands on a timer tick (`onTimer`) or off one. */
/** One tick before a swing: on a timer tick, off one, or `phase` ticks after one. */
function beforeSwing(s, phase) {
  s.timer(1);
  for (let i = 0; i < 80; i++) {
    const last = s.ticksOf('animation', 6501).at(-1);
    s.p.setHitpoints(99);
    const next = (cycle + 1 - s.spawned) % 9;
    if (last + 4 === cycle + 1 && (typeof phase === 'number' ? next === phase : (next === 0) === phase)) return;
    s.tick();
  }
  assert.fail('no such swing');
}

test('GLOD SMASH turns prayers off before the hit and drains 20 + 2%', t => {
  for (const [from, to] of [[63, 42], [34, 14], [99, 78], [15, 0]]) {
    const s = fight(t);
    beforeSwing(s, true);
    s.p.getSkillManager().setCurrentLevel(core.Skill.PRAYER, from);
    s.protect();
    // The timer's own rolls fail, and then the smash's succeeds.
    const rolls = [NEVER];
    t.mock.method(Math, 'random', () => rolls.shift() ?? 0.5);
    s.tick();
    assert.equal(s.of('say').at(-1).value, 'GLOD SMASH!');
    assert.equal(s.of('say').at(-1).tick, s.ticksOf('animation', 6501).at(-1));
    assert.equal(s.prayer(), to, `${from} -> ${to}`);
    assert.equal(s.protecting(), false);
    assert.ok(s.p.getHitpoints() < 99, 'the prayer he turned off does not block this hit');
    assert.deepEqual([s.ticksOf('sound', 2672).at(-1), s.ticksOf('sound', 3674).at(-1)], [cycle, cycle]);
    t.mock.restoreAll();
  }
});

test('Flee runs the player 5 tiles off in 3 ticks, and the hit waits for them', t => {
  const s = fight(t);
  beforeSwing(s, false);
  assert.deepEqual(s.place(), [2142, 5530, 3]);
  s.p.getCombat().attack(s.glod());
  s.p.getSkillManager().setCurrentLevel(core.Skill.DEFENCE, 1);
  const from = cycle + 1;
  s.roll(0.01);
  s.tick();
  s.roll(NEVER);
  assert.equal(s.of('say').at(-1).value, 'Flee, pesky mortal!');
  assert.deepEqual([s.ticksOf('animation', 6501).at(-1), s.ticksOf('sound', 3686).at(-1)], [from, from]);
  assert.deepEqual(s.place(), [2140, 5530, 3]);
  const teleport = { player: s.p, allow: true };
  PM.emitCustomEvent('teleport:can-start', teleport);
  assert.equal(teleport.allow, false);
  s.tick();
  assert.deepEqual(s.place(), [2138, 5530, 3]);
  s.tick();
  assert.deepEqual(s.place(), [2137, 5530, 3]);
  assert.deepEqual(s.of('busy', from).map(e => [e.tick - from, e.value]), [[0, 1]]);
  s.tick();
  assert.deepEqual(s.of('busy', from).map(e => [e.tick - from, e.value]), [[0, 1], [3, 0]]);
  assert.equal(s.p.getCombat().getTarget(), s.glod(), 'the player keeps their target');
  assert.deepEqual(shakes(s, from).filter(([, on]) => on), [[3, true]], 'the shake waits for the run');
});

test('every swing shakes the camera from the next tick for 2 ticks, or until his timer tick', t => {
  const s = fight(t);
  s.timer(3);
  const swings = s.ticksOf('animation', 6501);
  assert.ok(swings.length >= 5);
  const changes = shakes(s);
  for (const swing of swings.filter(tick => tick + 3 <= cycle)) {
    const on = changes.findIndex(([tick, state]) => state && tick === swing + 1);
    assert.ok(on >= 0, `a shake after the swing at ${swing}`);
    const timer = [1, 2, 3].map(n => s.spawned + 9 * n).find(tick => tick > swing + 1);
    assert.deepEqual(changes[on + 1], [Math.min(swing + 3, timer), false]);
  }
  const first = s.of('shake').filter(e => e.tick === swings[0] + 1).map(e => e.value);
  assert.deepEqual(first, ['2,0,5,20', '1,0,4,40', '0,0,10,90']);
});

test('a flee is never cut short by a charge', t => {
  const s = fight(t);
  // A swing on the tick before a timer tick leaves the player still running on it.
  beforeSwing(s, 8);
  s.roll(ALWAYS);
  s.tick();
  const from = cycle;
  assert.equal(s.of('say').at(-1).value, 'Flee, pesky mortal!');
  s.tick();
  s.roll(NEVER);
  s.tick(3);
  assert.equal(s.ticksOf('say', 'You puny human. Come to Glod!').length, 0);
  assert.deepEqual(s.of('busy', from).map(e => [e.tick - from, e.value]), [[0, 1], [3, 0]]);
});

test('at the edge of the cloud there is nowhere to flee to', t => {
  const s = fight(t);
  s.p.setLocation(new core.Location(2134, 5530, 3));
  beforeSwing(s, false);
  s.p.setLocation(new core.Location(2134, 5530, 3));
  s.roll(0.01);
  s.tick();
  assert.equal(s.of('say').at(-1).value, 'Flee, pesky mortal!');
  assert.equal(s.place()[0], 2134);
  assert.equal(s.of('busy', cycle).length, 0);
});

for (const ranged of [false, true]) {
  test(`Charge brings a player ${ranged ? 'fighting from a distance' : 'who only stands there'} next to him`, t => {
    const s = fight(t);
    s.timer(1);
    s.tick(8);
    const glod = s.glod(), at = glod.getLocation();
    s.p.setLocation(new core.Location(at.getX() - 4, 5530, 3));
    if (ranged) {
      s.p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(core.ItemIdentifiers.MAGIC_SHORTBOW, 1));
      s.p.getEquipment().setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(core.ItemIdentifiers.RUNE_ARROW, 100));
      s.p.getCombat().attack(glod);
    }
    const from = cycle + 1;
    s.roll(ALWAYS);
    s.tick();
    s.roll(NEVER);
    assert.equal(s.of('say').find(e => e.tick === from).value, 'You puny human. Come to Glod!');
    assert.ok(s.ticksOf('animation', 6524).includes(from));
    assert.ok(s.ticksOf('sound', 3687).includes(from));
    assert.equal(s.place()[0], at.getX() - 2, 'two tiles at once');
    s.tick(2);
    assert.equal(core.CombatRange.canReach(s.p, core.CombatFactory.MELEE_COMBAT, glod), true);
    assert.deepEqual(s.of('busy', from).map(e => e.value), [1, 0]);
  });
}

test('he falls on the recorded ticks after the killing hit, with the player held until his drops', t => {
  const s = fight(t);
  s.tick(12); // both stand still by now
  const glod = s.glod();
  glod.getCombat().addDamage(s.p, 160);
  glod.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(160, core.HitMask.RED)]);
  while (glod.getHitpoints() > 0) s.tick();
  const zero = cycle;
  s.tick();
  const input = { player: s.p, packet: { type: 'move' }, handled: false };
  PM.emitCustomEvent('player:world-input', input);
  assert.equal(input.handled, true);
  s.tick(12);
  assert.equal(s.glods().length, 1);
  s.tick();
  assert.equal(s.glods().length, 0);
  // Recorded: 0 hitpoints on t12156, busy t12157, animation and sound t12158, shake t12162-12167, drops t12170.
  assert.deepEqual(s.of('busy', zero).map(e => [e.tick - zero, e.value]), [[1, 1], [14, 0]]);
  assert.deepEqual(s.ticksOf('animation', 6502).map(tick => tick - zero), [2]);
  assert.deepEqual(s.ticksOf('sound', 3684).map(tick => tick - zero), [2]);
  assert.deepEqual(shakes(s, zero + 2), [[4, true], [9, false]]);
  assert.equal(s.ticksOf('animation', 6501).filter(tick => tick > zero).length, 0);
});

test('his death drops one golden goblin, moves the quest on, and he is not fought again while it is owned', t => {
  const dropped = [];
  const s = fight(t);
  const { ItemOnGroundManager } = core;
  for (const name of ['registerLocation', 'registers', 'register', 'registerNonGlobal']) {
    if (typeof ItemOnGroundManager[name] !== 'function') continue;
    const original = ItemOnGroundManager[name].bind(ItemOnGroundManager);
    t.mock.method(ItemOnGroundManager, name, (...args) => { const made = original(...args); if (made?.getItem) dropped.push(made); return made; });
  }
  const glod = s.glod();
  glod.getCombat().addDamage(s.p, 160);
  glod.setHitpoints(0);
  s.tick(5);
  const [died] = s.ticksOf('animation', 6502);
  assert.ok(died, 'his recorded death animation');
  s.tick(died + 11 - cycle);
  assert.deepEqual([quest.getStage(s.p), s.glods().length, dropped.length], [STAGE.GROWN, 1, 0]);
  s.tick();
  assert.deepEqual([quest.getStage(s.p), s.glods().length], [STAGE.GOBLIN, 0], '12 ticks after it');
  const goblins = [...new Set(dropped)].filter(ground => ground.getItem().getId() === GOLDEN_GOBLIN);
  assert.equal(goblins.length, 1);

  s.climbDown();
  s.tick(5);
  s.p.getInventory().adds(GOLDEN_GOBLIN, 1);
  s.climbUp();
  s.tick(8);
  assert.equal(s.place()[2], 3);
  assert.equal(s.glods().length, 0);

  s.climbDown();
  s.tick(5);
  s.p.getInventory().deleteNumber(GOLDEN_GOBLIN, 1);
  s.climbUp();
  s.tick(8);
  assert.equal(s.glods().length, 1, 'a lost goblin is won from him again');
});

test('the climb down takes the recorded ticks and leaves Glod behind; the next climb meets him fresh', t => {
  const s = fight(t);
  s.timer(1);
  s.glod().setHitpoints(100);
  const start = cycle;
  s.climbDown();
  s.tick();
  assert.equal(s.place()[2], 3);
  s.tick();
  assert.deepEqual(s.place(), [2920, 3426, 0]);
  assert.equal(core.RegionManager.blocked(s.p.getLocation(), null), false);
  assert.equal(s.glods().length, 0);
  s.tick(2);
  assert.deepEqual(s.of('busy', start).map(e => [e.tick - start, e.value]), [[0, 1], [4, 0]]);
  assert.deepEqual(s.of('fade', start).map(e => [e.tick - start, e.value]), [[0, FADE_OUT], [2, FADE_IN], [4, 'closed']]);
  s.climbUp();
  s.tick(6);
  assert.equal(s.glod().getHitpoints(), 160);
  assert.equal(s.glod().getCurrentDefinition().getMaxHit(), 13);
});

test('leaving the cloud any other way ends the fight, and so does logging out', t => {
  const s = fight(t);
  s.p.setLocation(new core.Location(3222, 3218, 0));
  s.tick();
  assert.equal(s.glods().length, 0);
  const other = fight(t);
  PM.emitPlayerLogout({ player: other.p, username: other.p.getUsername() });
  assert.equal(other.glods().length, 0);
});

test('logging in on the cloud meets him again, unless the quest is past him', t => {
  assert.equal(scene(t, { at: [2142, 5530, 3] }).glods().length, 1);
  assert.equal(scene(t, { at: [2142, 5530, 3], stage: STAGE.GOBLIN_GIVEN }).glods().length, 0);
  assert.equal(scene(t).glods().length, 0, 'not while still on the ground');
});

test('two players each fight their own Glod', t => {
  const a = fight(t), b = fight(t);
  assert.notEqual(a.glod(), b.glod());
  a.climbDown();
  a.tick(2);
  assert.deepEqual([a.glods().length, b.glods().length], [0, 1]);
});
