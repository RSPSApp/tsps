"use strict";

/**
 * What happens to a player each tick for where they stand, from 21 recorded runs
 * (docs/rogues-den.md):
 *
 * - Running onto a trap and off again the next tick is safe, also from trap to trap. Stopping on
 *   one sets it off, two ticks after arriving. A trap the player searched is safe until they leave
 *   its tile.
 * - A player who stops against a pendulum or blade is carried across it; running on through the
 *   gaps between blades is not a stop.
 * - The spinning blades on pedestals cannot be disarmed, and touching them is the end (Wiki).
 *   Ours: at once, with the spikes' animation.
 * - Wiki: it takes running to get over a trap, so walking onto one sets it off too.
 */
const Obstacles = require("../../skills/agility/ObstacleRunner.Agility");
const Common = require("./Common.RoguesDen");
const Run = require("./Run.RoguesDen");
const Maze = require("./Obstacles.RoguesDen");
const Guards = require("./Guards.RoguesDen");

/** Ticks from arriving on a trap to it going off. */
const TRAP_TICKS = 2;

function tick(run, here) {
  const { player } = run;
  run.ticks++;
  if (run.safeTile !== here && !Obstacles.isBusy(player)) run.safeTile = null;
  if (Obstacles.isBusy(player) || run.ignoreTrapUntil > run.ticks) {
    run.lastTile = null;
    return;
  }
  if (Guards.tick(player)) return;
  if (Common.spinningTiles.has(here)) {
    Run.leave(player, { lead: [{ anim: Maze.ANIM.spiked }] });
    return;
  }
  const stopped = run.lastTile === here;
  run.lastTile = here;
  const trap = run.safeTile === here ? null : Common.trapAt(here);
  if (stopped) {
    const crossing = Common.crossings.get(here);
    if (crossing) Maze.dive(run, crossing);
    else if (trap) Maze.springTrap(run, trap, TRAP_TICKS - 1);
    return;
  }
  const movement = player.getMovementQueue();
  // A walker is kept on the trap for the next tick, so it counts as stopping there; a Search
  // clicked on the way still goes first. A Ctrl-run's toggle is already off on its last step.
  if (trap && !movement.isRunToggled() && !movement.didRunThisCycle()) movement.holdStepsFor(2);
}

module.exports = { tick };
