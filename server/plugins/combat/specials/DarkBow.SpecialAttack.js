let core;

const DESCENT_OF_DRAGONS = { multiplier: 1.5, minimum: 8, cap: 48 };
const DESCENT_OF_DARKNESS = { multiplier: 1.3, minimum: 5, cap: Infinity };
const HIT_COUNT = 2;
const DRAIN = 55;
const SPECIAL_ID = "dark_bow";
const DRAGON_PROJECTILE = 1099;
const SHADOW_PROJECTILE = 1101;
const BROAD_SHADOW_PROJECTILE = 1102;
const DRAGON_IMPACT = 1100;
const SHADOW_IMPACT = 1103;
const GRAPHIC_HEIGHT = 96;
const SHOT_ANIMATION = 426;

/**
 * Raw2510: other listeners hear doublefire at the victim, not the private launch on the archer. A normal shot with only
 * one arrow is a single arrow, darkbow_fire (Wiki sound list; rsprox 229/02760.txt:12022), not doublefire.
 */
function playTargetDoublefire({ attacker, target, method }) {
  const { CombatType, RangedCombatMethod, RangedWeapon, Sound, Sounds } = core;
  if (!attacker?.isPlayer() || method?.type() !== CombatType.RANGED
    || attacker.getCombat().getRangedWeapon() !== RangedWeapon.DARK_BOW) return;
  const special = attacker.isSpecialActivated?.() && attacker.getCombatSpecial?.()?.getId?.() === SPECIAL_ID;
  const single = !special && RangedCombatMethod.arrowsPerShot(attacker) < 2;
  const at = target.getLocation();
  Sounds.playAreaSound({ soundId: (single ? Sound.DARK_BOW_FIRE : Sound.DARK_BOW_DOUBLEFIRE).getId(),
    x: at.getX(), y: at.getY(), level: at.getZ(), radius: 10, source: target, exclude: attacker });
}

function isDragonArrow(core, ammo) {
  const { Ammunition } = core;
  return [Ammunition.DRAGON_ARROW, Ammunition.SEEKING_DRAGON_ARROW].includes(ammo);
}

function descentOf(player) {
  const { Equipment, ItemIdentifiers } = core;
  const descent = isDragonArrow(core, player.getCombat().getAmmunition()) ? DESCENT_OF_DRAGONS : DESCENT_OF_DARKNESS;
  const bountyHunter = core.CombatSpecial.weaponIdFor(player) === ItemIdentifiers.DARK_BOW_BH_;
  return { ...descent, minimum: descent.minimum + (bountyHunter ? 2 : 0), bountyHunter };
}

function rollDescent({ attacker, target, damage, accurate }) {
  const { CombatFactory, CombatType, DamageFormulas, PluginManager } = core;
  if (!attacker.isPlayer() || !attacker.isSpecialActivated() || attacker.getCombatSpecial()?.getId() !== SPECIAL_ID) {
    return;
  }
  const { multiplier, minimum, cap, bountyHunter } = descentOf(attacker);
  const boosted = Math.floor(PluginManager.modifyRangedMaxHit(attacker, target, DamageFormulas.sourceMaxHit(attacker, CombatType.RANGED)) * multiplier);
  const maximum = accurate ? Math.max(minimum, boosted) : minimum;
  const bounds = { minimumMultiplier: 0, maximumMultiplier: 0, minimumBonus: bountyHunter ? minimum : 0, maximumBonus: maximum };
  damage.setDamage(Math.max(minimum, Math.min(cap, CombatFactory.getHitDamage(attacker, target, CombatType.RANGED, false, bounds).getDamage())));
}

/**
 * What everybody sees of a Descent: the two arrows on the bow, both in flight with their dragons or shadows, and the
 * impact. An NPC can show it too, also in a world whose settings switch the special attacks off, so `core` is passed in.
 * Returns the client cycles after which each arrow lands.
 */
