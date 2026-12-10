"use strict";

// Castle Wars' routes as a player learns them: the tiles to walk, the stairs and ladders to climb
// (the loc on a `from` tile, which lands on `to`), the team's energy barrier, the large doors and
// the river's stepping stones. Plain map knowledge: a route step names tiles and loc ids only.

const walk = (x, y, z) => ({ type: "walk", x, y, z });
const climb = (from, to, reach = 1) => ({ type: "climb", from, to, reach });
const barrier = (id, stand) => ({ type: "barrier", id, stand });
const door = (leaves, stand) => ({ type: "door", leaves, stand });
const stones = (tiles, ends) => ({ type: "stones", stones: tiles, ends });

const ID = {
  LARGE_DOOR_SARA: [4423, 4424], LARGE_DOOR_ZAM: [4427, 4428],
  SIDE_DOOR_SARA: 4465, SIDE_DOOR_ZAM: 4467,
  ENERGY_BARRIER_SARA: 4469, ENERGY_BARRIER_ZAM: 4470,
  STEPPING_STONE: 4411,
};

const bridgeWestToEast = () => [walk(2384, 3104, 0), walk(2386, 3103, 0), walk(2413, 3103, 0), walk(2415, 3103, 0)];
const bridgeEastToWest = () => bridgeWestToEast().reverse();
const southStones = () => stones([[2420, 3123], [2419, 3123], [2419, 3124], [2419, 3125], [2418, 3125]], [[2420, 3122, 0], [2417, 3125, 0]]);

const saraDoor = (stand) => door([[ID.LARGE_DOOR_SARA[0], 2426, 3088, 0], [ID.LARGE_DOOR_SARA[1], 2427, 3088, 0]], stand);
const zamDoor = (stand) => door([[ID.LARGE_DOOR_ZAM[0], 2373, 3119, 0], [ID.LARGE_DOOR_ZAM[1], 2372, 3119, 0]], stand);

const saraSpawnBarrier = barrier(ID.ENERGY_BARRIER_SARA, [2426, 3080, 1]);
const zamSpawnBarrier = barrier(ID.ENERGY_BARRIER_ZAM, [2376, 3131, 1]);
const saraLeaveSpawn = [saraSpawnBarrier, walk(2419, 3080, 1), climb([2419, 3080, 1], [2419, 3077, 0])];
const zamLeaveSpawn = [zamSpawnBarrier, walk(2378, 3134, 1), climb([2378, 3134, 1], [2378, 3133, 0])];
const saraThroughOwnDoor = [...saraLeaveSpawn, walk(2426, 3087, 0), saraDoor([2426, 3087, 0])];
const zamThroughOwnDoor = [...zamLeaveSpawn, walk(2372, 3120, 0), zamDoor([2372, 3120, 0])];
const saraFlagRoomUp = [climb([2428, 3081, 1], [2430, 3080, 2]), climb([2425, 3074, 2], [2426, 3074, 3]), walk(2429, 3074, 3)];
const zamFlagRoomAscent = [climb([2369, 3126, 1], [2369, 3127, 2]), climb([2374, 3131, 2], [2373, 3133, 3]), walk(2370, 3133, 3)];
const zamFlagRoomUp = [climb([2378, 3134, 0], [2378, 3133, 1]), ...zamFlagRoomAscent];
const saraGuardUp = [saraSpawnBarrier, ...saraFlagRoomUp];
const zamGuardUp = [barrier(ID.ENERGY_BARRIER_ZAM, [2373, 3127, 1]), ...zamFlagRoomAscent];
const saraDescent = [walk(2425, 3074, 3), climb([2425, 3074, 3], [2425, 3077, 2]), walk(2430, 3081, 2), climb([2430, 3081, 2], [2427, 3081, 1]), walk(2419, 3080, 1)];
const zamDescent = [walk(2374, 3133, 3), climb([2374, 3133, 3], [2374, 3130, 2]), walk(2369, 3126, 2), climb([2369, 3126, 2], [2372, 3126, 1]), walk(2378, 3134, 1)];
const tunnelDown = [walk(2399, 3099, 0), climb([2399, 3099, 0], [2399, 9500, 0]), walk(2400, 9504, 0)];

