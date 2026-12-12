// Brutal Swing (Wiki: Crimson kisten). 50% energy, four crush accuracy rolls, one hit.
// 1 roll: 70-110% of the max hit. Each further roll adds 20% to both ends. All four
// rolls landing lowers the max hit by 1. A guaranteed hit counts as all four rolls.
module.exports = function registerCrimsonKistenSpecialAttack(api) {
  const { Animation, CacheDefinitions, CombatSpecial, ItemIdentifiers, MeleeCombatMethod } = api.core;

  const DRAIN = 50;
  const CRUSH_BONUS_INDEX = 2;
  const ACCURACY_ROLLS = 4;
  // human_weapons_crimson_kisten_special (14255). Looked up on the first swing: getSeqId is
  // case-sensitive, and the melee specials test registers these before the cache is loaded.
  let animation = null;
  function playSpec(character) {
    if (animation == null) {
      let sequence = null;
      try { sequence = CacheDefinitions.getSeqId("human_weapons_crimson_kisten_special"); } catch { sequence = null; }
      if (sequence == null) return;
      animation = new Animation(sequence);
    }
    character.performAnimation(animation);
  }

  class CrimsonKistenCombatMethod extends MeleeCombatMethod {
    start(character) {
      CombatSpecial.drain(character, DRAIN);
      playSpec(character);
    }
  }

  api.registerCombatSpecial({
    id: "crimson_kisten",
    itemIds: [ItemIdentifiers.CRIMSON_KISTEN],
    drainAmount: DRAIN,
    strengthMultiplier: 1,
    accuracyMultiplier: 1,
    traits: {
      hitCount: 1,
      meleeAttackBonusIndex: CRUSH_BONUS_INDEX,
      accuracyRollCount: ACCURACY_ROLLS,
      damageRangeBySuccessfulAccuracyRolls: [
        { minimumDamageMultiplier: 0.7, maximumDamageMultiplier: 1.1 },
        { minimumDamageMultiplier: 0.9, maximumDamageMultiplier: 1.3 },
        { minimumDamageMultiplier: 1.1, maximumDamageMultiplier: 1.5 },
        { minimumDamageMultiplier: 1.3, maximumDamageMultiplier: 1.7 },
      ],
      maximumHitReductionOnFullAccuracyRolls: 1,
    },
    combatMethod: new CrimsonKistenCombatMethod(),
  });
};
