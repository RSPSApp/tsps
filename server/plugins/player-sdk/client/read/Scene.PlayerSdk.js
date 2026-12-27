"use strict";

// The `read` group. One class per core it is installed on (Install.PlayerSdk.js joins them).
// Topic: Scene

const { DEFAULT_RADIUS, MAX_SCAN_RADIUS, chunk, clientWorld, hasOption, pickByName, templateTile, track, unpackChunk } = require("../../runtime/Sdk.PlayerSdk").shared;
const { sceneObjects } = require("../mirror/ClientWorld.PlayerSdk");
const { ClientQueries, handles, players } = require("../../runtime/Queries.PlayerSdk").shared;

// Installed on PlayerSDK by Sdk.PlayerSdk.js, which holds the class, its state and its shared helpers.
class SdkReadScene {
  /** NPCs the player can see within `radius` tiles: index, id, shownId (the form a multi-NPC is drawn in), name, position, options, health, the bars over it (`bars`: id, percent; a boss's countdown is one), animation and graphics (the last few drawn on it: id, tick, slot), and the tile it was last turned to look at (`facing`). `ships`: those on other ships' decks too, each with `sea`, the tile it is over (x and y stay the deck's). */
  getNearbyNpcs({ radius = DEFAULT_RADIUS, ships = false } = {}) {
    const p = this.player();
    return this._withDistance(p, clientWorld(this.core, p, radius, { ships }).npcs);
  }

  /** The visible NPC with this index, or null. */
  getNearbyNpc(index) {
    return this.getNearbyNpcs({ radius: MAX_SCAN_RADIUS }).find((npc) => npc.index === index) ?? null;
  }

  /** The best name match (shortest name, then nearest); `option` keeps only NPCs offering it. */
  findNearbyNpc(pattern, { radius = DEFAULT_RADIUS, option } = {}) {
    return pickByName(this.getNearbyNpcs({ radius }), pattern, (npc) => hasOption(npc, option));
  }

  /** Other players the player can see within `radius` tiles; `graphics` are those last shown on each (`{ id, tick, slot }`). */
  getNearbyPlayers({ radius = DEFAULT_RADIUS } = {}) {
    const p = this.player();
    return this._withDistance(p, clientWorld(this.core, p, radius).players);
  }

  /** The nearest visible player matching a name or pattern, or null. */
  findNearbyPlayer(pattern, { radius = DEFAULT_RADIUS } = {}) {
    return pickByName(this.getNearbyPlayers({ radius }), pattern);
  }

  /**
   * Map objects with options within `radius` tiles: id, name, position, options. `ships`: also what is on the decks of the other ships in
   * view; `sea` is then the tile it is over, and `x`, `y` stay its place on the deck, as a click names it.
   */
  getNearbyLocs({ radius = DEFAULT_RADIUS, ships = false } = {}) {
    const p = this.player();
    return this._withDistance(p, clientWorld(this.core, p, radius, { ships }).objects);
  }

  /** The map object with this id on this tile, or null. */
  getNearbyLoc(x, y, id) {
    const p = this.player();
    return this._withDistance(p, sceneObjects(this.core, p, MAX_SCAN_RADIUS, { x, y })).find((loc) => id === undefined || loc.id === id) ?? null;
  }

  /** A loc by name; `withOption` (rs-sdk's name) or `option` keeps only locs offering it. */
  findNearbyLoc(pattern, { radius = DEFAULT_RADIUS, withOption, option } = {}) {
    return pickByName(this.getNearbyLocs({ radius }), pattern, (loc) => hasOption(loc, withOption ?? option));
  }

  /** Items on the ground within `radius` tiles that this player can see. */
  getGroundItems({ radius = DEFAULT_RADIUS } = {}) {
    const p = this.player();
    return this._withDistance(p, clientWorld(this.core, p, radius).groundItems.map((item) => ({ ...item, count: item.amount })));
  }

  /** The nearest ground item matching a name or pattern, or null. */
  findGroundItem(pattern, { radius = DEFAULT_RADIUS } = {}) {
    return pickByName(this.getGroundItems({ radius }), pattern);
  }

  /** rs-sdk's wider scans: the same reads with a larger radius (at most 64 tiles). */
  scanNearbyLocs(radius = 32) {
    return Promise.resolve(this.getNearbyLocs({ radius: Math.min(radius, MAX_SCAN_RADIUS) }));
  }

  /** Ground items within a wider radius than getGroundItems' default. */
  scanGroundItems(radius = 32) {
    return Promise.resolve(this.getGroundItems({ radius: Math.min(radius, MAX_SCAN_RADIUS) }));
  }

