// Celebrate (Wiki, Dragon candle dagger): performs an "attack" which leaves the area
// "feeling more festive", consuming 25% of special attack energy and always dealing 0
// damage. The festive animation/graphic/sound ids are not stated on the Wiki page, so
// none are sent; the drain and the zero damage are the recorded mechanics.
module.exports = function registerDragonCandleDaggerSpecialAttack(api) {
  const { CombatSpecial, ItemIdentifiers, MeleeCombatMethod } = api.core;

  const DRAIN = 25;

  class CelebrateCombatMethod extends MeleeCombatMethod {
    start(character, target) {
      CombatSpecial.drain(character, DRAIN);
    }
  }

  api.registerCombatSpecial({
    id: "dragon_candle_dagger",
    itemIds: [ItemIdentifiers.DRAGON_CANDLE_DAGGER],
    drainAmount: DRAIN,
    strengthMultiplier: 0,
    accuracyMultiplier: 0,
    traits: {
      hitCount: 1,
      accuracyMultiplier: 0,
      damageMultiplier: 0,
    },
    combatMethod: new CelebrateCombatMethod(),
  });
};
