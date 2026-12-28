// Run after yarn build: node --test tests/maggot-king-combat.test.cjs
// Native cache/Player/registered entrance/world ticks. Quest completion and standing are seeded;
// this does not claim quest traversal, socket input, rendering or a retail tick measurement.
process.env.DISABLE_PLAYER_BOTS = '1';
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, beforeEach, test, mock } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { readTemplateRegion } = require('../dist/game/collision/TemplateRegionData');
const { NPCOptionPacketListener } = require('../dist/net/packet/impl/NPCOptionPacketListener');
const { ObjectActionPacketListener } = require('../dist/net/packet/impl/ObjectActionPacketListener');
const { ItemActionPacketListener } = require('../dist/net/packet/impl/ItemActionPacketListener');
const { ClientConnection } = require('../dist/net/NetworkBuilder');
const { decodeClientPackets, MAIN_INVENTORY_WIDGET_UID } = require('../dist/net/protocol/ClientProtocol');
const { ClientPacketId } = require('../dist/net/protocol/NativeClientPackets');
let core, Common, Instance, Fight;
const Rewards = require("../plugins/bosses/maggotking/Rewards.MaggotKing");
const Supplies = require("../plugins/bosses/maggotking/Supplies.MaggotKing");
const Scoreboard = require("../plugins/bosses/maggotking/Scoreboard.MaggotKing");
const fs = require("node:fs");
const os = require("node:os");
/** Every kill in this file would otherwise write the real world records in data/saves. */
const SCOREBOARD_FILE = path.join(os.tmpdir(), `maggot-scoreboard-${process.pid}.json`);
const rolledDamage = new WeakMap();
const finalDamage = [];
const beforeDefence = new WeakMap();
const defenceRolls = [];
let serial = 0;
const actorIds = new Set();
const errors = [];
const sailingAmenityLogins = [];
const originalError = console.error;
const QUEST_ATTRIBUTE = 'quest.the_blood_moon_rises.stage';
const QUEST_COMPLETE = 110;
const ARENA = { minX: 2904, maxX: 2918, minY: 8033, maxY: 8036 };
const RANGED_ANIMATION = 13933;

before(async () => {
  console.error = (...args) => { errors.push(args); originalError(...args); };
  Scoreboard._useFile(SCOREBOARD_FILE);
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  PM.createApi('MaggotNativePreDamage').onCombatHitDamage(event => {
    if (event.target?.__maggotKingSession) rolledDamage.set(event.damage, event.damage.getDamage());
  });
  PM.createApi('MaggotNativePreDefence').onCustomEvent('combat:defence-roll', event => beforeDefence.set(event, event.defenceRoll));
  // Names are not unique within Sailing: Amenities, Cargo and Log all register `login`.
  // Observe the real Amenities registration and retain its actual PM wrapper, not a name match.
  const Amenities = require('../plugins/skills/sailing/Amenities.Sailing');
  const registerAmenities = Amenities.register;
  const traceAmenities = mock.method(Amenities, 'register', function(api) {
    const onLogin = api.onPlayerLogin;
    const traceLogin = mock.method(api, 'onPlayerLogin', function(callback) {
      const offset = PM.loginHooks.length;
      const result = Reflect.apply(onLogin, this, [callback]);
      const added = PM.loginHooks.slice(offset);
      assert.equal(added.length, 1, 'one actual PM wrapper per Amenities login registration');
      sailingAmenityLogins.push({ callback, hook: added[0] });
      return result;
    });
    try { return Reflect.apply(registerAmenities, this, [api]); }
    finally { traceLogin.mock.restore(); }
  });
  try { PM.loadFromDirectory(path.resolve(__dirname, '../plugins')); }
  finally { traceAmenities.mock.restore(); }
  PM.emitServerStartup({});
  PM.createApi('MaggotNativePostDamage').onCombatHitDamage(event => {
    if (event.target?.__maggotKingSession) {
      const row = { attacker: event.attacker, hit: event.hit, part: event.damage,
        before: rolledDamage.get(event.damage), after: event.damage.getDamage(),
        punish: event.target.__maggotKingSession.fight?.launch?.punish, applied: null };
      event.damage.onApplied(actual => { row.applied = actual; });
      finalDamage.push(row);
    }
  });
  PM.createApi('MaggotNativePostDefence').onCustomEvent('combat:defence-roll', event => {
    if (event.target?.__maggotKingSession) defenceRolls.push({ attacker: event.attacker, target: event.target,
      before: beforeDefence.get(event), after: event.defenceRoll });
  });
  Common = require('../plugins/bosses/maggotking/Common.MaggotKing');
  Instance = require('../plugins/bosses/maggotking/Instance.MaggotKing');
  Fight = require('../plugins/bosses/maggotking/Fight.MaggotKing');
  core.RegionManager.loadMapFiles(...Common.data.entrance.slice(0, 2));
});
after(() => {
  try { assertUnobserved(); fs.rmSync(SCOREBOARD_FILE, { force: true }); PM.emitServerShutdown({}); }
  finally { console.error = originalError; assert.deepEqual(errors, [], 'no caught runtime/plugin errors'); }
});

/** Every test leaves the plugin events as it found them: an observer left on slows each later one and keeps its events. */
const WATCHED = ['emitCustomEvent', 'emitObjectInteraction', 'emitItemAction', 'emitNpcDeath', 'emitCombatHitResolved'];
const nativeEmits = new Map(WATCHED.map(name => [name, PM[name]]));
function assertUnobserved() {
  for (const [name, native] of nativeEmits) assert.ok(PM[name] === native, `an earlier test still observes PM.${name}`);
}
beforeEach(assertUnobserved);

/**
 * Wraps a method for the rest of the test. Observers of one method may stack, so they come off newest first;
 * t.mock takes them off oldest first, which puts the older observer back.
 */
const observers = new WeakMap();
function observe(t, object, name, replacement) {
  if (!observers.has(t)) {
    const stack = [];
    observers.set(t, stack);
    t.after(() => { while (stack.length) stack.pop()(); });
  }
  const descriptor = Object.getOwnPropertyDescriptor(object, name);
  observers.get(t).push(() => (descriptor ? Object.defineProperty(object, name, descriptor) : delete object[name]));
  object[name] = replacement;
}

function player(t, complete = true) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  const name = `mgnative${++serial}`;
  assert.ok(name.length <= 12, 'native account names fit the base-37 identity limit');
  p.setUsername(name);
  p.setLongUsername(core.Misc.stringToLongBigInt(name));
  const nativeId = p.getLongUsername();
  assert.notEqual(nativeId, 0n, 'native account identity is nonzero');
  assert.equal(actorIds.has(nativeId), false, 'simultaneous and prior fixture actors have distinct native identities');
  actorIds.add(nativeId);
  p.setAttribute('bot-skip-persistence', true);
  // Isolate explicit inputs/standing in these fixtures; the dedicated retaliation case enables it.
  p.setAutoRetaliate(false);
  p.setAttribute(QUEST_ATTRIBUTE, complete ? QUEST_COMPLETE : 0);
  p.getSession().setPlayer(p);
  assert.equal(core.World.getPlayers().add(p), true, 'real player registered');
  for (const skill of [core.Skill.HITPOINTS, core.Skill.DEFENCE, core.Skill.PRAYER]) {
    p.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  }
  p.setHitpoints(99);
  p.moveTo(Common.loc(Common.data.outside));
  p.setNeedsPlacement(false);
  t.after(() => {
    const session = Instance.sessionOf(p);
    const boss = session?.boss;
    if (session) {
      session.area.leave(p, true);
      assert.equal(session.area.isDestroyed(), true, 'real postLeave destroys owner instance');
      assert.equal(session.ended, true);
      assert.equal(Instance.sessionOf(p), null);
      assert.ok(!session.respawnTask || !session.respawnTask.isRunning());
      if (boss) {
        assert.equal(boss.isRegistered(), false,
          'owner boss is removed by real session cleanup');
      }
    }
    core.TaskManager.cancelTasks(p);
    core.TaskManager.cancelTasks(p.getIndex());
    core.World.getPlayers().remove(p);
    assert.equal(p.isRegistered(), false);
    assert.equal(Instance.sessionOf(p), null);
    assert.deepEqual(errors, []);
  });
  return p;
}

/** Use the waiting corpse so the next boss can spawn (the kill no longer respawns on a timer). */
function claimCorpse(p, session) {
  const corpse = session.corpse;
  assert.ok(corpse, "the kill left a corpse");
  assert.equal(Rewards.takeEggs({ player: p, npc: corpse }), true);
  // The corpse stays for RELOAD_DELAY_TICKS after the claim, then the respawn countdown starts.
  for (let tick = 0; tick < Instance.RELOAD_DELAY_TICKS; tick++) core.TaskManager.process();
  assert.ok(session.respawnTask?.isRunning(), "using the corpse schedules the respawn");
}

function enter(p) {
  const at = Common.loc(Common.data.entrance);
  const id = core.ObjectIdentifiers.DARKWOOD_TREES_4;
  const object = core.World.findCacheObject(p, id, at);
  assert.ok(object, 'ordinary Darkwood trees exist in active cache');
  const definition = core.ObjectDefinition.forPlayer(object.getId(), p);
  assert.equal(definition.getName(), 'Darkwood trees');
  const clickType = definition.getInteractions().findIndex(action => action?.toLowerCase() === 'enter') + 1;
  assert.ok(clickType > 0, 'cache exposes Enter');
  assert.equal(PM.emitObjectInteraction({ player: p, object, objectId: id, definition,
    clickType, option: 'enter', location: { x: at.getX(), y: at.getY(), z: at.getZ() },
    sourceLocation: { x: at.getX(), y: at.getY(), z: at.getZ() }, handled: false }), true);
  const session = Instance.sessionOf(p);
  if (!session) return null; // quest refusal is an expected ordinary entry result
  // The entry cutscene places the player three ticks after the click and spawns the boss a tick later.
  for (let tick = 0; tick < 4; tick++) core.World.process();
  assert.ok(session.boss, 'the cutscene has spawned the boss four ticks after the click');
  // Enter and Fight.start place actors. Complete their ordinary sync/reset turn before input.
  assert.equal(session.boss.hasFlag('combat:no-retaliate'), true, 'controller keeps native retaliation from resetting its queue');
  const before = { ownerPlacement: p.isNeedsPlacement(), bossPlacement: session.boss.isNeedsPlacement(),
    validTarget: core.CombatFactory.validTarget(p, session.boss) };
  core.World.process();
  assert.equal(p.isNeedsPlacement(), false, 'native owner placement completed before ordinary input');
  assert.equal(session.boss.isNeedsPlacement(), false, 'native boss placement completed before ordinary input');
  assert.equal(core.CombatFactory.validTarget(p, session.boss), true, 'registered live owner/boss are valid after placement');
  console.log(JSON.stringify({ event: 'maggot-native-placement-boundary', before,
    after: { ownerPlacement: p.isNeedsPlacement(), bossPlacement: session.boss.isNeedsPlacement(),
      validTarget: core.CombatFactory.validTarget(p, session.boss) } }));
  return session;
}

function mapped(area, [x, y]) { return area.tile(x - Common.data.sourceMin[0], y - Common.data.sourceMin[1], 0); }

function maggotCountModules() {
  const Data = require('../plugins/achievements/combatachievements/Data.CombatAchievements');
  const Kills = require('../plugins/achievements/combatachievements/Kills.CombatAchievements');
  const Progress = require('../plugins/achievements/combatachievements/Progress.CombatAchievements');
  const Recovery = require('../plugins/bosses/maggotking/Recovery.MaggotKing');
  const { PlayerSave } = require('../dist/game/entity/impl/player/persistence/PlayerSave');
  const tasks = ['Maggot Squasher', 'Maggot Exterminator'].map(name => Data.taskNamed(name));
  assert.deepEqual(tasks.map(task => task.killCount), [1, 25], 'real cache supplies the plain kill targets');
  return { Kills, Progress, Recovery, PlayerSave, tasks, monster: Data.monsterNamed('Maggot King') };
}

function observeMaggotCounts(t, tasks) {
  const watched = new Map();
  const emit = PM.emitCustomEvent.bind(PM);
  t.mock.method(PM, 'emitCustomEvent', (name, event) => {
    const row = watched.get(event?.player);
    if (row && name === 'combat-achievements:completed' && tasks.some(task => task.id === event.task.id)) {
      row.completed.push({ id: event.task.id, silent: event.silent });
      row.order.push(`completed:${event.task.id}:${event.silent}`);
    }
    if (row && name === 'notification:show' && tasks.some(task => String(event.text).includes(task.name))) {
      row.popups.push(event.text);
    }
    return emit(name, event);
  });
  return p => {
    const row = { completed: [], messages: [], popups: [], order: [] };
    watched.set(p, row);
    const send = p.sendMessage.bind(p);
    t.mock.method(p, 'sendMessage', text => {
      row.messages.push(text);
      row.order.push(`message:${text}`);
      return send(text);
    });
    return row;
  };
}

function loadMaggotCountSnapshot(p, local, generic, modules) {
  const { Recovery, Kills, PlayerSave } = modules;
  p.setAttribute(Recovery.KILLS_ATTRIBUTE, local);
  p.setAttribute(Kills.KILLS_ATTRIBUTE, { 'Maggot King': generic, __maggot_restore_fixture__: 17 });
  const save = PlayerSave.fromPlayer(p);
  if (local > 0) assert.equal(save.attributes[Recovery.KILLS_ATTRIBUTE], local, 'content count is registered for saving');
  assert.equal(save.attributes[Kills.KILLS_ATTRIBUTE]['Maggot King'], generic, 'shared count is separately registered');
  // Exercise the actual registered attribute codec and PlayerSave loader. The rest of the
  // snapshot retains its real Item/Location objects; this is NOT a disk or socket relog.
  save.attributes = JSON.parse(JSON.stringify(save.attributes));
  p.setAttribute(Recovery.KILLS_ATTRIBUTE, 0);
  p.setAttribute(Kills.KILLS_ATTRIBUTE, {});
  save.applyToPlayer(p);
  assert.equal(p.getAttribute(Recovery.KILLS_ATTRIBUTE), local, 'local save loads before login hooks');
  assert.equal(Kills.killCount(p, modules.monster), generic, 'generic save loads independently');
  assert.equal(p.getAttribute(Kills.KILLS_ATTRIBUTE).__maggot_restore_fixture__, 17);
  return save;
}

function emitMaggotCountLogin(p) {
  PM.emitPlayerLogin({ player: p, username: p.getUsername(), isNewAccount: false, profile: p.getProfile() });
}

test('native Maggot count query rejects malformed coercions and only answers without changing player state', t => {
  const p = player(t), modules = maggotCountModules();
  const { Recovery, Kills, Progress } = modules;
  const generic = { 'Maggot King': 30, __maggot_restore_fixture__: 17 };
  p.setAttribute(Kills.KILLS_ATTRIBUTE, generic);
  const points = Progress.points(p);
  const accepted = [1, 25, '25', Number.MAX_SAFE_INTEGER];
  const rejected = [undefined, null, 0, -1, 1.5, NaN, Infinity, -Infinity,
    Number.MAX_SAFE_INTEGER + 1, '', 'not-a-count', '1.5', 'Infinity', true, false, [], [25], {}, { count: 25 }];
  for (const raw of [...accepted, ...rejected]) {
    p.setAttribute(Recovery.KILLS_ATTRIBUTE, raw);
    const request = { player: p, counts: { __unrelated__: 9 }, exact: { __unrelated__: true } };
    PM.emitCustomEvent('combat-achievements:kill-count', request);
    const expected = accepted.includes(raw) ? Number(raw) : undefined;
    assert.equal(request.counts['Maggot King'], expected, `query value ${String(raw)}`);
    assert.equal(request.counts.__unrelated__, 9);
    assert.deepEqual(request.exact, { __unrelated__: true }, 'Maggot never requests an exact downgrade');
    assert.ok(Object.is(p.getAttribute(Recovery.KILLS_ATTRIBUTE), raw), 'read query does not repair or increment local state');
    assert.equal(p.getAttribute(Kills.KILLS_ATTRIBUTE), generic, 'read query does not write shared state');
    assert.equal(Progress.points(p), points, 'read query does not award tasks');
  }
});

test('registered Maggot save attributes restore plain count thresholds silently by max and remain idempotent', t => {
  const modules = maggotCountModules(), { Kills, Progress, PlayerSave, tasks, monster } = modules;
  const observe = observeMaggotCounts(t, tasks);
  for (const [local, generic] of [[0, 0], [1, 0], [24, 0], [25, 0], [25, 25], [25, 5], [5, 30]]) {
    const p = player(t), row = observe(p);
    const save = loadMaggotCountSnapshot(p, local, generic, modules);
    assert.ok(tasks.every(task => !Progress.isComplete(p, task.id)), 'fixture starts with neither plain task bit');
    emitMaggotCountLogin(p);
    const expected = Math.max(local, generic);
    assert.equal(Kills.killCount(p, monster), expected, 'existing shared max merge catches up without downgrade');
    assert.equal(p.getAttribute(modules.Recovery.KILLS_ATTRIBUTE), local, 'no local writeback even when generic is ahead');
    const completed = tasks.filter(task => expected >= task.killCount);
    assert.deepEqual(tasks.map(task => Progress.isComplete(p, task.id)), tasks.map(task => expected >= task.killCount));
    assert.equal(Progress.points(p), completed.reduce((sum, task) => sum + task.points, 0));
    assert.deepEqual(row.completed, completed.map(task => ({ id: task.id, silent: true })));
    assert.equal(row.popups.length, 0, 'login catch-up is silent');
    assert.ok(!row.messages.some(text => tasks.some(task => text.startsWith(`CA_ID:${task.id}|`))
      || text.includes('Your Maggot King kill count is:')), 'query/restore emits no local kill or task message');
    const before = { points: Progress.points(p), completed: row.completed.length,
      counts: JSON.parse(JSON.stringify(p.getAttribute(Kills.KILLS_ATTRIBUTE))),
      bits: [...p.getAttribute(Progress.COMPLETED_ATTRIBUTE)] };
    const reloaded = PlayerSave.fromPlayer(p);
    reloaded.attributes = JSON.parse(JSON.stringify(reloaded.attributes));
    reloaded.applyToPlayer(p);
    emitMaggotCountLogin(p);
    emitMaggotCountLogin(p);
    assert.equal(Progress.points(p), before.points);
    assert.equal(row.completed.length, before.completed, 'repeat restore does not repeat completion events');
    assert.equal(p.getAttribute(modules.Recovery.KILLS_ATTRIBUTE), local);
    assert.deepEqual(p.getAttribute(Kills.KILLS_ATTRIBUTE), before.counts, 'repeat save/load/restore keeps counts stable');
    assert.deepEqual(p.getAttribute(Progress.COMPLETED_ATTRIBUTE), before.bits, 'repeat save/load/restore keeps task bits stable');
    assert.equal(p.getAttribute(Kills.KILLS_ATTRIBUTE).__maggot_restore_fixture__, 17);
    console.log(JSON.stringify({ event: 'maggot-native-ca-count-restore', local, generic, total: expected,
      tasks: completed.map(task => task.id), points: before.points, savedLocal: save.attributes[modules.Recovery.KILLS_ATTRIBUTE] ?? 0,
      scope: 'registered PlayerSave snapshot + attribute JSON roundtrip/apply + registered login hooks; no disk/socket relog' }));
  }
});

test('one genuine owned Maggot death advances both counts once after local-ahead login catch-up', t => {
  const p = player(t), modules = maggotCountModules();
  const { Kills, Progress, Recovery, tasks, monster } = modules;
  const row = observeMaggotCounts(t, tasks)(p);
  loadMaggotCountSnapshot(p, 24, 0, modules);
  emitMaggotCountLogin(p);
  assert.equal(Kills.killCount(p, monster), 24);
  assert.equal(Progress.isComplete(p, tasks[0].id), true);
  assert.equal(Progress.isComplete(p, tasks[1].id), false);
  // What the kill earns for the fight itself depends on it (maggot-king-combat-achievements.test.cjs).
  const Data = require('../plugins/achievements/combatachievements/Data.CombatAchievements');
  const fightPoints = () => ['King-sized clobbering', 'Perfect Maggot King', 'Cordoned Off', 'Digging in', 'Trying to fit in']
    .map(name => Data.taskNamed(name)).filter(task => Progress.isComplete(p, task.id)).reduce((sum, task) => sum + task.points, 0);
  assert.equal(fightPoints(), 0);
  const points = Progress.points(p), priorCompletions = row.completed.length;
  const BossKillCount = require('../plugins/interface/BossKillCount.plugin');
  p.getPacketSender().sendVarbit(BossKillCount.FILTERED_VARBIT, 0); // supplied unfiltered message setting
  const session = enter(p), boss = session.boss;
  invulnerable(p); // supplied survival, not a natural kill or supply-acquisition claim
  const deaths = [], death = PM.emitNpcDeath.bind(PM);
  t.mock.method(PM, 'emitNpcDeath', event => {
    if (event.npc === boss) deaths.push({ npc: event.npc, killer: event.killer });
    return death(event);
  });
  // A supplied lethal checkpoint through real PendingHit, HitQueue and NPCDeathTask.
  // It is not a decoded ordinary Attack or an unaided full-health fight.
  const method = new (class extends core.CombatMethod {
    type() { return core.CombatType.RANGED; }
    hits() { return []; }
  })();
  core.CombatFactory.addPendingHit(new core.PendingHit(p, boss, method,
    { damage: boss.getHitpoints(), delay: 0, rollAccuracy: false, experience: false }));
  until(() => p.getAttribute(Recovery.KILLS_ATTRIBUTE) === 25 && session.boss !== boss, 30, 'native owner death retires the boss');
  assert.equal(deaths.length, 1, 'exactly one native NPCDeathTask callback');
  assert.equal(deaths[0].killer, p);
  assert.equal(Kills.killCount(p, monster), 25, 'generic native handler adds exactly one after catch-up');
  assert.equal(p.getAttribute(Recovery.KILLS_ATTRIBUTE), 25, 'existing local native handler adds exactly one');
  assert.equal(Progress.points(p), points + tasks[1].points + fightPoints());
  assert.deepEqual(row.completed.slice(priorCompletions), [{ id: tasks[1].id, silent: false }]);
  assert.equal(row.messages.filter(text => text.includes('Your Maggot King kill count is:')).length, 1);
  assert.equal(row.messages.filter(text => text.startsWith(`CA_ID:${tasks[1].id}|`)).length, 1);
  assert.equal(boss.isRegistered(), false, 'real authoritative retirement removes the old boss');
  claimCorpse(p, session);
  Kills.restore(p); // actual shared restore only, not a new login into the still-owned scene
  Kills.restore(p);
  assert.equal(Kills.killCount(p, monster), 25);
  assert.equal(p.getAttribute(Recovery.KILLS_ATTRIBUTE), 25);
  assert.equal(Progress.points(p), points + tasks[1].points + fightPoints());
  assert.equal(row.completed.length, priorCompletions + 1);
  console.log(JSON.stringify({ event: 'maggot-native-ca-count-after-owned-death', local: 25, generic: 25,
    nativeDeaths: deaths.length, completions: row.completed, observedOrder: row.order,
    scope: 'real registered save/restore query and one supplied lethal PendingHit/NPCDeathTask; no disk/socket/natural fight proof' }));
});

test('the kill-count message shows the shared count when it is ahead of the saved Maggot King count', t => {
  const p = player(t), modules = maggotCountModules();
  const { Kills, Recovery, monster } = modules;
  const row = observeMaggotCounts(t, modules.tasks)(p);
  loadMaggotCountSnapshot(p, 3, 40, modules);
  emitMaggotCountLogin(p);
  assert.equal(Kills.killCount(p, monster), 40, 'the shared count stays ahead at login');
  const BossKillCount = require('../plugins/interface/BossKillCount.plugin');
  p.getPacketSender().sendVarbit(BossKillCount.FILTERED_VARBIT, 0);
  const session = enter(p), boss = session.boss;
  invulnerable(p);
  const method = new (class extends core.CombatMethod {
    type() { return core.CombatType.RANGED; }
    hits() { return []; }
  })();
  core.CombatFactory.addPendingHit(new core.PendingHit(p, boss, method,
    { damage: boss.getHitpoints(), delay: 0, rollAccuracy: false, experience: false }));
  until(() => p.getAttribute(Recovery.KILLS_ATTRIBUTE) === 4 && session.boss !== boss, 30, 'native owner death retires the boss');
  assert.equal(Kills.killCount(p, monster), 41);
  assert.deepEqual(row.messages.filter(text => text.includes('Your Maggot King kill count is:')),
    ['Your Maggot King kill count is: <col=ff0000>41</col>.'], 'one message, with the shared count');
});

test('active cache copies the lair map with its own exit tree, a clear player floor and the boss rows', () => {
  const region = readTemplateRegion((45 << 8) | 125);
  assert.ok(region, 'actual cache region45_125 loads');
  const locs = region.chunks.flat().filter(loc => loc.plane === 0)
    .map(loc => ({ id: loc.id, x: Common.data.sourceMin[0] + loc.localX, y: Common.data.sourceMin[1] + loc.localY, type: loc.type }));
  const exits = locs.filter(loc => loc.id === Common.data.exit.id);
  assert.deepEqual(exits.map(loc => [loc.x, loc.y]), [[2910, 8028]], 'the copied map carries the lair exit tree');
  assert.equal(core.ObjectDefinition.forId(Common.data.exit.id).getName(), 'Darkwood trees');
  assert.equal(locs.filter(loc => loc.id === 61994).length, 0, 'no static escape Cave in this region');
  const [chunksX, chunksY] = Common.data.instanceChunks;
  const area = new core.TemplatedInstanceArea(chunksX, chunksY);
  try {
    for (let x = 0; x < chunksX; x++) for (let y = 0; y < chunksY; y++) {
      area.setChunk(0, x, y, { sourceChunkX: (Common.data.sourceMin[0] >> 3) + x,
        sourceChunkY: (Common.data.sourceMin[1] >> 3) + y, sourcePlane: 0, rotation: 0 });
    }
    const blocked = [];
    for (let y = ARENA.minY; y <= ARENA.maxY; y++) for (let x = ARENA.minX; x <= ARENA.maxX; x++) {
      if (area.getClip(mapped(area, [x, y])) & core.RegionManager.BLOCKED_MASK) blocked.push([x, y]);
    }
    const arrival = mapped(area, Common.data.arrival);
    assert.equal(area.getClip(arrival) & core.RegionManager.BLOCKED_MASK, 0, 'the arrival tile is clear');
    console.log(JSON.stringify({ event: 'maggot-king-native-map', cache: CachePipeline.getActive().name,
      sourceMin: Common.data.sourceMin, chunks: [chunksX, chunksY], blockedFloorTiles: blocked,
      limitation: 'native copied-map/collision receipt only' }));
    assert.deepEqual(blocked, [], 'the whole player floor is walkable');
  } finally { area.destroy(); }
});

