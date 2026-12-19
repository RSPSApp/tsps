// The PvP keep-out rules for bot movement (MovementRules) apply wherever the engine runs.
require("./MovementRules.BotScripts");
const Briefing = require("../Briefing.BotScripts");
const PvpEffects = require("./PvpEffects.BotScripts");
const { server, data, randomInRange, tileDistance } = require("./Game.BotScripts");
const { PvpCombatExecutionNode } = require("./PvpCombatExecutionNode.BotScripts");
const { PvpDefensiveActionNode } = require("./PvpDefensiveActionNode.BotScripts");
const { PvpFreezeAndKiteNode } = require("./PvpFreezeAndKiteNode.BotScripts");
const { PvpJumpKilledTargetNode } = require("./PvpJumpKilledTargetNode.BotScripts");
const { PvpVengeanceNode } = require("./PvpVengeanceNode.BotScripts");
const { ReplenishAfterKillNode } = require("./ReplenishAfterKillNode.BotScripts");
const { PvpValidateEngagementNode } = require("./PvpValidateEngagementNode.BotScripts");
const {
  applyGeneratedPvpLoadout,
  recordKit,
  needsLoadoutRestore,
} = require("./PvpLoadoutPolicy.BotScripts");
const { pickPvpOpponent } = require("./PvpTargetSelectionPolicy.BotScripts");
const {
  scheduleCombatAction,
  scheduleFreezeReview,
  scheduleSpecReview,
  scheduleReviewTimers,
} = require("./PvpTimingPolicy.BotScripts");
const {
  maybeSwitchBackToPrimaryWeapon,
  maybeUseSpecialAttack,
} = require("./PvpSpecialAttackPolicy.BotScripts");
const {
  maybeRunPressureCombatScript,
} = require("./PvpPressureCombatPolicy.BotScripts");
const {
  clearCombatState,
  clearFollowState,
  isPvpOnlyBotState,
  resetMovementState,
  setModePvp,
  setModeRoaming,
} = require("../BotState.BotScripts");
const { resolveBotNodeContext } = require("./NodeContext.BotScripts");
const { EatFoodActionNode } = require("./EatFoodActionNode.BotScripts");
const {
  getPvpProfile,
  getWildernessHotspot,
} = require("./PvpAssignment.BotScripts");
const {
  INDEX_TTL_MS,
  buildPvpSeekIndex,
  nearby,
  activeTargetCount,
  hotspotFightCount,
  trackEngagement,
} = require("./PvpSeekIndex.BotScripts");

const PVP_DURATION_DEFAULT_MIN_MS = 18000;
const PVP_DURATION_DEFAULT_MAX_MS = 50000;
const POST_PVP_DECISION_MIN_MS = 3500;
const POST_PVP_DECISION_MAX_MS = 9000;
const POST_PVP_COOLDOWN_MIN_MS = 35000;
const POST_PVP_COOLDOWN_MAX_MS = 110000;
const SEEK_RETRY_MIN_MS = 1200;
const SEEK_RETRY_MAX_MS = 3500;
// A hotspot bot that is not fighting decides again about this often whether to start one; the
// chance each time is set so it starts its hotspot's fightsPerHour on average.
const HOTSPOT_DECISION_MS = 15000;
// How far a hotspot bot wanders from where it stands, within its hotspot.
const HOTSPOT_ROAM_RADIUS = 4;
const HOTSPOT_DECISION_JITTER_MS = 2600;
const HOTSPOT_DYNAMIC_DECISION_JITTER_MS = 4200;
const SEEKING_RESET_STAGGER_MIN_MS = 250;
const SEEKING_RESET_STAGGER_MAX_MS = 1800;
const HIGH_WILDNESS_AGGRESSION_LEVEL = 48;
const DEEP_WILD_FENCE_Y = 3904;
const DITCH_NON_WILD_STRIP_MIN_X = 2940;
const DITCH_NON_WILD_STRIP_MAX_X = 3392;
const DITCH_NON_WILD_STRIP_MIN_Y = 3523;
const DITCH_NON_WILD_STRIP_MAX_Y = 3524;
const DITCH_WILDERNESS_RETURN_Y = 3525;
const REAL_PLAYER_OPPONENT_VALIDATION_POOL_SIZE = 4;
const MULTI_REAL_PLAYER_ATTACKER_CAP = 2;

const PVP_PHASE = Object.freeze({
  IDLE: "idle",
  SEEKING: "seeking",
  COMBAT: "combat",
  DEAD: "dead",
});
// The prayers a PvP bot turns on itself (sdk.data.prayers names), turned off when it stops.
const MANAGED_PVP_PRAYERS = Object.freeze([
  "PROTECT_ITEM",
  "SMITE",
  "PROTECT_FROM_MAGIC",
  "PROTECT_FROM_MISSILES",
  "PROTECT_FROM_MELEE",
  "PIETY",
  "CHIVALRY",
  "ULTIMATE_STRENGTH",
  "RIGOUR",
  "EAGLE_EYE",
  "HAWK_EYE",
  "SHARP_EYE",
  "AUGURY",
  "MYSTIC_MIGHT",
  "MYSTIC_LORE",
  "MYSTIC_WILL",
]);

function hashUsername(value) {
  const text = typeof value === "string" ? value : "";
  let hash = 0;
  for (let index = 0; index < text.length; index += 1) {
    hash = (hash * 31 + text.charCodeAt(index)) | 0;
  }
  return Math.abs(hash);
}

function resolveHotspotCycleJitterMs(username, nowMs, spreadMs) {
  const safeSpreadMs = Math.max(1, Math.floor(spreadMs));
  const cycleSeed = Math.floor(Math.max(0, Number(nowMs) || 0) / 7000);
  return hashUsername(`${username}:${cycleSeed}`) % safeSpreadMs;
}

function isInDitchNonWildStrip(player) {
  const location = player ? server().client.read.location(player) : null;
  const x = location?.x;
  const y = location?.y;
  const z = location?.z;
  return (
    Number.isFinite(x) &&
    Number.isFinite(y) &&
    z === 0 &&
    x >= DITCH_NON_WILD_STRIP_MIN_X &&
    x <= DITCH_NON_WILD_STRIP_MAX_X &&
    y >= DITCH_NON_WILD_STRIP_MIN_Y &&
    y <= DITCH_NON_WILD_STRIP_MAX_Y
  );
}

