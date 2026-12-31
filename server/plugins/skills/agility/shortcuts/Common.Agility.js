const { Anim } = require("../Constants.Agility");
const { ShortcutAnim, climbOver, between, tunnelLegs } = require("./Builders.Agility");

/**
 * [from, to] through a railing that stands on the edge between its own tile and `other`. A player beside
 * the railing's tile can reach it too, so the side they are on decides, not the tile.
 */
function railingEnds({ pos, obj }, other) {
  const railing = [obj.x, obj.y];
  const across = (pos.x - obj.x) * (other[0] - obj.x) + (pos.y - obj.y) * (other[1] - obj.y) > 0;
  return across ? [other, railing] : [railing, other];
}

/** The step onto a crossing's first tile, for a player who reached the loc from beside it. */
function walkOnto({ pos }, tile) {
  return pos.x === tile[0] && pos.y === tile[1] ? null : { walk: [tile], arrive: true };
}

/** Whether the player stepped on the previous tick: live's arrive delay (plugins/objects/ArriveDelay.js). */
function justArrived({ player }) {
  return player?.getMovementQueue().didMovePreviousCycle?.() === true;
}

/**
 * The start of a recorded squeeze, up to its tick. A player who was standing there squeezes a tick after the
 * op, with BUSY on that tick; one who has just walked up squeezes a tick later, with BUSY the tick before.
 */
function railingApproach(context, from, delayed) {
  return delayed
    ? [{ wait: 1 }, { busy: true }, walkOnto(context, from), { wait: 1 }]
    : [walkOnto(context, from), { wait: 1 }, { busy: true }];
}

/**
 * Scripts several regions share. Each takes its entry's `params` and returns the parts of the
 * obstacle the data can't say: `route`, `precondition`, `steps`.
 */
module.exports = {
  recordedUnderwall: ({ ends, via }) => between({
    ends,
    cross: (from, to, context) => {
      const [enter, exit] = from === ends[0] ? via : [via[1], via[0]];
      return tunnelLegs(from, enter, exit, to, justArrived(context));
    },
  }),

  /** Swinging monkey bars that run north-south, entered from the tile east of the loc. */
  monkeyBars: ({ south, north }) => ({
    route: ({ obj }) => [obj.x + 1, obj.y, obj.z],
    steps: ({ obj }) => [
      { anim: Anim.MONKEY_BARS_JUMP },
      { render: Anim.MONKEY_BARS_CROSS },
      { walk: [[obj.x + 1, obj.y === south ? north : south]] },
      { render: null },
      { anim: Anim.MONKEY_BARS_DROP },
    ],
  }),

  /**
   * A loose railing between its own tile and `other`, the tile across it. `arriveDelay: false` and `dir`
   * are McGrubor's Wood's: no extra tick for a player who has just walked up, and always facing west.
   */
  looseRailing: ({ other, arriveDelay = true, dir }) => ({
    steps: (context) => {
      const [from, to] = railingEnds(context, other);
      return [
        ...railingApproach(context, from, arriveDelay && justArrived(context)),
        { msg: { spam: "You squeeze through the loose railing." } },
        { move: to, anim: ShortcutAnim.SQUEEZE_RAILING, speed: [15, 90], ticks: 0, ...(dir ? { dir } : {}) },
        { tele: to, preserveForceMovement: true },
        { wait: 2 },
      ];
    },
  }),

  /** Taverley Dungeon's loose railing: its own line and squeeze, and the player may act again on its tick. */
  looseFence: ({ other }) => ({
    steps: (context) => {
      const [from, to] = railingEnds(context, other);
      return [
        // From a standing start BUSY would go on and off within the squeeze's tick, so live sends neither.
        ...(justArrived(context) ? railingApproach(context, from, true) : [{ wait: 1 }]),
        { msg: "You squeeze through the fence." },
        { move: to, anim: ShortcutAnim.TIGHT_FIT, speed: [0, 76], ticks: 0 },
        { tele: to, preserveForceMovement: true },
        { complete: true },
        { letGo: true },
        { wait: 1 },
      ];
    },
  }),

  /** Climbs over the loc to the tile beyond it, north or south of the player. */
  climbOverLoc: () => ({
    steps: ({ pos, obj }) => [climbOver([obj.x, obj.y + (pos.y > obj.y ? -1 : 1)])],
  }),

  /** Yanille's north wall rocks are a one-way climb out of town; the capture has no sequence. */
  yanilleClimbingRocks: () => ({
    route: ({ obj, pos }) => (pos.y > obj.y ? null : [obj.x, obj.y, obj.z]),
    precondition: ({ pos, obj }) => (pos.y > obj.y ? "You can't climb up the rocks from this side." : null),
    steps: ({ obj }) => [
      { move: [obj.x, obj.y + 3, obj.z], speed: [0, 60], ticks: 1 },
      { sound: 2453 },
      { msg: "You climb over the wall." },
    ],
  }),
};
