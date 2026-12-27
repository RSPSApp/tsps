"use strict";

// The `queries` group. One class per core it is installed on (Install.PlayerSdk.js joins them).
// Topic: Routes

const { botWorld, gameObjectIn, locationOf, reachCheckers } = require("../../runtime/Queries.PlayerSdk").shared;
const { FINE_UNITS_PER_TILE, SeaRoutes, Travel, planRoute } = require("../../runtime/Sdk.PlayerSdk").shared;
const SeaHazards = require("../../data/SeaHazards.PlayerSdk");
const SeaCreatures = require("../../data/SeaCreatures.PlayerSdk");

/** The longest side of a seaMap box. */
const SEA_MAP_SIDE = 512;
/** The longest side of a walkMap box. */
const WALK_MAP_SIDE = 64;

// Installed on ClientQueries by Queries.PlayerSdk.js, which holds the class, its state and its shared helpers.
class QueriesQueriesRoutes {
  /** Whether a tile is blocked for the player (walls, objects; its instance's own map). */
  tileBlocked(handle, tile) {
    const player = this._srv(handle);
    return this.core.RegionManager.blocked(locationOf(this.core, tile), this._region(handle)) === true;
  }

  /** Whether the player, standing on `from`, could hit `to` with a projectile (no wall between). */
  projectileClear(handle, from, to) {
    // The map's sight lines between two tiles, in the map layer the client loaded; the shooter is only a size and that layer.
    return this.core.RegionManager.canProjectileAttack(
      this._mapActor(handle), locationOf(this.core, from), locationOf(this.core, to)) === true;
  }

  /** Whether something stops the player walking (a freeze, a stun, a cutscene). */
  movementBlocked(handle) {
    return this.frozen(handle) || (this._clientState(handle) ? this.onCooldown(handle, "stun") : false);
  }

  /** Whether a fire can be lit on the tile: walkable, no object, no fire (a bank floor refuses). */
  fireTileClear(handle, tile) {
    const area = this._region(handle);
    const { Location, RegionManager } = this.core;
    const at = new Location(tile.x, tile.y, tile.z);
    // A loc standing on the tile (a fire, a tree, a table; not a wall on its edge or a ground decoration) is in the client's scene.
    const player = this._srv(handle);
    const occupied = !!player && require("../mirror/ClientWorld.PlayerSdk").sceneObjects(this.core, player, Math.max(
      Math.abs(tile.x - (require("../mirror/ClientScene.PlayerSdk").ownTile(player)?.x ?? tile.x)),
      Math.abs(tile.y - (require("../mirror/ClientScene.PlayerSdk").ownTile(player)?.y ?? tile.y)),
    )).some((object) => object.x === tile.x && object.y === tile.y && object.z === tile.z && object.type >= 9 && object.type <= 21);
    return !RegionManager.blocked(at, area) && !occupied &&
      require("../../../skills/Firemaking.plugin").isFireTileBlocked?.(at, area) !== true;
  }

  /** Whether the bot can walk to where it can use the object from here (a fence, a shut gate: no). */
  canReachObject(handle, object) {
    const source = this._source(handle);
    const found = gameObjectIn(this.core, this._region(handle), object);
    return !!source && !!found && reachCheckers(this.core).object(source, found);
  }

  /** Whether the route finder can get `handle` into clicking reach of another entity (a player or an NPC in view). */
  canReachEntity(handle, other) {
    const source = this._source(handle);
    const tile = this.location(other);
    if (!source || !tile) return false;
    const npc = this.npcId(other);
    const size = npc >= 0 ? Number(this.core.NpcDefinition.forId(npc)?.getSize?.() ?? 1) : 1;
    const at = locationOf(this.core, tile);
    return reachCheckers(this.core).entity(source, { getLocation: () => at, getSize: () => size, seenAt: { x: tile.x, y: tile.y } });
  }

  /**
   * Whether the route planner can get the bot to a far spot `{ x, y, z }`: true, false, or
   * undefined while it is still planning (its per-tick budget is spent: ask again next tick).
   */
  routeExists(handle, spot, nowMs) {
    const player = this._srv(handle);
    const check = botWorld().routes?.canReachSpot ?? require("../navigation/LongRoutes.PlayerSdk").canReachSpot;
    return check(player, spot, nowMs);
  }