test('registered quest-gated entry reaches the separated combat arena without admitting another player', t => {
  const locked = player(t, false);
  assert.equal(enter(locked), null, 'native quest query refuses unfinished quest');
  const owner = player(t);
  const other = player(t);
  const session = enter(owner);
  const independent = enter(other);
  assert.ok(session && independent, 'registered entrance creates both solo instances');
  assert.notEqual(session.area, independent.area);
  assert.equal(session.boss.getId(), core.NpcIdentifiers.MAGGOT_KING);
  assert.equal(session.boss.getDefinition().getHitpoints(), 1500);
  assert.equal(session.boss.getDefinition().getCombatLevel(), 741);
  assert.equal(session.area.canAttack(other, session.boss), false, 'another actor cannot attack owner boss');
  assert.equal(session.area.canAttack(owner, independent.boss), false, 'owner cannot attack another instance boss');
  const wall = session.tile([2911, 8037, 0]);
  const bones = session.area.getTemplateObjects(wall).filter(object => object.getId() >= 61051 && object.getId() <= 61055);
  console.log(JSON.stringify({ event: 'maggot-king-entry-controls', questRefusal: true, solo: true,
    actualSourceMin: Common.data.sourceMin, actualArrival: Common.data.arrival,
    wallBones: bones.map(object => object.getId()) }));
  assert.ok(bones.length > 0, 'feature-absence target: entering reaches the Wiki wall-separated Maggot King arena');
  const source = [owner.getLocation().getX() - session.area.getBaseX() + Common.data.sourceMin[0],
    owner.getLocation().getY() - session.area.getBaseY() + Common.data.sourceMin[1]];
  assert.ok(source[0] >= ARENA.minX && source[0] <= ARENA.maxX && source[1] >= ARENA.minY && source[1] <= ARENA.maxY,
    'owner arrives on the four-row player floor');
});

test('ordinary ranged Attack starts boss combat and publishes the first ranged animation through native world ticks', t => {
  const owner = player(t);
  const session = enter(owner);
  assert.ok(session && !session.ended, 'real registered entry is active before attack target');
  const boss = session.boss;
  assert.equal(boss.getOwner(), owner);
  assert.equal(boss.getHitpoints(), 1500, 'live boss has its cache hitpoints');
  assert.equal(owner.getHitpoints(), 99, 'owner alive before native ticks');
  // Worn equipment/levels are supplied setup, outside the tested Attack input boundary.
  const style = core.WeaponInterfaces.CROSSBOW;
  owner.getSkillManager().setMaxLevels(core.Skill.RANGED, 99, false).setCurrentLevels(core.Skill.RANGED, 99, false);
  owner.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(core.ItemIdentifiers.RUNE_CROSSBOW, 1));
  owner.getEquipment().setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(core.ItemIdentifiers.RUNITE_BOLTS, 100));
  owner.setWeapon(style);
  owner.setFightType(style.getFightType()[0]);
  core.BonusManager.update(owner);
  owner.setNeedsPlacement(false);
  const method = core.CombatFactory.getMethod(owner);
  assert.equal(method.type(), core.CombatType.RANGED, 'real crossbow selects ranged combat');
  assert.equal(core.CombatFactory.canAttackPermission(owner, boss, false, method), core.CanAttackResponse.CAN_ATTACK);
  assert.equal(core.CombatRange.canReach(owner, method, boss), true, 'actual current scene permits the initiating shot');
  assert.equal(core.World.isPlayerSessionConnected(owner), true, 'native World sees a connected fixture actor');
  assert.equal(owner.getPrivateArea(), session.area);
  assert.equal(boss.getPrivateArea(), session.area);
  assert.ok(session.area.hasMember(owner) && session.area.entities.includes(boss), 'owner and boss are attached');
  const beforeAmmo = owner.getEquipment().get(core.Equipment.AMMUNITION_SLOT).getAmount();
  const attackClick = boss.getCurrentDefinition(owner).getActions().findIndex(action => action?.toLowerCase() === 'attack') + 1;
  assert.ok(attackClick > 0, 'active NPC definition exposes Attack');
  const animations = [];
  let bossTurns = 0;
  const nativeProcess = boss.process;
  t.mock.method(boss, 'process', function() { bossTurns++; return nativeProcess.call(this); });
  const original = boss.performAnimation;
  t.mock.method(boss, 'performAnimation', function(animation) {
    animations.push(animation.getId());
    return original.call(this, animation);
  });
  new NPCOptionPacketListener().executeOption(owner, boss.getIndex(), attackClick);
  assert.equal(owner.getCombat().getTarget(), boss, 'ordinary NPC Attack input selects the session boss');
  for (let tick = 0; tick < 8; tick++) core.World.process();
  const afterAmmo = owner.getEquipment().get(core.Equipment.AMMUNITION_SLOT).getAmount();
  assert.ok(afterAmmo < beforeAmmo, 'native player turn actually commits a crossbow shot');
  assert.ok(bossTurns > 0, 'registered boss mechanics actually processed in the observation window');
  console.log(JSON.stringify({ event: 'maggot-king-native-first-attack', animations,
    ownerHitpoints: owner.getHitpoints(), bossHitpoints: boss.getHitpoints(), ended: session.ended,
    beforeAmmo, afterAmmo, bossTurns, sourceMin: Common.data.sourceMin, arrival: Common.data.arrival,
    ownerPlacement: owner.isNeedsPlacement(), bossPlacement: boss.isNeedsPlacement(),
    ownerAttached: session.area.hasMember(owner), bossAttached: session.area.entities.includes(boss),
    ownerRegistered: owner.isRegistered(), bossRegistered: boss.isRegistered(),
    limitation: 'records real animation publication; no socket/rendering or exact retail cadence claim' }));
  assert.equal(session.ended, false, 'fight remains active at first-attack boundary');
  assert.ok(boss.getHitpoints() > 0 && boss.getHitpoints() <= 1500, 'initiated boss remains alive at observation boundary');
  assert.ok(animations.includes(RANGED_ANIMATION),
    'feature-absence symptom: initiated combat publishes the cache-backed ranged animation');
  assert.equal(boss.getCombat().getTarget(), null, 'native incoming player shots never acquire a competing boss retaliation target');
});

function input(p, action) {
  let used = false;
  p.getSession().setTurnPacketProcessor(() => { if (!used) { used = true; action(); } });
  core.World.process();
  p.getSession().setTurnPacketProcessor(() => {});
  assert.equal(used, true, 'supplied input ran in the native player input phase');
}
const EXIT_TILE = [2910, 8028, 0];
/** The lair's own Darkwood tree, copied from the map. */
function exitTree(session) {
  const tree = session.area.getTemplateObjects(session.tile(EXIT_TILE)).find(object => object.getId() === Common.data.exit.id);
  assert.ok(tree, 'the copied lair map has its exit tree');
  return tree;
}
function ticks(count) { for (let i = 0; i < count; i++) core.World.process(); }
function attack(p, npc) {
  const option = npc.getCurrentDefinition(p).getActions().findIndex(action => action?.toLowerCase() === 'attack') + 1;
  assert.ok(option > 0);
  new NPCOptionPacketListener().executeOption(p, npc.getIndex(), option);
}
function equip(p, item, weapon, ammo, fightIndex = 0) {
  p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(item, 1));
  if (ammo) p.getEquipment().setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(ammo, 5000));
  p.setWeapon(weapon);
  p.setFightType(weapon.getFightType()[fightIndex]);
  for (const skill of [core.Skill.ATTACK, core.Skill.STRENGTH, core.Skill.RANGED, core.Skill.MAGIC]) {
    p.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  }
  core.BonusManager.update(p);
  p.setNeedsPlacement(false);
}
function ranged(p) { equip(p, core.ItemIdentifiers.RUNE_CROSSBOW, core.WeaponInterfaces.CROSSBOW, core.ItemIdentifiers.RUNITE_BOLTS); }
function invulnerable(p) {
  // Full traversal's survival is supplied setup. Separate impact tests below use ordinary 99HP actors.
  p.setAttribute(Player.INFINITE_HEALTH_ATTRIBUTE, true);
}
function until(predicate, limit, description) {
  for (let i = 0; i < limit && !predicate(); i++) core.World.process();
  const passed = predicate();
  if (!passed) console.log(JSON.stringify({ event: 'maggot-native-unreached-boundary', description,
    sessions: [...Instance.sessions.values()].map(session => {
      const boss = session.boss, fight = session.fight;
      return { phase: fight?.phase, tick: fight?.tick, nextAttack: fight?.nextAttack, attacksLeft: fight?.attacksLeft,
        boss: boss && { tile: session.worldTile(boss.getLocation()), hitpoints: boss.getHitpoints() },
        owner: { tile: session.worldTile(session.player.getLocation()) } };
    }) }));
  assert.ok(passed, description);
}
/** Park the boss's own scheduler so a probe observes only what it sets up. */
function quiet(fight) { fight.nextAttack = Number.MAX_SAFE_INTEGER; }
/** Cast the next attack on the next boss tick. */
function castNext(fight) { fight.nextAttack = fight.tick + 1; }
function objectInput(p, object, option) {
  const definition = core.ObjectDefinition.forId(object.getId());
  const at = object.getLocation();
  const clickType = definition.getInteractions().findIndex(action => action?.toLowerCase() === option.toLowerCase()) + 1;
  assert.ok(clickType > 0);
  return PM.emitObjectInteraction({ player: p, object, objectId: object.getId(), definition, clickType, option,
    location: { x: at.getX(), y: at.getY(), z: at.getZ() }, handled: false });
}

test('a ranged spit poisons on the cast tick; its three bile pools appear five ticks after the cast', t => {
  const p = player(t);
  const session = enter(p);
  const fight = session.fight;
  ranged(p);
  const landing = session.tile([2913, 8035, 0]);
  p.moveTo(landing);
  p.setNeedsPlacement(false);
  input(p, () => core.PrayerHandler.activatePrayerPrayerId(p, core.PrayerHandler.PROTECT_FROM_MISSILES));
  let cast = null;
  const spit = fight.spit.bind(fight);
  t.mock.method(fight, 'spit', () => { cast = fight.tick; return spit(); });
  fight.phase = 'ranged';
  castNext(fight);
  let placed = null;
  for (let i = 0; i < 12 && placed === null; i++) {
    core.World.process();
    if (cast !== null && fight.floor.size > 0) placed = fight.tick;
  }
  assert.notEqual(cast, null, 'the spit was cast');
  assert.equal(placed - cast, 5, 'the pools are placed five ticks after the cast (impact +2, pools +3)');
  assert.ok(p.getPoisonDamage() > 0, 'the ranged spit poisoned on its cast tick');
  const pools = [...fight.floor.values()];
  assert.ok(pools.length >= 1 && pools.length <= 2, 'the impact tile is consumed by the standing player; neighbours stay');
  assert.ok(pools.every(object => object.getId() === Fight.BILE_POISON));
  assert.ok(pools.every(object => fight.neighbours(2913, 8035).some(([x, y]) => session.tile([x, y, 0]).equals(object.getLocation()))));
  assert.equal(p.getHitpoints() < 99, true, 'the pool landing on the standing player hit at once');
});

test('screech reacts to prayer, pulses on +3/+4/+5, restores defence and alternates to magic', t => {
  const p = player(t);
  const session = enter(p);
  const fight = session.fight;
  ranged(p);
  p.moveTo(session.tile([2906, 8034, 0]));
  p.setNeedsPlacement(false);
  input(p, () => core.PrayerHandler.activatePrayerPrayerId(p, core.PrayerHandler.PROTECT_FROM_MISSILES));
  fight.phase = 'ranged';
  fight.attacksLeft = 0;
  castNext(fight);
  const hpBefore = p.getHitpoints();
  const prayerBefore = p.getSkillManager().getCurrentLevel(core.Skill.PRAYER);
  until(() => fight.phase === 'screech', 3, 'the rotation ends in a screech');
  assert.equal(session.boss.getDefenceLevel(), 100, 'defence halves on the screech');
  const startTick = fight.tick;
  const messages = [];
  t.mock.method(p, 'sendMessage', text => { messages.push(text); });
  until(() => fight.tick >= startTick + 6, 8, 'six ticks of screech');
  assert.equal(fight.phase, 'magic', 'a ranged rotation is followed by magic');
  assert.equal(session.boss.getDefenceLevel(), 200, 'defence is restored at +3');
  const loss = hpBefore - p.getHitpoints();
  assert.ok(loss >= 28 && loss <= 40, `three pulses under a protection prayer total 28..40 (was ${loss})`);
  assert.ok(prayerBefore - p.getSkillManager().getCurrentLevel(core.Skill.PRAYER) >= 12, 'each pulse drains half its damage in prayer');
  assert.equal(messages.filter(text => text.includes('screech')).length <= 1, true, 'the first-pulse line is sent once');
  assert.equal(fight.screeched, true);
});

test('screech does nothing to a player without a protection prayer', t => {
  const p = player(t);
  const session = enter(p);
  const fight = session.fight;
  p.moveTo(session.tile([2906, 8034, 0]));
  p.setNeedsPlacement(false);
  fight.attacksLeft = 0;
  castNext(fight);
  const startHp = p.getHitpoints();
  until(() => fight.phase === 'screech', 3, 'screech starts');
  const startTick = fight.tick;
  until(() => fight.tick >= startTick + 6, 8, 'six ticks of screech');
  assert.equal(p.getHitpoints(), startHp, 'no pulse lands without an active protection prayer');
});

test('sticky contact follows native walking, consumes the pool, drains a combat stat and delays attacks', t => {
  const p = player(t);
  const session = enter(p);
  const fight = session.fight;
  quiet(fight);
  p.moveTo(session.tile([2912, 8035, 0]));
  p.setNeedsPlacement(false);
  const destination = session.tile([2912, 8036, 0]);
  fight.placeFloor(destination, Fight.BILE_STICKY);
  const skills = [core.Skill.ATTACK, core.Skill.STRENGTH, core.Skill.DEFENCE];
  for (const skill of skills) p.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  const beforeStats = skills.map(skill => p.getSkillManager().getCurrentLevel(skill));
  p.getCombat().setAttackDelay(10);
  input(p, () => p.getMovementQueue().requestWalk(destination));
  assert.ok(p.getLocation().equals(destination), 'native movement actually stepped onto the pool');
  ticks(1);
  assert.equal(fight.floor.has(fight.key(destination)), false, 'contact consumes the pool');
  ticks(1);
  const drains = beforeStats.map((level, i) => level - p.getSkillManager().getCurrentLevel(skills[i]));
  assert.equal(drains.filter(amount => amount > 0).length, 1, 'one of attack/strength/defence is drained');
  assert.ok(drains.reduce((a, b) => a + b, 0) >= 2 && drains.reduce((a, b) => a + b, 0) <= 4);
  assert.ok(p.getCombat().getAttackDelay() >= 8, 'the sticky acid adds one tick to the weapon delay');
  assert.ok(p.getHitpoints() >= 95 && p.getHitpoints() <= 97);
});

test('airborne standard bow Attack kills the owned larva and overwrites an existing cooldown', t => {
  const p = player(t);
  const session = enter(p);
  const fight = session.fight;
  quiet(fight);
  invulnerable(p);
  session.boss.setHitpoints(1200);
  fight.spawnLarvae();
  const larva = [...fight.larvae][0];
  assert.ok(larva, 'a larva launched');
  const [lx, ly] = session.worldTile(larva.npc.getLocation());
  assert.equal(lx, 2907, 'the first larva launches from the west anchor');
  assert.ok(ly === 8043 || ly === 8044, 'larvae spawn on the northern rows');
  assert.equal(larva.flying, true);
  p.getCombat().attack(larva.npc);
  equip(p, core.ItemIdentifiers.ELDER_MAUL, core.WeaponInterfaces.MAUL);
  assert.equal(core.CombatFactory.getMethod(p).type(), core.CombatType.MELEE,
    'an omitted subtype must not reclassify a melee weapon as an instant ranged larva attack');
  ranged(p);
  assert.equal(core.CombatFactory.getMethod(p), core.CombatFactory.RANGED_COMBAT,
    'heavy crossbow keeps its ordinary ranged method');
  equip(p, core.ItemIdentifiers.MAGIC_SHORTBOW, core.WeaponInterfaces.SHORTBOW, core.ItemIdentifiers.RUNE_ARROW);
  assert.equal(core.WeaponProfiles.ranged(p).rangedDefenceType ?? 'standard', 'standard',
    'ordinary bow inherits native standard ranged defence when its optional subtype is absent');
  p.moveTo(session.tile([2909, 8036, 0]));
  p.setNeedsPlacement(false);
  p.getCombat().setAttackDelay(20);
  const ammoBefore = p.getEquipment().get(core.Equipment.AMMUNITION_SLOT).getAmount();
  const splats = [];
  const addTickHit = larva.npc.addTickHit.bind(larva.npc);
  t.mock.method(larva.npc, 'addTickHit', hit => { splats.push(hit); return addTickHit(hit); });
  input(p, () => attack(p, larva.npc));
  assert.equal(p.getCombat().getTarget(), larva.npc, 'ordinary input retains the real target');
  assert.equal(larva.npc.getCombat().getHitQueue().hasPendingHitFrom(p), true,
    'real bow committed its no-extra-flight hit for the next native NPC reveal turn');
  assert.ok(p.getEquipment().get(core.Equipment.AMMUNITION_SLOT).getAmount() < ammoBefore,
    'the fast kill still pays real ammunition');
  assert.ok(p.getCombat().getAttackDelay() > 0 && p.getCombat().getAttackDelay() <= 4,
    'native weapon cooldown replaces the prior 20 ticks');
  ticks(1);
  assert.equal(larva.npc.getHitpoints(), 0, 'committed no-extra-flight bow hit lands on the native reveal turn');
  assert.equal(splats.length, 1, 'one splat');
  assert.equal(splats[0].getSplatType(true), 43, 'the scripted one-shot shows splat 43, as live does (60+ kills), not the weapon\'s own');
  assert.equal(splats[0].getSplatType(false), 43);
  ticks(1);
  assert.equal(fight.larvae.has(larva), false);
});

test('larvae fly to a landing row, eat carrion, heal their actual contact damage and reset after stepping off', t => {
  const p = player(t);
  const session = enter(p);
  const fight = session.fight;
  quiet(fight);
  invulnerable(p);
  session.boss.setHitpoints(1200);
  fight.spawnLarvae();
  const larva = [...fight.larvae][0];
  const spawnRow = session.worldTile(larva.npc.getLocation())[1];
  until(() => !larva.flying, 14, 'the larva lands');
  const [x, y] = session.worldTile(larva.npc.getLocation());
  assert.equal(y, larva.landingRow, 'it lands on its chosen row');
  assert.ok(y >= 8033 && y <= 8036 && y < spawnRow);
  const food = session.tile([x + larva.direction, y, 0]);
  fight.placeFloor(food, Fight.CARRION);
  const before = session.boss.getHitpoints();
  until(() => larva.npc.getLocation().equals(food), 4, 'the larva crawls onto the carrion');
  until(() => !fight.floor.has(fight.key(food)), 3, 'the carrion is eaten');
  assert.equal(session.boss.getHitpoints(), before + 1, 'eaten carrion restores 1HP');
  p.moveTo(larva.npc.getLocation().clone());
  p.setNeedsPlacement(false);
  p.setAttribute(Player.INFINITE_HEALTH_ATTRIBUTE, false);
  p.setHitpoints(99);
  const bossBefore = session.boss.getHitpoints();
  ticks(1);
  const first = 99 - p.getHitpoints();
  assert.ok(first >= 1 && first <= 3, `first contact tick deals 1..3 (was ${first})`);
  assert.equal(session.boss.getHitpoints(), bossBefore + first, 'the boss heals exactly the damage dealt');
  const mid = p.getHitpoints();
  ticks(1);
  const second = mid - p.getHitpoints();
  assert.ok(second >= 2 && second <= 4, `second contact tick deals 2..4 (was ${second})`);
  assert.ok(larva.contact >= 2);
  p.moveTo(session.tile([x, y === 8036 ? 8035 : 8036, 0]));
  p.setNeedsPlacement(false);
  ticks(1);
  assert.equal(larva.contact, 0, 'stepping off resets the escalating damage');
});

test('a fresh click on the boss on its slam tick is the punish: one 1.5x hit, previous deadline kept', t => {
  const p = player(t);
  const session = enter(p);
  const fight = session.fight;
  invulnerable(p);
  session.boss.setHitpoints(900);
  fight.phase = 'melee';
  fight.windup = true; // a melee-bound screech's walk to the player's column
  fight.row = Fight.ROWS?.melee ?? 8037;
  fight.attacksLeft = 6;
  equip(p, core.ItemIdentifiers.ELDER_MAUL, core.WeaponInterfaces.MAUL);
  for (const edge of [Fight.FLOOR.minX, Fight.FLOOR.maxX]) {
    p.moveTo(session.tile([edge, Fight.FLOOR.maxY, 0]));
    p.setNeedsPlacement(false);
    p.getCombat().setAttackDelay(30);
    fight.punishSpent = -1;
    fight.windup = true; // the slam of the previous edge ended the walk
    // Let the boss walk to the player's column on the melee row first, without casting.
    quiet(fight);
    until(() => { const [bx, by] = session.worldTile(session.boss.getLocation()); return by === 8037 && Math.abs(bx - (edge - 2)) <= 1; }, 30, 'the boss reaches the melee row');
    const beforeRows = finalDamage.length;
    let clicked = false;
    let oldDelay;
    p.getSession().setTurnPacketProcessor(() => {
      if (clicked || fight.impactCycle !== core.World.getProcessCycle()) return;
      clicked = true;
      for (const object of [...fight.floor.values()]) fight.removeFloor(object.getLocation());
      oldDelay = p.getCombat().getAttackDelay();
      attack(p, session.boss);
    });
    castNext(fight);
    until(() => clicked, 20, 'native input observes a slam tick');
    p.getSession().setTurnPacketProcessor(() => {});
    assert.ok(oldDelay > 0, 'punish actually crosses an outstanding weapon deadline');
    assert.equal(fight.punishSpent, core.World.getProcessCycle(), 'ordinary fresh Attack commits the punish');
    assert.equal(p.getCombat().getAttackDelay(), oldDelay, 'punish keeps the prior deadline');
    const parts = finalDamage.slice(beforeRows).filter(row => row.attacker === p);
    assert.ok(parts.length > 0, 'native melee really rolled a hit');
    assert.equal(parts[0].punish, true);
    assert.equal(parts[0].after, Math.floor(parts[0].before * 1.5));
    const spent = fight.punishSpent;
    ticks(1);
    assert.equal(fight.punishSpent, spent, 'a held target does not manufacture another fresh punish');
    p.getCombat().reset();
    quiet(fight);
  }
});

test('only a click on the impact tick, two ticks after the cast, is the punish: the cast tick and the ticks around it are ordinary attacks', t => {
  const p = player(t);
  const session = enter(p);
  const fight = session.fight;
  invulnerable(p);
  session.boss.setHitpoints(900);
  fight.phase = 'melee';
  fight.row = Fight.ROWS?.melee ?? 8037;
  fight.attacksLeft = 6;
  equip(p, core.ItemIdentifiers.ELDER_MAUL, core.WeaponInterfaces.MAUL);
  const outcome = {};
  for (const offset of [0, 1, 2, 3]) {
    p.moveTo(session.tile([Fight.FLOOR.minX, Fight.FLOOR.maxY, 0]));
    p.setNeedsPlacement(false);
    p.getCombat().reset();
    p.getCombat().setAttackDelay(30);
    fight.punishSpent = -1;
    fight.windup = true;
    quiet(fight);
    until(() => { const [bx, by] = session.worldTile(session.boss.getLocation()); return by === 8037 && Math.abs(bx - (Fight.FLOOR.minX - 2)) <= 1; }, 30, 'the boss reaches the melee row');
    let cast = -1;
    let clicked = false;
    p.getSession().setTurnPacketProcessor(() => {
      if (cast < 0 || clicked || core.World.getProcessCycle() !== cast + offset) return;
      clicked = true;
      for (const object of [...fight.floor.values()]) fight.removeFloor(object.getLocation());
      attack(p, session.boss);
    });
    fight.impactCycle = -1;
    castNext(fight);
    cast = core.World.getProcessCycle() + 1; // the next world tick casts
    until(() => clicked, 6, `the click at cast + ${offset}`);
    assert.equal(fight.impactCycle - 2, cast, 'the slam was cast on the predicted tick');
    outcome[offset] = fight.punishSpent === core.World.getProcessCycle();
    p.getSession().setTurnPacketProcessor(() => {});
    p.getCombat().reset();
    quiet(fight);
    ticks(4);
  }
  assert.deepEqual(outcome, { 0: false, 1: false, 2: true, 3: false });
});

test('whole1500HP encounter traverses rotations and thresholds through real ranged hits, then cleans up and retries', t => {
  const p = player(t);
  const session = enter(p);
  const boss = session.boss;
  const fight = session.fight;
  invulnerable(p);
  ranged(p);
  const phases = new Set();
  let lowest = 1500;
  const rowsBefore = finalDamage.length;
  const ammoBefore = p.getEquipment().get(core.Equipment.AMMUNITION_SLOT).getAmount();
  const method = core.CombatFactory.getMethod(p);
  assert.equal(method.type(), core.CombatType.RANGED);
  assert.equal(core.CombatFactory.canAttackPermission(p, boss, false, method), core.CanAttackResponse.CAN_ATTACK);
  assert.equal(core.CombatRange.canReach(p, method, boss), true);
  input(p, () => attack(p, boss));
  assert.equal(p.getCombat().getTarget(), boss, 'ordinary full-fight Attack holds the real boss');
  assert.equal(boss.getCombat().getHitQueue().hasPendingHitFrom(p), true, 'opening shot actually committed to the native target queue');
  assert.ok(p.getEquipment().get(core.Equipment.AMMUNITION_SLOT).getAmount() < ammoBefore);
  let allHealing = 0, controllerHealing = 0, walkInputs = 0, retargetInputs = 0;
  const setHitpoints = boss.setHitpoints;
  t.mock.method(boss, 'setHitpoints', function(value) {
    const before = this.getHitpoints();
    const result = setHitpoints.call(this, value);
    allHealing += Math.max(0, this.getHitpoints() - before);
    return result;
  });
  const heal = fight.heal;
  t.mock.method(fight, 'heal', function(amount) {
    const before = boss.getHitpoints();
    const result = heal.call(this, amount);
    controllerHealing += Math.max(0, boss.getHitpoints() - before);
    return result;
  });
  // An actual sustained input sequence: walk off a live larva to break subsequent escalating
  // contact, then reselect Attack when the walk finishes. The current hit still resolves before
  // movement in Player.process; healing and NPC/controller movement remain live.
  const fullInput = () => {
    if (boss.getHitpoints() <= 0 || Instance.sessionOf(p) !== session) return;
    phases.add(fight.phase);
    const larvae = [...fight.larvae].filter(larva => larva.npc.getHitpoints() > 0);
    if (larvae.some(larva => larva.npc.getLocation().equals(p.getLocation()))) {
      const next = [[0, -1], [0, 1], [-1, 0], [1, 0]]
        .map(([dx, dy]) => p.getLocation().transform(dx, dy, 0))
        .find(at => fight.inFloor(at) && p.getMovementQueue().canWalkTo(at)
          && !larvae.some(larva => larva.npc.getLocation().equals(at)));
      if (next) { p.getMovementQueue().requestWalk(next); walkInputs++; return; }
    }
    if (p.getCombat().getTarget() !== boss && p.getMovementQueue().getDestination() === null) {
      attack(p, boss);
      retargetInputs++;
    }
  };
  p.getSession().setTurnPacketProcessor(fullInput);
  try {
    for (let tick = 0; tick < 2400 && boss.getHitpoints() > 0; tick++) {
      phases.add(fight.phase);
      lowest = Math.min(lowest, boss.getHitpoints());
      core.World.process();
    }
  } finally { p.getSession().setTurnPacketProcessor(() => {}); }
  const rows = finalDamage.slice(rowsBefore).filter(row => row.attacker === p);
  console.log(JSON.stringify({ event: 'maggot-native-full-damage-boundary', lowest, bossHitpoints: boss.getHitpoints(),
    phases: [...phases], ammoBefore, ammoAfter: p.getEquipment().get(core.Equipment.AMMUNITION_SLOT).getAmount(),
    rolls: rows.length, positiveRolls: rows.filter(row => row.before > 0).length,
    rolled: rows.reduce((sum, row) => sum + row.before, 0), applied: rows.reduce((sum, row) => sum + (row.applied ?? 0), 0),
    appliedRows: rows.filter(row => row.applied !== null).length, targetHeld: p.getCombat().getTarget() === boss,
    ownerTile: session.worldTile(p.getLocation()), bossTile: session.worldTile(boss.getLocation()),
    bossReplyTarget: boss.getCombat().getTarget() === p, bossSize: boss.getSize(),
    allHealing, controllerHealing, walkInputs, retargetInputs }));
  assert.equal(boss.getHitpoints(), 0, 'unseeded boss health reaches death through ordinary player combat');
  for (const phase of ['ranged', 'magic', 'screech', 'melee']) assert.ok(phases.has(phase), `natural traversal saw${phase}`);
  until(() => session.boss === null, 20, 'native death dispatch ends the old controller');
  assert.equal(fight.stopped, true);
  assert.equal(fight.events.length, 0);
  assert.equal(fight.floor.size, 0);
  assert.equal(fight.larvae.size, 0);
  const kills = p.getAttribute('maggot-king:kills');
  assert.equal(kills, 1, 'native killer receives one kill credit');
  claimCorpse(p, session);
  until(() => session.boss && session.boss !== boss, 150, 'same room allows a clean retry');
  assert.equal(session.boss.getHitpoints(), 1500);
  assert.equal(session.fight.phase, 'ranged');
  console.log(JSON.stringify({ event: 'maggot-native-full-traversal', phases: [...phases], lowest, kills,
    limitation: 'bossHP/progression/attacks native; quest, equipment and player invulnerability supplied; no client/rendered or natural survival claim' }));
});

