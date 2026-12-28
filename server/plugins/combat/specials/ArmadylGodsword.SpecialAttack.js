const godswordAnimation = require("./GodswordAnimation.SpecialAttack");
module.exports = function registerArmadylGodswordSpecialAttack(api) {
  const { CombatSpecial, Graphic, ItemIdentifiers, MeleeCombatMethod, Priority, Sound, Sounds } = api.core;

  const DRAIN = 50;
  const SLASH_DEFENCE_BONUS_INDEX = 1;
  const animationOf = godswordAnimation(api.core, 7644, ItemIdentifiers.ARMADYL_GODSWORD_OR_, 7645);
  const GRAPHIC = new Graphic(1211, Priority.HIGH);

  class ArmadylGodswordCombatMethod extends MeleeCombatMethod {
    start(character, target) {
      CombatSpecial.drain(character, DRAIN);
      character.performAnimation(animationOf(character));
      character.performGraphic(GRAPHIC);
      Sounds.playAreaSoundAt(character, Sound.GODSWORD_SPECIAL);
    }
  }

  api.registerCombatSpecial({
    id: "armadyl_godsword",
    // Deadman: the Armageddon weapon scroll's cosmetic form.
    itemIds: [ItemIdentifiers.ARMADYL_GODSWORD, ItemIdentifiers.ARMADYL_GODSWORD_DEADMAN_],
    drainAmount: DRAIN,
    strengthMultiplier: 1.375,
    accuracyMultiplier: 2,
    // Judgement rolls the hidden 1.1x godsword boost, floored, then 1.25x; always vs slash defence.
    traits: {
      hitCount: 1,
      accuracyMultiplier: 2,
      damageMultiplierStages: [1.1, 1.25],
      meleeDefenceBonusIndex: SLASH_DEFENCE_BONUS_INDEX,
    },
    combatMethod: new ArmadylGodswordCombatMethod(),
  });
};
