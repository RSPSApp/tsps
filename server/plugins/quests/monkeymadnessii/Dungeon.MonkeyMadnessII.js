"use strict";

const crossings = require("./Crossings.MonkeyMadnessII");
const obstacle = require("../../skills/agility/ObstacleRunner.Agility");

const SHORTCUT_ATTRIBUTE = "monkey-madness-ii:maze-return";
const SHORTCUT_VARBIT = 5029; // mm2_maze_return
const SHORTCUT_MULTI = 28814; // mm2_maze_return_multi
const SURFACE_LANDING = [2714, 2787, 0];
// Wiki, Rope (Kruk's Dungeon): a one-way way out, into a building in Marim.
const EXIT_ROPE = [2513, 9206, 1];
const EXIT_ROPE_LANDING = [2754, 2799, 0];
const SHORTCUT_ENTRANCE = [2515, 9173, 1];
const SHORTCUT_ENTRANCE_BANK = [2514, 9173, 1];
const SHORTCUT_ENDS = [
  [[2534, 9240, 1], [2533, 9240, 1]],
  [[2544, 9232, 1], [2545, 9232, 1]],
];

// Upper hole, lower rope, upper landing, lower landing, and fall landing.
// The first pair is recorded in LocTeleports. The fall landings are inside
// the walkable tunnels leading to each rope. The lower map is offset and has a
// different layout, so subtracting an X offset can land a player outside it.
const CHECKPOINTS = [
  { hole: [2509, 9159], rope: [2316, 9159], upper: [2508, 9160], lower: [2316, 9158], fall: [2319, 9147] },
  // rsprox 241/900138 ticks 166-167: Enter on hole 2 lands on (2380, 9168).
  { hole: [2571, 9168], rope: [2378, 9168], upper: [2572, 9168], lower: [2380, 9168], fall: [2384, 9169] },
  { hole: [2606, 9189], rope: [2414, 9188], upper: [2607, 9189], lower: [2413, 9189], fall: [2414, 9193] },
  { hole: [2607, 9268], rope: [2415, 9267], upper: [2607, 9269], lower: [2414, 9268], fall: [2416, 9271] },
  { hole: [2556, 9264], rope: [2363, 9264], upper: [2555, 9264], lower: [2363, 9263], fall: [2368, 9263] },
];

// The upper and lower tunnels have different layouts. Resolve a fall by the
// section the player is in, including the far side of each checkpoint room.
// The next hole can be closer across a wall than the one behind the player.
// Section n is the stretch that returns to CHECKPOINTS[n]; they follow the route, so a player who has only walked
// forward has passed the holes up to the section's own. The one hole a player can walk past is hole 4 (a web and a
// rockfall close it off), so the saved lastHole (3 or 4, 0 when none is recorded) decides there: after hole 4, every
// fall in hole 3's section and in the corridor returns to it (Wiki: "the last hole they passed"). A player who walks
// back to an earlier section is not followed, as no source covers it. A save from before lastHole, with only
// northFloor, counts as the Agility route in the corridor, where the squeeze out of it can fail.
function sectionOf([x, y]) {
  if (y >= 9268) return 3; // northern corridor above the last squeeze
  if (y >= 9225 && x < 2567) return 4; // both approaches to Kruk
  if (y >= 9196 || (y >= 9188 && x <= 2610)) return 2; // through the bronze door
  // The two ways into hole 2 are the pad from the south and the swing from the north.
  if (x >= 2576 || (x >= 2567 && y >= 9166 && y <= 9178)) return 1;
  return 0;
}

function checkpointFor(tile, route, lastHole = 0) {
  const section = sectionOf(tile);
  if (section === 3) return CHECKPOINTS[lastHole === 3 || (lastHole !== 4 && route?.northFloor != null) ? 2 : 3];
  return CHECKPOINTS[section === 2 && lastHole === 4 ? 3 : section];
}

// Wiki, Monkey Madness II, The Agility Route. The working branch belongs to
// the player. Group parallel clicks together, using the first loc of each
// crossing in Crossings.MonkeyMadnessII and the entry pillars of the last fork.
const ROUTE_ATTRIBUTE = "monkey-madness-ii:agility-route";
const FORKS = {
  entrance: [[[2513, 9138]], [[2517, 9148]]],
  north: [[[2528, 9170]], [[2535, 9165], [2535, 9166]]],
  bronzeKey: [[[2591, 9161], [2591, 9162], [2591, 9163]], [[2589, 9177]]],
  bronzeDoor: [[[2596, 9195]], [[2600, 9197]]],
  northFloor: [[[2583, 9259]], [[2589, 9252]], [[2611, 9246]]],
  lair: [[[2546, 9258]], [[2554, 9256], [2554, 9255]]],
};
// The hole passed last (3 or 4; 0 for none): whoever stands where each hole is has passed it. Hole 4 lies in a pocket
// of the northern corridor, between the rockfall and the web. Hole 3 is the room behind the bronze door, which every way
// from the door to the last fork leaves by a crossing. The tiles of each row are [west, east].
const LAST_HOLE_ATTRIBUTE = "monkey-madness-ii:last-hole";
const HOLE_4_POCKET = { 9268: [2606, 2608], 9269: [2606, 2608], 9270: [2606, 2610], 9271: [2605, 2609],
  9272: [2605, 2607], 9273: [2604, 2607], 9274: [2605, 2606] };