function chooseWalkableWildernessReturnTile(player, state) {
  const S = server();
  const location = player ? S.client.read.location(player) : null;
  if (!location) {
    return null;
  }
  const z = location.z;
  if (z !== 0) {
    return null;
  }
  const roamBounds = state?.roaming?.roamBounds ?? null;
  if (
    roamBounds &&
    Number.isFinite(roamBounds.minX) &&
    Number.isFinite(roamBounds.maxX) &&
    Number.isFinite(roamBounds.minY) &&
    Number.isFinite(roamBounds.maxY)
  ) {
    const minX = Math.floor(roamBounds.minX);
    const maxX = Math.floor(roamBounds.maxX);
    const minY = Math.max(DITCH_WILDERNESS_RETURN_Y, Math.floor(roamBounds.minY));
    const maxY = Math.floor(roamBounds.maxY);
    if (maxX >= minX && maxY >= minY) {
      for (let attempt = 0; attempt < 64; attempt += 1) {
        const tile = { x: randomInRange(minX, maxX), y: randomInRange(minY, maxY), z };
        if (!S.client.queries.wildernessTile(tile)) {
          continue;
        }
        if (S.client.queries.tileBlocked(player, tile)) {
          continue;
        }
        return { x: tile.x, y: tile.y };
      }
    }
  }

  const baseX = location.x;
  if (!Number.isFinite(baseX)) {
    return null;
  }
  for (let dy = 0; dy <= 2; dy += 1) {
    const y = DITCH_WILDERNESS_RETURN_Y + dy;
    for (let dx = 0; dx <= 4; dx += 1) {
      const candidates = dx === 0 ? [baseX] : [baseX - dx, baseX + dx];
      for (const x of candidates) {
        const tile = { x, y, z };
        if (!S.client.queries.wildernessTile(tile)) {
          continue;
        }
        if (S.client.queries.tileBlocked(player, tile)) {
          continue;
        }
        return { x, y };
      }
    }
  }
  return null;
}

class PvpController {
  // `api` is the bots runtime's; the controller and its nodes reach the game through sdk.
  constructor(botStatesByName, api, options) {
    this.botStatesByName = botStatesByName;
    this.behaviorMode = options.behaviorMode;
    this.entrySource = null;
    this.seekIndex = null;
    this.seekIndexBuiltAt = 0;
    // Support nodes run before every brain action through tickSupport.
    this.eatFoodActionNode = new EatFoodActionNode(botStatesByName, api, {
      lowHpRatio: options.botEatLowHpRatio,
    });
    this.validateEngagementNode = new PvpValidateEngagementNode({
      behaviorMode: this.behaviorMode,
      setPhase: (state, phase) => this.setPhase(state, phase),
      stopPvp: (player, state, nowMs, reason) =>
        this.stopPvp(player, state, nowMs, reason),
      isPvpOnly: (state) => this.isPvpOnly(state),
      resetSeekingState: (player, state, nowMs, reason) =>
        this.resetSeekingState(player, state, nowMs, reason),
      resolveTargetPlayer: (state) => this.resolveTargetPlayer(state),
      isValidTarget: (player, target) => this.isValidTarget(player, target),
      isActivelyEngagedWithTarget: (player, target) =>
        this.isActivelyEngagedWithTarget(player, target),
      randomInRange,
      pvpPhase: PVP_PHASE,
    });
    this.defensiveActionNode = new PvpDefensiveActionNode({
      setPhase: (state, phase) => this.setPhase(state, phase),
      stopPvp: (player, state, nowMs, reason) =>
        this.stopPvp(player, state, nowMs, reason),
      getProfile: (state) => this.getProfile(state),
      pvpPhase: PVP_PHASE,
    });
    this.freezeAndKiteNode = new PvpFreezeAndKiteNode({
      setPhase: (state, phase) => this.setPhase(state, phase),
      getProfile: (state) => this.getProfile(state),
      scheduleCombatAction,
      scheduleFreezeReview,
      pvpPhase: PVP_PHASE,
    });
    this.vengeanceNode = new PvpVengeanceNode({
      setPhase: (state, phase) => this.setPhase(state, phase),
      scheduleCombatAction,
      getProfile: (state) => this.getProfile(state),
      pvpPhase: PVP_PHASE,
    });
    this.jumpKilledTargetNode = new PvpJumpKilledTargetNode({
      setPhase: (state, phase) => this.setPhase(state, phase),
      resolveTargetPlayer: (state) => this.resolveTargetPlayer(state),
      isValidTarget: (player, target) => this.isValidTarget(player, target),
      setModePvp,
      scheduleCombatAction,
      scheduleReviewTimers,
      applyGeneratedPvpLoadout: (player, state) => applyGeneratedPvpLoadout(player, state),
      randomInRange,
      pvpPhase: PVP_PHASE,
      behaviorMode: this.behaviorMode,
    });
    this.replenishAfterKillNode = new ReplenishAfterKillNode(botStatesByName, api);
    this.combatExecutionNode = new PvpCombatExecutionNode({
      setPhase: (state, phase) => this.setPhase(state, phase),
      maybeSwitchBackToPrimaryWeapon,
      maybeUseSpecialAttack,
      maybeRunPressureCombatScript,
      scheduleCombatAction,
      scheduleFreezeReview,
      scheduleSpecReview,
      scheduleReviewTimers,
      getProfile: (state) => this.getProfile(state),
      pvpPhase: PVP_PHASE,
    });
  }

  setPhase(state, phase) {
    if (!state?.pvp) {
      return;
    }
    state.pvp.phase = phase;
  }

  getProfile(state) {
    return getPvpProfile(state?.pvp?.profileId);
  }

  isPvpOnly(state) {
    return isPvpOnlyBotState(state);
  }

