// Brutal Swing (Wiki: Crimson kisten). 50% energy, four crush accuracy rolls, one hit.
// 1 roll: 70-110% of the max hit. Each further roll adds 20% to both ends. All four
// rolls landing lowers the max hit by 1. A guaranteed hit counts as all four rolls.
module.exports = function registerCrimsonKistenSpecialAttack(api) {
  const { Animation, CacheDefinitions, CombatSpecial, ItemIdentifiers, MeleeCombatMethod } = api.core;

  const DRAIN = 50;
  const CRUSH_BONUS_INDEX = 2;
  const ACCURACY_ROLLS = 4;
  const sequence = CacheDefinitions.getSeqId("HUMAN_WEAPONS_CRIMSON_KISTEN_SPECIAL");
  const ANIMATION = sequence == null ? null : new Animation(sequence);

  class CrimsonKistenCombatMethod extends MeleeCombatMethod {
    start(character) {
      CombatSpecial.drain(character, DRAIN);
      if (ANIMATION) character.performAnimation(ANIMATION);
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
