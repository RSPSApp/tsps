const { Anim } = require("../Constants.Agility");

/**
 * Dorgesh-Kaan Agility Course (Wiki): 70 Agility, in the Dorgesh-Kaan South Dungeon. Turgall at
 * the power station asks for a part from the old generator across the cavern (his conversation,
 * the spanner and the parts are plugins/areas/DorgeshKaanAgility.plugin.js). The way there and
 * back is the Agility route (two balancing cables, two swing cables, two fallen ladders, a jutting
 * wall and a tunnel) or the grapple route (three pylons, with a crossbow and a mith grapple and 70
 * Strength and Ranged). Every obstacle is crossed both ways; the delivery, not a lap of obstacles,
 * is what pays (Turgall's plugin), so the obstacles have no lap index. A way across counts only
 * when a whole route is crossed, every obstacle in order from one end to the other (`WAYS`).
 *
 * Sources: rsprox capture 1843 (rev 227, a Leagues world, ticks 4949-5146) for every obstacle's
 * tiles, timing, animations, sounds, messages and the helper's XP drops (16x the Wiki's XP there,
 * the league's rate); the Wiki for the XP and the grapple route's requirements. The capture
 * crosses each Agility obstacle towards the old generator and the pylons towards the power station
 * (the north-east pylon both ways); the other direction of each is its mirror (docs/agility-courses.md).
 * Not here (no source for them): the cable and ladder falls (Wiki: about 10 damage, down to the
 * cavern floor, the part broken) and the lap count. Parts broken by a teleport or the tunnel are Turgall's plugin's.
 * Marks of grace (Wiki: since 8 May 2024, at one spot south of the eastern monkey bars) roll on a
 * delivery, the course's lap (Turgall's plugin, through the Agility plugin's "agility:roll-mark").
 */
const Loc = Object.freeze({
  CABLE: 22569, // dorgesh_cablebalance_start
  SWING_CABLE: 22572, // dorgesh_caves_rope_swing
  LADDER: 22564, // dorgesh_caves_monkeybars_end
  JUTTING_WALL: 22552, // dorgesh_cave_juttingwall
  TUNNEL: 22557, // dorgesh_caves_pipe_agility2
  PYLON: 22664, // dorgesh_pylon_grapple_base
  PYLON_ROPE: 22663, // dorgesh_pylon_grapple: the loc the grapple's swing animates (rsprox 1843 loc_anim)
});

/** The Agility helper's course (rsprox 1843: helper_agility_highlighted_course 16 on the first cable). */
const HELPER_COURSE = 16;
const LEVEL = 70;
/**
 * Persisted: the way across last finished, { route: "agility" | "grapple", dir: "out" | "back" } ("out" towards the old
 * generator, "back" towards Turgall's power station). Turgall's plugin reads and clears it.
 */
const LAST_WAY_ATTRIBUTE = "dorgesh-kaan-agility:last-way";
/** Persisted: the way being crossed, { route, dir, next }: how many of its obstacles are done, in order. */
const CROSSING_ATTRIBUTE = "dorgesh-kaan-agility:crossing";
/** Each way's obstacles in order, by the tile each lands on (the obstacle list below). */
const WAYS = Object.freeze([
  { route: "agility", dir: "out", landings: [[2721, 5230], [2733, 5228], [2740, 5214], [2727, 5216], [2721, 5213], [2721, 5205], [2720, 5194], [2707, 5192]] },
  { route: "agility", dir: "back", landings: [[2718, 5192], [2720, 5205], [2721, 5209], [2721, 5215], [2732, 5216], [2740, 5225], [2728, 5228], [2721, 5241]] },
  { route: "grapple", dir: "out", landings: [[2709, 5241], [2705, 5223], [2704, 5211]] },
  { route: "grapple", dir: "back", landings: [[2704, 5221], [2705, 5233], [2719, 5241]] },
]);
/** Mark of grace spawn (Wiki, Template:Mark of grace spawns: 2736,5214, plane 3, "South of eastern monkey bars"). */
const MARK_TILE = [2736, 5214, 3];

