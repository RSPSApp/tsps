"use strict";

// Where things are in the world, as a player looks them up on the wiki or the world map: every placed object that has a name and
// something to click, anywhere (a bank booth, an anvil, an altar, a fishing-guild range), and the world map's icons. The positions
// come from the server's own map (the region templates), so they are always the world's current ones, never a copy. Static: it
// says where a thing is placed, not whether it is there now. Built once, when the world starts with bots allowed, else on first
// use (a second or more), then kept in memory. A named loc with nothing to click (one a player uses an item on) is found by its
// exact name, on request (unclickableSites).

const { CacheDefinitions } = require("../../../src/main/typescript/elvarg/game/cache/CacheDefinitions");

const GRID = 8; // tiles per spatial cell
const NAME_RADIUS = 3; // an unnamed map icon takes the name of the clickable object beside it

let built = null; // { byName: Map(lower name -> [{id,x,y,z}]), cells: Map(key -> [{name,x,y,z}]), markers: Map(objectId -> [{x,y,z}]) }

const cellKey = (x, y, z) => `${x >> 3}:${y >> 3}:${z}`;

function lower(name) {
  return String(name ?? "").toLowerCase();
}

/** The loc's name and click options, or null for an object nobody interacts with or names. */
function describe(id, cache) {
  if (cache.has(id)) return cache.get(id);
  const definition = CacheDefinitions.getObject(id);
  const options = (definition?.getInteractions?.() ?? definition?.actions ?? []).filter(Boolean);
  const name = definition?.name ? String(definition.name).replace(/<[^>]*>/g, "").trim() : "";
  const found = name && name !== "null" ? { name: String(name), options } : null;
  cache.set(id, found);
  return found;
}
function clickable(id, cache) {
  const found = describe(id, cache);
  return found && found.options.length ? found : null;
}

// A multiloc (its look follows a varbit or varp) whose base type has no name, as the Restless Ghost's altar (2146): the cache the client
// holds lists its variants, so the loc is known by each variant's name and options, as the wiki lists it. Which one a player sees now is
// the scene's to say (the client resolves it from its own vars), not the map's. A multiloc with a name of its own keeps that name.
function variants(id, cache) {
  const own = describe(id, cache);
  if (own) return [own];
  const key = "variants:" + id;
  if (cache.has(key)) return cache.get(key);
  const transforms = CacheDefinitions.getObject(id)?.transforms ?? [];
  const byName = new Map();
  for (const variant of transforms) {
    if (variant == null || variant < 0 || variant === id) continue;
    const found = describe(variant, cache);
    if (!found) continue;
    const kept = byName.get(lower(found.name));
    // `shown`: the default look (the first transform, the varbit or varp at 0), the one a player sees until something changes it.
    if (kept) { for (const option of found.options) { if (!kept.options.includes(option)) kept.options.push(option); } kept.shown ||= variant === transforms[0]; }
    else byName.set(lower(found.name), { name: found.name, options: [...found.options], shown: variant === transforms[0] });
  }
  const list = [...byName.values()];
  cache.set(key, list);
  return list;
}

/** The name a site is listed under: the loc's own cache name, or (a multiloc with none) the variant's that the key came from. */
function displayName(id, key, cache) {
  return describe(id, cache) ? CacheDefinitions.getObject(id)?.name ?? key : variants(id, cache).find((v) => lower(v.name) === key)?.name ?? key;
}

/** Every placed loc in every region's map template, as `visit(id, x, y, z)` (z corrected for bridges). */
function eachLoc(source, visit) {
  for (const regionId of source.RegionManager.regions.keys()) {
    const template = source.readTemplateRegion(regionId);
    if (!template) continue;
    const absX = (regionId >> 8) * 64;
    const absY = (regionId & 0xff) * 64;
    for (const chunk of template.chunks) {
      for (const loc of chunk) {
        const bridge = template.settings[(1 << 12) | (loc.localX << 6) | loc.localY] & 2;
        const z = loc.plane - (bridge ? 1 : 0);
        if (z < 0 || z > 3) continue;
        visit(loc.id, absX + loc.localX, absY + loc.localY, z);
      }
    }
  }
}

