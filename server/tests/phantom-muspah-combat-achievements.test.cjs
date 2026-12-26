// Run after `yarn build`: node --test tests/phantom-muspah-combat-achievements.test.cjs
// The Phantom Muspah's seven tasks of its own (docs/combat-achievements.md): real fights in its lair
// with every plugin loaded, real weapons, prayers, steps and hits. Only the player's damage dice and
// the Muspah's choice of form and attack are fixed. Rules: the tasks' OSRS Wiki pages; the failure
// lines and their order: rsprox recording 227/1762.
const assert = require('node:assert/strict');
const { after, afterEach, before, test } = require('node:test');
const World = require('./helpers/boss-world.cjs');

const CREVICE = [2909, 10317];
/** The Muspah's tile in the shockwave and after it, and its size. */
const LAST_STAND = [2845, 4256];
const SIZE = 5;
const MAGIC_ANIMATION = 9918;
const RUN_VARP = 173;
/** What the Muspah's choices roll: it appears in ranged form and shoots, casts, or sends no clouds. */
const LUCK = { ranged: 0.49, melee: 0.6, magic: 0.1, noClouds: 0 };
const { random } = Math;
let core, api, Lair;
let luck = null;

before(async () => {
  ({ core, api } = await World.start([CREVICE]));
  Lair = require('../plugins/bosses/phantommuspah/Lair.PhantomMuspah');
  Math.random = () => (luck === null ? random() : luck + random() / 1000);
});
afterEach(() => { luck = null; });
after(() => {
  Math.random = random;
  World.stop();
});

const fightOf = (player) => Lair.sessionOf(player)?.fight;
const lairTile = (player) => Lair.sessionOf(player).lairTile(player.getLocation());
const place = (player, [x, y]) => player.moveTo(Lair.sessionOf(player).tile([x, y, 0]));
const pray = (player, name) => core.PrayerHandler.activatePrayerPrayerId(player, core.PrayerHandler[name]);

function walk(player, [x, y]) {
  const to = Lair.sessionOf(player).tile([x, y, 0]);
  core.PathFinder.calculateWalkRoute(player, to.getX(), to.getY());
}

/** In through the crevice, walking, until the Muspah can be attacked. */
function enter(t, { weapon = ['TWISTED_BOW', 'DRAGON_ARROW'], form = 'ranged' } = {}) {
  const player = World.player(t, CREVICE);
  player.setRunning(false);
  World.wear(player, ...weapon);
  comeIn(player, form);
  return player;
}

function comeIn(player, form = 'ranged') {
  luck = LUCK[form];
  Lair.enter(player);
  assert.ok(World.until(() => fightOf(player)?.tick >= 4, 20), 'the Muspah appeared');
  assert.equal(fightOf(player).form, form);
}

/** A free tile beside the player, off every spike. */
function besideFree(player) {
  const [x, y] = lairTile(player);
  const { spikes } = fightOf(player);
  return [[0, -1], [0, 1], [1, 0], [-1, 0]].map(([dx, dy]) => [x + dx, y + dy]).find((tile) => spikes.open(tile));
}

/**
 * Ticks until `done()`: no clouds, no spikes left to home in on the player, and a step aside when
 * one is coming up under them.
 */
function dodge(player, done, limit = 60) {
  return World.until(() => {
    const fight = fightOf(player);
    if (!fight || done()) return true;
    player.setHitpoints(99);
    luck = fight.form === 'teleport' ? LUCK.noClouds : LUCK.ranged;
    if (!fight.shockwaveStarted) for (const { tile } of fight.spikes.standing()) fight.spikes.sink(tile);
    if (fight.spikes.has(lairTile(player))) {
      // A walk click ends the attack, as in play.
      player.getCombat().reset();
      walk(player, besideFree(player));
    }
    return false;
  }, limit);
}

/** One attack that deals `damage`. */
function strike(player, damage) {
  const { muspah } = fightOf(player);
  const hitpoints = muspah.getHitpoints();
  World.fixDice(player, muspah, [damage]);
  assert.ok(dodge(player, () => {
    if (player.getCombat().getTarget() !== muspah) player.getCombat().attack(muspah);
    return muspah.getHitpoints() < hitpoints;
  }), `a hit of ${damage}`);
  player.getCombat().reset();
}