test('ordinary owned Escape removes all encounter actors and pending effects; a fresh entry works', t => {
  const p = player(t);
  const session = enter(p);
  invulnerable(p);
  session.boss.setHitpoints(250);
  session.fight.attacksLeft = 0;
  castNext(session.fight);
  until(() => session.fight.larvae.size === 4, 20, 'ending screech launches at most four larvae');
  const fight = session.fight;
  const boss = session.boss;
  const actors = [...fight.larvae].map(larva => larva.npc);
  const exit = exitTree(session);
  assert.equal(exit.getDefinition().getName(), 'Darkwood trees');
  input(p, () => assert.equal(objectInput(p, exit, 'Quick-exit'), true));
  until(() => Instance.sessionOf(p) === null, 6, 'the exit cutscene leaves the lair two ticks after the click');
  assert.equal(session.area.isDestroyed(), true);
  assert.equal(fight.stopped, true);
  assert.equal(fight.events.length, 0);
  assert.equal(fight.larvae.size, 0);
  assert.equal(fight.floor.size, 0);
  assert.equal(boss.isRegistered(), false);
  assert.ok(actors.every(npc => !npc.isRegistered()));
  const hp = p.getHitpoints();
  ticks(10);
  assert.equal(p.getHitpoints(), hp, 'departed owner receives no old-room queued damage');
  assert.ok(enter(p), 'ordinary registered entry permits retry after escape');
});

test('native paid ammunition lands in the player arena and delayed drops cannot survive a destroyed room', t => {
  const p = player(t);
  const session = enter(p);
  invulnerable(p);
  ranged(p);
  const method = core.CombatFactory.getMethod(p);
  assert.equal(core.CombatFactory.canAttackPermission(p, session.boss, false, method), core.CanAttackResponse.CAN_ATTACK);
  assert.equal(core.CombatRange.canReach(p, method, session.boss), true);
  const bossLocation = session.boss.getLocation().clone();
  const prior = new Set(core.World.getItems());
  // Finite RNG control makes one ammo-loss roll land rather than break. Real ammo/reach/actors are verified above.
  const random = t.mock.method(core.Misc, 'getRandom', maximum => maximum === 99 ? 50 : Math.floor(maximum / 2));
  input(p, () => attack(p, session.boss));
  ticks(4);
  random.mock.restore();
  const drops = core.World.getItems().filter(item => !prior.has(item) && item.getPrivateArea() === session.area
    && item.getItem().getId() === core.ItemIdentifiers.RUNITE_BOLTS);
  assert.ok(drops.length > 0, 'actual shot paid for and registered a native floor stack');
  assert.ok(drops.every(item => session.fight.inFloor(item.getPosition())), 'every captured bolt stack is on reachable player floor');
  assert.ok(session.boss.getLocation().equals(bossLocation), 'landing hook never mutates the target Location');
  const oldArea = session.area;
  // A second real shot is left in flight as the owner escapes.
  p.getCombat().setAttackDelay(0);
  input(p, () => attack(p, session.boss));
  input(p, () => objectInput(p, exitTree(session), 'Quick-exit'));
  until(() => oldArea.isDestroyed(), 6, 'the exit cutscene leaves the lair');
  ticks(8);
  assert.equal(core.World.getItems().some(item => item.getPrivateArea() === oldArea), false,
    'normal delayed ammo cannot repopulate a destroyed room or follow the owner into their new scene');
});

test('dangerous native death leaves the grave outside, returns to Vampyrium and permits retry', t => {
  const p = player(t);
  const session = enter(p);
  session.campingKills = 11; // supplied reset checkpoint, not eleven natural kills
  const fight = session.fight;
  const grave = { player: p, tile: null, feeMultiplier: 1 };
  // Direct query verifies the registered death policy; actual native death dispatch follows.
  PM.emitCustomEvent('gravestones:grave-location', grave);
  assert.deepEqual(grave.tile, { x: Common.data.outside[0], y: Common.data.outside[1], z: 0 });
  assert.equal(grave.feeMultiplier, 0.25);
  p.setHitpoints(0);
  until(() => Instance.sessionOf(p) === null, 20, 'native player death reaches the registered recovery handler');
  assert.ok(p.getLocation().equals(Common.loc(Common.data.respawn)), 'player respawns beside the Vampyrium return portal');
  assert.equal(session.area.isDestroyed(), true);
  assert.equal(fight.stopped, true);
  assert.equal(fight.events.length, 0);
  assert.equal(fight.floor.size, 0);
  assert.equal(fight.larvae.size, 0);
  until(() => !p.isDying && p.getHitpoints() > 0, 5, 'native death restoration finishes');
  p.moveTo(Common.loc(Common.data.outside));
  const retry = enter(p);
  assert.ok(retry, 'quest-complete owner may retry after dangerous death');
  assert.equal(retry.campingKills, 0, 'dangerous death retires the Camping run');
});


test('native Darkwood tree menu input walks to the lair exit and leaves', t => {
  const p = player(t);
  const session = enter(p);
  session.campingKills = 11; // supplied near-completion checkpoint; this case measures reset, not eleven kills
  invulnerable(p);
  quiet(session.fight);
  const tree = exitTree(session);
  const at = tree.getLocation();
  const definition = core.ObjectDefinition.forId(tree.getId());
  const click = definition.getInteractions().findIndex(action => action?.toLowerCase() === 'quick-exit') + 1;
  assert.ok(click > 0, 'cache exposes Quick-exit on the lair tree');
  const old = p.getLocation().clone();
  input(p, () => new ObjectActionPacketListener().executeAction(p, tree.getId(), at.getX(), at.getY(), click, 'Quick-exit'));
  until(() => Instance.sessionOf(p) === null, 40, 'actual ordinary object route reaches and operates the tree');
  assert.equal(session.area.isDestroyed(), true);
  assert.ok(p.getLocation().equals(Common.loc(Common.data.outside)));
  assert.ok(!p.getLocation().equals(old));
  const retry = enter(p);
  assert.ok(retry, 'ordinary registered entrance permits retry after leaving by the tree');
  assert.equal(retry.campingKills, 0, 'Quick-exit retires the old Camping run');
});

test('poisonous-bile walking contact removes 36 seconds from a nonboundary dose without moving the status pulse', t => {
  const p = player(t);
  const session = enter(p);
  const clock = p.getCombat().getPoisonClock();
  quiet(session.fight);
  p.moveTo(session.tile([2912, 8035, 0]));
  p.setNeedsPlacement(false);
  clock.restore({ counter: 10, ticksUntilPulse: 20 }); // supplied dose checkpoint
  const destination = session.tile([2912, 8036, 0]);
  session.fight.placeFloor(destination, Fight.BILE_POISON);
  input(p, () => p.getMovementQueue().addFirstStep(destination));
  assert.ok(p.getLocation().equals(destination));
  assert.equal(session.fight.floor.has(session.fight.key(destination)), false);
  assert.equal(clock.snapshot().ticksUntilPulse, 19, 'only the one elapsed native tick changed the shared phase');
  assert.equal(clock.secondsRemaining(), 138, '173.4 remaining seconds minus 36, displayed rounded up');
});

function ordinaryRoom(t, p) {
  const room = new core.TemplatedInstanceArea(5, 5);
  for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) {
    room.setChunk(0, x, y, { sourceChunkX: 400 + x, sourceChunkY: 400 + y, sourcePlane: 0, rotation: 0 });
  }
  room.enter(p);
  p.moveTo(room.tile(22, 18, 0));
  p.setNeedsPlacement(false);
  const at = room.tile(24, 18, 0);
  const npc = PM.spawnNpc({ id: core.NpcIdentifiers.SAND_CRAB, x: at.getX(), y: at.getY(), z: 0, owner: p, wanderRadius: 0 });
  assert.ok(npc?.isRegistered());
  npc.setScriptedMovement(true);
  npc.setMultiCombat(true);
  npc.setNeedsPlacement(false);
  room.add(npc);
  t.after(() => { if (p.getPrivateArea() === room) room.leave(p, false); room.destroy(); PM.removeNpc(npc); });
  return { room, npc };
}

test('unrelated ordinary shots keep their target snapshot and original surviving private scene after the owner leaves', t => {
  const p = player(t);
  const keeper = player(t);
  const { room, npc } = ordinaryRoom(t, p);
  room.enter(keeper);
  keeper.moveTo(room.tile(21, 18, 0));
  invulnerable(p);
  ranged(p);
  const method = core.CombatFactory.getMethod(p);
  assert.equal(core.CombatFactory.canAttackPermission(p, npc, false, method), core.CanAttackResponse.CAN_ATTACK);
  assert.equal(core.CombatRange.canReach(p, method, npc), true);
  const targetAtShot = npc.getLocation().clone();
  const prior = new Set(core.World.getItems());
  const random = t.mock.method(core.Misc, 'getRandom', maximum => maximum === 99 ? 50 : Math.floor(maximum / 2));
  input(p, () => attack(p, npc));
  p.getCombat().reset();
  // Mutate the real target's Location after launch to expose a retained reference alias.
  npc.getLocation().add(1, 0);
  assert.ok(!npc.getLocation().equals(targetAtShot));
  p.moveTo(Common.loc(Common.data.outside));
  room.leave(p, false);
  assert.equal(room.isDestroyed(), false, 'second real member keeps the original private scene alive');
  assert.equal(p.getPrivateArea(), null);
  ticks(4);
  random.mock.restore();
  const drops = core.World.getItems().filter(item => !prior.has(item) && !item.isPendingRemoval()
    && item.getItem().getId() === core.ItemIdentifiers.RUNITE_BOLTS);
  assert.equal(drops.length, 1);
  assert.equal(drops[0].getPrivateArea(), room, 'landing belongs to the original surviving scene');
  assert.ok(drops[0].getPosition().equals(targetAtShot), 'unrelated target retains its launch snapshot, with no boss redirect');
  room.leave(keeper, false);
  assert.equal(room.isDestroyed(), true);
});

test('the Dizana quiver decrement handler pays once, on the firing tick, and drops the bolt on landing', t => {
  const p = player(t);
  const session = enter(p);
  invulnerable(p);
  ranged(p);
  p.getEquipment().setItem(core.Equipment.CAPE_SLOT, new core.Item(core.ItemIdentifiers.DIZANAS_QUIVER, 1));
  // Incompatible worn arrows force the native crossbow to use the actual registered quiver source.
  p.getEquipment().setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(core.ItemIdentifiers.RUNE_ARROW, 500));
  p.setAttribute('dizanas-quiver', { id: core.ItemIdentifiers.RUNITE_BOLTS, amount: 100 });
  core.BonusManager.update(p);
  const original = PM.decrementRangedAmmo;
  const calls = [];
  t.mock.method(PM, 'decrementRangedAmmo', function(who, position, amount, delay) {
    const handled = original.call(PM, who, position, amount, delay);
    if (who === p) calls.push({ handled, position: position.clone(), amount, delay });
    return handled;
  });
  const random = t.mock.method(core.Misc, 'getRandom', maximum => maximum === 99 ? 50 : Math.floor(maximum / 2));
  const prior = new Set(core.World.getItems());
  input(p, () => attack(p, session.boss));
  p.getCombat().reset();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].handled, true, 'the real installed quiver handler consumed the decrement route');
  assert.equal(calls[0].amount, 1);
  assert.ok(calls[0].delay > 0);
  assert.equal(p.getAttribute('dizanas-quiver').amount, 99, 'taken when the shot is fired, like worn ammunition');
  assert.equal(p.getEquipment().get(core.Equipment.AMMUNITION_SLOT).getAmount(), 500, 'Factory fallback did not touch worn arrows');
  ticks(calls[0].delay);
  random.mock.restore();
  assert.equal(p.getAttribute('dizanas-quiver').amount, 99, 'one cost, not custom plus Factory cost');
  assert.equal(calls.length, 1);
  const drops = core.World.getItems().filter(item => !prior.has(item) && !item.isPendingRemoval()
    && item.getPrivateArea() === session.area && item.getItem().getId() === core.ItemIdentifiers.RUNITE_BOLTS);
  assert.equal(drops.reduce((sum, item) => sum + item.getItem().getAmount(), 0), 1);
  assert.ok(drops.every(item => session.fight.inFloor(item.getPosition())), 'custom handler receives the location snapshot too');
});

test('real twin crush attacks boost only the first splat and first defence roll; other actors remain ordinary', t => {
  const p = player(t);
  const q = player(t);
  // Select attack-count inputs before both Fight constructors, as well as later damage rolls.
  // Real entry/World rotations must still reach the joint melee boundary within the same 75 turns.
  const random = t.mock.method(Math, 'random', () => 0.5);
  const session = enter(p);
  const other = enter(q);
  invulnerable(p); invulnerable(q);
  session.boss.setHitpoints(900); other.boss.setHitpoints(900); // supplied threshold checkpoints
  for (const f of [session.fight, other.fight]) { f.phase = 'melee'; f.row = 8037; f.attacksLeft = 6; quiet(f); }
  until(() => [session, other].every(x => x.worldTile(x.boss.getLocation())[1] === 8037), 20, 'both bosses reach the melee row');
  for (const f of [session.fight, other.fight]) castNext(f);
  for (const who of [p, q]) equip(who, core.ItemIdentifiers.TORAGS_HAMMERS, core.WeaponInterfaces.WARHAMMER);
  const fight = session.fight;
  assert.equal(core.CombatFactory.getMethod(p).type(), core.CombatType.MELEE);
  assert.equal(p.getFightType().getBonusType(), 2, 'real crush style');
  const originalAccuracy = core.AccuracyFormulasDpsCalc.rollAccuracy;
  const forced = t.mock.method(core.AccuracyFormulasDpsCalc, 'rollAccuracy', function(attacker, target, ...args) {
    const actual = originalAccuracy.call(this, attacker, target, ...args);
    // Retain the real defence-roll producer; select two successful outcomes to exercise nonzero first/second splats.
    return (attacker === p && target === session.boss) || (attacker === q && target === other.boss) ? true : actual;
  });
  const startDamage = finalDamage.length;
  const startDefence = defenceRolls.length;
  let clicked = false, otherClicked = false;
  assert.equal(core.CombatFactory.validTarget(q, other.boss), true, 'other actor has a live valid own-session target');
  assert.equal(core.CombatFactory.canAttackPermission(q, other.boss, false, core.CombatFactory.getMethod(q)),
    core.CanAttackResponse.CAN_ATTACK);
  assert.equal(session.area.canAttack(q, session.boss), false, 'owner area independently refuses another actor');
  assert.equal(core.CombatFactory.canAttackPermission(q, session.boss, false, core.CombatFactory.getMethod(q)),
    core.CanAttackResponse.INVALID_TARGET, 'native cross-private-scene validation refuses the foreign target before area policy');
  p.getCombat().setAttackDelay(30);
  p.getSession().setTurnPacketProcessor(() => {
    if (clicked || fight.impactCycle !== core.World.getProcessCycle()) return;
    clicked = true;
    attack(p, session.boss);
  });
  // Each actor supplies input in its own native turn; rotating PID must not decide whether
  // the negative control commits before its damage/accuracy observers are inspected.
  q.getSession().setTurnPacketProcessor(() => {
    if (otherClicked || fight.impactCycle !== core.World.getProcessCycle()) return;
    otherClicked = true;
    // Held-target setup does not manufacture a fresh NPC menu click stamp.
    q.getCombat().setAttackDelay(0);
    q.getCombat().attack(other.boss);
  });
  try { until(() => clicked && otherClicked, 20, 'extension tick receives each actor input on its own native turn'); }
  finally {
    p.getSession().setTurnPacketProcessor(() => {});
    q.getSession().setTurnPacketProcessor(() => {});
    forced.mock.restore(); random.mock.restore();
  }
  const parts = finalDamage.slice(startDamage).filter(row => row.attacker === p);
  assert.equal(parts.length, 2, 'installed ordinary twin-weapon method rolled both real splats');
  assert.ok(parts.every(row => row.before > 0), 'selected successful native damage rolls are nonzero');
  assert.equal(parts[0].after, Math.floor(parts[0].before * 1.5));
  assert.equal(parts[1].after, parts[1].before, 'second splat gets no bonus');
  const rolls = defenceRolls.slice(startDefence).filter(row => row.attacker === p);
  assert.equal(rolls.length, 2);
  assert.equal(rolls[0].after, rolls[0].before * 0.15);
  assert.equal(rolls[1].after, rolls[1].before, 'second independent crush accuracy roll is ordinary');
  const negative = finalDamage.slice(startDamage).filter(row => row.attacker === q);
  assert.equal(negative.length, 2);
  assert.ok(negative.every(row => !row.punish && row.after === row.before));
});


test('native object lookup rejects another session exit tree', t => {
  const p = player(t), q = player(t);
  const session = enter(p), other = enter(q);
  invulnerable(p); invulnerable(q);
  quiet(session.fight); quiet(other.fight);
  input(p, () => objectInput(p, exitTree(other), 'Quick-exit'));
  ticks(4);
  assert.equal(Instance.sessionOf(p), session, 'a foreign private object cannot operate the owner exit');
  assert.equal(Instance.sessionOf(q), other);
});

test('native incoming-hit auto-retaliation and a held target never mint a fresh extension punish', t => {
  const p = player(t);
  const session = enter(p);
  invulnerable(p);
  ranged(p); // the opening phase permits ranged, so native permission can retain the retaliation target
  p.setAutoRetaliate(true);
  p.getCombat().reset();
  const random = t.mock.method(Math, 'random', () => 0.99);
  // Supplied incoming blow, but PendingHit landing and CombatFactory retaliation scheduling are native.
  session.fight.blow('control', 'melee', null, 1);
  until(() => p.getCombat().getTarget() === session.boss, 5, 'actual incoming hit schedules auto-retaliation');
  random.mock.restore();
  assert.equal(session.fight.clickCycle, -1, 'retaliation was never an NPC menu click');
  const fight = session.fight;
  quiet(fight);
  session.boss.setHitpoints(900); // supplied phase checkpoint
  fight.phase = 'melee'; fight.row = 8037; fight.attacksLeft = 6;
  equip(p, core.ItemIdentifiers.ELDER_MAUL, core.WeaponInterfaces.MAUL);
  p.getCombat().setAttackDelay(30);
  const spent = session.fight.punishSpent;
  until(() => session.worldTile(session.boss.getLocation())[1] === 8037, 20, 'the boss reaches the melee row');
  castNext(fight);
  until(() => fight.impactCycle === core.World.getProcessCycle(), 6, 'a slam happens while the target is held');
  assert.equal(p.getCombat().getTarget(), session.boss);
  assert.equal(session.fight.punishSpent, spent, 'retaliation target cannot cross the weapon deadline as a fresh click');
  assert.ok(p.getCombat().getAttackDelay() > 0);
  assert.equal(session.fight.clickCycle, -1);
});

test('native encounter death claims deferred generic loot after session markers clear, while another same-ID NPC still drops', t => {
  const p = player(t), session = enter(p), boss = session.boss;
  invulnerable(p);
  ranged(p);
  const claims = [], generated = [], deaths = [];
  const beforeCount = { player: p, monster: 'Maggot King', total: null };
  PM.emitCustomEvent('combat-achievements:count', beforeCount);
  assert.equal(typeof beforeCount.total, 'number', 'registered native achievement counter owns this boss');
  const observer = PM.createApi('MaggotDeferredLootControl');
  observer.onCustomEvent('npc-drops:claim', event => {
    if (event.killer === p) claims.push({ npc: event.npc, handled: event.handled, sessionMarker: event.npc.__maggotKingSession });
  });
  observer.onCustomEvent('npc-drops:generated', event => {
    if (event.player === p) generated.push({ npc: event.npc, drops: event.drops });
  });
  observer.onNpcDeath(event => { if (event.killer === p) deaths.push(event); });
  const random = t.mock.method(Math, 'random', () => 0); // select the existing elite tertiary on an unclaimed generic death
  try {
    // Supplied lethal damage; PendingHit, native queue, killer attribution and NPCDeathTask are real.
    core.CombatFactory.addPendingHit(new core.PendingHit(p, boss, core.CombatFactory.RANGED_COMBAT,
      { damage: 1500, delay: 0, rollAccuracy: false, experience: false }));
    until(() => deaths.some(event => event.npc === boss), 25, 'actual native boss death completes all observers');
    assert.equal(boss.getHitpoints(), 0);
    assert.equal(boss.getMaxHitpoints(), 1500);
    assert.equal(boss.__maggotKingSession, null, 'the controller marker was cleared before the late drop observer');
    assert.equal(p.getAttribute('maggot-king:kills'), 1, 'native killer/recovery credit is preserved');
    const afterCount = { player: p, monster: 'Maggot King', total: null };
    PM.emitCustomEvent('combat-achievements:count', afterCount);
    assert.equal(afterCount.total, beforeCount.total + 1, 'native death still reaches the achievement counter exactly once');
    const claim = claims.find(event => event.npc === boss);
    assert.ok(claim);
    assert.equal(claim.handled, true);
    assert.equal(claim.sessionMarker, null);
    assert.equal(generated.some(event => event.npc === boss), false, 'generic roller/generated path was not entered');
    assert.equal(core.World.getItems().some(item => item.getPrivateArea() === session.area), false,
      'the deferred reward slice creates no inaccessible or reachable ground loot');
    claimCorpse(p, session);
    until(() => session.boss && session.boss !== boss, 150, 'ordinary same-room combat retry remains available');
    assert.equal(session.boss.getHitpoints(), 1500);

    const at = p.getLocation().clone();
    const other = PM.spawnNpc({ id: core.NpcIdentifiers.MAGGOT_KING, x: at.getX(), y: at.getY(), z: at.getZ(),
      owner: p, wanderRadius: 0 });
    assert.ok(other?.isRegistered());
    other.__skipDefaultRespawn = true; // keep this unrelated drop control from scheduling a separate generic respawn
    session.area.add(other);
    assert.equal(other.__maggotKingSession, undefined, 'the unrelated same-ID actor is not a session boss');
    ticks(1); // complete native placement before the supplied hit
    core.CombatFactory.addPendingHit(new core.PendingHit(p, other, core.CombatFactory.RANGED_COMBAT,
      { damage: 1500, delay: 0, rollAccuracy: false, experience: false }));
    until(() => deaths.some(event => event.npc === other), 25, 'unrelated native death completes');
    assert.equal(claims.find(event => event.npc === other)?.handled, false, 'same NPC id alone does not suppress drops');
    assert.ok(generated.some(event => event.npc === other && event.drops.length > 0), 'actual generic tertiary roll still executes');
    assert.ok(core.World.getItems().some(item => item.getPrivateArea() === session.area && !item.isPendingRemoval()),
      'unrelated generic death still places real loot');
    assert.equal(p.getAttribute('maggot-king:kills'), 1, 'unrelated same-ID death does not count as this session encounter');

    session.area.leave(p, false);
    const late = { killer: p, npc: boss, npcId: core.NpcIdentifiers.MAGGOT_KING, damagers: [p], handled: false };
    PM.emitCustomEvent('npc-drops:claim', late);
    assert.equal(late.handled, true, 'original actor identity survives complete session closure too');
  } finally { random.mock.restore(); }
});

test('native poisonous-bile walking exhaustion delivers one end line through the real Effect', t => {
  const p = player(t), session = enter(p), clock = p.getCombat().getPoisonClock(), lines = [];
  quiet(session.fight); // bounded isolation of concurrent spit/affliction, not a controller bypass
  p.moveTo(session.tile([2912, 8035, 0]));
  p.setNeedsPlacement(false);
  clock.restore({ counter: 2, ticksUntilPulse: 20 }); // supplied short-dose checkpoint from the review
  t.mock.method(p, 'sendMessage', line => lines.push(line));
  const destination = session.tile([2912, 8036, 0]);
  session.fight.placeFloor(destination, Fight.BILE_POISON);
  input(p, () => p.getMovementQueue().addFirstStep(destination));
  assert.ok(p.getLocation().equals(destination));
  assert.equal(session.fight.floor.has(session.fight.key(destination)), false);
  assert.equal(clock.getCounter(), 0, 'real area floor processing exhausted the dose synchronously');
  ticks(2);
  const ends = () => lines.filter(line => line === '<col=7f007f>Your poison resistance has worn off.</col>');
  assert.equal(ends().length, 1);
  ticks(35);
  assert.equal(ends().length, 1, 'later native task turns do not duplicate expiry');
});

// Existing eggs are supplied. These cases do not exercise the unresolved corpse acquisition roll.
const EGG_POP_CASES = [
  ['base', 'MAGGOT_EGG', 3000], ['sickly', 'MAGGOT_EGG_3', 2500],
  ['warm', 'MAGGOT_EGG_5', 1250], ['pulsating', 'MAGGOT_EGG_7', 500],
  ['wriggling', 'MAGGOT_EGG_9', 10], ['writhing', 'MAGGOT_EGG_11', 2],
];

function eggPlayer(t) {
  const p = player(t);
  // Supplied clear overworld standing: the shared entry helper starts on the solid trees.
  const origin = p.getLocation(), candidates = [];
  for (let radius = 1; radius <= 4; radius++) {
    for (const [dx, dy] of [[-radius, 0], [radius, 0], [0, -radius], [0, radius]]) candidates.push(origin.transform(dx, dy, 0));
  }
  const standing = candidates.find(at => !core.RegionManager.blocked(at, null)
    && [[-1, 0], [1, 0], [0, -1], [0, 1]].some(([dx, dy]) => !core.RegionManager.blocked(at.transform(dx, dy, 0), null)));
  assert.ok(standing, 'loaded native map supplies clear owner and follower standing');
  p.moveTo(standing);
  core.World.process();
  assert.equal(p.isNeedsPlacement(), false);
  assert.equal(core.RegionManager.blocked(p.getLocation(), null), false);
  return p;
}

