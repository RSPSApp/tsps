"use strict";

const PvpEffects = require("./PvpEffects.BotScripts");

const { equipStyleGear } = require("./PvpCombatRuntimeCache.BotScripts");

const { getPvpProfile } = require("./PvpAssignment.BotScripts");
const { randomInRange, server, data, tileDistance } = require("./Game.BotScripts");
const {
  getAmmoId,
  getPvpCombatSnapshot,
  getWeaponId,
  invalidatePvpCombatSnapshot,
  resolveInventorySlotByItemId,
  SUPPORTED_SPEC_WEAPONS,
  SUPPORTED_KO_WEAPONS,
  COMBAT_ITEM_IDS,
} = require("./PvpCombatRuntimeCache.BotScripts");

const POST_SPEC_SWITCHBACK_DELAY_MIN_MS = 700;
const POST_SPEC_SWITCHBACK_DELAY_MAX_MS = 1300;
const ONE_TICK_ATTACK_WINDOW_TICKS = 2;
const ONE_TICK_FAST_CHECK_COOLDOWN_MS = 450;
const SWITCHBACK_RETRY_COOLDOWN_MS = 450;
// A bot that pulls its KO weapon out keeps it only while a KO looks possible; after
// this long without the fight ending it stows the weapon and goes back to the main
// DPS weapon (issue #441).
const SPEC_WEAPON_HOLD_MIN_MS = 15000;
const SPEC_WEAPON_HOLD_MAX_MS = 20000;

function markSpecUsed(pvp, nowMs) {
  pvp.lastSpecAt = nowMs;
  pvp.specSwitchbackAt =
    nowMs + randomInRange(POST_SPEC_SWITCHBACK_DELAY_MIN_MS, POST_SPEC_SWITCHBACK_DELAY_MAX_MS);
  pvp.nextSwitchbackCheckAt = pvp.specSwitchbackAt;
}

/**
 * Tracks how long the bot has been holding a non-primary spec weapon and returns true
 * once it should give up and stow it. Call every combat tick before switching back.
 */
function trackSpecWeaponHold(pvp, player, nowMs) {
  const currentWeaponId = getWeaponId(player);
  const primaryWeaponId = Number(pvp?.generatedPrimaryWeaponId ?? -1);
  const holdingSpecWeapon =
    currentWeaponId > 0 &&
    currentWeaponId !== primaryWeaponId &&
    SUPPORTED_KO_WEAPONS.includes(currentWeaponId);
  if (!holdingSpecWeapon) {
    pvp.heldSpecWeaponId = 0;
    pvp.specWeaponStowAt = 0;
    return false;
  }
  if (pvp.heldSpecWeaponId !== currentWeaponId) {
    pvp.heldSpecWeaponId = currentWeaponId;
    pvp.specWeaponStowAt = nowMs + randomInRange(SPEC_WEAPON_HOLD_MIN_MS, SPEC_WEAPON_HOLD_MAX_MS);
    return false;
  }
  return nowMs >= Number(pvp.specWeaponStowAt ?? 0);
}

// A special is sdk.data.special's record: { style, drain, strengthMultiplier, finisherDamageMultiplier }.
function getSpecialForWeaponId(weaponId) {
  return data().special(weaponId);
}

function getOwnHpRatio(player) {
  const current = Math.max(0, server().client.read.hitpoints(player));
  const max = Math.max(1, server().client.read.maxLevel(player, "hitpoints"));
  return current / max;
}

