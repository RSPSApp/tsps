"use strict";

const PvpEffects = require("./PvpEffects.BotScripts");

const { usesSmiteOnlyPrayers } = require("./WildernessHotspotRegistry.BotScripts");
const { randomInRange, server, data, lazy } = require("./Game.BotScripts");
const {
  getPvpCombatSnapshot,
  getWeaponId,
  resolveCurrentCombatType,
  START_COMBAT_POTION_NAMES,
} = require("./PvpCombatRuntimeCache.BotScripts");

// The prayer ids come from the game data on first use (Game.BotScripts lazy).
const PRAYERS = lazy(() => data().prayers);
const OVERHEAD_PRAYERS = lazy(() => data().overheadPrayers);
const MELEE_OFFENSIVE_PRAYERS = lazy(() => Object.freeze([
  PRAYERS.PIETY,
  PRAYERS.CHIVALRY,
  PRAYERS.ULTIMATE_STRENGTH,
]));
const RANGED_OFFENSIVE_PRAYERS = lazy(() => Object.freeze([
  PRAYERS.RIGOUR,
  PRAYERS.EAGLE_EYE,
  PRAYERS.HAWK_EYE,
  PRAYERS.SHARP_EYE,
]));
const MAGIC_OFFENSIVE_PRAYERS = lazy(() => Object.freeze([
  PRAYERS.AUGURY,
  PRAYERS.MYSTIC_MIGHT,
  PRAYERS.MYSTIC_LORE,
  PRAYERS.MYSTIC_WILL,
]));
const HYBRID_OFFENSIVE_PRAYERS = lazy(() => Object.freeze([
  ...MAGIC_OFFENSIVE_PRAYERS,
  ...RANGED_OFFENSIVE_PRAYERS,
]));
const MANAGED_OFFENSIVE_PRAYERS = lazy(() => Object.freeze([
  ...MELEE_OFFENSIVE_PRAYERS,
  ...RANGED_OFFENSIVE_PRAYERS,
  ...MAGIC_OFFENSIVE_PRAYERS,
]));
const STYLES = new Set(["melee", "ranged", "magic"]);

/** Gear value that makes Smite or item protection worth considering. */
const VALUABLE_GEAR_VALUE = 3_000_000;

/** Grand Exchange wealth of what the target is wearing (issue #441: Smite only high risk). */
function equipmentGrandExchangeValue(player) {
  let total = 0;
  for (const item of player ? server().read.equipment(player) : []) {
    const id = item?.id;
    if (!Number.isInteger(id) || id <= 0) continue;
    total += (data().item(id)?.value ?? 0) * (item.amount ?? 1);
  }
  return total;
}

function deactivatePrayerSet(player, prayerIds, exceptPrayerId = null) {
  if (!player || !Array.isArray(prayerIds)) {
    return;
  }
  for (const prayerId of prayerIds) {
    if (prayerId === exceptPrayerId) {
      continue;
    }
    if (server().read.prayerActive(player, prayerId)) {
      PvpEffects.prayerOff(player, prayerId);
    }
  }
}

function activateFirstAvailablePrayer(player, prayerIds) {
  if (!player || !Array.isArray(prayerIds)) {
    return null;
  }
  const S = server();
  for (const prayerId of prayerIds) {
    if (S.read.prayerActive(player, prayerId)) {
      return prayerId;
    }
    if (!S.queries.canPray(player, prayerId)) continue;
    PvpEffects.prayerOn(player, prayerId);
    if (S.read.prayerActive(player, prayerId)) {
      return prayerId;
    }
  }
  return null;
}

function isPrayerActive(player, prayerId) {
  return !!player && server().read.prayerActive(player, prayerId);
}

function hasOtherActivePrayer(player, prayerIds, exceptPrayerId = null) {
  if (!player || !Array.isArray(prayerIds)) {
    return false;
  }
  const activePrayers = server().read.prayersOn(player);
  for (const prayerId of prayerIds) {
    if (prayerId === exceptPrayerId) {
      continue;
    }
    if (activePrayers[prayerId] === true) {
      return true;
    }
  }
  return false;
}

function normalizeCombatType(combatType) {
  return STYLES.has(combatType) ? combatType : null;
}

function readTargetCombatSignature(target) {
  const S = server();
  return {
    weaponId: getWeaponId(target),
    weaponInterface: S.read.weaponInterface(target),
    castSpellId: S.read.casting(target),
    autocastSpellId: null, // an opponent's autocast setting is not on screen; its casts are (castSpellId)
    specialActive: S.read.specialActive(target),
  };
}