const Seq = Object.freeze({
  SWING: 3130, // fever_player_rope_swing_land_success
  SWING_CABLE: 3123, // fever_rope_swing (the cable loc)
  SIDESTEP: 3276, // human_speartrap_walk_sidestep_long_l
  SQUEEZE_IN: 746, // human_pipesqueeze
  SQUEEZE_OUT: 748, // human_pipeunsqueeze
  XBOW_SWING: 6067, // dorgesh_xbow_swing
  GRAPPLE_SWING: 6070, // dorgesh_grapple_swing (the pylon loc)
  GRAPPLE_SWING_REVERSE: 6072, // dorgesh_grapple_swing_reverse (the pylon loc, swung the other way)
});
const GRAPPLE_SPOT = 1036; // dorgesh_grapple_spot
const Sound = Object.freeze({
  CABLE: 2495,
  SWING: [1438, 2494],
  LADDER_ON: 2474,
  LADDER: 2466,
  LADDER_OFF: 2473,
  SQUEEZE: 2489,
  SQUEEZED: 2490,
  GRAPPLE: 2928,
  GRAPPLE_ROPE: 3503,
  GRAPPLE_LAND: 2455,
});
const Message = Object.freeze({
  CABLE: { spam: "You attempt to balance on the cable..." },
  SWING: { spam: "You swing on the cable..." },
  LADDER: { spam: "You swing hand-over-hand across the fallen ladder..." },
  ACROSS: { spam: "...and safely reach the other side." },
  JUTTING_WALL: { spam: "You squeeze past the jutting wall." },
  TUNNEL: { spam: "You squeeze through the narrow tunnel." },
  GRAPPLE: { spam: "You fire your grapple at the pylon..." },
  GRAPPLED: { spam: "...and swing safely to the other side." },
});

const MITH_GRAPPLE = 9419;
/** The grapple route (Wiki: 70 Agility, Strength and Ranged). rsprox 1843 tick 5077: the grapple's line, with no crossbow worn either. */
const GRAPPLE = Object.freeze({
  method: "grapple",
  skills: { agility: LEVEL, strength: LEVEL, ranged: LEVEL },
  equipped: [
    { slot: "ammunition", ids: [MITH_GRAPPLE], message: "You need a mithril grapple-tipped bolt with a rope to do that." },
    { slot: "weapon", name: "crossbow", message: "You need a crossbow equipped to do that." },
  ],
});

/**
 * After every crossing: the next obstacle of the way being crossed moves it on, the first obstacle of a way starts that
 * way, anything else ends it. The last obstacle of a way records it as finished.
 */
function recordCrossing(player) {
  const at = player.getLocation();
  const step = WAYS.flatMap((way, index) => way.landings.map((tile, position) => ({ way: index, position, tile })))
    .find(({ tile }) => tile[0] === at.getX() && tile[1] === at.getY());
  const crossing = player.getAttribute(CROSSING_ATTRIBUTE);
  let next = null;
  if (step?.position === 0) next = { way: step.way, next: 1 };
  else if (step && crossing?.way === step.way && crossing.next === step.position) next = { way: step.way, next: step.position + 1 };
  if (next && next.next === WAYS[next.way].landings.length) {
    const { route, dir } = WAYS[next.way];
    player.setAttribute(LAST_WAY_ATTRIBUTE, { route, dir });
    next = null;
  }
  player.setAttribute(CROSSING_ATTRIBUTE, next);
}

/** The tiles from `from` to `to` in a straight line, `from` left out. */
function line(from, to) {
  const dx = Math.sign(to[0] - from[0]);
  const dy = Math.sign(to[1] - from[1]);
  const tiles = [];
  for (let x = from[0], y = from[1]; x !== to[0] || y !== to[1];) {
    x += dx;
    y += dy;
    tiles.push([x, y]);
  }
  return tiles;
}

/**
 * A balancing cable, walked from `route` to `to` a tile a tick (rsprox 1843 ticks 4949-4965 and
 * 5023-5036): the line and the first tile two ticks after arriving, the creak from the second tile
 * (five loops the first time) to the last but one, the end line and the XP the tick after the last.
 */
function cable(at, route, to) {
  const tiles = line(route, to);
  const steps = [{ wait: 1 }, { msg: Message.CABLE }, { walk: [tiles[0]] }];
  tiles.slice(1).forEach((tile, i) => {
    if (i < tiles.length - 2) steps.push({ sound: Sound.CABLE, loops: i === 0 ? 5 : 1 });
    steps.push({ walk: [tile] });
  });
  return {
    object: Loc.CABLE,
    at: [...at, 3],
    level: LEVEL,
    xp: 25,
    route: [...route, 3],
    render: Anim.BALANCE_WALK,
    end: Message.ACROSS,
    onSuccess: recordCrossing,
    steps,
  };
}

/**
 * A swing cable (rsprox 1843 ticks 4967-4974 and 4992-5002): two ticks after arriving, the line,
 * the cable's swing, the two sounds and the swing across to `to`, landing three ticks later with the
 * end line and the XP.
 */
