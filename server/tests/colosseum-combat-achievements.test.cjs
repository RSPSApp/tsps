// Run after `yarn build`: node --test tests/colosseum-combat-achievements.test.cjs
// Furball, Denied, I was here first! and Showboating (docs/combat-achievements.md): real waves in the
// arena with every plugin loaded, their own enemies, attacks, heals and emotes. Rules: the tasks'
// OSRS Wiki pages; Denied's line: rsprox.net 1150 t13045.
const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const World = require('./helpers/boss-world.cjs');

const LOBBY = [1806, 9506];
const ARENA = [1824, 3106];
const EMOTES = 216;
const EMOTE_LIST = 2;
const FORTIS_SALUTE = 53;
const YES = 0;
const PLENTY = 500;
/** The arena's north and south ends. */
const ENDS = [[1824, 3115], [1824, 3094]];
const GLORY_FOR_THE_SALUTE = 20000;
const PRAYERS = { MAGIC: 'PROTECT_FROM_MAGIC', RANGED: 'PROTECT_FROM_MISSILES', MELEE: 'PROTECT_FROM_MELEE' };
let core, Run, Shared, Waves;

before(async () => {
  ({ core } = await World.start([LOBBY, ARENA]));
  Run = require('../plugins/minigames/colosseum/Run.Colosseum');
  Shared = require('../plugins/minigames/colosseum/Shared.Colosseum');
  Waves = require('../plugins/minigames/colosseum/Waves.Colosseum');
});
after(() => World.stop());

/** A run with `wave` begun. */
function begin(t, wave, ...weapon) {
  const player = World.player(t, LOBBY);
  World.wear(player, ...weapon);
  const run = Run.start(player);
  t.after(() => run.end('left'));
  World.tick(8);
  run.wave = wave - 1;
  run.stage = 'starting';
  run.startWave();
  return { player, run };
}

/** Ticks on, with more hitpoints than a whole wave's hits of one tick can take. */
function until(player, done, limit = 60) {
  return World.until(() => {
    player.setHitpoints(PLENTY);
    return done();
  }, limit);
}

const enemy = (run, name) => [...run.npcs].find((npc) => npc.getId() === Waves.ids()[name] && npc.getHitpoints() > 0);

/** The rest of the wave falls. */
function clear(player, run) {
  const { wave } = run;
  for (const npc of run.npcs) npc.setHitpoints(0);
  assert.ok(until(player, () => run.wave === wave + 1, 15), 'the wave is cleared');
}

/** Prays against the Manticore's next orb: they leave one a tick, and the prayer counts as they leave. */
function againstTheOrbs(player, manticore) {
  const { order, thrown } = manticore.__manticore;
  core.PrayerHandler.activatePrayerPrayerId(player, core.PrayerHandler[PRAYERS[order[thrown % order.length]]]);
}

test('Furball: wave 4 with every orb of the Manticore prayed against', (t) => {
  const { player, run } = begin(t, 4);
  const manticore = enemy(run, 'manticore');
  let volleys = 0;
  let last = -1;
  let hurt = false;
  player.setHitpoints(PLENTY);
  assert.ok(World.until(() => {
    againstTheOrbs(player, manticore);
    // The others may hit; only the Manticore's damage matters.
    hurt ||= player.getHitpoints() < PLENTY;
    player.setHitpoints(PLENTY);
    const at = manticore.__manticore.lastVolleyAt;
    if (at !== last) { last = at; volleys++; }
    return volleys === 3;
  }, 60), 'three volleys');
  World.tick(3, () => againstTheOrbs(player, manticore));
  clear(player, run);
  assert.ok(hurt, 'the others did damage');
  assert.deepEqual(player.completed, ['Furball']);
});

test("Furball: one orb's damage loses it, and any other wave hasn't got it", (t) => {
  const { player, run } = begin(t, 4);
  const manticore = enemy(run, 'manticore');
  for (const npc of run.npcs) if (npc !== manticore) npc.setHitpoints(0);
  assert.ok(World.until(() => player.getHitpoints() < 99, 60), 'an orb hit');
  clear(player, run);
  assert.deepEqual(player.completed, []);
  assert.deepEqual(player.failed, [], 'no line: none is recorded');
  const fifth = begin(t, 5);
  clear(fifth.player, fifth.run);
  assert.deepEqual(fifth.player.completed, []);
});

/** On to the reinforcements, 40 seconds into the wave. */
function reinforced(player, run) {
  run.waveTicks = Waves.REINFORCEMENT_TICKS - 2;
  assert.ok(until(player, () => run.reinforced, 5), 'the reinforcements');
}

test('Denied: the Minotaur arrives and heals nobody, or the wave is over before he comes', (t) => {
  const whole = begin(t, 7);
  reinforced(whole.player, whole.run);
  assert.ok(enemy(whole.run, 'minotaur'));
  until(whole.player, () => false, 12);
  clear(whole.player, whole.run);
  assert.deepEqual(whole.player.completed, ['Denied']);
  const quick = begin(t, 7);
  World.tick(5);
  clear(quick.player, quick.run);
  assert.deepEqual(quick.player.completed, ['Denied']);
});