/** The tiles around the Muspah where it makes its last stand, corners included. */
function around([x, y]) {
  const tiles = [];
  for (let dx = -1; dx <= SIZE; dx++) {
    for (let dy = -1; dy <= SIZE; dy++) {
      if (dx === -1 || dy === -1 || dx === SIZE || dy === SIZE) tiles.push([x + dx, y + dy]);
    }
  }
  return tiles;
}

/** Both specials, the shockwave behind a wave of spikes on `spikes`, and up to its shield. */
function toTheShield(player, spikes = around(LAST_STAND)) {
  const fight = fightOf(player);
  strike(player, 300);
  assert.ok(dodge(player, () => fight.specialsDone === 1 && fight.form === 'ranged' && !fight.held), 'the clouds');
  strike(player, 300);
  assert.ok(dodge(player, () => fight.specialsDone === 2), 'the homing spikes');
  strike(player, 150);
  assert.ok(dodge(player, () => fight.shockwaveStarted), 'the shockwave');
  fight.spikes.wave(spikes);
  assert.ok(dodge(player, () => fight.form === 'shielded'), 'the shield');
}

/**
 * Its own next attack takes the shield's last points, and one hit the rest; then on to the kill count.
 * `gap` is a tile whose spike sinks before that hit.
 */
function finish(player, gap = null) {
  const fight = fightOf(player);
  if (fight.form === 'shielded') fight.shield = 1;
  assert.ok(dodge(player, () => fight.form === 'final'), 'the shield is down');
  if (gap) fight.spikes.sink(gap);
  strike(player, 300);
  assert.ok(World.until(() => fight.stopped, 20), 'the kill was counted');
}

const OTHER_WEAPON = 'More than just a ranged weapon: You used a non-salamander form of damage.';
/** The failure lines but the salamander task's, which every other weapon's first hit fails. */
const failures = (player) => player.failed.filter((line) => line !== OTHER_WEAPON);
const RAN = ['Phantom Muspah Manipulator: You ran.', "Can't Escape: You ran."];

/** Clicks the Run orb: the client sends its varp. */
const runOrb = async (player, on) => {
  await World.send(player, { type: 'varp_transmit', varpId: RUN_VARP, value: on ? 1 : 0 });
  World.tick();
  assert.equal(player.isRunningReturn(), on);
};

test('a kill without running, unhurt, with spikes all around it earns all four', async (t) => {
  const player = enter(t);
  pray(player, 'PROTECT_FROM_MISSILES');
  // Turned on and off again without a step: no running.
  await runOrb(player, true);
  await runOrb(player, false);
  walk(player, [2857, 4259]);
  World.tick(2);
  toTheShield(player);
  finish(player);
  assert.deepEqual(player.failed, [OTHER_WEAPON]);
  for (const task of ["Can't Escape", 'Space is Tight', 'Walk Straight Pray True', 'Phantom Muspah Manipulator']) {
    assert.ok(player.completed.includes(task), task);
  }
  for (const task of ['Versatile Drainer', 'More than just a ranged weapon', 'Essence Farmer']) {
    assert.ok(!player.completed.includes(task), task);
  }
});

test("Can't Escape: Run left on or turned on is no failure until a step is taken, of one tile too", async (t) => {
  const player = World.player(t, CREVICE);
  player.setRunning(true);
  comeIn(player);
  pray(player, 'PROTECT_FROM_MISSILES');
  World.tick(3);
  assert.deepEqual(failures(player), []);
  walk(player, [2858, 4259]);
  World.tick(3);
  assert.deepEqual(failures(player), RAN);

  const still = enter(t);
  pray(still, 'PROTECT_FROM_MISSILES');
  await runOrb(still, true);
  World.tick(2);
  assert.deepEqual(failures(still), [], 'turned on, and stood still');
  walk(still, [2855, 4259]);
  World.tick(3);
  assert.deepEqual(failures(still), RAN);
});

