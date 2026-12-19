"use strict";

const crossings = require("./Crossings.MonkeyMadnessII");
const obstacle = require("../../skills/agility/ObstacleRunner.Agility");

const SHORTCUT_ATTRIBUTE = "monkey-madness-ii:maze-return";
const SHORTCUT_VARBIT = 5029; // mm2_maze_return
const SHORTCUT_MULTI = 28814; // mm2_maze_return_multi
const SURFACE_LANDING = [2714, 2787, 0];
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
  { hole: [2571, 9168], rope: [2378, 9168], upper: [2572, 9168], lower: [2379, 9169], fall: [2384, 9169] },
  { hole: [2606, 9189], rope: [2414, 9188], upper: [2607, 9189], lower: [2413, 9189], fall: [2414, 9193] },
  { hole: [2607, 9268], rope: [2415, 9267], upper: [2607, 9269], lower: [2414, 9268], fall: [2416, 9271] },
  { hole: [2556, 9264], rope: [2363, 9264], upper: [2555, 9264], lower: [2363, 9263], fall: [2368, 9263] },
];

const CLIMB_UP = 828;
const CLIMB_DOWN = 827;
const JUMP = 769; // human_steppingstonejump
const FALL = 766; // human_falling
const ROCKFALL_RUBBLE = 28787; // mm2_rocks_rubble
const TILE_BREAK = 7216; // mm2_cave_floor_tile_breaking
const LEDGE_WALK = 853; // human_ledge_walk_left
const LOG_WALK = 762; // human_walk_logbalance
const WALL_CLIMB = 4435; // human_climbing_loop
const VINE_SWING = 750; // human_ropeswing
const SQUEEZE = 749; // human_doublepipesqueeze

function coords(location) {
  return [location.getX(), location.getY(), location.getZ()];
}

function distance(a, b) {
  return Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
}

function onTile(a, b) {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
}