function popEgg(p, id, slot) {
  const action = core.CacheDefinitions.getItem(id).inventoryActions.findIndex(option => option === 'Pop');
  assert.equal(action, 0, 'current native cache exposes Pop as the first inventory action');
  let handled;
  input(p, () => { handled = ItemActionPacketListener.handleAction(p, core.Inventory.INTERFACE_ID, id, slot, action + 1); });
  return handled;
}

function releaseFixturePet(p) {
  PM.emitCustomEvent('pets:release', { player: p, npc: p.getAttribute('pets:current') });
  core.World.process();
}

for (const [kind, key, denominator] of EGG_POP_CASES) {
  test(`native ${kind} egg Pop consumes one unit on each side of the published 1/${denominator} threshold`, t => {
    const p = eggPlayer(t);
    const id = core.ItemIdentifiers[key], petId = core.ItemIdentifiers.MAGGOT_MARQUESS;
    const inventory = p.getInventory();
    inventory.setItem(0, new core.Item(id, 2)); // supplied stack, not a corpse reward
    const random = t.mock.method(Math, 'random', () => (1 + 1e-8) / denominator);
    try {
      assert.equal(popEgg(p, id, 0), true);
      assert.equal(inventory.getAmount(id), 1, 'one failed Pop consumes exactly one egg');
      const before = { player: p, itemId: petId, owns: false };
      PM.emitCustomEvent('pets:owns', before);
      assert.equal(before.owns, false, 'a roll just above the published threshold gives no pet');
      random.mock.restore();
      const success = t.mock.method(Math, 'random', () => (1 - 1e-8) / denominator);
      try { assert.equal(popEgg(p, id, 0), true); }
      finally { success.mock.restore(); }
      assert.equal(inventory.getAmount(id), 0, 'the successful Pop consumes the last egg');
      core.World.process();
      const after = { player: p, itemId: petId, owns: false };
      PM.emitCustomEvent('pets:owns', after);
      assert.equal(after.owns, true, 'registered native pet consumer records ownership');
      const current = { player: p, pet: null };
      PM.emitCustomEvent('pets:current', current);
      assert.ok(current.pet?.isRegistered(), 'native pet consumer supplies the actual follower');
      assert.equal(current.pet.getOwner(), p);
      assert.equal(current.pet.getId(), core.NpcIdentifiers.MAGGOT_MARQUESS);
      assert.ok(p.getAttribute('clog.items')?.[petId] >= 1, 'native pet consumer records collection-log ownership');
      assert.equal(inventory.getAmount(petId), 0, 'the follower is not also delivered as an inventory item');
      let stale;
      input(p, () => { stale = ItemActionPacketListener.handleAction(p, core.Inventory.INTERFACE_ID, id, 0, 1); });
      assert.equal(stale, false, 'repeating the consumed last-unit click cannot roll another award');
      assert.equal(p.getAttribute('pets:current'), current.pet);
    } finally {
      random.mock.restore();
      releaseFixturePet(p);
    }
  });
}

test('native egg Pop refuses stale slots, another container and placeholder copies without consuming an egg', t => {
  const p = eggPlayer(t), inventory = p.getInventory(), id = core.ItemIdentifiers.MAGGOT_EGG;
  inventory.setItem(0, new core.Item(id, 1));
  inventory.setItem(1, new core.Item(core.ItemIdentifiers.BRONZE_DAGGER, 1));
  let handled;
  input(p, () => { handled = ItemActionPacketListener.handleAction(p, core.Inventory.INTERFACE_ID, id, 1, 1); });
  assert.equal(handled, false);
  assert.equal(inventory.getAmount(id), 1, 'wrong slot does not consume the actual stack');
  inventory.setItem(0, new core.Item(core.ItemIdentifiers.BRONZE_DAGGER, 1));
  input(p, () => { handled = ItemActionPacketListener.handleAction(p, core.Inventory.INTERFACE_ID, id, 0, 1); });
  assert.equal(handled, false);
  assert.equal(inventory.getAmount(core.ItemIdentifiers.BRONZE_DAGGER), 2, 'stale item ID does not consume its replacement');
  const placeholder = core.ItemIdentifiers.MAGGOT_EGG_2;
  inventory.setItem(0, new core.Item(placeholder, 1));
  input(p, () => ItemActionPacketListener.handleAction(p, core.Inventory.INTERFACE_ID, placeholder, 0, 1, 'Pop'));
  assert.equal(inventory.getAmount(placeholder), 1, 'a display-name copy cannot stand in for a real egg subtype');
  const slot = core.Equipment.AMMUNITION_SLOT;
  p.getEquipment().setItem(slot, new core.Item(id, 1)); // malformed equipment-context negative, not a wearable egg
  input(p, () => { handled = ItemActionPacketListener.handleAction(p, core.Equipment.INVENTORY_INTERFACE_ID, id, slot, 1, 'Pop'); });
  assert.equal(handled, false);
  assert.equal(p.getEquipment().get(slot).getAmount(), 1);
});

test('native pet duplicate refusal consumes a successful egg roll without refund or duplicate delivery', t => {
  const p = eggPlayer(t), id = core.ItemIdentifiers.MAGGOT_EGG_11, petId = core.ItemIdentifiers.MAGGOT_MARQUESS;
  const random = t.mock.method(Math, 'random', () => 0);
  const awards = [], emit = PM.emitCustomEvent.bind(PM);
  t.mock.method(PM, 'emitCustomEvent', (name, event) => {
    const result = emit(name, event);
    if (name === 'pets:award' && event.player === p && event.source === 'Maggot egg') awards.push(event.awarded);
    return result;
  });
  p.getInventory().setItem(0, new core.Item(id, 2));
  try {
    assert.equal(popEgg(p, id, 0), true);
    core.World.process();
    const first = p.getAttribute('pets:current');
    assert.ok(first?.isRegistered());
    const owned = [...p.getAttribute('pets.owned')];
    assert.equal(popEgg(p, id, 0), true);
    core.World.process();
    assert.equal(p.getInventory().getAmount(id), 0, 'duplicate native award refusal does not refund or reopen the egg roll');
    assert.equal(p.getAttribute('pets:current'), first);
    assert.deepEqual(p.getAttribute('pets.owned'), owned);
    assert.equal(p.getInventory().getAmount(petId), 0);
    assert.deepEqual(awards, [true, false], 'the real native duplicate refusal does not reopen either consumed roll');
  } finally {
    random.mock.restore();
    releaseFixturePet(p);
  }
});

for (const eggCount of [1, 2]) {
  test(`egg Pop with another native follower and a full pack preserves the ${eggCount === 1 ? 'freed-slot pet item' : 'insured full-pack recovery'} outcome`, t => {
    const p = eggPlayer(t), inventory = p.getInventory(), id = core.ItemIdentifiers.MAGGOT_EGG_11;
    const petId = core.ItemIdentifiers.MAGGOT_MARQUESS;
    const existing = { player: p, itemId: core.ItemIdentifiers.PET_CHAOS_ELEMENTAL, source: 'supplied follower setup', awarded: false };
    PM.emitCustomEvent('pets:award', existing); // native award, not a fabricated follower flag
    assert.equal(existing.awarded, true);
    core.World.process();
    const follower = p.getAttribute('pets:current');
    assert.ok(follower?.isRegistered());
    assert.equal(follower.getOwner(), p);
    inventory.setItem(0, new core.Item(id, eggCount));
    for (let slot = 1; slot < inventory.capacity(); slot++) inventory.setItem(slot, new core.Item(core.ItemIdentifiers.BRONZE_DAGGER, 1));
    assert.equal(inventory.isFull(), true);
    const messages = [], send = p.sendMessage.bind(p);
    t.mock.method(p, 'sendMessage', (...args) => { messages.push(args[0]); return send(...args); });
    const random = t.mock.method(Math, 'random', () => 0); // selected successful published egg outcome
    try {
      assert.equal(popEgg(p, id, 0), true);
      core.World.process();
      assert.equal(inventory.getAmount(id), eggCount - 1);
      assert.equal(p.getAttribute('pets:current'), follower, 'the existing native follower is not replaced');
      const owns = { player: p, itemId: petId, owns: false };
      PM.emitCustomEvent('pets:owns', owns);
      assert.equal(owns.owns, true, 'native ownership/insurance records the new pet even if delivery has no slot');
      assert.ok(p.getAttribute('clog.items')?.[petId] >= 1);
      assert.equal(inventory.getAmount(petId), eggCount === 1 ? 1 : 0);
      assert.equal(core.World.getItems().some(item => item.getOwner() === p.getUsername() && item.getItem().getId() === petId), false,
        'the egg handler does not bypass native pet delivery by spawning an extra ground copy');
      if (eggCount === 2) assert.ok(messages.some(message => message.includes('Probita can help.')), 'native full-pack recovery feedback is retained');
      else assert.ok(messages.includes('You feel something weird sneaking into your backpack.'));
    } finally {
      random.mock.restore();
      releaseFixturePet(p);
    }
  });
}


// IF_BUTTON2 is widget op2; native cache script7779 resolves it to item action1 (Pop).
function nativeBackpackPopFrame(id, slot) {
  const frame = Buffer.alloc(9);
  frame[0] = ClientPacketId.IF_BUTTON2;
  frame.writeInt32BE(MAIN_INVENTORY_WIDGET_UID, 1);
  frame.writeUInt16BE(slot, 5);
  frame.writeUInt16BE(id, 7);
  return frame;
}

for (const [kind, key, denominator] of EGG_POP_CASES) {
  test(`decoded native backpack ${kind} egg Pop crosses the published threshold through the real turn dispatcher`, async t => {
    const p = eggPlayer(t), inventory = p.getInventory(), id = core.ItemIdentifiers[key];
    const petId = core.ItemIdentifiers.MAGGOT_MARQUESS;
    const connection = new ClientConnection(p.getSession().getChannel());
    connection.player = p;
    const seen = [], emit = PM.emitItemAction.bind(PM);
    t.mock.method(PM, 'emitItemAction', event => {
      if (event.player === p) seen.push({ interfaceId: event.interfaceId, slot: event.slot,
        itemId: event.itemId, clickType: event.clickType, option: event.option });
      return emit(event);
    });
    inventory.setItem(0, new core.Item(id, 2)); // supplied eggs, not a corpse reward
    const currentAction = core.CacheDefinitions.getItem(id).inventoryActions[0];
    assert.equal(currentAction, 'Pop');
    const packets = decodeClientPackets(nativeBackpackPopFrame(id, 0));
    assert.deepEqual(packets, [{ type: 'widget_action', widgetId: MAIN_INVENTORY_WIDGET_UID,
      groupId: 149, childId: 0, buttonNum: 2, slot: 0, itemId: id }]);
    p.getSession().setTurnPacketProcessor(() => connection.processTurnPackets());
    let random = t.mock.method(Math, 'random', () => (1 + 1e-8) / denominator);
    try {
      await connection.dispatch(packets);
      assert.equal(inventory.getAmount(id), 2, 'decoded click waits for the real player input turn');
      core.World.process();
      assert.equal(inventory.getAmount(id), 1, 'ordinary native backpack failure consumes exactly one');
      const absent = { player: p, itemId: petId, owns: false };
      PM.emitCustomEvent('pets:owns', absent);
      assert.equal(absent.owns, false);
      random.mock.restore();
      random = t.mock.method(Math, 'random', () => (1 - 1e-8) / denominator);
      await connection.dispatch(decodeClientPackets(nativeBackpackPopFrame(id, 0)));
      core.World.process();
      assert.equal(inventory.getAmount(id), 0, 'ordinary native backpack success consumes exactly one');
      const owned = { player: p, itemId: petId, owns: false };
      PM.emitCustomEvent('pets:owns', owned);
      assert.equal(owned.owns, true);
      const pet = p.getAttribute('pets:current');
      assert.ok(pet?.isRegistered());
      assert.equal(pet.getOwner(), p);
      assert.equal(pet.getId(), core.NpcIdentifiers.MAGGOT_MARQUESS);
      assert.ok(p.getAttribute('clog.items')?.[petId] >= 1);
      assert.equal(inventory.getAmount(petId), 0);
      assert.deepEqual(seen, Array.from({ length: 2 }, () => ({ interfaceId: MAIN_INVENTORY_WIDGET_UID,
        slot: 0, itemId: id, clickType: 1, option: 'Pop' })), 'actual widget UID/action reaches the registered handler');
      await connection.dispatch(decodeClientPackets(nativeBackpackPopFrame(id, 0)));
      core.World.process();
      assert.equal(seen.length, 2, 'stale native last-unit repeat never reaches the item handler');
      assert.equal(p.getAttribute('pets:current'), pet);
    } finally {
      random.mock.restore();
      p.getSession().setTurnPacketProcessor(() => {});
      releaseFixturePet(p);
    }
  });
}

function nativeBurnState(target) {
  const query = { target, remaining: null, stacks: null };
  PM.emitCustomEvent('combat:burn-remaining', query);
  assert.equal(typeof query.remaining, 'number', 'registered shared burn consumer answers');
  assert.equal(typeof query.stacks, 'number');
  return query;
}

function fireFixture(t) {
  const p = player(t), session = enter(p);
  invulnerable(p);
  p.getSkillManager().setMaxLevels(core.Skill.MAGIC, 99, false).setCurrentLevels(core.Skill.MAGIC, 99, false);
  p.getCombat().reset();
  session.fight.nextAttack = 1000; // isolate the supplied cast/burn probe from competing boss attacks
  const connection = new ClientConnection(p.getSession().getChannel());
  connection.player = p;
  p.getSession().setTurnPacketProcessor(() => connection.processTurnPackets());
  const resolved = [], emit = PM.emitCombatHitResolved.bind(PM);
  t.mock.method(PM, 'emitCombatHitResolved', event => {
    if (event.attacker === p) resolved.push(event);
    return emit(event);
  });
  t.after(() => p.getSession().setTurnPacketProcessor(() => {}));
  return { p, session, boss: session.boss, connection, resolved };
}

async function nativeFireCast(f, spell, accuracyScale = 1000000) {
  const key = Object.keys(core.CombatSpells).find(name => core.CombatSpells[name] === spell);
  assert.ok(key, 'native spell identity has its canonical definition');
  const name = key.split('_').map(word => word[0] + word.slice(1).toLowerCase()).join(' ');
  const widget = core.CacheDefinitions.getSpellByName(name);
  assert.ok(widget, 'active cache resolves the actual selected spell widget');
  const required = spell.itemsRequired(f.p);
  for (const rune of required) f.p.getInventory().add(rune.clone(), false); // supplied runes
  const before = required.map(rune => f.p.getInventory().getAmount(rune.getId()));
  const frame = Buffer.alloc(12);
  frame[0] = ClientPacketId.OPNPC_T;
  frame.writeUInt16BE(f.boss.getIndex(), 1);
  frame.writeUInt32LE(widget.widgetId, 3);
  frame.writeUInt16BE(65535, 7);
  frame[9] = (65535 + 128) & 255; frame[10] = 65535 >>> 8; frame[11] = 128;
  const packets = decodeClientPackets(frame);
  assert.deepEqual(packets, [{ type: 'spell_on_npc', targetIndex: f.boss.getIndex(),
    spellWidget: widget.widgetId, spellChild: 65535, spellItemId: 65535 }]);
  const start = f.resolved.length;
  await f.connection.dispatch(packets);
  assert.deepEqual(required.map(rune => f.p.getInventory().getAmount(rune.getId())), before,
    'decoded cast waits for the actual input turn before rune payment');
  for (let turn = 0; turn < 18 && f.resolved.length === start; turn++) {
    // Focused native accuracy setup, not a replacement PendingHit or damage/RNG oracle.
    core.AccuracyFormulasDpsCalc.withAccuracyScale(accuracyScale, () => core.World.process());
  }
  assert.equal(f.resolved.length, start + 1, 'one real queued spell reaches the native impact event');
  const hit = f.resolved.at(-1).hit;
  assert.equal(hit.getSpell(), spell, 'the launched spell identity survives native manual-cast reset');
  assert.equal(hit.getCombatMethod().type(), core.CombatType.MAGIC);
  assert.equal(f.p.getCombat().getCastSpell(), null, 'native hand cast clears active selection');
  for (let i = 0; i < required.length; i++) {
    assert.equal(f.p.getInventory().getAmount(required[i].getId()), before[i] - required[i].getAmount(), 'one rune cost');
  }
  return hit;
}

for (const key of ['FIRE_STRIKE', 'FIRE_BOLT', 'FIRE_BLAST', 'FIRE_WAVE', 'FIRE_SURGE']) {
  test(`decoded native ${key} impact adds a shared five-damage burn after manual-cast selection clears`, async t => {
    const f = fireFixture(t), random = t.mock.method(Math, 'random', () => 0.5);
    try {
      assert.equal(nativeBurnState(f.boss).stacks, 0);
      const hit = await nativeFireCast(f, core.CombatSpells[key]);
      assert.equal(hit.isAccurate(), true, 'supplied accuracy/RNG passes the real native roll');
      assert.ok(hit.getTotalDamage() > 0);
      assert.deepEqual(nativeBurnState(f.boss), { target: f.boss, remaining: 5, stacks: 1 });
      const xp = f.p.getSkillManager().getExperience(core.Skill.MAGIC);
      let hp = f.boss.getHitpoints();
      const pulses = [];
      for (let i = 0; i < 26; i++) {
        ticks(1);
        const after = f.boss.getHitpoints();
        if (after < hp) pulses.push({ cycle: core.World.getProcessCycle(), damage: hp - after });
        hp = after;
      }
      assert.equal(pulses.length, 5);
      assert.deepEqual(pulses.map(pulse => pulse.damage), [1, 1, 1, 1, 1]);
      assert.deepEqual(pulses.slice(1).map((pulse, i) => pulse.cycle - pulses[i].cycle), [4, 4, 4, 4]);
      assert.equal(nativeBurnState(f.boss).stacks, 0);
      assert.equal(nativeBurnState(f.boss).remaining, 0);
      assert.equal(f.p.getSkillManager().getExperience(core.Skill.MAGIC), xp, 'burn pulses do not award spell XP again');
      assert.equal(f.resolved.length, 1, 'status pulses do not reenter ordinary attack resolution');
      assert.equal(f.boss.getCombat().getLastDamager(), f.p, 'native burn attribution retains the owner');
    } finally { random.mock.restore(); }
  });
}

test('decoded fire splash and accurate nonfire spell do not create encounter burn stacks', async t => {
  // AFTER028 ended after actor48's placement without per-case TAP; source order suggests this
  // case, not an allocation stack. Scalars locate the boundary without changing native turns.
  let f, random;
  const checkpoint = label => {
    const hit = f?.resolved.at(-1)?.hit;
    console.log(JSON.stringify({ event: 'maggot-native-fire-control-boundary', label,
      cycle: core.World.getProcessCycle(), actor: f?.p.getUsername() ?? null,
      resolved: f?.resolved.length ?? 0, heapUsed: process.memoryUsage().heapUsed,
      randomCalls: random?.mock.callCount() ?? 0,
      lastSpellIsFireStrike: hit?.getSpell() === core.CombatSpells.FIRE_STRIKE,
      lastSpellIsWindStrike: hit?.getSpell() === core.CombatSpells.WIND_STRIKE,
      activeSpellCleared: f ? f.p.getCombat().getCastSpell() === null : null }));
  };
  checkpoint('before-fixture');
  f = fireFixture(t);
  checkpoint('after-fixture');
  random = t.mock.method(Math, 'random', () => 0.5);
  try {
    checkpoint('before-splash');
    const splash = await nativeFireCast(f, core.CombatSpells.FIRE_STRIKE, 0);
    checkpoint('after-splash');
    assert.equal(splash.isAccurate(), false);
    assert.equal(nativeBurnState(f.boss).stacks, 0);
    checkpoint('splash-controls-complete');
    const other = await nativeFireCast(f, core.CombatSpells.WIND_STRIKE);
    checkpoint('after-nonfire');
    assert.equal(other.isAccurate(), true);
    assert.equal(nativeBurnState(f.boss).stacks, 0);
    checkpoint('nonfire-controls-complete');
    ticks(24);
    checkpoint('after-expiry-turns');
    assert.equal(nativeBurnState(f.boss).remaining, 0);
    checkpoint('assertions-complete');
  } finally { checkpoint('finally'); random.mock.restore(); }
});

function magicRoll(f) {
  core.AccuracyFormulasDpsCalc.clearRollCache(f.boss);
  core.AccuracyFormulasDpsCalc.clearRollCache(f.p);
  return core.AccuracyFormulasDpsCalc.specialRolls(f.p, f.boss, core.CombatType.MAGIC).defence;
}

function suppliedBurn(f, damage = 5) {
  const event = { attacker: f.p, target: f.boss, damage, applied: false };
  PM.emitCustomEvent('combat:burn', event); // explicit shared-stack setup, not a second fire-input proof
  return event.applied;
}

test('native shared stack queries preserve cap, cadence, expiry and owner credit without refreshing burns', t => {
  const f = fireFixture(t);
  for (let i = 0; i < 5; i++) assert.equal(suppliedBurn(f), true);
  assert.equal(suppliedBurn(f), false, 'sixth stack is discarded');
  for (let i = 0; i < 8; i++) assert.deepEqual(nativeBurnState(f.boss), { target: f.boss, remaining: 25, stacks: 5 });
  let hp = f.boss.getHitpoints();
  const pulses = [];
  for (let i = 0; i < 26; i++) {
    ticks(1);
    nativeBurnState(f.boss); // querying every native turn must not refresh/reschedule
    const after = f.boss.getHitpoints();
    if (after < hp) pulses.push({ cycle: core.World.getProcessCycle(), damage: hp - after });
    hp = after;
  }
  assert.deepEqual(pulses.map(pulse => pulse.damage), [5, 5, 5, 5, 5]);
  assert.deepEqual(pulses.slice(1).map((pulse, i) => pulse.cycle - pulses[i].cycle), [4, 4, 4, 4]);
  assert.equal(nativeBurnState(f.boss).stacks, 0);
  assert.equal(nativeBurnState(f.boss).remaining, 0);
  assert.equal(f.boss.getCombat().getLastDamager(), f.p);
});

test('encounter magic rolls compose live stack reduction and near stance without overwriting bonus drains or screech levels', t => {
  const f = fireFixture(t), npc = f.boss;
  assert.equal(npc.getDefenceBonus(3), 0, 'the pinned native definition starts at zero, not the positive checkpoint');
  assert.equal(magicRoll(f), 209 * 64, 'the unsupplied native zero-bonus roll remains valid');
  npc.setDefenceBonusOverrides([null, null, null, 150, null]); // supplied positive bonus to exercise reduction above the disclosed floor
  assert.equal(npc.getDefenceBonus(3), 150, 'positive-bonus checkpoint uses the real NPC override');
  assert.equal(npc.getCurrentLevel(core.Skill.MAGIC), 200);
  assert.equal(magicRoll(f), 209 * 214);
  for (let i = 1; i <= 5; i++) {
    assert.equal(suppliedBurn(f), true);
    assert.equal(magicRoll(f), 209 * (150 - 20 * i + 64));
  }
  f.session.fight.phase = 'melee'; // supplied stance checkpoint, not a full rotation claim
  assert.equal(magicRoll(f), 209 * (400 - 100 + 64));
  const override = [null, null, null, 30, null]; // supplied permanent bonus-drain state; actual Ayak is separate
  npc.setDefenceBonusOverrides(override);
  assert.equal(magicRoll(f), 209 * (30 + 250 - 100 + 64));
  assert.equal(npc.getDefenceBonus(3), 30, 'roll projection does not rewrite the permanent bonus');
  f.session.fight.phase = 'ranged';
  assert.equal(magicRoll(f), 209 * 64, 'disclosed effective-bonus floor0 policy');
  f.session.fight.screech();
  assert.equal(npc.getCurrentLevel(core.Skill.DEFENCE), 100);
  assert.equal(npc.getCurrentLevel(core.Skill.MAGIC), 200);
  assert.equal(npc.getDefenceBonus(3), 30);
  ticks(6);
  assert.equal(npc.getCurrentLevel(core.Skill.DEFENCE), 200);
  assert.equal(npc.getCurrentLevel(core.Skill.MAGIC), 200);
  assert.equal(npc.getDefenceBonus(3), 30, 'screech does not restore bonus drains');
  f.session.fight.nextAttack = 1000;
  ticks(26);
  assert.equal(nativeBurnState(npc).stacks, 0);
  f.session.fight.phase = 'ranged';
  assert.equal(magicRoll(f), 209 * (30 + 64), 'expiry removes only the transient burn projection');
});

test('closing an owner encounter clears its native burns before removal and a fresh retry inherits none', t => {
  const f = fireFixture(t);
  assert.equal(suppliedBurn(f), true);
  const old = f.boss;
  assert.equal(nativeBurnState(old).stacks, 1);
  f.session.area.leave(f.p, true);
  assert.equal(nativeBurnState(old).stacks, 0);
  assert.equal(nativeBurnState(old).remaining, 0);
  assert.equal(old.isRegistered(), false);
  ticks(1); // settle the native exit placement before the next entry
  const retry = enter(f.p);
  assert.ok(retry?.boss?.isRegistered());
  assert.notEqual(retry.boss, old);
  assert.equal(nativeBurnState(retry.boss).stacks, 0);
  assert.equal(retry.boss.getHitpoints(), 1500);
});