test('the "You ran." lines come two ticks after the step (227/1762: ran at 12988, told at 12990)', (t) => {
  const player = enter(t);
  pray(player, 'PROTECT_FROM_MISSILES');
  player.setRunning(true);
  const from = lairTile(player);
  walk(player, [2855, 4259]);
  World.tick();
  assert.notDeepEqual(lairTile(player), from, 'the step');
  assert.deepEqual(failures(player), []);
  World.tick();
  assert.deepEqual(failures(player), [], 'a tick after it');
  World.tick();
  assert.deepEqual(failures(player), RAN, 'two ticks after it');
});

test('a step with Run on as the Muspah falls still fails them, and not the next fight', (t) => {
  const player = enter(t);
  pray(player, 'PROTECT_FROM_MISSILES');
  const fight = fightOf(player);
  const { muspah } = fight;
  // Straight to its last hitpoints, past the specials, the shockwave and the shield.
  fight.specialsDone = 2;
  fight.shockwaveStarted = true;
  fight.shieldDone = true;
  muspah.setHitpoints(5);
  World.fixDice(player, muspah, [20]);
  player.getCombat().attack(muspah);
  /** Ticks until the shot on its way lands. */
  const lands = () => (muspah.getCombat().getHitQueue().pendingHits[0]?.revealCycle ?? Infinity) - core.World.getProcessCycle();
  assert.ok(World.until(() => lands() === 2, 20), 'the shot is on its way');
  player.setRunning(true);
  const from = lairTile(player);
  // A walk click ends the attack, as in play.
  player.getCombat().reset();
  walk(player, besideFree(player));
  World.tick();
  assert.notDeepEqual(lairTile(player), from);
  assert.deepEqual([fight.over, failures(player)], [false, []], 'the step, a tick before it falls');
  World.tick();
  assert.deepEqual([fight.over, failures(player)], [true, RAN], 'it falls');
  player.setRunning(false);
  assert.ok(World.until(() => fight.stopped, 20), 'the kill was counted');
  assert.ok(!player.completed.includes("Can't Escape"));

  assert.ok(World.until(() => fightOf(player)?.tick >= 4, 60), 'the next Muspah');
  assert.deepEqual(failures(player), RAN, 'nothing said again');
  assert.equal(fightOf(player).achievements.failed.has("Can't Escape"), false);
});

test("running fails Can't Escape and the Manipulator, once, but not Walk Straight Pray True", (t) => {
  const player = enter(t);
  pray(player, 'PROTECT_FROM_MISSILES');
  player.setRunning(true);
  walk(player, [2855, 4259]);
  World.tick(4);
  player.setRunning(false);
  assert.deepEqual(player.failed, RAN);
  toTheShield(player);
  finish(player, around(LAST_STAND)[0]);
  assert.deepEqual(failures(player), RAN);
  assert.ok(player.completed.includes('Walk Straight Pray True'));
  for (const task of ["Can't Escape", 'Space is Tight', 'Phantom Muspah Manipulator']) {
    assert.ok(!player.completed.includes(task), task);
  }
});

test('a missed shot without the prayer fails only the Manipulator, and says nothing', (t) => {
  const player = enter(t);
  player.getSkillManager().setCurrentLevel(core.Skill.DEFENCE, 30000);
  const attacked = fightOf(player).nextAttackTick + 4;
  World.until(() => fightOf(player).tick > attacked, 30);
  player.getSkillManager().setCurrentLevel(core.Skill.DEFENCE, 99);
  assert.equal(player.getHitpoints(), 99, 'the shot missed');
  pray(player, 'PROTECT_FROM_MISSILES');
  toTheShield(player);
  finish(player);
  assert.deepEqual(failures(player), []);
  assert.ok(player.completed.includes('Walk Straight Pray True'));
  assert.ok(player.completed.includes('Space is Tight'));
  assert.ok(!player.completed.includes('Phantom Muspah Manipulator'));
});

/** The two lines avoidable damage sends, the Manipulator's first. */
const hurtBy = (reason) => [`Phantom Muspah Manipulator: ${reason}`, `Walk Straight Pray True: ${reason}`];
const untilFailed = (player, limit = 150) => World.until(() => {
  player.setHitpoints(99);
  return failures(player).length > 0;
}, limit);

