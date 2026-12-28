"use strict";

/**
 * Monkey Madness II, chapter III: the Airship Platform. The boat's ladder (28620), the vines (28654) and the monkey
 * guards that patrol the walkways. Satchels, explosives and charges are in quests/MonkeyMadnessII.Quest.js.
 *
 * No recording shows the platform (docs/quests/monkey-madness-ii/README.md, "The Airship Platform"). Sources:
 * - Wiki, Monkey Madness II (guide): "Each guard's line of sight is 2-4 squares in front of them, including the square
 *   they stand on"; a caught player goes "back to the beginning of the platform" (Airship Platform), the explosives
 *   carried are soaked, while empty satchels and planted charges stay. Trivia: the guard shows "!" overhead.
 * - The Wiki's airship platform map and the cache's collision. On every floor the walkway is one tile wide with pockets
 *   beside it, and all 22 guards of npc-spawns.json stand on it.
 * Ours: how far each guard walks. Each keeps to the stretch of walkway around its spawn tile (`ROUTES`), walks a tile a
 * tick and stands `END_TICKS` on each end. Ours: a sight of three squares, the guard's own and the two ahead of it, the
 * middle of the Wiki's 2-4. With it a guard on the walkway sees into the pockets the map marks "Semi-safespot (Move
 * Quickly!)", which all lie straight ahead at a bend, and into no safespot but the walkway's own ends at the vines.
 */

const obstacle = require("../../skills/agility/ObstacleRunner.Agility");

const PLATFORM = Object.freeze({ minX: 2064, maxX: 2101, minY: 5383, maxY: 5434 });
const FLOORS = [1, 2, 3];
/** Beside the ladder to the boat (Wiki map, "Starting Point"; Quest Helper's path starts here). */
const START = [2066, 5404, 1];

/** Each guard's stretch of walkway: its two ends and the corners between them. */
const ROUTES = Object.freeze({
  // Plane 1.
  7122: [[2068, 5402], [2068, 5398], [2067, 5398], [2067, 5391], [2068, 5391], [2068, 5387]],
  7123: [[2069, 5386], [2075, 5386], [2075, 5387], [2078, 5387], [2078, 5386], [2080, 5386]],
  7124: [[2082, 5388], [2082, 5391], [2083, 5391], [2083, 5396], [2084, 5396], [2084, 5398], [2082, 5398], [2082, 5406]],
  7125: [[2070, 5408], [2071, 5408], [2071, 5409], [2078, 5409], [2078, 5408], [2080, 5408]],
  7126: [[2068, 5410], [2068, 5411], [2067, 5411], [2067, 5412], [2066, 5412], [2066, 5414], [2067, 5414], [2067, 5423],
    [2068, 5423], [2068, 5426], [2067, 5426], [2067, 5429], [2068, 5429], [2068, 5430], [2071, 5430], [2071, 5429],
    [2074, 5429], [2074, 5430], [2075, 5430], [2075, 5431], [2076, 5431], [2076, 5432], [2078, 5432], [2078, 5430],
    [2080, 5430]],
  7127: [[2083, 5413], [2083, 5419], [2082, 5419], [2082, 5420], [2081, 5420], [2081, 5423], [2082, 5423], [2082, 5426],
    [2081, 5426], [2081, 5428], [2082, 5428], [2082, 5429]],
  7128: [[2083, 5411], [2083, 5410], [2085, 5410], [2085, 5408], [2092, 5408], [2092, 5409], [2095, 5409]],
  7143: [[2099, 5425], [2099, 5427], [2097, 5427], [2097, 5431], [2093, 5431], [2093, 5430]],
  // Plane 2.
  7129: [[2069, 5409], [2071, 5409], [2071, 5408], [2074, 5408], [2074, 5409], [2078, 5409]],
  7130: [[2067, 5407], [2067, 5404], [2066, 5404], [2066, 5402], [2067, 5402], [2067, 5401], [2068, 5401], [2068, 5394],
    [2067, 5394], [2067, 5391], [2066, 5391], [2066, 5389], [2067, 5389], [2067, 5388], [2068, 5388], [2068, 5387],
    [2072, 5387], [2072, 5386], [2076, 5386], [2076, 5387], [2082, 5387]],
  7131: [[2068, 5410], [2067, 5410], [2067, 5413], [2068, 5413], [2068, 5416], [2067, 5416], [2067, 5421], [2068, 5421],
    [2068, 5426], [2067, 5426], [2067, 5430], [2069, 5430], [2069, 5431], [2070, 5431], [2070, 5432], [2074, 5432],
    [2074, 5431], [2075, 5431], [2075, 5430], [2078, 5430], [2078, 5431]],
  7132: [[2087, 5409], [2088, 5409], [2088, 5408], [2091, 5408], [2091, 5409], [2095, 5409]],
  7133: [[2098, 5404], [2098, 5401], [2097, 5401], [2097, 5400], [2096, 5400], [2096, 5399]],
  7134: [[2098, 5396], [2098, 5394], [2097, 5394], [2097, 5393], [2096, 5393], [2096, 5391], [2097, 5391], [2097, 5387],
    [2093, 5387], [2093, 5386], [2089, 5386], [2089, 5385], [2087, 5385]],
  7135: [[2097, 5424], [2097, 5426], [2098, 5426], [2098, 5429], [2097, 5429], [2097, 5430], [2089, 5430]],
  // Plane 3.
  7136: [[2067, 5420], [2067, 5416], [2068, 5416], [2068, 5413], [2067, 5413], [2067, 5410], [2068, 5410]],
  7137: [[2069, 5408], [2071, 5408], [2071, 5409], [2078, 5409], [2078, 5408]],
  7138: [[2080, 5408], [2081, 5408], [2081, 5407], [2084, 5407], [2084, 5408], [2092, 5408], [2092, 5409], [2095, 5409]],
  7139: [[2097, 5407], [2097, 5404], [2098, 5404], [2098, 5401], [2096, 5401], [2096, 5399]],
  7140: [[2082, 5387], [2082, 5388], [2087, 5388], [2087, 5387]],
  7141: [[2088, 5385], [2089, 5385], [2089, 5386], [2093, 5386], [2093, 5387], [2095, 5387]],
  7142: [[2096, 5392], [2096, 5391], [2097, 5391], [2097, 5388]],
});
const END_TICKS = 3;
const SIGHT_AHEAD = 2;

