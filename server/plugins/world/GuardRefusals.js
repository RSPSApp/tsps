/**
 * How the Slayer guards (Nieve and Steve, Weve, Kelmo, Buggie, Peeve, Slieve, Breive and the guards of the
 * task-only rooms) keep quiet after turning a player away. Live they answer an Attack click or a swing back, then say
 * nothing to the clicks that follow 1-11 ticks later (rsprox 1077, 1084, 3040) or to 35 ticks of swings
 * (docs/stronghold-slayer-cave.md), and speak again to a click 138 ticks on (rsprox 1084 t2950, t3088).
 * The 100 between is ours. The attack itself stays refused throughout: only the words are held back.
 */
const QUIET_TICKS = 100;

/** Player -> guard key -> the tick of the last refusal that guard told them. */
const lastRefusal = new WeakMap();

/** Whether this guard has refused the player within the last QUIET_TICKS (`cycle` is World.getProcessCycle()). */
function toldLately(player, guard, cycle) {
  const last = lastRefusal.get(player)?.get(guard);
  return last != null && cycle - last < QUIET_TICKS;
}

/** Records that this guard has just refused the player. */
function noteRefusal(player, guard, cycle) {
  let guards = lastRefusal.get(player);
  if (!guards) {
    guards = new Map();
    lastRefusal.set(player, guards);
  }
  guards.set(guard, cycle);
}

module.exports = { QUIET_TICKS, toldLately, noteRefusal };