function isSpecFinisher(player, target, state, special, weaponId) {
  if (!special || !target) return false;
  const S = server();
  // The target's hitpoints as a player judges them: its health bar times a hitpoints level like its own.
  const hp = Math.ceil(S.client.read.healthRatio(target) * Math.max(1, S.client.read.maxLevel(player, "hitpoints")));
  if (hp === 0) return false;
  const type = special.style;
  const bonusIndex = type === "melee" ? 0 : type === "ranged" ? 1 : 2;
  const weapon = data().item(weaponId);
  const bonusFor = (id) => id > 0 ? Number(data().item(id)?.bonuses?.[10 + bonusIndex] ?? 0) : 0;
  const currentBonus = S.client.queries.strengthBonus(player, type);
  let projectedBonus = currentBonus;
  if (getWeaponId(player) !== weaponId) {
    projectedBonus += bonusFor(weaponId) - bonusFor(getWeaponId(player));
    if (weapon?.twoHanded) projectedBonus -= bonusFor(S.client.read.equipment(player)[data().slots.shield]?.id ?? -1);
  }
  const ammoId = Number(state?.pvp?.generatedSpecAmmoId ?? -1);
  if (type === "ranged" && ammoId > 0) {
    projectedBonus += bonusFor(ammoId) - bonusFor(getAmmoId(player));
  }
  let maxHit;
  if (type === "magic") {
    if (weaponId !== COMBAT_ITEM_IDS.magicFinisherWeapon) return false;
    maxHit = S.client.queries.maxHit(player, "volatile") * (1 + projectedBonus / 100);
  } else {
    const base = S.client.queries.maxHit(player, type);
    // ponytail: approximate switched gear from the existing max hit; set effects and
    // rounding can differ. Use a full equipment projection if exact prediction is needed.
    maxHit = Math.max(0, (base - 0.5) * Math.max(0, projectedBonus + 64) /
      Math.max(1, currentBonus + 64) + 0.5) * special.strengthMultiplier;
  }
  maxHit *= special.finisherDamageMultiplier;
  // A plausible high roll, not a guaranteed maximum; delayed godsword damage is excluded.
  return hp <= Math.floor(maxHit * 0.75);
}

function isVeteranOrEliteProfile(profile) {
  return profile?.id === "veteran" || profile?.id === "elite";
}

function isWithinMeleeRange(player, target) {
  const playerLoc = player ? server().client.read.location(player) : null;
  const targetLoc = target ? server().client.read.location(target) : null;
  if (!playerLoc || !targetLoc) {
    return false;
  }
  if (playerLoc.z !== targetLoc.z) {
    return false;
  }
  return tileDistance(playerLoc, targetLoc) <= 1;
}

function resolveInventoryWeapon(player, weaponId, snapshot = null) {
  if (!player || !Number.isInteger(weaponId) || weaponId <= 0) {
    return null;
  }
  const slot = resolveInventorySlotByItemId(player, weaponId, snapshot);
  if (slot < 0) {
    return null;
  }
  return {
    weaponId,
    slot,
    special: getSpecialForWeaponId(weaponId),
  };
}

function resolveInventorySpecWeapon(player, state, snapshot = null) {
  const cachedPreferred = snapshot?.preferredSpecCandidate ?? null;
  const preferredSlot = resolveInventorySlotByItemId(
    player,
    cachedPreferred?.weaponId ?? -1,
    snapshot,
    cachedPreferred?.slot ?? -1
  );
  if (preferredSlot >= 0) {
    return {
      weaponId: cachedPreferred.weaponId,
      slot: preferredSlot,
      special: getSpecialForWeaponId(cachedPreferred.weaponId),
    };
  }
  const cachedFallback = snapshot?.fallbackSpecCandidate ?? null;
  const fallbackSlot = resolveInventorySlotByItemId(
    player,
    cachedFallback?.weaponId ?? -1,
    snapshot,
    cachedFallback?.slot ?? -1
  );
  if (fallbackSlot >= 0) {
    return {
      weaponId: cachedFallback.weaponId,
      slot: fallbackSlot,
      special: getSpecialForWeaponId(cachedFallback.weaponId),
    };
  }
  if (!player) {
    return null;
  }
  for (const weaponId of SUPPORTED_SPEC_WEAPONS) {
    const slot = resolveInventorySlotByItemId(player, weaponId);
    if (slot >= 0) {
      return { weaponId, slot, special: getSpecialForWeaponId(weaponId) };
    }
  }
  return null;
}

function shouldPressureSpec(player, state, profile) {
  const ownHpRatio = getOwnHpRatio(player);
  if (ownHpRatio > Number(profile?.specPressureHpRatio ?? 0.3)) {
    return false;
  }
  const lastTaken = Number(state?.pvp?.lastDamageTakenAt ?? 0);
  return lastTaken > 0;
}

function canSpecTarget(player, target, special) {
  if (!target || !special) return false;
  const S = server();
  if (S.client.read.healthRatio(target) <= 0) return false;
  const protection = data().protectingPrayer(special.style);
  return !S.client.read.prayerActive(target, protection) && S.client.read.specialEnergy(player) >= special.drain;
}

function shouldUseSpecNow(player, target, state, profile, special, weaponId) {
  if (!canSpecTarget(player, target, special)) return false;
  const finisher = isSpecFinisher(player, target, state, special, weaponId);
  const reliability = Number(profile?.specUseChance ?? 0.3);
  const chance = finisher ? Math.min(0.995, reliability + 0.08) :
    reliability * (shouldPressureSpec(player, state, profile) ? 0.3 : 0.15);
  return Math.random() <= chance;
}

