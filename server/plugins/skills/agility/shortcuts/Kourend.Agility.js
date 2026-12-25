const agilityWaived = require("../../AgilityWaiver");
const { Anim } = require("../Constants.Agility");
const { forced, stopRun } = require("../StopRun.Agility");
const { ShortcutAnim, between, climbOver, ordered, pipe } = require("./Builders.Agility");

/** The Crabclaw Caves' slips and climbs, as recorded (crabclawStones, crabclawRocks). */
const FALL_OVER = 846;
const HOP_SOUND = 2461;
const CLIMB_SOUND = 2454;
const SLIP_SOUND = 2493;
const SPLASH_SOUND = 1658;
const WATERSPLASH = 68;

/** One hop onto `tile`: the player is there on the tick it starts, and the client draws the jump over the next. */
const crabclawHop = (tile) => [
  { move: tile, anim: Anim.JUMP, delay: 15, speed: [30, 45], ticks: 0 },
  { tele: tile, preserveForceMovement: true },
  { sound: HOP_SOUND, delay: 15 },
  { wait: 2 },
];

/**
 * A step after a wait, before the player is moved: what else has put them in a forced move since has them, and the crossing is
 * off. A boost can run out in that tick too, and who is short of `level` then stays where they are, let go and told so as on a
 * click. Ours: no public recording shows either. A logout in the wait does not come here: the runner lands every crossing then.
 */
const stillAble = (level) => ({
  run: ({ player, core }) => {
    if (forced(player)) return stopRun(player);
    if (player.getSkillManager().getCurrentLevel(core.Skill.AGILITY) >= level || agilityWaived(core, player)) return;
    player.sendMessage(`You need an Agility level of at least ${level} to attempt this.`);
    stopRun(player);
  },
});

