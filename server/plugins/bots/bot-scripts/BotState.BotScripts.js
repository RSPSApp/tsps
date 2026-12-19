// A bot's behaviour state: its mode (roaming, pvp ...) and each mode's own state, with the
// transitions between them. The game is reached through the player SDK only.
const { server } = require("./pvp/Game.BotScripts");
const { handleOf } = require("../../player-sdk/Handles.PlayerSdk");
const PvpEffects = require("./pvp/PvpEffects.BotScripts");

const DEFAULT_TRANSITION_PROFILE = Object.freeze({ resetTraversal: true });
const MODE_TRANSITION_PROFILE_OVERRIDES = Object.freeze({
  ROAMING: Object.freeze({ resetTraversal: false }),
});
function createRoamingBehaviorState() {
  return {
    target: null,
    targetPickedAt: 0,
    nextWalkAt: 0,
    endpointPauseUntil: 0,
  };
}

function clearRoamingBehaviorState(state) {
  if (!state?.roaming) {
    return;
  }
  state.roaming.target = null;
  state.roaming.targetPickedAt = 0;
  state.roaming.nextWalkAt = 0;
  state.roaming.endpointPauseUntil = 0;
}

function createPvpBehaviorState() {
  return {
    phase: "idle",
    targetUsername: null,
    targetPlayer: null,
    endsAt: 0,
    nextActionAt: 0,
    profileId: "standard",
    kitId: null,
    generatedPrimaryWeaponId: null,
    generatedPrimaryAmmoId: null,
    generatedSpecWeaponId: null,
    generatedSpecAmmoId: null,
    hotspotId: null,
    engagementStyle: "roaming",
    preferredCombatStyle: "melee",
    nextTargetReviewAt: 0,
    nextPrayerReviewAt: 0,
    protectItemTargetUsername: null,
    protectItemWanted: undefined,
    nextSpecReviewAt: 0,
    nextFreezeReviewAt: 0,
    retreat: null,
    lastFreezeAt: 0,
    lastTeleblockAt: 0,
    lastDamageTakenAt: 0,
    lastDamageDealtAt: 0,
    lastFoodAt: 0,
    f2pFoodPending: false,
    f2pFoodPendingHp: null,
    /** A one-tick bite is due to be followed by a second food next tick. */
    f2pComboPending: false,
    lastBrewAt: 0,
    lastComboEatAt: 0,
    lastVengeanceAt: 0,
    startCombatPotionsReady: false,
    startCombatPotionNames: [],
    lastSpecAt: 0,
    specSwitchbackAt: 0,
    lastOneTickAt: 0,
    lastPressureScriptAt: 0,
    lastStyleSwitchAt: 0,
    pressureAttackReviewed: false,
    lastCombatStep: null,
    movementReview: null,
    backstep: null,
    nextBackstepCycle: 0,
    escapeThreshold: 0.24,
    riskTolerance: 0.3,
    confidenceTier: 2,
    currentTargetScore: 0,
    targetLockUntil: 0,
    pjTargetUsername: null,
    pjExpiresAt: 0,
    pjVictimUsername: null,
    pjVictimExpiresAt: 0,
    replenishAfterKillPending: false,
    replenishPrayerId: null,
    replenishPrayerUntil: 0,
    appliedBoostProfileId: null,
    cachedEatAtHpRatioProfileId: null,
    cachedEatAtHpRatio: null,
    runtimeCombatSnapshot: null,
    cachedProtectionPrayerId: null,
    cachedOffensivePrayerId: null,
    cachedPrayerTargetCombatType: null,
    cachedPrayerPlayerCombatType: null,
    cachedPrayerTargetUsername: null,
    cachedActualPrayerTargetCombatType: null,
    cachedActualPrayerTargetWeaponId: null,
    cachedActualPrayerTargetWeaponInterface: null,
    cachedActualPrayerTargetCastSpellId: null,
    cachedActualPrayerTargetAutocastSpellId: null,
    cachedActualPrayerTargetSpecialActive: null,
    observedPrayerTargetCombatType: null,
    pendingPrayerTargetCombatType: null,
    pendingPrayerTargetCombatTypeAt: 0,
    nextOneTickCheckAt: 0,
    nextSwitchbackCheckAt: 0,
    nextPressureCheckAt: 0,
    nextVengeanceAttemptAt: 0,
  };
}

