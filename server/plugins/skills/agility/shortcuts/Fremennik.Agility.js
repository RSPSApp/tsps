const { Anim } = require("../Constants.Agility");
const { ShortcutAnim, between, climbOver } = require("./Builders.Agility");

/** The log balance's sounds and graphic (rsprox 359, local 1001631, 1002015 ...: docs/agility-shortcuts.md). */
const LOG_BALANCE_SOUND = 2470; // log_balance
const STUMBLE_SOUND = 2493; // stumble_loop
const POOL_PLOP_SOUND = 1658;
const WATERSPLASH = 68;

/** The Lighthouse causeway's jump and slip (capture HorrorFromTheDeep, rev 243). */
const BASALT_JUMP_SOUND = 2461; // jump
const BASALT_SLIP_MESSAGE = "You slip on the slimy causeway.";
const BASALT_WASHED_MESSAGE = "The tide sweeps you back to shore.";
/** horrorbridgeleft (36) and horrorbridgeright (37): Horror from the Deep's planks on the broken bridge. */
const BRIDGE_PLANK_VARBITS = [36, 37];
const BRIDGE_BALANCE_SOUND = 2451; // balancing_ledge
/** The south ends of Neitiznot's rope bridges; each north end is the next id. */
const NEITIZNOT_SOUTH_ENDS = new Set([21306, 21308, 21310, 21312]);

function tileDistance(a, x, y) {
  return Math.max(Math.abs(a[0] - x), Math.abs(a[1] - y));
}

/** A slip off a basalt rock pair (see basaltRocks): into the water beside the take-off and back to `washY`. */
function basaltSlip({ pos, core }, [from, to], { dx, washY }) {
  const [x, y] = [from[0] + dx, from[1]];
  const splashAt = new core.Location(x, y, pos.z);
  return [
    { msg: BASALT_SLIP_MESSAGE },
    { move: [x, y], anim: ShortcutAnim.WOBBLE_FALL_LEFT, delay: 10, speed: [33, 53], dir: to[1] >= from[1] ? "north" : "south", ticks: 0 },
    // The exactmove and the teleport into the water share a tick.
    { run: ({ player }) => player.moveTo(new core.Location(x, y, pos.z)) },
    { wait: 1 },
    { sound: BASALT_JUMP_SOUND },
    { wait: 1 },
    { run: ({ player }) => player.setForceMovement(null) },
    { run: ({ player }) => player.getPacketSender().sendGlobalGraphic(new core.Graphic(WATERSPLASH, 3), splashAt) },
    { sound: POOL_PLOP_SOUND },
    // The tide carries the player swimming (#7645: they walked on the water). Ours: the swim render
    // `human_swim`; the capture's appearance updates on the splash tick and the last tile carry no ids.
    { render: ShortcutAnim.SWIM },
    { wait: 1 },
    { walk: [[x, washY]], arrive: true },
    { render: null },
    { msg: BASALT_WASHED_MESSAGE },
    { anim: -1 },
    { wait: 1 },
    { hit: [1, 10] },
  ];
}

