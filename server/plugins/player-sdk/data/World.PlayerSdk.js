"use strict";

// The `data` group. One class per core it is installed on (Install.PlayerSdk.js joins them).
// Topic: World

const { NPC_CLUSTER_KINDS, botWorld, clusterForms, generalStoreKeepers, locationOf } = require("../runtime/Queries.PlayerSdk").shared;

// Installed on ClientQueries by Queries.PlayerSdk.js, which holds the class, its state and its shared helpers.
class QueriesDataWorld {
  /**
   * The nearest clusters of an NPC kind's spawns: "fishingSpots" (keyed by the fishing tool they
   * take), "generalStoreKeepers" (key "keeper") or "combatLevels" (attackable NPCs, keyed by combat level) or "attackableNames" (the same, keyed by lower-case name), or "names" (any NPC, by lower-case name) or "ids" (any NPC, by its id: a skill method's `at.npcIds`) or "options" (any NPC, by what it offers: "bank", "trade", "pickpocket") or "nameOptions" (any NPC, by its lower-case name and one thing it offers: "guard:pickpocket", the Guards that can be pickpocketed) or "shops" (shopkeepers, by the lower-case name of the shop they open: `sdk.data.db.shops`). `{ key, x, y, z, count, distance }` each, nearest first.
   * An NPC that changes form with a varbit (Thessalia, quest NPCs) is found by every form a player could see, as the client draws it;
   * the fighting kinds ("attackableNames", "combatLevels", "slayerTask") count only the form a fresh account sees (not a quest boss).
   */
  npcClusters(kind, keys, from) {
    const clusters = require("./NpcClusters.PlayerSdk");
    const keyOf = NPC_CLUSTER_KINDS[kind];
    if (!keyOf) throw new Error(`No NPC cluster kind '${kind}'`);
    return clusters.nearestClusters(clusters.npcClustersFor(botWorld(), kind, keyOf, clusterForms(kind)), keys, from);
  }

  /** The keys a cluster kind groups by (lower case): the names to ask `npcClusters` about, e.g. every attackable monster's name. */
  npcClusterKeys(kind) {
    const clusters = require("./NpcClusters.PlayerSdk");
    const keyOf = NPC_CLUSTER_KINDS[kind];
    if (!keyOf) throw new Error(`No NPC cluster kind '${kind}'`);
    return [...clusters.npcClustersFor(botWorld(), kind, keyOf, clusterForms(kind)).keys()];
  }

  /** The names of the monsters that count for a Slayer task ("birds": chicken, duck...), as the game lists their spawns. */
  slayerTaskMonsters(taskName) {
    const { NpcSpawnDefinition, NpcDefinition } = this.core;
    const want = String(taskName).toLowerCase();
    const names = new Set();
    for (const spawn of NpcSpawnDefinition?.all() ?? []) {
      const definition = NpcDefinition.forId(spawn.getId());
      const keys = NPC_CLUSTER_KINDS.slayerTask(definition);
      if (keys?.includes(want)) names.add(String(definition.getName()).toLowerCase());
    }
    return [...names];
  }

  /**
   * The Agility courses a lap can be run on, lowest level first: `{ key, name, level, obstacles: [{ index, objects }] }`,
   * `objects` the obstacle's loc ids (alternatives share an index). Courses whose floors go in any order (the Agility
   * Pyramid) or with an NPC or tile obstacle are left out.
   */
  agilityCourses() {
    return require("./DataServer.PlayerSdk").DataServer.agilityCourses();
  }

  /** Where a first boat is moored: The Pandemonium's landing, `{ x, y, z }` (the wiki's map). */
  sailingDock() {
    return require("./DataServer.PlayerSdk").DataServer.sailingDock();
  }

  /**
   * Where shipwrecks can rise at sea, as the wiki's salvaging map shows them: `{ x, y, z, name, level }` for every wreck spot
   * (`level`: the Sailing it takes). Static: it does not say which are raised now; that is seen by sailing near (a raised wreck
   * is a "Shipwreck" loc with an Inspect option).
   */
  salvageSites() {
    return require("./DataServer.PlayerSdk").DataServer.salvageSites();
  }

  /** The ports of the charter ships' map, `{ index, name }` each, by row: the map's list shows port `index` on slot `index * 2`. */
  charterPorts() {
    const { CacheDefinitions } = this.core;
    const table = CacheDefinitions.getDbTableId("chartering_destinations");
    const column = table == null ? null : CacheDefinitions.getDbColumn(table, "chartering_destination_name");
    if (column == null) return [];
    return CacheDefinitions.getDbTableRows(table).map((row, index) => ({ index, name: row.string(column) }));
  }

  /** Whether a tile is water. */
  water(tile) {
    return this.core.RegionManager.isWater(locationOf(this.core, tile)) === true;
  }

  /**
   * The Wilderness hotspots, where its PvP happens (plugins/areas/wilderness/hotspots.json):
   * `{ id, anchor: { x, y, z }, area: { minX, maxX, minY, maxY, z }, f2p }` each, in file order.
   */
  wildernessHotspots() {
    return require("./DataServer.PlayerSdk").DataServer.wildernessHotspots();
  }
}

module.exports = { Queries: QueriesDataWorld };
