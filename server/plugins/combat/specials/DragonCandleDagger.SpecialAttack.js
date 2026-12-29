// Celebrate (Wiki, Dragon candle dagger): performs an "attack" which leaves the area
// "feeling more festive", consuming 25% of special attack energy and always dealing 0
// damage; it cannot be used on free-to-play worlds. Animation 10036
// (bday23_candle_special), spotanim 2364 (fx_dagger01_candle01_special).
module.exports = function registerDragonCandleDaggerSpecialAttack(api) {
  const { Animation, CombatSpecial, Graphic, ItemIdentifiers, MeleeCombatMethod } = api.core;

  const DRAIN = 25;
  const ANIMATION = new Animation(10036);
  const GRAPHIC = new Graphic(2364);

  class CelebrateCombatMethod extends MeleeCombatMethod {
    start(character, target) {
      if (!api.core.WorldDefinition.isMembersWorld()) return;
      CombatSpecial.drain(character, DRAIN);
      character.performAnimation(ANIMATION);
      character.performGraphic(GRAPHIC);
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