const ROUTES = {
  saradomin: {
    flagOut: [
      ...saraThroughOwnDoor, ...bridgeEastToWest(), walk(2385, 3134, 0),
      door([[ID.SIDE_DOOR_ZAM, 2384, 3134, 0]], [2385, 3134, 0]), ...zamFlagRoomUp,
    ],
    attackers: [
      { out: [...saraThroughOwnDoor, ...bridgeEastToWest(), walk(2371, 3118, 0)], raid: [walk(2372, 3120, 0), ...zamFlagRoomUp] },
      { out: [...saraThroughOwnDoor, walk(2424, 3095, 0), walk(2420, 3122, 0), southStones(), walk(2371, 3118, 0)], raid: [walk(2372, 3120, 0), ...zamFlagRoomUp] },
      { out: [...saraThroughOwnDoor, ...tunnelDown, walk(2369, 9525, 0), climb([2369, 9525, 0], [2369, 3126, 0])], raid: [walk(2372, 3120, 0), ...zamFlagRoomUp], noDoor: true },
    ],
    flagHome: [
      ...zamDescent, climb([2378, 3134, 1], [2378, 3133, 0]), walk(2372, 3120, 0), zamDoor([2372, 3120, 0]),
      ...bridgeWestToEast(), walk(2426, 3089, 0), saraDoor([2426, 3089, 0]), walk(2419, 3077, 0),
      climb([2419, 3078, 0], [2420, 3080, 1]), ...saraGuardUp,
    ],
    carryHome: [walk(2426, 3089, 0), saraDoor([2426, 3089, 0]), walk(2419, 3077, 0), climb([2419, 3078, 0], [2420, 3080, 1]), ...saraGuardUp],
    guardUp: saraGuardUp,
    descent: saraDescent,
    enemyDoor: { approach: [2371, 3118, 0], leaves: [[ID.LARGE_DOOR_ZAM[0], 2373, 3119, 0], [ID.LARGE_DOOR_ZAM[1], 2372, 3119, 0]] },
    // The doorman: out through the team's own large door to a post just outside it, and the doorway's tiles.
    doormanOut: [...saraThroughOwnDoor, walk(2426, 3089, 0)],
    doorman: { post: [2426, 3089, 0], doorway: [[2426, 3088], [2427, 3088]] },
  },
  zamorak: {
    flagOut: [
      ...zamThroughOwnDoor, ...bridgeWestToEast(), walk(2414, 3073, 0),
      door([[ID.SIDE_DOOR_SARA, 2415, 3073, 0]], [2414, 3073, 0]), walk(2421, 3073, 0),
      climb([2421, 3073, 0], [2421, 3074, 1]), ...saraFlagRoomUp,
    ],
    attackers: [
      { out: [...zamThroughOwnDoor, ...bridgeWestToEast(), walk(2428, 3089, 0)], raid: [walk(2419, 3077, 0), climb([2419, 3078, 0], [2420, 3080, 1]), ...saraFlagRoomUp] },
      { out: [...zamThroughOwnDoor, walk(2372, 3118, 0), walk(2400, 3120, 0), walk(2417, 3125, 0), southStones(), walk(2428, 3089, 0)], raid: [walk(2419, 3077, 0), climb([2419, 3078, 0], [2420, 3080, 1]), ...saraFlagRoomUp] },
      { out: [...zamThroughOwnDoor, ...tunnelDown, walk(2430, 9482, 0), climb([2430, 9482, 0], [2430, 3081, 0])], raid: [walk(2419, 3077, 0), climb([2419, 3078, 0], [2420, 3080, 1]), ...saraFlagRoomUp], noDoor: true },
    ],
    flagHome: [
      ...saraDescent, climb([2419, 3080, 1], [2419, 3077, 0]), walk(2426, 3087, 0), saraDoor([2426, 3087, 0]),
      ...bridgeEastToWest(), walk(2372, 3118, 0), zamDoor([2372, 3118, 0]), walk(2378, 3134, 0),
      climb([2378, 3134, 0], [2378, 3133, 1]), ...zamGuardUp,
    ],
    carryHome: [walk(2372, 3118, 0), zamDoor([2372, 3118, 0]), walk(2378, 3134, 0), climb([2378, 3134, 0], [2378, 3133, 1]), ...zamGuardUp],
    guardUp: zamGuardUp,
    descent: zamDescent,
    enemyDoor: { approach: [2428, 3089, 0], leaves: [[ID.LARGE_DOOR_SARA[0], 2426, 3088, 0], [ID.LARGE_DOOR_SARA[1], 2427, 3088, 0]] },
    doormanOut: [...zamThroughOwnDoor, walk(2372, 3118, 0)],
    doorman: { post: [2372, 3118, 0], doorway: [[2373, 3119], [2372, 3119]] },
  },
};

/** The floor a step is walked, or climbed from, on. */
function stepFloor(step) {
  if (step.type === "climb") return step.from[2];
  if (step.type === "barrier" || step.type === "door") return step.stand[2];
  if (step.type === "stones") return step.ends[0][2];
  return step.z;
}

/** The tiles a step starts from (for picking up a route where the bot stands). */
function stepTiles(step) {
  if (step.type === "climb") return [step.from];
  if (step.type === "barrier" || step.type === "door") return [step.stand];
  if (step.type === "stones") return step.ends;
  return [[step.x, step.y]];
}

module.exports = { ROUTES, ID, stepFloor, stepTiles };
