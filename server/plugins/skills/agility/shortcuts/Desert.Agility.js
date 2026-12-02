const { Anim } = require("../Constants.Agility");

/**
 * The slope under the Agility Pyramid's climbing rocks drops to the east, and live has the climber face west,
 * into the rock, both ways (rsprox 2932, 101, 1757, 1788). Down (east) is one exact move with the climbing
 * sequence 740 and its direction west, so the climber backs down; up (west) is a walk a tile a tick in the
 * climbing walk (sequence 737), ending as the appearance goes back to normal.
 */
const ROCK_FACING = "west";

/** Desert shortcut scripts (agility-shortcuts.json). */
module.exports = {
  /** Agility Pyramid: the climbing rocks on its west side, four tiles to the other side. */
  pyramidClimbingRocks: ({ simonX = 3346 } = {}) => {
    const goingDown = ({ pos, obj }) => pos.x <= obj.x;
    const destinationX = (context) => context.pos.x + (goingDown(context) ? 4 : -4);
    return {
      level: (context) => {
        const { pos } = context;
        return Math.abs(destinationX(context) - simonX) < Math.abs(pos.x - simonX) ? 1 : 30;
      },
      steps: (context) => goingDown(context)
        ? [
          { move: [destinationX(context), context.pos.y], anim: Anim.CLIMB_ROCKS, dir: ROCK_FACING, speed: [0, 120], ticks: 3 },
          { anim: -1 },
        ]
        : [
          { render: Anim.CLIMB_WALL },
          { walk: [[destinationX(context), context.pos.y]], arrive: true },
          { render: null },
        ],
    };
  },
};
