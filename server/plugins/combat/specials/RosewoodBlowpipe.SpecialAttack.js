/**
 * Rapid Burst (https://oldschool.runescape.wiki/w/Rosewood_blowpipe): two darts in rapid succession for
 * 25% special energy, at ordinary accuracy and damage (since 22 July 2026). Both darts are spent, each
 * with its own Ava's roll. Ours: like the dragon knife's special, it needs two darts loaded.
 */
module.exports = function registerRosewoodBlowpipeSpecialAttack(api) {
  const { Animation, CombatFactory, CombatPosition, CombatSpecial, Graphic, ItemIdentifiers, Projectile, RangedCombatMethod, Sound, Sounds, WeaponProfiles } = api.core;

  const DRAIN = 25;
  const DARTS = 2;
  const SPECIAL_ANIMATION = new Animation(13145);
  const SPECIAL_VFX = new Graphic(3486);
  /** Client cycles between the two darts: one tick, as their hits. */
  const DART_GAP = 30;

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
      const ammo = player.getCombat().getAmmunition();
      CombatSpecial.drain(player, DRAIN);
      player.performAnimation(SPECIAL_ANIMATION);
      player.performGraphic(SPECIAL_VFX);
      const shot = WeaponProfiles.ranged(player).projectiles[0];
      const end = RangedCombatMethod.projectileEnd(shot, CombatPosition.edgeDistance(player, target));
      for (let dart = 0; dart < DARTS; dart++) {
        const wait = dart * DART_GAP;
        Projectile.createProjectile(player, target, ammo.getProjectileId(), shot.delay + wait, end + wait, shot.startHeight, shot.endHeight)
          .sendProjectile();
      }
      Sounds.sendSound(player, Sound.THROW_DART);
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
