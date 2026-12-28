// TODO: ported from xrsps-typescript; untested.
// The imbued one (https://oldschool.runescape.wiki/w/Dragon_longsword_(bh)): 15% energy, 25% more accuracy, and the attack
// after it comes a tick sooner, whether the special hits or not.
function buildSpecial(core, imbued = false) {
  const { Animation, CombatSpecial, Graphic, GraphicHeight, ItemIdentifiers, MeleeCombatMethod, Sound, Sounds } = core;

  const DRAIN = imbued ? 15 : 25;
  const ACCURACY_MULTIPLIER = imbued ? 1.25 : 1;
  const DAMAGE_MULTIPLIER = 1.25;
  const SLASH_DEFENCE_BONUS_INDEX = 1;
  const ANIMATION = new Animation(1058);
  const GRAPHIC = new Graphic(248, GraphicHeight.HIGH);

  class DragonLongswordCombatMethod extends MeleeCombatMethod {
    start(character, target) {
      CombatSpecial.drain(character, DRAIN);
      character.performAnimation(ANIMATION);
      character.performGraphic(GRAPHIC);
      Sounds.sendSound(character, Sound.DRAGON_LONGSWORD_SPECIAL);
    }

    handleAfterHitEffects(hit) {
      if (!imbued) return;
      const combat = hit.getAttacker().getCombat();
      combat.setAttackDelay(combat.getAttackDelay() - 1);
    }
  }

  return {
    id: imbued ? "dragon_longsword_bh" : "dragon_longsword",
    itemIds: imbued ? [ItemIdentifiers.DRAGON_LONGSWORD_BH_] : [ItemIdentifiers.DRAGON_LONGSWORD, ItemIdentifiers.DRAGON_LONGSWORD_CR_],
    drainAmount: DRAIN,
    strengthMultiplier: DAMAGE_MULTIPLIER,
    accuracyMultiplier: ACCURACY_MULTIPLIER,
    traits: {
      hitCount: 1,
      accuracyMultiplier: ACCURACY_MULTIPLIER,
      damageMultiplier: DAMAGE_MULTIPLIER,
      meleeDefenceBonusIndex: SLASH_DEFENCE_BONUS_INDEX,
    },
    combatMethod: new DragonLongswordCombatMethod(),
  };
}

module.exports = function registerDragonLongswordSpecialAttack(api) {
  api.registerCombatSpecial(buildSpecial(api.core));
  api.registerCombatSpecial(buildSpecial(api.core, true));
};