test('real paid Soul Rend keeps its permanent magic bonus drain while encounter burns compose and expire', t => {
  const f = fireFixture(t), npc = f.boss;
  const { CHARGES_KEY } = require('../plugins/items/EyeOfAyak.plugin')._test;
  equip(f.p, core.ItemIdentifiers.EYE_OF_AYAK, core.WeaponInterfaces.STAFF);
  const staff = f.p.getEquipment().get(core.Equipment.WEAPON_SLOT);
  staff.setMetaValue(CHARGES_KEY, 100); // supplied charged weapon, not natural charging/acquisition
  core.CombatSpecial.assign(f.p);
  assert.equal(f.p.getCombatSpecial().getId(), 'eye_of_ayak');
  f.p.setSpecialPercentage(100);
  f.p.setSpecialActivated(true);
  npc.setDefenceBonusOverrides([null, 7, null, 150, null]); // supplied positive starting bonus, not this definition's native zero
  assert.equal(npc.getDefenceBonus(3), 150);
  assert.equal(suppliedBurn(f), true); // supplied live shared stack; fire producer is proved separately
  // DISTINCT DIAGNOSTIC PROPOSAL ONLY: unchanged RNG value, assertions and turn counts.
  let diagnoseExpiry = false, diagnosticPhase = null, diagnosticRandomCalls = 0;
  let nextRandomReport = 1024, diagnosticErrors = 0;
  const random = t.mock.method(Math, 'random', () => {
    if (diagnoseExpiry && ++diagnosticRandomCalls === nextRandomReport) {
      console.log(JSON.stringify({ event: 'maggot-ayak-expiry-random-growth',
        cycle: core.World.getProcessCycle(), phase: diagnosticPhase,
        callsSinceExpiryStart: diagnosticRandomCalls, heapUsed: process.memoryUsage().heapUsed }));
      nextRandomReport *= 2;
    }
    return 0.5;
  });
  const { ServerPerf } = require('../dist/util/ServerPerf');
  const originalMeasurePhase = ServerPerf.measurePhase, originalConsoleError = console.error;
  ServerPerf.measurePhase = function(phase, fn) {
    if (!diagnoseExpiry) return Reflect.apply(originalMeasurePhase, this, [phase, fn]);
    const previous = diagnosticPhase; diagnosticPhase = phase;
    console.log(JSON.stringify({ event: 'maggot-ayak-expiry-phase', edge: 'enter',
      phase, cycle: core.World.getProcessCycle(), randomCalls: random.mock.callCount() }));
    try { return Reflect.apply(originalMeasurePhase, this, [phase, fn]); }
    finally {
      console.log(JSON.stringify({ event: 'maggot-ayak-expiry-phase', edge: 'leave',
        phase, cycle: core.World.getProcessCycle(), randomCalls: random.mock.callCount() }));
      diagnosticPhase = previous;
    }
  };
  console.error = function(...args) {
    if (diagnoseExpiry) console.log(JSON.stringify({ event: 'maggot-ayak-expiry-console-error',
      ordinal: ++diagnosticErrors, phase: diagnosticPhase, cycle: core.World.getProcessCycle(),
      argTypes: args.map(value => typeof value) }));
    return Reflect.apply(originalConsoleError, this, args);
  };
  // AFTER012 aborted without per-case TAP. Emit only scalars to locate the missing boundary;
  // these observations do not replace assertions, change RNG, or change native turn counts.
  const checkpoint = label => console.log(JSON.stringify({ event: 'maggot-native-ayak-boundary', label,
    cycle: core.World.getProcessCycle(), charges: staff.getMetaValue(CHARGES_KEY),
    energy: f.p.getSpecialPercentage(), resolved: f.resolved.length,
    magicBonus: npc.getDefenceBonus(3), randomCalls: random.mock.callCount(),
    heapUsed: process.memoryUsage().heapUsed }));
  try {
    checkpoint('before-native-input');
    core.AccuracyFormulasDpsCalc.withAccuracyScale(1000000, () => input(f.p, () => attack(f.p, npc)));
    checkpoint('after-native-input');
    for (let turn = 0; turn < 8 && staff.getMetaValue(CHARGES_KEY) === 100; turn++) {
      core.AccuracyFormulasDpsCalc.withAccuracyScale(1000000, () => core.World.process());
      checkpoint(`payment-turn-${turn + 1}`);
    }
    assert.equal(staff.getMetaValue(CHARGES_KEY), 99, 'native Soul Rend pays one real staff charge');
    assert.equal(f.p.getSpecialPercentage(), 50, 'native special pays its energy');
    f.p.getCombat().reset(); // isolate the paid pending special from a following normal autoattack
    checkpoint('before-impact-wait');
    until(() => f.resolved.length === 1, 10, 'the actual paid native special lands');
    checkpoint('after-impact-wait');
    const hit = f.resolved[0].hit;
    assert.equal(hit.isAccurate(), true);
    const damage = hit.getTotalDamage();
    assert.ok(damage > 0);
    const drained = Math.max(0, 150 - damage);
    assert.equal(npc.getDefenceBonus(3), drained, 'real Soul Rend owns the permanent NPC bonus override');
    assert.equal(npc.getDefenceBonus(1), 7, 'another override is preserved');
    assert.equal(nativeBurnState(npc).stacks, 1, 'the powered spell is not mistaken for an ordinary fire spell');
    checkpoint('before-defence-query');
    assert.equal(magicRoll(f), 209 * (Math.max(0, drained - 20) + 64));
    checkpoint('after-defence-query');
    diagnoseExpiry = true;
    for (let turn = 0; turn < 26; turn++) {
      ticks(1);
      checkpoint(`expiry-turn-${turn + 1}`);
    }
    diagnoseExpiry = false;
    assert.equal(nativeBurnState(npc).stacks, 0);
    assert.equal(npc.getDefenceBonus(3), drained);
    assert.equal(magicRoll(f), 209 * (drained + 64), 'burn expiry restores no part of the permanent Soul Rend drain');
    assert.equal(f.resolved.length, 1);
    assert.equal(staff.getMetaValue(CHARGES_KEY), 99);
    checkpoint('assertions-complete');
  } finally {
    diagnoseExpiry = false;
    ServerPerf.measurePhase = originalMeasurePhase;
    console.error = originalConsoleError;
    checkpoint('finally'); random.mock.restore();
  }
});

test('the shared read-only count distinguishes mixed burn durations on an unrelated native player', t => {
  const attacker = player(t), target = player(t);
  let applied = 0;
  const queue = target.getCombat().getHitQueue(), add = queue.addPendingDamage.bind(queue);
  t.mock.method(queue, 'addPendingDamage', parts => {
    for (const part of parts) part.onApplied(amount => { applied += amount; });
    return add(parts);
  });
  try {
    PM.emitCustomEvent('combat:burn', { attacker, target, damage: 5 });
    PM.emitCustomEvent('combat:burn', { attacker, target, damage: 10 });
    assert.deepEqual(nativeBurnState(target), { target, remaining: 15, stacks: 2 }, 'remaining/5 would be the wrong count');
    ticks(26);
    assert.equal(nativeBurnState(target).stacks, 1, 'only the longer native burn remains');
    assert.ok(nativeBurnState(target).remaining > 0);
    ticks(20);
    assert.equal(nativeBurnState(target).stacks, 0);
    assert.equal(nativeBurnState(target).remaining, 0);
    assert.equal(applied, 15, 'the query did not consume or refresh either unrelated burn; native applied-damage observation allows passive healing');
  } finally { PM.emitCustomEvent('combat:clear-burn', { target }); }
});

for (const longDamage of [10, 5]) {
  test(`off-phase expiry removes only unexpired shared stacks from the actual magic roll (${longDamage}+5 damage)`, t => {
    const f = fireFixture(t), start = core.World.getProcessCycle();
    f.boss.setDefenceBonusOverrides([null, null, null, 150, null]); // supplied positive bonus makes live-count changes observable above floor0
    assert.equal(f.boss.getDefenceBonus(3), 150);
    assert.equal(suppliedBurn(f, longDamage), true);
    ticks(1);
    assert.equal(core.World.getProcessCycle(), start + 1);
    assert.equal(suppliedBurn(f, 5), true); // expires start+21, between native pulses20/24
    assert.equal(nativeBurnState(f.boss).stacks, 2);
    ticks(18);
    assert.equal(core.World.getProcessCycle(), start + 19);
    assert.equal(nativeBurnState(f.boss).stacks, 2, 'both entries precede their native expiry');
    assert.equal(magicRoll(f), 209 * (150 - 40 + 64));
    ticks(1); // native pulse20 also removes the earlier short stack in the 5+5 case
    const atExpiry = longDamage === 10 ? 2 : 1;
    assert.equal(nativeBurnState(f.boss).stacks, atExpiry);
    ticks(1);
    assert.equal(core.World.getProcessCycle(), start + 21);
    assert.equal(nativeBurnState(f.boss).stacks, atExpiry, 'native expiresAt >= cycle boundary is inclusive');
    assert.equal(magicRoll(f), 209 * (150 - 20 * atExpiry + 64));
    ticks(1);
    assert.equal(core.World.getProcessCycle(), start + 22);
    const live = longDamage === 10 ? 1 : 0;
    const remaining = longDamage === 10 ? 5 : 0;
    const hp = f.boss.getHitpoints();
    for (let query = 0; query < 3; query++) {
      assert.deepEqual(nativeBurnState(f.boss), { target: f.boss, remaining, stacks: live });
      assert.equal(magicRoll(f), 209 * (150 - 20 * live + 64), 'expired retained entry no longer reduces defence before pulse24');
    }
    assert.equal(f.boss.getHitpoints(), hp, 'read-only queries do not execute a pulse');
    ticks(1);
    assert.equal(f.boss.getHitpoints(), hp, 'native pulse deadline was not moved to cycle23');
    ticks(1);
    assert.equal(core.World.getProcessCycle(), start + 24);
    assert.equal(f.boss.getHitpoints(), hp - live, 'only the original due native pulse executes');
    assert.equal(nativeBurnState(f.boss).stacks, live);
    assert.equal(nativeBurnState(f.boss).remaining, longDamage === 10 ? 4 : 0);
  });
}

// Poisonous-bile extension: supplied quest/materials/standing, real item owners and native input.
const { UseItemPacketListener } = require('../dist/net/packet/impl/UseItemPacketListener');
const PLUS_DOSE_SOURCE = 'potions:anti-venom-plus';

function bileFixture(t) {
  const p = player(t), session = enter(p), connection = new ClientConnection(p.getSession().getChannel());
  // Isolate the contact probe from the controller's already-scheduled opening spit.
  // Prayer blocks its projectile damage but not its floor/poison side effects.
  assert.equal(p.getHitpoints(), 99);
  assert.equal(session.fight.floor.size, 0, 'no opening floor effect has landed');
  assert.equal(p.getCombat().getHitQueue().hasPendingHitFrom(session.boss), false, 'no native hit has been committed yet');
  session.fight.events.length = 0; // supplied controller hazard-schedule checkpoint, not a natural opening claim
  session.fight.nextAttack = 1000; // ordinary 99HP, no survival invulnerability or contact-handler replacement
  connection.player = p;
  const seen = [], emit = PM.emitItemAction.bind(PM);
  observe(t, PM, 'emitItemAction', event => {
    if (event.player === p) seen.push({ uid: event.interfaceId, id: event.itemId, slot: event.slot,
      click: event.clickType, option: event.option });
    return emit(event);
  });
  t.after(() => p.getSession().setTurnPacketProcessor(() => {}));
  return { p, session, connection, seen, clock: p.getCombat().getPoisonClock() };
}

async function bileInventoryAction(f, id, slot, option) {
  const actions = core.CacheDefinitions.getItem(id).inventoryActions;
  const index = actions.findIndex(value => value?.toLowerCase() === option.toLowerCase());
  assert.ok(index >= 0, `active cache exposes ${option}`);
  const op = [2, 3, 4, 6, 7][index]; // actual inventory widget mapping, including the reserved Use op
  const opcode = ClientPacketId[`IF_BUTTON${op}`];
  assert.equal(typeof opcode, 'number');
  const frame = Buffer.alloc(9);
  frame[0] = opcode; frame.writeInt32BE(MAIN_INVENTORY_WIDGET_UID, 1);
  frame.writeUInt16BE(slot, 5); frame.writeUInt16BE(id, 7);
  const packets = decodeClientPackets(frame);
  assert.deepEqual(packets, [{ type: 'widget_action', widgetId: MAIN_INVENTORY_WIDGET_UID,
    groupId: 149, childId: 0, buttonNum: op, slot, itemId: id }]);
  const before = f.p.getInventory().get(slot);
  assert.equal(before.getId(), id);
  f.p.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  await f.connection.dispatch(packets);
  assert.equal(f.p.getInventory().get(slot), before, 'decoded action waits for the real input turn');
  core.World.process();
}

function helmProtection(p) {
  const query = { player: p, active: false }; PM.emitCustomEvent('serpentine-helm:protection', query); return query.active;
}
function plusProtection(p) {
  const query = { player: p, antiVenomPlus: false }; PM.emitCustomEvent('potions:poison-protection', query); return query.antiVenomPlus;
}

async function chargedHelm(f, scales = 100, wear = true) {
  const inv = f.p.getInventory();
  inv.setItem(1, new core.Item(core.ItemIdentifiers.SERPENTINE_HELM_UNCHARGED_, 1));
  inv.setItem(2, new core.Item(core.ItemIdentifiers.ZULRAHS_SCALES, scales));
  input(f.p, () => UseItemPacketListener.itemOnItem(f.p, 2, 1)); // actual listener/registered charge owner; materials supplied
  assert.equal(inv.getAmount(core.ItemIdentifiers.ZULRAHS_SCALES), 0);
  assert.equal(inv.get(1).getId(), core.ItemIdentifiers.SERPENTINE_HELM);
  assert.equal(helmProtection(f.p), false, 'a charged inventory item is not worn protection');
  if (wear) {
    await bileInventoryAction(f, core.ItemIdentifiers.SERPENTINE_HELM, 1, 'Wear');
    assert.equal(f.p.getEquipment().get(core.Equipment.HEAD_SLOT).getId(), core.ItemIdentifiers.SERPENTINE_HELM);
    assert.equal(inv.getAmount(core.ItemIdentifiers.SERPENTINE_HELM), 0, 'native equip moved the actual charged item');
    assert.equal(helmProtection(f.p), true);
  }
}

async function drinkBilePotion(f, id = core.ItemIdentifiers.ANTI_VENOM_4__3, next = core.ItemIdentifiers.ANTI_VENOM_3__3) {
  f.p.getInventory().setItem(0, new core.Item(id, 1)); // supplied dose, not natural acquisition
  await bileInventoryAction(f, id, 0, 'Drink');
  assert.equal(f.p.getInventory().getAmount(id), 0);
  assert.equal(f.p.getInventory().get(0).getId(), next, 'the actual potion handler pays exactly one dose');
  assert.ok(f.seen.some(row => row.uid === MAIN_INVENTORY_WIDGET_UID && row.id === id && row.slot === 0 && row.click === 1 && row.option === 'Drink'));
}

function bileContact(f, immune, local = [2912, 8036, 0]) {
  const destination = f.session.tile(local), beforeHp = f.p.getHitpoints(), before = f.clock.secondsRemaining();
  assert.equal(beforeHp, 99, 'contact uses an ordinary native 99HP actor');
  quiet(f.session.fight);
  f.p.moveTo(f.session.tile([local[0], local[1] - 1, 0]));
  f.p.setNeedsPlacement(false);
  assert.equal(f.p.getLocation().equals(destination), false, 'the pool is reached by a real queued step');
  f.session.fight.placeFloor(destination, Fight.BILE_POISON);
  assert.equal(f.session.fight.floor.get(f.session.fight.key(destination)).getId(), Fight.BILE_POISON);
  input(f.p, () => f.p.getMovementQueue().addFirstStep(destination));
  assert.ok(f.p.getLocation().equals(destination));
  assert.equal(f.session.fight.floor.has(f.session.fight.key(destination)), false, 'immune and unprotected contact both consume the stepped pool');
  ticks(1); // settle native incoming damage, not a replacement HP oracle
  const damage = beforeHp - f.p.getHitpoints(), lost = before - f.clock.secondsRemaining();
  if (immune) {
    assert.equal(damage, 0); assert.ok(lost >= 0 && lost <= 2, 'only ordinary native time elapsed, no 36-second drain');
    assert.equal(f.clock.snapshot().protectionTicksRemaining, undefined, 'no synchronous reduction was installed');
  } else {
    assert.ok(damage >= 2 && damage <= 4, `unprotected native contact applies bounded damage: ${damage}`);
    if (before > 60) assert.ok(lost >= 36 && lost <= 38, `native protection loses 36 seconds plus elapsed time: ${lost}`);
  }
}

test('decoded fresh anti-venom+ plus a natively charged and equipped Serp helm prevents poisonous contact effects', async t => {
  const f = bileFixture(t); await chargedHelm(f); await drinkBilePotion(f);
  assert.equal(f.clock.getDoseSource(), PLUS_DOSE_SOURCE); assert.equal(f.clock.isDoseVenomImmune(), true);
  assert.equal(helmProtection(f.p), true); assert.equal(plusProtection(f.p), true);
  const snapshot = f.clock.snapshot(), cycle = core.World.getProcessCycle();
  const helm = f.p.getEquipment().get(core.Equipment.HEAD_SLOT), owner = require('../plugins/items/SerpentineHelm.plugin')._test;
  const charges = owner.charges(helm);
  for (let i = 0; i < 4; i++) { assert.equal(helmProtection(f.p), true); assert.equal(plusProtection(f.p), true); }
  const after = f.clock.snapshot();
  for (const key of ['counter', 'ticksUntilPulse', 'protectionTicksRemaining', 'doseSource']) assert.equal(after[key], snapshot[key]);
  assert.equal(core.World.getProcessCycle(), cycle); assert.equal(owner.charges(helm), charges, 'queries do not spend extra scales');
  assert.ok((after.briefVenomSeconds ?? 0) <= (snapshot.briefVenomSeconds ?? 0), 'queries do not refresh the brief timer');
  bileContact(f, true);
});

test('a charged helm brief venom flag alone cannot impersonate a consumed plus dose', async t => {
  const f = bileFixture(t); await chargedHelm(f);
  assert.equal(f.clock.isVenomImmune(), true); assert.equal(f.clock.isDoseVenomImmune(), false);
  assert.equal(f.clock.getDoseSource(), undefined); assert.equal(plusProtection(f.p), false);
  bileContact(f, false);
});

test('decoded anti-venom+ alone does not provide the charged-helm half of poisonous-bile protection', async t => {
  const f = bileFixture(t); await drinkBilePotion(f);
  assert.equal(plusProtection(f.p), true); assert.equal(helmProtection(f.p), false);
  bileContact(f, false);
});

test('decoded ordinary anti-venom with a charged helm is not the anti-venom+ source family', async t => {
  const f = bileFixture(t); await chargedHelm(f);
  await drinkBilePotion(f, core.ItemIdentifiers.ANTI_VENOM_4_, core.ItemIdentifiers.ANTI_VENOM_3_);
  assert.equal(f.clock.getDoseSource(), 'potions:anti-venom'); assert.equal(f.clock.isDoseVenomImmune(), true);
  assert.equal(helmProtection(f.p), true); assert.equal(plusProtection(f.p), false);
  bileContact(f, false);
});

test('real combat upkeep depletes the last helm scales before poisonous-bile eligibility is queried', async t => {
  const f = bileFixture(t); await chargedHelm(f, 10); await drinkBilePotion(f);
  assert.equal(helmProtection(f.p), true); assert.equal(plusProtection(f.p), true);
  ranged(f.p); // supplied weapon/ammunition, actual native Attack establishes combat
  input(f.p, () => attack(f.p, f.session.boss));
  until(() => f.p.getEquipment().get(core.Equipment.HEAD_SLOT).getId() === core.ItemIdentifiers.SERPENTINE_HELM_UNCHARGED_, 6, 'native helm upkeep spends its last ten scales');
  f.p.getCombat().reset();
  assert.equal(helmProtection(f.p), false); assert.equal(plusProtection(f.p), true);
  bileContact(f, false);
});

test('a charged helm left in the backpack does not satisfy the worn-item predicate', async t => {
  const f = bileFixture(t); await chargedHelm(f, 100, false); await drinkBilePotion(f);
  assert.equal(f.p.getInventory().get(1).getId(), core.ItemIdentifiers.SERPENTINE_HELM);
  assert.equal(helmProtection(f.p), false); assert.equal(plusProtection(f.p), true);
  bileContact(f, false);
});

test('a cache placeholder in a supplied invalid equipment checkpoint cannot provide helm protection', async t => {
  const f = bileFixture(t); await drinkBilePotion(f);
  const placeholder = core.ItemDefinition.forId(core.ItemIdentifiers.SERPENTINE_HELM).getPlaceholderId();
  assert.ok(placeholder > 0 && placeholder !== core.ItemIdentifiers.SERPENTINE_HELM, 'active cache binds the actual placeholder');
  f.p.getEquipment().setItem(core.Equipment.HEAD_SLOT, new core.Item(placeholder, 1)); // invalid-slot checkpoint, not a claim that native Wear permits it
  assert.equal(helmProtection(f.p), false); assert.equal(plusProtection(f.p), true);
  bileContact(f, false);
});

test('the native dose cutoff excludes the poison-only tail even while a charged helm refreshes brief venom protection', async t => {
  const f = bileFixture(t); await chargedHelm(f); await drinkBilePotion(f);
  const known = f.clock.snapshot();
  f.clock.restore({ ...known, counter: 39, ticksUntilPulse: 20 }); // supplied last-dose-venom checkpoint, retaining actual consumed provenance
  assert.equal(plusProtection(f.p), true); bileContact(f, true);
  f.clock.restore({ ...known, counter: 39, ticksUntilPulse: 1 });
  ticks(1);
  assert.equal(f.clock.getCounter(), 38); assert.equal(f.clock.isDoseVenomImmune(), false);
  assert.equal(f.clock.isVenomImmune(), true, 'native charged-helm upkeep still owns a brief flag');
  assert.equal(plusProtection(f.p), false);
  bileContact(f, false, [2911, 8036, 0]);
});

test('a decoded plus drink ignored by a longer legacy-unknown dose does not fabricate saved provenance', async t => {
  const f = bileFixture(t); await chargedHelm(f);
  f.clock.restore({ counter: 59, ticksUntilPulse: 30 }); // explicit conservative migration checkpoint
  await drinkBilePotion(f);
  assert.equal(f.clock.getCounter(), 59); assert.equal(f.clock.getDoseSource(), undefined);
  assert.equal(f.clock.isDoseVenomImmune(), true); assert.equal(helmProtection(f.p), true);
  assert.equal(plusProtection(f.p), false, 'this limitation is a disclosed policy, not retail-source proof');
  bileContact(f, false);
});

test("the corpse's open-stomach choice rolls the imported open-stomach table", t => {
  const owner = player(t), session = enter(owner);
  invulnerable(owner);
  core.CombatFactory.addPendingHit(new core.PendingHit(owner, session.boss, core.CombatFactory.RANGED_COMBAT,
    { damage: 1500, delay: 0, rollAccuracy: false, experience: false }));
  until(() => session.corpse, 25, 'the native death leaves the corpse');
  const loot = [];
  const observer = PM.createApi('MaggotCorpseLoot');
  observer.onCustomEvent('npc-drops:roll', event => { if (event.player === owner) { loot.push(...event.drops); } });
  try {
    assert.equal(Rewards.openStomach({ player: owner, npc: session.corpse }), true);
    for (let tick = 0; tick < Rewards.LOOT_DELAY_TICKS; tick++) core.TaskManager.process();
    assert.ok(loot.length > 0, 'the generated open-stomach table resolves through NpcDrops');
    assert.equal(session.corpseClaimed, true);
    for (let tick = 0; tick < Instance.RELOAD_DELAY_TICKS; tick++) core.TaskManager.process();
    assert.ok(session.corpse === null, 'the corpse is removed four ticks after it is used');
  } finally { session.area.leave(owner, false); }
});

test('another session walking its own floor cannot consume an owner pool or inherit owner protection', async t => {
  const owner = bileFixture(t); await chargedHelm(owner); await drinkBilePotion(owner);
  const other = bileFixture(t), local = [2912, 8036, 0];
  const pool = owner.session.tile(local), foreign = other.session.tile(local);
  assert.equal(pool.equals(foreign), false, 'native private instances have distinct world coordinates');
  owner.session.fight.placeFloor(pool, Fight.BILE_POISON);
  input(other.p, () => other.p.getMovementQueue().addFirstStep(foreign)); ticks(1);
  assert.ok(other.p.getLocation().equals(foreign)); assert.equal(other.p.getHitpoints(), 99);
  assert.equal(owner.session.fight.floor.get(owner.session.fight.key(pool)).getId(), Fight.BILE_POISON);
  assert.equal(owner.p.getHitpoints(), 99); assert.equal(helmProtection(other.p), false); assert.equal(plusProtection(other.p), false);
});

test('Combat Achievement failures: the weapon check at the start, the back row and 40 tiles walked', t => {
  const p = player(t);
  const failures = [];
  const emit = PM.emitCustomEvent.bind(PM);
  t.mock.method(PM, 'emitCustomEvent', (name, event) => {
    if (name === 'combat-achievements:failed' && event?.player === p) failures.push(event.task);
    return emit(name, event);
  });
  equip(p, core.ItemIdentifiers.RUNE_CROSSBOW, core.WeaponInterfaces.CROSSBOW, core.ItemIdentifiers.RUNITE_BOLTS);
  const session = enter(p);
  assert.deepEqual(failures, ['Trying to fit in'], 'a crossbow is not a Vampyrium weapon');
  quiet(session.fight);
  invulnerable(p);
  ticks(3);
  assert.deepEqual(failures, ['Trying to fit in'], 'the arrival tile is on the back row (y8033): no failure');
  p.moveTo(session.tile([2911, 8034, 0]));
  p.setNeedsPlacement(false);
  ticks(1);
  assert.deepEqual(failures, ['Trying to fit in', 'Cordoned Off'], 'the first step beyond the back row fails the task once (live: y8034)');
  ticks(3);
  assert.equal(failures.filter(task => task === 'Cordoned Off').length, 1);
  for (let step = 0; step < 45; step++) {
    p.moveTo(session.tile([step % 2 ? 2905 : 2918, 8035, 0]));
    p.setNeedsPlacement(false);
    ticks(1);
  }
  assert.equal(failures.filter(task => task === 'Digging in').length, 1, 'more than 40 tiles walked fails Digging in once');
});

test('the kill shows the fight duration after the kill count, with a personal best only when it is one', t => {
  const p = player(t);
  const session = enter(p);
  invulnerable(p);
  const lines = [];
  t.mock.method(p, 'sendMessage', text => { lines.push(text); });
  quiet(session.fight);
  ticks(98); // roughly a minute of fight
  const boss = session.boss;
  core.CombatFactory.addPendingHit(new core.PendingHit(p, boss, core.CombatFactory.RANGED_COMBAT,
    { damage: 1500, delay: 0, rollAccuracy: false, experience: false }));
  until(() => session.boss === null, 30, 'the boss dies');
  const durations = lines.filter(text => text.startsWith('Fight duration:'));
  assert.equal(durations.length, 1);
  assert.match(durations[0], /^Fight duration: <col=ff0000>\d+:\d\d<\/col> \(new personal best\)$/);
  assert.ok(lines.findIndex(text => text.includes('kill count is')) < lines.indexOf(durations[0]), 'after the kill count');
  assert.ok(p.getAttribute('maggot-king:best-ticks') > 0, 'the best time is stored');
  claimCorpse(p, session);
  until(() => session.boss && session.boss !== boss, 30, 'the boss returns');
  const best = p.getAttribute('maggot-king:best-ticks');
  lines.length = 0;
  quiet(session.fight);
  ticks(150); // a slower second kill
  core.CombatFactory.addPendingHit(new core.PendingHit(p, session.boss, core.CombatFactory.RANGED_COMBAT,
    { damage: 1500, delay: 0, rollAccuracy: false, experience: false }));
  until(() => session.boss === null, 30, 'the second boss dies');
  const second = lines.filter(text => text.startsWith('Fight duration:'));
  assert.equal(second.length, 1);
  assert.match(second[0], /^Fight duration: <col=ff0000>\d+:\d\d<\/col>\. Personal best: \d+:\d\d$/);
  assert.equal(p.getAttribute('maggot-king:best-ticks'), best, 'a slower kill keeps the best');
});