test('damage that could be avoided fails Walk Straight Pray True and the Manipulator: its attacks', (t) => {
  const near = enter(t, { form: 'melee' });
  luck = null;
  untilFailed(near);
  assert.deepEqual(failures(near), hurtBy('You took damage from the melee attack'));

  // Its shots can't miss: one that does fails the Manipulator without a line.
  const shot = enter(t);
  shot.getSkillManager().setCurrentLevel(core.Skill.DEFENCE, 1);
  pray(shot, 'PROTECT_FROM_MAGIC');
  untilFailed(shot);
  assert.deepEqual(failures(shot), hurtBy('You took damage from an unprayed ranged attack'));

  const late = enter(t);
  luck = LUCK.magic;
  const { muspah } = fightOf(late);
  const animate = muspah.performAnimation.bind(muspah);
  let cast = false;
  muspah.performAnimation = (animation) => { cast ||= animation.getId() === MAGIC_ANIMATION; animate(animation); };
  assert.ok(World.until(() => cast, 30), 'it casts');
  World.tick(3);
  pray(late, 'PROTECT_FROM_MAGIC');
  World.tick(2);
  assert.equal(late.getHitpoints(), 99, 'the orb was launched before the prayer and blocked by it');
  assert.deepEqual(failures(late), hurtBy('You took damage from the magic attack'));
});

test('damage that could be avoided fails Walk Straight Pray True and the Manipulator: its hazards', (t) => {
  const spiked = enter(t);
  pray(spiked, 'PROTECT_FROM_MISSILES');
  place(spiked, fightOf(spiked).spikes.standing()[0].tile);
  untilFailed(spiked);
  assert.deepEqual(failures(spiked), hurtBy('You took damage from a Spike.'));

  const clouded = enter(t);
  pray(clouded, 'PROTECT_FROM_MISSILES');
  strike(clouded, 300);
  luck = null;
  World.until(() => {
    const cloud = fightOf(clouded).clouds.find(({ gone }) => !gone);
    if (cloud) place(clouded, [cloud.tile[0] + cloud.dir[0], cloud.tile[1] + cloud.dir[1]]);
    return failures(clouded).length > 0;
  }, 40);
  assert.deepEqual(failures(clouded), hurtBy('You got hit by a Lightning Cloud'));

  const blasted = enter(t);
  pray(blasted, 'PROTECT_FROM_MISSILES');
  toTheShield(blasted, []);
  assert.deepEqual(failures(blasted), hurtBy('You got hit by the explosion.'));
});

/** Drains the prayer shield with Smite, enchanted sapphire bolts or the Ancient mace's special. */
const DRAINS = {
  smite(player) {
    World.wear(player, 'TWISTED_BOW', 'DRAGON_ARROW');
    pray(player, 'SMITE');
  },
  sapphire(player) {
    World.wear(player, 'ARMADYL_CROSSBOW', 'SAPPHIRE_BOLTS_E_');
    player.setAttribute('enchanted-bolts:force-proc', true);
  },
  mace(player) {
    World.wear(player, 'ANCIENT_MACE');
    World.armSpecial(player);
  },
};

function drainWith(player, ...sources) {
  const fight = fightOf(player);
  for (const source of sources) {
    fight.shield = 75;
    core.PrayerHandler.deactivatePrayers(player, false);
    DRAINS[source](player);
    World.fixDice(player, fight.muspah, [40]);
    // More than one of its own attacks' two points at once.
    let before = fight.shield;
    assert.ok(World.until(() => {
      player.setHitpoints(99);
      if (player.getCombat().getTarget() !== fight.muspah) player.getCombat().attack(fight.muspah);
      const drained = before - fight.shield;
      before = fight.shield;
      return drained > 2;
    }, 60), `drained with ${source}`);
    player.getCombat().reset();
    player.setAttribute('enchanted-bolts:force-proc', false);
    World.tick(6);
  }
  core.PrayerHandler.deactivatePrayers(player, false);
  World.wear(player, 'TWISTED_BOW', 'DRAGON_ARROW');
}