function clearPvpBehaviorState(state) {
  if (!state?.pvp) {
    return;
  }
  state.pvp.phase = "idle";
  state.pvp.targetUsername = null;
  state.pvp.targetPlayer = null;
  state.pvp.endsAt = 0;
  state.pvp.nextActionAt = 0;
  state.pvp.generatedPrimaryWeaponId = null;
  state.pvp.generatedPrimaryAmmoId = null;
  state.pvp.generatedSpecWeaponId = null;
  state.pvp.generatedSpecAmmoId = null;
  state.pvp.nextTargetReviewAt = 0;
  state.pvp.nextPrayerReviewAt = 0;
  state.pvp.protectItemTargetUsername = null;
  state.pvp.protectItemWanted = undefined;
  state.pvp.nextSpecReviewAt = 0;
  state.pvp.nextFreezeReviewAt = 0;
  state.pvp.retreat = null;
  state.pvp.lastFreezeAt = 0;
  state.pvp.lastTeleblockAt = 0;
  state.pvp.lastDamageTakenAt = 0;
  state.pvp.lastDamageDealtAt = 0;
  state.pvp.lastFoodAt = 0;
  state.pvp.f2pFoodPending = false;
  state.pvp.f2pFoodPendingHp = null;
  state.pvp.f2pComboPending = false;
  state.pvp.lastBrewAt = 0;
  state.pvp.lastComboEatAt = 0;
  state.pvp.lastVengeanceAt = 0;
  state.pvp.startCombatPotionsReady = false;
  state.pvp.startCombatPotionNames = [];
  state.pvp.lastSpecAt = 0;
  state.pvp.specSwitchbackAt = 0;
  state.pvp.lastOneTickAt = 0;
  state.pvp.lastPressureScriptAt = 0;
  state.pvp.lastStyleSwitchAt = 0;
  state.pvp.pressureAttackReviewed = false;
  state.pvp.lastCombatStep = null;
  state.pvp.movementReview = null;
  state.pvp.backstep = null;
  state.pvp.nextBackstepCycle = 0;
  state.pvp.currentTargetScore = 0;
  state.pvp.targetLockUntil = 0;
  state.pvp.pjTargetUsername = null;
  state.pvp.pjExpiresAt = 0;
  state.pvp.pjVictimUsername = null;
  state.pvp.pjVictimExpiresAt = 0;
  state.pvp.replenishAfterKillPending = false;
  state.pvp.replenishPrayerId = null;
  state.pvp.replenishPrayerUntil = 0;
  state.pvp.appliedBoostProfileId = null;
  state.pvp.cachedEatAtHpRatioProfileId = null;
  state.pvp.cachedEatAtHpRatio = null;
  state.pvp.runtimeCombatSnapshot = null;
  state.pvp.cachedProtectionPrayerId = null;
  state.pvp.cachedOffensivePrayerId = null;
  state.pvp.cachedPrayerTargetCombatType = null;
  state.pvp.cachedPrayerPlayerCombatType = null;
  state.pvp.cachedPrayerTargetUsername = null;
  state.pvp.cachedActualPrayerTargetCombatType = null;
  state.pvp.cachedActualPrayerTargetWeaponId = null;
  state.pvp.cachedActualPrayerTargetWeaponInterface = null;
  state.pvp.cachedActualPrayerTargetCastSpellId = null;
  state.pvp.cachedActualPrayerTargetAutocastSpellId = null;
  state.pvp.cachedActualPrayerTargetSpecialActive = null;
  state.pvp.observedPrayerTargetCombatType = null;
  state.pvp.pendingPrayerTargetCombatType = null;
  state.pvp.pendingPrayerTargetCombatTypeAt = 0;
  state.pvp.nextOneTickCheckAt = 0;
  state.pvp.nextSwitchbackCheckAt = 0;
  state.pvp.nextPressureCheckAt = 0;
  state.pvp.nextVengeanceAttemptAt = 0;
}

