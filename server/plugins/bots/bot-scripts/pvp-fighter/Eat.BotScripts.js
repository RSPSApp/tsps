"use strict";

// Eating in a fight, as a player does: below its profile's line it eats (combo-eats at higher tiers), and a
// veteran or elite eats early when a hit as big as the biggest it has taken in this fight would kill it
// (tick-eating). On free-to-play it eats at a fixed line, waits one more hit unless low, and follows half
// a pizza with the next bite. It knows its hits from its own hitpoints dropping between turns.

const Gear = require("./Gear.BotScripts");

/** Free-to-play bots eat at 36 hitpoints (an F2P max hit is about 21): one more hit never leaves them at 3. */
const F2P_EAT_AT = 36;

/** The hitpoints it eats at: its profile's share of its maximum, or the free-to-play line. */
function eatThreshold(maxHp, eatAtHpRatio, f2p) {
  return f2p ? Math.min(F2P_EAT_AT, Math.max(1, maxHp - 1)) : Math.max(1, Math.ceil(maxHp * eatAtHpRatio));
}

/** Remembers its hitpoints between turns; the biggest hit taken in the fight it is in (forgotten out of combat). */
function noteHit(state, hp, engaged) {
  const last = state.lastHp;
  state.lastHp = hp;
  if (!engaged) return (state.biggestHit = 0);
  if (Number.isFinite(last) && hp < last) state.biggestHit = Math.max(state.biggestHit ?? 0, last - hp);
  return state.biggestHit ?? 0;
}

/**
 * Whether to eat now: `{ eat, tickEat, critical }`. `roll` is the random number for the tick-eat chance.
 * A pure decision, so its rules can be tested without a game.
 */
function decide({ hp, maxHp, profile, f2p = false, attacked, biggestHit, roll = Math.random() }) {
  const threshold = eatThreshold(maxHp, profile.eatAtHpRatio, f2p);
  const tickEat = !f2p && (profile.confidenceTier ?? 0) >= 3 && attacked && biggestHit > 0 && hp <= biggestHit && roll < (profile.tickEatChance ?? 0);
  const criticalAt = Math.max(1, Math.ceil(maxHp * Math.max(0.1, profile.eatAtHpRatio * 0.72)));
  const critical = tickEat || hp <= (f2p ? Math.min(24, criticalAt) : criticalAt);
  return { eat: tickEat || hp <= threshold, tickEat, critical, threshold };
}

/** The slots holding food. */
function foodSlots(sdk) {
  return sdk.client.read.inventory(sdk.client.read.self()).map((entry, slot) => (sdk.data.server.isFood(entry?.id) ? slot : -1)).filter((slot) => slot >= 0);
}

/** One look: eats if it should; true when it clicked food. */
function eat(sdk, state, profile, { f2p = false, nowMs }) {
  const read = sdk.client.read;
  const me = read.self();
  const hp = read.level(me, "hitpoints");
  const maxHp = read.maxLevel(me, "hitpoints");
  if (hp <= 0 || maxHp <= 0) return false;
  const attacked = !!read.attacker(me);
  const engaged = attacked || !!read.target(me);
  const biggestHit = noteHit(state, hp, engaged);
  const followUp = f2p && state.f2pFollowUp === true;
  const { eat: wants, critical } = decide({ hp, maxHp, profile, f2p, attacked, biggestHit });
  if (!wants && !followUp) {
    state.f2pWaiting = null;
    state.f2pFollowUp = false;
    return false;
  }
  if (f2p && !followUp && !critical) {
    // Free-to-play: once under the line it takes one more hit before eating, unless it is low.
    if (!engaged) state.f2pWaiting = null;
    else if (state.f2pWaiting == null) {
      state.f2pWaiting = hp;
      return false;
    } else if (hp >= state.f2pWaiting) return false;
  }
  const slots = foodSlots(sdk);
  if (!slots.length || sdk.client.queries.onCooldown(me, "stun")) {
    state.f2pFollowUp = false;
    return false;
  }
  const items = read.inventory(me);
  const bite = (slot) => sdk.data.server.foodBite(items[slot]?.id);
  const heal = (slot) => Number(bite(slot)?.food?.heal ?? 0);
  const plain = slots.find((slot) => !sdk.data.server.isComboFood(items[slot].id));
  const combo = slots.find((slot) => sdk.data.server.isComboFood(items[slot].id));
  const biggest = slots.reduce((best, slot) => (best === undefined || heal(slot) > heal(best) ? slot : best), undefined);
  const next = followUp ? biggest : plain;
  const ready = !sdk.client.queries.onCooldown(me, "food");
  // Between two bites it keeps its combo food for danger, or the karambwans go first and it dies holding sharks.
  const first = ready && next !== undefined ? next : critical || next === undefined ? combo : undefined;
  if (first === undefined || !Gear.use(sdk, first)) return false;
  state.f2pWaiting = null;
  let comboed = false;
  if ((profile.confidenceTier ?? 0) >= 3 && first !== combo && combo !== undefined && critical && Math.random() < (profile.comboEatChance ?? 0)) {
    comboed = Gear.use(sdk, combo);
  }
  const firstBite = bite(first);
  const fast = !!firstBite && sdk.data.server.eatDelay(firstBite.food, firstBite.bite) <= 1;
  state.f2pFollowUp = f2p && fast && critical && !comboed;
  state.lastAteAt = nowMs;
  return true;
}

module.exports = { eat, decide, eatThreshold, noteHit, foodSlots, F2P_EAT_AT };