  getHotspotDecisionJitterMs(player) {
    const username = (player ? server().client.read.name(player) : null) ?? "";
    return hashUsername(username) % HOTSPOT_DECISION_JITTER_MS;
  }

  getDynamicHotspotDecisionJitterMs(player, nowMs) {
    const username = (player ? server().client.read.name(player) : null) ?? "";
    return (
      this.getHotspotDecisionJitterMs(player) +
      resolveHotspotCycleJitterMs(username, nowMs, HOTSPOT_DYNAMIC_DECISION_JITTER_MS)
    );
  }

  clearManagedPvpPrayers(player) {
    if (!player) {
      return;
    }
    const S = server();
    const { prayers } = data();
    for (const name of MANAGED_PVP_PRAYERS) {
      const prayerId = prayers[name];
      if (S.client.read.prayerActive(player, prayerId)) {
        PvpEffects.prayerOff(player, prayerId);
      }
    }
  }

  isAcrossDeepWildFence(sourcePlayer, targetPlayer) {
    const S = server();
    if (!sourcePlayer || !targetPlayer || !Briefing.isBot(S, sourcePlayer) || !Briefing.isBot(S, targetPlayer)) {
      return false;
    }
    const sourceLoc = S.client.read.location(sourcePlayer);
    const targetLoc = S.client.read.location(targetPlayer);
    if (!sourceLoc || !targetLoc) {
      return false;
    }
    if (sourceLoc.z !== targetLoc.z) {
      return false;
    }
    const sourceY = sourceLoc.y;
    const targetY = targetLoc.y;
    if (!Number.isFinite(sourceY) || !Number.isFinite(targetY)) {
      return false;
    }
    const sourceNorth = sourceY >= DEEP_WILD_FENCE_Y;
    const targetNorth = targetY >= DEEP_WILD_FENCE_Y;
    return sourceNorth !== targetNorth;
  }

  resetSeekingState(player, state, nowMs, reason) {
    if (!player || !state) {
      return false;
    }
    if (!state.pvp) {
      return false;
    }
    this.setPhase(state, PVP_PHASE.SEEKING);
    state.pvp.pendingSpec = null;
    state.pvp.targetUsername = null;
    state.pvp.targetPlayer = null;
    state.pvp.currentTargetScore = 0;
    state.pvp.targetLockUntil = 0;
    state.pvp.endsAt = 0;
    this.clearManagedPvpPrayers(player);
    clearCombatState(player);
    clearFollowState(player, state);
    state.pvp.nextActionAt =
      nowMs +
      randomInRange(SEEKING_RESET_STAGGER_MIN_MS, SEEKING_RESET_STAGGER_MAX_MS) +
      this.getDynamicHotspotDecisionJitterMs(player, nowMs);
    resetMovementState(player);
    if (state.autonomy) {
      state.autonomy.modeEndsAt = 0;
      state.autonomy.nextDecisionAt = Math.max(
        state.autonomy.nextDecisionAt ?? 0,
        state.pvp.nextActionAt
      );
    }
    server().client.read.log("pvp_seeking_reset", {
      username: server().client.read.name(player),
      reason,
      profileId: state?.pvp?.profileId ?? "standard",
      hotspotId: state?.pvp?.hotspotId ?? null,
    });
    return true;
  }

  queueReturnToWildernessIfNeeded(player, state) {
    if (!this.isPvpOnly(state) || !isInDitchNonWildStrip(player)) {
      return false;
    }
    const returnTile = chooseWalkableWildernessReturnTile(player, state);
    if (!returnTile) {
      return false;
    }
    PvpEffects.walkToward(player, returnTile.x, returnTile.y, returnTile.z);
    this.setPhase(state, PVP_PHASE.SEEKING);
    return true;
  }

  isInCombat(player) {
    if (!player) {
      return false;
    }
    const S = server();
    return !!(S.client.read.target(player) || S.client.read.attacker(player));
  }

  isAliveCombatEntity(entity) {
    const S = server();
    return !!(entity && S.client.read.online(entity) && S.client.read.healthRatio(entity) > 0);
  }

  isSingleWayEngagement(player, target) {
    const S = server();
    return !(S.client.queries.inMulti(player) && S.client.queries.inMulti(target));
  }

  isTargetOccupiedByOtherInSingleWay(player, target) {
    if (!player || !target) {
      return false;
    }
    if (!this.isSingleWayEngagement(player, target)) {
      return false;
    }
    const S = server();
    const occupants = [S.client.read.target(target), S.client.read.attacker(target)];
    for (const occupant of occupants) {
      if (occupant === player) {
        continue;
      }
      if (this.isAliveCombatEntity(occupant)) {
        return true;
      }
    }
    return false;
  }

  isActivelyEngagedWithTarget(player, target) {
    if (!player || !target) {
      return false;
    }
    const S = server();
    return !!(
      S.client.read.target(player) === target ||
      S.client.read.attacker(player) === target ||
      S.client.read.target(target) === player ||
      S.client.read.attacker(target) === player
    );
  }

  resolveHotspotEngagementDecision(player, state, nowMs) {
    if (this.isHighWildernessAggressionActive(player)) {
      return true;
    }
    if (!this.isPvpOnly(state)) {
      return true;
    }
    const hotspotId = state?.pvp?.hotspotId ?? null;
    const hotspot = hotspotId ? getWildernessHotspot(hotspotId) : null;
    // The bot's own rate (pvp_fighter's fightsPerHour) over its hotspot's.
    const fightsPerHour = state?.pvp?.fightsPerHour ?? hotspot?.fightsPerHour ?? null;
    if (fightsPerHour === null) {
      return true;
    }
    // ponytail: ignores the jitter added to each wait (a few seconds), so the real rate runs a
    // little under fightsPerHour; fold it into the interval if rates need to be exact.
    if (Math.random() < Math.min(1, (fightsPerHour * HOTSPOT_DECISION_MS) / 3_600_000)) {
      return true;
    }

    const nextDecisionAt =
      nowMs +
      randomInRange(Math.floor(HOTSPOT_DECISION_MS * 0.5), Math.floor(HOTSPOT_DECISION_MS * 1.5)) +
      this.getDynamicHotspotDecisionJitterMs(player, nowMs);
    if (!state.autonomy) {
      state.autonomy = {
        nextDecisionAt,
        modeEndsAt: 0,
        pvpCooldownUntil: 0,
        manualMode: null,
      };
    } else {
      state.autonomy.nextDecisionAt = Math.max(state.autonomy.nextDecisionAt ?? 0, nextDecisionAt);
    }
    this.setPhase(state, PVP_PHASE.SEEKING);
    return false;
  }