test('Camping the King completes once on the twelfth native owner death in one session', t => {
  const p = player(t), session = enter(p);
  invulnerable(p); // supplied survival, quest and equipment; not twelve natural survival/loot proofs
  ranged(p);
  const deaths = [], awards = [];
  const observer = PM.createApi('MaggotCampingNative');
  observer.onNpcDeath(event => { if (event.killer === p) deaths.push(event.npc); });
  observer.onCustomEvent('combat-achievements:completed', event => {
    if (event.player === p && event.task.name === 'Camping the King') awards.push(event.task);
  });
  const done = () => {
    const request = { player: p, task: 'Camping the King', done: false };
    PM.emitCustomEvent('combat-achievements:has-task', request);
    return request.done;
  };
  const countBefore = { player: p, monster: 'Maggot King', total: null };
  PM.emitCustomEvent('combat-achievements:count', countBefore);
  const Progress = require('../plugins/achievements/combatachievements/Progress.CombatAchievements');
  assert.equal(done(), false);
  let pointsBeforeTwelfth;
  for (let kill = 1; kill <= 13; kill++) {
    const boss = session.boss;
    assert.ok(boss?.isRegistered());
    assert.equal(boss.getMaxHitpoints(), 1500, 'keep the real boss death/CA identity');
    if (kill === 12) pointsBeforeTwelfth = Progress.points(p);
    // Supplied lethal damage; real PendingHit/queue/killer attribution/NPCDeathTask, no direct death callback.
    core.CombatFactory.addPendingHit(new core.PendingHit(p, boss, core.CombatFactory.RANGED_COMBAT,
      { damage: 1500, delay: 0, rollAccuracy: false, experience: false }));
    until(() => deaths.includes(boss), 25, `native owner death ${kill} reaches all observers`);
    assert.equal(boss.__maggotKingSession, null);
    assert.equal(session.boss, null);
    assert.ok(session.corpse, 'the kill leaves a corpse');
    assert.equal(done(), kill >= 12, 'only the twelfth valid kill unlocks Camping');
    assert.equal(awards.length, kill >= 12 ? 1 : 0, 'one shared completion event, no thirteenth-kill duplicate');
    // Keep the award assertion first so an actual base comparison diagnoses the missing task at12.
    if (kill >= 12) assert.equal(session.campingKills, kill);
    if (kill === 12) assert.equal(Progress.points(p), pointsBeforeTwelfth + 5, 'shared Master task awards five points');
    Instance.onBossDeath({ npc: boss, killer: p }); // explicit callback-only consumed-event negative
    if (kill >= 12) assert.equal(session.campingKills, kill);
    if (kill < 13) {
      claimCorpse(p, session);
      until(() => session.boss && session.boss !== boss, 150, 'ordinary in-room respawn keeps the same run');
      ticks(1); // finish native boss placement before the next supplied lethal hit
      assert.equal(Instance.sessionOf(p), session);
      if (kill >= 12) assert.equal(session.campingKills, kill);
    }
  }
  assert.equal(p.getAttribute('maggot-king:kills'), 13, 'Recovery still counts each native owner death once');
  const countAfter = { player: p, monster: 'Maggot King', total: null };
  PM.emitCustomEvent('combat-achievements:count', countAfter);
  assert.equal(countAfter.total, countBefore.total + 13, 'no second generic CA kill increment');
  assert.equal(awards[0].id, 639, 'actual cache task identity');
  console.log(JSON.stringify({ event: 'maggot-camping-native-deaths', nativeDeaths: deaths.length,
    runKills: session.campingKills, completionEvents: awards.length, task: awards[0].id,
    limitation: 'supplied survival/quest/equipment/lethal hits; real deaths/respawns, no natural twelve-kill supply acquisition' }));
});

test('Camping resets on native Exit and owned logout/teleport retirement boundaries', t => {
  const p = player(t);
  invulnerable(p);
  let session = enter(p);
  session.campingKills = 11; // supplied reset checkpoint throughout, not eleven kills per route
  p.moveTo(session.tile([2917, 8034, 0]));
  p.setNeedsPlacement(false);
  const tree = exitTree(session);
  const at = tree.getLocation();
  input(p, () => new ObjectActionPacketListener().executeAction(p, tree.getId(), at.getX(), at.getY(), 1, 'Exit'));
  until(() => Instance.sessionOf(p) === null, 6, 'the Exit menu option leaves');
  assert.equal(session.area.isDestroyed(), true);
  session = enter(p);
  assert.equal(session.campingKills, 0);
  session.campingKills = 11;
  session.area.leave(p, true); // actual owned postLeave/logout boundary, not a socket-disconnect observation
  assert.equal(session.ended, true);
  assert.equal(session.area.isDestroyed(), true);
  session = enter(p);
  assert.equal(session.campingKills, 0);
  session.campingKills = 11;
  p.setArea(null); // supplied completed-teleport state to exercise the registered landed consumer
  p.moveTo(Common.loc(Common.data.outside));
  PM.emitCustomEvent('teleport:landed', { player: p });
  assert.equal(session.ended, true);
  assert.equal(session.area.isDestroyed(), true);
  assert.equal(Instance.sessionOf(p), null);
  assert.equal(enter(p).campingKills, 0, 'a new lair does not restore the old run');
});
// Optional Maggot trip-resupply source fixture; UNEXECUTED at source preparation.
const RESUPPLY = Object.freeze({ root: 62185, unbuilt: 62186, built: 62187,
  varbit: 15621, varp: 4968, bit: 1 << 28, x: 2576, y: 7833, z: 0 });
function resupplyRoot(p) {
  const at = new core.Location(RESUPPLY.x, RESUPPLY.y, RESUPPLY.z);
  core.RegionManager.loadMapFiles(RESUPPLY.x, RESUPPLY.y);
  const object = core.World.findCacheObject(p, RESUPPLY.root, at);
  assert.ok(object, 'actual static root is loaded; no synthetic replacement');
  assert.equal(object.getId(), RESUPPLY.root);
  assert.equal(object.getType(), 10);
  assert.equal(object.getFace(), 1);
  return object;
}
function resupplyReached(p, object) {
  const base = core.ObjectDefinition.forId(object.getId());
  const shown = core.ObjectDefinition.forPlayer(object.getId(), p);
  return core.PathFinder.reachedObject(p, RESUPPLY.x, RESUPPLY.y,
    base.getSizeX(), base.getSizeY(), object.getFace(), 10, shown.getBlockingMask());
}

test('optional Maggot resupply static root resolves two players independently and preserves other varp bits', t => {
  const a = player(t), b = player(t);
  const root = resupplyRoot(a);
  const sentinelA = (1 << 2) | (1 << 29), sentinelB = (1 << 7) | (1 << 30);
  a.getPacketSender().sendConfig(RESUPPLY.varp, sentinelA);
  b.getPacketSender().sendConfig(RESUPPLY.varp, sentinelB);
  assert.equal(core.ObjectDefinition.forPlayer(root.getId(), a).id, RESUPPLY.unbuilt);
  assert.equal(core.ObjectDefinition.forPlayer(root.getId(), b).id, RESUPPLY.unbuilt);
  // Supplied varbit state probes the maintained transform only: this is NOT a Build or saved-state result.
  a.getPacketSender().sendVarbit(RESUPPLY.varbit, 1);
  assert.equal(a.getPacketSender().getVarp(RESUPPLY.varp), sentinelA | RESUPPLY.bit);
  assert.equal(b.getPacketSender().getVarp(RESUPPLY.varp), sentinelB);
  assert.equal(core.ObjectDefinition.forPlayer(root.getId(), a).id, RESUPPLY.built);
  assert.equal(core.ObjectDefinition.forPlayer(root.getId(), b).id, RESUPPLY.unbuilt);
  a.getPacketSender().sendVarbit(RESUPPLY.varbit, 0);
  assert.equal(a.getPacketSender().getVarp(RESUPPLY.varp), sentinelA);
  assert.equal(root.getId(), RESUPPLY.root, 'the shared physical root was never replaced');
  console.log(JSON.stringify({ event: 'maggot-resupply-native-transform-probe', supplied: true,
    root: root.getId(), sentinelA, sentinelB, scope: 'per-player native cache/PacketSender transform only; no persistence/build proof' }));
});


// These cases are prepared native fixtures, not a prior execution result. The first
// one learns a reached standing tile through the real visible-ID click and cache route.
let resupplyStanding;
function resupplyModule() { return require('../plugins/bosses/maggotking/Resupply.MaggotKing'); }
function resupplyActor(t, level = 70, saw = core.ItemIdentifiers.SAW, complete = true) {
  const p = player(t, complete);
  p.getSkillManager().setMaxLevels(core.Skill.CONSTRUCTION, level, false)
    .setExperience(core.Skill.CONSTRUCTION, core.SkillManager.getExperienceForLevel(level))
    .setCurrentLevels(core.Skill.CONSTRUCTION, level, false);
  p.getInventory().resetItems();
  for (const [id, n] of [[core.ItemIdentifiers.HAMMER, 1], [saw, 1],
    [core.ItemIdentifiers.MAGIC_STONE, 1], [core.ItemIdentifiers.CUPRONICKEL_BAR, 2],
    [core.ItemIdentifiers.ADAMANTITE_BAR, 2], [core.ItemIdentifiers.IRONWOOD_PLANK, 4]]) {
    assert.ok(Number.isInteger(id)); p.getInventory().adds(id, n);
  }
  p.setAttribute(resupplyModule().BUILT_ATTRIBUTE, 0);
  p.getPacketSender().sendVarbit(RESUPPLY.varbit, 0);
  const root = resupplyRoot(p);
  const stand = resupplyStanding ?? [2577, 7818, 0];
  p.moveTo(new core.Location(...stand)); p.setNeedsPlacement(false);
  ticks(1);
  return { p, root };
}
function resupplySnapshot(p) {
  return { items: p.getInventory().getCopiedItems().map(i => [i.getId(), i.getAmount(), i.getMeta()]),
    xp: p.getSkillManager().getExperience(core.Skill.CONSTRUCTION),
    // Preserve stored tenths as well as the whole-XP display projection.
    storedXp: p.getSkillManager().getSkills().experience[core.Skill.CONSTRUCTION.getIndex()],
    charge: p.getAttribute('crystal-saw:charges-used'), built: p.getAttribute(resupplyModule().BUILT_ATTRIBUTE) };
}
function observeResupply(t, p) {
  const rows = [], operated = [];
  const original = PM.emitObjectInteraction;
  observe(t, PM, 'emitObjectInteraction', function(event) {
    const match = event.player === p && event.objectId === RESUPPLY.root
      && event.location?.x === RESUPPLY.x && event.location?.y === RESUPPLY.y && event.location?.z === RESUPPLY.z;
    const row = match ? { cycle: core.World.getProcessCycle(), child: event.definition?.id,
      option: event.option, before: event.handled, returned: null, after: null } : null;
    if (row) rows.push(row);
    const result = Reflect.apply(original, this, [event]);
    if (row) { row.returned = result; row.after = event.handled; }
    return result;
  });
  const originalCustom = PM.emitCustomEvent;
  observe(t, PM, 'emitCustomEvent', function(name, event) {
    if (name === 'object:operated' && event.player === p && event.objectId === RESUPPLY.root) operated.push(event.option);
    return Reflect.apply(originalCustom, this, [name, event]);
  });
  return { rows, operated };
}
function resupplyClick(t, f, action = 'Build', observer = observeResupply(t, f.p)) {
  const before = observer.rows.length;
  const shown = core.ObjectDefinition.forPlayer(f.root.getId(), f.p);
  const click = shown.getInteractions().findIndex(v => v?.toLowerCase() === action.toLowerCase()) + 1;
  assert.ok(click > 0);
  input(f.p, () => new ObjectActionPacketListener().executeAction(f.p, shown.id, RESUPPLY.x, RESUPPLY.y, click, action));
  for (let n = 0; observer.rows.length === before && n < 80; n++) ticks(1);
  assert.equal(observer.rows.length, before + 1, 'real listener dispatched exactly one reached operation');
  const row = observer.rows.at(-1);
  assert.equal(row.option, action.toLowerCase());
  assert.equal(row.before, false);
  // Bank is deliberately unanswered by plugins; the listener opens it afterwards.
  const handledByPlugin = action.toLowerCase() !== 'bank';
  assert.equal(row.returned, handledByPlugin);
  assert.equal(row.after, handledByPlugin);
  return observer;
}
function resupplyAssertBuilt(p, value = true) {
  assert.equal(p.getAttribute(resupplyModule().BUILT_ATTRIBUTE), value ? 1 : 0);
  assert.equal(p.getPacketSender().getVarbit(RESUPPLY.varbit), value ? 1 : 0);
  assert.equal(core.ObjectDefinition.forPlayer(RESUPPLY.root, p).id, value ? RESUPPLY.built : RESUPPLY.unbuilt);
}
function resupplyAssertNoCost(f, before) {
  const after = resupplySnapshot(f.p);
  assert.deepEqual(after.items, before.items);
  assert.equal(after.xp, before.xp);
  assert.equal(after.storedXp, before.storedXp, 'no fractional Construction XP leaked');
  assert.equal(after.charge, before.charge);
}

test('optional Maggot trip banking uses real route/dispatch then commits once on the third reached-operation tick', t => {
  const f = resupplyActor(t), { p, root } = f;
  const sentinel = (1 << 2) | (1 << 29);
  p.getPacketSender().sendConfig(RESUPPLY.varp, sentinel);
  const before = resupplySnapshot(p), amounts = [core.ItemIdentifiers.MAGIC_STONE, core.ItemIdentifiers.CUPRONICKEL_BAR,
    core.ItemIdentifiers.ADAMANTITE_BAR, core.ItemIdentifiers.IRONWOOD_PLANK].map(id => p.getInventory().getAmount(id));
  const witness = resupplyClick(t, f);
  assert.equal(resupplyReached(p, root), true);
  assert.notDeepEqual([p.getLocation().getX(), p.getLocation().getY()], [2577, 7818]);
  resupplyStanding = [p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()];
  resupplyAssertBuilt(p, false); resupplyAssertNoCost(f, before);
  ticks(1); resupplyAssertBuilt(p, false); resupplyAssertNoCost(f, before);
  ticks(1); resupplyAssertBuilt(p, false); resupplyAssertNoCost(f, before);
  ticks(1); resupplyAssertBuilt(p);
  assert.equal(p.getPacketSender().getVarp(RESUPPLY.varp), sentinel | RESUPPLY.bit);
  assert.deepEqual(amounts, [1, 2, 2, 4]);
  for (const id of [core.ItemIdentifiers.MAGIC_STONE, core.ItemIdentifiers.CUPRONICKEL_BAR,
    core.ItemIdentifiers.ADAMANTITE_BAR, core.ItemIdentifiers.IRONWOOD_PLANK]) assert.equal(p.getInventory().getAmount(id), 0);
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.HAMMER), 1);
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.SAW), 1);
  assert.equal(p.getSkillManager().getExperience(core.Skill.CONSTRUCTION) - before.xp,
    Math.floor(1787 * core.GameConstants.EXPERIENCE_MULTIPLIER * 10 + 1e-6) / 10);
  assert.deepEqual(witness.operated, ['build']);
  const after = resupplySnapshot(p); ticks(5); assert.deepEqual(resupplySnapshot(p), after);
  resupplyClick(t, f, 'Bank', witness);
  assert.equal(core.Bank.isOpen(p), true, 'unchanged generic Bank fallback');
  assert.deepEqual(witness.operated, ['build', 'bank'], 'generic Bank fallback reports the actual operated action');
  console.log(JSON.stringify({ event: 'maggot-resupply-native-after', witness: witness.rows,
    standing: resupplyStanding, baseXP: 1787, taskTicks: 3, scope: 'supplied access/player; actual map, visible listener, route, tasks and Bank; no socket/client/scout traversal' }));
});

test('optional Maggot chest save/apply/login and projection stay per-player and preserve other varp bits', t => {
  const a = resupplyActor(t), b = resupplyActor(t), { PlayerSave } = require('../dist/game/entity/impl/player/persistence/PlayerSave');
  const key = resupplyModule().BUILT_ATTRIBUTE;
  assert.equal(Object.hasOwn(PlayerSave.fromPlayer(b.p).attributes, key), false, 'canonical default0 omitted');
  resupplyClick(t, a); ticks(3);
  const save = PlayerSave.fromPlayer(a.p); assert.equal(save.attributes[key], 1);
  save.attributes = JSON.parse(JSON.stringify(save.attributes));
  save.applyToPlayer(b.p);
  const sentinel = (1 << 7) | (1 << 30); b.p.getPacketSender().sendConfig(RESUPPLY.varp, sentinel);
  emitMaggotCountLogin(b.p); resupplyAssertBuilt(b.p);
  assert.equal(b.p.getPacketSender().getVarp(RESUPPLY.varp), sentinel | RESUPPLY.bit);
  emitMaggotCountLogin(b.p); assert.equal(b.p.getPacketSender().getVarp(RESUPPLY.varp), sentinel | RESUPPLY.bit);
  const c = resupplyActor(t); emitMaggotCountLogin(c.p); resupplyAssertBuilt(c.p, false);
  assert.equal(c.root, a.root, 'same main-world cache root; no global replacement');
  console.log(JSON.stringify({ event: 'maggot-resupply-native-save', scope: 'registered PlayerSave snapshot/attributeJSON/apply/loginhooks only; no disk/backend/socket/fullfile' }));
});

test('optional Maggot chest stale canonical-built entry and commit reject duplicate payment', t => {
  const f = resupplyActor(t), before = resupplySnapshot(f.p);
  f.p.setAttribute(resupplyModule().BUILT_ATTRIBUTE, 1); // supplied stale projection, not a genuine prior Build
  resupplyClick(t, f); ticks(4); resupplyAssertBuilt(f.p); resupplyAssertNoCost(f, before);
  const g = resupplyActor(t), beforeG = resupplySnapshot(g.p);
  resupplyClick(t, g); ticks(2);
  g.p.setAttribute(resupplyModule().BUILT_ATTRIBUTE, 1); g.p.getPacketSender().sendVarbit(RESUPPLY.varbit, 1);
  ticks(3); resupplyAssertNoCost(g, beforeG); resupplyAssertBuilt(g.p);
});

test('optional Maggot chest repeated clicks and reentrant material callbacks commit only one recipe', t => {
  const f = resupplyActor(t), before = resupplySnapshot(f.p), original = PM.emitCustomEvent;
  let reentered = 0;
  observe(t, PM, 'emitCustomEvent', function(name, event) {
    if (name === 'construction:materials' && event.player === f.p && event.buildable?.key === 'maggot-resupply-chest') {
      reentered++;
      // Native listener receives another click during the synchronous commit; no direct handler call.
      new ObjectActionPacketListener().executeAction(f.p, RESUPPLY.unbuilt, RESUPPLY.x, RESUPPLY.y, 1, 'Build');
      PM.emitCustomEvent('player:interaction-cleared', { player: f.p, reason: 'item' });
    }
    return Reflect.apply(original, this, [name, event]);
  });
  const witness = resupplyClick(t, f);
  // A new ordinary click cancels/replaces the pending index-key action; the replacement may build once.
  resupplyClick(t, f, 'Build', witness); ticks(5); resupplyAssertBuilt(f.p);
  assert.equal(reentered, 1);
  assert.equal(f.p.getInventory().getAmount(core.ItemIdentifiers.MAGIC_STONE), 0);
  assert.equal(f.p.getSkillManager().getExperience(core.Skill.CONSTRUCTION) - before.xp,
    Math.floor(1787 * core.GameConstants.EXPERIENCE_MULTIPLIER * 10 + 1e-6) / 10);
});

test('optional Maggot chest each missing material/tool, noted-only material and low level cost nothing', t => {
  for (const name of ['MAGIC_STONE', 'CUPRONICKEL_BAR', 'ADAMANTITE_BAR', 'IRONWOOD_PLANK', 'HAMMER', 'SAW']) {
    const f = resupplyActor(t); f.p.getInventory().deleteNumber(core.ItemIdentifiers[name], 99);
    const before = resupplySnapshot(f.p); resupplyClick(t, f); ticks(4); resupplyAssertBuilt(f.p, false); resupplyAssertNoCost(f, before);
  }
  const f = resupplyActor(t, 69), before = resupplySnapshot(f.p);
  resupplyClick(t, f); ticks(4); resupplyAssertNoCost(f, before); resupplyAssertBuilt(f.p, false);
  const g = resupplyActor(t); g.p.getInventory().deleteNumber(core.ItemIdentifiers.IRONWOOD_PLANK, 4);
  const noted = core.ItemDefinition.forId(core.ItemIdentifiers.IRONWOOD_PLANK).getNoteId();
  assert.ok(Number.isInteger(noted) && noted > 0); g.p.getInventory().adds(noted, 4);
  const snap = resupplySnapshot(g.p); resupplyClick(t, g); ticks(4); resupplyAssertNoCost(g, snap); resupplyAssertBuilt(g.p, false);
});

test('optional Maggot chest material/tool loss, boost expiry and moved origin at commit cause no partial payment', t => {
  for (const change of [f => f.p.getInventory().deleteNumber(core.ItemIdentifiers.MAGIC_STONE, 1),
    f => f.p.getInventory().deleteNumber(core.ItemIdentifiers.SAW, 1),
    f => f.p.getSkillManager().setCurrentLevels(core.Skill.CONSTRUCTION, 69, false),
    f => f.p.moveTo(new core.Location(f.p.getLocation().getX() + 2, f.p.getLocation().getY(), 0))]) {
    const f = resupplyActor(t); resupplyClick(t, f); ticks(2); change(f);
    const before = resupplySnapshot(f.p); ticks(3); resupplyAssertNoCost(f, before); resupplyAssertBuilt(f.p, false);
  }
});

test('optional Maggot chest crystal saw boost charges only a successful necessary boost and retains the last-charge seed', t => {
  for (const [level, used, success, expectedUsed] of [[67, 0, true, 1], [70, 0, true, 0], [66, 0, false, 0], [67, 28, false, 28], [67, 27, true, 0]]) {
    const f = resupplyActor(t, level, core.ItemIdentifiers.CRYSTAL_SAW);
    f.p.setAttribute('crystal-saw:charges-used', used);
    const before = resupplySnapshot(f.p); resupplyClick(t, f); ticks(3); resupplyAssertBuilt(f.p, success);
    assert.equal(f.p.getAttribute('crystal-saw:charges-used'), expectedUsed);
    if (!success) resupplyAssertNoCost(f, before);
    if (used === 27 && success) { assert.equal(f.p.getInventory().getAmount(core.ItemIdentifiers.CRYSTAL_SAW), 0); assert.equal(f.p.getInventory().getAmount(core.ItemIdentifiers.CRYSTAL_SAW_SEED), 1); }
  }
  const f = resupplyActor(t, 67, core.ItemIdentifiers.CRYSTAL_SAW); resupplyClick(t, f); ticks(2);
  f.p.setAttribute('crystal-saw:charges-used', 28); const snap = resupplySnapshot(f.p); ticks(2);
  resupplyAssertNoCost(f, snap); resupplyAssertBuilt(f.p, false);
});

test('optional Maggot chest native tool alternatives and temporary Construction boost use existing helpers', t => {
  const f = resupplyActor(t, 69); f.p.getSkillManager().setCurrentLevels(core.Skill.CONSTRUCTION, 70, false);
  resupplyClick(t, f); ticks(3); resupplyAssertBuilt(f.p);
  for (const [tool, slot, removed] of [[core.ItemIdentifiers.IMCANDO_HAMMER, core.Equipment.WEAPON_SLOT, core.ItemIdentifiers.HAMMER],
    [core.ItemIdentifiers.AMYS_SAW_OFF_HAND_, core.Equipment.SHIELD_SLOT, core.ItemIdentifiers.SAW]]) {
    const g = resupplyActor(t); g.p.getInventory().deleteNumber(removed, 1); g.p.getEquipment().setItem(slot, new core.Item(tool, 1));
    resupplyClick(t, g); ticks(3); resupplyAssertBuilt(g.p); assert.equal(g.p.getEquipment().get(slot).getId(), tool);
  }
});

test('optional Maggot chest interruptions clear pending work without costs and allow a later build', t => {
  const interruptions = [f => f.p.getMovementQueue().walkToReset(),
    f => PM.emitCustomEvent('player:interaction-cleared', { player: f.p, reason: 'item' }),
    f => PM.emitCustomEvent('player:interaction-cleared', { player: f.p, reason: 'attack' }),
    f => PM.emitPlayerLogout({ player: f.p, username: f.p.getUsername() }),
    f => PM.emitPlayerDisconnect({ player: f.p, username: f.p.getUsername(), source: 'fixture' }),
    f => PM.emitPlayerBeforeDeath({ player: f.p, preventDeath: false })];
  for (const interrupt of interruptions) {
    const f = resupplyActor(t); resupplyClick(t, f); ticks(1); interrupt(f);
    const before = resupplySnapshot(f.p); ticks(4); resupplyAssertNoCost(f, before); resupplyAssertBuilt(f.p, false);
    resupplyClick(t, f); ticks(3); resupplyAssertBuilt(f.p);
  }
});

test('optional Maggot chest carried Ironwood sack, bounded material discount and outfit multiplier reuse normal events', t => {
  const f = resupplyActor(t); f.p.getInventory().deleteNumber(core.ItemIdentifiers.IRONWOOD_PLANK, 3);
  f.p.getInventory().adds(core.ItemIdentifiers.PLANK_SACK, 1);
  f.p.setAttribute('storage-items:plank-sack', [[core.ItemIdentifiers.IRONWOOD_PLANK, 3]]);
  resupplyClick(t, f); ticks(3); resupplyAssertBuilt(f.p);
  assert.equal(f.p.getInventory().getAmount(core.ItemIdentifiers.IRONWOOD_PLANK), 0);
  assert.equal(f.p.getAttribute('storage-items:plank-sack'), null);
  const g = resupplyActor(t), before = resupplySnapshot(g.p), original = PM.emitCustomEvent;
  let materialCalls = 0, outfitCalls = 0;
  observe(t, PM, 'emitCustomEvent', function(name, event) {
    const result = Reflect.apply(original, this, [name, event]);
    if (event.player === g.p && name === 'construction:materials') {
      materialCalls++;
      event.materials = event.materials.map(([id, n]) => [id, id === core.ItemIdentifiers.IRONWOOD_PLANK ? 0 : n]);
    }
    if (event.player === g.p && name === 'construction:outfit-multiplier') { outfitCalls++; event.multiplier *= 1.025; }
    return result;
  });
  resupplyClick(t, g); ticks(3); resupplyAssertBuilt(g.p);
  assert.equal(materialCalls, 1); assert.equal(outfitCalls, 1);
  assert.equal(g.p.getInventory().getAmount(core.ItemIdentifiers.IRONWOOD_PLANK), 4);
  // SkillManager stores tenths; getExperience() is the whole-XP display accessor.
  // Match the existing Carpenter outfit test's stored-delta measurement, retaining the fractional award.
  assert.equal(Math.round((g.p.getSkillManager().getSkills().experience[core.Skill.CONSTRUCTION.getIndex()] - before.storedXp) * 10) / 10,
    Math.floor(1787 * 1.025 * core.GameConstants.EXPERIENCE_MULTIPLIER * 10 + 1e-6) / 10);
  assert.equal(g.p.getSkillManager().getExperience(core.Skill.CONSTRUCTION),
    Math.floor(before.storedXp + Math.floor(1787 * 1.025 * core.GameConstants.EXPERIENCE_MULTIPLIER * 10 + 1e-6) / 10),
    'whole-XP display is projected from the complete stored total');
  // The discount/outfit are supplied hook controls, not an actual equipped league fragment/outfit integration claim.
});

test('optional Maggot chest simultaneous players pay independently for the same physical cache root', t => {
  const a = resupplyActor(t), b = resupplyActor(t);
  const beforeB = resupplySnapshot(b.p);
  resupplyClick(t, a); ticks(3); resupplyAssertBuilt(a.p);
  resupplyAssertBuilt(b.p, false); resupplyAssertNoCost(b, beforeB);
  assert.equal(a.root, b.root);
  resupplyClick(t, b); ticks(3); resupplyAssertBuilt(b.p);
  assert.equal(a.root.getId(), RESUPPLY.root);
});

