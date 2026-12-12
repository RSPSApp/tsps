// Run after `yarn build`: node --test tests/stat-restoration.test.cjs
const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PrayerHandler } = require('../dist/game/content/PrayerHandler');
const { Skill } = require('../dist/game/model/Skill');
const { Equipment } = require('../dist/game/model/container/impl/Equipment');
const { ItemIdentifiers } = require('../dist/util/ItemIdentifiers');
const registerRegenBraceletEffects = require('../plugins/combat/effects/RegenBracelet.EquipmentEffects');
const Passive = require('../plugins/items/skillcapes/Passive.SkillCapes');

before(async () => {
  await CachePipeline.initialize(process.cwd());
  registerRegenBraceletEffects({ core: PluginManager.getCoreApi(), onCustomEvent() {} });
});

/** A player on 99s whose `levels` are set as given; `gear` answers "stats:hitpoints-regen". */
function fixture(t, levels = {}, gear = () => {}) {
  const player = new Player(null);
  const scripts = [];
  const sender = new Proxy({}, {
    get: (_, name) => (name === 'sendClientScript' ? (...args) => { scripts.push(args); return sender; } : () => sender),
  });
  t.mock.method(player, 'getPacketSender', () => sender);
  const skills = player.getSkillManager();
  for (const skill of Skill.values()) {
    skills.setMaxLevel(skill, 99);
    skills.setCurrentLevel(skill, 99, false);
  }
  for (const [name, level] of Object.entries(levels)) skills.setCurrentLevel(Skill[name], level, false);
  const emit = PluginManager.emitCustomEvent.bind(PluginManager);
  t.mock.method(PluginManager, 'emitCustomEvent', (name, payload) => (name === 'stats:hitpoints-regen' ? gear(payload) : emit(name, payload)));
  return {
    player,
    scripts,
    level: (name) => skills.getCurrentLevel(Skill[name]),
    /** Runs the restoration for each cycle from `from` to `to`, inclusive. */
    run(from, to) {
      for (let cycle = from; cycle <= to; cycle++) player.processStatRestoration(cycle);
    },
  };
}

test('a lowered stat restores one point a minute, not two', (t) => {
  const f = fixture(t, { ATTACK: 80, PRAYER: 50 });
  f.run(0, 99);
  assert.equal(f.level('ATTACK'), 80, 'nothing before the minute is up');
  f.run(100, 100);
  assert.equal(f.level('ATTACK'), 81);
  f.run(101, 300);
  assert.equal(f.level('ATTACK'), 83, 'one point per 100 ticks');
  assert.equal(f.level('PRAYER'), 50, 'prayer points never restore on their own');
});

test('Rapid Restore adds a point a minute on its own timer from when it is switched on', (t) => {
  const f = fixture(t, { STRENGTH: 70 });
  f.run(0, 39);
  f.player.setPrayerActive(PrayerHandler.RAPID_RESTORE, true);
  f.run(40, 100);
  assert.equal(f.level('STRENGTH'), 71, 'the normal timer at 100');
  f.run(101, 139);
  assert.equal(f.level('STRENGTH'), 71);
  f.run(140, 140);
  assert.equal(f.level('STRENGTH'), 72, 'the prayer\'s own minute ends at 140');
  f.run(141, 300);
  assert.equal(f.level('STRENGTH'), 75, 'two points a minute in all, not three');
});

test('Hitpoints heal a point a minute, or every 30 seconds with Rapid Heal', (t) => {
  const f = fixture(t, { HITPOINTS: 50 });
  f.run(0, 99);
  assert.equal(f.level('HITPOINTS'), 50);
  f.run(100, 100);
  assert.equal(f.level('HITPOINTS'), 51);

  const fast = fixture(t, { HITPOINTS: 50 });
  fast.player.setPrayerActive(PrayerHandler.RAPID_HEAL, true);
  fast.run(0, 49);
  assert.equal(fast.level('HITPOINTS'), 50);
  fast.run(50, 50);
  assert.equal(fast.level('HITPOINTS'), 51, 'one point after 30 seconds');
  fast.run(51, 199);
  assert.equal(fast.level('HITPOINTS'), 53, 'one point per 50 ticks, not two per 100');
});

