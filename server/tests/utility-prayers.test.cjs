// Run after `yarn build`: node --test tests/utility-prayers.test.cjs
// The standard book's seven utility prayers against the content inventory's "Utility prayers" item (#8015):
// Rapid Restore, Rapid Heal, Protect Item, Retribution, Redemption, Smite and Preserve. Wiki revisions:
// Prayer 15424031, Rapid Restore 14872668, Rapid Heal 14872669, Protect Item 15366065, Retribution 15342941,
// Redemption 15429914, Smite 15365443, Preserve 15389935, Dragon scimitar 15389230.
const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PrayerHandler, PrayerData } = require('../dist/game/content/PrayerHandler');
const { CombatFactory } = require('../dist/game/content/combat/CombatFactory');
const { TaskManager } = require('../dist/game/task/TaskManager');
const { World } = require('../dist/game/World');
const { Projectile } = require('../dist/game/model/Projectile');
const { Sounds } = require('../dist/game/Sounds');
const { Skill } = require('../dist/game/model/Skill');
const Retribution = require('../plugins/combat/Retribution.plugin');

const RUN_OUT = 'You have run out of prayer points, you can recharge at an altar.';

/** Wiki (Prayer; each prayer's page): the Prayer level that unlocks it and the drain effect it adds per tick. */
const UTILITY = {
  RAPID_RESTORE: { level: 19, drain: 1 },
  RAPID_HEAL: { level: 22, drain: 2 },
  PROTECT_ITEM: { level: 25, drain: 2 },
  RETRIBUTION: { level: 46, drain: 3 },
  REDEMPTION: { level: 49, drain: 6 },
  SMITE: { level: 52, drain: 18 },
  PRESERVE: { level: 55, drain: 2 },
};
const OVERHEADS = ['RETRIBUTION', 'REDEMPTION', 'SMITE'];
const ANY_TIME = ['RAPID_RESTORE', 'RAPID_HEAL', 'PROTECT_ITEM', 'PRESERVE'];
const PROTECTION = ['PROTECT_FROM_MAGIC', 'PROTECT_FROM_MISSILES', 'PROTECT_FROM_MELEE'];
/** The standard book's prayers, by the names PrayerHandler gives their ids. */
const STANDARD = [
  'THICK_SKIN', 'BURST_OF_STRENGTH', 'CLARITY_OF_THOUGHT', 'SHARP_EYE', 'MYSTIC_WILL', 'ROCK_SKIN',
  'SUPERHUMAN_STRENGTH', 'IMPROVED_REFLEXES', 'RAPID_RESTORE', 'RAPID_HEAL', 'PROTECT_ITEM', 'HAWK_EYE',
  'MYSTIC_LORE', 'STEEL_SKIN', 'ULTIMATE_STRENGTH', 'INCREDIBLE_REFLEXES', ...PROTECTION, 'EAGLE_EYE',
  'MYSTIC_MIGHT', ...OVERHEADS, 'PRESERVE', 'CHIVALRY', 'PIETY', 'RIGOUR', 'AUGURY',
];

let cycle = 1000;

before(async () => {
  await CachePipeline.initialize(process.cwd());
});

function fixture(t, { points = 99, hitpoints = 99 } = {}) {
  t.mock.method(PluginManager, 'emitPrayerDisabled', () => null);
  t.mock.method(World, 'getProcessCycle', () => cycle);
  const player = new Player(null), messages = [], sounds = [], varbits = [], orb = [];
  const sender = new Proxy({
    sendSoundEffect(...args) { sounds.push(args); return sender; },
    sendVarbit(...args) { varbits.push(args); return sender; },
    sendQuickPrayersState(lit) { orb.push(lit); return sender; },
  }, { get: (target, key) => target[key] ?? (() => sender) });
  t.mock.method(player, 'getPacketSender', () => sender);
  t.mock.method(player, 'sendMessage', (text) => messages.push(text));
  player.setRegistered(true);
  const skills = player.getSkillManager();
  for (const skill of [Skill.PRAYER, Skill.DEFENCE, Skill.HITPOINTS]) skills.setMaxLevel(skill, 99);
  skills.setCurrentLevel(Skill.PRAYER, points, false);
  skills.setCurrentLevel(Skill.HITPOINTS, hitpoints, false);
  return { player, messages, sounds, varbits, orb, points: () => skills.getCurrentLevel(Skill.PRAYER) };
}

const on = (player, name) => PrayerHandler.isActivated(player, PrayerHandler[name]);
const activeNames = (player) => STANDARD.filter((name) => on(player, name));

