"use strict";

/**
 * Entering a place during combat: the question its entrance asks.
 *
 * - The time is live's: the Corporeal Beast's cave says "You cannot enter the cave whilst in combat." up to 15 ticks
 *   after the last hit on the player and lets them in on the 16th (rsprox 234/00837: hit at tick 257, refused to
 *   272, in at 273). `underAttack` is that rule, whoever attacked.
 * - `inPlayerFight` is the same with another player only. Entrances to a place that puts the player's belongings aside, or
 *   keeps them on death, ask it. Ours: live's own answer there isn't recorded; a monster's hits don't keep anyone out.
 * - A hit on its way counts as one that landed. A death, or whatever else clears who attacks the player, ends the wait.
 */
const FIGHT_TICKS = 16;
/** Live's line for other things refused under attack (rsprox 226/01698, 237/01106); its use at an entrance is ours. */
const UNDER_ATTACK = "You can't do that while you're under attack!";

const hitComing = (combat) => combat?.getHitQueue?.()?.hasIncomingPlayerHit?.() === true;

function underAttack(player) {
  const combat = player.getCombat?.();
  return hitComing(combat) || combat?.ticksSinceAttacked?.() < FIGHT_TICKS;
}

function inPlayerFight(player) {
  const combat = player.getCombat?.();
  return hitComing(combat) || (combat?.ticksSinceAttacked?.() < FIGHT_TICKS && combat.ticksSinceAttackedByPlayer() < FIGHT_TICKS);
}

/** Whether an entrance is shut to a player fighting another one; says so. */
function refused(player) {
  if (!inPlayerFight(player)) return false;
  player.sendMessage(UNDER_ATTACK);
  return true;
}

/** The same for an entrance open during combat, whose own deaths are safe: shut only while a player's hit is on its way. */
function refusedUnderHit(player) {
  if (!hitComing(player.getCombat?.())) return false;
  player.sendMessage(UNDER_ATTACK);
  return true;
}

module.exports = { underAttack, inPlayerFight, refused, refusedUnderHit, FIGHT_TICKS, UNDER_ATTACK };