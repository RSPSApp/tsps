// TODO: ported from xrsps-typescript; untested.
module.exports = function registerVoidwakerSpecialAttack(api) {
  const { Animation, CombatSpecial, Graphic, ItemIdentifiers, MeleeCombatMethod, Sound, Sounds } = api.core;

  const DRAIN = 50;
  const SPECIAL_ANIMATION = new Animation(11275); // HUMAN_SPECIAL02_VOIDWAKER (rsprox 1094/1095/1433)
  const SPECIAL_VFX = new Graphic(2834);
  const IMPACT_GRAPHIC = new Graphic(2363);

  class VoidwakerCombatMethod extends MeleeCombatMethod {
    start(character, target) {
      CombatSpecial.drain(character, DRAIN);
      character.performAnimation(SPECIAL_ANIMATION);
      character.performGraphic(SPECIAL_VFX);
      // Demonbane cast, then the thunder: private on an npc (rsprox 1698), heard around on a player
      // (rsprox 242/900253 tick 1287, 242/900257 tick 106).
      const onPlayer = target?.isPlayer?.() === true;
      for (const sound of [Sound.VOIDWAKER_SPECIAL_1, Sound.VOIDWAKER_SPECIAL_2]) {
        if (onPlayer) Sounds.playAreaSoundAt(character, sound);
        else Sounds.sendSound(character, sound);
      }
    }

    handleAfterHitEffects(hit) {
      if (hit.isAccurate()) {
        hit.getTarget().performGraphic(IMPACT_GRAPHIC);
      }
    }
  }

  api.registerCombatSpecial({
    id: "voidwaker",
    itemIds: [ItemIdentifiers.VOIDWAKER],
    drainAmount: DRAIN,
    strengthMultiplier: 1,
    accuracyMultiplier: 1,
    traits: {
      hitCount: 1,
      accuracyMultiplier: 1,
      damageMultiplier: 1,
      guaranteedHit: true,
      damageType: "magic",
      maximumHitSource: "physical_melee",
      minimumDamageMultiplier: 0.5,
      maximumDamageMultiplier: 1.5,
    },
    combatMethod: new VoidwakerCombatMethod(),
  });
};