function clearApproachForTarget(player, target) {
  if (!player || !target) {
    return;
  }
  const S = server();
  // Following or facing a target that cannot be attacked ends the way it does for a player: stand still.
  if (S.read.target(player) === target || S.read.interacting(player) === target) PvpEffects.stand(player);
}

class PvpCombatExecutionNode {
  constructor(options = {}) {
    this.setPhase = options.setPhase;
    this.maybeSwitchBackToPrimaryWeapon = options.maybeSwitchBackToPrimaryWeapon;
    this.maybeUseSpecialAttack = options.maybeUseSpecialAttack;
    this.maybeRunPressureCombatScript = options.maybeRunPressureCombatScript;
    this.scheduleCombatAction = options.scheduleCombatAction;
    this.scheduleFreezeReview = options.scheduleFreezeReview;
    this.scheduleSpecReview = options.scheduleSpecReview;
    this.scheduleReviewTimers = options.scheduleReviewTimers;
    this.getProfile = options.getProfile;
    this.pvpPhase = options.pvpPhase;
  }

  resolveObservedTargetCombatType(state, target, nowMs, profile = null) {
    const pvp = state?.pvp;
    const targetUsername = target ? server().read.name(target) : null;
    if (!pvp || !target || !targetUsername) {
      return null;
    }

    const targetSignature = readTargetCombatSignature(target);
    let actualTargetCombatType = null;
    if (
      pvp.cachedPrayerTargetUsername === targetUsername &&
      pvp.cachedActualPrayerTargetWeaponId === targetSignature.weaponId &&
      pvp.cachedActualPrayerTargetWeaponInterface === targetSignature.weaponInterface &&
      pvp.cachedActualPrayerTargetCastSpellId === targetSignature.castSpellId &&
      pvp.cachedActualPrayerTargetAutocastSpellId === targetSignature.autocastSpellId &&
      pvp.cachedActualPrayerTargetSpecialActive === targetSignature.specialActive
    ) {
      actualTargetCombatType = normalizeCombatType(
        pvp.cachedActualPrayerTargetCombatType
      );
    } else {
      actualTargetCombatType = normalizeCombatType(
        resolveCurrentCombatType(
          target,
          targetSignature.weaponInterface,
          targetSignature.weaponId
        )
      );
      pvp.cachedActualPrayerTargetCombatType = actualTargetCombatType;
      pvp.cachedActualPrayerTargetWeaponId = targetSignature.weaponId;
      pvp.cachedActualPrayerTargetWeaponInterface = targetSignature.weaponInterface;
      pvp.cachedActualPrayerTargetCastSpellId = targetSignature.castSpellId;
      pvp.cachedActualPrayerTargetAutocastSpellId = targetSignature.autocastSpellId;
      pvp.cachedActualPrayerTargetSpecialActive = targetSignature.specialActive;
    }
    const reactionTicks = profile?.targetStyleReactionTicks ?? null;
    const reactionMinMs = Math.max(
      0,
      Number(reactionTicks?.min ?? 0) * data().tickMs
    );
    const reactionMaxMs = Math.max(
      reactionMinMs,
      Number(reactionTicks?.max ?? 0) * data().tickMs
    );

    if (pvp.cachedPrayerTargetUsername !== targetUsername) {
      pvp.cachedActualPrayerTargetCombatType = actualTargetCombatType;
      pvp.cachedActualPrayerTargetWeaponId = targetSignature.weaponId;
      pvp.cachedActualPrayerTargetWeaponInterface = targetSignature.weaponInterface;
      pvp.cachedActualPrayerTargetCastSpellId = targetSignature.castSpellId;
      pvp.cachedActualPrayerTargetAutocastSpellId = targetSignature.autocastSpellId;
      pvp.cachedActualPrayerTargetSpecialActive = targetSignature.specialActive;
      pvp.observedPrayerTargetCombatType = actualTargetCombatType;
      pvp.pendingPrayerTargetCombatType = null;
      pvp.pendingPrayerTargetCombatTypeAt = 0;
      return actualTargetCombatType;
    }

    const observedCombatType = normalizeCombatType(pvp.observedPrayerTargetCombatType);
    if (actualTargetCombatType == null) {
      pvp.pendingPrayerTargetCombatType = null;
      pvp.pendingPrayerTargetCombatTypeAt = 0;
      return observedCombatType;
    }
    if (observedCombatType == null) {
      pvp.observedPrayerTargetCombatType = actualTargetCombatType;
      pvp.pendingPrayerTargetCombatType = null;
      pvp.pendingPrayerTargetCombatTypeAt = 0;
      return actualTargetCombatType;
    }
    if (reactionMaxMs <= 0) {
      pvp.observedPrayerTargetCombatType = actualTargetCombatType;
      pvp.pendingPrayerTargetCombatType = null;
      pvp.pendingPrayerTargetCombatTypeAt = 0;
      return actualTargetCombatType;
    }

    if (actualTargetCombatType === observedCombatType) {
      pvp.pendingPrayerTargetCombatType = null;
      pvp.pendingPrayerTargetCombatTypeAt = 0;
      return observedCombatType;
    }

    const pendingCombatType = normalizeCombatType(pvp.pendingPrayerTargetCombatType);
    if (
      pendingCombatType !== actualTargetCombatType ||
      Number(pvp.pendingPrayerTargetCombatTypeAt ?? 0) <= 0
    ) {
      pvp.pendingPrayerTargetCombatType = actualTargetCombatType;
      pvp.pendingPrayerTargetCombatTypeAt =
        nowMs + randomInRange(reactionMinMs, reactionMaxMs);
      return observedCombatType;
    }

    if (nowMs >= Number(pvp.pendingPrayerTargetCombatTypeAt ?? 0)) {
      pvp.observedPrayerTargetCombatType = pendingCombatType;
      pvp.pendingPrayerTargetCombatType = null;
      pvp.pendingPrayerTargetCombatTypeAt = 0;
      return pendingCombatType;
    }

    return observedCombatType;
  }

