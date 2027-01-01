const fs = require("fs");
const path = require("path");
const { Server } = require("../../src/main/typescript/elvarg/Server");
const { getWorldDefinition } = require("../../src/main/typescript/elvarg/game/definition/WorldDefinition");
const { listWarps } = require("./MapWarps");
const { readGroundItemEdits } = require("./GroundItemsEditor.plugin");
const { effectiveFile, readLayers } = require("./MapEditFiles");
const { listTemplates, readTemplate } = require("../agent/mcp/MapTemplateFiles");

function readTravelEditorResource(core, query, segments) {
  if (segments.length === 1 && segments[0] === "map-warps") return listWarps();
  if (segments.length === 1 && segments[0] === "object-travel") {
    const values = ["id", "x", "y", "z"].map(key => query.get(key));
    if (values.some(value => value === null || !/^\d{1,10}$/.test(value))) return [];
    const [id, x, y, z] = values.map(Number);
    if (!Number.isSafeInteger(id) || id > 0x7fffffff || x > 16383 || y > 16383 || z > 3) return [];
    if (!core.RegionManager.getRegionid(core.RegionManager.regionIdForTile(x, y))?.isLoaded()) return [];
    const objects = core.MapObjects.mapObjects.get(core.MapObjects.getHash(x, y, z)) ?? [];
    const object = objects.find(object => object.getId() === id);
    if (!object) return [];
    const actions = core.ObjectDefinition.forId(id)?.getInteractions?.() ?? [];
    const { travelDestinations } = require("../objects/Ladders.plugin");
    return actions.flatMap((actionLabel, index) => {
      if (!actionLabel) return [];
      const destinations = travelDestinations(object, actionLabel);
      return destinations.length ? [{ id, op: index + 1, from: [x, y, z], actionLabel, destinations, mapDerived: true }] : [];
    });
  }
  if (segments.length === 1 && segments[0] === "game-warps") {
    const file = path.join(__dirname, "data", "loc-teleports.json");
    const { locs } = JSON.parse(fs.readFileSync(file, "utf8"));
    return locs.map(({ id, x, y, z, op, name, to, sides, warn, ask, requires }) => ({
      id, from: [x, y, z], op, name,
      destinations: (to ? [to] : (sides ?? []).map((side) => side.to)).map((target) => ({ label: "Game destination", to: target })),
      conditional: Boolean(warn || ask || requires?.length),
    }));
  }
  return undefined;
}

function editorMap(api) {
  const { CacheDefinitions: cache, Item, MapRegionReplacementManager: maps } = api.core;
  const aliases = Item.pluginAliases.mapEntries();
  const sources = api.core.loadedSpawnSources("object_spawns");
  const snapshot = { aliases, assets: [], regions: [],
    objects: sources.filter(source => source.mapPatch).flatMap(source => source.definitions),
    afterWorldObjects: sources.filter(source => !source.mapPatch).flatMap(source => source.definitions),
    // Both editors already load the base and editable spawn files, including removal markers.
    npcs: api.core.loadedSpawnSources("npc_spawns").flatMap(source =>
      source.owner === "NpcSpawns" || source.owner === "MyServer" ? [] : source.definitions),
    definitions: cache.getCustomDefinitions().filter(row =>
      (row.kind === "loc" || row.kind === "npc") && cache.getCustomDefinitionOwner(row.kind, row.id) !== "cache-editor") };
  api.emitCustomEvent("editor:map", snapshot);
  if (process.env.BROWSER_HOST === "1") {
    snapshot.packs = snapshot.regions.map(id => maps.getRegionPack(id)?.toString("base64")).filter(Boolean);
  }
  return snapshot;
}

// The host page can read its own container even after stopping the game. Never put this derived data in saves.
function writeEditorMap(api) {
  fs.writeFileSync("editor-map.json", JSON.stringify(editorMap(api)));
}

function readWorldEditorResource(api, query, segments) {
  const core = api.core;
  if (segments.length === 1 && segments[0] === "plugin-map") return editorMap(api);
  if (segments[0] === "templates") {
    if (segments.length === 1) return listTemplates();
    if (segments.length === 2 && /^[a-z0-9][a-z0-9_-]{0,47}$/.test(segments[1])) return readTemplate(segments[1]);
    return undefined;
  }
  if (["map-warps", "game-warps", "object-travel"].includes(segments[0])) return readTravelEditorResource(core, query, segments);
  if (segments.length === 0) return getWorldDefinition();
  if (segments.length === 1 && segments[0] === "map-save-base") return { latest: readLayers().latest };
  if (segments.length === 1 && segments[0] === "ground-items-custom") return readGroundItemEdits();
  const file = segments[0] === "object-spawns" ? "object-spawns.json"
    : segments[0] === "npc-spawns" ? "npc-spawns.json"
    : segments[0] === "npc-spawns-custom" ? "npc-spawns-custom.json" : undefined;
  if (!file) return undefined;
  const full = effectiveFile(path.resolve(process.cwd(), "data/definitions", file));
  // The editor's spawn patch is optional until the first export.
  if (!full || !fs.existsSync(full)) return file === "npc-spawns-custom.json" ? [] : undefined;
  return JSON.parse(fs.readFileSync(full, "utf8"));
}

/**
 * Supplies the standalone local map editor with the server's loaded world definition
 * (spawn, zones, disabled plugins etc) via GET /api/world.
 * Uses the existing game server HTTP port and content API, including ETag revalidation;
 * /api/world/object-spawns supplies the canonical JSON document for editing and
 * downloading locally. `/api/world/npc-spawns` serves the persisted NPC
 * spawns the editor renders, and `/api/world/npc-spawns-custom` serves the editor's
 * existing spawn patch (empty when none has been exported yet). World-data endpoints are
 * development-only; browser hosts provide world data through host messaging.
 * Public travel inspection uses /api/editor-travel over HTTP or WebRTC in every build,
 * and object lookups inspect loaded map regions only.
 */
module.exports = {
  name: "EditModeApi",
  description: "Serves public loaded-map travel lookups and development-only map editor world data over the content API.",
  register(api) {
    api.registerContentEndpoint("editor-travel", readTravelEditorResource.bind(null, api.core));
    if (process.env.BROWSER_HOST === "1") api.onServerStartup(writeEditorMap.bind(null, api));
    if (Server.PRODUCTION) return;
    api.registerContentEndpoint("world", readWorldEditorResource.bind(null, api));
  },
};
