"use strict";

/**
 * A vampyre held by the Retainer special attack (Rod of Ivandis and the flails,
 * plugins/combat/specials/Retainer.SpecialAttack.js). It turns into its held form, plays the hold
 * animation with spotanim burgh_hold_hit, stands still and does not attack until the hold ends.
 *
 * rsprox 391 t6997 and 2503 t222: the transformation, burgh_human_holding_capture_start (3550)
 * and burgh_hold_hit (606, delay 256, height 124) on the tick after the cast; 399 t51 the same with
 * myq3_juvinate_juvenile_holding_capture_start (4767). 391 t6127-t6142 (three hits) and 2503
 * t253-t259 (two hits): the held vampyre is hit and does not attack. The held form has no walk
 * animation in the cache.
 *
 * The hold lasts 50 ticks, the Wiki's "30 seconds" (Rod of Ivandis, revision 15397984). Ours: it
 * ends with no animation and no message, because no recording shows one end (the longest recorded
 * hold, 38 ticks, ends sooner) and only the Burgh held forms have an end animation in the cache.
 */
const Common = require("./Common.VampyreJuveniles");

const HOLD_TICKS = 50;
const HOLD_HIT_SPOTANIM = "burgh_hold_hit";
const HOLD_HIT_DELAY = 256;
const HOLD_HIT_HEIGHT = 124;

/** Held NPC -> its hold's token (the key of its timer). */
const holds = new WeakMap();
/** NPC -> the last tick a Retainer cast on it keeps it for its own hold, which lands the tick after the cast. */
const reserved = new WeakMap();

/** Stops a hold's timer and leaves the NPC as it is (Guthix balance takes it from here); false when it was not held. */
function cancel(npc) {
  const token = holds.get(npc);
  if (!token) return false;
  holds.delete(npc);
  Common.core().TaskManager.cancelTasks(token);
  return true;
}

/** Ends a hold: back to the base form, free to move. Nothing happens to an NPC no longer held. */
function release(npc) {
  if (!cancel(npc)) return;
  npc.getMovementQueue().setBlockMovement(false);
  if (Common.isHeld(npc)) npc.setNpcTransformationId(-1);
}

/** Whether `npc` can be held: a vampyre of the data in its own form (not held, not transformed otherwise), alive. */
function holdable(npc, member) {
  return member != null && npc.getId() === member.base && npc.isRegistered() && !npc.isDyingFunction()
    && !Common.isLeaving(npc);
}

/**
 * "vampyres:held-form" { npc, heldId }: the held form a Retainer would turn `npc` into, left null
 * when it cannot be held or another cast took it for a hold that has not landed yet.
 */
function heldForm(request) {
  const { npc } = request;
  const member = Common.memberOf(npc);
  if (!holdable(npc, member) || (reserved.get(npc) ?? -1) >= Common.core().World.getProcessCycle()) return;
  request.heldId = member.held;
}

/** "vampyres:reserve" { npc }: a Retainer was cast on `npc` this tick; no other cast takes it before its hold lands. */
function reserve({ npc }) {
  reserved.set(npc, Common.core().World.getProcessCycle() + 1);
}

/** "vampyres:hold" { player, npc, held }: holds `npc` now; `held` says whether it did. */
function hold(request) {
  const { npc } = request;
  const { Animation, CountdownTask, Graphic, CacheDefinitions, TaskManager } = Common.core();
  const member = Common.memberOf(npc);
  if (!holdable(npc, member)) return;
  npc.getCombat().reset();
  // It faces the caster on the hold tick and lets go a tick later, with the player (391 t6998, 399 t52,
  // 2503 t222-t223).
  if (request.player) npc.faceMobileBriefly(request.player);
  npc.getMovementQueue().reset();
  npc.getMovementQueue().setBlockMovement(true);
  npc.setNpcTransformationId(member.held);
  npc.performAnimation(new Animation(member.family.holdSeq));
  npc.performGraphic(Graphic.delayed(CacheDefinitions.getSpotanimId(HOLD_HIT_SPOTANIM), HOLD_HIT_DELAY, HOLD_HIT_HEIGHT));
  const token = {};
  holds.set(npc, token);
  TaskManager.submit(new CountdownTask(token, HOLD_TICKS, () => {
    if (holds.get(npc) === token) release(npc);
  }));
  request.held = true;
}

/** "vampyres:held" { npc, held }: whether `npc` is held now (Temple Trekking leaves it out of its fight). */
function heldQuery(request) {
  if (Common.isHeld(request.npc)) request.held = true;
}

/** A held vampyre does not attack anyone. */
function heldCannotAttack(event) {
  if (Common.isHeld(event.attacker)) event.allow = false;
}

function attachHold(api) {
  api.onCustomEvent("vampyres:held-form", heldForm);
  api.onCustomEvent("vampyres:reserve", reserve);
  api.onCustomEvent("vampyres:hold", hold);
  api.onCustomEvent("vampyres:held", heldQuery);
  api.onCanAttack(heldCannotAttack);
}

module.exports = { attachHold, cancel, release };