function tick(player, ticks = 1) {
  for (let i = 0; i < ticks; i++) PrayerHandler.processDrain(player);
}

function quickPrayers(player, names) {
  const selected = Array(30).fill(null);
  for (const name of names) selected[PrayerHandler[name]] = PrayerData[name];
  const quick = player.getQuickPrayers();
  quick.setPrayers(selected);
  return () => quick.handleWidgetAction(541, 4, 1);
}

// 1. Unlocks and effects.

test('each utility prayer unlocks at the Prayer level the Wiki gives and adds its drain effect', (t) => {
  const f = fixture(t);
  for (const [name, { level, drain }] of Object.entries(UTILITY)) {
    assert.equal(PrayerData[name].requirement, level, name);
    assert.equal(PrayerData[name].drainEffect, drain, name);
    f.player.getSkillManager().setMaxLevel(Skill.PRAYER, level - 1);
    assert.equal(PrayerHandler.canUse(f.player, PrayerData[name], false), false, `${name} below ${level}`);
    f.player.getSkillManager().setMaxLevel(Skill.PRAYER, level);
    assert.equal(PrayerHandler.canUse(f.player, PrayerData[name], false), true, `${name} at ${level}`);
  }
});

test('a free-to-play world refuses Retribution, Redemption, Smite and Preserve, and allows the first three', (t) => {
  const f = fixture(t);
  const { WorldDefinition } = PluginManager.getCoreApi();
  t.mock.method(WorldDefinition, 'isMembersWorld', () => false);
  let hook = null;
  require('../plugins/modes/FreeToPlay.plugin').register(new Proxy({ core: PluginManager.getCoreApi(), onPrayerDisabled: (h) => { hook = h; } },
    { get: (target, key) => target[key] ?? (() => {}) }));
  assert.ok(hook, 'the free-to-play plugin registers a prayer hook');
  t.mock.method(PluginManager, 'emitPrayerDisabled', (player, prayer) => {
    const event = { player, prayer, disabled: null };
    hook(event);
    return event.disabled === true ? { message: event.message, messageBox: false } : null;
  });
  for (const name of Object.keys(UTILITY)) {
    const members = PrayerData[name].requirement > 45;
    assert.equal(PrayerHandler.canUse(f.player, PrayerData[name], true), !members, name);
  }
  assert.deepEqual(f.messages, Array(4).fill("You need to be on a members' world to use this prayer."));
});

// Wiki (Smite 15365443, Changes, 16 August 2018; Update:Duel Arena Changes and iOS Beta News): "You can now
// only be Smited in a single tick for an amount up to your current hitpoints."
test('Smite drains a quarter of the damage, rounded down, and never more in one tick than the target has Hitpoints', (t) => {
  const f = fixture(t, { points: 99, hitpoints: 20 });
  cycle++;
  CombatFactory.handleSmite(null, f.player, 3);
  assert.equal(f.points(), 99, 'under 4 damage drains nothing');
  CombatFactory.handleSmite(null, f.player, 19);
  assert.equal(f.points(), 95, '19 damage drains 4');
  cycle++;
  // Five smiting attackers land 20 each on the same tick: 25 by the quarter rule, 20 by the cap.
  for (let i = 0; i < 5; i++) CombatFactory.handleSmite(null, f.player, 20);
  assert.equal(f.points(), 75);
  cycle++;
  CombatFactory.handleSmite(null, f.player, 20);
  assert.equal(f.points(), 70, 'the next tick starts a new allowance');
  cycle++;
  f.player.getSkillManager().setCurrentLevel(Skill.HITPOINTS, 3, false);
  CombatFactory.handleSmite(null, f.player, 40);
  assert.equal(f.points(), 67, 'a 40 on a target with 3 Hitpoints left drains 3, not 10');
});

/** Runs the restore checks for cycles `from` to `to`, inclusive, after `each` (a cycle's clicks). */
function restore(player, from, to, each = () => {}) {
  for (let at = from; at <= to; at++) {
    each(at);
    player.processStatRestoration(at);
  }
}

