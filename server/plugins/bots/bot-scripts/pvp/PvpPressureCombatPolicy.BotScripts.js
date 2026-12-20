"use strict";

const PvpEffects = require("./PvpEffects.BotScripts");
const FreezeMemory = require("./FreezeMemory.BotScripts");

const { server, data, tileDistance } = require("./Game.BotScripts");
const {
  equipStyleGear,
  resolveOffensiveSpell,
  BOW_INTERFACES,
  CROSSBOW_INTERFACES,
  getAmmoId,
  getPvpCombatSnapshot,
  getWeaponId,
  invalidatePvpCombatSnapshot,
  isRangedInterface,
  resolveInventorySlotByItemId,
  isStaffInterface,
  resolveCurrentCombatType,
} = require("./PvpCombatRuntimeCache.BotScripts");

const PRESSURE_WINDOW_TICKS = 1;
const MELEE_DISTANCE_TILES = 1;
const PRESSURE_RETRY_COOLDOWN_MS = 450;
const PRESSURE_FAILURE_COOLDOWN_MS = 300;
const FREEZE_SPELLS = Object.freeze({
  veteran: "Snare",
  elite: "Entangle",
});

const STYLES = new Set(["melee", "ranged", "magic"]);

function isVeteranOrEliteProfile(profile) {
  return profile?.id === "veteran" || profile?.id === "elite";
}

// The bot has no established combat style until it picks one, so callers can
// pass null: anything but a style maps to -1 (no prayer) instead of throwing.
function protectingPrayerFor(combatType) {
  return STYLES.has(combatType) ? data().protectingPrayer(combatType) : -1;
}

function getDistance(player, target) {
  const playerLoc = player ? server().client.read.location(player) : null;
  const targetLoc = target ? server().client.read.location(target) : null;
  if (!playerLoc || !targetLoc || playerLoc.z !== targetLoc.z) {
    return 99;
  }
  return tileDistance(playerLoc, targetLoc);
}

function getTargetHpRatio(target) {
  const S = server();
  // The health bar over the target: its fraction of hitpoints left, the only thing a client sees of them.
  return target ? S.client.read.healthRatio(target) : 0;
}

function isAttackWindowOpen(player) {
  return !!player && server().client.queries.attackReadyIn(player, PRESSURE_WINDOW_TICKS);
}

function equipInventoryItem(player, slot, itemId) {
  if (!player || slot < 0 || itemId <= 0) {
    return false;
  }
  PvpEffects.equip(player, itemId, slot);
  return true;
}

function isLikelyMeleeThreat(target) {
  const targetWeapon = target ? server().client.read.weaponInterface(target) : null;
  if (!targetWeapon) {
    return false;
  }
  if (isStaffInterface(targetWeapon) || isRangedInterface(targetWeapon)) {
    return false;
  }
  return true;
}

function canUseMagicPressure(player) {
  return resolveOffensiveSpell(player) != null;
}

function shouldUseFreeze(player, profile, magicCandidate, pressureContext) {
  if (!magicCandidate || !isVeteranOrEliteProfile(profile)) {
    return false;
  }
  if (!server().client.queries.canCast(player, FREEZE_SPELLS[profile.id])) {
    return false;
  }
  if (!pressureContext?.targetLikelyMeleeThreat) {
    return false;
  }
  if (pressureContext?.targetFrozen || pressureContext?.targetFreezeImmune) {
    return false;
  }
  return Math.random() <= Number(profile?.nextHitFreezeChance ?? profile?.freezeUseChance ?? 0);
}

function buildPressureContext(player, target, state) {
  const S = server();
  const targetPrayers = target ? S.client.read.overheadPrayers(target) : [];
  let currentCombatType = null;
  const runtimeSnapshot = state?.pvp?.runtimeCombatSnapshot?.snapshot ?? null;
  if (runtimeSnapshot?.currentCombatType != null) {
    currentCombatType = runtimeSnapshot.currentCombatType;
  } else {
    currentCombatType = resolveCurrentCombatType(
      player,
      S.client.read.weaponInterface(player),
      getWeaponId(player)
    );
  }
  return {
    targetPrayers,
    targetHpRatio: getTargetHpRatio(target),
    distance: getDistance(player, target),
    preferredStyle: state?.pvp?.preferredCombatStyle,
    targetFrozen: !!target && S.client.read.frozen(target),
    targetFreezeImmune: !!target && FreezeMemory.freezeImmune(target),
    targetLikelyMeleeThreat: isLikelyMeleeThreat(target),
    magicPressureAvailable: canUseMagicPressure(player),
    currentCombatType,
  };
}