  /** Whether the player may teleport to `tile` now, from Wilderness level `wildernessLevel` or lower. */
  canTeleport(handle, tile, wildernessLevel = 20) {
    // What a client can tell before it tries: not busy or stunned (a frozen player can teleport), not above the level limit in the Wilderness, not
    // teleblocked there (a Tele Block still counts in the Ferox Enclave, which is off Wilderness ground for the rest). Whether the destination itself allows it, the game says when the player tries.
    if (this.busy(handle) || (this._clientState(handle) ? this.onCooldown(handle, "stun") : false)) return false;
    if (this.wildernessLevel(handle) > wildernessLevel) return false;
    return !this.teleblocked(handle) || !this.core.Wilderness.isInLocation(locationOf(this.core, this.location(handle)));
  }
}

// Installed on PlayerSDK by Sdk.PlayerSdk.js, which holds the class, its state and its shared helpers.
class SdkQueriesRoutes {
  /**
   * The walking route to a tile on this plane, without walking it: `{ result, from, destination,
   * tiles, waypoints }` from the long-route planner. A waypoint through a closed door or gate
   * carries `door: true` and the `doors` there; doors are never opened.
   */
  findPath(x, y, { exact = false } = {}) {
    const p = this.player();
    const from = this._here();
    const destination = { x, y, z: from.z };
    const doors = new Map();
    const doorsAt = (dx, dy, dz) => {
      const key = `${dx},${dy},${dz}`;
      if (!doors.has(key)) doors.set(key, this.isDoorTemporarilyBlocked(dx, dy, dz) ? [] : this._doorsAt(p, dx, dy, dz));
      return doors.get(key);
    };
    const plan = planRoute({
      from, to: { x, y },
      ...(exact ? { goalReach: 0, exactOnly: true } : {}),
      getFlag: require("../mirror/ClientCollision.PlayerSdk").flagsFor(p, this.core), // the client's map: its scene's, the cache's beyond
      isDoor: (dx, dy, dz) => doorsAt(dx, dy, dz).length > 0,
    });
    if (!plan) return { result: "no-route", from, destination, waypoints: [] };
    const waypoints = plan.waypoints.map((point, index, points) => {
      if (!point.door) return point;
      const before = points[index - 1] ?? from;
      return { ...point, doors: [...doorsAt(point.x, point.y, point.z), ...doorsAt(before.x, before.y, before.z)] };
    });
    return { result: "planned", from, destination, tiles: plan.tiles, waypoints };
  }

  /**
   * How a walk goes inside a box on this plane, for a script that plans its own steps (a maze, a floor of hazards): by tile ("x,y"), the
   * tiles `{ x, y }` one step away, walls and corners counted. A box is `{ minX, maxX, minY, maxY }`, at most 64 tiles a side; tiles nobody can stand on are left out.
   */
  walkMap({ minX, maxX, minY, maxY }) {
    if (maxX - minX >= WALK_MAP_SIDE || maxY - minY >= WALK_MAP_SIDE) throw new RangeError(`walkMap takes a box of at most ${WALK_MAP_SIDE} tiles a side`);
    const { stepsFrom, BLOCKED } = require("../../../agent/mcp/TravelRoutes.AgentMcp");
    const { z } = this._here();
    const getFlag = require("../mirror/ClientCollision.PlayerSdk").flagsFor(this.player(), this.core);
    const inside = ({ x, y }) => x >= minX && x <= maxX && y >= minY && y <= maxY;
    const steps = {};
    for (let x = minX; x <= maxX; x++) {
      for (let y = minY; y <= maxY; y++) {
        if (getFlag(x, y, z) & BLOCKED) continue;
        steps[`${x},${y}`] = stepsFrom(x, y, z, { getFlag, transportsAt: () => [], doorAt: () => null, transports: false }).filter(inside).map((step) => ({ x: step.x, y: step.y }));
      }
    }
    return steps;
  }

  /** findPath in rs-sdk's shape: `{ success, waypoints: [{ x, z, level }], reachedDestination }`, z being y. */
  async sendFindPath(x, y, maxWaypoints = 500) {
    const route = this.findPath(x, y);
    if (route.result !== "planned") return { success: false, waypoints: [], error: `No route to (${x}, ${y})` };
    const last = route.waypoints.at(-1);
    return {
      success: true,
      waypoints: route.waypoints.slice(0, maxWaypoints).map((point) => ({ x: point.x, z: point.y, level: point.z })),
      reachedDestination: !!last && Math.max(Math.abs(last.x - x), Math.abs(last.y - y)) <= 1,
    };
  }

