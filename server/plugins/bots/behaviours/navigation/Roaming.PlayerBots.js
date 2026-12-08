"use strict";

// Roaming: picks the next tile a wandering bot walks to, near its home or inside given bounds.
// The SDK's movement rules (PvP keep-out rows) apply to the tiles it picks.

require("../../scripts/pvp/MovementRules.PlayerBots");
const { isForbiddenTargetY, isRestricted, randomInRange } = require("../../../sdk/Movement.PlayerSdk");
const { isOutsideWildernessHotspots } = require("../../scripts/pvp/WildernessHotspotRegistry.PlayerBots");

function chooseNextTarget(player, state, botWalkRadius, options = {}) {
  if (!player || !state?.home) {
    return null;
  }

  const roamBounds = options?.bounds ?? null;
  const homeX = state.home.x;
  const homeY = state.home.y;
  const homeZ =
    Number.isFinite(roamBounds?.z) ? roamBounds.z : state.home.z ?? player.getLocation().getZ();
  const currentX = player.getLocation().getX();
  const currentY = player.getLocation().getY();
  const previousTarget = state.roaming?.target;
  const restricted = isRestricted(state);
  const acceptTarget = (target) =>
    (typeof options.acceptTarget !== "function" || options.acceptTarget(target) === true) &&
    (!restricted || !!state?.pvp?.hotspotId || isOutsideWildernessHotspots(target));
  const radiusSq = botWalkRadius * botWalkRadius;
  const maxAttempts = 24;

  if (roamBounds) {
    const minX = Math.floor(roamBounds.minX);
    const maxX = Math.floor(roamBounds.maxX);
    const minY = Math.floor(roamBounds.minY);
    const maxY = Math.floor(roamBounds.maxY);
    if (maxX >= minX && maxY >= minY) {
      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        const targetX = randomInRange(minX, maxX);
        const targetY = randomInRange(minY, maxY);
        if (isForbiddenTargetY(targetY, restricted)) {
          continue;
        }
        if (targetX === currentX && targetY === currentY) {
          continue;
        }
        if (
          previousTarget &&
          targetX === previousTarget.x &&
          targetY === previousTarget.y &&
          attempt < maxAttempts - 1
        ) {
          continue;
        }
        const candidate = { x: targetX, y: targetY, z: homeZ };
        if (acceptTarget && acceptTarget(candidate) !== true) {
          continue;
        }
        return candidate;
      }
    }
  }

  // Keep roaming local to each bot's home tile; ditch crossing remains organic
  // and is only triggered by path-blocked handling when a route is obstructed.
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const dx = randomInRange(-botWalkRadius, botWalkRadius);
    const dy = randomInRange(-botWalkRadius, botWalkRadius);
    if (dx * dx + dy * dy > radiusSq) {
      continue;
    }

    const targetX = homeX + dx;
    const targetY = homeY + dy;
    if (isForbiddenTargetY(targetY, restricted)) {
      continue;
    }
    if (targetX === currentX && targetY === currentY) {
      continue;
    }
    if (
      previousTarget &&
      targetX === previousTarget.x &&
      targetY === previousTarget.y &&
      attempt < maxAttempts - 1
    ) {
      continue;
    }
    const candidate = { x: targetX, y: targetY, z: homeZ };
    if (acceptTarget && acceptTarget(candidate) !== true) {
      continue;
    }
    return candidate;
  }

  const fallbackTargets = [
    [homeX + botWalkRadius, homeY],
    [homeX - botWalkRadius, homeY],
    [homeX, homeY + botWalkRadius],
    [homeX, homeY - botWalkRadius],
    [homeX, homeY],
  ];

  for (const [targetX, targetY] of fallbackTargets) {
    if (isForbiddenTargetY(targetY, restricted)) {
      continue;
    }
    if (targetX === currentX && targetY === currentY) {
      continue;
    }
    const candidate = { x: targetX, y: targetY, z: homeZ };
    if (acceptTarget && acceptTarget(candidate) !== true) {
      continue;
    }
    return candidate;
  }

  return null;
}


module.exports = { chooseNextTarget };
