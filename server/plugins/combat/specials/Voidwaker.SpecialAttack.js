// TODO: ported from xrsps-typescript; untested.
function buildSpecial(api) {
  const { Animation, CombatSpecial, CombatType, Graphic, ItemIdentifiers, MeleeCombatMethod, Sound, Sounds } = api.core;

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

    /**
     * Wiki (revision 15434118): it "will provide 2 Magic experience per damage dealt". Live: 17 of them in rsprox 1637,
     * 1694, 1698, 1702 and 1703 (all revision 226, normal world 367) pay that, 1.33 Hitpoints and no melee skill, as
     * 50 Magic and 34 Hitpoints for 25 damage at 1698 tick 878.
     */
    experienceType() {
      return CombatType.MAGIC;
    }

    handleAfterHitEffects(hit) {
      if (hit.isAccurate()) {
        hit.getTarget().performGraphic(IMPACT_GRAPHIC);
      }
    }
  }

  return {
    id: "voidwaker",
    // Deadman: the Armageddon weapon scroll's cosmetic form.
    itemIds: [ItemIdentifiers.VOIDWAKER, ItemIdentifiers.VOIDWAKER_DEADMAN_],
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
  };
}

module.exports = function registerVoidwakerSpecialAttack(api) {
  api.registerCombatSpecial(buildSpecial(api));
};