test('optional Maggot chest full inventory and Inspect retain tools and expose only documented requirements', t => {
  const f = resupplyActor(t);
  while (f.p.getInventory().getFreeSlots() > 0) f.p.getInventory().adds(core.ItemIdentifiers.LOGS, 1);
  const before = resupplySnapshot(f.p), lines = [], send = f.p.sendMessage;
  observe(t, f.p, 'sendMessage', function(text, ...args) {
    lines.push(text); return Reflect.apply(send, this, [text, ...args]);
  });
  resupplyClick(t, f, 'Inspect'); ticks(3); resupplyAssertNoCost(f, before); resupplyAssertBuilt(f.p, false);
  assert.ok(lines.some(text => text.includes('70 Construction') && text.includes('4 ironwood planks')),
    'repository-owned requirement text, not a captured retail sentence');
  resupplyClick(t, f); ticks(3); resupplyAssertBuilt(f.p);
  assert.equal(f.p.getInventory().getAmount(core.ItemIdentifiers.HAMMER), 1);
  assert.equal(f.p.getInventory().getAmount(core.ItemIdentifiers.SAW), 1);
});

test('optional Maggot chest removed carried sack or removed/depleted boosted saw cannot pay partially', t => {
  const f = resupplyActor(t); f.p.getInventory().deleteNumber(core.ItemIdentifiers.IRONWOOD_PLANK, 4);
  f.p.getInventory().adds(core.ItemIdentifiers.PLANK_SACK, 1);
  f.p.setAttribute('storage-items:plank-sack', [[core.ItemIdentifiers.IRONWOOD_PLANK, 4]]);
  resupplyClick(t, f); ticks(2); f.p.getInventory().deleteNumber(core.ItemIdentifiers.PLANK_SACK, 1);
  const before = resupplySnapshot(f.p); ticks(2); resupplyAssertNoCost(f, before); resupplyAssertBuilt(f.p, false);
  assert.deepEqual(f.p.getAttribute('storage-items:plank-sack'), [[core.ItemIdentifiers.IRONWOOD_PLANK, 4]]);
  const g = resupplyActor(t, 67, core.ItemIdentifiers.CRYSTAL_SAW); resupplyClick(t, g); ticks(2);
  g.p.getInventory().deleteNumber(core.ItemIdentifiers.CRYSTAL_SAW, 1);
  const snap = resupplySnapshot(g.p); ticks(2); resupplyAssertNoCost(g, snap); resupplyAssertBuilt(g.p, false);
});

test('optional Maggot chest wrong anchor or supplied private copy cannot start a build', t => {
  // The generic Sailing amenity also owns this cache name/site. A Maggot refusal
  // must be consumed, not fall through to its immediate material payment.
  const Amenities = require('../plugins/skills/sailing/Amenities.Sailing');
  const site = Amenities._test.siteAt(RESUPPLY.root);
  assert.equal(site?.site.loc, 'amenity_bankchest_sangvesti');
  const sailingBuilt = Amenities._test.BUILT_ATTRIBUTE(site.site.varbit);
  const saves = [], originalCustom = PM.emitCustomEvent;
  observe(t, PM, 'emitCustomEvent', function(name, event) {
    if (name === 'persistence:save') saves.push(event.player);
    return Reflect.apply(originalCustom, this, [name, event]);
  });
  function refused(f, object) {
    const before = resupplySnapshot(f.p), previousSailing = f.p.getAttribute(sailingBuilt);
    const at = object.getLocation(), saveCount = saves.filter(p => p === f.p).length;
    assert.equal(PM.emitObjectInteraction({ player: f.p, object, objectId: RESUPPLY.root,
      definition: core.ObjectDefinition.forPlayer(RESUPPLY.root, f.p), clickType: 1, option: 'build',
      location: { x: at.getX(), y: at.getY(), z: at.getZ() }, handled: false }), true,
      'the owning root consumes refusal before the generic Sailing payment');
    // Check synchronous fallback costs before ticks as well as delayed work afterwards.
    resupplyAssertNoCost(f, before); resupplyAssertBuilt(f.p, false);
    assert.equal(f.p.getAttribute(sailingBuilt), previousSailing, 'no generic amenity state written');
    return () => {
      ticks(4); resupplyAssertNoCost(f, before); resupplyAssertBuilt(f.p, false);
      assert.equal(f.p.getAttribute(sailingBuilt), previousSailing, 'no delayed generic amenity state written');
      assert.equal(saves.filter(p => p === f.p).length, saveCount, 'no chest save requested');
    };
  }
  // Supplemental callback-level guards use supplied native objects; ordinary map/route
  // proof belongs to the first success case, not these unreachable copies.
  for (const at of [new core.Location(RESUPPLY.x + 3, RESUPPLY.y, 0), new core.Location(RESUPPLY.x, RESUPPLY.y, 1)]) {
    const f = resupplyActor(t), object = new core.GameObject(RESUPPLY.root, at, 10, 1);
    refused(f, object)();
  }
  const f = resupplyActor(t), previous = f.p.getPrivateArea();
  // The marker probes refusal only, not a real owned scene; keep the restore check.
  const privateCopy = new core.GameObject(RESUPPLY.root, new core.Location(RESUPPLY.x, RESUPPLY.y, 0), 10, 1);
  const originalArea = privateCopy.getPrivateArea, marker = {};
  const areaObserver = t.mock.method(privateCopy, 'getPrivateArea', () => marker);
  let afterRestore;
  try { afterRestore = refused(f, privateCopy); }
  finally { areaObserver.mock.restore(); }
  assert.equal(privateCopy.getPrivateArea, originalArea); assert.equal(f.p.getPrivateArea(), previous);
  afterRestore();
});

test('legacy Sailing Sangvesti state survives both registered login orders and refuses another Build without costs', t => {
  const Amenities = require('../plugins/skills/sailing/Amenities.Sailing');
  const { PlayerSave } = require('../dist/game/entity/impl/player/persistence/PlayerSave');
  const site = Amenities._test.siteAt(RESUPPLY.root);
  const canonical = Amenities._test.BUILT_ATTRIBUTE(site.site.varbit);
  assert.equal(canonical, 'sailing:amenity-bankchest-sangvesti');
  assert.equal(resupplyModule().BUILT_ATTRIBUTE, canonical, 'both consumers use one saved truth');
  const sailing = sailingAmenityLogins.map(({ hook }) => hook);
  const maggot = PM.loginHooks.filter(hook => hook.pluginName === 'MaggotKing' && hook.handlerName === 'sync');
  assert.equal(sailing.length, 1); assert.equal(maggot.length, 1);
  assert.equal(sailingAmenityLogins[0].callback.name, 'login');
  assert.equal(sailing[0].pluginName, 'Sailing');
  assert.equal(sailing[0].handlerName, 'login');
  assert.equal(PM.loginHooks.filter(hook => hook === sailing[0]).length, 1, 'the original registered wrapper remains installed');
  const staleBuild = PM.beforeObjectInteractionHooks.filter(hook =>
    hook.pluginName === 'MaggotKing' && hook.handlerName === 'refuseStaleBuild');
  assert.equal(staleBuild.length, 1, 'one owning stale-event guard is registered');
  // Actual registered consumer wrappers, exercised in both orders. This is not a socket login.
  for (const order of [[sailing[0], maggot[0]], [maggot[0], sailing[0]]]) {
    const f = resupplyActor(t), p = f.p;
    p.setAttribute(canonical, 1); // pre-existing Sailing save, without the unmerged Maggot flag
    const snapshot = PlayerSave.fromPlayer(p).attributes;
    assert.equal(snapshot[canonical], 1);
    assert.equal(Object.hasOwn(snapshot, 'maggot-king:resupply-chest-built'), false);
    const sentinel = (1 << 7) | (1 << 30), writes = [], send = p.getPacketSender().sendVarbit;
    p.getPacketSender().sendConfig(RESUPPLY.varp, sentinel); // stale unbuilt projection at login
    const watch = t.mock.method(p.getPacketSender(), 'sendVarbit', function(id, value) {
      if (id === RESUPPLY.varbit) writes.push(value);
      return Reflect.apply(send, this, [id, value]);
    });
    try {
      const event = { player: p, username: p.getUsername(), isNewAccount: false, profile: p.getProfile() };
      for (const hook of order) hook.handler(event);
      assert.deepEqual(writes, [1, 1], 'neither registered login consumer resets the existing chest');
      resupplyAssertBuilt(p);
      assert.equal(p.getPacketSender().getVarp(RESUPPLY.varp), sentinel | RESUPPLY.bit);
      const before = resupplySnapshot(p);
      input(p, () => new ObjectActionPacketListener().executeAction(p, RESUPPLY.unbuilt,
        RESUPPLY.x, RESUPPLY.y, 1, 'Build')); // stale visible-ID input, not a new eligible build
      ticks(4); resupplyAssertNoCost(f, before); resupplyAssertBuilt(p);
      const definition = core.ObjectDefinition.forPlayer(RESUPPLY.root, p);
      assert.equal(definition.id, RESUPPLY.built);
      assert.equal(definition.getInteractions()[0].toLowerCase(), 'bank',
        'the current slot is Bank; the explicit Build below is a contradictory direct event');
      const supplied = { player: p, object: f.root, objectId: RESUPPLY.root,
        definition, clickType: 1, option: 'build',
        location: { x: RESUPPLY.x, y: RESUPPLY.y, z: RESUPPLY.z }, handled: false };
      assert.equal(PM.emitObjectInteraction({ ...supplied, option: 'bank' }), false,
        'legitimate Bank remains unanswered for ObjectActionPacketListener fallback');
      // Isolated calls of the actual registered guard: supplied negative fields are not packet proof.
      const foreignRoot = new core.GameObject(RESUPPLY.built,
        new core.Location(RESUPPLY.x, RESUPPLY.y, RESUPPLY.z), 10, 1);
      for (const delta of [{ option: 'Bank' }, { option: 'Inspect' }, { option: null },
        { clickType: 2 }, { objectId: RESUPPLY.built }, { object: foreignRoot }]) {
        const event = { ...supplied, ...delta };
        staleBuild[0].handler(event);
        assert.equal(event.handled, false, 'the guard leaves other actions, slots and roots alone');
      }
      const handled = { ...supplied, handled: true };
      staleBuild[0].handler(handled); assert.equal(handled.handled, true);
      p.setAttribute(canonical, 0);
      try {
        const unbuilt = { ...supplied };
        staleBuild[0].handler(unbuilt);
        assert.equal(unbuilt.handled, false, 'unbuilt state keeps the ordinary named Build path');
      } finally { p.setAttribute(canonical, 1); }
      resupplyAssertNoCost(f, before); resupplyAssertBuilt(p);
      // This direct contradictory event tests refusal ownership, not a second packet/Bank route.
      assert.equal(PM.emitObjectInteraction({ player: p, object: f.root, objectId: RESUPPLY.root,
        definition: core.ObjectDefinition.forPlayer(RESUPPLY.root, p), clickType: 1, option: 'build',
        location: { x: RESUPPLY.x, y: RESUPPLY.y, z: RESUPPLY.z }, handled: false }), true,
        'registered owning handler consumes stale Build rather than generic Sailing payment');
      ticks(4); resupplyAssertNoCost(f, before); resupplyAssertBuilt(p);
      assert.equal(p.getPacketSender().getVarp(RESUPPLY.varp), sentinel | RESUPPLY.bit);
    } finally { watch.mock.restore(); }
  }
});

test('Sangvesti Build refuses incomplete Blood Moon Rises and accepts the completed quest without a new lair prerequisite', t => {
  const locked = resupplyActor(t, 70, core.ItemIdentifiers.SAW, false);
  locked.p.setAttribute(QUEST_ATTRIBUTE, 100); // supplied mid-quest scene access, not natural quest traversal
  assert.equal(Common.questComplete(locked.p), false);
  const before = resupplySnapshot(locked.p), lines = [], send = locked.p.sendMessage;
  const watch = t.mock.method(locked.p, 'sendMessage', function(text, ...args) {
    lines.push(text); return Reflect.apply(send, this, [text, ...args]);
  });
  try {
    resupplyClick(t, locked); ticks(4);
    resupplyAssertNoCost(locked, before); resupplyAssertBuilt(locked.p, false);
    assert.ok(lines.some(text => text.includes('complete The Blood Moon Rises')));
  } finally { watch.mock.restore(); }
  const allowed = resupplyActor(t);
  assert.equal(Common.questComplete(allowed.p), true);
  assert.equal(Instance.sessionOf(allowed.p), null, 'the completed quest suffices without entering a lair');
  const positive = resupplySnapshot(allowed.p);
  resupplyClick(t, allowed); ticks(3); resupplyAssertBuilt(allowed.p);
  assert.equal(allowed.p.getInventory().getAmount(core.ItemIdentifiers.MAGIC_STONE), 0);
  assert.equal(allowed.p.getSkillManager().getExperience(core.Skill.CONSTRUCTION) - positive.xp,
    Math.floor(1787 * core.GameConstants.EXPERIENCE_MULTIPLIER * 10 + 1e-6) / 10);
});

test('Sangvesti quest eligibility is rechecked before third-tick payment and a later eligible build can succeed', t => {
  const f = resupplyActor(t);
  resupplyClick(t, f); ticks(2);
  f.p.setAttribute(QUEST_ATTRIBUTE, 100); // explicit invalidation checkpoint while the task is pending
  assert.equal(Common.questComplete(f.p), false);
  const before = resupplySnapshot(f.p);
  ticks(3); resupplyAssertNoCost(f, before); resupplyAssertBuilt(f.p, false);
  f.p.setAttribute(QUEST_ATTRIBUTE, QUEST_COMPLETE);
  assert.equal(Common.questComplete(f.p), true);
  resupplyClick(t, f); ticks(3); resupplyAssertBuilt(f.p);
  assert.equal(f.p.getInventory().getAmount(core.ItemIdentifiers.MAGIC_STONE), 0);
});

test('optional Maggot chest shutdown cancels pending payment and leaves no delayed completion', t => {
  const f = resupplyActor(t); resupplyClick(t, f); ticks(2);
  const before = resupplySnapshot(f.p);
  PM.emitServerShutdown({}); ticks(4); resupplyAssertNoCost(f, before); resupplyAssertBuilt(f.p, false);
});


test('the entry cutscene runs on the ticks live implies, counted from the click', t => {
  const p = player(t);
  const log = [];
  const sender = p.getPacketSender();
  const base = core.World.getProcessCycle();
  const stamp = (...what) => log.push([core.World.getProcessCycle() - base, ...what]);
  t.mock.method(sender, 'sendVarbit', (id, value) => { stamp('varbit', id, value); return sender; });
  t.mock.method(sender, 'sendSong', id => { stamp('song', id); return sender; });
  t.mock.method(sender, 'closeSubInterface', () => { stamp('close'); return sender; });
  const session = enter(p);
  ticks(2);
  const at = (tick, ...what) => log.filter(entry => entry[0] === tick && what.every((value, i) => entry[i + 1] === value));
  assert.equal(at(1, 'varbit', Common.BUSY_VARBIT, 1).length, 1, 'busy and the fade-out come a tick after the click (live click+1)');
  assert.equal(at(2, 'varbit', Common.MINIMAP_STATE_VARBIT, 2).length, 1, 'the minimap goes off a tick later');
  assert.equal(session.spawnCycle - base, 4, 'the rebuild and teleport come three ticks after the click, the boss one tick after them');
  assert.equal(at(4, 'varbit', Common.MINIMAP_STATE_VARBIT, 0).length, 1);
  assert.equal(at(4, 'varbit', Common.BUSY_VARBIT, 0).length, 1, 'busy ends with the fade back in');
  assert.equal(at(4, 'song', Instance.MUSIC_TRACK).length, 2, 'the track is sent twice in one tick');
  assert.equal(at(6, 'close').length, 1, 'the overlay closes six ticks after the click');
});

test('a screech resumes attacks at +11 around a melee phase and +13 between ranged and magic', t => {
  const gap = (hp, phase) => {
    const p = player(t);
    const session = enter(p);
    const fight = session.fight;
    invulnerable(p);
    quiet(fight);
    session.boss.setHitpoints(hp);
    fight.phase = phase;
    fight.previousStyle = phase === 'melee' ? 'ranged' : phase;
    fight.previousPhase = null;
    const start = fight.tick;
    fight.screech();
    until(() => fight.phase !== 'screech', 6, 'the screech ends');
    return { next: fight.nextAttack - start, phase: fight.phase };
  };
  assert.deepEqual(gap(1200, 'ranged'), { next: 13, phase: 'magic' });
  assert.deepEqual(gap(1200, 'magic'), { next: 13, phase: 'ranged' });
  assert.deepEqual(gap(900, 'ranged'), { next: 11, phase: 'melee' }, 'into melee');
  assert.deepEqual(gap(900, 'melee'), { next: 11, phase: 'magic' }, 'out of melee (previousStyle ranged)');
  assert.deepEqual(gap(250, 'melee'), { next: 11, phase: 'melee' }, 'melee to melee at the end');
});

test('larva launches: singles alternate, batches of 2, 3 and 4 spawn that many tiles in pairs', t => {
  const p = player(t);
  const session = enter(p);
  const fight = session.fight;
  const near = (x, anchor) => Math.abs(x - anchor) <= 1;
  for (let round = 0; round < 40; round++) {
    for (const count of [2, 3, 4]) {
      const tiles = fight.larvaSpawnTiles(count, true);
      assert.equal(tiles.length, count, `a batch of ${count} spawns ${count} larvae`);
      assert.equal(new Set(tiles.map(tile => tile.join())).size, count, 'on distinct tiles');
      assert.ok(tiles.every(([x]) => near(x, 2907) || near(x, 2917)));
      assert.ok(tiles.some(([x]) => x === 2907) && tiles.some(([x]) => x === 2917), 'both anchors are used');
      if (count === 3) {
        const west = tiles.filter(([x]) => x < 2910).length;
        assert.ok(west === 1 || west === 2, 'three = one pair and one single, either side');
      }
    }
  }
  fight.west = true;
  assert.deepEqual(fight.larvaSpawnTiles(1, false).map(([x]) => x), [2907]);
  assert.deepEqual(fight.larvaSpawnTiles(1, false).map(([x]) => x), [2917]);
});

test('every Vampyrium weapon name resolves to an item id', () => {
  assert.equal(Fight.VAMPYRIUM_WEAPONS.length, 18, 'the Wiki lists 18 weapons for Trying to fit in');
  const unresolved = Fight.VAMPYRIUM_WEAPONS.filter(key => !Number.isInteger(core.ItemIdentifiers[key]));
  assert.deepEqual(unresolved, []);
});

test('a bile pool placed the tick a player arrives on it hits on the next tick; the exit cutscene runs once', t => {
  const p = player(t);
  const session = enter(p);
  const fight = session.fight;
  quiet(fight);
  p.moveTo(session.tile([2910, 8034, 0]));
  p.setNeedsPlacement(false);
  ticks(2);
  const target = session.tile([2911, 8034, 0]);
  const hp = p.getHitpoints();
  Common.later(1, () => fight.placePool(target, Fight.BILE_POISON));
  input(p, () => p.getMovementQueue().addFirstStep(target));
  assert.ok(p.getLocation().equals(target), 'the player arrived on the placement tick');
  assert.equal(p.getHitpoints(), hp, 'the contact has not hit yet');
  ticks(1);
  assert.ok(p.getHitpoints() < hp, 'the contact hits on the next tick');
  const fades = [];
  t.mock.method(Common, 'fade', (player, out) => { fades.push(out); });
  session.leaveThroughExit();
  session.leaveThroughExit();
  ticks(6);
  assert.deepEqual(fades, [true, false], 'a second click does not queue a second cutscene');
});

test('the boss holds its column far away, aligns in the windup only, and stands still between slams (live rule)', t => {
  const p = player(t);
  const session = enter(p);
  const fight = session.fight;
  invulnerable(p);
  quiet(fight);
  const bossTile = () => session.worldTile(session.boss.getLocation()).slice(0, 2);
  const place = (bx, by, px) => {
    session.boss.moveTo(session.tile([bx, by, 0]));
    session.boss.setNeedsPlacement?.(false);
    p.moveTo(session.tile([px, 8035, 0]));
    p.setNeedsPlacement(false);
  };
  // Ranged: centre 2908. A player four tiles off does not move it; five tiles off does, one tile.
  fight.phase = 'ranged'; fight.row = 8039; fight.windup = false;
  place(2906, 8039, 2912);
  fight.track();
  assert.deepEqual(bossTile(), [2906, 8039], 'four tiles off the centre: held');
  place(2906, 8039, 2913);
  fight.track();
  assert.deepEqual(bossTile(), [2907, 8039], 'five tiles off: one step towards the player');
  place(2910, 8039, 2908);
  fight.track();
  assert.deepEqual(bossTile(), [2910, 8039], 'four tiles west of the centre: held');
  // Melee after the first slam: never walks along the row, however the player moves.
  fight.phase = 'melee'; fight.row = 8037; fight.windup = false;
  place(2906, 8037, 2916);
  fight.track();
  assert.deepEqual(bossTile(), [2906, 8037], 'between slams the boss stays put');
  // Melee windup: walks one tile a tick until its centre is on the player's column, then stops.
  fight.windup = true;
  place(2906, 8037, 2910);
  fight.track();
  assert.deepEqual(bossTile(), [2907, 8037]);
  fight.track(); fight.track();
  assert.deepEqual(bossTile(), [2908, 8037], 'centre (2910) is on the player');
  fight.track();
  assert.deepEqual(bossTile(), [2908, 8037]);
  // The first slam ends the windup.
  fight.slam();
  assert.equal(fight.windup, false);
});

test('one larva batch per fight: the first launch at 299 hit points or fewer, singles before and after', t => {
  const p = player(t);
  const session = enter(p);
  const fight = session.fight;
  invulnerable(p);
  quiet(fight);
  const launch = hp => {
    for (const larva of [...fight.larvae]) fight.removeLarva(larva);
    session.boss.setHitpoints(hp);
    fight.spawnLarvae();
    return fight.larvae.size;
  };
  assert.equal(launch(1100), 1);
  assert.equal(launch(400), 1);
  assert.equal(launch(280), 4, 'the batch');
  assert.equal(launch(150), 1, 'back to one');
  assert.equal(launch(60), 1);
});

test('the exit puts the player on the tile live does, not on the doorway', () => {
  assert.deepEqual(Common.data.outside, [2679, 7850, 0]);
  assert.notDeepEqual(Common.data.outside, Common.data.entrance);
});

test('the scoreboard lists the personal and world figures in live order', t => {
  const file = path.join(os.tmpdir(), `maggot-scoreboard-${process.pid}-${Date.now()}.json`);
  Scoreboard._useFile(file);
  try {
    const p = player(t);
    Scoreboard.died(p);
    Scoreboard.killed(237);
    Scoreboard.killed(120);
    const text = Scoreboard.lines(p, { kills: 1234, best: 237, format: ticks => Rewards && require('../plugins/bosses/maggotking/Recovery.MaggotKing').formatDuration(ticks) });
    const C = Scoreboard.COMPONENT;
    assert.equal(text.get(C.title), 'Maggot King Statistics');
    assert.equal(text.get(C.kills), '1,234');
    assert.equal(text.get(C.deaths), '1');
    assert.equal(text.get(C.best), '2:22');
    assert.equal(text.get(C.worldKills), '2');
    assert.equal(text.get(C.worldDeaths), '1');
    assert.equal(text.get(C.worldBest), '1:12');
    for (const name of Object.values(C)) assert.ok(core.CacheDefinitions.getComponentId(`${Scoreboard.INTERFACE_NAME}:${name}`) > 0, name);
    assert.ok(core.CacheDefinitions.getLocId(Scoreboard.SCOREBOARD_LOC) === 61105);
    assert.equal(core.ObjectDefinition.forId(61105).getName(), Scoreboard.SCOREBOARD_NAME,
      'the hook is registered by the loc\'s own display name');
  } finally {
    Scoreboard._useFile(SCOREBOARD_FILE);
    fs.rmSync(file, { force: true });
  }
});

test('using the corpse plays the picking animation on the click and gives the loot two ticks later', t => {
  const owner = player(t), session = enter(owner);
  invulnerable(owner);
  core.CombatFactory.addPendingHit(new core.PendingHit(owner, session.boss, core.CombatFactory.RANGED_COMBAT,
    { damage: 1500, delay: 0, rollAccuracy: false, experience: false }));
  until(() => session.corpse, 25, 'the native death leaves the corpse');
  const animations = [];
  t.mock.method(owner, 'performAnimation', animation => animations.push(animation.getId()));
  let rolled = 0;
  const observer = PM.createApi('MaggotCorpseLootDelay');
  observer.onCustomEvent('npc-drops:roll', event => { if (event.player === owner) rolled++; });
  assert.equal(Rewards.openStomach({ player: owner, npc: session.corpse }), true);
  assert.deepEqual(animations, [Rewards.PICKING_ANIMATION]);
  assert.equal(rolled, 0, 'nothing is given on the click tick');
  for (let tick = 0; tick < Rewards.LOOT_DELAY_TICKS; tick++) core.TaskManager.process();
  assert.equal(rolled, 1);
});

test('a Logout click between the corpse click and the loot tick keeps the harvest: the real removal delivers it before the save', t => {
  const owner = player(t), session = enter(owner);
  invulnerable(owner);
  core.CombatFactory.addPendingHit(new core.PendingHit(owner, session.boss, core.CombatFactory.RANGED_COMBAT,
    { damage: 1500, delay: 0, rollAccuracy: false, experience: false }));
  until(() => session.corpse, 25, 'the native death leaves the corpse');
  let rolled = 0;
  const observer = PM.createApi('MaggotCorpseLogout');
  observer.onCustomEvent('npc-drops:roll', event => { if (event.player === owner) rolled++; });
  const held = () => owner.getInventory().getItems().filter(item => item && item.getId() > 0).length;
  const before = held();
  assert.equal(Rewards.openStomach({ player: owner, npc: session.corpse }), true);
  // Player.onLogout: the area's leave, the logout hooks, then the save; observe the state at the hooks' end.
  core.World.getPlayers().remove(owner);
  assert.equal(rolled, 1, 'the roll was made before the save');
  assert.ok(held() > before, 'and the harvest is in the pack');
  for (let tick = 0; tick < Rewards.LOOT_DELAY_TICKS + 2; tick++) core.TaskManager.process();
  assert.equal(rolled, 1, 'the scheduled delivery does not roll again');
});

test('a Logout click in the loot window with a full pack leaves the overflow outside the lair, where it outlives the destroyed copy', t => {
  const owner = player(t), session = enter(owner);
  invulnerable(owner);
  core.CombatFactory.addPendingHit(new core.PendingHit(owner, session.boss, core.CombatFactory.RANGED_COMBAT,
    { damage: 1500, delay: 0, rollAccuracy: false, experience: false }));
  until(() => session.corpse, 25, 'the native death leaves the corpse');
  const inventory = owner.getInventory();
  for (let slot = 0; slot < 28; slot++) inventory.adds(core.ItemIdentifiers.SHARK, 1);
  assert.equal(inventory.getFreeSlots(), 0, 'the pack is full');
  assert.equal(Rewards.openStomach({ player: owner, npc: session.corpse }), true);
  core.World.getPlayers().remove(owner);
  for (let tick = 0; tick < 6; tick++) core.TaskManager.process();
  assert.equal(session.area.isDestroyed(), true, 'the lair copy is gone');
  const outside = Common.loc(Common.data.outside);
  const username = owner.getUsername();
  const left = [...core.World.getItems()].filter(entry => entry && entry.getOwner() === username);
  assert.ok(left.length > 0, 'the overflow is still in the world');
  assert.ok(left.every(entry => entry.getPosition().equals(outside) && entry.privateArea == null),
    "this player's overflow is on the exit tile outside, in no private area, not in the destroyed copy");
});