test('Versatile Drainer: three different ways of draining the shield, not the same one again', (t) => {
  const three = enter(t);
  toTheShield(three, []);
  drainWith(three, 'smite', 'sapphire', 'mace');
  finish(three);
  assert.ok(three.completed.includes('Versatile Drainer'));
  const two = enter(t);
  toTheShield(two, []);
  drainWith(two, 'smite', 'mace', 'smite');
  finish(two);
  assert.ok(!two.completed.includes('Versatile Drainer'));
});

test("the Ancient mace drains the shield with its own special only, not with a spell cast while it's armed", (t) => {
  const player = enter(t);
  toTheShield(player, []);
  const fight = fightOf(player);
  World.wear(player, 'ANCIENT_MACE');
  World.armSpecial(player);
  World.castNext(player, 'WIND_STRIKE');
  World.fixDice(player, fight.muspah, [40]);
  fight.shield = 75;
  let hits = 0;
  api.onCombatHitResolved(({ attacker, target }) => { if (attacker === player && target === fight.muspah) hits++; });
  player.getCombat().attack(fight.muspah);
  assert.ok(World.until(() => { player.setHitpoints(99); return hits > 0; }, 20), 'the spell landed');
  // Its own attacks take two points each.
  assert.ok(fight.shield > 60, `${fight.shield} left`);
});

const SALAMANDER = ['BLACK_SALAMANDER', 'HARRALANDER_TAR'];

test('More than just a ranged weapon: every hit from a salamander', (t) => {
  const player = enter(t, { weapon: SALAMANDER });
  toTheShield(player, []);
  finish(player);
  assert.ok(player.completed.includes('More than just a ranged weapon'));
});

test('More than just a ranged weapon: another weapon or a thrall loses it, on the shield too', (t) => {
  const player = enter(t, { weapon: SALAMANDER });
  toTheShield(player, []);
  assert.ok(!player.failed.includes(OTHER_WEAPON));
  World.wear(player, 'TWISTED_BOW', 'DRAGON_ARROW');
  World.fixDice(player, fightOf(player).muspah, [10]);
  player.getCombat().attack(fightOf(player).muspah);
  assert.ok(World.until(() => player.failed.includes(OTHER_WEAPON), 20), 'a hit the shield took');
  World.wear(player, ...SALAMANDER);
  finish(player);
  assert.ok(!player.completed.includes('More than just a ranged weapon'));

  const { ArceuusSpells } = require('../dist/game/content/combat/magic/ArceuusSpells');
  const raiser = enter(t, { weapon: SALAMANDER });
  luck = null;
  for (const rune of [565, 554, 564]) raiser.getInventory().adds(rune, 100);
  raiser.getInventory().adds(25818, 1);
  raiser.setSpellbook(core.MagicSpellbook.ARCEUUS);
  ArceuusSpells.handleSpell(raiser, 'Resurrect greater ghost');
  World.fixDice(raiser, fightOf(raiser).muspah, [0]);
  raiser.getCombat().attack(fightOf(raiser).muspah);
  assert.ok(World.until(() => {
    raiser.setHitpoints(99);
    return raiser.failed.includes(OTHER_WEAPON);
  }, 80), "a thrall's hit");
});

test('Essence Farmer: ten kills in one stay; leaving starts the count over', (t) => {
  const player = enter(t);
  const kills = (count) => {
    for (let i = 0; i < count; i++) {
      assert.ok(World.until(() => fightOf(player)?.tick >= 4, 60), 'the next Muspah');
      const fight = fightOf(player);
      // Straight to its last hitpoints, past the shield.
      fight.shieldDone = true;
      fight.muspah.setHitpoints(5);
      player.setHitpoints(99);
      strike(player, 20);
      assert.ok(World.until(() => fight.stopped, 20), 'the kill was counted');
    }
  };
  kills(2);
  Lair.leave(player);
  World.tick(2);
  comeIn(player);
  kills(9);
  assert.ok(!player.completed.includes('Essence Farmer'), 'nine since coming back');
  kills(1);
  assert.ok(player.completed.includes('Essence Farmer'));
});
