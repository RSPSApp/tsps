"use strict";

/**
 * The wall crushers (deserttreasure_wall_crusher 6629) of the Sophanem Dungeon (Contact!) and Klenter's Pyramid
 * (Icthlarin's Little Helper): each stands on the one tile it hits, which a player can walk onto.
 *
 * Recorded (rsprox captures; docs/quests/contact): a player whose tick ends on a crusher's tile is hit the tick after,
 * walking (rec 3015 ticks 3359-3361) or in the middle of a run (rec 3015 6008, rec 1788 6901). A crusher tile a run only
 * passes over does nothing (rec 1788 6904: 2139,4379 to 2137,4379 over 2138,4379), the Wiki's "you can run through these".
 * - The tick after the step: "You run into a wall crusher!", the player back on the tile the crusher faces with an exact
 *   move (10 to 30 cycles) facing the crusher, ics_stumble_back 9439 (delay 10), synth 1181. The walk ends there.
 * - A tick later: 8 damage (15 of 15 main-game hits, revs 231, 242 and 243, in both places, as the Wiki says; the 7s of
 *   rec 1788 are from a Leagues world).
 * - The player walks again from the tick after the hit (rec 3015 4663-4665, local 1002681 2249-2252); a click before that
 *   is lost (rec 3015 6010).
 */
const GAMEVAL = "deserttreasure_wall_crusher";
const MESSAGE = "You run into a wall crusher!";
const DAMAGE = 8;
const STUMBLE = { sequence: 9439, delay: 10, start: 10, end: 30 };
const SOUND = 1181; // wall_crushed
const HELD_TICKS = 2;
/** Loc rotation -> the step the player is pushed, and the exact move's direction (facing back at the crusher). */
const PUSH = [
  { dx: -1, dy: 0, direction: 1 },
  { dx: 0, dy: 1, direction: 2 },
  { dx: 1, dy: 0, direction: 3 },
  { dx: 0, dy: -1, direction: 0 },
];

const PlayerHitSounds = require("../combat/PlayerHitSounds.plugin");

function createWallCrushers({ core }) {
  function later(ticks, action) {
    core.TaskManager.submit(new (class extends core.Task {
      constructor() { super(ticks, undefined, false); }
      execute() { this.stop(); action(); }
    })());
  }

  const alive = (player) => player.isRegistered() && player.getHitpoints() > 0;

  function crusherAt(tile) {
    return core.MapObjects.get(core.CacheDefinitions.getLocId(GAMEVAL), tile, null);
  }

  /**
   * A player's tick ended on `source`: the real map's tile, which in a private copy is not where they stand.
   * Returns whether a crusher stands there.
   */
  function stepped(player, source) {
    const crusher = crusherAt(source);
    if (!crusher) return false;
    const at = player.getLocation().clone();
    const area = player.getPrivateArea();
    later(1, () => {
      if (alive(player) && player.getLocation().equals(at) && player.getPrivateArea() === area) crush(player, PUSH[crusher.getFace()]);
    });
    return true;
  }

  function crush(player, { dx, dy, direction }) {
    const { Animation, ForceMovement, Location } = core;
    const from = player.getLocation().clone();
    const movement = player.getMovementQueue();
    movement.reset();
    player.sendMessage(MESSAGE);
    player.moveTo(new Location(from.getX() + dx, from.getY() + dy, from.getZ()));
    const slide = new ForceMovement(from, new Location(dx, dy), STUMBLE.start, STUMBLE.end, direction, STUMBLE.sequence);
    player.setForceMovement(slide);
    player.performAnimation(new Animation(STUMBLE.sequence, STUMBLE.delay));
    player.getPacketSender().sendSound(SOUND, 255, 0);
    movement.setBlockMovement(true);
    const hold = movement.getBlockMovementGeneration();
    later(1, () => {
      if (player.getForceMovement() === slide) player.setForceMovement(null);
      hit(player);
    });
    later(HELD_TICKS, () => {
      // Only this hold: a death or another trap may have taken the player since.
      if (movement.getBlockMovementGeneration() === hold) movement.setBlockMovement(false);
    });
  }

  function hit(player) {
    if (!alive(player)) return;
    const damage = new core.HitDamage(DAMAGE, core.HitMask.RED).onApplied((taken) => {
      if (taken > 0) PlayerHitSounds.playOwnHurtSound(player);
    });
    player.getCombat().getHitQueue().addPendingDamage([damage]);
  }

  return { stepped };
}

module.exports = { createWallCrushers };