function equipWeaponFromInventory(player, state, slot, weaponId) {
  if (slot < 0 || weaponId <= 0 || !PvpEffects.equip(player, weaponId, slot)) return false;
  invalidatePvpCombatSnapshot(state);
  return true;
}

function equipAmmoFromInventory(player, state, ammoId, snapshot = null) {
  if (!player || !Number.isInteger(ammoId) || ammoId <= 0) {
    return false;
  }
  if (getAmmoId(player) === ammoId) {
    return true;
  }
  const slot = resolveInventorySlotByItemId(player, ammoId, snapshot);
  if (slot < 0) {
    return false;
  }
  if (!PvpEffects.equip(player, ammoId, slot)) return false;
  invalidatePvpCombatSnapshot(state);
  return true;
}

function switchBackToPrimaryWeapon(player, state, snapshot = null) {
  const primaryWeaponId = Number(state?.pvp?.generatedPrimaryWeaponId ?? -1);
  if (primaryWeaponId <= 0 || getWeaponId(player) === primaryWeaponId) {
    return false;
  }
  const slot = resolveInventorySlotByItemId(player, primaryWeaponId, snapshot);
  if (slot < 0) {
    return false;
  }
  const switched = equipWeaponFromInventory(player, state, slot, primaryWeaponId);
  if (!switched) {
    return false;
  }
  const primaryAmmoId = Number(state?.pvp?.generatedPrimaryAmmoId ?? -1);
  if (primaryAmmoId > 0) {
    equipAmmoFromInventory(player, state, primaryAmmoId, snapshot);
  }
  return true;
}

function maybeSwitchBackToPrimaryWeapon(context) {
  const { player, state, nowMs } = context ?? {};
  const pvp = state?.pvp;
  if (!player || !pvp) {
    return false;
  }
  const currentWeaponId = getWeaponId(player);
  const primaryWeaponId = Number(pvp.generatedPrimaryWeaponId ?? -1);
  if (
    currentWeaponId <= 0 ||
    primaryWeaponId <= 0 ||
    currentWeaponId === primaryWeaponId ||
    !SUPPORTED_KO_WEAPONS.includes(currentWeaponId)
  ) {
    pvp.heldSpecWeaponId = 0;
    pvp.specWeaponStowAt = 0;
    pvp.nextSwitchbackCheckAt = 0;
    return false;
  }
  const stowDue = trackSpecWeaponHold(pvp, player, nowMs);
  if (nowMs < Number(pvp.nextSwitchbackCheckAt ?? 0)) {
    return false;
  }
  if (server().client.read.specialActive(player) && !stowDue) {
    pvp.nextSwitchbackCheckAt = nowMs + SWITCHBACK_RETRY_COOLDOWN_MS;
    return false;
  }
  const earliestSwitchbackAt =
    Number(pvp.specSwitchbackAt ?? 0) ||
    Number(pvp.lastSpecAt ?? 0) + POST_SPEC_SWITCHBACK_DELAY_MIN_MS;
  if (!stowDue && nowMs < earliestSwitchbackAt) {
    pvp.nextSwitchbackCheckAt = earliestSwitchbackAt;
    return false;
  }
  const attackWindowOpen = server().client.queries.attackReadyIn(player, 1);
  if (!attackWindowOpen) {
    pvp.nextSwitchbackCheckAt = nowMs + SWITCHBACK_RETRY_COOLDOWN_MS;
    return false;
  }
  const combatSnapshot = getPvpCombatSnapshot(player, state, nowMs);
  const switched = switchBackToPrimaryWeapon(player, state, combatSnapshot);
  if (switched) {
    pvp.heldSpecWeaponId = 0;
    pvp.specWeaponStowAt = 0;
  }
  pvp.nextSwitchbackCheckAt = switched ? 0 : nowMs + SWITCHBACK_RETRY_COOLDOWN_MS;
  return switched;
}

// Equipment clicks are processed after the script turn. Keep the decision until the
// client sees the weapon, without rolling again or letting a style switch replace it.
function queueSpecSwitch(context, candidate, snapshot) {
  const { player, state, target, nowMs } = context;
  if (!equipWeaponFromInventory(player, state, candidate.slot, candidate.weaponId)) return false;
  const ammoId = candidate.special.style === "ranged" ? state.pvp.generatedSpecAmmoId : 0;
  if (ammoId > 0) equipAmmoFromInventory(player, state, ammoId, snapshot);
  state.pvp.pendingSpec = { weaponId: candidate.weaponId, ammoId, target, until: nowMs + 3 * data().tickMs };
  return true;
}