  getWildernessLevel(player) {
    return player ? server().client.queries.wildernessLevel(player) : 0;
  }

  isHighWildernessAggressionActive(player) {
    return this.getWildernessLevel(player) >= HIGH_WILDNESS_AGGRESSION_LEVEL;
  }

  shouldPrioritizeRealPlayerAggro(sourcePlayer, targetPlayer) {
    return (
      this.isHighWildernessAggressionActive(sourcePlayer) ||
      this.isHighWildernessAggressionActive(targetPlayer)
    );
  }

  compareScoredCandidates(a, b) {
    if ((a?.score ?? Number.NEGATIVE_INFINITY) !== (b?.score ?? Number.NEGATIVE_INFINITY)) {
      return (b?.score ?? Number.NEGATIVE_INFINITY) - (a?.score ?? Number.NEGATIVE_INFINITY);
    }
    return (a?.distance ?? Number.POSITIVE_INFINITY) - (b?.distance ?? Number.POSITIVE_INFINITY);
  }

  insertTopScoredCandidate(pool, candidate, maxSize) {
    if (!candidate || !Array.isArray(pool) || maxSize <= 0) {
      return;
    }
    let insertAt = pool.length;
    while (insertAt > 0 && this.compareScoredCandidates(candidate, pool[insertAt - 1]) < 0) {
      insertAt -= 1;
    }
    pool.splice(insertAt, 0, candidate);
    if (pool.length > maxSize) {
      pool.length = maxSize;
    }
  }

  tryStartRealPlayerEngagement({
    sourcePlayer,
    sourceState,
    sourceAutonomy,
    targetPlayer,
    index,
    nowMs,
    durationMs,
    postPvpCooldownMinMs,
    postPvpCooldownMaxMs,
  }) {
    if (
      !sourcePlayer ||
      !sourceState ||
      !targetPlayer ||
      !setModePvp(
        sourcePlayer,
        sourceState,
        targetPlayer,
        nowMs,
        durationMs,
        this.behaviorMode
      )
    ) {
      return false;
    }

    if (sourceState?.pvp) {
      sourceState.pvp.phase = PVP_PHASE.COMBAT;
      scheduleCombatAction(sourceState, nowMs);
      scheduleReviewTimers(sourceState, nowMs);
    }

    applyGeneratedPvpLoadout(sourcePlayer, sourceState);

    if (sourceAutonomy) {
      sourceAutonomy.modeEndsAt = nowMs + durationMs;
      sourceAutonomy.pvpCooldownUntil =
        nowMs + durationMs + randomInRange(postPvpCooldownMinMs, postPvpCooldownMaxMs);
      sourceAutonomy.nextDecisionAt = nowMs + durationMs;
    }

    PvpEffects.attack(sourcePlayer, targetPlayer);
    const S = server();
    trackEngagement(
      index,
      sourcePlayer,
      sourceState,
      S.client.read.name(targetPlayer)
    );
    S.client.read.log("bot_pvp_started_real_player", {
      bot: S.client.read.name(sourcePlayer),
      target: S.client.read.name(targetPlayer),
      profileId: sourceState?.pvp?.profileId ?? "standard",
      hotspotId: sourceState?.pvp?.hotspotId ?? null,
      highWildAggro: this.shouldPrioritizeRealPlayerAggro(sourcePlayer, targetPlayer),
    });
    return true;
  }

