// Seeking Lunge (Wiki: Sunspear). 50% energy. A hit deals 70% of the max hit. When the
// target's hitpoints are at or below that damage, accuracy is one roll at 70% of the max attack roll.
// The venator heart is not given here: a death does not record that the killing blow was this special.
module.exports = function registerSunspearSpecialAttack(api) {
  const { Animation, CacheDefinitions, CombatSpecial, ItemIdentifiers, MeleeCombatMethod } = api.core;

  const DRAIN = 50;
  // human_weapons_sunspear_spec (14259). Looked up on the first swing: getSeqId is case-sensitive,
  // and the melee specials test registers these before the cache is loaded.
  let animation = null;
  function playSpec(character) {
    if (animation == null) {
      let sequence = null;
      try { sequence = CacheDefinitions.getSeqId("human_weapons_sunspear_spec"); } catch { sequence = null; }
      if (sequence == null) return;
      animation = new Animation(sequence);
    }
    character.performAnimation(animation);
  }

  class SunspearCombatMethod extends MeleeCombatMethod {
    start(character) {
      CombatSpecial.drain(character, DRAIN);
      playSpec(character);
    }
  }

  api.registerCombatSpecial({
    id: "sunspear",
    itemIds: [ItemIdentifiers.SUNSPEAR],
    drainAmount: DRAIN,
    strengthMultiplier: 1,
    accuracyMultiplier: 1,
    traits: {
      hitCount: 1,
      accuracyMultiplier: 1,
      damageMultiplier: 1,
      minimumDamageMultiplier: 0.7,
      maximumDamageMultiplier: 0.7,
      fixedAccuracyRollMultiplierWhenTargetAtOrBelowMaximumDamage: 0.7,
    },
    combatMethod: new SunspearCombatMethod(),
  });
};