// Wiki (Rapid Heal 14872669): "Activating or deactivating Rapid Heal resets the countdown timer natural health
// regeneration to 30 seconds or 60 seconds, respectively." Wiki (Prayer 15424031, Prayer flicking): "1-tick flicking
// rapid heal entirely prevents health regeneration."
test('every Rapid Heal click restarts the Hitpoints countdown, two in one tick included', (t) => {
  const flicked = fixture(t, { hitpoints: 50 });
  PrayerHandler.activatePrayerPrayerId(flicked.player, PrayerHandler.RAPID_HEAL);
  restore(flicked.player, 0, 200, () => {
    PrayerHandler.deactivatePrayer(flicked.player, PrayerHandler.RAPID_HEAL);
    PrayerHandler.activatePrayerPrayerId(flicked.player, PrayerHandler.RAPID_HEAL);
  });
  assert.equal(flicked.player.getHitpoints(), 50, '1-tick flicked for 200 ticks: no regeneration');

  // On and straight off again every 90 ticks: each pair restarts the minute, so it never ends.
  const toggled = fixture(t, { hitpoints: 50 });
  restore(toggled.player, 0, 360, (at) => {
    if (at % 90 !== 0) return;
    PrayerHandler.activatePrayerPrayerId(toggled.player, PrayerHandler.RAPID_HEAL);
    PrayerHandler.deactivatePrayer(toggled.player, PrayerHandler.RAPID_HEAL);
  });
  assert.equal(toggled.player.getHitpoints(), 50);
  restore(toggled.player, 361, 460);
  assert.equal(toggled.player.getHitpoints(), 51, 'a minute after the last pair, at 460');
});

// Wiki (Rapid Restore 14872668): it "will restore reduced stats every 60 seconds starting from the moment it is activated".
test('Rapid Restore counts its minute from its latest switch-on, a flick within one tick included', (t) => {
  const f = fixture(t);
  const strength = () => f.player.getSkillManager().getCurrentLevel(Skill.STRENGTH);
  f.player.getSkillManager().setMaxLevel(Skill.STRENGTH, 99);
  f.player.getSkillManager().setCurrentLevel(Skill.STRENGTH, 70, false);
  PrayerHandler.activatePrayerPrayerId(f.player, PrayerHandler.RAPID_RESTORE);
  restore(f.player, 0, 99, (at) => {
    if (at !== 40) return;
    PrayerHandler.deactivatePrayer(f.player, PrayerHandler.RAPID_RESTORE);
    PrayerHandler.activatePrayerPrayerId(f.player, PrayerHandler.RAPID_RESTORE);
  });
  assert.equal(strength(), 70);
  restore(f.player, 100, 139);
  assert.equal(strength(), 71, 'the normal timer at 100; the prayer\'s, restarted at 40, is not due yet');
  restore(f.player, 140, 140);
  assert.equal(strength(), 72, 'the prayer\'s minute from 40 ends at 140');
});

// 2. Quick-prayers.

test('switching a utility prayer on from the orb leaves the state clicking it in the tab does', (t) => {
  const sets = [...Object.keys(UTILITY).map((name) => [name]), [...ANY_TIME, 'SMITE'], ['PROTECT_ITEM', 'PIETY', 'PROTECT_FROM_MELEE']];
  for (const names of sets) {
    const manual = fixture(t), quick = fixture(t);
    for (const name of names) PrayerHandler.activatePrayerPrayerId(manual.player, PrayerHandler[name]);
    quickPrayers(quick.player, names)();
    for (const f of [manual, quick]) tick(f.player, 7);
    const state = (f) => ({
      active: activeNames(f.player),
      draining: f.player.isDrainingPrayer(),
      counter: f.player.getPrayerPointDrain(),
      points: f.points(),
      headHint: PrayerHandler.getHeadHint(f.player),
      prayerVarbits: f.varbits.filter(([id]) => names.some((name) => PrayerData[name].configId === id)).sort(([a], [b]) => a - b),
    });
    assert.deepEqual(state(quick), state(manual), names.join(' + '));
    assert.equal(quick.orb.at(-1), true, 'the orb is lit');
  }
});

test('the orb leaves a preset prayer that is already on alone: Preserve keeps its warm-up', (t) => {
  const f = fixture(t);
  const activations = [];
  t.mock.method(PluginManager, 'emitCustomEvent', (name, event) => {
    if (name === 'prayer:activated') activations.push(event.prayerId);
  });
  PrayerHandler.activatePrayerPrayerId(f.player, PrayerHandler.PRESERVE);
  PrayerHandler.activatePrayerPrayerId(f.player, PrayerHandler.THICK_SKIN);
  tick(f.player, 3);
  const enable = quickPrayers(f.player, ['PRESERVE', 'PIETY']);
  activations.length = 0; f.sounds.length = 0; f.varbits.length = 0;
  enable();
  // Potions.plugin.js restarts Preserve's 15-second warm-up on `prayer:activated` (Wiki: Preserve).
  assert.deepEqual(activations, [PrayerHandler.PIETY], 'only Piety goes on');
  assert.deepEqual(activeNames(f.player), ['PRESERVE', 'PIETY']);
  assert.ok(!f.varbits.some(([id, value]) => id === PrayerData.PRESERVE.configId && value === 0), 'Preserve never goes off');
  assert.equal(f.orb.at(-1), true, 'the orb is lit');
});