const HOLE_3_ROOM = { 9188: [2605, 2607], 9189: [2604, 2608], 9190: [2604, 2608], 9191: [2605, 2607], 9192: [2605, 2607],
  9193: [2605, 2607], 9194: [2607, 2608], 9195: [2607, 2610], 9196: [2607, 2608], 9197: [2607, 2607] };
const inRows = (rows, [x, y]) => rows[y] !== undefined && x >= rows[y][0] && x <= rows[y][1];
function holeAt(tile) {
  return inRows(HOLE_4_POCKET, tile) ? 4 : inRows(HOLE_3_ROOM, tile) ? 3 : 0;
}
const branches = new Map();
for (const [fork, paths] of Object.entries(FORKS)) {
  paths.forEach((tiles, path) => {
    for (const tile of tiles) branches.set(tile.join(","), { fork, path });
  });
}

function wrongRoute(player, branch) {
  if (!branch) return false;
  const { fork, path } = branch;
  const route = player.getAttribute(ROUTE_ATTRIBUTE) ?? {};
  if (route[fork] != null) return route[fork] !== path;
  const choice = Math.floor(Math.random() * FORKS[fork].length);
  player.setAttribute(ROUTE_ATTRIBUTE, { ...route, [fork]: choice });
  return choice !== path;
}

/**
 * The monkeybars (28724 at 2504,9190 and 28727 at 2504,9202), from the tile south of them to the tile north. Wiki
 * (Kruk's Dungeon): they "can only be used while the player is holding a Kruk monkey greegree".
 */
const BARS_SOUTH = [2504, 9189, 1];
const BARS_NORTH = [2504, 9203, 1];
const BARS_REFUSED = "A magical force prevents you from gripping the monkeybars.";
// As the Ape Atoll Agility Course's monkeybars, a rung a tick.
const BARS_JUMP_UP = 3482;
const BARS_MOVE = 3483;
const BARS_JUMP_DOWN = 3484;

const CLIMB_UP = 828;
const CLIMB_DOWN = 827;
const JUMP = 769; // human_steppingstonejump
const FALL = 766; // human_falling
const ROCKFALL_RUBBLE = 28787; // mm2_rocks_rubble
const TILE_BREAK = 7216; // mm2_cave_floor_tile_breaking
const LEDGE_WALK = 853; // human_ledge_walk_left
const LOG_WALK = 762; // human_walk_logbalance
const VINE_SWING = 750; // human_ropeswing
// Recorded in rsprox 241/900138 (rev 241, world 311): the tick ranges are given where each is used.
const PILLAR_JUMP = 741; // human_spot_jump
const PILLAR_JUMP_SOUND = 2462;
const PAD_DIVE = 1115; // agilityarena_dive_player
const PAD_COLLAPSE = 271; // agilityarena_roofcollapse
const PAD_SOUND = 1379;
// agilityarena_handholds_firstreverse, _middlereverse, _lastreverse
const HANDHOLDS = [1121, 1122, 1124];
const HANDHOLD_SOUNDS = [2450, 2459, 2460];
const LEDGE_INTO = 753; // human_into_sidestepl
const LEDGE_SOUND = 2451;
const LOG_SOUND = 2470;
// Recorded in rsprox 241/900138: the wall, ledge, pillars and log pay it two ticks after the last move, and let the player
// go then; a pad pays it a tick after the dive, one tick before the player is let go.
// The squeeze and a walk off a pillar pay nothing. Not recorded, so none is given: the vines, the gaps and a failed crossing.
const CROSSING_XP = 5;
const SQUEEZE_IN = 746; // human_pipesqueeze
const SQUEEZE_OUT = 748; // human_pipeunsqueeze
const SQUEEZE_MESSAGE = "You squeeze through the narrow tunnel.";
// From the collision map (the Wiki gives no list): the floor below is four caverns with no way between them, and holes 4
// and 5 drop into the same one. A row lists a hole's cavern as boxes of [west, east, south, north] on level 1:
// neighbours' outlines interlock, so one box each won't do.
const WEST_CAVERN = [[2310, 2378, 9135, 9186], [2379, 2382, 9160, 9165], [2379, 2382, 9173, 9186]];
const EAST_CAVERN = [[2379, 2384, 9166, 9172], [2385, 2454, 9154, 9187], [2417, 2454, 9188, 9191]];
const MIDDLE_CAVERN = [[2387, 2416, 9188, 9191], [2374, 2422, 9192, 9264]];
const NORTH_CAVERN = [[2336, 2373, 9224, 9267], [2369, 2419, 9268, 9276]];
const CAVERNS_BELOW = [WEST_CAVERN, EAST_CAVERN, MIDDLE_CAVERN, NORTH_CAVERN, NORTH_CAVERN]; // by checkpoint
const ALL_CAVERNS = [...new Set(CAVERNS_BELOW)].flat();
const inBoxes = (boxes, [x, y, z]) => z === 1
  && boxes.some(([west, east, south, north]) => x >= west && x <= east && y >= south && y <= north);