  /** The nearest map object matching a name or pattern within a wider radius. */
  scanFindNearbyLoc(pattern, radius = 32) {
    return Promise.resolve(this.findNearbyLoc(pattern, { radius: Math.min(radius, MAX_SCAN_RADIUS) }));
  }

  /** The nearest ground item matching a name or pattern within a wider radius. */
  scanFindGroundItem(pattern, radius = 32) {
    return Promise.resolve(this.findGroundItem(pattern, { radius: Math.min(radius, MAX_SCAN_RADIUS) }));
  }

  /**
   * The map tile an instance tile copies (what the client's region rebuild tells it: each chunk's
   * template), as { x, y, z }; the tile itself outside an instance. Turned chunks give null, or with
   * `turned` their tile as well, and how they are turned: `rotation`, quarter turns clockwise.
   */
  getTemplateTile(x = this._here().x, y = this._here().y, z = this._here().z, { turned = false } = {}) {
    return templateTile(track(this.player(), this.core.World).scene, x, y, z, turned);
  }

  /** The tile of the player's instance that copies a map tile (getTemplateTile's other way), or null. */
  getInstanceTile(x, y, z = 0) {
    // The client's region rebuild (REBUILD_REGION) names the template chunk each zone of its scene copies.
    const region = track(this.player(), this.core.World).scene.region;
    if (!region?.instance) return { x, y, z };
    for (let plane = 0; plane < 4; plane++) {
      for (let cx = 0; cx < 13; cx++) {
        for (let cy = 0; cy < 13; cy++) {
          const chunk = unpackChunk(region.instance[plane][cx][cy]);
          if (!chunk || chunk.rotation !== 0 || chunk.plane !== z) continue;
          if (chunk.chunkX !== Math.floor(x / 8) || chunk.chunkY !== Math.floor(y / 8)) continue;
          return { x: (region.regionX - 6 + cx) * 8 + (x & 7), y: (region.regionY - 6 + cy) * 8 + (y & 7), z: plane };
        }
      }
    }
    return null;
  }

  /** The hint arrow the client shows, or null. */
  getHintArrow() {
    return track(this.player(), this.core.World).hint;
  }

  /** Projectiles sent to this client, newest last: id, from, to, `speed` (the client cycles, 30 a tick, from `tick` to its landing) and `target`, who it flies at (`index`, `player`: a player or an NPC), or null for a tile. `sinceTick` keeps the recent ones. */
  getProjectiles({ sinceTick = this.tick() - 10 } = {}) {
    return track(this.player(), this.core.World).projectiles.filter((entry) => entry.tick >= sinceTick);
  }

  /** Spot graphics on tiles (a boss's ground attack), newest last; `delay` is how many client cycles (30 a tick) after `tick` each shows. */
  getGraphics({ sinceTick = this.tick() - 10 } = {}) {
    return track(this.player(), this.core.World).graphics.filter((entry) => entry.tick >= sinceTick);
  }
}

// Installed on ClientQueries by Queries.PlayerSdk.js, which holds the class, its state and its shared helpers.
class QueriesReadScene {
  /** NPCs within `radius` of the bot, in its instance (any region, not only those near players): handles. */
  npcsNear(handle, radius) {
    const own = this._ownScene(handle);
    if (own) {
      return own.scene.npcs
        .filter((npc) => npc.z === own.me.z && Math.max(Math.abs(npc.x - own.me.x), Math.abs(npc.y - own.me.y)) <= radius)
        .map((npc) => ClientQueries.handleOf(npc.actor));
    }
    const player = this._srv(handle);
    const loc = player?.getLocation?.();
    if (!loc) return [];
    return this.core.World.getNpcsNear(loc, radius, this._region(handle))
      .filter((npc) => npc.isRegistered?.() !== false)
      .map((npc) => ClientQueries.handleOf(npc));
  }

  /** Whether the player stands on a boat (its own screen shows the deck). */
  aboard(handle) {
    const own = this._ownScene(handle);
    if (own) return own.me.aboard === true;
    const { BoatManager } = require("../../../../src/main/typescript/elvarg/game/content/sailing/BoatManager");
    const player = this._srv(handle);
    return !!player && BoatManager.getBoatAboard(player) != null;
  }

  /** The sea tile under the boat the player is aboard (`{ x, y, z }`), or null. */
  boatAt(handle) {
    const own = this._ownScene(handle);
    if (own) return own.me.boat ?? null;
    const { BoatManager } = require("../../../../src/main/typescript/elvarg/game/content/sailing/BoatManager");
    const player = this._srv(handle);
    const at = player && BoatManager.getBoatAboard(player) != null ? BoatManager.rootLocation(player) : null;
    return at ? { x: at.getX(), y: at.getY(), z: at.getZ() } : null;
  }
}

module.exports = { Sdk: SdkReadScene, Queries: QueriesReadScene };
