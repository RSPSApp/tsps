/**
 * The Final Dawn: the cultists of the crypt assault, who comes with each wave and how their mages cast.
 *
 * Both recordings (rsprox 232/3128 ticks 2273-2447, a normal world, and 237/1162 ticks 9590-9660, Leagues) have the same
 * six waves by weapon; the four of the first are the same men on the same tiles, and the variants after it are mixed.
 */
"use strict";

const MELEE = [14401, 14402, 14403, 14404]; // vmq4_crypt_attacker_melee_variant_1a, 1b, 2a, 2b
const MAGIC = [14405, 14406]; // vmq4_crypt_attacker_magic_variant_1, 2
const RANGED = [14407, 14408]; // vmq4_crypt_attacker_ranged_variant_1, 2
const IDS = new Set([...MELEE, ...MAGIC, ...RANGED]);

const FIRST_WAVE = [[14404, 1310, 9356], [14402, 1312, 9356], [14403, 1314, 9355], [14401, 1315, 9353]];
/** Waves two to six: how many of each. */
const LATER_WAVES = [
  { melee: 3 }, { melee: 2, ranged: 1 }, { melee: 2, ranged: 1, magic: 1 }, { melee: 2, ranged: 1, magic: 1 }, { melee: 2, magic: 2 },
];
// They come in by the hall's south way, wherever the player is.
const SOUTH_WAY = [[1311, 9346], [1312, 9346]];

const anyOf = (ids) => ids[Math.floor(Math.random() * ids.length)];

/** The `[id, x, y]` of wave one to six. */
function cultistsOf(wave) {
  if (wave <= 1) return FIRST_WAVE;
  const { melee = 0, ranged = 0, magic = 0 } = LATER_WAVES[wave - 2];
  return [...Array(melee).fill(MELEE), ...Array(ranged).fill(RANGED), ...Array(magic).fill(MAGIC)]
    .map((variants, i) => [anyOf(variants), ...SOUTH_WAY[i % SOUTH_WAY.length]]);
}

// rsprox 3128 ticks 2368-2398 and 1162 ticks 9638-9643: Fire Blast, landing three ticks after the cast.
const CAST = { animation: 11423, startHeight: 92, impactHeight: 124, start: 51, end: 90, from: 43, to: 31, hitDelay: 3 };
const MAX_HIT = 8; // Wiki: Emissary Conjurer

/** The mages cast Fire Blast. */
function attach(api) {
  const { Animation, CombatSpells, Graphic, MagicCombatMethod, Projectile } = api.core;
  const blast = CombatSpells.FIRE_BLAST;
  const spell = Object.create(blast);
  spell.castAnimation = () => new Animation(CAST.animation);
  spell.startGraphic = () => Graphic.atHeight(blast.startGraphic().getId(), CAST.startHeight);
  spell.endGraphic = () => Graphic.atHeight(blast.endGraphic().getId(), CAST.impactHeight);
  spell.castProjectile = (source, target) => Projectile.createProjectile(source, target, 130, CAST.start, CAST.end, CAST.from, CAST.to);
  spell.maximumHit = () => MAX_HIT;
  spell.hitDelay = () => CAST.hitDelay;
  api.registerNpcCombatMethodProvider(MAGIC, class ConjurerCombat extends MagicCombatMethod {
    start(npc, target) {
      npc.getCombat().setCastSpell(spell);
      super.start(npc, target);
    }
  }, { singleton: false });
}

module.exports = { IDS, attach, cultistsOf };
