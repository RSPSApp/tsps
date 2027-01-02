// Run after `yarn build`: node --test tests/corporeal-beast-last-hit.test.cjs
// The Corporeal Beast takes half damage from most weapons (OSRS Wiki, Corporeal Beast, 15435860), and any of them can
// still finish it. Real attacks with every plugin loaded; only the dice are fixed, before a hit is cut to its hitpoints.
const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const World = require('./helpers/boss-world.cjs');
const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
const { NpcSpawnDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcSpawnDefinitionLoader');

const BESIDE = [2993, 4382, 2];
let core;
/** What the next attack rolls on each hitsplat, or null for the game's own dice. */
let rolls = null;
let thrown = false;
let deathKiller = undefined;

before(async () => {
  let api;
  ({ core, api } = await World.start([BESIDE]));
  new NpcDefinitionLoader().load();
  new NpcSpawnDefinitionLoader().load();
  api.onCombatHitRoll((roll) => { if (rolls && isBeast(roll.target)) roll.forceAccurate = true; });
  api.onNpcDeath(({ npc, killer }) => { if (isBeast(npc)) deathKiller = killer; });
  api.onCustomEvent('combat:hit-finalize', ({ target, hit, damage }) => {
    if (!rolls || !isBeast(target)) return;
    thrown = true;
    hit.rolled = (hit.rolled ?? -1) + 1;
    damage.setDamage(rolls[hit.rolled] ?? 0);
  });
});
after(() => World.stop());

const isBeast = (npc) => npc?.isNpc?.() && npc.getId() === 319;

/** A player beside the Beast with these worn, and the Beast on `hitpoints`, holding its own attacks back. */
function meet(t, hitpoints, ...gear) {
  const player = World.player(t, BESIDE);
  World.wear(player, ...gear);
  const find = () => World.npcs((npc) => isBeast(npc) && npc.getHitpoints() > 0 && npc.getLocation().getY() === 4381)[0];
  assert.ok(World.until(find, 120), 'the Beast is there');
  const beast = find();
  beast.setHitpoints(hitpoints);
  return { player, beast };
}

/** One attack that rolls `dice`: what the Beast has left once it has landed. */
function strike({ player, beast }, dice, prepare = () => {}) {
  rolls = dice;
  thrown = false;
  prepare(player);
  player.getCombat().attack(beast);
  const quiet = () => {
    player.setHitpoints(99);
    beast.getCombat().setAttackDelay(10);
  };
  assert.ok(World.until(() => { quiet(); return thrown; }, 10), 'the attack is made');
  player.getCombat().reset();
  World.tick(5, quiet);
  rolls = null;
  return beast.getHitpoints();
}

const WEAPONS = { whip: ['ABYSSAL_WHIP'], crossbow: ['RUNE_CROSSBOW', 'RUNITE_BOLTS'] };

test('a whip and a crossbow, which it takes half from, finish it from its last hitpoints', (t) => {
  for (const [name, gear] of Object.entries(WEAPONS)) {
    for (const hitpoints of [1, 2, 3, 10]) {
      const fight = meet(t, hitpoints, ...gear);
      assert.equal(strike(fight, [20]), 0, `${name}, from ${hitpoints}`);
      assert.ok(World.until(() => !fight.beast.isRegistered(), 20), 'and it dies');
    }
  }
});

test('half of a roll that is not enough leaves it standing', (t) => {
  for (const gear of Object.values(WEAPONS)) {
    assert.equal(strike(meet(t, 2000, ...gear), [31]), 1985, 'half of 31, rounded down');
    assert.equal(strike(meet(t, 11, ...gear), [20]), 1);
    assert.equal(strike(meet(t, 1, ...gear), [1]), 1, 'half of a rolled 1 is still 0');
  }
});

test("a special's second hit takes what its first, halved one leaves", (t) => {
  // The first roll alone covers all 12 hitpoints, so the second was cut to 0 when it was rolled.
  assert.equal(strike(meet(t, 12, 'DRAGON_DAGGER'), [20, 10], World.armSpecial), 0, '10, then 2 of the 5');
  assert.equal(strike(meet(t, 100, 'DRAGON_DAGGER'), [20, 11], World.armSpecial), 85, '10 and 5');
});

test('ironman room: damage credited after the before-death hook (a thrall killing blow) still settles no killer', (t) => {
  const a = meet(t, 30, 'ABYSSAL_WHIP');
  const bPlayer = World.player(t, [2995, 4382, 2]);
  World.wear(bPlayer, 'ABYSSAL_WHIP');
  strike(a, [20]);
  strike({ player: bPlayer, beast: a.beast }, [20]);
  deathKiller = undefined;
  a.beast.setHitpoints(1);
  rolls = [20];
  thrown = false;
  a.player.getCombat().attack(a.beast);
  assert.ok(World.until(() => a.beast.getHitpoints() <= 0, 10), 'the killing blow lands');
  rolls = null;
  // Exactly what ArceuusThralls' onApplied does with a thrall's killing blow, after
  // decrementHealth has run the before-death hook: credit the owner in the real record.
  a.beast.getCombat().addDamage(a.player, 1);
  assert.ok(World.until(() => !a.beast.isRegistered(), 90), 'and it dies');
  World.tick(3);
  assert.equal(deathKiller ?? null, null, 'no killer is settled');
});

test('a scythe finishes it too', (t) => {
  const fight = meet(t, 12, 'SCYTHE_OF_VITUR');
  for (let swing = 0; swing < 3 && fight.beast.getHitpoints() > 0; swing++) strike(fight, [20]);
  assert.equal(fight.beast.getHitpoints(), 0);
});

test('a stabbing spear and magic deal their whole roll', (t) => {
  const spear = meet(t, 100, 'ZAMORAKIAN_SPEAR');
  assert.equal(strike(spear, [31]), 69);
  const mage = meet(t, 100);
  assert.equal(strike(mage, [31], (player) => World.castNext(player, 'FIRE_BLAST')), 69);
});