function swingCable(at, route, to, dir) {
  return {
    object: Loc.SWING_CABLE,
    at: [...at, 3],
    level: LEVEL,
    xp: 22,
    route: [...route, 3],
    end: Message.ACROSS,
    onSuccess: recordCrossing,
    steps: [
      { wait: 1 },
      { msg: Message.SWING },
      { objAnim: Seq.SWING_CABLE },
      { sound: Sound.SWING[0] },
      { sound: Sound.SWING[1] },
      { move: [...to, 3], anim: Seq.SWING, speed: [25, 45], dir, ticks: 3 },
    ],
  };
}

/**
 * A fallen ladder, swung along hand over hand (rsprox 1843 ticks 4974-4992 and 5036-5050): two
 * ticks after arriving the step onto its end, then the line, the jump up and a tile a tick with its
 * creak, the drop and the end line the tick after the last tile.
 */
function ladder(at, route, to) {
  const tiles = line(route, to);
  const steps = [
    { wait: 1 },
    { walk: [tiles[0]] },
    { msg: Message.LADDER },
    { anim: Anim.MONKEY_BARS_JUMP },
    { render: Anim.MONKEY_BARS_CROSS },
    { sound: Sound.LADDER_ON },
    { walk: [tiles[1]] },
    { sound: Sound.LADDER, loops: 4, delay: 40 },
  ];
  tiles.slice(2).forEach((tile, i) => {
    steps.push({ sound: Sound.LADDER, loops: 2, delay: i === tiles.length - 3 ? 0 : 15 });
    steps.push({ walk: [tile] });
  });
  steps.push({ anim: Anim.MONKEY_BARS_DROP }, { render: null }, { sound: Sound.LADDER_OFF });
  return {
    object: Loc.LADDER,
    at: [...at, 3],
    level: LEVEL,
    xp: 25,
    route: [...route, 3],
    end: Message.ACROSS,
    onSuccess: recordCrossing,
    steps,
  };
}

/** The far side of a two-sided obstacle from where the player stands: `north` above `splitY`, else `south`. */
function sideOf(pos, splitY) {
  return pos.y > splitY ? "north" : "south";
}

/**
 * The jutting wall (rsprox 1843 ticks 5009-5016): two ticks after arriving, a sidestep past it over
 * five ticks with its sound; the line, a second sound and the XP as the player lands.
 */
const JUTTING_WALL_SIDES = { north: [2721, 5215], south: [2721, 5213] };
const juttingWall = {
  object: Loc.JUTTING_WALL,
  at: [2721, 5214, 3],
  level: LEVEL,
  xp: 7.5,
  route: ({ pos }) => [...JUTTING_WALL_SIDES[sideOf(pos, 5214)], 3],
  end: Message.JUTTING_WALL,
  onSuccess: recordCrossing,
  steps: ({ pos }) => {
    const from = sideOf(pos, 5214);
    const to = from === "north" ? "south" : "north";
    return [
      { wait: 1 },
      { sound: Sound.SQUEEZE },
      { move: [...JUTTING_WALL_SIDES[to], 3], anim: Seq.SIDESTEP, speed: [28, 124], dir: to, ticks: 5 },
      { sound: Sound.SQUEEZED },
    ];
  },
};

/**
 * The tunnel (rsprox 1843 ticks 5018-5022): two ticks after arriving, the line and the squeeze in,
 * out at the far end a tick later, the XP the tick after.
 */
const TUNNEL_SIDES = { north: [2721, 5209], south: [2721, 5205] };
const tunnel = {
  object: Loc.TUNNEL,
  at: [2721, 5206, 3],
  level: LEVEL,
  xp: 7.5,
  route: ({ pos }) => [...TUNNEL_SIDES[sideOf(pos, 5207)], 3],
  onSuccess: recordCrossing,
  steps: ({ pos }) => {
    const to = sideOf(pos, 5207) === "north" ? "south" : "north";
    return [
      { wait: 1 },
      { msg: Message.TUNNEL },
      { anim: Seq.SQUEEZE_IN },
      { wait: 1 },
      { tele: [...TUNNEL_SIDES[to], 3] },
      { anim: Seq.SQUEEZE_OUT },
      { wait: 1 },
    ];
  },
};

function tileDistance(pos, tile) {
  return Math.max(Math.abs(pos.x - tile[0]), Math.abs(pos.y - tile[1]));
}

/**
 * A pylon, grappled from either end (rsprox 1843 ticks 5083-5146): two ticks after arriving, the
 * line; a tick later the crossbow swing and the grapple's graphic (6 cycles in), the rope loc's swing
 * and the shot's sounds; three ticks later the swing across, five tiles a tick, landing with the end
 * line, a sound and the XP. `forward` is the captured way, towards the power station; the other way
 * swings the rope loc backwards (captured on the north-east pylon).
 */