// 3. Conflicts and drain.

test('Retribution, Redemption and Smite replace each other and the protection prayers, and are replaced by them', (t) => {
  for (const overhead of OVERHEADS) {
    for (const other of [...OVERHEADS, ...PROTECTION].filter((name) => name !== overhead)) {
      const f = fixture(t);
      PrayerHandler.activatePrayerPrayerId(f.player, PrayerHandler[other]);
      PrayerHandler.activatePrayerPrayerId(f.player, PrayerHandler[overhead]);
      assert.deepEqual(activeNames(f.player), [overhead], `${overhead} after ${other}`);
      PrayerHandler.activatePrayerPrayerId(f.player, PrayerHandler[other]);
      assert.deepEqual(activeNames(f.player), [other], `${other} after ${overhead}`);
    }
  }
});

test('Rapid Restore, Rapid Heal, Protect Item and Preserve stay on beside every other prayer', (t) => {
  for (const other of STANDARD.filter((name) => !ANY_TIME.includes(name))) {
    const f = fixture(t);
    for (const name of ANY_TIME) PrayerHandler.activatePrayerPrayerId(f.player, PrayerHandler[name]);
    PrayerHandler.activatePrayerPrayerId(f.player, PrayerHandler[other]);
    for (const name of ANY_TIME) assert.ok(on(f.player, name), `${name} beside ${other}`);
    assert.ok(on(f.player, other), other);
  }
});

test('the utility prayers drain together at the sum of their effects (Wiki: Prayer drain)', (t) => {
  // 1 + 2 + 2 + 2 + 18 = 25 a tick at 0 prayer bonus: a point each time the counter reaches 60.
  const f = fixture(t);
  for (const name of [...ANY_TIME, 'SMITE']) PrayerHandler.activatePrayerPrayerId(f.player, PrayerHandler[name]);
  tick(f.player, 1 + 24);
  assert.equal(f.points(), 89, '24 charged ticks x 25 = 600 = 10 points');
});

// 4. Death, run-out and prayer block.

test('running out switches every utility prayer off at once, with the one depletion sound', (t) => {
  const f = fixture(t, { points: 1 });
  for (const name of [...ANY_TIME, 'SMITE']) PrayerHandler.activatePrayerPrayerId(f.player, PrayerHandler[name]);
  tick(f.player, 4);
  assert.equal(f.points(), 0);
  f.sounds.length = 0;
  tick(f.player, 1);
  assert.deepEqual(activeNames(f.player), []);
  assert.deepEqual(f.messages, [RUN_OUT]);
  assert.deepEqual(f.sounds.map(([id]) => id), [2672]);
});

// Wiki (Smite 15365443, Changes, 12 January 2017): "A complete, simultaneous depletion of both Hitpoints and
// prayer points will cause any prayers being used to deactivate on death, including Protect Item and Retribution."
test('Prayer smited to 0 on the tick a prayer is switched on still switches every prayer off that tick', (t) => {
  const f = fixture(t, { points: 20 });
  PrayerHandler.activatePrayerPrayerId(f.player, PrayerHandler.PROTECT_ITEM);
  tick(f.player, 3);
  cycle++;
  PrayerHandler.activatePrayerPrayerId(f.player, PrayerHandler.RETRIBUTION);
  CombatFactory.handleSmite(null, f.player, 80);
  assert.equal(f.points(), 0);
  tick(f.player, 1);
  assert.deepEqual(activeNames(f.player), [], 'Protect Item and Retribution are off before the death plays');
  assert.deepEqual(f.messages, [RUN_OUT]);
  assert.equal(f.player.isDrainingPrayer(), false);
});

