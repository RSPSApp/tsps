"use strict";

// sdk.data.server at runtime: facts only server content knows, read from JSON that scripts/player-sdk-data.cjs exported and
// committed (tests/player-sdk-data.test.cjs fails when it is stale). This file requires no content plugin, and never may.

const fs = require("node:fs");
const path = require("node:path");

const DIR = __dirname; // server.json and skill-methods.json sit beside this file
const loaded = new Map();
const json = (name) => {
  if (!loaded.has(name)) loaded.set(name, JSON.parse(fs.readFileSync(path.join(DIR, name), "utf8")));
  return loaded.get(name);
};
const copy = (value) => JSON.parse(JSON.stringify(value));
const server = () => json("server.json");

const normalize = (value) => String(value ?? "").toLowerCase();

function matchEntries(kind, tier) {
  if (Array.isArray(tier)) return tier.flatMap((entry) => matchEntries(kind, entry));
  const entries = server().objectCatalogues[kind];
  if (!entries) throw new Error(`[bot activities] unknown object catalog '${kind}'`);
  if (!tier) return entries;
  const wanted = normalize(tier);
  const match = entries.find((entry) => {
    const name = normalize(entry.name);
    return name === wanted || name === `${wanted} tree` || name === `${wanted} rocks` || name.startsWith(`${wanted} `);
  });
  return match ? [match] : [];
}

/**
 * The monsters a fighter can train on: attackable NPCs of the world's spawn table (static, what a wiki lists; never a live NPC).
 * From the spawn definitions and the cache, no content plugin; `needs`, the Slayer gear a monster asks for, from the exported
 * server.json `slayerNeeds` (scripts/player-sdk-skill-methods.cjs slayerNeeds says what each field means).
 */
function combatMethods(core) {
  const seen = new Map(), needs = server().slayerNeeds ?? {};
  for (const spawn of core.NpcSpawnDefinition?.all?.() ?? []) {
    const definition = core.NpcDefinition.forId(spawn.getId());
    const name = definition?.getName?.();
    const level = definition?.getCombatLevel?.() ?? 0;
    if (!name || level <= 0 || definition.isAttackable?.() !== true || seen.has(name)) continue;
    const hitpoints = definition.getHitpoints?.() ?? null;
    seen.set(name, { skill: "combat", trains: ["attack", "strength", "defence", "ranged", "magic", "hitpoints"], kind: "fight", name, level: 1,
      combatLevel: level, hitpoints, xp: hitpoints ? hitpoints * 4 : null, tools: [], inputs: [], outputs: [], members: false,
      at: { locs: [], npcs: [name], option: "Attack" }, ...(needs[name] ? { needs: copy(needs[name]) } : {}) });
  }
  return [...seen.values()];
}

/** The quest an item is worn after ("Dragon Slayer I" for a rune platebody), null when none: what canWearWithStats' `questDone` is asked. */
const wearQuest = (itemId) => server().wearQuests?.[itemId] ?? null;

/** What a potion dose does that a player plans by (Data.PlayerSdk.js item: `potion`), or null. */
const potionEffect = (itemId) => copy(server().potionEffects[itemId] ?? null);

const DataServer = {
  presetsLoadButton: () => server().presetsLoadButton,
  wildernessHotspots: () => copy(server().wildernessHotspots),
  agilityCourses: () => copy(server().agilityCourses),
  salvageSites: () => copy(server().salvageSites),
  sailingDock: () => ({ ...server().sailingDock }),
  fishingTool: (tool) => server().fishingTools.includes(tool),
  fireNames: () => new Set(server().fireNames),
  bossFight: (npc) => copy(server().bossFights[npc] ?? null),
  smeltingRecipe({ bar, barId } = {}) {
    const recipes = server().smeltingRecipes;
    if (barId) return copy(recipes.find((recipe) => recipe.barId === barId) ?? null);
    const wanted = String(bar ?? "").replace(/_/g, " ").toLowerCase();
    return copy(recipes.find((recipe) => String(recipe.name ?? "").toLowerCase() === wanted) ?? null);
  },
  /** The object ids of a catalogue entry (`{ catalog: "tree", tier: "oak" }`, a range, a furnace), those with the `option` the cache gives. */
  catalogObjectIds(spec = {}) {
    if (Array.isArray(spec.objectIds) && spec.objectIds.length > 0) return spec.objectIds.map(Number).filter(Number.isFinite);
    const kind = spec.catalog ?? (spec.treeTier ? "tree" : null);
    if (!kind) return [];
    const option = spec.option ? String(spec.option).toLowerCase() : null;
    const ids = new Map();
    for (const entry of matchEntries(kind, spec.tier ?? spec.treeTier ?? null)) for (const [id, options] of entry.ids) ids.set(id, options);
    return [...ids].filter(([, options]) => !option || options === null || options.includes(option)).map(([id]) => id);
  },
  /** Every catalogue object id, for the boot-time object index. */
  listCatalogObjectIds: () => [...new Set(Object.keys(server().objectCatalogues).flatMap((kind) => server().objectCatalogues[kind].flatMap((entry) => entry.ids.map(([id]) => id))))],
  skillMethods({ skill, level } = {}) {
    const want = skill ? String(skill).toLowerCase() : null;
    return copy([...json("skill-methods.json"), ...combatMethods(require("../core/Core.PlayerSdk").core())]
      .filter((method) => (!want || method.skill === want || method.trains?.includes(want)) && (level == null || method.level == null || method.level <= level))
      .sort((a, b) => (a.level ?? 0) - (b.level ?? 0)));
  },
};

module.exports = { DataServer, wearQuest, potionEffect };