function pylon(at, rope, forward, dir, backDir) {
  const ends = [forward[0], forward[2]];
  const nearest = (pos) => (tileDistance(pos, ends[0]) <= tileDistance(pos, ends[1]) ? 0 : 1);
  return {
    object: Loc.PYLON,
    at: [...at, 3],
    level: LEVEL,
    xp: 18,
    skillXp: { ranged: 18, strength: 18 }, // Wiki
    requires: [GRAPPLE],
    refusalTiming: "click",
    route: ({ pos }) => [...ends[nearest(pos)], 3],
    end: Message.GRAPPLED,
    onSuccess: recordCrossing,
    steps: ({ pos, core }) => {
      const reverse = nearest(pos) === 1;
      const [, middle, landing] = reverse ? [...forward].reverse() : forward;
      const facing = reverse ? backDir : dir;
      const ropeLoc = {
        getId: () => Loc.PYLON_ROPE,
        getLocation: () => new core.Location(rope.x, rope.y, 3),
        getType: () => 10,
        getFace: () => rope.face,
      };
      return [
        { wait: 1 },
        { msg: Message.GRAPPLE },
        { wait: 1 },
        { anim: Seq.XBOW_SWING, delay: 6 },
        { gfx: GRAPPLE_SPOT, delay: 6, height: 82 },
        { run: ({ player }) => player.getPacketSender().sendObjectAnimation(ropeLoc, { id: reverse ? Seq.GRAPPLE_SWING_REVERSE : Seq.GRAPPLE_SWING }) },
        { sound: Sound.GRAPPLE },
        { sound: Sound.GRAPPLE_ROPE, delay: 6 },
        { wait: 3 },
        { move: [...middle, 3], speed: [15, 29], dir: facing, ticks: 1 },
        { move: [...landing, 3], speed: [0, 15], dir: facing, ticks: 1 },
        { sound: Sound.GRAPPLE_LAND },
      ];
    },
  };
}

module.exports = {
  key: "dorgesh-kaan",
  name: "Dorgesh-Kaan Agility",
  helper: HELPER_COURSE,
  lapXp: 0,
  lootSource: 19, // the loot tracker's source (enum 4976), added with a delivery's mark roll
  // A delivery to Turgall, not a run of the obstacles, is what counts (Turgall's plugin).
  countsLaps: false,
  // Wiki (Mark of Grace): 10-14 marks an hour. With the Wiki's 156-second lap and the 3-minute mark
  // cooldown, 2/3 gives about 11 an hour (2/6 would give about 6.6), as Canifis and Ardougne derive theirs.
  marks: {
    chance: 2 / 3,
    level: LEVEL,
    tiles: [MARK_TILE],
  },
  LAST_WAY_ATTRIBUTE,
  CROSSING_ATTRIBUTE,
  WAYS,
  obstacles: [
    // Towards the old generator (as captured) and back (mirrored), in the order the route goes.
    cable([2721, 5240], [2721, 5241], [2721, 5230]),
    cable([2721, 5231], [2721, 5230], [2721, 5241]),
    swingCable([2729, 5228], [2728, 5228], [2733, 5228], "east"),
    swingCable([2729, 5229], [2733, 5228], [2728, 5228], "west"),
    ladder([2740, 5224], [2740, 5225], [2740, 5214]),
    ladder([2740, 5215], [2740, 5214], [2740, 5225]),
    swingCable([2728, 5216], [2732, 5216], [2727, 5216], "west"),
    swingCable([2728, 5215], [2727, 5216], [2732, 5216], "east"),
    juttingWall,
    tunnel,
    cable([2720, 5204], [2720, 5205], [2720, 5194]),
    cable([2720, 5195], [2720, 5194], [2720, 5205]),
    ladder([2717, 5192], [2718, 5192], [2707, 5192]),
    ladder([2708, 5192], [2707, 5192], [2718, 5192]),
    // The grapple route, towards the power station as captured.
    pylon([2703, 5212], { x: 2704, y: 5212, face: 2 }, [[2704, 5211], [2704, 5216], [2704, 5221]], "north", "south"),
    pylon([2704, 5224], { x: 2705, y: 5224, face: 2 }, [[2705, 5223], [2705, 5228], [2705, 5233]], "north", "south"),
    pylon([2710, 5242], { x: 2710, y: 5241, face: 3 }, [[2709, 5241], [2714, 5241], [2719, 5241]], "east", "west"),
  ],
};