  tryStartMode({
    entry,
    index,
    nowMs,
    pvpMinMs = PVP_DURATION_DEFAULT_MIN_MS,
    pvpMaxMs = PVP_DURATION_DEFAULT_MAX_MS,
    pvpMaxDistanceTiles = 16,
    postPvpCooldownMinMs = POST_PVP_COOLDOWN_MIN_MS,
    postPvpCooldownMaxMs = POST_PVP_COOLDOWN_MAX_MS,
  }) {
    const sourcePlayer = entry?.player;
    const sourceState = entry?.state;
    if (!sourcePlayer || !sourceState) {
      return false;
    }
    const pvpOnly = this.isPvpOnly(sourceState);
    if (
      sourceState.mode !== this.behaviorMode.ROAMING &&
      !(pvpOnly && sourceState.mode === this.behaviorMode.PVP)
    ) {
      return false;
    }
    if (!server().client.queries.inWilderness(sourcePlayer)) {
      this.setPhase(sourceState, PVP_PHASE.IDLE);
      return false;
    }

    const sourceAutonomy = sourceState?.autonomy ?? null;
    if (!pvpOnly && nowMs < (sourceAutonomy?.pvpCooldownUntil ?? 0)) {
      return false;
    }
    this.setPhase(sourceState, PVP_PHASE.SEEKING);

    const isInCombatCheck = (candidate) => this.isInCombat(candidate);

    const realPlayerOpponent = server().client.queries.measure(
      "bot.pvp.try_start.real_player_scan",
      () =>
        this.resolvePreferredRealPlayerOpponent({
          sourceEntry: entry,
          pvpMaxDistanceTiles,
          isInCombat: isInCombatCheck,
          index,
        })
    );
    if (
      realPlayerOpponent &&
      this.shouldPrioritizeRealPlayerAggro(sourcePlayer, realPlayerOpponent)
    ) {
      const durationMs = randomInRange(pvpMinMs, pvpMaxMs);
      if (this.tryStartRealPlayerEngagement({
        sourcePlayer,
        sourceState,
        sourceAutonomy,
        targetPlayer: realPlayerOpponent,
        index,
        nowMs,
        durationMs,
        postPvpCooldownMinMs,
        postPvpCooldownMaxMs,
      })) {
        return true;
      }
    }

    if (
      !server().client.queries.measure("bot.pvp.try_start.hotspot_decision", () =>
        this.resolveHotspotEngagementDecision(sourcePlayer, sourceState, nowMs)
      )
    ) {
      return false;
    }

    const sourceHotspotId = sourceState?.pvp?.hotspotId ?? null;
    const sourceHotspot = sourceHotspotId ? getWildernessHotspot(sourceHotspotId) : null;
    const maxSimultaneousFights = Number(sourceHotspot?.maxSimultaneousFights ?? 0);
    if (maxSimultaneousFights > 0) {
      const activeFights = hotspotFightCount(index, sourceHotspotId);
      if (activeFights >= maxSimultaneousFights) {
        const nextDecisionAt =
          nowMs +
          randomInRange(HOTSPOT_DECISION_MS, HOTSPOT_DECISION_MS * 2) +
          this.getDynamicHotspotDecisionJitterMs(sourcePlayer, nowMs);
        if (!sourceState.autonomy) {
          sourceState.autonomy = {
            nextDecisionAt,
            modeEndsAt: 0,
            pvpCooldownUntil: 0,
            manualMode: null,
          };
        } else {
          sourceState.autonomy.nextDecisionAt = Math.max(
            sourceState.autonomy.nextDecisionAt ?? 0,
            nextDecisionAt
          );
        }
        return false;
      }
    }
    const opponentEntry = server().client.queries.measure(
      "bot.pvp.try_start.bot_opponent_selection",
      () =>
        pickPvpOpponent({
          sourceEntry: entry,
          candidateEntries: nearby(index.botBuckets, sourcePlayer, pvpMaxDistanceTiles),
          index,
          nowMs,
          pvpMaxDistanceTiles,
          isInCombat: isInCombatCheck,
          isPvpCandidate: (options) => this.isPvpCandidate(options),
        })
    );
    if (!opponentEntry) {
      if (realPlayerOpponent) {
        const durationMs = randomInRange(pvpMinMs, pvpMaxMs);
        if (this.tryStartRealPlayerEngagement({
          sourcePlayer,
          sourceState,
          sourceAutonomy,
          targetPlayer: realPlayerOpponent,
          index,
          nowMs,
          durationMs,
          postPvpCooldownMinMs,
          postPvpCooldownMaxMs,
        })) {
          return true;
        }
      }
      return false;
    }

    const opponentPlayer = opponentEntry.player;
    const opponentState = opponentEntry.state;
    const opponentAutonomy = opponentState?.autonomy ?? null;
    const durationMs = randomInRange(pvpMinMs, pvpMaxMs);

    if (
      !setModePvp(
        sourcePlayer,
        sourceState,
        opponentPlayer,
        nowMs,
        durationMs,
        this.behaviorMode
      )
    ) {
      return false;
    }
    if (
      !setModePvp(
        opponentPlayer,
        opponentState,
        sourcePlayer,
        nowMs,
        durationMs,
        this.behaviorMode,
        { ownTurn: false }
      )
    ) {
      if (pvpOnly) {
        this.resetSeekingState(sourcePlayer, sourceState, nowMs, "pvp_pair_failed");
      } else {
        setModeRoaming(sourcePlayer, sourceState, this.behaviorMode);
      }
      return false;
    }

    if (sourceState?.pvp) {
      sourceState.pvp.phase = PVP_PHASE.COMBAT;
      scheduleCombatAction(sourceState, nowMs);
      scheduleReviewTimers(sourceState, nowMs);
    }
    if (opponentState?.pvp) {
      opponentState.pvp.phase = PVP_PHASE.COMBAT;
      scheduleCombatAction(opponentState, nowMs);
      scheduleReviewTimers(opponentState, nowMs);
    }
    const S = server();
    trackEngagement(
      index,
      sourcePlayer,
      sourceState,
      S.client.read.name(opponentPlayer)
    );
    trackEngagement(
      index,
      opponentPlayer,
      opponentState,
      S.client.read.name(sourcePlayer)
    );

    applyGeneratedPvpLoadout(sourcePlayer, sourceState);

    // Mirror real-player engagements: immediately lock combat targets so bots
    // enter combat-follow instead of spending the initial action-delay window
    // in mutual generic-follow orbiting. This bot attacks now; its opponent answers on its own
    // turn (one script = one player's brain): gear, run and Attack, in answerEngagement.
    PvpEffects.attack(sourcePlayer, opponentPlayer);
    if (opponentState?.pvp) opponentState.pvp.answerEngagement = true;

    if (sourceAutonomy) {
      sourceAutonomy.modeEndsAt = nowMs + durationMs;
    }
    if (opponentAutonomy) {
      opponentAutonomy.modeEndsAt = nowMs + durationMs;
    }

    const pvpCooldownUntil =
      nowMs + durationMs + randomInRange(postPvpCooldownMinMs, postPvpCooldownMaxMs);
    if (sourceAutonomy) {
      sourceAutonomy.pvpCooldownUntil = pvpCooldownUntil;
    }
    if (opponentAutonomy) {
      opponentAutonomy.pvpCooldownUntil = pvpCooldownUntil;
    }

    if (sourceAutonomy) {
      sourceAutonomy.nextDecisionAt = nowMs + durationMs;
    }
    if (opponentAutonomy) {
      opponentAutonomy.nextDecisionAt = nowMs + durationMs;
    }

    S.client.read.log("bot_pvp_started", {
      a: S.client.read.name(sourcePlayer),
      b: S.client.read.name(opponentPlayer),
      durationMs,
      aProfileId: sourceState?.pvp?.profileId ?? "standard",
      aHotspotId: sourceState?.pvp?.hotspotId ?? null,
      bProfileId: opponentState?.pvp?.profileId ?? "standard",
      bHotspotId: opponentState?.pvp?.hotspotId ?? null,
    });
    return true;
  }