  resolveNextPrayerReviewAt(nowMs, baseMinMs, baseMaxMs, isStable, pendingTargetCombatTypeAt = 0) {
    const nextReviewAt =
      nowMs +
      randomInRange(
        isStable ? Math.max(baseMinMs + 200, Math.floor(baseMinMs * 2)) : baseMinMs,
        isStable ? Math.max(baseMaxMs + 400, Math.floor(baseMaxMs * 2)) : baseMaxMs
      );
    const pendingReviewAt = Number(pendingTargetCombatTypeAt ?? 0);
    if (pendingReviewAt > nowMs) {
      return Math.min(nextReviewAt, pendingReviewAt);
    }
    return nextReviewAt;
  }

  reviewPrayers(player, state, target, nowMs, profile = null) {
    const pvp = state?.pvp;
    const resolvedProfile = profile ?? this.getProfile?.(state) ?? null;
    if (!player || !pvp || !target || !resolvedProfile) {
      return false;
    }

    const basePrayerReviewMinMs = Number(resolvedProfile?.prayerReviewMs?.min ?? 1200);
    const basePrayerReviewMaxMs = Number(resolvedProfile?.prayerReviewMs?.max ?? 2400);

    this.reviewItemProtection(player, state, target);
    const confidenceTier = Number(resolvedProfile?.confidenceTier ?? 0);
    const smiteOnly = usesSmiteOnlyPrayers(player, state);
    // Novices only protect items, with Smite also available at Smite-only sites.
    // Tiers below veteran lean on targetStyleReactionTicks
    // so they switch late rather than reading the style instantly.
    if (confidenceTier < 2 && !smiteOnly) {
      pvp.nextPrayerReviewAt =
        nowMs + randomInRange(basePrayerReviewMinMs, basePrayerReviewMaxMs);
      return false;
    }

    const combatSnapshot = getPvpCombatSnapshot(player, state, nowMs);
    const playerCombatType =
      combatSnapshot?.currentCombatType ??
      resolveCurrentCombatType(player, server().read.weaponInterface(player), getWeaponId(player));
    const targetUsername = server().read.name(target);
    const targetCombatType = this.resolveObservedTargetCombatType(
      state,
      target,
      nowMs,
      resolvedProfile
    );
    const smiting = (smiteOnly || this.shouldSmite(state, target, resolvedProfile, targetUsername)) &&
      server().queries.canPray(player, PRAYERS.SMITE);
    const desiredProtectionPrayer = smiting ? PRAYERS.SMITE : smiteOnly ? null : this.resolveProtectionPrayer(
      player,
      target,
      confidenceTier,
      targetCombatType
    );
    const flickPrayers = confidenceTier >= 3;
    const protectionStable =
      desiredProtectionPrayer != null
        ? pvp.cachedProtectionPrayerId === desiredProtectionPrayer &&
          pvp.cachedPrayerTargetCombatType === targetCombatType &&
          pvp.cachedPrayerTargetUsername === targetUsername &&
          isPrayerActive(player, desiredProtectionPrayer) &&
          !hasOtherActivePrayer(player, OVERHEAD_PRAYERS, desiredProtectionPrayer)
        : !hasOtherActivePrayer(player, OVERHEAD_PRAYERS);
    const shouldRefreshProtectionPrayers = !protectionStable;
    if (desiredProtectionPrayer != null) {
      if (shouldRefreshProtectionPrayers) {
        activateFirstAvailablePrayer(player, [desiredProtectionPrayer]);
        deactivatePrayerSet(player, OVERHEAD_PRAYERS, desiredProtectionPrayer);
      }
    } else {
      if (shouldRefreshProtectionPrayers) {
        deactivatePrayerSet(player, OVERHEAD_PRAYERS);
      }
    }

    const offensivePrayerIds =
      confidenceTier < 2 || (flickPrayers && !server().queries.attackReadyIn(player, 1))
        ? []
        : this.resolveOffensivePrayerPriority(state, playerCombatType);
    const preferredOffensivePrayer = offensivePrayerIds[0] ?? null;
    const offensiveStable =
      preferredOffensivePrayer == null
        ? !hasOtherActivePrayer(player, MANAGED_OFFENSIVE_PRAYERS)
        : pvp.cachedOffensivePrayerId === preferredOffensivePrayer &&
          pvp.cachedPrayerPlayerCombatType === playerCombatType &&
          isPrayerActive(player, preferredOffensivePrayer) &&
          !hasOtherActivePrayer(player, MANAGED_OFFENSIVE_PRAYERS, preferredOffensivePrayer);
    const shouldRefreshOffensivePrayers = !offensiveStable;
    let activatedOffensivePrayer = pvp.cachedOffensivePrayerId ?? null;
    if (shouldRefreshOffensivePrayers) {
      activatedOffensivePrayer = activateFirstAvailablePrayer(player, offensivePrayerIds);
      if (activatedOffensivePrayer != null) {
        deactivatePrayerSet(player, MANAGED_OFFENSIVE_PRAYERS, activatedOffensivePrayer);
      } else {
        deactivatePrayerSet(player, MANAGED_OFFENSIVE_PRAYERS);
      }
    }
    pvp.cachedProtectionPrayerId = desiredProtectionPrayer;
    pvp.cachedOffensivePrayerId = activatedOffensivePrayer ?? null;
    pvp.cachedPrayerTargetCombatType = targetCombatType;
    pvp.cachedPrayerPlayerCombatType = playerCombatType;
    pvp.cachedPrayerTargetUsername = targetUsername;
    pvp.nextPrayerReviewAt = this.resolveNextPrayerReviewAt(
      nowMs,
      basePrayerReviewMinMs,
      basePrayerReviewMaxMs,
      protectionStable && offensiveStable,
      pvp.pendingPrayerTargetCombatTypeAt
    );
    return true;
  }