test('switching Rapid Heal on or off restarts the Hitpoints countdown', (t) => {
  const f = fixture(t, { HITPOINTS: 50 });
  f.run(0, 90);
  f.player.setPrayerActive(PrayerHandler.RAPID_HEAL, true);
  f.run(91, 140);
  assert.equal(f.level('HITPOINTS'), 50, 'switched on at 91: the minute in progress is gone');
  f.run(141, 141);
  assert.equal(f.level('HITPOINTS'), 51, '50 ticks after switching it on');
  f.run(142, 160);
  f.player.setPrayerActive(PrayerHandler.RAPID_HEAL, false);
  f.run(161, 260);
  assert.equal(f.level('HITPOINTS'), 51, 'switched off at 161: a full minute again');
  f.run(261, 261);
  assert.equal(f.level('HITPOINTS'), 52);
});

test('Hitpoints above base drop a point a minute, and Rapid Heal restarts that timer', (t) => {
  const f = fixture(t, { HITPOINTS: 115 });
  f.run(0, 99);
  assert.equal(f.level('HITPOINTS'), 115);
  f.run(100, 100);
  assert.equal(f.level('HITPOINTS'), 114, 'overhealed Hitpoints decay');
  f.run(101, 190);
  f.player.setPrayerActive(PrayerHandler.RAPID_HEAL, true);
  f.run(191, 290);
  assert.equal(f.level('HITPOINTS'), 114, 'switched on at 191: no drop at 200');
  f.run(291, 291);
  assert.equal(f.level('HITPOINTS'), 113, 'a minute after switching it on');
  f.run(292, 1000);
  assert.equal(f.level('HITPOINTS'), 106, 'still a point a minute with Rapid Heal on');
});

test('Hitpoints above base do not drop while "stats:boost-decay" holds boosts (a relic, an area)', (t) => {
  const f = fixture(t, { HITPOINTS: 115 });
  const prior = PluginManager.emitCustomEvent;
  t.mock.method(PluginManager, 'emitCustomEvent', (name, payload) => (name === 'stats:boost-decay' ? (payload.allowed = false) : prior(name, payload)));
  f.run(0, 1000);
  assert.equal(f.level('HITPOINTS'), 115, 'held');
});

test("Rogues' Den's hold leaves Hitpoints above base draining in the maze (Wiki)", (t) => {
  const f = fixture(t, { HITPOINTS: 115 });
  const Run = require('../plugins/minigames/roguesden/Run.RoguesDen');
  const handlers = {};
  const base = { core: PluginManager.getCoreApi(), onCustomEvent: (name, handler) => (handlers[name] = handler) };
  const own = new Proxy(base, { get: (target, key) => (key in target ? target[key] : () => {}) });
  Run.attach(own);
  const Common = require('../plugins/minigames/roguesden/Common.RoguesDen');
  Common.init(own);
  t.mock.method(Common, 'scan', () => {});
  Run.start(f.player);
  const potion = { player: f.player, allowed: true };
  handlers['stats:boost-decay'](potion);
  assert.equal(potion.allowed, false, 'potion boosts are held in the maze');
  const prior = PluginManager.emitCustomEvent;
  t.mock.method(PluginManager, 'emitCustomEvent', (name, payload) => (name === 'stats:boost-decay' ? handlers[name](payload) : prior(name, payload)));
  f.run(0, 1000);
  assert.equal(f.level('HITPOINTS'), 105, 'overheal still drains');
});

test('a Hitpoints cape heals every 30 seconds and does not stack with Rapid Heal', (t) => {
  const capeOnly = (regen) => Passive._test.hitpointsRegen(regen);
  t.mock.method(require('../plugins/items/skillcapes/Common.SkillCapes'), 'hasPerk', (_, skill) => skill === 'HITPOINTS');
  const f = fixture(t, { HITPOINTS: 50 }, capeOnly);
  f.run(0, 199);
  assert.equal(f.level('HITPOINTS'), 53, 'points at 50, 100 and 150');
  const both = fixture(t, { HITPOINTS: 50 }, capeOnly);
  both.player.setPrayerActive(PrayerHandler.RAPID_HEAL, true);
  both.run(0, 199);
  assert.equal(both.level('HITPOINTS'), 53, 'Rapid Heal on top of the cape changes nothing');
});