/** Scans every region's map template once. `api` is the plugin API (its region manager and core). */
function build(api, markerIds) {
  if (built) return built;
  const started = Date.now();
  const RegionManager = api.getRegionManager();
  const readTemplateRegion = api.core.readTemplateRegion;
  const wanted = new Set(markerIds);
  const byName = new Map();
  const cells = new Map();
  const markers = new Map();
  const cache = new Map();
  const optionless = new Map(); // lower name -> Set(ids) of named locs with no option
  const source = { RegionManager, readTemplateRegion };
  eachLoc(source, (id, x, y, z) => {
    if (wanted.has(id)) {
      const list = markers.get(id) ?? [];
      list.push({ x, y, z });
      markers.set(id, list);
      return;
    }
    // A map icon is named by the objects beside it that have a name of their own, as before: a multiloc's variant names (which one shows
    // depends on the player) are listed by objectSites but do not name icons (with them, 29 icons changed name, "Shelves" to "Blood").
    const ownName = Boolean(describe(id, cache));
    for (const info of variants(id, cache)) {
      const key = lower(info.name);
      if (!info.options.length) {
        // A named loc with no option: only its name and id are kept (not its placements), so a query for a name no loc has answers at once.
        if (!optionless.has(key)) optionless.set(key, new Set());
        optionless.get(key).add(id);
        continue;
      }
      const sites = byName.get(key) ?? [];
      // Listed by a look other than the multiloc's default: `variant`, so a caller knows a player may see another there (a Bush).
      sites.push(ownName || info.shown ? { id, x, y, z } : { id, x, y, z, variant: true });
      byName.set(key, sites);
      if (!ownName) continue;
      const cell = cellKey(x, y, z);
      const inCell = cells.get(cell) ?? [];
      inCell.push({ name: info.name, x, y, z });
      cells.set(cell, inCell);
    }
  });
  built = { source, optionless, unclickable: new Map(), byName, cells, markers, names: new Map([...byName].map(([key, sites]) => [key, displayName(sites[0].id, key, cache)])) };
  api?.log?.("world_locations_built", { names: byName.size, markers: markers.size, durationMs: Date.now() - started });
  return built;
}

/** The clickable object names within NAME_RADIUS tiles of a tile. */
function namesBeside(index, at) {
  const found = [];
  for (let cx = (at.x - NAME_RADIUS) >> 3; cx <= (at.x + NAME_RADIUS) >> 3; cx++) {
    for (let cy = (at.y - NAME_RADIUS) >> 3; cy <= (at.y + NAME_RADIUS) >> 3; cy++) {
      for (const entry of index.cells.get(`${cx}:${cy}:${at.z}`) ?? []) {
        if (Math.max(Math.abs(entry.x - at.x), Math.abs(entry.y - at.y)) <= NAME_RADIUS) found.push(entry.name);
      }
    }
  }
  return found;
}

function within(sites, query) {
  const near = query.near ?? null;
  const ids = query.id == null ? null : [query.id].flat();
  const out = [];
  for (const site of sites) {
    if (ids && !ids.includes(site.id)) continue;
    if (near && near.z != null && site.z !== near.z) continue;
    const distance = near ? Math.max(Math.abs(site.x - near.x), Math.abs(site.y - near.y)) : 0;
    if (near && query.radius != null && distance > query.radius) continue;
    out.push({ ...site, distance });
  }
  if (near) out.sort((a, b) => a.distance - b.distance);
  return out;
}

/**
 * Where objects with this name are placed (and can be clicked), anywhere in the world: `{ name, id, x, y, z }` each. `name` is
 * the object's name or a RegExp; `id` its id, or several; `near` ({ x, y, z? }) with `radius` narrows and sorts nearest first; `limit` (default 50).
 */
// Locs the game refuses until a quest is done, as TSPS gates them: quests/DoricsQuest.Quest.js answers Doric's anvil (2031) and whetstone
// (10641) with his chat until Doric's Quest is complete; skills/cooking/Cookers.Cooking.js refuses the Lumbridge Castle cooking range
// (ObjectIdentifiers.COOKING_RANGE, 114) until Cook's Assistant is ("You need to complete Cook's Assistant to use this range."). A site of
// one of these ids, or of a name gated in data (questsAt), carries `quests`; tests/player-sdk-object-sites.test.cjs keeps the table in step with those plugins.
const LOC_QUESTS = Object.freeze({ 114: ["Cook's Assistant"], 2031: ["Doric's Quest"], 10641: ["Doric's Quest"] });
// Locs gated by name in TSPS's own data, read from it rather than copied: skills/data/furnaces.json `quests`, which
// skills/smithing/QuestFurnaces.Smithing.js checks before any option or item on a loc of that name (Cam Torum's Forge: Perilous Moons).
// The quest's name is the registered quest's, the name questComplete reads back; a quest TSPS has not registered is left out.
function questsAt(id, name) {
  if (LOC_QUESTS[id]) return [...LOC_QUESTS[id]];
  const gates = require("../../skills/data/furnaces.json").quests ?? {};
  const gate = Object.hasOwn(gates, name ?? "") ? gates[name] : null;
  const quest = gate && require("../../quests/QuestRuntime").getRegisteredQuests?.().find((entry) => entry.key === gate.quest);
  return quest ? [quest.name] : null;
}

