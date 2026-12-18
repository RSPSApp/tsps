"use strict";

// Where things are in the world, as a player looks them up on the wiki or the world map: every placed object that has a name and
// something to click, anywhere (a bank booth, an anvil, an altar, a fishing-guild range), and the world map's icons. The positions
// come from the server's own map (the region templates), so they are always the world's current ones, never a copy. Static: it
// says where a thing is placed, not whether it is there now. Built once, on first use (a few seconds), then kept in memory.

const { CacheDefinitions } = require("../../src/main/typescript/elvarg/game/cache/CacheDefinitions");

const GRID = 8; // tiles per spatial cell
const NAME_RADIUS = 3; // an unnamed map icon takes the name of the clickable object beside it

let built = null; // { byName: Map(lower name -> [{id,x,y,z}]), cells: Map(key -> [{name,x,y,z}]), markers: Map(objectId -> [{x,y,z}]) }

const cellKey = (x, y, z) => `${x >> 3}:${y >> 3}:${z}`;

function lower(name) {
  return String(name ?? "").toLowerCase();
}

/** The loc's name and click options, or null for an object nobody interacts with or names. */
function clickable(id, cache) {
  if (cache.has(id)) return cache.get(id);
  const definition = CacheDefinitions.getObject(id);
  const options = (definition?.getInteractions?.() ?? definition?.actions ?? []).filter(Boolean);
  const name = definition?.name ? String(definition.name).replace(/<[^>]*>/g, "").trim() : "";
  const found = name && name !== "null" && options.length ? { name: String(name), options } : null;
  cache.set(id, found);
  return found;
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
  for (const regionId of RegionManager.regions.keys()) {
    const template = readTemplateRegion(regionId);
    if (!template) continue;
    const absX = (regionId >> 8) * 64;
    const absY = (regionId & 0xff) * 64;
    for (const chunk of template.chunks) {
      for (const loc of chunk) {
        const isMarker = wanted.has(loc.id);
        const info = isMarker ? null : clickable(loc.id, cache);
        if (!isMarker && !info) continue;
        const bridge = template.settings[(1 << 12) | (loc.localX << 6) | loc.localY] & 2;
        const z = loc.plane - (bridge ? 1 : 0);
        if (z < 0 || z > 3) continue;
        const x = absX + loc.localX;
        const y = absY + loc.localY;
        if (isMarker) {
          const list = markers.get(loc.id) ?? [];
          list.push({ x, y, z });
          markers.set(loc.id, list);
          continue;
        }
        const key = lower(info.name);
        const sites = byName.get(key) ?? [];
        sites.push({ id: loc.id, x, y, z });
        byName.set(key, sites);
        const cell = cellKey(x, y, z);
        const inCell = cells.get(cell) ?? [];
        inCell.push({ name: info.name, x, y, z });
        cells.set(cell, inCell);
      }
    }
  }
  built = { byName, cells, markers, names: new Map([...byName].map(([key, sites]) => [key, CacheDefinitions.getObject(sites[0].id)?.name ?? key])) };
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
  const out = [];
  for (const site of sites) {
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
 * the object's name or a RegExp; `near` ({ x, y, z? }) with `radius` narrows and sorts nearest first; `limit` (default 50).
 */
// Locs the game refuses until a quest is done, as TSPS gates them: quests/DoricsQuest.Quest.js answers Doric's anvil (2031) and whetstone
// (10641) with his chat until Doric's Quest is complete. A site of one of these ids carries `quests`; tests/player-sdk-object-sites.test.cjs
// keeps the table in step with the quest plugin.
const LOC_QUESTS = Object.freeze({ 2031: ["Doric's Quest"], 10641: ["Doric's Quest"] });

function objectSites(query = {}) {
  if (!built) return [];
  // A script's RegExp comes from another realm, so `instanceof` fails for it.
  const pattern = Object.prototype.toString.call(query.name) === "[object RegExp]" ? query.name : null;
  const wanted = pattern ? null : lower(query.name);
  const out = [];
  for (const [key, sites] of built.byName) {
    if (pattern ? !pattern.test(built.names.get(key)) : key !== wanted) continue;
    for (const site of within(sites, query)) out.push({ name: built.names.get(key), id: site.id, x: site.x, y: site.y, z: site.z, ...(LOC_QUESTS[site.id] ? { quests: [...LOC_QUESTS[site.id]] } : {}), ...(query.near ? { distance: site.distance } : {}) });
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