function attach(api, { hasAccess, entry }) {
  const {
    Animation, Area, Boundary, GameObject, ItemIdentifiers: I, Location, MapObjects,
    ObjectIdentifiers: O, RegionManager, Skill, TimedObjectReplacementTask,
  } = api.core;
  const types = {
    scale: [[O.ROCKS_118, O.ROCKS_119], "Scale"],
    swing: [[O.VINE_27], "Swing", VINE_SWING],
    vine: [[O.VINE_28], "Walk on", null, LOG_WALK],
    wall: [[O.WALL_SUPPORT_4], "Climb", null, WALL_CLIMB],
    ledge: [[O.ROCKY_LEDGE_4], "Walk-across", null, LEDGE_WALK],
    pad: [[O.PRESSURE_PAD_2], "Pass"],
    log: [[O.LOG_BALANCE_24], "Walk-on", null, LOG_WALK],
    squeeze: [[O.HOLE_43], "Squeeze-through", SQUEEZE],
    gap: [[O.GAP_43, O.GAP_44], "Jump-across", JUMP],
  };
  const routes = new Map();
  for (const [type, rows] of Object.entries(crossings)) {
    const [ids, option, anim, render] = types[type];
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
      const crossing = { option, anim, render, a: [a[0], a[1], a[2] ?? 1], b: [b[0], b[1], b[2] ?? 1], type };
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
  const unlockedChests = new WeakMap();
  const lastCheckpoint = new WeakMap();

  function optionOf(event) {
    return event.definition?.getActions?.()[event.clickType - 1];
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
    const checkpoint = lastCheckpoint.get(player) ?? CHECKPOINTS.reduce((nearest, entry) =>
      distance(tile, entry.hole) < distance(tile, nearest.hole) ? entry : nearest);
    if (floor) player.getPacketSender().sendObjectAnimation(floor, new Animation(TILE_BREAK));
    obstacle.run({ player }, [
      { anim: FALL },
      { wait: 1 },
      { tele: [...checkpoint.fall, 1] },
    ], { agility: true });
  }

  function attempt(player, from, to, anim, render) {
    const level = player.getSkillManager().getCurrentLevel(Skill.AGILITY);
    // The Wiki describes a skill-dependent risk but gives no threshold or
    // roll. Keep higher levels more reliable and retain a chance of failure.
    const failChance = Math.max(0.01, (100 - level) / 500);
    if (Math.random() < failChance) {
      fall(player, from);
    } else if (render != null) {
      obstacle.run({ player }, [{ walk: [to] }], { render, agility: true });
    } else if (anim != null) {
      obstacle.run({ player }, [{ move: to, anim }], { agility: true });
    } else {
      obstacle.run({ player }, [{ walk: [to] }], { agility: true });
    }
  }

  function cross({ player }, route) {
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
    attempt(player, from, to, route.anim, route.render);
  }

  function jumpPillar({ player, object }) {
    const from = coords(player.getLocation());
    const to = coords(object.getLocation());
    const steps = Math.abs(from[0] - to[0]) + Math.abs(from[1] - to[1]);
    if (from[2] !== to[2] || steps < 1 || steps > 2) {
      player.sendMessage("You are too far away to jump to that pillar.");
      return;
    }
    attempt(player, from, to, JUMP);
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
    attempt(player, from, to, JUMP);
  }

  function climbCheckpoint(event, tile, option) {
    const down = event.objectId === O.HOLE_44 && option === "Enter";
    const up = event.objectId === O.ROPE_30 && option === "Climb-up";
    if (!down && !up) return false;
    // The first hole and its return rope already use recorded LocTeleports entries.
    const match = CHECKPOINTS.slice(1).find(checkpoint => onTile(tile, [...(down ? checkpoint.hole : checkpoint.rope), 1]));
    if (!match) return false;
    lastCheckpoint.set(event.player, match);
    obstacle.run(event, [
      { anim: down ? CLIMB_DOWN : CLIMB_UP },
      { wait: down ? 1 : 2 },
      { tele: [...(down ? match.lower : match.upper), 1] },
    ]);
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

  function searchChest(player, tile, key, option) {
    const at = tile.join(",");
    if (option === "Unlock") {
      const unlocked = unlockedChests.get(player) ?? new Set();
      unlocked.add(at);
      unlockedChests.set(player, unlocked);
      player.sendMessage("You unlock the chest.");
    } else if (!unlockedChests.get(player)?.has(at)) {
      player.sendMessage("The chest is locked.");
    } else if (player.getInventory().getFreeSlots() <= 0) {
      player.sendMessage("You need a free inventory slot for the key.");
    } else {
      player.getInventory().adds(key, 1);
      player.sendMessage("You find a key in the chest.");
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
      lastCheckpoint.delete(player);
      unlockedChests.delete(player);
      obstacle.run({ player }, [{ anim: CLIMB_UP }, { wait: 2 }, { tele: SURFACE_LANDING }]);
    }
  }

  function handleObject(event) {
    const { player, object, objectId } = event;
    if (!object || !hasAccess(player)) return;
    const tile = coords(object.getLocation());
    const option = optionOf(event);
    const route = routeFor(event);
    if (route) {
      event.handled = true;
      if (!obstacle.isBusy(player)) cross(event, route);
    } else if (objectId === O.PILLAR_64 && option === "Jump-on") {
      event.handled = true;
      if (!obstacle.isBusy(player)) jumpPillar(event);
    } else if (objectId === O.ROCKFALL_3 && option === "Clear") {
      event.handled = true;
      clearRockfall(event);
    } else if ((objectId === O.CHEST_91 || objectId === O.CHEST_93) && chestKeys.has(tile.join(","))
      && ["Open", "Search", "Unlock"].includes(option)) {
      event.handled = true;
      searchChest(player, tile, chestKeys.get(tile.join(",")), option);
    } else if ((objectId === O.BRONZE_DOOR || objectId === O.DOOR_550) && doorKeys.has(tile.join(",")) && option === "Open") {
      event.handled = true;
      if (!obstacle.isBusy(player)) unlockDoor(event, tile, doorKeys.get(tile.join(",")));
    } else if ([SHORTCUT_MULTI, O.WALL_163, O.PASSAGE_9].includes(objectId)) {
      event.handled = shortcut(player, tile, option);
    } else if (!obstacle.isBusy(player)) {
      event.handled = climbCheckpoint(event, tile, option);
    }
  }

  class KruksDungeon extends Area {
    process(mobile) {
      if (!mobile.isPlayer()) return;
      const player = mobile.getAsPlayer();
      if (!hasAccess(player) || obstacle.isBusy(player)) return;
      const tile = coords(player.getLocation());
      if (player.getLocation().equals(entry)) {
        lastCheckpoint.delete(player);
        unlockedChests.delete(player);
      }
      const checkpoint = CHECKPOINTS.find(entry => distance(tile, entry.hole) <= 2);
      if (checkpoint) lastCheckpoint.set(player, checkpoint);
      const run = player.getRunningDirection();
      // A running player also stood on the intermediate tile in this tick.
      if (run && (run.getX() || run.getY())) {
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
  api.registerArea(new KruksDungeon([new Boundary(2497, 2684, 9133, 9276, 1)]));
  api.onObjectRoute(routeObstacle);
  api.onWalkRoute(stepOffPillar);
  // Ladders can run first and otherwise pairs the two underground copies.
  api.onCustomEvent("ladders:climb", claimLadder);
  api.onObjectInteraction(handleObject);
  api.onPlayerLogin(syncShortcut);
}

module.exports = { attach };