function isCurrentStyleAlreadyGoodEnough(pressureContext) {
  if (!pressureContext) {
    return false;
  }
  const currentCombatType = pressureContext.currentCombatType;
  if (!STYLES.has(currentCombatType)) {
    return false;
  }
  const targetPrayers = pressureContext.targetPrayers ?? [];
  if (targetPrayers[data().protectingPrayer(currentCombatType)] === true) {
    return false;
  }

  const distance = Number(pressureContext.distance ?? 99);
  if (currentCombatType === "melee") {
    return distance <= MELEE_DISTANCE_TILES;
  }
  if (currentCombatType === "ranged") {
    return distance > MELEE_DISTANCE_TILES;
  }
  if (currentCombatType === "magic") {
    if (
      pressureContext.targetLikelyMeleeThreat &&
      !pressureContext.targetFrozen &&
      !pressureContext.targetFreezeImmune
    ) {
      return false;
    }
    return true;
  }
  return false;
}

function scoreCandidate(candidate, state, profile, pressureContext) {
  if (!candidate) {
    return Number.NEGATIVE_INFINITY;
  }
  const targetPrayers = pressureContext?.targetPrayers ?? [];
  const targetHpRatio = Number(pressureContext?.targetHpRatio ?? 1);
  const distance = Number(pressureContext?.distance ?? 99);
  const preferredStyle = pressureContext?.preferredStyle ?? state?.pvp?.preferredCombatStyle;
  let score = candidate.current ? 0.45 : 0.2;

  if (candidate.combatType === "magic" && pressureContext?.magicPressureAvailable !== true) {
    return Number.NEGATIVE_INFINITY;
  }

  try {
    const protectingPrayer = data().protectingPrayer(candidate.combatType);
    if (targetPrayers[protectingPrayer] === true) {
      score -= 1.4;
    } else {
      score += 0.7;
    }
  } catch (_error) {
    score += 0.2;
  }

  if (
    (candidate.combatType === "magic" && preferredStyle === "hybrid") ||
    (candidate.combatType === "ranged" && preferredStyle === "range") ||
    (candidate.combatType === "melee" && preferredStyle === "melee")
  ) {
    score += 0.12;
  }

  if (candidate.combatType === "melee") {
    if (distance <= MELEE_DISTANCE_TILES) {
      score += 0.95;
    } else {
      score -= 1.1;
    }
    if (targetHpRatio <= Number(profile?.nextHitMeleeFinisherHpRatio ?? 0.45) &&
        targetPrayers[protectingPrayerFor("melee")] !== true) {
      score += 0.95;
    }
    if (pressureContext?.targetFrozen) {
      score += 0.2;
    }
  } else if (candidate.combatType === "ranged") {
    if (distance > MELEE_DISTANCE_TILES) {
      score += 0.65;
    }
    if (pressureContext?.targetFrozen) {
      score += 0.55;
    }
    if (!candidate.ammo && (BOW_INTERFACES.has(candidate.weaponInterface) || CROSSBOW_INTERFACES.has(candidate.weaponInterface))) {
      score -= 2;
    }
  } else if (candidate.combatType === "magic") {
    if (pressureContext?.targetLikelyMeleeThreat) {
      score += 0.45;
    }
    if (!pressureContext?.targetFrozen && !pressureContext?.targetFreezeImmune) {
      score += 0.25;
    }
  }

  return score;
}

function chooseBestCandidate(candidates, state, profile, pressureContext) {
  let bestCandidate = null;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const candidate of candidates.values()) {
    const score = scoreCandidate(candidate, state, profile, pressureContext);
    if (score > bestScore) {
      bestScore = score;
      bestCandidate = candidate;
    }
  }
  return bestCandidate;
}

function maybeEquipCandidate(player, candidate, state) {
  if (!candidate) {
    return false;
  }
  const weaponSlot = resolveInventorySlotByItemId(
    player,
    candidate.weaponId,
    state?.pvp?.runtimeCombatSnapshot?.snapshot ?? null,
    candidate.slot
  );
  if (weaponSlot >= 0 && getWeaponId(player) !== candidate.weaponId) {
    equipInventoryItem(player, weaponSlot, candidate.weaponId);
    invalidatePvpCombatSnapshot(state);
  }
  const ammoId = candidate.ammo?.ammoId ?? candidate.ammo?.itemId ?? -1;
  const ammoSlot = resolveInventorySlotByItemId(
    player,
    ammoId,
    state?.pvp?.runtimeCombatSnapshot?.snapshot ?? null,
    candidate.ammo?.slot ?? -1
  );
  if (
    candidate.ammo &&
    ammoSlot >= 0 &&
    getAmmoId(player) !== (candidate.ammo.ammoId ?? candidate.ammo.itemId)
  ) {
    equipInventoryItem(player, ammoSlot, candidate.ammo.ammoId ?? candidate.ammo.itemId);
    invalidatePvpCombatSnapshot(state);
  }
  if (getWeaponId(player) !== candidate.weaponId) return false;
  if (equipStyleGear(player, candidate.combatType)) invalidatePvpCombatSnapshot(state);
  return true;
}