test('Denied: his first heal fails it, once', (t) => {
  const { player, run } = begin(t, 7);
  reinforced(player, run);
  const minotaur = enemy(run, 'minotaur');
  const wound = () => {
    for (const npc of run.npcs) if (npc.getId() !== Waves.ids().minotaur) npc.setHitpoints(Math.floor(npc.getMaxHitpoints() / 2));
  };
  wound();
  // He heals those near him while he isn't beside the player: the archer stays by him, the player away.
  const archer = enemy(run, 'archer');
  let end = 0;
  assert.ok(until(player, () => {
    const beside = core.CombatRange.footprintDistance(minotaur.getLocation(), minotaur.getSize(), player.getLocation()) <= 1;
    if (beside) player.moveTo(new core.Location(...ENDS[end++ % ENDS.length], 0));
    archer.moveTo(minotaur.getLocation().clone().add(-1, 0));
    return player.failed.length > 0;
  }, 60), 'he healed one');
  wound();
  until(player, () => false, 15);
  assert.deepEqual(player.failed, ['Denied: An enemy was healed by the Minotaur.']);
  clear(player, run);
  assert.deepEqual(player.completed, []);
});

/** A Jaguar Warrior's last hitpoints. */
function finishJaguar(t, weapon, damages, special, spell = null) {
  const { player, run } = begin(t, 1, weapon);
  reinforced(player, run);
  const jaguar = enemy(run, 'jaguar');
  jaguar.setHitpoints(12);
  World.fixDice(player, jaguar, damages);
  if (special) World.armSpecial(player);
  if (spell) World.castNext(player, spell);
  player.getCombat().attack(jaguar);
  assert.ok(until(player, () => jaguar.getHitpoints() <= 0, 40), 'the Jaguar falls');
  World.tick(2);
  return player.completed;
}

test("I was here first!: only a claw's special attack finishes the Jaguar Warrior", (t) => {
  assert.deepEqual(finishJaguar(t, 'DRAGON_CLAWS', [3, 3, 3, 20], true), ['I was here first!']);
  assert.deepEqual(finishJaguar(t, 'BURNING_CLAWS', [20], true), ['I was here first!']);
  assert.deepEqual(finishJaguar(t, 'DRAGON_CLAWS', [20], false), [], 'an ordinary attack');
  assert.deepEqual(finishJaguar(t, 'DRAGON_DAGGER', [20, 20], true), [], 'another weapon');
  assert.deepEqual(finishJaguar(t, 'DRAGON_CLAWS', [20], true, 'WIND_STRIKE'), [], 'a spell cast with the special armed');
});

/** Sol Heredit down in the arena, on `hitpoints`. */
function sol(t, hitpoints) {
  const { player, run } = begin(t, 12, 'DRAGON_CLAWS');
  assert.ok(until(player, () => run.solFight, 60), 'he landed');
  player.setAttribute(Shared.ATTR.GLORY, GLORY_FOR_THE_SALUTE);
  Shared.syncGlory(player);
  const { npc } = run.solFight;
  npc.setHitpoints(hitpoints);
  return { player, run, npc };
}

const emote = (player, slot = FORTIS_SALUTE) => World.click(player, EMOTES, EMOTE_LIST, slot);

/** Salutes from `side` of him, attacking him: [dx, dy] from his centre. */
async function salute(player, npc, [dx, dy]) {
  const centre = core.Projectile.centreOf(npc);
  const reach = Math.floor(npc.getSize() / 2) + 1;
  player.moveTo(centre.clone().add(dx * reach, dy * reach));
  player.setHitpoints(PLENTY);
  World.tick(1);
  World.fixDice(player, npc, [0]);
  player.getCombat().attack(npc);
  World.tick(1);
  await emote(player);
  World.tick(1);
}

const crowd = (player) => player.messages.filter((line) => /The crowd to the/.test(line)).map((line) => /to the (\w+)/.exec(line)[1]);
const FACING = { north: [0, -1], east: [-1, 0], south: [0, 1], west: [1, 0] };

function beat(player, run, npc) {
  npc.setHitpoints(5);
  World.fixDice(player, npc, [20]);
  player.getCombat().attack(npc);
  assert.ok(until(player, () => run.stage === 'won', 60), 'Sol is beaten');
}

test('Showboating: a salute each way below a tenth of his hitpoints, in the middle of the fight', async (t) => {
  const { player, run, npc } = sol(t, 1000);
  assert.ok(until(player, () => core.CombatFactory.inCombat(player), 30), 'in combat');
  for (const side of Object.values(FACING)) await salute(player, npc, side);
  assert.deepEqual(crowd(player), [], 'too early');
  assert.ok(player.messages.includes('You cannot do this right now.'), 'refused in combat, as any emote');
  npc.setHitpoints(149);
  await salute(player, npc, [-1, -1]);
  assert.deepEqual(crowd(player), [], 'a diagonal is no direction');
  player.messages.length = 0;
  await emote(player, YES);
  World.tick(1);
  assert.ok(player.messages.includes('You cannot do this right now.'), 'other emotes stay refused');
  for (const direction of ['north', 'east', 'south', 'west']) {
    npc.setHitpoints(149);
    await salute(player, npc, FACING[direction]);
  }
  assert.deepEqual(crowd(player), ['north', 'east', 'south', 'west']);
  assert.ok(!player.completed.includes('Showboating'), 'not before he falls');
  beat(player, run, npc);
  assert.ok(player.completed.includes('Showboating'));
});

test('Showboating: three ways are not enough, however often', async (t) => {
  const { player, run, npc } = sol(t, 149);
  for (const direction of ['north', 'east', 'south', 'north', 'east', 'south']) {
    npc.setHitpoints(149);
    await salute(player, npc, FACING[direction]);
  }
  assert.equal(new Set(crowd(player)).size, 3);
  beat(player, run, npc);
  assert.ok(!player.completed.includes('Showboating'));
});
