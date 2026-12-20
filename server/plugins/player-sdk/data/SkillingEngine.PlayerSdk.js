"use strict";

// ClientQueries methods of the `data` group: Skilling (bot-only: the bots' object index, NPC clusters and routes, and the skills' rules).
// Installed on ClientQueries.prototype by Queries.PlayerSdk.js (runtime/), which holds the class, its state and its shared helpers.

const { NPC_CLUSTER_KINDS, botWorld, clusterForms, dropCatalogue, generalStoreKeepers, mergeDrops } = require("../Queries.PlayerSdk").shared;

class ClientQueriesSkillingEngine {
  // ---------------------------------------------------------------------------------------
  // Skilling (bot-only: the bots' object index, NPC clusters and routes, and the skills' rules)
  // ---------------------------------------------------------------------------------------


  /**
   * The nearest clusters of an NPC kind's spawns: "fishingSpots" (keyed by the fishing tool they
   * take), "generalStoreKeepers" (key "keeper") or "combatLevels" (attackable NPCs, keyed by combat level) or "attackableNames" (the same, keyed by lower-case name), or "names" (any NPC, by lower-case name) or "options" (any NPC, by what it offers: "bank", "trade", "pickpocket") or "nameOptions" (any NPC, by its lower-case name and one thing it offers: "guard:pickpocket", the Guards that can be pickpocketed) or "shops" (shopkeepers, by the lower-case name of the shop they open: `sdk.data.db.shops`). `{ key, x, y, z, count, distance }` each, nearest first.
   * An NPC that changes form with a varbit (Thessalia, quest NPCs) is found by every form a player could see, as the client draws it;
   * the fighting kinds ("attackableNames", "combatLevels", "slayerTask") count only the form a fresh account sees (not a quest boss).
   */
  npcClusters(kind, keys, from) {
    const clusters = require("../NpcClusters.PlayerSdk");
    const keyOf = NPC_CLUSTER_KINDS[kind];
    if (!keyOf) throw new Error(`No NPC cluster kind '${kind}'`);
    return clusters.nearestClusters(clusters.npcClustersFor(botWorld(), kind, keyOf, clusterForms(kind)), keys, from);
  }

  /** The keys a cluster kind groups by (lower case): the names to ask `npcClusters` about, e.g. every attackable monster's name. */
  npcClusterKeys(kind) {
    const clusters = require("../NpcClusters.PlayerSdk");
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
    return require("../DataServer.PlayerSdk").DataServer.agilityCourses();
  }

  /** Where a first boat is moored: The Pandemonium's landing, `{ x, y, z }` (the wiki's map). */
  sailingDock() {
    return require("../DataServer.PlayerSdk").DataServer.sailingDock();
  }

  /**
   * Where shipwrecks can rise at sea, as the wiki's salvaging map shows them: `{ x, y, z, name, level }` for every wreck spot
   * (`level`: the Sailing it takes). Static: it does not say which are raised now; that is seen by sailing near (a raised wreck
   * is a "Shipwreck" loc with an Inspect option).
   */
  salvageSites() {
    return require("../DataServer.PlayerSdk").DataServer.salvageSites();
  }

  /**
   * What an item is worth, as a player looks it up (the Grand Exchange guide price and the high alchemy value, the Wiki's prices):
   * `{ id, name, guide, highAlch }` for one of it, or null for no such item. `item`: an id, or an item record with `id` (from the
   * inventory, the bank or the ground). Multiply by the stack's amount for a stack's worth.
   */
  itemValue(item) {
    const id = typeof item === "number" ? item : item?.id;
    if (!Number.isInteger(id) || id < 0) return null;
    const definition = this.core.ItemDefinition.forId(id);
    const name = definition?.getName?.();
    if (!name || name === "null") return null;
    return { id, name, guide: Math.max(0, definition.getGuidePrice?.() ?? 0), highAlch: Math.max(0, definition.getHighAlchValue?.() ?? 0) };
  }