  reviewItemProtection(player, state, target) {
    const pvp = state.pvp;
    const S = server();
    const targetUsername = S.read.name(target);
    if (pvp.protectItemTargetUsername !== targetUsername || pvp.protectItemWanted === undefined) {
      const carriedItems = [...S.read.equipment(player), ...S.read.inventory(player)];
      const valuableItem = carriedItems.some((item) =>
        (data().item(item?.id ?? -1)?.value ?? 0) >= VALUABLE_GEAR_VALUE);
      pvp.protectItemWanted = Math.random() < (valuableItem ? 0.5 : 0.4);
      pvp.protectItemTargetUsername = targetUsername;
    }
    if (pvp.protectItemWanted) {
      activateFirstAvailablePrayer(player, [PRAYERS.PROTECT_ITEM]);
    } else {
      deactivatePrayerSet(player, [PRAYERS.PROTECT_ITEM]);
    }
  }

  /**
   * Smite is worth the overhead only while the opponent is protecting an item and is
   * risking enough for the drain to matter (issue #441). The choice sticks for that
   * target until they stop protecting the item or stop risking.
   */
  shouldSmite(state, target, profile, targetUsername) {
    const pvp = state?.pvp;
    if (!pvp || !target || !targetUsername || Number(profile?.confidenceTier ?? 0) < 2) {
      return false;
    }
    const protectsItem = server().read.prayerActive(target, PRAYERS.PROTECT_ITEM);
    const smiteWanted =
      protectsItem && equipmentGrandExchangeValue(target) >= VALUABLE_GEAR_VALUE;
    if (!smiteWanted) {
      pvp.smiteTargetUsername = null;
      pvp.smiteActive = false;
      return false;
    }
    if (pvp.smiteTargetUsername !== targetUsername) {
      pvp.smiteTargetUsername = targetUsername;
      pvp.smiteActive = Math.random() <= Number(profile?.smiteUseChance ?? 0);
    }
    return pvp.smiteActive === true;
  }

