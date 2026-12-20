const PvpEffects = require("./PvpEffects.BotScripts");
const { getPvpProfile } = require("./PvpAssignment.BotScripts");
const { server, data } = require("./Game.BotScripts");
const { isF2pKit } = require("./PvpKits.BotScripts");
const { resolveBotNodeContext } = require("./NodeContext.BotScripts");

/**
 * F2P bots eat higher than their old flat 24. The pending gate below makes them take one
 * more hit before eating, and an F2P max hit is around 21 (rune 2h, ~90 Strength), so crossing at 24
 * could leave a bot eating at 3 HP — the "healing too low" report. Crossing at 36 puts the same wait
 * on roughly 23 HP for an average hit and no lower than 15 for a max one.
 */
const F2P_EAT_THRESHOLD = 36;

/** The HP a bot eats at: its profile's share of its max HP, or the free-to-play fixed line. */
function computeEatThreshold(maxHp, eatAtHpRatio, isF2p) {
  return isF2p
    ? Math.min(F2P_EAT_THRESHOLD, Math.max(1, maxHp - 1))
    : Math.max(1, Math.ceil(maxHp * eatAtHpRatio));
}

/** The inventory slots that hold food (items as sdk.inventory gives them). */
function findFoodSlots(items) {
  return items
    .map((item, slot) => (data().isFood(item?.id) ? slot : -1))
    .filter((slot) => slot >= 0);
}

/**
 * The biggest hit the bot has taken in the fight it is in, from its own hitpoints dropping between turns (the
 * hitsplats a client sees on itself). Forgotten once nobody is fighting it.
 */
function noteHitTaken(state, currentHp, engaged) {
  const pvp = state?.pvp;
  if (!pvp) return 0;
  const lastHp = Number(pvp.lastSeenHp);
  pvp.lastSeenHp = currentHp;
  if (!engaged) {
    pvp.biggestHitTaken = 0;
    return 0;
  }
  if (Number.isFinite(lastHp) && currentHp < lastHp) {
    pvp.biggestHitTaken = Math.max(Number(pvp.biggestHitTaken ?? 0), lastHp - currentHp);
  }
  return Number(pvp.biggestHitTaken ?? 0);
}

class EatFoodActionNode {
  constructor(botStatesByName, api, options = {}) {
    this.botStatesByName = botStatesByName;
    this.api = api;
    this.lowHpRatio = Math.max(0.05, Math.min(0.95, Number(options.lowHpRatio ?? 0.45)));
  }

  resolvePvpProfile(state) {
    if (state?.mode !== "pvp" || !state?.pvp) {
      return null;
    }
    return getPvpProfile(state.pvp.profileId);
  }

  getCachedPvpEatAtHpRatio(state) {
    const pvp = state?.pvp;
    if (!pvp) {
      return this.lowHpRatio;
    }
    const profileId = pvp.profileId ?? "standard";
    if (pvp.cachedEatAtHpRatioProfileId !== profileId) {
      pvp.cachedEatAtHpRatioProfileId = profileId;
      pvp.cachedEatAtHpRatio = Number(getPvpProfile(profileId)?.eatAtHpRatio ?? this.lowHpRatio);
    }
    return Number(pvp.cachedEatAtHpRatio ?? this.lowHpRatio);
  }