function showDescent(core, archer, target, ammo) {
  const { Ammunition, Animation, CombatPosition, Graphic, Projectile } = core;
  archer.performAnimation(new Animation(SHOT_ANIMATION));
  const launch = ammo.getDoubleStartGraphic();
  if (launch) archer.performGraphicInSlot(1, new Graphic(launch.getId(), 0, GRAPHIC_HEIGHT));
  const dragon = isDragonArrow(core, ammo);
  const projectileId = dragon ? DRAGON_PROJECTILE : ammo === Ammunition.BROAD_ARROW ? BROAD_SHADOW_PROJECTILE : SHADOW_PROJECTILE;
  const distance = CombatPosition.projectileDistance(archer, target);
  // RSProx 273/2510: the visible arrow travels inside each special effect.
  const flights = [
    { end: 46 + (target.isNpc() ? 5 : 6) * distance, angle: 5 },
    { end: 55 + 10 * distance, angle: 25 },
  ];
  for (const { end, angle } of flights) {
    for (const id of [projectileId, ammo.getProjectileId()]) {
      Projectile.createProjectile(archer, target, id, 41, end, 40, 36)
        .withAngle(angle).withProgress(11).sendProjectile();
    }
  }
  target.performGraphic(new Graphic(dragon ? DRAGON_IMPACT : SHADOW_IMPACT, flights[1].end, GRAPHIC_HEIGHT));
  return flights.map(({ end }) => end);
}

function buildDarkBowSpecialAttack(core) {
  const { CombatFactory, CombatPosition, CombatSpecial, ItemIdentifiers, PendingHit, Projectile, RangedCombatMethod, RangedWeapon, Sound, Sounds, WeaponProfiles } = core;

  function landingTicks(character, target) {
    const distance = CombatPosition.projectileDistance(character, target);
    const delays = WeaponProfiles.hitDelays(character.getAsPlayer(), distance);
    if (character.getLocation().getZ() === target.getLocation().getZ()) return delays;
    const arrivals = [
      Projectile.ticksToLand(46 + (target.isNpc() ? 5 : 6) * distance),
      Projectile.ticksToLand(55 + 10 * distance),
    ];
    return delays.map((delay, index) => Math.max(delay, arrivals[index] ?? delay));
  }

  class DarkBowCombatMethod extends RangedCombatMethod {
    hits(character, target) {
      return landingTicks(character, target).map((delay) => new PendingHit(character, target, this, { delay, hitAmount: 1 }));
    }

    canAttack(character, target) {
      let player = character.getAsPlayer();
      if (player.getCombat().getRangedWeapon() != RangedWeapon.DARK_BOW) {
        return false;
      }
      if (!CombatFactory.checkAmmo(player, HIT_COUNT)) {
        return false;
      }
      return true;
    }

    start(character, target) {
      const player = character.getAsPlayer();
      CombatSpecial.drain(player, DRAIN);
      const ammo = player.getCombat().getAmmunition();
      // Descent of Dragons / Descent of Darkness (rsprox 273: 3731 then 3733 for dragon arrows).
      Sounds.sendSound(character, Sound.DARK_BOW_DOUBLEFIRE);
      Sounds.sendSound(character, isDragonArrow(core, ammo) ? Sound.DARK_BOW_DRAGON_SPECIAL : Sound.DARK_BOW_SHADOW_SPECIAL);
      for (const end of showDescent(core, player, target, ammo)) {
        // Raw273 confirms dragon timing; the Wiki sound table assigns 3737 to both special impacts.
        Sounds.playAreaSoundAt(target, new Sound(Sound.DARK_BOW_IMPACT.getId(), 1, end, 0), 10);
      }
      this.payWhenRolled(character, target, HIT_COUNT, Math.max(...landingTicks(character, target)));
    }

    attackSpeed(character) {
      return super.attackSpeed(character) + 1;
    }
  }


  return {
    id: SPECIAL_ID,
    itemIds: [
      ItemIdentifiers.DARK_BOW,
      ItemIdentifiers.DARK_BOW_3,
      ItemIdentifiers.DARK_BOW_4,
      ItemIdentifiers.DARK_BOW_5,
      ItemIdentifiers.DARK_BOW_6,
      ItemIdentifiers.DARK_BOW_7,
      ItemIdentifiers.DARK_BOW_BH_,
      ItemIdentifiers.CORRUPTED_DARK_BOW,
      ItemIdentifiers.DARK_BOW_DEADMAN_,
    ],
    drainAmount: DRAIN,
    strengthMultiplier: DESCENT_OF_DARKNESS.multiplier,
    accuracyMultiplier: 1,
    traits: {
      hitCount: 1,
      accuracyMultiplier: 1,
      rollAttackType: "ranged",
      damageType: "ranged",
    },
    combatMethod: new DarkBowCombatMethod(),
    metadata: { finisherDamageMultiplier: 2 },
  };
}

module.exports = function registerDarkBowSpecialAttack(api) {
  core = api.core;
  api.onCombatHitDamage(rollDescent);
  api.onCustomEvent("combat:attack-started", playTargetDoublefire);
  api.registerCombatSpecial(buildDarkBowSpecialAttack(core));
};
module.exports.showDescent = showDescent;