function createAutonomyState() {
  return {
    nextDecisionAt: 0,
    modeEndsAt: 0,
    pvpCooldownUntil: 0,
    allowedAutonomousModes: null,
    manualMode: null,
  };
}

/** Kept for the runtime's boot; the state reaches the game through the SDK now. */
function initPlayerBotStateCoreAccess() {}

function resetMovementState(player) {
  if (!player) {
    return;
  }
  const S = server();
  // A walk under way stops the way a player stops it: a click on its own tile (not mid a forced move, a ditch jump).
  if (!S.client.read.forceMoving(player) && S.client.read.moving(player)) PvpEffects.stand(player);
}

function clearFollowState(player, state) {
  if (player) {
    // Following or facing someone ends with a click on its own tile.
    if (server().client.read.target(player) || server().client.read.interacting(player)) PvpEffects.stand(player);
  }
  if (!state) {
    return;
  }
  state.followTargetUsername = null;
  state.followUntilMs = 0;
  state.nextFollowRepathAt = 0;
}

function clearAllBehaviorStates(state) {
  if (!state) {
    return;
  }
  clearRoamingBehaviorState(state);
  clearPvpBehaviorState(state);
}

function restoreSuppressedAutoRetaliate(player, state, nextMode) {
  if (player && state?.pvp?.retreat) {
    PvpEffects.setAutoRetaliate(player, state.pvp.retreat.autoRetaliate);
    state.pvp.retreat = null;
  }

}

function clearCombatState(player) {
  if (!player) {
    return;
  }
  // A fight ends the way a player ends one: it walks away (a click on its own tile).
  if (server().client.read.target(player)) PvpEffects.stand(player);
}

function listAllowedAutonomousModes(state) {
  const modes = state?.autonomy?.allowedAutonomousModes;
  if (!Array.isArray(modes)) {
    return null;
  }
  return modes.filter((mode) => typeof mode === "string" && mode.length > 0);
}

function isPvpOnlyBotState(state) {
  if (state?.pvp == null) {
    return false;
  }
  const allowedModes = listAllowedAutonomousModes(state);
  return Array.isArray(allowedModes) && allowedModes.length === 1 && allowedModes[0] === "pvp";
}

function applyModeTransitionSideEffects(player, state, mode, options = {}) {
  restoreSuppressedAutoRetaliate(player, state, mode);
  if (options.resetMovement !== false) {
    resetMovementState(player);
  }
  if (options.resetCombat !== false) {
    clearCombatState(player);
  }
  if (options.clearFollow !== false) {
    clearFollowState(player, state);
  }
}

function applyModeTransition(player, state, mode, options = {}) {
  if (!state) {
    return;
  }
  if (options.ownTurn === false) {
    // Another bot's turn decided this (it paired this bot into a fight): only the state is written
    // now, and this bot resets its own movement and combat on its own turn (one script = one
    // player's brain).
    queueOwnTurn(state, () => applyModeTransitionSideEffects(player, state, mode, options));
  } else {
    applyModeTransitionSideEffects(player, state, mode, options);
  }
  const resetTraversal = options.resetTraversal === true;
  state.mode = mode;
  clearAllBehaviorStates(state);
  if (resetTraversal) {
    state.awaitingDitchTransition = null;
  }
}

function resolveBehaviorModeValue(behaviorMode, modeKey) {
  if (!behaviorMode || typeof modeKey !== "string" || modeKey.length === 0) {
    return null;
  }
  const mode = behaviorMode[modeKey];
  return typeof mode === "string" && mode.length > 0 ? mode : null;
}

