// TODO: ported from xrsps-typescript; untested.
module.exports = function registerArmadylCrossbowSpecialAttack(api) {
  const { Animation, CombatFactory, CombatPosition, CombatSpecial, ItemIdentifiers, PendingHit, Projectile, RangedCombatMethod, RangedWeapon, Sound, Sounds } = api.core;

  const DRAIN = 50;
  const ARMADYL_EYE_ACCURACY_MULTIPLIER = 2;
  const ARMADYL_EYE_BOLT_CHANCE_MULTIPLIER = 2;
  const ANIMATION = new Animation(4230);
  // SpotanimID.ACB_SPECIALATTACK. Captured (recording 3277): start 41, end 75 at both 7 and
  // 8 tiles, angle 5, progress 11, heights 155 -> 146. The special is a flat 75, not the
  // normal crossbow's 46 + 5 a tile.
  const SPECIAL_PROJECTILE = 301;
  const SHOT = { delay: 41, speed: 75, startHeight: 38.75, endHeight: 36.5, angle: 5, progress: 11 };

  function landingTicks(character, target) {
    if (character.getLocation().getZ() === target.getLocation().getZ()) return 2;
    const distance = CombatPosition.projectileDistance(character, target);
    return Math.max(2, Projectile.ticksToLand(RangedCombatMethod.projectileEnd(SHOT, distance)));
  }

  class ArmadylCrossbowCombatMethod extends RangedCombatMethod {
    hits(character, target) {
      return [new PendingHit(character, target, this, landingTicks(character, target))];
    }

    canAttack(character, target) {
      const player = character.getAsPlayer();
      if (player.getCombat().getRangedWeapon() != RangedWeapon.ARMADYL_CROSSBOW) {
        return false;
      }
      if (!CombatFactory.checkAmmo(player, 1)) {
        return false;
      }
      return true;
    }

    start(character, target) {
      const player = character.getAsPlayer();
      CombatSpecial.drain(player, DRAIN);
      player.performAnimation(ANIMATION);
      Sounds.playAreaSoundAt(character, Sound.ARMADYL_CROSSBOW_SPECIAL, 1);
      const distance = CombatPosition.projectileDistance(character, target);
      const end = RangedCombatMethod.projectileEnd(SHOT, distance);
      Projectile.createProjectile(
        character,
        target,
        SPECIAL_PROJECTILE,
        SHOT.delay,
        end,
        SHOT.startHeight,
        SHOT.endHeight,
      ).withAngle(SHOT.angle).withProgress(SHOT.progress).sendProjectile();
      this.payWhenRolled(character, target, 1, landingTicks(character, target));
    }
  }

  api.registerCombatSpecial({
    id: "armadyl_crossbow",
    itemIds: [ItemIdentifiers.ARMADYL_CROSSBOW],
    drainAmount: DRAIN,
    strengthMultiplier: 1,
    accuracyMultiplier: ARMADYL_EYE_ACCURACY_MULTIPLIER,
    traits: {
      hitCount: 1,
      accuracyMultiplier: ARMADYL_EYE_ACCURACY_MULTIPLIER,
      enchantedBoltEffectChanceMultiplier: ARMADYL_EYE_BOLT_CHANCE_MULTIPLIER,
    },
    combatMethod: new ArmadylCrossbowCombatMethod(),
  });
};
