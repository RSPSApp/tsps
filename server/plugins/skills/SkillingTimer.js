/**
 * The one skilling timer every gathering skill shares (Wiki Tick_manipulation, "The skilling timer"): a roll in any
 * of Mining, Woodcutting or Fishing (a rod at a deep sea shoal too), or a delay from SkillActions.delaySkilling, sets
 * when the next gathering roll is allowed, whichever skill it is for. It replaces the three private maps those plugins kept.
 *
 * The skills each count ticks with their own task counter, so the timer keeps a clock of its own: `step(owner)` is
 * called once per tick by each skill's task, and a repeat call from the same owner starts the next tick. Times are
 * handed in and out in the caller's own ticks (`local`), converted by the clock's offset.
 */
const READY = new Map();
const LAST_ROLL = new Map();
let now = 0;
let stepped = new Set();

/** Called first in each skill task's tick; returns nothing. */
function step(owner) {
  if (stepped.has(owner)) {
    stepped.clear();
    now++;
  }
  stepped.add(owner);
}

/** The tick (in the caller's ticks, `local` being its current one) the timer next allows a roll; undefined if none was set. */
function readyAt(player, local) {
  const ready = READY.get(player);
  return ready === undefined ? undefined : ready - now + local;
}

/** A roll on tick `local` leaves the timer running to `readyLocal` (the caller's ticks). */
function roll(player, readyLocal, local) {
  READY.set(player, readyLocal - local + now);
  LAST_ROLL.set(player, now);
}

/**
 * A delay sets the timer to `ticks` from now, clearing the interval the last roll left. While the timer is positive it
 * does nothing (Wiki: set "if the timer is not positive"), so a delay already running is not extended. A roll's own
 * tick counts as run out: the Wiki's timer is 0 there, though the task has already set the next interval.
 */
function delay({ player, ticks }) {
  const ready = READY.get(player);
  if (ready !== undefined && ready > now && LAST_ROLL.get(player) !== now) return;
  READY.set(player, now + ticks);
}

function clear(player) {
  READY.delete(player);
  LAST_ROLL.delete(player);
}

module.exports = { step, readyAt, roll, delay, clear };