/** Fremennik shortcut scripts (agility-shortcuts.json). */
module.exports = {
  /** Rellekka's broken fence is only climbed into the town, from the west of `westOfX`. */
  rellekkaFence: ({ westOfX }) => ({
    precondition: ({ pos }) => (pos.x >= westOfX ? "You can't climb the fence from this side." : null),
  }),

  /**
   * The broken bridge on the Lighthouse path, between `westEnd` and `eastEnd` (its two spots, 4615
   * and 4616). Capture HorrorFromTheDeep (rev 243): the player goes from the spot on their side.
   * Once Horror from the Deep's planks are on both halves (varbits 36 and 37), it is a sidestep
   * walk to the tile past the far spot, with the balancing sound (ticks 351 and 362). Before that
   * the player jumps the gap spot to spot, landing on the same tick. A good jump is
   * `human_steppingstonejump` (delay 30, exactmove cycles 58-70): 2 ticks later they step on to the
   * tile past the spot, with the jump sound, and the XP comes 2 ticks after that (rsprox.com
   * 5d4fad13f5f447e281cab63cdba12507 ticks 14048-14052, 062f9a696a544b7aaf2d622c1e1929ff ticks
   * 3388-3392). A bad one is `agilityarena_dive_player` (delay 20, cycles 30-49), the sound a tick
   * later and the hit 3 ticks after the dive, on the spot (HorrorFromTheDeep tick 328,
   * bddf481588aa420ea6249abd7f2f843b ticks 1221-1224). Every recording goes east; west mirrors it.
   */
  rellekkaBrokenBridge: ({ westEnd, eastEnd }) => {
    const repaired = ({ player }) => BRIDGE_PLANK_VARBITS.every((id) => player.getPacketSender().getVarbit(id) === 1);
    const fromEast = ({ pos }) => pos.x >= eastEnd[0];
    const landingOf = (context) => (fromEast(context) ? westEnd : eastEnd);
    const jump = (context) => {
      const landing = landingOf(context);
      return [
        { move: landing, anim: ShortcutAnim.STEPPING_STONE_JUMP, delay: 30, speed: [58, 70], ticks: 0 },
        { tele: landing, preserveForceMovement: true },
        { wait: 2 },
        { sound: BASALT_JUMP_SOUND },
        { walk: [[landing[0] + (fromEast(context) ? -1 : 1), landing[1]]] },
        { wait: 1 },
      ];
    };
    const dive = (context) => {
      const landing = landingOf(context);
      return [
        { move: landing, anim: ShortcutAnim.BRIDGE_DIVE, delay: 20, speed: [30, 49], ticks: 0 },
        { tele: landing, preserveForceMovement: true },
        { wait: 1 },
        { sound: BASALT_JUMP_SOUND },
      ];
    };
    return {
      route: (context) => [...(fromEast(context) ? eastEnd : westEnd), context.obj.z],
      canFail: (context) => !repaired(context),
      steps: (context) => {
        if (!repaired(context)) return jump(context);
        const { pos } = context;
        const east = fromEast(context);
        const dx = east ? -1 : 1;
        return [
          east ? null : { anim: Anim.LEDGE_TURN, delay: 10 },
          { sound: BRIDGE_BALANCE_SOUND, loops: 3, delay: 10 },
          { wait: 1 },
          { render: east ? Anim.LEDGE_WALK_BACK : Anim.LEDGE_WALK },
          { walk: [[pos.x + dx * 2, pos.y]] },
          { render: null },
          east ? { anim: ShortcutAnim.LEDGE_FINISH } : null,
          { walk: [[pos.x + dx * 3, pos.y]] },
        ];
      },
      fail: { steps: (context) => [...dive(context), { wait: 2 }, { hit: [1, 5] }] },
    };
  },

  /**
   * Neitiznot's rope bridges, from the tile beside the clicked end to the one past the other end: three tiles a tick
   * apart, two pairs of tiles over the middle (still at a walk) and two more tiles, then the player faces along the bridge.
   * North in capture 3026 (rev 231) and 243/970784 (tick 7224), south in 243/970784 (ticks 4374-4381, 4449-4456).
   */
  neitiznotRopeBridge: () => {
    // The end clicked, not where the player is: much of the north banks lies south of their bridge's end.
    const northwards = ({ obj }) => NEITIZNOT_SOUTH_ENDS.has(obj.id);
    const step = (context) => (northwards(context) ? 1 : -1);
    return {
      route: (context) => [context.obj.x, context.obj.y - step(context), context.obj.z],
      steps: (context) => {
        const tile = (n) => [context.obj.x, context.obj.y + n * step(context)];
        return [
          { walk: [tile(0), tile(1), tile(2)], traversalType: 1 },
          { walk: [tile(4), tile(6)], tilesPerTick: 2, traversalType: 1 },
          { walk: [tile(7), tile(8)], traversalType: 1 },
          { faceDir: northwards(context) ? "north" : "south" },
        ];
      },
    };
  },

  /**
   * One pair of the Lighthouse basalt rocks: the player jumps from the end of `pair` nearest them to
   * the other end. Capture HorrorFromTheDeep (rev 243) ticks 81-578: the jump (exactmove cycles
   * 47-59, `human_steppingstonejump` delay 19) lands on the same tick, and the jump sound plays
   * 2 ticks later, with the entry's XP. `beach` and `shore` are the two ends of the causeway.
   *
   * `fall` (the pairs that can fail): capture tick 88 slips northwards from 2522,3600. "You slip on
   * the slimy causeway.", an exactmove `dx` tiles to the side (cycles 33-53,
   * `human_wobbleandfall_l` delay 10) with the jump sound a tick later. A tick after that the water
   * splashes on the fall tile, and from the next tick the tide carries the player a tile a tick to
   * `washY`. There "The tide sweeps you back to shore.", and the hit comes a tick later (3 in the
   * capture, up to 10 on the Wiki).
   */
  basaltRocks: ({ pair, beach, shore, fall }) => {
    const ends = ({ pos }) => (tileDistance(pair[0], pos.x, pos.y) <= tileDistance(pair[1], pos.x, pos.y)
      ? pair
      : [pair[1], pair[0]]);
    return {
      precondition: ({ obj, pos }) => {
        if (obj.id === beach?.object && pos.y <= beach.y) return "You're already at the beach.";
        if (obj.id === shore?.object && pos.y >= shore.y) return "You're already at the shore.";
        return null;
      },
      route: (context) => [...ends(context)[0], 0],
      steps: (context) => {
        const landing = ends(context)[1];
        return [
          { move: landing, anim: ShortcutAnim.STEPPING_STONE_JUMP, delay: 19, speed: [47, 59], ticks: 0 },
          { tele: landing, preserveForceMovement: true },
          { wait: 2 },
          { sound: BASALT_JUMP_SOUND },
        ];
      },
      ...(fall ? { fail: { steps: (context) => basaltSlip(context, ends(context), fall) } } : {}),
    };
  },

  /** Fremennik Slayer Dungeon: leap the strange floor to the pyrefiends, at either crack. */
  fremennikStrangeFloor: ({ westCrack, west, east }) => {
    const isWest = (obj) => obj.x === westCrack[0] && obj.y === westCrack[1];
    return {
      route: ({ pos, obj }) => {
        const crack = isWest(obj) ? west : east;
        return pos.x < obj.x ? crack.westStart : crack.eastStart;
      },
      steps: ({ pos, obj }) => {
        const crack = isWest(obj) ? west : east;
        const finish = pos.x < obj.x ? crack.eastLanding : crack.westLanding;
        // As captured (rsprox 2952): a 2-tile run-up with sound 2464, the 2-tile hurdle a tick later.
        const step = Math.sign(finish[0] - pos.x) * 2;
        return [
          { sound: 2464 },
          { move: [pos.x + step, pos.y], anim: Anim.RUN_UP, speed: [8, 50], ticks: 1 },
          { move: finish, anim: Anim.JUMP_HURDLE, speed: [8, 50], ticks: 1 },
        ];
      },
    };
  },

  /** Trollheim: a rock climbed three tiles east or west, depending on which side the player is. */
  trollheimRocks: ({ eastOfX, eastStep }) => ({
    steps: ({ pos }) => {
      const step = pos.x >= eastOfX ? eastStep : -eastStep;
      return [{ move: [pos.x + step, pos.y], anim: Anim.CLIMB_ROCKS, speed: [0, 60] }, { anim: -1 }];
    },
  }),

  /**
   * Low rocks on the paths to Trollheim, stepped over along y near `alongY`, otherwise along x.
   * `delay`, `speed`, and `ticks` override the climb's timing where a capture gives them.
   */
  trollheimRockStep: ({ alongY, delay, speed, ticks, successMessage, landOnStart }) => ({
    steps: ({ pos, obj }) => {
      const vertical = alongY.some(([x, y]) => Math.max(Math.abs(obj.x - x), Math.abs(obj.y - y)) <= 3);
      const destination = vertical
        ? [obj.x, obj.y + (pos.y > obj.y ? -1 : 1)]
        : [obj.x + (pos.x > obj.x ? -1 : 1), obj.y];
      const climb = climbOver(destination);
      return [
        ...(successMessage ? [{ msg: successMessage }] : []),
        ...(landOnStart
          ? [{ ...climb, delay, speed, ticks: 0 }, { tele: destination, preserveForceMovement: true }, { wait: ticks }]
          : [speed ? { ...climb, delay, speed, ...(ticks == null ? {} : { ticks }) } : climb]),
      ];
    },
  }),

  /** Trollheim handholds: up the cliff from below `topY`, or two tiles across along it. */
  trollheimHandholds: ({ topY, top, landing }) => ({
    route: ({ obj }) => (obj.y >= topY ? top : [obj.x, obj.y, obj.z]),
    steps: ({ pos, obj }) => [climbOver(obj.y >= topY ? landing : [obj.x, obj.y + (pos.y > obj.y ? -2 : 2)])],
  }),

  /** Mountain Camp: climb over the rockslide to the row on the far side. */
  rockslide: ({ northY, southY }) => ({
    steps: ({ pos, obj }) => [climbOver([pos.x, pos.y < obj.y ? northY : southY])],
  }),

  /**
   * The slippery log north of the Sinclair Mansion, between `ends` across `middle`. As captured
   * (rsprox 359; local 1001623 ... 1002212, ticks from the click's arrival): two tiles a tick, the
   * roll on the middle tile a tick in. A success says so then and walks off; BUSY clears and the
   * XP lands 4 ticks in. A failure falls east into the river at `fall` (exactmove from the middle,
   * `human_wobbleandfall_short_r`), splashes a tick later, is washed along `river` a tile a tick
   * from 3 ticks in, and takes 6 damage on the north bank 7 ticks in (local 1001631, 1001653,
   * 1001659, 1001991, 1002015: every capture starts from the south and hits 6).
   */
  fremennikLogBalance: ({ ends, middle, fall, river }) => {
    const attempt = [
      { sound: LOG_BALANCE_SOUND, loops: 2 },
      { msg: { spam: "You attempt to walk across the slippery log." } },
      { walk: [middle], tilesPerTick: 2 },
    ];
    const crossing = between({
      ends,
      cross: (from, to) => [
        ...attempt,
        { msg: "You make it across the log without any problems." },
        { sound: LOG_BALANCE_SOUND, loops: 2 },
        { walk: [to], tilesPerTick: 2 },
        { wait: 2 },
      ],
    });
    return {
      route: crossing.route,
      steps: crossing.steps,
      fail: {
        steps: ({ pos, core }) => {
          // Ours: no capture fails from the north end; it falls the same way, facing south.
          const dir = pos.y < middle[1] ? "north" : "south";
          const [x, y, z = pos.z] = fall;
          const splashAt = new core.Location(x, y, z);
          const [first, second, third, last] = river;
          return [
            ...attempt,
            { msg: "You lose your footing and fall into the water." },
            { move: fall, anim: ShortcutAnim.FALL_INTO_WATER_RIGHT, speed: [22, 35], dir, ticks: 0 },
            // The exactmove and the teleport onto the river tile share a tick (unlike `tele`, which ends the move).
            { run: ({ player }) => player.moveTo(new core.Location(x, y, z)) },
            { sound: STUMBLE_SOUND, loops: 10 },
            { wait: 1 },
            // The fall has played (cycle 35): clear it, or the client is kept on its end tile and
            // the river walk below reaches it as one teleport (live: idle here, then a walk a tick).
            { run: ({ player }) => player.setForceMovement(null) },
            { run: ({ player }) => player.getPacketSender().sendGlobalGraphic(new core.Graphic(WATERSPLASH, 3), splashAt) },
            { sound: POOL_PLOP_SOUND },
            // Ours: the swim render (the capture's appearance updates here and on the last tile carry no ids).
            { render: ShortcutAnim.SWIM },
            { wait: 1 },
            { msg: "You're being washed down the river." },
            { walk: [first] },
            { msg: { spam: "You feel like you're drowning..." } },
            { walk: [second] },
            { msg: { spam: "You finally come to shore." } },
            { walk: [third] },
            { render: null },
            { walk: [last] },
            { hit: 6 },
          ];
        },
      },
    };
  },
};
