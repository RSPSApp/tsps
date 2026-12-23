// The imbued one (https://oldschool.runescape.wiki/w/Dragon_mace_(bh)): 15% energy, rolled against 60% of the target's crush
// defence.
function buildSpecial(core, imbued = false) {
  const { Animation, CombatSpecial, Graphic, GraphicHeight, ItemIdentifiers, MeleeCombatMethod, Sound, Sounds } = core;

  const DRAIN = imbued ? 15 : 25;
  const CRUSH_DEFENCE_BONUS_INDEX = 2;
  const ANIMATION = new Animation(1060);
  const GRAPHIC = new Graphic(251, GraphicHeight.HIGH);

  class DragonMaceCombatMethod extends MeleeCombatMethod {
    start(character, target) {
      CombatSpecial.drain(character, DRAIN);
      character.performAnimation(ANIMATION);
      character.performGraphic(GRAPHIC);
      Sounds.sendSound(character, Sound.DRAGON_MACE_SPECIAL);
    }
  }

  return {
    id: imbued ? "dragon_mace_bh" : "dragon_mace",
    itemIds: [imbued ? ItemIdentifiers.DRAGON_MACE_BH_ : ItemIdentifiers.DRAGON_MACE],
    drainAmount: DRAIN,
    strengthMultiplier: 1.5,
    accuracyMultiplier: 1.25,
    ...(imbued && {
      traits: {
        hitCount: 1,
        accuracyMultiplier: 1.25,
        damageMultiplier: 1.5,
        meleeDefenceBonusIndex: CRUSH_DEFENCE_BONUS_INDEX,
        defenceRollMultiplier: 0.6,
      },
    }),
    combatMethod: new DragonMaceCombatMethod(),
  };
}

module.exports = function registerDragonMaceSpecialAttack(api) {
  api.registerCombatSpecial(buildSpecial(api.core));
  api.registerCombatSpecial(buildSpecial(api.core, true));
};