// A loc a player uses an item on but has no option to click (the Cauldron of Thunder: Druidic Ritual's meats are used on it) is not
// in the clickable index, which keeps placements only for locs with an option. The build records the names and ids of optionless
// locs (not their placements), so a name no loc has answers [] at once, and a real one is found by one walk of the map that checks
// only its ids; the placements are then kept (at most UNCLICKABLE_NAMES_KEPT names). A RegExp query reads the clickable index only.
const UNCLICKABLE_NAMES_KEPT = 200;
function unclickableSites(key) {
  const ids = built.optionless.get(key);
  if (!ids) return [];
  if (built.unclickable.has(key)) return built.unclickable.get(key);
  const sites = [];
  eachLoc(built.source, (id, x, y, z) => {
    if (ids.has(id)) sites.push({ id, x, y, z });
  });
  if (sites.length) built.names.set(key, displayName(sites[0].id, key, new Map()));
  built.unclickable.set(key, sites);
  if (built.unclickable.size > UNCLICKABLE_NAMES_KEPT) built.unclickable.delete(built.unclickable.keys().next().value);
  return sites;
}

/**
 * The sites of the asked ids that no clickable loc covers (the Cauldron of Thunder's 2142), as [lower name, sites] like `byName`'s
 * entries: one walk of the map for all of them, kept per id.
 */
function unclickableById(ids) {
  built.clickableIds ??= new Set([...built.byName.values()].flatMap((sites) => sites.map((site) => site.id)));
  built.namesOfId ??= [...built.optionless].reduce((map, [key, set]) => { for (const id of set) if (!map.has(id)) map.set(id, key); return map; }, new Map());
  built.sitesOfId ??= new Map();
  const asked = [...new Set(ids)].filter((id) => !built.clickableIds.has(id) && built.namesOfId.has(id));
  const missing = new Map(asked.filter((id) => !built.sitesOfId.has(id)).map((id) => [id, []]));
  if (missing.size) {
    eachLoc(built.source, (id, x, y, z) => missing.get(id)?.push({ id, x, y, z }));
    for (const [id, sites] of missing) built.sitesOfId.set(id, sites);
  }
  return asked.map((id) => {
    const key = built.namesOfId.get(id);
    if (!built.names.has(key)) built.names.set(key, displayName(id, key, new Map()));
    return [key, built.sitesOfId.get(id)];
  });
}

function objectSites(query = {}) {
  if (!built) return [];
  // A script's RegExp comes from another realm, so `instanceof` fails for it.
  const pattern = Object.prototype.toString.call(query.name) === "[object RegExp]" ? query.name : null;
  const wanted = pattern ? null : lower(query.name);
  const out = [];
  const entries = query.id != null ? [...built.byName, ...unclickableById([query.id].flat())]
    : pattern || !wanted || built.byName.has(wanted) ? built.byName : new Map([[wanted, unclickableSites(wanted)]]);
  for (const [key, sites] of entries) {
    if (pattern ? !pattern.test(built.names.get(key)) : key !== wanted && (wanted || query.id == null)) continue; // an id needs no name
    const questsOf = (id) => { const quests = questsAt(id, built.names.get(key)); return quests ? { quests } : {}; };
    for (const site of within(sites, query)) out.push({ name: built.names.get(key), id: site.id, x: site.x, y: site.y, z: site.z, ...questsOf(site.id), ...(site.variant ? { variant: true } : {}), ...(query.near ? { distance: site.distance } : {}) });
  }
  if (query.near) out.sort((a, b) => a.distance - b.distance);
  return out.slice(0, Math.max(1, Math.min(query.limit ?? 50, 500)));
}

/** Names the unnamed map icons by what stands beside them: `Map(elementId -> name)`, where most markers agree. */
function nameElements(markersByElement) {
  const names = new Map();
  for (const [element, ids] of markersByElement) {
    const counts = new Map();
    let total = 0;
    for (const id of ids) {
      for (const at of built.markers.get(id) ?? []) {
        total += 1;
        for (const name of new Set(namesBeside(built, at))) counts.set(name, (counts.get(name) ?? 0) + 1);
      }
    }
    const best = [...counts].sort((a, b) => b[1] - a[1])[0];
    if (best && best[1] >= Math.max(1, total * 0.4)) names.set(element, best[0]);
  }
  return names;
}

module.exports = { build, objectSites, LOC_QUESTS, nameElements, markersOf: (id) => built?.markers.get(id) ?? [], isBuilt: () => built != null };