function activateSpecial(context, special) {
  const { player, target, state, nowMs, scheduleSpecReview } = context;
  const S = server();
  if (!canSpecTarget(player, target, special) || !S.client.queries.canAttack(player, target)) return false;
  if (!S.client.read.specialActive(player)) {
    equipStyleGear(player, special.style);
    if (S.client.read.autocastSpell(player) != null) S.client.read.client(player).client.write.autocastOff();
    PvpEffects.specialAttack(player);
  }
  // Equipping clears the previous attack. The special and Attack clicks queue in order.
  PvpEffects.attack(player, target);
  // Quick Smash can follow on the next tick, but only after the first swing really spent 50%.
  const weaponId = getWeaponId(player);
  if (weaponId === COMBAT_ITEM_IDS.ornateMaul && S.client.read.specialEnergy(player) === 100 &&
      Math.random() < (context.profile?.specUseChance ?? 0.3)) {
    state.pvp.pendingSpec = { weaponId, target, until: nowMs + data().tickMs, secondSmash: true };
  }
  markSpecUsed(state.pvp, nowMs);
  scheduleSpecReview?.(state, nowMs);
  return true;
}

function maybeUseOneTickAttack(context, profile) {
  const { player, state, target, nowMs } = context ?? {};
  const pvp = state?.pvp;
  if (!player || !pvp || !target || !isVeteranOrEliteProfile(profile)) {
    return false;
  }

  const cooldownMs = Math.max(600, Number(profile?.oneTickCooldownMs ?? 3000));
  if (nowMs < Number(pvp.lastOneTickAt ?? 0) + cooldownMs) {
    return false;
  }
  const attackWindowOpen = server().client.queries.attackReadyIn(player, ONE_TICK_ATTACK_WINDOW_TICKS);
  if (!attackWindowOpen) {
    if (nowMs >= Number(pvp.nextOneTickCheckAt ?? 0)) {
      pvp.nextOneTickCheckAt = nowMs + ONE_TICK_FAST_CHECK_COOLDOWN_MS;
    }
    return false;
  }
  if (nowMs < Number(pvp.nextOneTickCheckAt ?? 0)) {
    return false;
  }
  pvp.nextOneTickCheckAt = nowMs + ONE_TICK_FAST_CHECK_COOLDOWN_MS;

  const combatSnapshot = getPvpCombatSnapshot(player, state, nowMs);
  const oneTickBaseChance = Number(profile?.oneTickUseChance ?? 0);
  const gmaulChance = Math.min(
    0.98,
    oneTickBaseChance + Number(profile?.oneTickGmaulChance ?? 0)
  );
  const { oneTickWeapon, ornateMaul } = COMBAT_ITEM_IDS;
  const weaponId = getWeaponId(player);
  const gmaulCandidate = weaponId === ornateMaul || weaponId === oneTickWeapon
    ? { weaponId, slot: -1, special: getSpecialForWeaponId(weaponId) }
    : resolveInventoryWeapon(player, ornateMaul, combatSnapshot) ??
      resolveInventoryWeapon(player, oneTickWeapon, combatSnapshot);

  if (
    gmaulCandidate &&
    shouldUseSpecNow(player, target, state, profile, gmaulCandidate.special, gmaulCandidate.weaponId) &&
    isWithinMeleeRange(player, target) &&
    Math.random() <= Math.max(0.05, gmaulChance)
  ) {
    const queued = gmaulCandidate.slot >= 0
      ? queueSpecSwitch(context, gmaulCandidate, combatSnapshot)
      : activateSpecial(context, gmaulCandidate.special);
    if (queued) pvp.lastOneTickAt = nowMs;
    return queued;
  }

  const inventorySpec = resolveInventorySpecWeapon(player, state, combatSnapshot);
  if (!inventorySpec || inventorySpec.weaponId === oneTickWeapon || inventorySpec.weaponId === ornateMaul) {
    return false;
  }
  if (!shouldUseSpecNow(player, target, state, profile, inventorySpec.special, inventorySpec.weaponId)) return false;
  if (server().client.read.specialEnergy(player) < Number(inventorySpec.special?.drain ?? 101)) {
    return false;
  }

  let switchChance = Number(profile?.oneTickSwitchChance ?? 0);
  if (isSpecFinisher(player, target, state, inventorySpec.special, inventorySpec.weaponId)) {
    switchChance += 0.12;
  }
  if (Math.random() > Math.max(0.05, Math.min(0.98, switchChance))) {
    return false;
  }

  if (!queueSpecSwitch(context, inventorySpec, combatSnapshot)) return false;
  pvp.lastOneTickAt = nowMs;
  return true;
}

