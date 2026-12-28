/** A player's own poison or venom, put aside with their belongings while a minigame plays (PvP Arena, Pete Kayer). */

/** Its damage and venom's last hit, or null when they have none. */
function afflictionOf(player) {
  const poison = player.getPoisonDamage();
  if (!(poison > 0)) return null;
  const venomed = player.isVenomed();
  return { poison, venomed, lastVenom: venomed ? player.getLastVenomDamage() : undefined };
}

/**
 * Whatever the fight left goes, and the player's own poison or venom comes back as it was, ticking again: its task
 * stopped once the fight start cleared it, and a new poisoning does not submit one while the player is poisoned.
 */
function restoreAffliction(core, player, affliction) {
  player.setPoisonDamage(affliction?.poison ?? 0);
  player.setVenomed(affliction?.venomed === true);
  if (affliction?.venomed) player.setLastVenomDamage(affliction.lastVenom);
  core.CombatPoisonEffect.resume(player);
}

module.exports = { afflictionOf, restoreAffliction };