/**
 * The holes' peeks. Recorded: none for Look-in (rsprox 241/900138 tick 163, main world), one for Look-in-all (rsprox
 * 237/1156 tick 22639, a Leagues world), and one for Look-in, only in recordings outside the shared set (revision 243,
 * main worlds). Ours: none for Look-in-all, and two or more of either.
 */
function peekText(count, all) {
  const where = all ? (count === 0 ? "any" : "one") + " of the caverns" : "this section of the caverns";
  if (count === 0) return `You peek down and see no adventurers inside ${where}.`;
  if (count === 1) return `You peek down and see one adventurer inside ${where}.`;
  return `You peek down and see ${count} adventurers inside ${all ? "the caverns" : where}.`;
}
// A wall decoration's rotation is the side of the tile its wall is on.
const WALL_SIDE = ["west", "north", "east", "south"];

function coords(location) {
  return [location.getX(), location.getY(), location.getZ()];
}

function distance(a, b) {
  return Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
}

function onTile(a, b) {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
}

/** The tiles after `from`, one step at a time, up to and including `to`. */
function line(from, to) {
  const tiles = [];
  let [x, y] = from;
  while (x !== to[0] || y !== to[1]) {
    x += Math.sign(to[0] - x);
    y += Math.sign(to[1] - y);
    tiles.push([x, y]);
  }
  return tiles;
}

// rsprox 241/900138 ticks 9-148: the client's BUSY varbit is on as each obstacle starts and off as it lets the player go.
// The vines, the gaps, the bars and a fall are not recorded and send none.
const BUSY = { busy: true };

/** An exact move that places the player on its end tile on the tick it starts, as live sends it. */
function glide(to, move) {
  return [{ move: to, ticks: 0, ...move }, { tele: to, preserveForceMovement: true }];
}

// ticks 42-97: each jump starts and places the player on the pillar on the same tick.
function pillarSteps(to) {
  return [
    ...glide(to, { speed: [30, 45], anim: PILLAR_JUMP, delay: 15 }),
    { sound: PILLAR_JUMP_SOUND, delay: 15 },
  ];
}

// A jump onto a pillar pays two ticks after the landing and lets the player go then (a walk click on that tick steps on the
// next one), but the next jump starts no earlier than 4 ticks after the last, whenever it is clicked (rsprox 241/900138 ticks
// 42-62 and 73-97: a click on the experience tick and one a tick later both jump on the 4th tick). See jumpPillar.
const PILLAR_JUMP_TICKS = 4;
const pillarJumpSteps = (to) => [BUSY, ...pillarSteps(to), { wait: 2 }, { xp: CROSSING_XP }];

// ticks 7-16: a step onto the support, then one exact move every 2 ticks facing the wall.
function wallSteps(from, to, { face }) {
  const [first, ...rest] = line(from, to);
  const steps = [{ walk: [first], arrive: true }, { wait: 2 }, BUSY, { wait: 1 }];
  rest.forEach((tile, index) => {
    const part = index === 0 ? 0 : index === rest.length - 1 ? 2 : 1;
    steps.push(
      ...glide(tile, { speed: part === 0 ? [46, 60] : [34, 52], anim: HANDHOLDS[part], dir: WALL_SIDE[face] }),
      { sound: HANDHOLD_SOUNDS[part], delay: part === 1 ? 35 : 0 },
    );
    steps.push({ wait: 2 });
  });
  steps.push({ xp: CROSSING_XP });
  return steps;
}

