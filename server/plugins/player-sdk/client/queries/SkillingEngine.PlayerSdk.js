"use strict";

// ClientQueries methods of the `queries` group: Skilling (bot-only: the bots' object index, NPC clusters and routes, and the skills' rules).
// Installed on ClientQueries.prototype by Queries.PlayerSdk.js (runtime/), which holds the class, its state and its shared helpers.

const { botWorld, gameObject, gameObjectIn, generalStoreKeepers, locationOf, objectRecord, reachCheckers } = require("../../Queries.PlayerSdk").shared;

class ClientQueriesSkillingEngine {
  // ---------------------------------------------------------------------------------------
  // Skilling (bot-only: the bots' object index, NPC clusters and routes, and the skills' rules)
  // ---------------------------------------------------------------------------------------


  /**
   * An object of this id the straight line from the bot to `to` ({ x, y, z? }) passes, within
   * `margin` tiles (a ditch, a gate on the way): `{ id, x, y, z, face }` or null.
   */
  objectOnRoute(handle, to, objectId, margin = 1) {
    const player = this._srv(handle);
    const tile = player ? require("../../ClientScene.PlayerSdk").ownTile(player) : null;
    const from = tile ? locationOf(this.core, tile) : null;
    if (!from) return null;
    const object = botWorld().objectSearch?.findObjectOnRoute?.(player, from, { x: to.x, y: to.y, z: to.z ?? from.getZ() }, objectId, margin);
    const record = objectRecord(object);
    return record ? { ...record, face: object.getFace?.() ?? 0 } : null;
  }

  /** The nearest indexed object of these ids anywhere (far regions too), `accept(id, x, y, z)` filtering: `{ x, y, z }` or null. */
  nearestIndexedObject(handle, ids, accept) {
    const player = this._srv(handle);
    return botWorld().objectSearch?.findNearestIndexedLocation?.(player, ids, { accept }) ?? null;
  }

  /** Whether the object is still there (a felled tree, a depleted rock is another object). */
  objectExists(handle, object) {
    return gameObject(this.core, this._srv(handle), object) != null;
  }

  /** The object's options (Chop down, Bank, Smelt...), in click order. */
  objectOptions(handle, object) {
    const found = gameObject(this.core, this._srv(handle), object);
    return found?.getDefinition?.()?.getInteractions?.() ?? [];
  }

  /** Objects with one of these names within `maxTiles` on the bot's floor (fires, anyone's): `{ id, x, y, z }` each. */
  objectsNamed(handle, names, maxTiles) {
    // The locs its client draws (the map, and the loc frames it was sent over it).
    const player = this._srv(handle);
    if (!player) return [];
    return require("../../ClientWorld.PlayerSdk").sceneObjects(this.core, player, maxTiles)
      .filter((object) => names.has(object.name))
      .map((object) => ({ id: object.id, x: object.x, y: object.y, z: object.z }));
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
    const check = botWorld().routes?.canReachSpot ?? require("../../LongRoutes.PlayerSdk").canReachSpot;
    return check(player, spot, nowMs);
  }


  /** The click option (1-based) that fishes a spot with this tool (a Fishing TOOLS name), or 0. */
  fishingOption(npc, tool) {
    const id = this.npcId(npc); // the spot's id as the client draws it; its options are the cache's
    if (!(id >= 0)) return 0;
    const Fishing = require("../../../skills/Fishing.plugin");
    return Fishing.spotTools(id, this.core.NpcDefinition.forId(id)).find((entry) => entry.tool === tool)?.clickType ?? 0;
  }

  /** The first raw food in the inventory the bot may cook on a fire or range: `{ slot, id }`, or null. */
  cookable(handle) {
    const player = this._srv(handle);
    const Cooking = require("../../../skills/Cooking.plugin");
    for (const [slot, item] of (player?.getInventory?.()?.getItems?.() ?? []).entries()) {
      const food = item ? Cooking.COOKABLE_BY_RAW?.get(item.getId()) : null;
      if (food && !food.rangeOnly && Cooking.canCookFood(player, food)) return { slot, id: item.getId() };
    }
    return null;
  }

  /** Whether the bot may light this log (its Firemaking level, a woodcutting log when `cutOnly`). */
  canBurn(handle, logId, { cutOnly = false } = {}) {
    const Firemaking = require("../../../skills/Firemaking.plugin");
    if (cutOnly && !Firemaking.isWoodcuttingLog?.(logId)) return false;
    return Firemaking.canPlayerBurnLog?.(this._srv(handle), logId) === true;
  }

  /** Whether a fire can be lit on the tile: walkable, no object, no fire (a bank floor refuses). */
  fireTileClear(handle, tile) {
    const area = this._region(handle);
    const { Location, RegionManager } = this.core;
    const at = new Location(tile.x, tile.y, tile.z);
    // A loc standing on the tile (a fire, a tree, a table; not a wall on its edge or a ground decoration) is in the client's scene.
    const player = this._srv(handle);
    const occupied = !!player && require("../../ClientWorld.PlayerSdk").sceneObjects(this.core, player, Math.max(
      Math.abs(tile.x - (require("../../ClientScene.PlayerSdk").ownTile(player)?.x ?? tile.x)),
      Math.abs(tile.y - (require("../../ClientScene.PlayerSdk").ownTile(player)?.y ?? tile.y)),
    )).some((object) => object.x === tile.x && object.y === tile.y && object.z === tile.z && object.type >= 9 && object.type <= 21);
    return !RegionManager.blocked(at, area) && !occupied &&
      require("../../../skills/Firemaking.plugin").isFireTileBlocked?.(at, area) !== true;
  }

  /** The shop a general store keeper runs, by NPC, or null. */
  generalStoreShop(npc) {
    return generalStoreKeepers().get(this.npcId(npc)) ?? null;
  }

  /** Usable bank booths near the bot, on every floor (an instance: its own floor): `{ id, x, y, z }` each. */
  bankBooths(handle, { regionRadius = 2 } = {}) {
    const player = this._srv(handle);
    if (!player) return [];
    const { BANK_BOOTH_IDS, isUsableBankBooth } = require("../../BankBooths.PlayerSdk");
    const ids = [...BANK_BOOTH_IDS];
    const found = [];
    if (this.actor === "self" && this._clientState(handle)) {
      // A client knows the plane it is on; whether it is in an instance it cannot tell, so both the map and its own area are searched.
      const z = require("../../ClientScene.PlayerSdk").ownTile(player).z;
      for (let plane = 0; plane <= 3; plane++) found.push(...this.findObjects(handle, ids, { regionRadius, z: plane, ownArea: false }));
      found.push(...this.findObjects(handle, ids, { regionRadius, z, ownArea: true }));
      return found.filter((booth) => isUsableBankBooth(booth.id));
    }
    const loc = player.getLocation?.();
    if (!loc) return [];
    const area = this._region(handle);
    for (let z = 0; z <= (area ? -1 : 3); z++) found.push(...this.findObjects(handle, ids, { regionRadius, z, ownArea: false }));
    if (area) found.push(...this.findObjects(handle, ids, { regionRadius, z: loc.getZ(), ownArea: true }));
    return found.filter((booth) => isUsableBankBooth(booth.id));
  }
}

module.exports = ClientQueriesSkillingEngine;