test('a regen bracelet doubles each regeneration, with or without Rapid Heal', (t) => {
  const bracelet = (regen) => require('../plugins/combat/effects/RegenBracelet.EquipmentEffects')._test.applyRegenBracelet(regen);
  const f = fixture(t, { HITPOINTS: 50 }, bracelet);
  f.player.getEquipment().setItem(Equipment.HANDS_SLOT, new (require('../dist/game/model/Item').Item)(ItemIdentifiers.REGEN_BRACELET, 1));
  f.run(0, 100);
  assert.equal(f.level('HITPOINTS'), 52, '2 Hitpoints a minute');
  f.player.setPrayerActive(PrayerHandler.RAPID_HEAL, true);
  f.run(101, 201);
  assert.equal(f.level('HITPOINTS'), 56, '2 Hitpoints every 30 seconds with Rapid Heal');
});

test('the regen bracelet counts while worn when the Hitpoints regen lands', (t) => {
  const bracelet = (regen) => require('../plugins/combat/effects/RegenBracelet.EquipmentEffects')._test.applyRegenBracelet(regen);
  const f = fixture(t, { HITPOINTS: 50 }, bracelet);
  const equipment = f.player.getEquipment();
  equipment.setItem(Equipment.HANDS_SLOT, new (require('../dist/game/model/Item').Item)(ItemIdentifiers.REGEN_BRACELET, 1));
  f.run(0, 50);
  equipment.setItem(Equipment.HANDS_SLOT, new (require('../dist/game/model/Item').Item)(-1)).refreshItems();
  f.run(51, 100);
  assert.equal(f.level('HITPOINTS'), 51, 'removed before the regen: 1 Hitpoint');
  f.run(101, 150);
  equipment.setItem(Equipment.HANDS_SLOT, new (require('../dist/game/model/Item').Item)(ItemIdentifiers.REGEN_BRACELET, 1)).refreshItems();
  f.run(151, 200);
  assert.equal(f.level('HITPOINTS'), 53, 'worn before the regen: 2 Hitpoints');
});

test('the modified stats overlay gets the restore timer every 25 ticks of its cycle', (t) => {
  const f = fixture(t);
  const sent = [];
  const emit = PluginManager.emitCustomEvent;
  t.mock.method(PluginManager, 'emitCustomEvent', (name, payload) => {
    if (name === 'stats:restore-timer-sent') sent.push(payload.player);
    return emit(name, payload);
  });
  f.run(10, 135);
  assert.deepEqual(f.scripts, [
    [4517, 0, 100, 100], [4517, 0, 100, 75], [4517, 0, 100, 50], [4517, 0, 100, 25],
    [4517, 0, 100, 100], [4517, 0, 100, 75],
  ], 'at the first process, then each quarter: 35, 60, 85, the restore at 110, and 135');
  assert.deepEqual(sent, Array(6).fill(f.player), 'each one asks for the boost drain timer too');
});

// Live's first send after login already has 50 or 25 left (rsprox_transcripts/239/04276.txt and
// 04288.txt: 50, 231/02990.txt: 25): the timer is saved, in its 25-tick segments, not restarted.
test('a relog resumes the restore timer from the segment it was saved in', (t) => {
  const { PlayerSave } = require('../dist/game/entity/impl/player/persistence/PlayerSave');
  const f = fixture(t, { ATTACK: 80 });
  f.run(10, 70);
  assert.deepEqual(f.scripts.at(-1), [4517, 0, 100, 50], 'the last send before logout, at 60');
  const saved = PlayerSave.fromPlayer(f.player).attributes[Player.STAT_RESTORE_LEFT_ATTRIBUTE];
  assert.equal(saved, 50, 'the segment is saved');

  const relog = fixture(t, { ATTACK: 80 });
  relog.player.setAttribute(Player.STAT_RESTORE_LEFT_ATTRIBUTE, saved);
  relog.run(500, 500);
  assert.deepEqual(relog.scripts, [[4517, 0, 100, 50]], 'the first send after login has 50 left');
  relog.run(501, 549);
  assert.equal(relog.level('ATTACK'), 80);
  relog.run(550, 550);
  assert.equal(relog.level('ATTACK'), 81, 'the restore lands 50 ticks after login');
  assert.equal(relog.player.getAttribute(Player.STAT_RESTORE_LEFT_ATTRIBUTE), 100);

  const fresh = fixture(t);
  fresh.player.setAttribute(Player.STAT_RESTORE_LEFT_ATTRIBUTE, 37);
  fresh.run(0, 0);
  assert.deepEqual(fresh.scripts, [[4517, 0, 100, 100]], 'a value off the grid starts a full minute');
  assert.equal(PlayerSave.fromPlayer(fixture(t).player).attributes[Player.STAT_RESTORE_LEFT_ATTRIBUTE], undefined,
    'a full minute is the default and is not saved');
});

