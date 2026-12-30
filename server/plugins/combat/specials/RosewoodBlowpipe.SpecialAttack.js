/**
 * Rapid Burst (https://oldschool.runescape.wiki/w/Rosewood_blowpipe): two darts in rapid succession for
 * 25% special energy, at ordinary accuracy and damage (since 22 July 2026). Both darts are spent, each
 * with its own Ava's roll. Ours: like the dragon knife's special, it needs two darts loaded.
 * rsprox 235/3858 (ticks 145, 233, 271, 288 and 336): sequence 13145, projectile 3486 starting at 32 and at 47
 * (angle 15 and progress 105, the ordinary dart's), and the dart's sound with a delay of 0 and of 15.
 */
module.exports = function registerRosewoodBlowpipeSpecialAttack(api) {
  const { Animation, CombatFactory, CombatPosition, CombatSpecial, ItemIdentifiers, Projectile, RangedCombatMethod, Sound, Sounds, WeaponProfiles } = api.core;

  const DRAIN = 25;
  const DARTS = 2;
  const SPECIAL_ANIMATION = new Animation(13145);
  /** Both darts fly as this one, whatever is loaded. */
  const SPECIAL_PROJECTILE = 3486;
  /** Client cycles between the two darts. */
  const DART_GAP = 15;
  const DART_SOUND = Sound.THROW_DART;

  class RosewoodBlowpipeCombatMethod extends RangedCombatMethod {
    canAttack(character) {
      return character.isPlayer() && CombatFactory.checkAmmo(character.getAsPlayer(), DARTS);
    }

    // The ordinary attack's speed: 3 ticks, 4 against players, one less on Rapid.
    attackSpeed(character) {
      const base = character.getCombat().getTarget()?.isPlayer?.() ? 4 : 3;
      return character.getFightType()?.isRapid?.() ? base - 1 : base;
    }

    start(character, target) {
      const player = character.getAsPlayer();
      CombatSpecial.drain(player, DRAIN);
      player.performAnimation(SPECIAL_ANIMATION);
      const shot = WeaponProfiles.ranged(player).projectiles[0];
      const end = RangedCombatMethod.projectileEnd(shot, CombatPosition.edgeDistance(player, target));
      for (let dart = 0; dart < DARTS; dart++) {
        const wait = dart * DART_GAP;
        Projectile.createProjectile(player, target, SPECIAL_PROJECTILE, shot.delay + wait, end + wait, shot.startHeight, shot.endHeight)
          .withAngle(shot.angle).withProgress(shot.progress).sendProjectile();
        Sounds.sendSound(player, new Sound(DART_SOUND.getId(), DART_SOUND.getVolume(), wait, DART_SOUND.getLoopType()));
      }
    }

    // Spent once both hits are rolled, so they roll with the darts they fired.
    finished(character, target) {
      super.finished(character, target);
      CombatFactory.decrementAmmo(character.getAsPlayer(), target.getLocation(), DARTS);
    }
  }

  api.registerCombatSpecial({
    id: "rosewood_blowpipe",
    itemIds: [ItemIdentifiers.ROSEWOOD_BLOWPIPE],
    drainAmount: DRAIN,
    strengthMultiplier: 1,
    accuracyMultiplier: 1,
    traits: {
      hitCount: DARTS,
      rollAttackType: "ranged",
      damageType: "ranged",
      hitDelayTicks: [0, 1],
    },
    combatMethod: new RosewoodBlowpipeCombatMethod(),
  });
};
