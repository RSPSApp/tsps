"use strict";

/**
 * A mine cart shoving a player along its track, as live sends it (rsprox rev 243 run: the
 * level-4 cart at ticks 714-731 and 988-991, a Treus chamber cart at ticks 1569-1580).
 *
 * On the tick a cart rolls onto the player's tile the player is on the next tile along, with
 * an exact move from the tile left, human_stumble_back_continuous and a facing back at the cart
 * (pushed north faces south: angle 0). Walk clicks do nothing while the cart keeps coming; the
 * first click after the last shove walks again (tick 732).
 */

/** ForceMovement direction index (0 north, 1 east, 2 south, 3 west) that faces back at the cart. */
const FACING_BACK = { "0,1": 2, "0,-1": 0, "1,0": 3, "-1,0": 1 };

function createShove(api) {
  const c = api.core;
  const stumble = c.CacheDefinitions.getSeqId("human_stumble_back_continuous");
  if (!Number.isInteger(stumble)) throw new Error("Haunted Mine shove: missing human_stumble_back_continuous");
  /** The latest shove's exact move, by player: it holds the player until released. */
  const held = new WeakMap();

  /** Lets go of the player if the latest shove is still the one holding them. */
  function release(player) {
    const slide = held.get(player);
    if (!slide) return;
    held.delete(player);
    if (player.getForceMovement() === slide) player.setForceMovement(null);
  }

  class Release extends c.Task {
    constructor(player, slide, ticks) {
      super(ticks, null, false);
      this.player = player;
      this.slide = slide;
    }

    execute() {
      this.stop();
      if (held.get(this.player) === this.slide) release(this.player);
    }
  }

  /**
   * Moves the player one tile along (dx, dy). `startCycle`/`endCycle` are the exact move's client
   * cycles, which the stumble's delay shares. `again` says the cart rolls onto the player's new
   * tile next tick: the hold then lasts until that shove (or 2 ticks, if none comes: the cart's
   * owner stopped ticking), otherwise it ends as the next tick starts.
   * Returns false, moving no one, when the tile ahead is blocked (Ours: not recorded).
   */
  function shove(player, dx, dy, { startCycle, endCycle, again }) {
    const from = player.getLocation().clone();
    const to = new c.Location(from.getX() + dx, from.getY() + dy, from.getZ());
    if (c.RegionManager.blocked(to, null)) {
      release(player);
      return false;
    }
    player.getCombat().reset();
    player.getMovementQueue().reset();
    player.moveTo(to);
    const slide = new c.ForceMovement(from, new c.Location(dx, dy), startCycle, endCycle,
      FACING_BACK[`${dx},${dy}`], -1);
    player.setForceMovement(slide);
    player.performAnimation(new c.Animation(stumble, startCycle));
    held.set(player, slide);
    c.TaskManager.submit(new Release(player, slide, again ? 2 : 1));
    return true;
  }

  return { shove, release, holds: player => held.has(player) };
}

module.exports = { createShove };