  isPvpCandidate({ sourceEntry, candidateEntry, index, nowMs, isInCombat }) {
    if (!sourceEntry || !candidateEntry || sourceEntry === candidateEntry) {
      return false;
    }
    const sourcePlayer = sourceEntry.player;
    const sourceState = sourceEntry.state;
    const candidatePlayer = candidateEntry.player;
    const candidateState = candidateEntry.state;
    if (!sourcePlayer || !sourceState || !candidatePlayer || !candidateState) {
      return false;
    }
    if (this.isAcrossDeepWildFence(sourcePlayer, candidatePlayer)) {
      return false;
    }
    const S = server();
    if (!S.client.read.online(candidatePlayer)) {
      return false;
    }
    if (S.client.read.healthRatio(candidatePlayer) <= 0) {
      return false;
    }
    if (!S.client.queries.inWilderness(candidatePlayer)) {
      return false;
    }
    // Out of combat level range for this depth of Wilderness: the attack would be refused,
    // so drop the candidate here rather than pathing to it for a tick and finding out.
    if (!S.client.queries.inLevelRange(sourcePlayer, candidatePlayer)) {
      return false;
    }
    if (Briefing.instance(S, sourcePlayer) !== Briefing.instance(S, candidatePlayer)) {
      return false;
    }
    if (S.client.read.location(sourcePlayer)?.z !== S.client.read.location(candidatePlayer)?.z) {
      return false;
    }
    if (
      !(
        candidateState.mode === this.behaviorMode.ROAMING ||
        (this.isPvpOnly(candidateState) &&
          candidateState.mode === this.behaviorMode.PVP &&
          !candidateState?.pvp?.targetUsername)
      ) ||
      (candidateState.mode === this.behaviorMode.PVP && !this.isPvpOnly(candidateState))
    ) {
      return false;
    }
    const isMultiEngagement = !this.isSingleWayEngagement(sourcePlayer, candidatePlayer);
    if (this.isTargetOccupiedByOtherInSingleWay(sourcePlayer, candidatePlayer)) {
      return false;
    }
    if (!isMultiEngagement && typeof isInCombat === "function" && isInCombat(candidatePlayer)) {
      return false;
    }
    if (nowMs < (candidateState?.autonomy?.pvpCooldownUntil ?? 0)) {
      return false;
    }

    const sourceUsername = S.client.read.name(sourcePlayer);
    const candidateUsername = S.client.read.name(candidatePlayer);
    if (
      !isMultiEngagement &&
      activeTargetCount(index, candidateUsername, sourceUsername) > 0
    ) {
      return false;
    }
    return true;
  }

  resolvePreferredRealPlayerOpponent({
    sourceEntry,
    pvpMaxDistanceTiles,
    isInCombat,
    index,
  }) {
    const sourcePlayer = sourceEntry?.player;
    const sourceState = sourceEntry?.state;
    if (!sourcePlayer || !sourceState) {
      return null;
    }

    const S = server();
    const sourceProfile = this.getProfile(sourceState);
    const sourceUsername = S.client.read.name(sourcePlayer);
    const sourceLocation = S.client.read.location(sourcePlayer);
    const topCandidates = [];
    S.client.read.nearbyPlayers(sourcePlayer).forEach((candidatePlayer) => {
      if (!candidatePlayer || candidatePlayer === sourcePlayer) {
        return;
      }
      if (Briefing.isBot(S, candidatePlayer)) {
        return;
      }
      if (!S.client.read.connected(candidatePlayer)) {
        return;
      }
      if (!S.client.read.online(candidatePlayer)) {
        return;
      }
      if (S.client.read.healthRatio(candidatePlayer) <= 0) {
        return;
      }
      if (!S.client.queries.inWilderness(candidatePlayer)) {
        return;
      }
      if (!S.client.queries.inLevelRange(sourcePlayer, candidatePlayer)) {
        return;
      }
      if (Briefing.instance(S, sourcePlayer) !== Briefing.instance(S, candidatePlayer)) {
        return;
      }
      const candidateLocation = S.client.read.location(candidatePlayer);
      if (sourceLocation?.z !== candidateLocation?.z) {
        return;
      }

      const distance = tileDistance(sourceLocation, candidateLocation);
      if (distance > pvpMaxDistanceTiles) {
        return;
      }
      const isMultiEngagement =
        !this.isSingleWayEngagement(sourcePlayer, candidatePlayer);
      const candidateUsername = S.client.read.name(candidatePlayer);
      const activeTargeters = activeTargetCount(index, candidateUsername, sourceUsername);
      if (!isMultiEngagement && activeTargeters > 0) {
        return;
      }
      if (this.isTargetOccupiedByOtherInSingleWay(sourcePlayer, candidatePlayer)) {
        return;
      }
      if (!isMultiEngagement && typeof isInCombat === "function" && isInCombat(candidatePlayer)) {
        return;
      }
      if (isMultiEngagement && activeTargeters >= MULTI_REAL_PLAYER_ATTACKER_CAP) {
        return;
      }

      let score = 220 - distance * 5;
      if (this.shouldPrioritizeRealPlayerAggro(sourcePlayer, candidatePlayer)) {
        score += 1000;
      }
      if (distance <= sourceProfile.chaseDistanceTiles) {
        score += 18;
      }
      if (S.client.read.target(candidatePlayer) === sourcePlayer) {
        score += 40;
      }
      if (isMultiEngagement) {
        score += Math.max(0, 20 - activeTargeters * 12);
      }

      this.insertTopScoredCandidate(
        topCandidates,
        {
          player: candidatePlayer,
          score,
          distance,
        },
        REAL_PLAYER_OPPONENT_VALIDATION_POOL_SIZE
      );
    });

    for (const candidate of topCandidates) {
      if (S.client.queries.canAttack(sourcePlayer, candidate.player)) {
        return candidate.player;
      }
    }

    return null;
  }

  resolveTargetPlayer(state) {
    const pvp = state?.pvp;
    if (!pvp?.targetUsername) {
      return null;
    }

    const cachedTarget = pvp.targetPlayer;
    const S = server();
    if (
      cachedTarget &&
      S.client.read.online(cachedTarget) &&
      S.client.read.name(cachedTarget) === pvp.targetUsername
    ) {
      return cachedTarget;
    }

    const resolved = S.client.read.playerNamed(pvp.targetUsername);
    pvp.targetPlayer = resolved ?? null;
    return resolved ?? null;
  }