// ticks 23-34: the side-step, then a tile every 2 ticks with the scrape trailing the steps.
function ledgeSteps(from, to) {
  const steps = [BUSY, { anim: LEDGE_INTO }, { wait: 1 }];
  line(from, to).forEach((tile, index) => {
    steps.push({ walk: [tile], arrive: true });
    if (index === 0) steps.push({ sound: LEDGE_SOUND, loops: 3, delay: 10 });
    else if (index > 1) steps.push({ sound: LEDGE_SOUND, loops: 2 });
    steps.push({ wait: 2 });
  });
  steps.push({ sound: LEDGE_SOUND, loops: 2 }, { xp: CROSSING_XP });
  return steps;
}

// ticks 123-138: a tile every 2 ticks, the creak with the first step and a tick after each later one.
function logSteps(from, to) {
  const steps = [BUSY, { wait: 1 }];
  line(from, to).forEach((tile, index) => {
    steps.push({ walk: [tile], arrive: true });
    if (index === 0) steps.push({ sound: LOG_SOUND }, { wait: 2 });
    else steps.push({ wait: 1 }, { sound: LOG_SOUND }, { wait: 1 });
  });
  steps.push({ xp: CROSSING_XP });
  return steps;
}

// ticks 116-118: the message and squeeze, the far side a tick later, and the player let go a tick after that.
function squeezeSteps(from, to) {
  return [
    BUSY,
    { msg: { spam: SQUEEZE_MESSAGE } },
    { anim: SQUEEZE_IN },
    { wait: 1 },
    { tele: to },
    { anim: SQUEEZE_OUT },
    { wait: 1 },
  ];
}

/** Ours: the ticks and moves of the Ape Atoll course's bars, as no source shows these ones used. */
function barsSteps(to) {
  const north = to === BARS_NORTH;
  const dir = north ? "north" : "south";
  const [x, end, z] = to;
  const from = north ? BARS_SOUTH[1] : BARS_NORTH[1];
  const steps = [{ faceDir: dir }, { anim: BARS_JUMP_UP }, { wait: 1 }];
  for (let y = from + (north ? 1 : -1); y !== end; y += north ? 1 : -1) {
    steps.push({ move: [x, y, z], anim: BARS_MOVE, speed: [0, 30], dir, ticks: 1 });
  }
  steps.push({ move: to, anim: BARS_JUMP_DOWN, speed: [0, 30], dir, ticks: 1 }, { anim: -1 });
  return steps;
}