test('the hitpoints orb is told the countdown the restore uses', (t) => {
  const minute = fixture(t, { HITPOINTS: 50 });
  minute.player.setSession({});
  minute.run(0, 0);
  assert.deepEqual(minute.scripts.filter((args) => args[0] === 4716), [[4716, 100, 0]]);
  minute.scripts.length = 0;
  minute.run(1, 99);
  assert.deepEqual(minute.scripts.filter((args) => args[0] === 4716), [], 'the ring is not resent every tick');
  minute.run(100, 100);
  assert.deepEqual(minute.scripts.filter((args) => args[0] === 4716), [[4716, 100, 100]], 'the next period starts on the heal');

  const fast = fixture(t, { HITPOINTS: 50 });
  fast.player.setSession({});
  fast.player.setPrayerActive(PrayerHandler.RAPID_HEAL, true);
  fast.run(0, 0);
  assert.deepEqual(fast.scripts.filter((args) => args[0] === 4716), [[4716, 50, 0]]);

  const over = fixture(t, { HITPOINTS: 115 });
  over.player.setSession({});
  over.player.setPrayerActive(PrayerHandler.RAPID_HEAL, true);
  over.run(0, 0);
  assert.deepEqual(over.scripts.filter((args) => args[0] === 4716), [[4716, 100, 0]], 'overheal still takes a minute');

  let cape = false;
  const switched = fixture(t, { HITPOINTS: 50 }, (regen) => { if (cape) regen.fast = true; });
  switched.player.setSession({});
  switched.run(0, 0);
  cape = true;
  switched.player.onEquipmentChanged();
  switched.run(20, 20);
  assert.deepEqual(switched.scripts.filter((args) => args[0] === 4716), [[4716, 100, 0], [4716, 50, 0]],
    'a cape put on keeps the same start and shortens the period');

  const quiet = fixture(t, { HITPOINTS: 50 });
  quiet.run(0, 0);
  assert.equal(quiet.scripts.some((args) => args[0] === 4716), false, 'no client, no ring');
});

test("Rapid Restore's own overlay timer starts, restarts on its restore and stops", (t) => {
  const f = fixture(t);
  f.run(0, 0);
  f.player.setPrayerActive(PrayerHandler.RAPID_RESTORE, true);
  f.run(1, 101);
  f.player.setPrayerActive(PrayerHandler.RAPID_RESTORE, false);
  f.run(102, 102);
  assert.deepEqual(f.scripts.filter((args) => args[1] === 1), [[4517, 1, 100, 100], [4517, 1, 100, 100], [4517, 1, 0, 0]],
    'switched on at 1, its restore at 101, switched off at 102');
});


test('switching Rejuvenation resets the countdown and discards cached triple healing', (t) => {
  const f = fixture(t, { HITPOINTS: 50 }, regen => {
    if (PrayerHandler.isActivated(regen.player, PrayerHandler.REJUVENATION)) regen.amount *= 3;
  });
  f.player.setPrayerActive(PrayerHandler.REJUVENATION, true);
  f.run(0, 50); // The cached answer is now three.
  f.player.setPrayerActive(PrayerHandler.REJUVENATION, false);
  f.run(51, 150);
  assert.equal(f.level('HITPOINTS'), 50, 'turning it off restarts a full countdown');
  f.run(151, 151);
  assert.equal(f.level('HITPOINTS'), 51, 'cached triple heal is discarded');
  f.run(152, 201);
  f.player.setPrayerActive(PrayerHandler.REJUVENATION, true);
  f.run(202, 301);
  assert.equal(f.level('HITPOINTS'), 51, 'switching on after the old cache tick also restarts it');
  f.run(302, 302);
  assert.equal(f.level('HITPOINTS'), 54, 'the new countdown uses Rejuvenation');
});
