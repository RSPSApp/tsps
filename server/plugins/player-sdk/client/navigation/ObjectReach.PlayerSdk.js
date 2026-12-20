"use strict";
const { ownTile, clientScene } = require("../mirror/ClientScene.PlayerSdk"); // the client's own position: one feed (ClientScene), not a live-player read here

/**
 * The instance whose map the client's scene was built from, or null in the open world: the one place the SDK takes a player's
 * private area. The client is told it is in one by its region rebuild (REBUILD_REGION, the instance's template chunks) or a boat's
 * (it stands in a deck scene); only then is the instance consulted, and only for its map: the route finder, reach checks and the
 * object index take its collision and loc layer, a static copy of the template map that a client builds the same from the palette.
 */
function mapLayer(player) {
  const decoded = require("../mirror/ClientView.PlayerSdk").track(player, require("../../../../src/main/typescript/elvarg/game/World").World).scene;
  const self = decoded.players.get(decoded.localIndex);
  const onDeck = !!self && [...decoded.boats.values()].some((boat) => boat.scene && require("../mirror/Scene.PlayerSdk").inDeck(boat, self.x, self.y));
  if (!decoded.region?.instance && !onDeck) return null;
  return player.getPrivateArea?.() ?? null;
}

/**
 * Wall-aware object reach from the core route finder: true when the bot can
 * route to an interaction tile of the object from where it stands (object shape
 * and facing included).
 *
 * Actions that hand a nearby target to the core `walkToObject`/`walkToEntity`
 * must check this first. Core routing fails silently when a wall, fence or
 * closed gate is between - the arrival callback never fires - while the brain's
 * movement path runs the traversal hooks (`DoorOpening`, `ShortcutCrossing`,
 * `Climbing`) that open, climb or cross the way.
 *
 * `createEntityReachChecker` is the NPC counterpart: it routes into clicking
 * reach of the entity (`reachedAbsolute` from the route's end), so a spot behind
 * a level-locked door (the Fishing Guild below 68) reads as unreachable even
 * though a `moveNear` route to just outside the door exists.
 *
 * No core route finder (unit tests) means "assume reachable": the core walk is
 * then the old behaviour.
 */
/** A route finder, or null when the core has none (unit tests: assume reachable). */
function routeFinderFor(core) {
  const RouteFinder = core?.RsmodRouteFinding ?? null;
  return RouteFinder ? new RouteFinder() : null;
}

/** The source-side route fields both checks share, read from where the player stands. */
// Queries' map questions pass a stand-in, not the player: `routeFrom()` gives the tile its client shows and the map layer it loaded,
// already worked out from the player's packets (canReachObject and canReachEntity threw "player.getPacketSender is not a function"
// reading them again from the stand-in). A player (approachBlockedObject) is read as before.
function sourceRoute(player) {
  const given = player.routeFrom?.();
  const from = given ?? ownTile(player);
  return {
    level: from.z,
    srcX: from.x,
    srcY: from.y,
    srcSize: Math.max(1, Math.floor(player.getSize?.() ?? 1)),
    privateArea: given ? given.layer ?? null : mapLayer(player),
  };
}

function createObjectReachChecker(core) {
  const routeFinder = routeFinderFor(core);
  if (!routeFinder) {
    return () => true;
  }
  return function canReach(player, object) {
    const objectLoc = object.getLocation();
    const definition = object.getDefinition?.();
    return routeFinder.findRoute({
      ...sourceRoute(player),
      destX: objectLoc.getX(), destY: objectLoc.getY(),
      destWidth: Math.max(1, definition?.getSizeX?.() ?? 1),
      destLength: Math.max(1, definition?.getSizeY?.() ?? 1),
      locAngle: object.getFace?.() ?? 0, locShape: object.getType?.() ?? 10,
      moveNear: false, blockAccessFlags: 0, maxWaypoints: 25,
    }).success === true;
  };
}

function createEntityReachChecker(core) {
  const routeFinder = routeFinderFor(core);
  if (!routeFinder) {
    return () => true;
  }
  return function canReach(player, entity) {
    // Where the client sees the entity (its scene); one it does not see, it cannot walk to.
    // Queries.canReachEntity's target carries where its client sees it (`seenAt`, read from the scene already).
    const seen = entity.seenAt ?? clientScene(core, player).of(entity);
    if (!seen) return false;
    const at = { getX: () => seen.x, getY: () => seen.y };
    const source = sourceRoute(player);
    const size = Math.max(1, Math.floor(entity.getSize?.() ?? 1));
    const route = routeFinder.findRoute({
      ...source,
      destX: at.getX(), destY: at.getY(), destWidth: size, destLength: size,
      locAngle: 0, locShape: -2, moveNear: true, blockAccessFlags: 0,
      maxWaypoints: 25,
    });
    if (!route.success) {
      return false;
    }
    return routeFinder.reachedAbsolute({
      level: source.level, srcX: route.endX, srcY: route.endY, srcSize: source.srcSize,
      destX: at.getX(), destY: at.getY(), destWidth: size, destLength: size,
      locShape: -2, privateArea: source.privateArea,
    }) === true;
  };
}

module.exports = {
  mapLayer,
  createObjectReachChecker,
  createEntityReachChecker,
};