function maybeUseSpecialAttack(context) {
  const { player, state, target, nowMs, scheduleSpecReview } = context ?? {};
  const pvp = state?.pvp;
  if (!player || !pvp || !target) {
    return false;
  }

  // Recheck queued specials even while the review timer is cooling down.
  const S = server();
  const pending = pvp.pendingSpec;
  if (pending) {
    pvp.pendingSpec = null;
    if (pending.target === target && nowMs <= pending.until &&
        getWeaponId(player) === pending.weaponId &&
        (!pending.secondSmash || (S.client.read.specialEnergy(player) === 50 && isWithinMeleeRange(player, target))) &&
        (!(pending.ammoId > 0) || getAmmoId(player) === pending.ammoId) &&
        activateSpecial(context, S.client.read.special(player))) return true;
  }
  if (!canSpecTarget(player, target, S.client.read.special(player)) &&
      S.client.read.specialActive(player)) {
    S.client.read.client(player).sendSpecialAttack();
  }

  // A held KO weapon is stowed once the hold expires, even while spec review is cooling
  // down or a pressure script owns the tick.
  const stowDue = trackSpecWeaponHold(pvp, player, nowMs);
  if (stowDue && S.client.queries.attackReadyIn(player, 1) && !S.client.read.specialActive(player)) {
    const stowSnapshot = getPvpCombatSnapshot(player, state, nowMs);
    if (switchBackToPrimaryWeapon(player, state, stowSnapshot)) {
      pvp.heldSpecWeaponId = 0;
      pvp.specWeaponStowAt = 0;
      scheduleSpecReview?.(state, nowMs);
      return true;
    }
  }

  if (!S.client.queries.attackReadyIn(player, 1)) return false;
  if (pvp.pressureAttackReviewed) return false;
  if (pvp.backstep && S.client.queries.attackDelay(player) > 1) return false;
  if (pvp.backstep) pvp.nextSpecReviewAt = 0;

  const profile = context?.profile ?? getPvpProfile(pvp.profileId);
  const canCheckOneTick =
    isVeteranOrEliteProfile(profile) &&
    nowMs >= Number(pvp.lastOneTickAt ?? 0) + Math.max(600, Number(profile?.oneTickCooldownMs ?? 3000)) &&
    nowMs >= Number(pvp.nextOneTickCheckAt ?? 0);
  if (canCheckOneTick && maybeUseOneTickAttack(context, profile)) {
    return true;
  }
  if (nowMs < Number(pvp.nextSpecReviewAt ?? 0)) {
    return false;
  }

  const currentWeaponId = getWeaponId(player);
  const currentSpecial = S.client.read.special(player) ?? getSpecialForWeaponId(currentWeaponId);

  if (shouldUseSpecNow(player, target, state, profile, currentSpecial, currentWeaponId)) {
    if (activateSpecial(context, currentSpecial)) return true;
  }

  const combatSnapshot = getPvpCombatSnapshot(player, state, nowMs);
  const inventorySpec = resolveInventorySpecWeapon(player, state, combatSnapshot);
  const switchChance = Number(profile?.specSwitchChance ?? 0.4);
  const finisher =
    inventorySpec && isSpecFinisher(player, target, state, inventorySpec.special, inventorySpec.weaponId);
  if (
    inventorySpec &&
    SUPPORTED_SPEC_WEAPONS.includes(inventorySpec.weaponId) &&
    (finisher || Math.random() <= switchChance) &&
    shouldUseSpecNow(player, target, state, profile, inventorySpec.special, inventorySpec.weaponId)
  ) {
    return queueSpecSwitch(context, inventorySpec, combatSnapshot);
  }

  if (
    currentWeaponId > 0 &&
    currentWeaponId !== Number(pvp.generatedPrimaryWeaponId ?? -1) &&
    currentSpecial &&
    !S.client.read.specialActive(player)
  ) {
    if (switchBackToPrimaryWeapon(player, state, combatSnapshot)) {
      scheduleSpecReview?.(state, nowMs);
      return true;
    }
  }

  scheduleSpecReview?.(state, nowMs);
  return false;
}

module.exports = {
  canSpecTarget,
  isSpecFinisher,
  resolveInventorySpecWeapon,
  trackSpecWeaponHold,
  maybeSwitchBackToPrimaryWeapon,
  maybeUseSpecialAttack,
};