  resolveProtectionPrayer(player, target, confidenceTier, targetMethodType = null) {
    if (!STYLES.has(targetMethodType)) {
      return null;
    }

    const S = server();
    const targetIsThreatening =
      S.read.target(target) === player ||
      S.read.attacker(target) === player ||
      S.read.target(player) === target ||
      S.read.attacker(player) === target;
    if (!targetIsThreatening && confidenceTier < 4) {
      return null;
    }

    return data().protectingPrayer(targetMethodType);
  }

  resolveOffensivePrayerPriority(state, combatType) {
    if (combatType === "ranged") {
      return RANGED_OFFENSIVE_PRAYERS;
    }
    if (combatType === "magic") {
      return MAGIC_OFFENSIVE_PRAYERS;
    }
    if (combatType === "melee") {
      return MELEE_OFFENSIVE_PRAYERS;
    }

    const preferredStyle = state?.pvp?.preferredCombatStyle;
    if (preferredStyle === "range") {
      return RANGED_OFFENSIVE_PRAYERS;
    }
    if (preferredStyle === "hybrid") {
      return HYBRID_OFFENSIVE_PRAYERS;
    }
    return MELEE_OFFENSIVE_PRAYERS;
  }

  shouldForcePrayerSync(player, state, target, nowMs, forcedCombatType = null) {
    const pvp = state?.pvp;
    if (!player || !pvp || !target) {
      return false;
    }
    if (nowMs >= Number(pvp.nextPrayerReviewAt ?? 0)) {
      return true;
    }
    if (
      STYLES.has(forcedCombatType) &&
      pvp.cachedPrayerPlayerCombatType !== forcedCombatType
    ) {
      return true;
    }
    const targetCombatType = this.resolveObservedTargetCombatType(
      state,
      target,
      nowMs,
      this.getProfile?.(state) ?? null
    );
    return pvp.cachedPrayerTargetCombatType !== targetCombatType;
  }

  forcePrayerSync(player, state, target, nowMs, profile = null) {
    if (!player || !state || !target) {
      return false;
    }
    return this.reviewPrayers(player, state, target, nowMs, profile);
  }

  drinkPrayerPotion(player, profile) {
    const S = server();
    const maxPrayer = S.read.maxLevel(player, "prayer");
    if (maxPrayer <= 1 ||
        S.read.level(player, "prayer") > Math.floor(maxPrayer * Number(profile?.restoreAtPrayerRatio ?? 0.15)) ||
        S.read.onCooldown(player, "potion")) return false;
    const slot = S.read.inventory(player).findIndex((item) =>
      ["Super restore", "Prayer potion", "Sanfew serum"].includes(data().potionName(item?.id)));
    if (slot < 0) return false;
    const itemId = S.read.inventory(player)[slot].id;
    PvpEffects.itemAction(player, itemId, slot);
    return S.read.inventory(player)[slot]?.id !== itemId;
  }

  drinkStartCombatPotion(player, state) {
    const pvp = state?.pvp;
    if (!player || !pvp || pvp.startCombatPotionsReady === true) {
      return false;
    }

    const S = server();
    const usedPotionNames = pvp.startCombatPotionNames ?? [];
    const potion = S.read.inventory(player)
      .map((item, slot) => ({ item, slot, name: data().potionName(item?.id) }))
      .find(({ name }) => START_COMBAT_POTION_NAMES.has(name) && !usedPotionNames.includes(name));

    if (!potion) {
      pvp.startCombatPotionsReady = true;
      return false;
    }
    if (S.read.onCooldown(player, "potion")) {
      return true;
    }

    const itemId = potion.item.id;
    const handled = PvpEffects.itemAction(player, itemId, potion.slot);
    const replaced = S.read.inventory(player)[potion.slot]?.id !== itemId;
    if (handled && replaced) {
      pvp.startCombatPotionNames = [...usedPotionNames, potion.name];
      return true;
    }
    return false;
  }