function tryQueuedSpecialAttack(player, target) {
  if (!player || !target) {
    return false;
  }
  if (!server().client.read.specialActive(player)) {
    return false;
  }
  PvpEffects.attack(player, target);
  return true;
}

function executePressureStyle(player, target, candidate, state) {
  if (!player || !candidate) {
    return false;
  }
  if (!maybeEquipCandidate(player, candidate, state)) {
    return false;
  }
  if (candidate.combatType === "magic") {
    const spell = resolveOffensiveSpell(player);
    if (!spell) return false;
    if (isStaffInterface(server().client.read.weaponInterface(player))) {
      PvpEffects.autocast(player, spell);
    }
    PvpEffects.castOn(player, target, spell);
  } else {
    server().client.read.client(player).sendAutocastOff();
    PvpEffects.attack(player, target);
  }
  return true;
}

function schedulePressureCheck(state, nowMs, delayMs) {
  if (!state?.pvp) {
    return false;
  }
  state.pvp.nextPressureCheckAt = nowMs + Math.max(100, Math.floor(delayMs));
  return true;
}

function maybeRunPressureCombatScript(context) {
  const {
    player,
    state,
    target,
    nowMs,
    profile,
    scheduleCombatAction,
    scheduleFreezeReview,
  } = context ?? {};
  const pvp = state?.pvp;
  if (!player || !target || !pvp || !profile) {
    return { handled: false, forcedCombatType: null };
  }
  if (!isAttackWindowOpen(player)) {
    pvp.pressureAttackReviewed = false;
    return { handled: false, forcedCombatType: null };
  }
  // Hold the selected setup until this attack opportunity has passed. This also
  // prevents repeated rolls while chasing or waiting for a clear attack tile.
  if (pvp.pressureAttackReviewed || pvp.lastSpecAt === nowMs) {
    return { handled: true, forcedCombatType: null };
  }
  if (nowMs < Number(pvp.nextPressureCheckAt ?? 0)) {
    return { handled: false, forcedCombatType: null };
  }

  const queuedSpecialHandled = server().client.queries.measure(
    "bot.pvp.pressure_script.queued_special",
    () => tryQueuedSpecialAttack(player, target)
  );
  if (queuedSpecialHandled) {
    pvp.lastPressureScriptAt = nowMs;
    schedulePressureCheck(state, nowMs, PRESSURE_RETRY_COOLDOWN_MS);
    scheduleCombatAction?.(state, nowMs);
    const combatSnapshot = getPvpCombatSnapshot(player, state, nowMs);
    return {
      handled: true,
      forcedCombatType:
        combatSnapshot?.currentCombatType ??
        resolveCurrentCombatType(player, server().client.read.weaponInterface(player), getWeaponId(player)),
    };
  }

  const cooldownMs = Math.max(200, Number(profile?.nextHitScriptCooldownMs ?? 450));
  if (nowMs < Number(pvp.lastPressureScriptAt ?? 0) + cooldownMs) {
    return { handled: false, forcedCombatType: null };
  }
  pvp.pressureAttackReviewed = true;
  if (Math.random() > Number(profile?.nextHitScriptChance ?? 1)) {
    schedulePressureCheck(state, nowMs, PRESSURE_FAILURE_COOLDOWN_MS);
    return { handled: false, forcedCombatType: null };
  }

  const combatSnapshot = server().client.queries.measure("bot.pvp.pressure_script.snapshot", () =>
    getPvpCombatSnapshot(player, state, nowMs)
  );
  const candidates = new Map(combatSnapshot?.styleCandidatesByType);
  const pressureContext = server().client.queries.measure("bot.pvp.pressure_script.context", () =>
    buildPressureContext(player, target, state)
  );
  if (!pressureContext.magicPressureAvailable) candidates.delete("magic");
  if (candidates.size > 1) pressureContext.preferredStyle = "hybrid";
  const meleeFinisher =
    pressureContext.targetHpRatio <= Number(profile.nextHitMeleeFinisherHpRatio ?? 0.45) &&
    (pressureContext.distance <= MELEE_DISTANCE_TILES || !server().client.read.frozen(player)) &&
    pressureContext.targetPrayers[data().protectingPrayer("melee")] !== true
      ? candidates.get("melee")
      : null;
  if (
    !meleeFinisher &&
    candidates.size < 2 &&
    pressureContext.currentCombatType !== "magic" &&
    pressureContext.preferredStyle !== "hybrid" &&
    server().client.queries.measure("bot.pvp.pressure_script.fast_keep_style", () =>
      isCurrentStyleAlreadyGoodEnough(pressureContext)
    )
  ) {
    schedulePressureCheck(state, nowMs, PRESSURE_RETRY_COOLDOWN_MS);
    return {
      handled: false,
      forcedCombatType: pressureContext?.currentCombatType ?? null,
    };
  }
  const magicCandidate = candidates.get("magic") ?? null;
  const switchIntervalMs = ({ novice: 7200, standard: 4800, veteran: 3600, elite: 2400 })[profile.id] ?? 4800;
  const canSwitchStyle = nowMs >= Number(pvp.lastStyleSwitchAt ?? 0) + switchIntervalMs;
  const shouldFreeze = canSwitchStyle && server().client.queries.measure("bot.pvp.pressure_script.freeze_check", () =>
    shouldUseFreeze(player, profile, magicCandidate, pressureContext)
  );
  if (shouldFreeze) {
    if (
      server().client.queries.measure("bot.pvp.pressure_script.freeze_cast", () =>
        maybeEquipCandidate(player, magicCandidate, state)
      )
    ) {
      PvpEffects.castOn(player, target, FREEZE_SPELLS[profile.id]);
      pvp.lastStyleSwitchAt = nowMs;
      pvp.lastFreezeAt = nowMs;
      pvp.lastPressureScriptAt = nowMs;
      schedulePressureCheck(state, nowMs, PRESSURE_RETRY_COOLDOWN_MS);
      scheduleCombatAction?.(state, nowMs);
      scheduleFreezeReview?.(state, nowMs);
      return { handled: true, forcedCombatType: "magic" };
    }
  }

  let bestCandidate = server().client.queries.measure("bot.pvp.pressure_script.choose_candidate", () =>
    meleeFinisher ?? chooseBestCandidate(candidates, state, profile, pressureContext)
  );
  const currentCandidate = [...candidates.values()].find((candidate) => candidate.current);
  if (currentCandidate && bestCandidate && bestCandidate !== currentCandidate &&
      (!canSwitchStyle || (!meleeFinisher &&
        scoreCandidate(bestCandidate, state, profile, pressureContext) <
        scoreCandidate(currentCandidate, state, profile, pressureContext) + 0.6))) {
    bestCandidate = currentCandidate;
  }
  if (!bestCandidate) {
    schedulePressureCheck(state, nowMs, PRESSURE_FAILURE_COOLDOWN_MS);
    return { handled: false, forcedCombatType: null };
  }
  if (bestCandidate.combatType !== pressureContext.currentCombatType && !meleeFinisher) {
    const currentProtected = pressureContext.targetPrayers[
      protectingPrayerFor(pressureContext.currentCombatType)
    ] === true;
    const candidateProtected = pressureContext.targetPrayers[
      protectingPrayerFor(bestCandidate.combatType)
    ] === true;
    const switchChance = Math.min(0.995,
      Number(profile?.nextHitStyleSwitchChance ?? profile?.switchChance ?? 0.5) +
      (currentProtected && !candidateProtected ? 0.1 : 0));
    if (Math.random() > switchChance) {
      schedulePressureCheck(state, nowMs, PRESSURE_FAILURE_COOLDOWN_MS);
      return { handled: false, forcedCombatType: null };
    }
  }
  if (
    !server().client.queries.measure("bot.pvp.pressure_script.execute_style", () =>
      executePressureStyle(player, target, bestCandidate, state)
    )
  ) {
    schedulePressureCheck(state, nowMs, PRESSURE_FAILURE_COOLDOWN_MS);
    return { handled: false, forcedCombatType: null };
  }

  if (bestCandidate.combatType !== pressureContext.currentCombatType) pvp.lastStyleSwitchAt = nowMs;
  pvp.lastPressureScriptAt = nowMs;
  schedulePressureCheck(state, nowMs, PRESSURE_RETRY_COOLDOWN_MS);
  scheduleCombatAction?.(state, nowMs);
  return { handled: true, forcedCombatType: bestCandidate.combatType };
}

module.exports = {
  maybeRunPressureCombatScript,
};