const VINE_PLANE = 2;
/** The walkway on either side of the gap the vines (28654, four tiles long from x 2081, on y 5408 and 5409) hang over. */
const VINE_BANKS = [2080, 2085];
const VINE_SWING = 750; // human_ropeswing, as the vines in Kruk's Dungeon
const VINE_XP = 2; // Wiki, Vine (Monkey Madness II, airship)

/** Every tile of a route, from its first end to its last. */
function routeTiles(corners) {
  const tiles = [corners[0]];
  for (const [toX, toY] of corners.slice(1)) {
    let [x, y] = tiles.at(-1);
    while (x !== toX || y !== toY) {
      x += Math.sign(toX - x);
      y += Math.sign(toY - y);
      tiles.push([x, y]);
    }
  }
  return tiles;
}

/**
 * `onCaught(player)`: a guard saw them, and they are back at the start. `onLeave(player)`: they take the ladder down to
 * the boat; the quest moves them.
 */
function attach(api, { onCaught, onLeave }) {
  const { Area, Boundary, Location, ObjectIdentifiers: O, RegionManager } = api.core;
  const patrols = new WeakMap();

  function patrolOf(npc) {
    let state = patrols.get(npc);
    if (state) return state;
    const tiles = routeTiles(ROUTES[npc.getId()]);
    const at = npc.getLocation();
    const index = tiles.findIndex(([x, y]) => x === at.getX() && y === at.getY());
    if (index < 0) return null;
    state = { tiles, index, step: index === tiles.length - 1 ? -1 : 1, wait: 0, facing: null, stepping: false };
    patrols.set(npc, state);
    npc.setScriptedMovement(true);
    npc.getMovementQueue().reset();
    return state;
  }

  /**
   * The guard's tick, after it has moved: notes the step it took, looks ahead and queues the next step. When its step did
   * not happen, whoever stands on that tile is in its way and is caught: past a bend that tile is not straight ahead.
   */
  function patrol(npc, players) {
    const state = patrolOf(npc);
    if (!state) return;
    const at = npc.getLocation();
    const next = state.tiles[state.index + state.step];
    const moved = next[0] === at.getX() && next[1] === at.getY();
    const blocked = state.stepping && !moved ? next : null;
    state.stepping = false;
    if (moved) {
      const [x, y] = state.tiles[state.index];
      state.facing = [next[0] - x, next[1] - y];
      state.index += state.step;
      if (state.index === 0 || state.index === state.tiles.length - 1) {
        state.step = -state.step;
        state.wait = END_TICKS;
      }
    }
    for (const player of players) if (sees(npc, state, player) || inTheWay(npc, blocked, player)) caught(npc, player);
    if (state.wait > 0) {
      state.wait--;
      return;
    }
    state.stepping = true;
    if (npc.getMovementQueue().size() > 0) return;
    const [x, y] = state.tiles[state.index + state.step];
    npc.getMovementQueue().walkStep(x - at.getX(), y - at.getY());
  }

  /** Whether `player` stands on the guard's tile or one of the next two straight ahead, with nothing in between. */
  function sees(npc, { facing }, player) {
    if (obstacle.isBusy(player)) return false; // mid-swing on the vine
    const from = npc.getLocation();
    const at = player.getLocation();
    if (at.getZ() !== from.getZ()) return false;
    const dx = at.getX() - from.getX();
    const dy = at.getY() - from.getY();
    if (dx === 0 && dy === 0) return true;
    if (!facing) return false;
    const ahead = dx * facing[0] + dy * facing[1];
    if (ahead < 1 || ahead > SIGHT_AHEAD || dx !== facing[0] * ahead || dy !== facing[1] * ahead) return false;
    for (let step = 1; step <= ahead; step++) {
      const tile = new Location(from.getX() + facing[0] * step, from.getY() + facing[1] * step, from.getZ());
      if (RegionManager.blocked(tile, null)) return false;
    }
    return true;
  }

  function inTheWay(npc, tile, player) {
    const at = player.getLocation();
    return tile !== null && !obstacle.isBusy(player) && at.getZ() === npc.getLocation().getZ()
      && at.getX() === tile[0] && at.getY() === tile[1];
  }

  function caught(npc, player) {
    npc.forceChat("!");
    player.getMovementQueue().walkToReset(); // the click on its way too
    player.getPacketSender().sendInterfaceRemoval();
    player.moveTo(new Location(...START));
    onCaught(player);
  }

  class AirshipPlatform extends Area {
    process(mobile) {
      if (!mobile.isNpc()) return;
      const npc = mobile.getAsNpc();
      if (ROUTES[npc.getId()]) patrol(npc, this.getPlayers());
    }
  }

  const optionOf = (event) => event.definition?.getActions?.()[event.clickType - 1];
  const isSwing = (event) => event.objectId === O.VINE_26 && optionOf(event) === "Swing"
    && event.object?.getLocation().getZ() === VINE_PLANE;

  /** The click walks to the end of the walkway on the player's side, in the clicked vine's row. */
  function routeVine(event) {
    if (event.itemId != null || event.destination || !isSwing(event)) return;
    const x = event.sourceLocation.x <= VINE_BANKS[0] ? VINE_BANKS[0] : VINE_BANKS[1];
    event.destination = { x, y: event.object.getLocation().getY(), z: VINE_PLANE };
  }

  /** Ours: no check of the vine's 55 Agility, which the quest already asks for, as no source has a refusal. */
  function swingVine(event) {
    if (event.handled || !isSwing(event)) return;
    event.handled = true;
    const { player } = event;
    const from = player.getLocation();
    const y = event.object.getLocation().getY();
    if (obstacle.isBusy(player) || from.getY() !== y || !VINE_BANKS.includes(from.getX())) return;
    const to = VINE_BANKS[0] + VINE_BANKS[1] - from.getX();
    obstacle.run({ player }, [{ move: [to, y, VINE_PLANE], anim: VINE_SWING, ticks: 2 }, { xp: VINE_XP }], { agility: true });
  }

  /** The ladder to the boat has no other end on the map, so the generic ladders leave it alone. */
  function climbToBoat(event) {
    if (event.handled || event.objectId !== O.LADDER_346) return;
    if (event.object.getDefinition().getActions()[event.clickType - 1] !== "Climb-down") return;
    event.handled = true;
    onLeave(event.player);
  }

  const { minX, maxX, minY, maxY } = PLATFORM;
  api.registerArea(new AirshipPlatform(FLOORS.map((z) => new Boundary(minX, maxX, minY, maxY, z))));
  api.onObjectRoute(routeVine);
  api.onObjectInteraction(swingVine);
  api.onCustomEvent("ladders:climb", climbToBoat);
}

module.exports = { attach, START, _test: { ROUTES, END_TICKS, SIGHT_AHEAD, routeTiles } };
