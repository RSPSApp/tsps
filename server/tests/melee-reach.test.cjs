// Run after `yarn build`: node --test tests/melee-reach.test.cjs
//
// A melee weapon that reaches 2 tiles keeps its diagonal reach when a modifier shortens it to 1
// (Fortis Colosseum's Myopia, live: a noxious halberd under Myopia I-III still hit a 3x3 NPC from a
// tile that only touches its corner, and never from 2 tiles; see docs/fortis-colosseum.md). A
// one-tile weapon cannot take that corner: it needs a cardinal shared edge (Wiki: Attack range,
// "almost all melee weapons have an attack range of 1, but cannot perform attacks diagonally").
//
// The plugin side of Myopia (2/4/6 tiles shorter, never below 1) is pinned by
// tests/colosseum.test.cjs; this file pins what the reach check does with a lowered distance.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { CombatRange } = require('../dist/game/content/combat/CombatRange');
const { CombatType } = require('../dist/game/content/combat/CombatType');
const { Location } = require('../dist/game/model/Location');
const { RegionManager } = require('../dist/game/collision/RegionManager');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { WeaponProfiles } = require('../dist/game/content/combat/WeaponProfile');
const { WeaponInterfaces } = require('../dist/game/content/combat/WeaponInterfaces');

const NOXIOUS_HALBERD = 29796;
const RUNE_SWORD = 1289;

/** Open ground: no clipping anywhere, so only the reach rule decides. */
function openWorld(t) {
  t.mock.method(RegionManager, 'canProjectileAttackBounds', () => true);
  t.mock.method(RegionManager, 'getClipping', () => 0);
  t.mock.method(RegionManager, 'getRegion', () => ({ isUnderRoof: () => false }));
}

/** A plugin's reach modifier (the Colosseum's Myopia does exactly this through the hook). */
function reachOverride(t, reach) {
  t.mock.method(PluginManager, 'emitCombatAttackDistance', (event) => event.attacker.isPlayer() ? reach : event.distance);
}

function actor(x, y, size, isPlayer) {
  const location = new Location(x, y, 0);
  return {
    getLocation: () => location,
    getPrivateArea: () => null,
    getSize: () => size,
    isPlayer: () => isPlayer,
    isNpc: () => !isPlayer,
    getCombat: () => ({ getCastSpell: () => null, getAutocastSpell: () => null }),
  };
}

/** A player wielding `itemId` with `weaponInterface`: the reach comes from WeaponProfiles. */
function wielder(weaponInterface, itemId) {
  const player = actor(3200, 3200, 1, true);
  player.getEquipment = () => ({ getItems: () => [{ getId: () => 0 }, { getId: () => 0 }, { getId: () => 0 }, { getId: () => itemId }] });
  player.getWeapon = () => weaponInterface;
  return player;
}

function melee(player) {
  return { type: () => CombatType.MELEE, attackDistance: () => WeaponProfiles.meleeAttackDistance(player, 1) };
}

function reaches(player, target) {
  return CombatRange.canReach(player, melee(player), target);
}

test('a halberd reaches a 3x3 NPC from a corner tile at its own 2 tiles', (t) => {
  openWorld(t);
  const player = wielder(WeaponInterfaces.HALBERD, NOXIOUS_HALBERD);
  assert.equal(WeaponProfiles.meleeAttackDistance(player, 1), 2, 'the halberd weapon interface is 2 tiles');
  // The corner tile the live player stood on: next to the footprint in neither x nor y.
  assert.equal(reaches(player, actor(3201, 3201, 3, false)), true);
  // 2 tiles off the footprint is still in reach.
  assert.equal(reaches(player, actor(3202, 3200, 1, false)), true);
});

test('Myopia lowering the halberd to 1 keeps the corner reach, and drops the 2-tile one', (t) => {
  openWorld(t);
  reachOverride(t, 1);
  const player = wielder(WeaponInterfaces.HALBERD, NOXIOUS_HALBERD);
  assert.equal(reaches(player, actor(3201, 3201, 3, false)), true,
    'a corner tile is in reach: the weapon, not the shortened distance, decides the check');
  assert.equal(reaches(player, actor(3202, 3200, 1, false)), false, 'the halberd no longer reaches 2 tiles');
});

test('a one-tile weapon cannot take a corner, however a plugin changes its reach', (t) => {
  openWorld(t);
  reachOverride(t, 1);
  const sword = wielder(WeaponInterfaces.SWORD, RUNE_SWORD);
  assert.equal(WeaponProfiles.meleeAttackDistance(sword, 1), 1, 'a sword stays 1 tile');
  assert.equal(reaches(sword, actor(3201, 3201, 3, false)), false, 'no shared edge, no attack');
  assert.equal(reaches(sword, actor(3201, 3201, 1, false)), false, 'no diagonal on a 1x1 either');
  assert.equal(reaches(sword, actor(3201, 3200, 1, false)), true, 'cardinally adjacent is fine');
});

test('a plugin raising a one-tile weapon keeps the extended check it had', (t) => {
  openWorld(t);
  reachOverride(t, 2);
  const sword = wielder(WeaponInterfaces.SWORD, RUNE_SWORD);
  assert.equal(reaches(sword, actor(3202, 3200, 1, false)), true, 'boosted reach still reaches 2 tiles');
  assert.equal(reaches(sword, actor(3203, 3200, 1, false)), false);
});