  /** Whether a fishing tool name is one the fishing skill knows. */
  fishingTool(tool) {
    return require("../DataServer.PlayerSdk").DataServer.fishingTool(tool);
  }

  /** The names of fire objects food can be cooked on. */
  fireNames() {
    return require("../DataServer.PlayerSdk").DataServer.fireNames();
  }

  /** The logs a fire can be lit with, by item id. */
  logIds() {
    return require("../DataServer.PlayerSdk").DataServer.logIds();
  }

  /**
   * The skill catalogue: every way to train a skill TSPS's skill content defines (trees, rocks, fish, logs, food, bars and anvil
   * products, herbs and potions, bones buried, offered on an altar or worshipped at the Ectofuntus, pickpockets, stalls, Agility courses, combat
   * spells and the spellbook teleports with the runes each cast takes and where a teleport lands), with level, XP, tools, inputs,
   * outputs and what to click (DataServer.PlayerSdk.js reads the committed skill-methods.json that scripts/player-sdk-data.cjs exports). `{ skill, level }` keeps one skill and what that level allows.
   */
  skillMethods(query = {}) {
    return require("../DataServer.PlayerSdk").DataServer.skillMethods(query);
  }

  /**
   * What monsters drop, as the wiki lists it (static: npc-drops.json and its shared tables). `query.npc` (an NPC id or name): that NPC's
   * drops, `[{ id, name, rarity, tertiary?, notes? }]`, likeliest first; a name covers every NPC of that name (a Zombie of each level),
   * each item at its highest chance among them, as an NPC's alternative tables (members' or free-to-play worlds, on or off task) are.
   * `query.item` (an item id or name): who drops it, `[{ npc: { id, name }, rarity }]`,
   * likeliest first. `rarity` is the chance per kill (null when the wiki gives none; "Always" is 1); a shared table's extra rolls are not
   * counted. A tertiary drop (a clue scroll, an ensouled head, a pet) has `tertiary: true` and the wiki's `notes` on when it drops.
   */
  drops(query = {}) {
    const byName = (value) => (typeof value === "number" ? (x) => x.id === value : (x) => String(x.name ?? "").toLowerCase() === String(value).toLowerCase());
    const likeliest = (a, b) => (b.rarity ?? -1) - (a.rarity ?? -1);
    if (query.npc !== undefined) {
      // Each item at its highest chance among the variants (mergeDrops; fresh copies, the catalogue is not shared out).
      return mergeDrops([...dropCatalogue().values()].filter(byName(query.npc)).map((npc) => npc.items)).sort(likeliest);
    }
    if (query.item === undefined) return [];
    const isItem = byName(query.item), out = [];
    for (const npc of dropCatalogue().values()) {
      const item = npc.items.find(isItem);
      if (item) out.push({ npc: { id: npc.id, name: npc.name }, rarity: item.rarity, ...(item.tertiary ? { tertiary: true, ...(item.notes ? { notes: [...item.notes] } : {}) } : {}) });
    }
    return out.sort(likeliest);
  }

  /** A smelting recipe by bar name ("bronze_bar", "Iron bar") or bar id: `{ barId, name, ingredients: [[itemId, amount]] }`, or null. */
  smeltingRecipe({ bar, barId } = {}) {
    return require("../DataServer.PlayerSdk").DataServer.smeltingRecipe({ bar, barId });
  }

  /** The object ids of a bots' catalog entry (`{ catalog: "tree", tier: "oak" }`, a range, a furnace). */
  catalogObjectIds(spec) {
    return require("../DataServer.PlayerSdk").DataServer.catalogObjectIds(spec);
  }

  /** The widget id of the presets interface's Load button (what a player clicks to load the preset it picked). */
  presetsLoadButton() {
    return require("../DataServer.PlayerSdk").DataServer.presetsLoadButton();
  }
}

module.exports = ClientQueriesSkillingEngine;