  tick(context) {
    const resolved = resolveBotNodeContext(context, this.botStatesByName, {
      requireNotBusy: false,
      requireNotInCombat: false,
      requireNoTraversalTransition: false,
    });
    if (!resolved) {
      return "failure";
    }

    const { player, state, nowMs } = resolved;
    const S = server();
    if (!state) {
      return "failure";
    }

    const currentHp = S.client.read.level(player, "hitpoints");
    const maxHp = S.client.read.maxLevel(player, "hitpoints");
    if (currentHp <= 0 || maxHp <= 0) {
      return "failure";
    }

    const pvpProfile = this.resolvePvpProfile(state);
    const isF2pPvp = state?.mode === "pvp" && isF2pKit(state.pvp?.kitId);
    const lowHpRatio = state?.mode === "pvp" ? this.getCachedPvpEatAtHpRatio(state) : this.lowHpRatio;
    const lowHpThreshold = computeEatThreshold(maxHp, lowHpRatio, isF2pPvp);
    // A one-tick bite was eaten last tick while still low, so the second half of a combo is due
    // now; the food timer has expired by this tick, which the pizza half's 1-tick delay allows.
    const followUp = isF2pPvp && state.pvp.f2pComboPending === true;
    // Veteran and elite bots can react to imminent lethal hits; weaker tiers watch current HP. A client
    // cannot see the hits queued on it, so, as a player does, it eats while someone is attacking it and
    // its hitpoints are no more than the biggest hit it has taken in this fight (it could be KO'd).
    const attacker = S.client.read.attacker(player);
    const biggestHit = noteHitTaken(state, currentHp, Boolean(attacker || S.client.read.target(player)));
    const tickEat = !isF2pPvp && Number(pvpProfile?.confidenceTier ?? 0) >= 3 &&
      Boolean(attacker) && biggestHit > 0 && currentHp <= biggestHit &&
      Math.random() < Number(pvpProfile.tickEatChance ?? 0);
    // Leave a KO window for F2P finishers. A high-HP veteran otherwise skips the wait at nearly 36 HP.
    const criticalHp = Math.max(1, Math.ceil(maxHp * Math.max(0.1, lowHpRatio * 0.72)));
    const lowEnough = tickEat || currentHp <= (isF2pPvp ? Math.min(24, criticalHp) : criticalHp);
    if (currentHp > lowHpThreshold && !tickEat) {
      if (isF2pPvp) {
        state.pvp.f2pFoodPending = false;
        state.pvp.f2pFoodPendingHp = null;
        // The heal took the bot clear of the threshold, so a queued follow-up is stale. Leaving it
        // would let a later fight skip the one-hit wait on its first crossing.
        state.pvp.f2pComboPending = false;
      }
      return "failure";
    }

    if (isF2pPvp) {
      const engaged = Boolean(S.client.read.target(player) || S.client.read.attacker(player));
      // A due follow-up skips the one-hit wait: it is the second half of a combo, not a new
      // reaction. Its flag is only cleared once a bite actually lands, since the same tick is
      // blocked by the food timer and clearing it there would lose the follow-up.
      // Critical HP uses the existing combo policy instead of waiting for another damaging hit.
      const waitsForAnotherHit = !followUp && !lowEnough;
      if (!engaged) {
        state.pvp.f2pFoodPending = false;
        state.pvp.f2pFoodPendingHp = null;
        state.pvp.f2pComboPending = false;
      } else if (waitsForAnotherHit && state.pvp.f2pFoodPending !== true) {
        state.pvp.f2pFoodPending = true;
        state.pvp.f2pFoodPendingHp = currentHp;
        return "failure";
      } else if (waitsForAnotherHit && currentHp >= Number(state.pvp.f2pFoodPendingHp ?? currentHp)) {
        return "failure";
      }
    }

    const foodSlots = findFoodSlots(S.client.read.inventory(player));
    state.virtualFoodChargesRemaining = foodSlots.length;
    if (!Number.isFinite(state.nextNoFoodLogAt)) {
      state.nextNoFoodLogAt = 0;
    }
    if (state.virtualFoodChargesRemaining <= 0) {
      // Nothing left to bite, so a queued follow-up has nothing to do.
      if (isF2pPvp) state.pvp.f2pComboPending = false;
      if ((nowMs ?? Date.now()) >= state.nextNoFoodLogAt) {
        S.client.read.log("bot_food_empty", {
          username: S.client.read.name(player),
          currentHp,
          maxHp,
          threshold: lowHpThreshold,
        });
        state.nextNoFoodLogAt = (nowMs ?? Date.now()) + 10000;
      }
      return "failure";
    }

    if (S.client.read.onCooldown(player, "stun")) return "failure";

    const items = S.client.read.inventory(player);
    const biteOf = (slot) => data().foodBite(items[slot]?.id);
    const healOf = (slot) => Number(biteOf(slot)?.food?.heal ?? 0);
    const normalSlot = foodSlots.find((slot) => !data().isComboFood(items[slot].id));
    const comboSlot = foodSlots.find((slot) => data().isComboFood(items[slot].id));
    // A follow-up bite takes the biggest heal left, so half a pizza is followed by a swordfish
    // rather than by the pizza's own other half.
    const biggestSlot = foodSlots.reduce(
      (best, slot) => (best === undefined || healOf(slot) > healOf(best) ? slot : best), undefined);
    const preferred = followUp && biggestSlot !== undefined ? biggestSlot : normalSlot;
    const firstSlot = !S.client.read.onCooldown(player, "food") && preferred !== undefined ? preferred : comboSlot;
    if (firstSlot === undefined) return "failure";
    const firstBite = biteOf(firstSlot);
    const firstIsFast = Boolean(firstBite) && data().eatDelay(firstBite.food, firstBite.bite) <= 1;

    // The click is eaten at the bot's turn, as a client's is, so the inventory still shows the food here: a click is a bite.
    const consume = (slot) => PvpEffects.itemAction(player, S.client.read.inventory(player)[slot]?.id, slot);
    if (!consume(firstSlot)) return "failure";
    if (isF2pPvp) {
      state.pvp.f2pFoodPending = false;
      state.pvp.f2pFoodPendingHp = null;
    }

    let comboEatTriggered = false;
    if (Number(pvpProfile?.confidenceTier ?? 0) >= 3 && firstSlot !== comboSlot && comboSlot !== undefined &&
        lowEnough && Math.random() < Number(pvpProfile.comboEatChance ?? 0)) {
      comboEatTriggered = consume(comboSlot);
      if (comboEatTriggered) state.pvp.lastComboEatAt = nowMs ?? Date.now();
    }
    // Half a pizza is a one-tick bite, so while the bot is still low the second food is queued for
    // the next tick. It cannot follow in this one: the bite still sets the food timer for 1 tick
    // and only a combo food has a timer of its own to eat through.
    if (isF2pPvp) state.pvp.f2pComboPending = Boolean(firstIsFast && lowEnough && !comboEatTriggered);
    state.virtualFoodChargesRemaining = findFoodSlots(S.client.read.inventory(player)).length;
    if (state?.pvp) state.pvp.lastFoodAt = nowMs ?? Date.now();
    S.client.read.log("bot_food_eat", {
      username: S.client.read.name(player),
      currentHp,
      nextHp: S.client.read.level(player, "hitpoints"),
      comboEatTriggered,
      chargesRemaining: state.virtualFoodChargesRemaining,
      maxHp,
      threshold: lowHpThreshold,
    });
    return "success";
  }
}

module.exports = {
  EatFoodActionNode,
  computeEatThreshold,
  noteHitTaken,
};
