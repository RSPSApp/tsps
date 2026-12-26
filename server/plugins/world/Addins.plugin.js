"use strict";

// The part of the addins (addins/README.md) that needs the running game: the stats of their items, the items and NPCs they turn off, what
// went wrong, and what a client needs to know. Their files, plugins and data are already in place: addins/engine puts them there before
// the server loads. Without addins this plugin does nothing.

const path = require("node:path");
const { hydrateItemDef } = require("../items/ItemDefinitionLoader.plugin.js");

const engine = () => globalThis.__tspsAddins;

/** /api/addins: what is installed, and the client build that belongs to it (client/custom/addins/AddinClient.ts). */
function addinsResource() {
  const addins = engine();
  return {
    clientHash: addins?.clientHash ?? "",
    addins: (addins?.addins ?? []).filter((addin) => addin.active).map(({ name, version, description, client }) => ({ name, version, description, client })),
  };
}

function applyStats({ ItemDefinition }) {
  for (const { id, baseId, stats } of engine().stats) ItemDefinition.registerCustom(id, baseId, hydrateItemDef(stats));
}

/** A turned-off item stays in a player's save, and a turned-off NPC keeps its spawn: both are back when the addin is gone. */
function keepOff(api) {
  const off = (kind) => new Set(engine().rows.changed.filter((row) => row.kind === kind && row.off).map((row) => row.id));
  const items = off("item"), npcs = off("npc");
  if (items.size) {
    api.onCanUseItem((event) => { if (items.has(event.itemId)) event.allow = false; });
    api.onCanEquip((event) => { if (items.has(event.item?.getId?.())) event.allow = false; });
    api.onCanStockItem((event) => { if (items.has(event.itemId)) event.allow = false; });
  }
  if (npcs.size) api.onCanSpawnNpc((event) => { if (npcs.has(event.npcId)) event.allow = false; });
}

/** Plugins report their own errors and go on, so the plugins that didn't load are looked up. */
function checkPlugins({ PluginManager }) {
  for (const [name, target] of engine().plugins) {
    if (!PluginManager.loadedPluginFiles.has(path.resolve("..", target))) engine().fail(name, new Error(`${target} didn't load; its error is above`));
  }
}

module.exports = {
  name: "Addins",
  description: "Gives addins' items their stats, keeps what addins turn off out of the game, reports addins that failed, and tells clients which addins the world runs.",
  dependsOn: ["ItemDefinitionLoader"],
  register(api) {
    api.registerContentEndpoint("addins", addinsResource);
    if (!engine()) return;
    applyStats(api.core);
    keepOff(api);
    api.onServerStartup(() => {
      checkPlugins(api.core);
      engine().started();
    });
  },
};