function isPlayerInCombat(player) {
  if (!player) {
    return false;
  }
  const S = server();
  if (S.client.read.healthRatio(player) <= 0 || S.client.read.dying(player)) {
    return false;
  }
  return !!(S.client.read.target(player) || S.client.read.attacker(player));
}

function transitionToMode(player, state, behaviorMode, modeKey, overrideOptions = null) {
  if (!state) {
    return false;
  }
  const mode = resolveBehaviorModeValue(behaviorMode, modeKey);
  if (!mode) {
    return false;
  }
  const profile =
    overrideOptions ??
    MODE_TRANSITION_PROFILE_OVERRIDES[modeKey] ??
    DEFAULT_TRANSITION_PROFILE;
  if (
    state.mode !== mode &&
    profile?.allowInCombatTransition !== true &&
    isPlayerInCombat(player)
  ) {
    return false;
  }
  applyModeTransition(player, state, mode, profile);
  return true;
}

function setModeRoaming(player, state, behaviorMode) {
  transitionToMode(player, state, behaviorMode, "ROAMING");
}

function setModePvp(
  player,
  state,
  targetPlayer,
  nowMs,
  durationMs,
  behaviorMode,
  options = {}
) {
  if (!player || !state || !targetPlayer || durationMs <= 0) {
    return false;
  }
  const targetUsername = server().client.read.name(targetPlayer);
  if (!targetUsername) {
    return false;
  }

  if (
    !transitionToMode(player, state, behaviorMode, "PVP", {
      allowInCombatTransition: options.allowInCombatTransition === true,
      ownTurn: options.ownTurn,
    })
  ) {
    return false;
  }
  if (!state.pvp) {
    state.pvp = createPvpBehaviorState();
  }

  state.pvp.phase = "seeking";
  state.pvp.targetUsername = targetUsername;
  state.pvp.targetPlayer = handleOf(targetPlayer);
  state.pvp.startCombatPotionsReady = false;
  state.pvp.startCombatPotionNames = [];
  state.pvp.endsAt = nowMs + durationMs;
  state.pvp.nextActionAt = nowMs;
  // The bot whose turn this is runs; a bot paired with it turns its run on itself, on its own
  // turn (options.ownTurn false: the engine answering for another bot only writes its state).
  if (options.ownTurn !== false && server().client.read.runEnergy(player) > 0) {
    PvpEffects.setRunning(player, true);
  }
  return true;
}

/**
 * Something a world event decided for this bot (a kill it saw): it does it on its own turn, as
 * its own player (one script = one player's brain). runOwnTurn runs what is queued.
 */
function queueOwnTurn(state, step) {
  if (!state) return;
  (state.ownTurn ??= []).push(step);
}

function runOwnTurn(state, nowMs) {
  const steps = state?.ownTurn;
  if (!steps?.length) return;
  state.ownTurn = [];
  for (const step of steps) step(nowMs);
}

function isTeleblocked(player) {
  return !!player && server().client.read.teleblocked(player);
}


function createInitialState(home, behaviorMode) {
  return {
    mode: behaviorMode.ROAMING,
    home,
    // Keep roaming internals in a dedicated child state; this prevents future
    // behavior modes (minigames, skilling, PvP) from coupling to roam fields.
    roaming: createRoamingBehaviorState(),
    pvp: createPvpBehaviorState(),
    autonomy: createAutonomyState(),
    followTargetUsername: null,
    followUntilMs: 0,
    nextFollowRepathAt: 0,
    deathResetApplied: false,
    awaitingDitchTransition: null,
    nextDitchAttemptAt: 0,
  };
}

module.exports = {
  queueOwnTurn,
  runOwnTurn,
  createPvpBehaviorState,
  initPlayerBotStateCoreAccess,
  clearAllBehaviorStates,
  clearCombatState,
  clearFollowState,
  createInitialState,
  isPvpOnlyBotState,
  resetMovementState,
  setModePvp,
  setModeRoaming,
  isTeleblocked,
};