function attach(api, { hasAccess, entry }) {
  const {
    Animation, Area, Boundary, GameObject, Graphic, ItemIdentifiers: I, Location, MapObjects,
    ObjectIdentifiers: O, ObjectManager, RegionManager, Skill, TimedObjectReplacementTask,
  } = api.core;

  // ticks 105-107 and 146-148: the roof collapses over the pad for three ticks behind the dive.
  function collapse(tile, delay = 0) {
    return { run: ({ player }) => player.getPacketSender()
      .sendGlobalGraphic(Graphic.delayed(PAD_COLLAPSE, delay, 0), new Location(...tile)) };
  }

  function padSteps(from, to, { tile }) {
    return [
      BUSY,
      ...glide(to, { speed: [30, 49], anim: PAD_DIVE, delay: 20 }),
      collapse(tile, 20),
      { sound: PAD_SOUND, delay: 20 },
      { wait: 1 },
      collapse(tile),
      { xp: CROSSING_XP },
      { wait: 1 },
      collapse(tile),
    ];
  }

  const walkSteps = (from, to) => [{ walk: [to] }];
  const types = {
    scale: { ids: [O.ROCKS_118, O.ROCKS_119], option: "Scale" },
    swing: { ids: [O.VINE_27], option: "Swing", steps: (from, to) => [{ move: to, anim: VINE_SWING }] },
    vine: { ids: [O.VINE_28], option: "Walk on", steps: walkSteps, render: LOG_WALK },
    wall: { ids: [O.WALL_SUPPORT_4], option: "Climb", steps: wallSteps, keepAnimation: true },
    ledge: { ids: [O.ROCKY_LEDGE_4], option: "Walk-across", steps: ledgeSteps, render: LEDGE_WALK },
    pad: { ids: [O.PRESSURE_PAD_2], option: "Pass", steps: padSteps, keepAnimation: true },
    log: { ids: [O.LOG_BALANCE_24], option: "Walk-on", steps: logSteps, render: LOG_WALK },
    squeeze: { ids: [O.HOLE_43], option: "Squeeze-through", steps: squeezeSteps },
    gap: { ids: [O.GAP_43, O.GAP_44], option: "Jump-across", steps: (from, to) => [{ move: to, anim: JUMP }] },
  };
  const routes = new Map();
  for (const [type, rows] of Object.entries(crossings)) {
    const { ids, option, steps, render, keepAnimation } = types[type];
    for (const [tiles, a, b] of rows) {
      const [first, last = first] = tiles;
      const fixedLine = first.length === 2 && distance(first, last) > 0
        && (first[0] === last[0] || first[1] === last[1]) && type !== "squeeze";
      const clickTiles = fixedLine
        ? Array.from({ length: distance(first, last) + 1 }, (_, index) => [
          first[0] + index * Math.sign(last[0] - first[0]),
          first[1] + index * Math.sign(last[1] - first[1]),
        ])
        : tiles;
      const crossing = {
        option, steps, render, keepAnimation, type, branch: branches.get(first.join(",")),
        a: [a[0], a[1], a[2] ?? 1], b: [b[0], b[1], b[2] ?? 1],
      };
      for (const [x, y, z = 1] of clickTiles) {
        for (const id of ids) routes.set(`${id},${x},${y},${z}`, crossing);
      }
    }
  }

  const chestKeys = new Map([
    ["2653,9163,1", I.BRONZE_KEY_4],
    ["2668,9037,0", I.COMBAT_SCRATCHED_KEY],
    ["2670,9048,0", I.COMBAT_SCRATCHED_KEY],
    ["2665,9144,0", I.COMBAT_DAMAGED_KEY],
    ["2669,9149,0", I.COMBAT_DAMAGED_KEY],
  ]);
  const doorKeys = new Map([
    ["2610,9195,1", I.BRONZE_KEY_4],
    ["2648,9185,1", I.COMBAT_DAMAGED_KEY],
    ["2666,9189,1", I.COMBAT_SCRATCHED_KEY],
  ]);
  // The open chest each closed one shows its unlocker.
  const openChests = new Map([[O.CHEST_91, O.CHEST_92], [O.CHEST_93, O.CHEST_94]]);
  const unlockedChests = new WeakMap();

  /** Every click passes through here: some objects have no options for this player. */
  function optionOf(event) {
    return event.definition?.getActions?.()?.[event.clickType - 1];
  }

  function routeFor(event) {
    const at = coords(event.object.getLocation());
    const option = optionOf(event);
    if (event.objectId === O.SLICED_WEB_2 && option === "Pass through") {
      const [x, y, z] = at;
      const dy = event.object.getFace() % 2;
      return { type: "web", a: [x - (1 - dy), y - dy, z], b: [x + (1 - dy), y + dy, z] };
    }
    const route = routes.get([event.objectId, ...at].join(","));
    return route?.option === option ? route : null;
  }

  function routeObstacle(event) {
    if (!hasAccess(event.player) || event.itemId != null || event.destination) return;
    const route = routeFor(event);
    const { x, y, z } = event.sourceLocation;
    const from = [x, y, z];
    if (route) {
      const useA = route.a[2] === z && (route.b[2] !== z || distance(from, route.a) <= distance(from, route.b));
      const [tx, ty, tz] = useA ? route.a : route.b;
      if (tz === z) event.destination = { x: tx, y: ty, z: tz };
    } else if (event.objectId === O.PILLAR_64 && optionOf(event) === "Jump-on"
      && distance(from, coords(event.object.getLocation())) <= 2) {
      event.destination = event.sourceLocation;
    }
  }

  function atMapObject(id, tile) {
    return MapObjects.get(id, new Location(...tile), null);
  }

  // The Wiki describes the danger from the monkeys below. No separate
  // impact hit is documented for falling through the floor.
  function fall(player, tile, floor = null) {
    const checkpoint = checkpointFor(tile, player.getAttribute(ROUTE_ATTRIBUTE), player.getAttribute(LAST_HOLE_ATTRIBUTE));
    if (floor) player.getPacketSender().sendObjectAnimation(floor, new Animation(TILE_BREAK));
    obstacle.run({ player }, [
      { anim: FALL },
      { wait: 1 },
      { tele: [...checkpoint.fall, 1] },
    ], { agility: true });
  }

  function attempt(player, from, steps, { render = null, keepAnimation = false, branch } = {}) {
    if (wrongRoute(player, branch)) {
      player.sendMessage("Something about this route feels wrong.");
      fall(player, from);
      return;
    }
    const level = player.getSkillManager().getCurrentLevel(Skill.AGILITY);
    // The Wiki describes a skill-dependent risk but gives no threshold or
    // roll. Keep higher levels more reliable and retain a chance of failure.
    const failChance = Math.max(0.01, (100 - level) / 500);
    if (Math.random() < failChance) {
      fall(player, from);
    } else {
      obstacle.run({ player }, steps, { render, keepAnimation, agility: true });
    }
  }

  function cross({ player, object }, route) {
    const from = coords(player.getLocation());
    if (!onTile(from, route.a) && !onTile(from, route.b)) return;
    const to = onTile(from, route.a) ? route.b : route.a;
    if (route.type === "scale") {
      obstacle.run({ player }, [
        { anim: from[2] < to[2] ? CLIMB_UP : CLIMB_DOWN }, { wait: 1 }, { tele: to },
      ]);
      return;
    }
    if (route.type === "web") {
      if (!RegionManager.blocked(new Location(...to), null)) obstacle.run({ player }, [{ walk: [to] }]);
      return;
    }
    const loc = { tile: coords(object.getLocation()), face: object.getFace() };
    attempt(player, from, route.steps(from, to, loc), route);
  }

  // The tick of each player's last pillar jump (or of the jump now waiting); never saved.
  const lastPillarJump = new WeakMap();

  function jumpPillar({ player, object }) {
    const from = coords(player.getLocation());
    const to = coords(object.getLocation());
    const steps = Math.abs(from[0] - to[0]) + Math.abs(from[1] - to[1]);
    if (from[2] !== to[2] || steps < 1 || steps > 2) {
      player.sendMessage("You are too far away to jump to that pillar.");
      return;
    }
    const now = api.core.World.getProcessCycle();
    const wait = Math.max(0, (lastPillarJump.get(player) ?? -Infinity) + PILLAR_JUMP_TICKS - now);
    lastPillarJump.set(player, now + wait);
    const jump = pillarJumpSteps(to);
    attempt(player, from, wait > 0 ? [{ wait }, ...jump] : jump, { branch: branches.get(to.slice(0, 2).join(",")), keepAnimation: true });
  }

  function stepOffPillar(event) {
    const { player, destination } = event;
    if (!hasAccess(player) || obstacle.isBusy(player)) return;
    const from = coords(player.getLocation());
    if (from[2] !== 1 || from[0] < 2518 || from[0] > 2632 || from[1] < 9138 || from[1] > 9262) return;
    const to = [destination.x, destination.y, destination.z];
    const steps = Math.abs(from[0] - to[0]) + Math.abs(from[1] - to[1]);
    if (to[2] !== from[2] || steps < 1 || steps > 2 || !atMapObject(O.PILLAR_64, from)) return;
    if (RegionManager.blocked(new Location(...to), null) || atMapObject(O.DODGY_GROUND_2, to)) return;
    event.handled = true;
    attempt(player, from, pillarSteps(to));
  }

  function climbCheckpoint(event, tile, option) {
    const down = event.objectId === O.HOLE_44 && option === "Enter";
    const up = event.objectId === O.ROPE_30 && option === "Climb-up";
    if (!down && !up) return false;
    if (up && onTile(tile, EXIT_ROPE)) {
      lockChests(event.player);
      obstacle.run(event, [{ anim: CLIMB_UP }, { wait: 2 }, { tele: EXIT_ROPE_LANDING }]);
      return true;
    }
    // The first hole and its return rope already use recorded LocTeleports entries.
    const match = CHECKPOINTS.slice(1).find(checkpoint => onTile(tile, [...(down ? checkpoint.hole : checkpoint.rope), 1]));
    if (!match) return false;
    obstacle.run(event, [
      { anim: down ? CLIMB_DOWN : CLIMB_UP },
      { wait: down ? 1 : 2 },
      { tele: [...(down ? match.lower : match.upper), 1] },
    ]);
    return true;
  }

  /** Wiki (Hole (Kruk's Dungeon)): Look-in counts the players in the hole's own section, Look-in-all those in every one. */
  function peekDown(player, tile, all) {
    const hole = CHECKPOINTS.findIndex((checkpoint) => onTile(tile, [...checkpoint.hole, 1]));
    if (hole < 0) return false;
    const boxes = all ? ALL_CAVERNS : CAVERNS_BELOW[hole];
    let count = 0;
    api.core.World.getPlayers().forEach((other) => {
      if (other && other.getPrivateArea() == null && inBoxes(boxes, coords(other.getLocation()))) count++;
    });
    player.sendMessage(peekText(count, all));
    return true;
  }

  function shortcut(player, tile, option) {
    const end = SHORTCUT_ENDS.findIndex(([at]) => onTile(tile, at));
    if (option === "Investigate" && end >= 0) {
      player.setAttribute(SHORTCUT_ATTRIBUTE, end + 1);
      syncShortcut({ player });
      player.sendMessage("You discover a shortcut back to the dungeon entrance.");
      return true;
    }
    const unlocked = player.getAttribute(SHORTCUT_ATTRIBUTE);
    if (option !== "Enter" || !unlocked) return false;
    const to = end >= 0 ? SHORTCUT_ENTRANCE_BANK : SHORTCUT_ENDS[unlocked - 1]?.[1];
    if (to && (end >= 0 || onTile(tile, SHORTCUT_ENTRANCE))) player.moveTo(new Location(...to));
    return true;
  }

  function syncShortcut({ player }) {
    if (player.getAttribute(SHORTCUT_ATTRIBUTE)) player.getPacketSender().sendVarbit(SHORTCUT_VARBIT, 1);
  }

  // Wiki (Chest (Monkey Madness II)): Unlock opens the chest and the key is
  // found with Search. The unlock is the player's own, so only they see it open.
  function searchChest(player, object, tile, key, option) {
    const at = tile.join(",");
    if (option === "Unlock" && openChests.has(object.getId())) {
      const unlocked = unlockedChests.get(player) ?? new Map();
      if (!unlocked.has(at)) {
        const open = new GameObject(openChests.get(object.getId()), object.getLocation().clone(),
          object.getType(), object.getFace(), null).setOwner(player);
        ObjectManager.register(open, true);
        unlocked.set(at, open);
        unlockedChests.set(player, unlocked);
      }
      player.sendMessage("You unlock the chest.");
    } else if (option !== "Search" || !unlockedChests.get(player)?.has(at)) {
      player.sendMessage("The chest is locked.");
    } else if (player.getInventory().getFreeSlots() <= 0) {
      player.sendMessage("You need a free inventory slot for the key.");
    } else {
      player.getInventory().adds(key, 1);
      player.sendMessage("You find a key in the chest.");
    }
  }

  function lockChests(player) {
    const unlocked = unlockedChests.get(player);
    if (!unlocked) return;
    unlockedChests.delete(player);
    for (const open of unlocked.values()) {
      ObjectManager.deregister(open, true);
      // The despawn clears the owner's slot: show them the closed chest again.
      const at = open.getLocation();
      const closed = [...openChests].find(([, id]) => id === open.getId())?.[0];
      const base = closed != null ? MapObjects.get(closed, at, null) : null;
      if (base && player.getSession().isTileInScene(at.getX(), at.getY(), at.getZ())) {
        player.getPacketSender().sendObject(base);
      }
    }
  }

  function unlockDoor({ player, object }, tile, key) {
    const inventory = player.getInventory();
    if (inventory.getAmount(key) < 1) {
      player.sendMessage("You need the key to open this door.");
      return;
    }
    const [dx, dy] = [[-1, 0], [0, 1], [1, 0], [0, -1]][object.getFace()];
    const other = [tile[0] + dx, tile[1] + dy, tile[2]];
    const from = coords(player.getLocation());
    if (!onTile(from, other) && !onTile(from, tile)) return;
    if (key === I.BRONZE_KEY_4) inventory.deleteNumber(key, 1);
    player.sendMessage("You unlock the door and walk through.");
    obstacle.run({ player }, [{ walk: [onTile(from, tile) ? other : tile] }]);
  }

  function clearRockfall({ player, object }) {
    const findPickaxe = { player, pickaxe: null };
    api.emitCustomEvent("mining:best-pickaxe", findPickaxe);
    if (!findPickaxe.pickaxe) {
      player.sendMessage("You need a pickaxe to clear these rocks.");
      return;
    }
    const rubble = new GameObject(ROCKFALL_RUBBLE, object.getLocation().clone(), object.getType(), object.getFace(), null);
    player.performAnimation(findPickaxe.pickaxe.animation);
    api.getTaskManager().submit(new TimedObjectReplacementTask(object, rubble, 30, true));
  }

  function claimLadder(event) {
    const { player, object, objectId, clickType } = event;
    if (event.handled || (objectId !== O.BAMBOO_LADDER_19 && objectId !== O.BAMBOO_LADDER_3)) return;
    if (object.getDefinition().getActions()[clickType - 1] !== "Climb-up" || !hasAccess(player)) return;
    const [x, y, z] = coords(object.getLocation());
    // The upper copy also lets players stranded by the generic ladder climb leave.
    if (x !== 2510 || y !== 9173 || (z !== 1 && z !== 2)) return;
    event.handled = true;
    if (!obstacle.isBusy(player)) {
      lockChests(player);
      obstacle.run({ player }, [{ anim: CLIMB_UP }, { wait: 2 }, { tele: SURFACE_LANDING }]);
    }
  }

  const isBars = (event) => (event.objectId === O.MONKEYBARS_7 || event.objectId === O.MONKEYBARS_8)
    && optionOf(event) === "Swing across";

  function routeBars(event) {
    if (event.itemId != null || event.destination || !isBars(event)) return;
    const [x, y, z] = event.objectId === O.MONKEYBARS_7 ? BARS_SOUTH : BARS_NORTH;
    event.destination = { x, y, z };
  }

  /** Any other form, and a human, gets the transcript's refusal (Transcript:Monkeybars (Kruk's Dungeon)). */
  function swingBars(player) {
    const from = coords(player.getLocation());
    const south = onTile(from, BARS_SOUTH);
    if (!south && !onTile(from, BARS_NORTH)) return;
    const request = { player, form: null };
    api.emitCustomEvent("greegree:form", request);
    if (request.form !== "kruk") {
      player.sendMessage(BARS_REFUSED);
      return;
    }
    obstacle.run({ player }, barsSteps(south ? BARS_NORTH : BARS_SOUTH), { agility: true });
  }

  function handleObject(event) {
    const { player, object, objectId } = event;
    if (!object || !hasAccess(player)) return;
    const tile = coords(object.getLocation());
    const option = optionOf(event);
    const route = routeFor(event);
    if (isBars(event)) {
      event.handled = true;
      if (!obstacle.isBusy(player)) swingBars(player);
    } else if (route) {
      event.handled = true;
      if (!obstacle.isBusy(player)) cross(event, route);
    } else if (objectId === O.PILLAR_64 && option === "Jump-on") {
      event.handled = true;
      if (!obstacle.isBusy(player)) jumpPillar(event);
    } else if (objectId === O.ROCKFALL_3 && option === "Clear") {
      event.handled = true;
      clearRockfall(event);
    } else if ([O.CHEST_91, O.CHEST_92, O.CHEST_93, O.CHEST_94].includes(objectId) && chestKeys.has(tile.join(","))
      && ["Open", "Search", "Unlock"].includes(option)) {
      event.handled = true;
      searchChest(player, object, tile, chestKeys.get(tile.join(",")), option);
    } else if (objectId === O.HOLE_44 && (option === "Look-in" || option === "Look-in-all")) {
      event.handled = peekDown(player, tile, option === "Look-in-all");
    } else if ((objectId === O.BRONZE_DOOR || objectId === O.DOOR_550) && doorKeys.has(tile.join(",")) && option === "Open") {
      event.handled = true;
      if (!obstacle.isBusy(player)) unlockDoor(event, tile, doorKeys.get(tile.join(",")));
    } else if ([SHORTCUT_MULTI, O.WALL_163, O.PASSAGE_9].includes(objectId)) {
      event.handled = shortcut(player, tile, option);
    } else if (!obstacle.isBusy(player)) {
      event.handled = climbCheckpoint(event, tile, option);
    }
  }

  /** Standing where hole 3 or hole 4 is passes it; the last one passed is where falls after hole 4 and in the corridor return. */
  function notePassedHole(player, tile) {
    const hole = holeAt(tile);
    const last = player.getAttribute(LAST_HOLE_ATTRIBUTE) ?? 0;
    if (hole) {
      if (last !== hole) player.setAttribute(LAST_HOLE_ATTRIBUTE, hole);
    } else if (last && sectionOf(tile) < 2) {
      // Back at the entrance, or returned to it by the shortcut: the last visit's hole no longer applies.
      player.setAttribute(LAST_HOLE_ATTRIBUTE, 0);
    }
  }

  class KruksDungeon extends Area {
    process(mobile) {
      if (!mobile.isPlayer()) return;
      const player = mobile.getAsPlayer();
      if (!hasAccess(player) || obstacle.isBusy(player)) return;
      const tile = coords(player.getLocation());
      if (player.getLocation().equals(entry)) lockChests(player);
      const run = player.getRunningDirection();
      // A running player also stood on the intermediate tile in this tick.
      const running = run && (run.getX() || run.getY());
      if (running) notePassedHole(player, [tile[0] - run.getX(), tile[1] - run.getY(), tile[2]]);
      notePassedHole(player, tile);
      if (running) {
        const midway = [tile[0] - run.getX(), tile[1] - run.getY(), tile[2]];
        const floor = atMapObject(O.DODGY_GROUND_2, midway);
        if (floor) {
          fall(player, midway, floor);
          return;
        }
      }
      const floor = atMapObject(O.DODGY_GROUND_2, tile);
      if (floor) fall(player, tile, floor);
    }
  }

  api.persistAttribute(SHORTCUT_ATTRIBUTE, 0);
  api.persistAttribute(ROUTE_ATTRIBUTE, null);
  api.persistAttribute(LAST_HOLE_ATTRIBUTE, 0);
  api.registerArea(new KruksDungeon([new Boundary(2497, 2684, 9133, 9276, 1)]));
  api.onObjectRoute(routeObstacle);
  api.onObjectRoute(routeBars);
  api.onWalkRoute(stepOffPillar);
  // Ladders can run first and otherwise pairs the two underground copies.
  api.onCustomEvent("ladders:climb", claimLadder);
  api.onObjectInteraction(handleObject);
  api.onPlayerLogin(syncShortcut);
  // The open chests are runtime locs of the player's own: none outlives them.
  api.onPlayerLogout(({ player }) => lockChests(player));
}

module.exports = { attach, inBoxes, CAVERNS_BELOW };