/** Retribution's hook on `player:death-held`, the real death task and what its fire sends out. */
function deathRig(t) {
  const handlers = [];
  const api = new Proxy({
    core: PluginManager.getCoreApi(),
    onCustomEvent: (name, handler) => { if (name === 'player:death-held') handlers.push(handler); },
    emitCustomEvent() {},
  }, { get: (target, key) => target[key] ?? (() => {}) });
  Retribution.register(api);
  const submitted = [], fires = [];
  t.mock.method(TaskManager, 'submit', (task) => submitted.push(task));
  t.mock.method(Sounds, 'playAreaSound', (options) => fires.push(options));
  t.mock.method(Projectile.prototype, 'sendProjectile', function () {});
  t.mock.method(World, 'getPlayers', () => []);
  t.mock.method(World, 'getNpcsNear', () => []);
  t.mock.method(PluginManager, 'emitCustomEvent', (name, event) => {
    if (name === 'player:death-held') for (const handler of handlers) handler(event);
  });
  /** The death task's ticks up to the death animation's: the respawn (its last) is left out. */
  const playDeath = () => {
    const deaths = submitted.filter((task) => task.constructor.name === 'PlayerDeathTask');
    for (const task of deaths) for (let i = 0; i < 4; i++) task.execute();
    return deaths.length;
  };
  return { fires, playDeath };
}

test('Retribution goes off once for a death, however many killing blows land', (t) => {
  const f = fixture(t, { points: 50, hitpoints: 10 });
  const rig = deathRig(t);
  PrayerHandler.activatePrayerPrayerId(f.player, PrayerHandler.RETRIBUTION);
  tick(f.player, 2);
  cycle++;
  f.player.setHitpoints(0);
  f.player.setHitpoints(0);
  f.player.appendDeath();
  tick(f.player, 1);
  assert.equal(rig.playDeath(), 1, 'one death task');
  assert.equal(rig.fires.length, 1, 'one fire');
});

test('Retribution stays quiet when the death and Prayer at 0 come together, even on the tick it was switched on', (t) => {
  const f = fixture(t, { points: 8, hitpoints: 10 });
  const rig = deathRig(t);
  cycle++;
  PrayerHandler.activatePrayerPrayerId(f.player, PrayerHandler.RETRIBUTION);
  CombatFactory.handleSmite(null, f.player, 80);
  f.player.setHitpoints(0);
  tick(f.player, 1);
  assert.equal(rig.playDeath(), 1);
  assert.deepEqual(rig.fires, []);
});

test('a death switches every utility prayer off and empties the drain counter before the respawn', (t) => {
  const f = fixture(t, { points: 50 });
  for (const name of [...ANY_TIME, 'SMITE']) PrayerHandler.activatePrayerPrayerId(f.player, PrayerHandler[name]);
  tick(f.player, 2);
  assert.ok(f.player.getPrayerPointDrain() > 0);
  // The death animation's ticks: Hitpoints at 0, then the respawn tick's reset (PlayerDeath.ts, case 0).
  f.player.getSkillManager().setCurrentLevel(Skill.HITPOINTS, 0, false);
  tick(f.player, 4);
  f.player.resetAttributes();
  assert.deepEqual(activeNames(f.player), []);
  assert.equal(f.player.getPrayerPointDrain(), 0);
  assert.equal(f.player.isDrainingPrayer(), false);
  // The new life's first prayer starts its counter from nothing.
  PrayerHandler.activatePrayerPrayerId(f.player, PrayerHandler.SMITE);
  tick(f.player, 1 + 3);
  assert.equal(f.player.getPrayerPointDrain(), 54);
  assert.equal(f.points(), 99);
});

// Wiki (Dragon scimitar 15389230): Sever disables "the targeted player's active protection prayers (Protect from
// Magic, Protect from Missiles, and Protect from Melee)". Wiki (Protect Item 15366065): "Protect Item is not
// affected by the Dragon scimitar's special attack, Sever."
test('a prayer block (Sever) leaves the utility prayers on and usable; it only stops the protection prayers', (t) => {
  for (const overhead of ['SMITE', 'PROTECT_FROM_MELEE']) {
    const f = fixture(t);
    for (const name of [...ANY_TIME, overhead]) PrayerHandler.activatePrayerPrayerId(f.player, PrayerHandler[name]);
    CombatFactory.disableProtectionPrayers(f.player);
    const kept = STANDARD.filter((name) => ANY_TIME.includes(name) || (name === overhead && !PROTECTION.includes(name)));
    assert.deepEqual(activeNames(f.player), kept, `Sever with ${overhead} on`);
    for (const name of Object.keys(UTILITY)) assert.equal(PrayerHandler.canUse(f.player, PrayerData[name], false), true, name);
    for (const name of PROTECTION) assert.equal(PrayerHandler.canUse(f.player, PrayerData[name], false), false, name);
  }
});
