"use strict";

/**
 * The Piscarilius patrol (Patrolmen/Patrolwomen 6973-6980). They have no Attack option, and
 * back that up in the area's canAttack. While a player carries an artefact they pursue within
 * sight and an adjacent guard catches. The catch is deterministic proximity; the Wiki
 * documents no catch roll.
 *
 * Wiki: https://oldschool.runescape.wiki/w/Patrolman
 */

const Common = require("./Common.StealingArtefacts");

/** Normal world 662 t5074-5106 and world 328 t4814-4848. The unseen sides
 * of the north-house circuit and the south end of the long patrol are inferred.
 * Four still ticks separate arrival from the first step back on the shuttles.
 */
const TURN_WAIT = 4;

function patrolRoutes(ids) {
  return new Map([
    [ids.PATROLMAN, [[1751, 3766], [1757, 3766]]],
    [ids.PATROLMAN_2, [[1759, 3755], [1762, 3755]]],
    [ids.PATROLMAN_3, [[1764, 3746], [1775, 3746], [1775, 3756], [1764, 3756]]],
    [ids.PATROLWOMAN, [[1768, 3758], [1768, 3762], [1764, 3762], [1764, 3772],
      [1764, 3762], [1768, 3762]]],
    [ids.PATROLMAN_4, [[1766, 3773], [1770, 3773]]],
    // World 662 t5074-5084: west from x=1777, then still at 1771. The link
    // to the spawn and the return along the same pier are inferred.
    [ids.PATROLWOMAN_2, [[1778, 3731], [1778, 3738], [1771, 3738], [1778, 3738]]],
  ]);
}

function createWalks() {
  const { NpcIdentifiers: ids, PathFinder } = Common.getCore();
  const routes = patrolRoutes(ids);
  const walks = new WeakMap();

  function begin(npc) {
    const spawn = npc.getSpawnPosition(), id = npc.getId();
    const bridge = id === ids.PATROLMAN_6;
    const route = bridge ? [[spawn.getX(), spawn.getY()]] : routes.get(id);
    if (!route || npc.getPrivateArea()) return null;
    // Take over from the generic five-tile wander, including a step queued on startup.
    npc.setScriptedMovement(true);
    const queue = npc.getMovementQueue();
    if (queue.size() > 0) queue.reset();
    const walk = { route, index: 0, x: route[0][0], y: route[0][1], wait: 0 };
    walks.set(npc, walk);
    return walk;
  }

  function step(npc) {
    const walk = walks.get(npc) ?? begin(npc);
    if (!walk) return;
    const queue = npc.getMovementQueue(), at = npc.getLocation();
    if (!queue.getMobility().canMove()) return;
    // NPCs move before players process. A carrier still in sight replaces this
    // next step with its pursuit checkpoint. Once clear, rejoin where we left.
    if (walk.pursuing) {
      queue.reset();
      walk.pursuing = false;
      walk.next = null;
    }
    if (walk.next && at.getX() === walk.next[0] && at.getY() === walk.next[1]) {
      [walk.x, walk.y] = walk.next;
      walk.next = null;
    }
    if (queue.size() > 0 && !queue.isStepBlocked()) return;
    if (at.getX() !== walk.x || at.getY() !== walk.y) {
      PathFinder.calculateWalkRoute(npc, walk.x, walk.y, true);
      return;
    }
    const { route } = walk;
    if (route.length === 1) return;
    const [x, y] = route[walk.index];
    if (walk.x === x && walk.y === y) {
      const [prevX, prevY] = route.at(walk.index - 1);
      walk.index = (walk.index + 1) % route.length;
      const [nextX, nextY] = route[walk.index];
      // Wait where a shuttle turns back on itself, never at an ordinary corner.
      if (prevX === nextX && prevY === nextY) walk.wait = TURN_WAIT;
    }
    if (walk.wait > 0) {
      walk.wait--;
      return;
    }
    const dx = Math.sign(route[walk.index][0] - walk.x), dy = Math.sign(route[walk.index][1] - walk.y);
    if (queue.isStepBlocked()) queue.reset();
    walk.next = [walk.x + dx, walk.y + dy];
    queue.walkStep(dx, dy);
  }

  function pursue(npc) {
    const walk = walks.get(npc);
    if (walk) walk.pursuing = true;
  }

  return { step, pursue };
}

function createPatrol() {
  const walks = createWalks();
  const { Area, Boundary, PathFinder, RegionManager } = Common.getCore();
  const { minX, maxX, minY, maxY, z } = Common.PATROL_AREA;

  class PiscariliusPatrol extends Area {
    process(mobile) {
      if (mobile.isNpc?.()) return walks.step(mobile.getAsNpc());
      if (!mobile.isPlayer?.()) return;
      const player = mobile.getAsPlayer();
      if (!Common.carriedArtefactId(player) || Common.unavailable(player)) return;
      for (const npc of this.getNpcs()) {
        if (!Common.isGuard(npc.getId())) continue;
        const distance = npc.getLocation().getDistance(player.getLocation());
        if (distance > Common.SIGHT_RADIUS) continue;
        if (distance <= 1) {
          // A wall between the two tiles (the North house's ground floor) blocks the step
          // and the catch with it; guards camp the door until the carrier steps outside.
          if (RegionManager.canMovestart(npc.getLocation(), player.getLocation(), 1, 1, null)) {
            Common.guardCatch(player);
            return;
          }
          continue;
        }
        const movement = npc.getMovementQueue();
        if (!movement.getMobility().canMove()) continue;
        npc.setPositionToFace(player.getLocation());
        walks.pursue(npc);
        movement.setPursuitCheckpoint(PathFinder.naiveEntityDestination(npc, player));
      }
    }

    canAttack(attacker, target) {
      return target?.isNpc?.() && Common.isGuard(target.getId()) ? false : null;
    }
  }

  return new PiscariliusPatrol([new Boundary(minX, maxX, minY, maxY, z)]);
}

function startPatrol() {
  Common.getApi().registerArea(createPatrol());
}

module.exports = function registerPatrol(api) {
  Common.bind(api);
  // A broad area: registered at startup so a building's own area inside it wins (docs/agents/areas.md).
  api.onServerStartup(startPatrol);
};

module.exports.patrolRoutes = patrolRoutes;
module.exports._test = { createPatrol };