  /**
   * A route to (x, y, z) the way a player goes anywhere on the main map: walking on every floor,
   * joined by the live game's doors, stairs, ladders, shortcuts, boats and other transports
   * (plugins/player-sdk/client/navigation/Travel.PlayerSdk.js), using only those whose requirements (skills, items, quests,
   * varbits) this player meets. `{ result: "planned", legs: [{ kind: "walk", tiles } | { kind:
   * "transport", transport, arrive }], cost }`; `{ result: "needs-requirements", needs }` when only
   * transports this player can't use lead there; `{ result: "no-route" }`. `avoid` lists transport
   * keys (from a leg's `key`) or whole kinds (`"charter_ships"`, a leg's `transport.type`) to route around. `maxExpansions` bounds each search (a quick "is it near" check): a search it, or the
   * planner's own bound, stops is `{ result: "no-route", reason: "search-limit" }`, not remembered. actions.planRoute is the same plan spread over game ticks. `reach` (0 to 10
   * tiles) ends the route that close to (x, y), as a player stands across a bank booth or a counter from the NPC behind it: a route to a
   * tile no one can stand on (a banker, a booth) is then one search that arrives, not a search of the whole map that never does. Default:
   * within 1 tile; `exact` means 0.
   */
  planTravel(x, y, z, options = {}) {
    return Travel.drive(this._planning(x, y, z, options));
  }

  /**
   * A route over open water from the boat this player is aboard to within `tolerance` tiles of (x, y), the whole hull
   * kept off the land (a wider berth first, a narrower one where a channel needs it; SeaRoutes.PlayerSdk.js):
   * `{ result: "planned", waypoints: [{ x, y }], length, clearance }`, `{ result: "no-route", reason }` or
   * `{ result: "not-aboard" }`. actions.sailTo steers along it. It keeps out of reefs, storms
   * and the sea's other hazards, as the map draws them, unless no other way is found, and goes round the places where aggressive sea creatures
   * live when that is not far longer.
   */
  planSail(x, y, { tolerance = 2 } = {}) {
    // The boat the client stands on (its world entity), its hull the boat type's (static deck data), the sea the map's.
    const { BoatManager } = this.core;
    const boat = this.getWorldEntities().find((entity) => entity.aboard);
    if (!boat) return { result: "not-aboard" };
    const from = { x: Math.floor(boat.fineX / FINE_UNITS_PER_TILE), y: Math.floor(boat.fineY / FINE_UNITS_PER_TILE) };
    const hull = require("../mirror/ClientScene.PlayerSdk").deckOf(boat.configId)?.hull;
    return SeaRoutes.planSail((tx, ty) => BoatManager.isSailable(tx, ty, boat.z), from, { x, y }, { hull, tolerance, isHazardous: (tx, ty) => SeaHazards.isHazardous(this.core.readTemplateRegion, tx, ty), isWatched: SeaCreatures.watchedBy(this.core) });
  }

  /**
   * The open water inside a box, for a script that steers its own way (a race round marks): `{ minX, minY, rows }`, one text a row from
   * `minY` up, "~" where a hull may lie and "#" where it may not. A box is `{ minX, maxX, minY, maxY }`, at most 512 tiles a side.
   */
  seaMap({ minX, maxX, minY, maxY }) {
    if (maxX - minX >= SEA_MAP_SIDE || maxY - minY >= SEA_MAP_SIDE) throw new RangeError(`seaMap takes a box of at most ${SEA_MAP_SIDE} tiles a side`);
    const { BoatManager } = this.core;
    const row = (y) => Array.from({ length: maxX - minX + 1 }, (_, i) => (BoatManager.isSailable(minX + i, y, 0) ? "~" : "#")).join("");
    return { minX, minY, rows: Array.from({ length: maxY - minY + 1 }, (_, i) => row(minY + i)) };
  }

  /**
   * The open water inside a box, for a script that steers its own way (a race round marks): `{ minX, minY, rows }`, one text a row from
   * `minY` up, "~" where a hull may lie and "#" where it may not. A box is `{ minX, maxX, minY, maxY }`, at most 512 tiles a side.
   */
  seaMap({ minX, maxX, minY, maxY }) {
    if (maxX - minX >= SEA_MAP_SIDE || maxY - minY >= SEA_MAP_SIDE) throw new RangeError(`seaMap takes a box of at most ${SEA_MAP_SIDE} tiles a side`);
    const { BoatManager } = this.core;
    const row = (y) => Array.from({ length: maxX - minX + 1 }, (_, i) => (BoatManager.isSailable(minX + i, y, 0) ? "~" : "#")).join("");
    return { minX, minY, rows: Array.from({ length: maxY - minY + 1 }, (_, i) => row(minY + i)) };
  }

  /** Whether walkTo is avoiding the door on this tile (one that would not open). */
  isDoorTemporarilyBlocked(x, y, z) {
    const until = this.blockedDoors.get(`${x},${y},${z}`);
    return until !== undefined && until > this.tick();
  }
}

module.exports = { Queries: QueriesQueriesRoutes, Sdk: SdkQueriesRoutes };
