"use strict";

// The `queries` group. One class per core it is installed on (Install.PlayerSdk.js joins them).
// Topic: World

const { botWorld, gameObject, generalStoreKeepers, locationOf, objectRecord } = require("../../runtime/Queries.PlayerSdk").shared;
const { SAILING_MOORED, SAILING_MOVE_MODE_VARBIT, SAILING_ROLE_CAPTAIN, SAILING_ROLE_VARBIT, track } = require("../../runtime/Sdk.PlayerSdk").shared;

// Installed on ClientQueries by Queries.PlayerSdk.js, which holds the class, its state and its shared helpers.
class QueriesQueriesWorld {
  /**
   * An object of this id the straight line from the bot to `to` ({ x, y, z? }) passes, within
   * `margin` tiles (a ditch, a gate on the way): `{ id, x, y, z, face }` or null.
   */
  objectOnRoute(handle, to, objectId, margin = 1) {
    const player = this._srv(handle);
    const tile = player ? require("../mirror/ClientScene.PlayerSdk").ownTile(player) : null;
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
    return require("../mirror/ClientWorld.PlayerSdk").sceneObjects(this.core, player, maxTiles)
      .filter((object) => names.has(object.name))
      .map((object) => ({ id: object.id, x: object.x, y: object.y, z: object.z }));
  }

  /** Usable bank booths near the bot, on every floor (an instance: its own floor): `{ id, x, y, z }` each. */
  bankBooths(handle, { regionRadius = 2 } = {}) {
    const player = this._srv(handle);
    if (!player) return [];
    const { BANK_BOOTH_IDS, isUsableBankBooth } = require("../navigation/BankBooths.PlayerSdk");
    const ids = [...BANK_BOOTH_IDS];
    const found = [];
    if (this.actor === "self" && this._clientState(handle)) {
      // A client knows the plane it is on; whether it is in an instance it cannot tell, so both the map and its own area are searched.
      const z = require("../mirror/ClientScene.PlayerSdk").ownTile(player).z;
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

  /** The shop a general store keeper runs, by NPC, or null. */
  generalStoreShop(npc) {
    return generalStoreKeepers().get(this.npcId(npc)) ?? null;
  }
}

// Installed on PlayerSDK by Sdk.PlayerSdk.js, which holds the class, its state and its shared helpers.
class SdkQueriesWorld {
  /** Boats and other world entities the client draws. */
  getWorldEntities() {
    // The boats the client was sent (WORLDENTITY_INFO, REBUILD_WORLDENTITY), the one it stands on first. Its own boat's sails and its
    // role on board are its sailing panel's varbits; another boat's sails and heading are what the client sees: where it points.
    const p = this.player();
    const view = track(p, this.core.World);
    const scene = require("../mirror/ClientScene.PlayerSdk");
    const me = scene.clientScene(this.core, p).self;
    const aboard = me ? scene.boatAt(view.scene, me.x, me.y) : null;
    const varbit = (id) => require("../mirror/ClientView.PlayerSdk").varbitOf(view.widgets.vars, id, this.core.CacheDefinitions);
    const root = me ? (me.boat ?? me) : null;
    const tileOf = (boat) => ({ x: Math.floor(boat.fineX / 128), y: Math.floor(boat.fineY / 128) });
    const distance = (boat) => (root ? Math.max(Math.abs(tileOf(boat).x - root.x), Math.abs(tileOf(boat).y - root.y)) : 0);
    return [...view.scene.boats.values()]
      .filter((boat) => boat.fineX !== undefined)
      .sort((a, b) => (a === aboard ? -1 : b === aboard ? 1 : distance(a) - distance(b)))
      .map((boat) => {
        const own = boat === aboard;
        const mode = own ? varbit(SAILING_MOVE_MODE_VARBIT) : null;
        return {
          entityIndex: boat.entityIndex, configId: boat.configId, ...tileOf(boat), z: 0,
          sizeX: boat.sizeX, sizeZ: boat.sizeZ, fineX: boat.fineX, fineY: boat.fineY, angle: boat.orientation, heading: boat.orientation,
          moveMode: mode === null ? null : mode === SAILING_MOORED ? 0 : mode, aboard: own,
          owner: own && varbit(SAILING_ROLE_VARBIT) === SAILING_ROLE_CAPTAIN,
        };
      });
  }
}

module.exports = { Queries: QueriesQueriesWorld, Sdk: SdkQueriesWorld };
