const SPECIAL_ANIMATION = 7521;
const SPECIAL_VFX = 1317;
const IMPACT_GRAPHIC = 1318;

function showSwing({ Animation, Graphic, GraphicHeight }, thrower) {
  thrower.performAnimation(new Animation(SPECIAL_ANIMATION));
  // In the launch graphic's slot, whose place it takes. Ours: no recording read shows this one's slot.
  thrower.performGraphicInSlot(1, new Graphic(SPECIAL_VFX, 0, GraphicHeight.HIGH));
}

function showImpact({ Graphic }, target) {
  target.performGraphic(new Graphic(IMPACT_GRAPHIC));
}

/** The swing and the axe in flight for an NPC, who wields no weapon that RangedCombatMethod could throw. */
function showThrow(core, npc, target) {
  const { Ammunition, CombatPosition, ItemIdentifiers, Projectile, RangedCombatMethod, WeaponInterfaces, WeaponProfiles } = core;
  const [flight] = WeaponProfiles.forItem(ItemIdentifiers.DRAGON_THROWNAXE, WeaponInterfaces.THROWNAXE).projectiles;
  const end = RangedCombatMethod.projectileEnd(flight, CombatPosition.edgeDistance(npc, target));
  Projectile.createProjectile(npc, target, Ammunition.DRAGON_THROWNAXE.getProjectileId(), flight.delay, end, flight.startHeight, flight.endHeight).sendProjectile();
  showSwing(core, npc);
}

// TODO: ported from xrsps-typescript; untested.
function buildDragonThrownaxeSpecialAttack(core) {
  const { CombatSpecial, ItemIdentifiers, RangedCombatMethod, Sound, Sounds } = core;

  const DRAIN = 25;
  const CHAINSHOT = new Sound(2528, 1, 0, 0);

  class DragonThrownaxeCombatMethod extends RangedCombatMethod {
    start(character, target) {
      CombatSpecial.drain(character, DRAIN);
      super.start(character, target);
      showSwing(core, character);
    }

    /** Against a player everybody near hears it (rsprox.com 387b0757f46c45e29ae209dbb689dc90@3433). */
    playFireSound(character, target) {
      Sounds.playSwingSound(character, target, CHAINSHOT);
    }

    handleAfterHitEffects(hit) {
      if (hit.isAccurate()) {
        showImpact(core, hit.getTarget());
      }
    }
  }

  return {
    id: "dragon_thrownaxe",
    itemIds: [ItemIdentifiers.DRAGON_THROWNAXE],
    drainAmount: DRAIN,
    strengthMultiplier: 1,
    accuracyMultiplier: 1,
    traits: {
      hitCount: 1,
      accuracyMultiplier: 1.25,
      rollAttackType: "ranged",
      damageType: "ranged",
      bypassAttackDelay: true,
    },
    combatMethod: new DragonThrownaxeCombatMethod(),
  };
}

module.exports = function registerDragonThrownaxeSpecialAttack(api) {
  api.registerCombatSpecial(buildDragonThrownaxeSpecialAttack(api.core));
};
module.exports.showThrow = showThrow;
module.exports.showImpact = showImpact;
