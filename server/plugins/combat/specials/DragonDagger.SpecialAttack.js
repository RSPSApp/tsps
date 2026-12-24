// TODO: ported from xrsps-typescript; untested.
module.exports = function registerDragonDaggerSpecialAttack(api) {
  const { Animation, CombatSpecial, Graphic, GraphicHeight, ItemIdentifiers, MeleeCombatMethod, Sound, Sounds } = api.core;

  const DRAIN = 25;
  const ACCURACY_MULTIPLIER = 1.15;
  const DAMAGE_MULTIPLIER = 1.15;
  // Wiki (Dragon dagger): "Puncture rolls against opponent's slash defence roll."
  const SLASH_DEFENCE_BONUS_INDEX = 1;
  const ANIMATION = new Animation(1062);
  const GRAPHIC = new Graphic(252, GraphicHeight.HIGH);

  class DragonDaggerCombatMethod extends MeleeCombatMethod {
    start(character, target) {
      CombatSpecial.drain(character, DRAIN);
      character.performAnimation(ANIMATION);
      character.performGraphic(GRAPHIC);
      Sounds.sendSoundToFighters(character, target, Sound.DRAGON_DAGGER_SPECIAL); // rsprox 241/900122 tick 492
    }
  }

  api.registerCombatSpecial({
    id: "dragon_dagger",
    itemIds: [
      ItemIdentifiers.DRAGON_DAGGER,
      ItemIdentifiers.DRAGON_DAGGER_P_,
      ItemIdentifiers.DRAGON_DAGGER_P_PLUS_,
      ItemIdentifiers.DRAGON_DAGGER_P_PLUS_PLUS_,
      ItemIdentifiers.DRAGON_DAGGER_CR_,
      ItemIdentifiers.DRAGON_DAGGER_P_CR_,
      ItemIdentifiers.DRAGON_DAGGER_P_CR__3,
      ItemIdentifiers.DRAGON_DAGGER_P_CR__5,
    ],
    drainAmount: DRAIN,
    strengthMultiplier: DAMAGE_MULTIPLIER,
    accuracyMultiplier: ACCURACY_MULTIPLIER,
    traits: {
      hitCount: 2,
      accuracyMultiplier: ACCURACY_MULTIPLIER,
      damageMultiplier: DAMAGE_MULTIPLIER,
      meleeDefenceBonusIndex: SLASH_DEFENCE_BONUS_INDEX,
    },
    combatMethod: new DragonDaggerCombatMethod(),
    metadata: { finisherDamageMultiplier: 2 },
  });
};