  /**
   * Boosts, retreat/defensive and food, run before every brain action. Returns
   * { skip: true } when one of them took the turn, so the action waits.
   */
  tickSupport({ player, state, nowMs }) {
    const base = { player, state, nowMs };
    // Defensive only applies to pvp-mode bots (its own contract gates that); eating applies to every brain activity.
    const resolved = resolveBotNodeContext(base, this.botStatesByName, {
      requireNotInCombat: false,
      requireNotBusy: false,
    });
    if (resolved && resolved.state?.mode === this.behaviorMode.PVP) {
      const defensive = this.defensiveActionNode.tick({
        ...resolved,
        target: this.resolveTargetPlayer(resolved.state),
      });
      if (defensive.handled) {
        if (resolved.state?.pvp?.retreat && !server().client.read.teleporting(resolved.player)) {
          this.eatFoodActionNode.tick({ ...base });
        }
        return { skip: true };
      }
    }
    if (this.eatFoodActionNode.tick({ ...base }) !== "failure") {
      // Eating consumes the brain turn, but must not leave an incoming attacker unanswered.
      if (resolved?.state?.mode === this.behaviorMode.PVP) {
        this.validateEngagementNode?.retaliate(resolved);
      }
      return { skip: true };
    }
    return { skip: false };
  }

  tick(context) {
    const S = server();
    const resolved = S.client.queries.measure("bot.pvp.tick.resolve_context", () =>
      resolveBotNodeContext(context, this.botStatesByName, {
        requiredMode: this.behaviorMode.PVP,
        requireNotInCombat: false,
        requireNotBusy: false,
      })
    );
    if (!resolved) {
      return "failure";
    }

    const { player, state, nowMs } = resolved;

    const replenish = S.client.queries.measure("bot.pvp.tick.replenish", () =>
      this.replenishAfterKillNode.tick({
        player,
        state,
        nowMs,
      })
    );
    if (replenish?.handled) {
      return replenish.status ?? "failure";
    }

    const jump = S.client.queries.measure("bot.pvp.tick.jump", () =>
      this.jumpKilledTargetNode.tick({
        player,
        state,
        nowMs,
        pvpMinMs: PVP_DURATION_DEFAULT_MIN_MS,
        pvpMaxMs: PVP_DURATION_DEFAULT_MAX_MS,
      })
    );
    if (jump?.handled) {
      return jump.status ?? "failure";
    }

    const validation = S.client.queries.measure("bot.pvp.tick.validate", () =>
      this.validateEngagementNode.tick({
        player,
        state,
        nowMs,
      })
    );
    if (validation?.handled) {
      return validation.status ?? "failure";
    }

    const target = validation?.target ?? null;
    // Establish combat before the remaining combat actions can consume this decision.
    if (target && S.client.read.target(player) !== target && S.client.queries.canAttack(player, target)) {
      PvpEffects.attack(player, target);
    }
    const freeze = S.client.queries.measure("bot.pvp.tick.freeze", () =>
      this.freezeAndKiteNode.tick({
        player,
        state,
        nowMs,
        target,
      })
    );
    if (freeze?.handled) {
      return freeze.status ?? "failure";
    }

    S.client.queries.measure("bot.pvp.tick.vengeance", () =>
      this.vengeanceNode.tick({
        player,
        state,
        nowMs,
        target,
      })
    );
    const combatStatus = S.client.queries.measure("bot.pvp.tick.combat_execution", () =>
      this.combatExecutionNode.tick({
        player,
        state,
        nowMs,
        target,
      })
    );
    this.freezeAndKiteNode.maybeMoveBetweenHits(player, state, target, this.getProfile(state), nowMs);
    return combatStatus;
  }

  isValidTarget(player, target) {
    if (!player || !target || target === player) {
      return false;
    }
    if (this.isAcrossDeepWildFence(player, target)) {
      return false;
    }
    const S = server();
    if (!S.client.read.online(target)) {
      return false;
    }
    if (S.client.read.healthRatio(player) <= 0 || S.client.read.healthRatio(target) <= 0) {
      return false;
    }
    if (Briefing.instance(S, player) !== Briefing.instance(S, target)) {
      return false;
    }
    // The Wilderness combat-level range applies through the whole fight, not just when the
    // target is picked. A reactive seed (a jump-on-kill or a retaliation) or either side
    // changing depth can leave a bot holding a player it may no longer attack (#5329).
    if (!S.client.queries.inLevelRange(player, target)) {
      return false;
    }
    return true;
  }

  stopPvp(player, state, nowMs, reason) {
    if (this.isPvpOnly(state)) {
      return this.resetSeekingState(player, state, nowMs, reason);
    }
    this.setPhase(state, reason === "dead" ? PVP_PHASE.DEAD : PVP_PHASE.IDLE);
    resetMovementState(player);
    this.clearManagedPvpPrayers(player);
    setModeRoaming(player, state, this.behaviorMode);

    if (state?.autonomy) {
      state.autonomy.modeEndsAt = 0;
      state.autonomy.pvpCooldownUntil = Math.max(
        state.autonomy.pvpCooldownUntil ?? 0,
        nowMs + randomInRange(POST_PVP_COOLDOWN_MIN_MS, POST_PVP_COOLDOWN_MAX_MS)
      );
      state.autonomy.nextDecisionAt =
        nowMs + randomInRange(POST_PVP_DECISION_MIN_MS, POST_PVP_DECISION_MAX_MS);
    }

    server().client.read.log("pvp_stopped", {
      username: server().client.read.name(player),
      reason,
      profileId: state?.pvp?.profileId ?? "standard",
      hotspotId: state?.pvp?.hotspotId ?? null,
    });
  }

  setEntrySource(source) {
    this.entrySource = typeof source === "function" ? source : null;
  }

  getEntries() {
    return this.entrySource?.() ?? [];
  }