  tick(context) {
    const { player, state, nowMs, target } = context ?? {};
    const pvp = state?.pvp;
    if (!player || !state || !pvp || !target) {
      return "failure";
    }
    const S = server();
    const committedToTarget =
      S.read.target(player) === target ||
      S.read.attacker(player) === target;
    const shouldApproachTarget = committedToTarget || S.queries.canAttack(player, target);
    if (!shouldApproachTarget) {
      clearApproachForTarget(player, target);
      pvp.nextActionAt = Math.max(Number(pvp.nextActionAt ?? 0), nowMs + 600);
      this.setPhase?.(state, this.pvpPhase?.SEEKING ?? "seeking");
      return "running";
    }

    const profile = this.getProfile?.(state) ?? null;
    this.reviewItemProtection(player, state, target);
    if (this.drinkPrayerPotion(player, profile) || this.drinkStartCombatPotion(player, state)) {
      this.setPhase?.(state, this.pvpPhase?.COMBAT ?? "combat");
      this.scheduleCombatAction?.(state, nowMs);
      return "running";
    }
    if (Number(profile?.confidenceTier ?? 0) >= 3) {
      server().queries.measure("bot.pvp.combat_execution.prayer_flick", () =>
        this.reviewPrayers(player, state, target, nowMs, profile)
      );
    }
    server().queries.measure("bot.pvp.combat_execution.spec", () =>
      this.maybeUseSpecialAttack?.({
        player,
        state,
        nowMs,
        target,
        profile,
        scheduleSpecReview: this.scheduleSpecReview,
      })
    );
    const pressureResult = server().queries.measure(
      "bot.pvp.combat_execution.pressure_script",
      () =>
        this.maybeRunPressureCombatScript?.({
          player,
          state,
          nowMs,
          target,
          profile,
          scheduleCombatAction: this.scheduleCombatAction,
          scheduleFreezeReview: this.scheduleFreezeReview,
        })
    );
    if (pressureResult?.handled === true) {
      if (
        this.shouldForcePrayerSync(
          player,
          state,
          target,
          nowMs,
          pressureResult?.forcedCombatType ?? null
        )
      ) {
        server().queries.measure("bot.pvp.combat_execution.prayer_review", () =>
          this.forcePrayerSync(player, state, target, nowMs, profile)
        );
      }
      this.setPhase?.(state, this.pvpPhase?.COMBAT ?? "combat");
      if (nowMs >= (pvp.nextTargetReviewAt ?? 0)) {
        this.scheduleReviewTimers?.(state, nowMs);
      }
      return "running";
    }
    server().queries.measure("bot.pvp.combat_execution.combat_sync_or_reissue", () =>
      server().queries.measure("bot.pvp.combat_sync.switchback", () =>
        this.maybeSwitchBackToPrimaryWeapon?.({
          player,
          state,
          nowMs,
        })
      )
    );
    if (nowMs >= Number(pvp.nextPrayerReviewAt ?? 0)) {
      server().queries.measure("bot.pvp.combat_execution.prayer_review", () =>
        this.reviewPrayers(player, state, target, nowMs, profile)
      );
    }

    if (nowMs < (pvp.nextActionAt ?? 0)) {
      this.setPhase?.(state, this.pvpPhase?.COMBAT ?? "combat");
      return "running";
    }

    server().queries.measure("bot.pvp.combat_execution.combat_sync_or_reissue", () =>
      server().queries.measure("bot.pvp.combat_sync.attack_reissue", () => {
        if (!S.queries.canAttack(player, target)) {
          clearApproachForTarget(player, target);
          return;
        }

        if (S.read.target(player) !== target) {
          PvpEffects.attack(player, target);
        }
      })
    );

    this.setPhase?.(state, this.pvpPhase?.COMBAT ?? "combat");
    this.scheduleCombatAction?.(state, nowMs);
    if (nowMs >= (pvp.nextTargetReviewAt ?? 0)) {
      this.scheduleReviewTimers?.(state, nowMs);
    }
    return "running";
  }
}

module.exports = {
  PvpCombatExecutionNode,
};