/** Kourend shortcut scripts (agility-shortcuts.json). */
module.exports = {
  /** Arceuus Library railings: step to the outer side, then drop one tile inside to floor 0. */
  arceuusLibraryRailing: () => {
    const normal = {
      0: [0, -1],
      1: [-1, 0],
      2: [0, 1],
      3: [1, 0],
    };
    const delta = (obj) => normal[obj.face] ?? [0, 0];
    return {
      route: ({ obj }) => {
        const [dx, dy] = delta(obj);
        return [obj.x - dx, obj.y - dy, obj.z];
      },
      steps: ({ obj }) => {
        const [dx, dy] = delta(obj);
        return [{ move: [obj.x + dx, obj.y + dy, 0] }];
      },
    };
  },

  /** Arceuus dark altar: the boulder on the path, walked to and climbed from either side. */
  arceuusBoulder: ({ south, top, north }) => ({
    route: ({ pos, obj }) => (pos.y > obj.y ? [obj.x, obj.y, obj.z] : [...south, 0]),
    steps: ({ pos, obj }) => (pos.y > obj.y
      ? [climbOver(top, ShortcutAnim.CLIMB_OVER, 2), { msg: "You climb over the rocks." }, { walk: [south] }]
      : [{ walk: [top] }, climbOver(north, ShortcutAnim.CLIMB_OVER, 2), { msg: "You climb over the rocks." }]),
  }),

  /**
   * Karuulm Slayer Dungeon: the rocks into the Alchemical Hydra's lair, a loc two tiles wide that
   * is crossed north-south on the player's own column (rsprox local 1000143 and 1521 on the west
   * column, local 1000473 on the east one), from the tile beside it to the tile past it.
   */
  karuulmHydraRocks: () => {
    const column = ({ pos, obj }) => Math.min(Math.max(pos.x, obj.x), obj.x + (obj.sizeX ?? 1) - 1);
    const ends = (context) => {
      const { obj } = context;
      const x = column(context);
      const south = [x, obj.y - 1, obj.z];
      const north = [x, obj.y + (obj.sizeY ?? 1), obj.z];
      return context.pos.y > obj.y ? [north, south] : [south, north];
    };
    return {
      route: (context) => ends(context)[0],
      steps: (context) => [climbOver(ends(context)[1], ShortcutAnim.CLIMB_OVER, 2), { anim: -1 }],
    };
  },

  /**
   * The Crabclaw Caves' crevice, crawled through a tick after its message. The way south is rsprox.com
   * d174517363d44f45a4cc72e23763a6b9 ticks 2158-2159, but with the message a tick before the crawl, as in
   * 8d60194028b5415c94bb8c95f77d07ad ticks 1001-1003; there A has both on one tick. The way back north mirrors it (ours).
   */
  crabclawCrevice: ({ ends }, { level }) => between({
    ends,
    cross: (from, to) => [
      { msg: "You squeeze through the crevice." },
      { wait: 1 },
      stillAble(level),
      { anim: ShortcutAnim.LONG_CRAWL },
      { sound: CLIMB_SOUND, loops: 2, delay: 4 },
      { wait: 1 },
      stillAble(level),
      { tele: to },
    ],
  }),

  /**
   * The Crabclaw Caves' stepping stones: three hops of two tiles, two ticks apart. A slip comes after the first hop, into the
   * water south of the first stone, and the player swims back to the bank they left and is hurt.
   * rsprox.com d174517363d44f45a4cc72e23763a6b9: slips at ticks 2179, 2189 and 2201, across at 2212-2218; and
   * 8d60194028b5415c94bb8c95f77d07ad: across at 1024-1030. All go west; the way back mirrors the crossing and never slips
   * (ours: no public recording).
   */
  crabclawStones: ({ ends, via, water, ashore }, { level }) => {
    const path = (context) => {
      const [from, to] = ordered(context.pos, ends);
      return [...(from === ends[0] ? via : [...via].reverse()), to];
    };
    const westwards = (context) => ordered(context.pos, ends)[0] === ends[0];
    const setOff = (context) => [{ face: path(context)[0] }, { wait: 1 }, stillAble(level), { msg: "You attempt to cross the stepping stones." }];
    return {
      route: (context) => ordered(context.pos, ends)[0],
      steps: (context) => [...setOff(context), ...path(context).flatMap(crabclawHop), { msg: "You successfully make it to the other side." }],
      keepAnimation: true, // no recording resets it
      canFail: westwards,
      fail: {
        keepAnimation: true,
        steps: (context) => [
          ...setOff(context),
          ...crabclawHop(path(context)[0]),
          { msg: "You slip and fall into the water." },
          { say: "Crikey!" },
          { move: water, anim: ShortcutAnim.FALL_INTO_WATER_LEFT, speed: [22, 35], dir: "west", ticks: 0 },
          { tele: water, preserveForceMovement: true },
          { sound: SLIP_SOUND, loops: 10 },
          { wait: 1 },
          { render: ShortcutAnim.SWIM },
          { run: ({ player, core }) => player.getPacketSender().sendGlobalGraphic(new core.Graphic(WATERSPLASH, 3), new core.Location(...water)) },
          { sound: SPLASH_SOUND },
          { wait: 1 },
          { walk: [ashore], tilesPerTick: 2, traversalType: 1, arrive: true },
          { wait: 2 },
          { render: null },
          { msg: "You manage to swim back to the shore." },
          // 5 of 74, 69 and 65 Hitpoints.
          { hit: { percent: 5, plus: 2 } },
        ],
      },
    };
  },

  /**
   * The Crabclaw Caves' rocks, climbed from the tile either side of them (d1745173 ticks 2241, 2245 and 2249, 8d601940 tick
   * 1048; in the Sand Snake's chamber d1745173 tick 2329, 8d601940 tick 1135). A slip keeps the player where they are:
   * d1745173 ticks 2230, 2233 and 2236, 8d601940 ticks 1041 and 1045, for 7, 6, 5, 8 and 7 of 60, 53, 47, 73 and 65 Hitpoints.
   */
  crabclawRocks: (params, { level }) => {
    const sides = ({ obj }) => [[obj.x + 1, obj.y, obj.z], [obj.x - 1, obj.y, obj.z]];
    return {
      route: (context) => ordered(context.pos, sides(context))[0],
      steps: (context) => {
        const [, to] = ordered(context.pos, sides(context));
        return [
          { face: [context.obj.x, context.obj.y] },
          { wait: 1 },
          stillAble(level),
          { move: to, anim: ShortcutAnim.CLIMB_OVER, speed: [0, 60], ticks: 0 },
          { tele: to, preserveForceMovement: true },
          { sound: CLIMB_SOUND, loops: 3, delay: 4 },
          { wait: 2 },
          { msg: "You climb over the rocks." },
        ];
      },
      fail: {
        keepAnimation: true,
        steps: ({ obj }) => [
          { face: [obj.x, obj.y] },
          { wait: 1 },
          stillAble(level),
          { anim: FALL_OVER },
          { sound: SLIP_SOUND, loops: 5 },
          { wait: 1 },
          { msg: "You slip and hurt yourself." },
          { say: "Ouch!" },
          { hit: { percent: 10, plus: 1 } },
        ],
      },
    };
  },

  /** Stronghold Slayer Cave: the tunnel beside the entrance, crawled along the player's row. */
  strongholdSlayerTunnel: ({ middleX, westOfX, westExitX, eastExitX }) => ({
    steps: ({ pos }) => {
      const west = pos.x <= westOfX;
      return pipe([middleX, pos.y], [west ? westExitX : eastExitX, pos.y]);
    },
  }),
};