  /** One shared index per game tick instead of a world scan per seeking bot. */
  getSeekIndex() {
    const now = Date.now();
    if (!this.seekIndex || now - this.seekIndexBuiltAt >= INDEX_TTL_MS) {
      this.seekIndex = buildPvpSeekIndex({
        entries: this.getEntries(),
        pvpMode: this.behaviorMode.PVP,
        isInCombat: (player) => this.isInCombat(player),
      });
      this.seekIndexBuiltAt = now;
    }
    return this.seekIndex;
  }

  /**
   * Target selection. Throttled through state.pvp.nextActionAt so a bot with no
   * candidate does not rescan every tick.
   */
  seek({ player, state, nowMs }) {
    // Pvp-only bots stranded on the non-wild ditch strip walk back in first.
    if (this.queueReturnToWildernessIfNeeded(player, state)) {
      return false;
    }
    const index = this.getSeekIndex();
    // Candidates are compared by entry identity, so the source must be the
    // canonical runtime entry or the bot can pick itself.
    const entry = index.entryByPlayer.get(player) ?? { player, state };
    const started = this.tryStartMode({ entry, index, nowMs });
    if (!started && state?.pvp) {
      if (process.env.BOT_BRAIN_DEBUG === "1") {
        this.logSeekMiss({ entry, index, nowMs });
      }
      state.pvp.nextActionAt = nowMs + randomInRange(SEEK_RETRY_MIN_MS, SEEK_RETRY_MAX_MS);
    }
    return started;
  }

  wanderWhileSeeking({ player, state, nowMs }) {
    const S = server();
    if (!this.isPvpOnly(state) || this.isInCombat(player) || state?.pvp?.retreat ||
        S.client.read.teleporting(player) || S.client.read.busy(player) || S.client.read.forceMoving(player) ||
        S.client.read.moving(player)) {
      return false;
    }
    const roaming = state.roaming;
    const bounds = roaming?.roamBounds;
    if (!bounds || nowMs < Number(roaming.nextWalkAt ?? 0)) return false;
    roaming.nextWalkAt = nowMs + randomInRange(3500, 9000);
    const location = S.client.read.location(player);
    const hotspot = getWildernessHotspot(state.pvp.hotspotId);
    const radius = hotspot ? HOTSPOT_ROAM_RADIUS : 6;
    const centerX = Math.max(bounds.minX, Math.min(bounds.maxX, location.x));
    const centerY = Math.max(bounds.minY, Math.min(bounds.maxY, location.y));
    for (let attempt = 0; attempt < 24; attempt += 1) {
      const x = randomInRange(Math.max(bounds.minX, centerX - radius),
        Math.min(bounds.maxX, centerX + radius));
      const y = randomInRange(Math.max(bounds.minY, centerY - radius),
        Math.min(bounds.maxY, centerY + radius));
      const tile = { x, y, z: bounds.z ?? location.z };
      if (x === location.x && y === location.y) continue;
      if (!S.client.queries.wildernessTile(tile) || S.client.queries.tileBlocked(player, tile) || S.client.queries.water(tile)) continue;
      const occupied = this.getEntries().some((entry) => {
        const other = entry.player ? S.client.read.location(entry.player) : null;
        return other?.x === x && other?.y === y && other?.z === tile.z;
      });
      if (occupied) continue;
      return PvpEffects.walkToward(player, x, y, tile.z);
    }
    return false;
  }

  /** PvP-only bots respawn through the registry resolver; re-gear them once healthy. */
  /** A fight another bot started with this one: it gears up, runs and attacks back, itself. */
  answerEngagement(player, state) {
    if (!state?.pvp?.answerEngagement) return false;
    state.pvp.answerEngagement = false;
    const target = state.pvp.targetPlayer;
    applyGeneratedPvpLoadout(player, state);
    const S = server();
    if (S.client.read.runEnergy(player) > 0) PvpEffects.setRunning(player, true);
    if (!target || !S.client.read.online(target)) return false;
    PvpEffects.attack(player, target);
    return true;
  }

  ensureLoadout(player, state) {
    if (!state?.pvp) {
      return false;
    }
    if (server().client.read.healthRatio(player) <= 0 || server().client.read.dying(player)) {
      return false;
    }
    recordKit(state);
    // Armour alone is not a kit: a bot that lost its weapon must re-gear too, or the
    // partial set stays forever (only "wearing nothing" used to count as missing).
    if (!needsLoadoutRestore(player) && !state.pvp.loadoutPending) {
      return false;
    }
    const applied = applyGeneratedPvpLoadout(player, state);
    if (applied) {
      state.pvp.loadoutPending = false;
    }
    return applied;
  }

  /** BOT_BRAIN_DEBUG=1: why a seek found no fight, without guessing from logs. */
  logSeekMiss({ entry, index, nowMs }) {
    const S = server();
    const player = entry.player;
    const location = S.client.read.location(player);
    const nearbyEntries = nearby(index.botBuckets, player, 16).filter(
      (candidate) =>
        candidate !== entry &&
        candidate?.player &&
        location &&
        tileDistance(location, S.client.read.location(candidate.player)) <= 16
    );
    const passing = nearbyEntries.filter(
      (candidate) =>
        this.isPvpCandidate?.({
          sourceEntry: entry,
          candidateEntry: candidate,
          index,
          nowMs,
          isInCombat: null,
        }) === true
    ).length;
    S.client.read.log("bot_brain_pvp_seek_miss", {
      username: S.client.read.name(player),
      mode: entry.state?.mode ?? null,
      phase: entry.state?.pvp?.phase ?? null,
      pvpOnly: isPvpOnlyBotState(entry.state),
      wild: S.client.queries.inWilderness(player),
      nearby: nearbyEntries.length,
      passing,
      nextInMs: Math.max(0, Math.floor(Number(entry.state?.pvp?.nextActionAt ?? 0) - nowMs)),
    });
  }
}

module.exports = {
  PvpController,
  PVP_DURATION_DEFAULT_MIN_MS,
  PVP_DURATION_DEFAULT_MAX_MS,
  POST_PVP_COOLDOWN_MIN_MS,
  POST_PVP_COOLDOWN_MAX_MS,
};