test('the boss bar opens two ticks after the first boss, follows its hitpoints and fades four ticks after the kill', t => {
  const p = player(t);
  const events = [];
  const emit = PM.emitCustomEvent.bind(PM);
  t.mock.method(PM, 'emitCustomEvent', (name, event) => {
    if (name.startsWith('boss-hud:') && event?.player === p) events.push([core.World.getProcessCycle(), name, event]);
    return emit(name, event);
  });
  const session = enter(p);
  const spawn = session.spawnCycle;
  invulnerable(p);
  quiet(session.fight);
  ticks(3);
  const shown = events.filter(([, name]) => name === 'boss-hud:show');
  assert.equal(shown.length, 1);
  assert.equal(shown[0][0] - spawn, 2, 'two ticks after the boss is added');
  assert.equal(shown[0][2].npcId, core.NpcIdentifiers.MAGGOT_KING);
  assert.equal(shown[0][2].maximum, 1500);
  session.boss.setHitpoints(1400);
  ticks(1);
  assert.deepEqual(events.filter(([, name]) => name === 'boss-hud:update').map(([, , e]) => e.current), [1400]);
  core.CombatFactory.addPendingHit(new core.PendingHit(p, session.boss, core.CombatFactory.RANGED_COMBAT,
    { damage: 1500, delay: 0, rollAccuracy: false, experience: false }));
  until(() => session.corpse, 25, 'the native death leaves the corpse');
  const removed = core.World.getProcessCycle();
  ticks(4);
  const hide = events.find(([, name]) => name === 'boss-hud:hide');
  assert.ok(hide, 'the bar is hidden');
  assert.ok(hide[0] - removed >= 0 && hide[0] - removed <= 4);
});

test('a carrion impact, fragment, slam or larva that misses shows no hitsplat at all; one that touches shows its damage', t => {
  const p = player(t);
  const session = enter(p);
  const fight = session.fight;
  invulnerable(p);
  quiet(fight);
  const splats = spec => {
    const hit = new core.PendingHit(session.boss, p, core.CombatFactory.MELEE_COMBAT,
      { delay: 0, rollAccuracy: false, experience: false, damage: 0, bypassProtectionPrayer: true });
    fight.landBlow(hit, spec);
    return hit.getHits().length;
  };
  const elsewhere = session.tile([2905, 8036, 0]);
  p.moveTo(session.tile([2911, 8033, 0]));
  assert.equal(splats({ kind: 'carrion', location: elsewhere, range: [10, 18] }), 0, 'carrion two tiles away: nothing');
  assert.equal(splats({ kind: 'fragment', location: elsewhere, range: [3, 6] }), 0);
  assert.equal(splats({ kind: 'slam', minX: 2905, maxX: 2907 }), 0, 'outside the slam columns');
  assert.equal(splats({ kind: 'screech', slot: 0 }), 0, 'no protection prayer: no pulse');
  const missed = new core.PendingHit(session.boss, p, core.CombatFactory.MELEE_COMBAT,
    { delay: 0, rollAccuracy: false, experience: false, damage: 0, bypassProtectionPrayer: true });
  fight.landBlow(missed, { kind: 'carrion', location: elsewhere, range: [10, 18] });
  assert.equal(missed.silentImpact, true, 'a blow with no splat is marked silent: the player\'s block sound does not play for it');
  const touched = new core.PendingHit(session.boss, p, core.CombatFactory.MELEE_COMBAT,
    { delay: 0, rollAccuracy: false, experience: false, damage: 0, bypassProtectionPrayer: true });
  fight.landBlow(touched, { kind: 'carrion', location: p.getLocation().clone(), range: [10, 18] });
  assert.notEqual(touched.silentImpact, true, 'a blow that touches keeps its sound');
  assert.equal(splats({ kind: 'carrion', location: p.getLocation().clone(), range: [10, 18] }), 1, 'under the carrion: a splat');
  assert.equal(splats({ kind: 'slam', minX: 2910, maxX: 2912 }), 1, 'in the slam columns: a splat');
});

test('a larva appears on its spawn row and takes its first step the tick after', t => {
  const p = player(t);
  const session = enter(p);
  const fight = session.fight;
  quiet(fight);
  invulnerable(p);
  session.boss.setHitpoints(1200);
  fight.at(1, () => fight.spawnLarvae());
  ticks(1);
  const larva = [...fight.larvae][0];
  assert.ok(larva, 'launched on the fight tick');
  const spawnRow = session.worldTile(larva.npc.getLocation())[1];
  assert.ok(spawnRow === 8043 || spawnRow === 8044);
  ticks(1);
  assert.equal(session.worldTile(larva.npc.getLocation())[1], spawnRow - 1, 'one tile south the tick after the add');
});

test('the screech graphics ride the boss\'s own update (slots 10 then 15), not a viewer packet a tick behind', t => {
  const p = player(t);
  const session = enter(p);
  const fight = session.fight;
  quiet(fight);
  invulnerable(p);
  const sent = [];
  t.mock.method(p.getPacketSender(), 'sendNpcSpotAnimationSpecific', (...args) => { sent.push(args); return p.getPacketSender(); });
  fight.screech();
  assert.equal(session.boss.getSlotGraphics().get(10)?.getId(), 3793, 'slot 10 with the screech animation');
  ticks(1); ticks(1);
  fight.screechAftermath([]);
  assert.equal(session.boss.getSlotGraphics().get(15)?.getId(), 3794, 'slot 15 three ticks after');
  assert.deepEqual(sent, [], 'no standalone packet');
});

test('a carrion pile or fleck on the player never splats 0: big 10-18, small 3-6', t => {
  const p = player(t);
  const session = enter(p);
  const fight = session.fight;
  invulnerable(p);
  quiet(fight);
  p.moveTo(session.tile([2911, 8033, 0]));
  const rolls = (kind, range) => {
    const seen = [];
    for (let i = 0; i < 400; i++) {
      const hit = new core.PendingHit(session.boss, p, core.CombatFactory.MELEE_COMBAT,
        { delay: 0, rollAccuracy: false, experience: false, damage: 0, bypassProtectionPrayer: true });
      fight.landBlow(hit, { kind, location: p.getLocation().clone(), range });
      assert.equal(hit.getHits().length, 1);
      seen.push(hit.getHits()[0].getDamage());
    }
    return seen;
  };
  const big = rolls('carrion', Fight.CARRION_DAMAGE);
  const small = rolls('fragment', Fight.FRAGMENT_DAMAGE);
  assert.deepEqual([Math.min(...big), Math.max(...big)], [10, 18]);
  assert.deepEqual([Math.min(...small), Math.max(...small)], [3, 6]);
});

test('a due slam waits while the player is outside the three middle columns; the boss steps towards them, one tile a tick', t => {
  const p = player(t);
  const session = enter(p);
  const fight = session.fight;
  invulnerable(p);
  quiet(fight);
  const bossX = () => session.worldTile(session.boss.getLocation())[0];
  fight.phase = 'melee'; fight.row = 8037; fight.windup = false; fight.attacksLeft = 6;
  session.boss.moveTo(session.tile([2906, 8037, 0]));
  session.boss.setNeedsPlacement?.(false);
  p.moveTo(session.tile([2912, 8033, 0]));
  p.setNeedsPlacement(false);
  castNext(fight);
  fight.process();
  assert.equal(fight.attacksLeft, 6, 'no slam while the player is outside the middle columns (2907..2909)');
  assert.equal(bossX(), 2907);
  fight.process();
  assert.equal(bossX(), 2908);
  assert.equal(fight.attacksLeft, 6);
  fight.process();
  assert.equal(bossX(), 2909, 'the player (x2912) is now under its third middle column');
  assert.equal(fight.attacksLeft, 6, 'the step that gets there still delays the slam');
  fight.process();
  assert.equal(fight.attacksLeft, 5, 'the slam');
  assert.equal(bossX(), 2909, 'and it does not walk afterwards');
});

test('the dying boss shoves a player standing in front of its three middle columns clear, with the strafe animation', t => {
  const shove = (px, py) => {
    const p = player(t);
    const session = enter(p);
    invulnerable(p);
    quiet(session.fight);
    p.moveTo(session.tile([px, py, 0]));
    p.setNeedsPlacement(false);
    session.shoveClearOfCorpse(2907, 8037);
    return { at: session.worldTile(p.getLocation()), movement: p.getForceMovement() };
  };
  assert.deepEqual(shove(2908, 8036).at, [2907, 8036], 'anchor+1: west, to the outer column');
  assert.deepEqual(shove(2910, 8036).at, [2911, 8036], 'anchor+3: east');
  const centre = shove(2909, 8036);
  assert.deepEqual(centre.at, [2909, 8034], 'the middle column: two tiles back');
  assert.equal(centre.movement.getAnimation(), 14239);
  assert.equal(centre.movement.getReverseSpeed(), 16);
  assert.deepEqual(shove(2907, 8036).at, [2907, 8036], 'the outer column is left alone');
  assert.deepEqual(shove(2909, 8035).at, [2909, 8035], 'only the row against the boss');
});

test('the boss faces south from its add and a hit on it never turns it to the player', t => {
  const p = player(t);
  const session = enter(p);
  invulnerable(p);
  quiet(session.fight);
  const boss = session.boss;
  assert.deepEqual(boss.getFaceAngle(), { angle: 0, instant: true }, 'live: south (angle 0) from the add');
  p.moveTo(session.tile([2905, 8034, 0]));
  boss.setMobileInteraction(p);
  ticks(6);
  assert.equal(boss.getInteractingMobile?.() ?? null, null, 'nothing makes the boss look at the player');
  assert.deepEqual(boss.getFaceAngle(), { angle: 0, instant: true }, 'still south six ticks later');
});

test('a slam always pools the middle-front tile and never the tile the player stands on', t => {
  const p = player(t);
  const session = enter(p);
  const fight = session.fight;
  invulnerable(p);
  quiet(fight);
  const [bx] = fight.source(session.boss.getLocation());
  const targets = [];
  t.mock.method(fight, 'mapProjectile', (_projectile, _sx, _sy, tx, ty) => { targets.push([tx, ty]); });
  t.mock.method(fight, 'at', () => {});
  const stands = [[bx + 1, 8036], [bx + 2, 8036], [bx + 3, 8035], [bx + 2, 8035], [bx + 3, 8036], [bx, 8036]];
  for (const [x, y] of stands) {
    p.moveTo(session.tile([x, y, 0]));
    for (let i = 0; i < 40; i++) {
      targets.length = 0;
      fight.slam();
      assert.equal(targets.length, 3, 'three pool tiles');
      assert.equal(new Set(targets.map(([tx, ty]) => `${tx},${ty}`)).size, 3, 'on three different tiles');
      assert.ok(targets.some(([tx, ty]) => tx === bx + 2 && ty === 8036), 'the front tile of the middle column is always one');
      if (!(x === bx + 2 && y === 8036)) assert.ok(!targets.some(([tx, ty]) => tx === x && ty === y), `never the player's tile (${x},${y})`);
      assert.ok(targets.every(([tx, ty]) => tx >= bx + 1 && tx <= bx + 3 && ty >= 8035 && ty <= 8036), 'inside the slam, on the two front rows');
    }
  }
});

test('each falling rock starts in its own target column, one column either side at most (live, 680 rocks)', t => {
  const p = player(t);
  const session = enter(p);
  const fight = session.fight;
  quiet(fight);
  session.boss.setHitpoints(1500);
  const flights = [];
  t.mock.method(fight, 'mapProjectile', (projectile, sx, sy, tx, ty) => { if (projectile === 3796) flights.push([sx, sy, tx, ty]); });
  t.mock.method(fight, 'mapAnim', () => {});
  const piles = [[2904, 8034], [2918, 8035], [2910, 8033], [2905, 8036], [2917, 8033]];
  for (let i = 0; i < 60; i++) fight.screechAftermath(piles);
  assert.equal(flights.length, 60 * piles.length);
  const seen = new Set();
  for (const [sx, sy, tx] of flights) {
    assert.ok(Math.abs(sx - tx) <= 1, `a rock for column ${tx} starts in column ${sx}`);
    assert.ok(sx >= 2904 && sx <= 2918, 'never outside the arena columns');
    assert.ok(sy >= 8039 && sy <= 8045, 'from the boss rows');
    seen.add(sx - tx);
  }
  assert.deepEqual([...seen].sort(), [-1, 0, 1], 'all three offsets occur');
});

test('a carrion that lands under a standing larva is eaten from the next tick, not the one it lands on', t => {
  const p = player(t);
  const session = enter(p);
  const fight = session.fight;
  quiet(fight);
  invulnerable(p);
  session.boss.setHitpoints(1200);
  fight.spawnLarvae();
  const larva = [...fight.larvae][0];
  until(() => !larva.flying, 14, 'the larva lands');
  const at = larva.npc.getLocation().clone();
  fight.placeFloor(at, Fight.CARRION);
  fight.processLarvae();
  assert.ok(fight.floor.has(fight.key(at)), 'the tick it lands it is still there (live: 0 of 110 meals on the landing tick)');
  fight.tick++;
  fight.processLarvae();
  assert.ok(!fight.floor.has(fight.key(at)), 'the next tick it is eaten');
});

function inventoryItem(p, id) {
  p.getInventory().adds(id, 1);
  return p.getInventory().getItems().findIndex(item => item?.getId?.() === id);
}
function clickOption(p, id, slot, option) {
  const action = core.CacheDefinitions.getItem(id).inventoryActions.findIndex(name => name === option);
  assert.ok(action >= 0, `the cache offers ${option}`);
  let handled;
  input(p, () => { handled = ItemActionPacketListener.handleAction(p, core.Inventory.INTERFACE_ID, id, slot, action + 1); });
  return handled;
}

test('Stymphike tartare heals 26 in the lair, delays the next attack 4 ticks and the next bite 1', t => {
  const p = player(t);
  const session = enter(p);
  quiet(session.fight);
  const id = core.ItemIdentifiers.STYMPHIKE_TARTARE;
  p.removeAttribute?.(Player.INFINITE_HEALTH_ATTRIBUTE);
  const sent = [];
  t.mock.method(p.getPacketSender(), 'sendTypedMessage', (type, text) => { sent.push(text); });
  const delays = [];
  const delay = p.getCombat().delayAttack.bind(p.getCombat());
  t.mock.method(p.getCombat(), 'delayAttack', ticks => { delays.push(ticks); return delay(ticks); });
  p.setHitpoints(50);
  const slot = inventoryItem(p, id);
  clickOption(p, id, slot, 'Eat');
  assert.equal(p.getHitpoints(), 76, 'heals 26');
  assert.deepEqual(sent, ["Your stomach doesn't like it... but it heals some health."], 'the one line, as live');
  assert.equal(p.getInventory().getItems()[slot]?.getId?.() ?? -1, -1, 'the tartare is used up');
  assert.deepEqual(delays, [4], 'each tartare delays the next attack 4 ticks');
  const food = require('../plugins/items/data/food.json').foods?.find(entry => entry.name === 'Stymphike tartare')
    ?? require('../plugins/items/data/food.json').find?.(entry => entry.name === 'Stymphike tartare');
  assert.equal(food.eatDelay, 1, 'a 1 tick eat delay: the next tartare may be eaten a tick later');
});

test('a Stymphike tartare eaten outside Vampyrium rots and is not eaten', t => {
  const p = player(t);
  p.moveTo(new core.Location(3222, 3218, 0));
  const id = core.ItemIdentifiers.STYMPHIKE_TARTARE;
  const messages = [];
  t.mock.method(p, 'sendMessage', text => { messages.push(text); });
  p.setHitpoints(50);
  const first = inventoryItem(p, id);
  const second = inventoryItem(p, id);
  clickOption(p, id, first, 'Eat');
  assert.equal(p.getHitpoints(), 50, 'nothing healed');
  assert.deepEqual(messages.filter(text => !text.startsWith('You have unlocked')), ['On closer inspection, it looks like that meat is rotten.']);
  const rotten = core.ItemIdentifiers.ROTTEN_STYMPHIKE_TARTARE;
  assert.equal(p.getInventory().getItems()[first].getId(), rotten);
  assert.equal(p.getInventory().getItems()[second].getId(), rotten, 'every tartare in the pack rots');
});

test('leaving Vampyrium with Stymphike tartares in the pack rots them; one taken from a bank elsewhere keeps', t => {
  const { STYMPHIKE_TARTARE, ROTTEN_STYMPHIKE_TARTARE } = core.ItemIdentifiers;
  const p = player(t);
  const step = () => PM.emitPlayerProcess({ player: p });
  const held = id => p.getInventory().getAmount(id);
  p.moveTo(new core.Location(3222, 3218, 0));
  step();
  inventoryItem(p, STYMPHIKE_TARTARE);
  step();
  step();
  assert.equal(held(STYMPHIKE_TARTARE), 1, 'got outside: it keeps');
  p.moveTo(new core.Location(2529, 7837, 0));
  inventoryItem(p, STYMPHIKE_TARTARE);
  step();
  enter(p);
  step();
  assert.equal(held(STYMPHIKE_TARTARE), 2, 'the lair is Vampyrium too');
  const messages = [];
  t.mock.method(p, 'sendMessage', text => { messages.push(text); });
  p.moveTo(new core.Location(3222, 3218, 0));
  ticks(2); // the lair closes behind the player
  step();
  assert.equal(held(STYMPHIKE_TARTARE), 0);
  assert.equal(held(ROTTEN_STYMPHIKE_TARTARE), 2);
  assert.ok(!messages.some(text => /rotten/.test(text)), 'without a message');
});

test('a polished medal outside Vampyrium falls apart with no effect', t => {
  const p = player(t);
  p.moveTo(new core.Location(3222, 3218, 0));
  ticks(3);
  const id = core.ItemIdentifiers.DULL_ANCIENT_MEDAL;
  const messages = [];
  t.mock.method(p, 'sendMessage', text => { messages.push(text); });
  const slot = inventoryItem(p, id);
  clickOption(p, id, slot, 'Polish');
  assert.deepEqual(messages.filter(text => !text.startsWith('You have unlocked')), ['The medal falls apart as you polish it.']);
  assert.equal(p.getInventory().getItems()[slot]?.getId?.() ?? -1, -1);
  assert.equal(Supplies._test.effects.has(p), false);
});

for (const boosted of [false, true]) test(`a polished medal in the lair restores 8 Prayer every 6 ticks, 20 times${boosted ? ', and boosts combat' : ' (the 4 in 7 without the boost)'}`, t => {
  {
    const p = player(t);
    const session = enter(p);
    invulnerable(p);
    quiet(session.fight);
    const skills = p.getSkillManager();
    skills.setCurrentLevel(core.Skill.PRAYER, 10, false);
    const varbits = [];
    const varps = [];
    t.mock.method(p.getPacketSender(), 'sendVarbit', function(id, value) { varbits.push([id, value]); return this; });
    t.mock.method(p.getPacketSender(), 'sendConfig', function(id, value) { varps.push([id, value]); return this; });
    const messages = [];
    t.mock.method(p, 'sendMessage', text => { messages.push(text); });
    // 0..2 of 7: the boost; the first roll decides.
    const random = t.mock.method(Math, 'random', () => (boosted ? 0 : 0.99));
    for (const skill of ['ATTACK', 'STRENGTH', 'DEFENCE', 'RANGED', 'MAGIC']) {
      skills.setMaxLevels(core.Skill[skill], 99, false).setCurrentLevels(core.Skill[skill], 99, false);
    }
    const id = core.ItemIdentifiers.DULL_ANCIENT_MEDAL;
    const slot = inventoryItem(p, id);
    clickOption(p, id, slot, 'Polish');
    random.mock.restore();
    const { PRAYER_START_VARP, PRAYER_STEPS_VARBIT, MAGIC_START_VARP, MAGIC_STEPS_VARBIT } = Supplies._test;
    assert.deepEqual(messages.filter(text => !text.startsWith('You have unlocked')), [boosted ? Supplies.MESSAGES.boosted : Supplies.MESSAGES.prayerOnly]);
    assert.ok(varbits.some(([i, v]) => i === PRAYER_STEPS_VARBIT && v === 20));
    assert.equal(varbits.some(([i, v]) => i === MAGIC_STEPS_VARBIT && v === 16), boosted);
    assert.equal(varps.some(([i]) => i === MAGIC_START_VARP), boosted);
    assert.ok(varps.some(([i, v]) => i === PRAYER_START_VARP && v > 0));
    const levels = ['ATTACK', 'STRENGTH', 'DEFENCE', 'RANGED', 'MAGIC'].map(skill => skills.getCurrentLevel(core.Skill[skill]));
    assert.deepEqual(levels, boosted ? [118, 118, 118, 112, 109] : [99, 99, 99, 99, 99], 'live: 118/118/118/112/109 at level 99');
    ticks(5);
    assert.equal(skills.getCurrentLevel(core.Skill.PRAYER), 10, 'nothing before the 6th tick');
    ticks(1);
    assert.equal(skills.getCurrentLevel(core.Skill.PRAYER), 18, '+8 on the 6th tick');
    assert.ok(varbits.some(([i, v]) => i === PRAYER_STEPS_VARBIT && v === 19));
    ticks(114);
    assert.equal(skills.getCurrentLevel(core.Skill.PRAYER), 99, '20 steps of 8 reach the cap');
    assert.ok(varbits.some(([i, v]) => i === PRAYER_STEPS_VARBIT && v === 0));
    assert.ok(messages.includes(Supplies.MESSAGES.prayerEnd), 'the blessing dissipates at 120 ticks');
    assert.equal(messages.includes(Supplies.MESSAGES.boostEnd), false, 'the boost has 400 ticks');
    if (boosted) {
      ticks(280);
      assert.ok(messages.includes(Supplies.MESSAGES.boostEnd), 'the boost ends at 400 ticks');
    }
    assert.equal(Supplies._test.effects.has(p), false, 'the effect is over');
  }
});

test('the medal boost is 3 + a share of the base level, +19/+19/+19/+13/+10 at 99', t => {
  const p = player(t);
  const skills = p.getSkillManager();
  const base = skill => Supplies._test.boostAmount(p, core.Skill[skill], Supplies._test.BOOSTS.find(([name]) => name === skill)[1]);
  for (const skill of ['ATTACK', 'STRENGTH', 'DEFENCE', 'RANGED', 'MAGIC']) skills.setMaxLevels(core.Skill[skill], 99, false);
  assert.deepEqual(['ATTACK', 'STRENGTH', 'DEFENCE', 'RANGED', 'MAGIC'].map(base), [19, 19, 19, 13, 10]);
});

test('a death in the lair respawns the player inside Vampyrium, and the medal\'s effects carry over it', t => {
  const p = player(t);
  const session = enter(p);
  invulnerable(p);
  quiet(session.fight);
  const skills = p.getSkillManager();
  skills.setCurrentLevel(core.Skill.PRAYER, 10, false);
  t.mock.method(Math, 'random', () => 0.99);
  const id = core.ItemIdentifiers.DULL_ANCIENT_MEDAL;
  clickOption(p, id, inventoryItem(p, id), 'Polish');
  assert.equal(Supplies._test.effects.has(p), true, 'the polish started the prayer effect');
  const event = { player: p, handled: false };
  require('../plugins/bosses/maggotking/Recovery.MaggotKing').death(event);
  assert.equal(event.handled, true);
  const landed = p.getLocation();
  assert.deepEqual([landed.getX(), landed.getY(), landed.getZ()], [2529, 7837, 0], 'live: the teleport after "Oh dear, you are dead!"');
  assert.equal(Supplies.inVampyrium(p), true, 'the respawn tile is Vampyrium\'s own map, not the main-map castle');
  ticks(7);
  assert.equal(Supplies._test.effects.has(p), true, 'the effect carries over the death (Wiki)');
  assert.ok(skills.getCurrentLevel(core.Skill.PRAYER) > 10, 'and keeps restoring Prayer after the respawn');
});

test('after a real death the medal forgets the boost it gave, so leaving Vampyrium leaves a later potion alone', t => {
  const p = player(t);
  const session = enter(p);
  quiet(session.fight);
  const skills = p.getSkillManager();
  for (const skill of ['ATTACK', 'STRENGTH', 'DEFENCE', 'RANGED', 'MAGIC']) {
    skills.setMaxLevels(core.Skill[skill], 99, false).setCurrentLevels(core.Skill[skill], 99, false);
  }
  t.mock.method(Math, 'random', () => 0); // the first roll decides: the boost
  const id = core.ItemIdentifiers.DULL_ANCIENT_MEDAL;
  clickOption(p, id, inventoryItem(p, id), 'Polish');
  assert.equal(skills.getCurrentLevel(core.Skill.ATTACK), 118, 'the medal boosted Attack');
  p.setHitpoints(0);
  until(() => Instance.sessionOf(p) === null, 20, 'the native death reaches the recovery handler');
  until(() => !p.isDying && p.getHitpoints() > 0, 8, 'the native death restoration finishes');
  assert.equal(skills.getCurrentLevel(core.Skill.ATTACK), 99, 'the death took the boost back');
  assert.equal(Supplies._test.effects.has(p), true, 'the effect carries over the death');
  skills.setCurrentLevel(core.Skill.ATTACK, 118, false); // a super combat drunk after the respawn
  p.moveTo(new core.Location(3222, 3218, 0));
  ticks(2);
  assert.equal(Supplies._test.effects.has(p), false, 'leaving Vampyrium ends the effect');
  assert.equal(skills.getCurrentLevel(core.Skill.ATTACK), 118, 'and does not take the dose\'s share off');
});

test('Vampyrium\'s own Castle Drakan counts as Vampyrium, the main-map castle does not', t => {
  const p = player(t);
  const at = (x, y, z) => { p.moveTo(new core.Location(x, y, z)); return Supplies.inVampyrium(p); };
  assert.equal(at(2529, 7837, 0), true, 'the death respawn');
  assert.equal(at(2503, 7840, 3), true, 'the castle roof in Vampyrium');
  assert.equal(at(2322, 7370, 0), false, 'the quest castle on the main map is outside');
});

test('the whole Vampyrium map counts as Vampyrium for its supplies, nothing outside it', t => {
  const p = player(t);
  const at = (x, y, z = 0) => { p.moveTo(new core.Location(x, y, z)); return p; };
  for (const [x, y, z] of [[2679, 7850, 0], [2368, 7680, 0], [2815, 8063, 3], [2900, 7600, 0], [3071, 7935, 0], [2950, 7810, 1]]) {
    assert.equal(Supplies.inVampyrium(at(x, y, z)), true, `${x},${y},${z} is Vampyrium`);
  }
  for (const [x, y, z] of [[3222, 3218, 0], [2367, 7680, 0], [2816, 8063, 0], [2679, 7850, 0 + 4]]) {
    assert.equal(Supplies.inVampyrium(at(x, y, z)), false, `${x},${y},${z} is not`);
  }
});
