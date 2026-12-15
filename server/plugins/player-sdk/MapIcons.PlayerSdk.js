"use strict";

// The world map's icons, as a player sees them on the map: banks, altars, shops, fishing spots, mines, agility courses,
// quest starts, Slayer masters and the rest. They are static: the map element definitions of the cache (config archive 35)
// name each icon, and every object that draws one is placed in the world. This is what a client knows from its world map, so
// `sdk.mapIcons` and `sdk.mapKinds` are client reads (docs/agents/bot-scripts.md).

const path = require("path");
const { createObjectIndex } = require("./ObjectIndex.PlayerSdk");
const { core } = require("./Core.PlayerSdk");

const CACHE_PATH = path.join(__dirname, "..", "..", "data", "saves", "world-map-icon-index.json");

/** The map's own groups, by the icon's name. The first match wins. */
const GROUPS = [
  ["bank", /\bbank\b|deposit box/i],
  ["altar", /altar|prayer/i],
  ["shop", /shop|store|general|armour|sword|archery|crafting shop|food shop|scimitar|staff|rune|cape|herbalist|clothes|gem|fur/i],
  ["fishing", /fishing/i],
  ["mining", /mine|mining|rock/i],
  ["agility", /agility/i],
  ["quest", /quest/i],
  ["slayer", /slayer/i],
  ["cooking", /range|cook|kitchen|bakery|brewery/i],
  ["crafting", /anvil|furnace|spinning|pottery|loom|tannery|forge|sawmill|crafting/i],
  ["transport", /transport|ship|boat|canoe|teleport|charter|fairy|gnome glider|balloon|minecart|rowboat|ferry|portal|spirit tree/i],
  ["woodcutting", /tree|wood|lumber/i],
  ["farming", /farm|allotment|compost/i],
  ["hunter", /hunter|bird house/i],
  ["minigame", /minigame|castle wars|pest control|duel|barrows|tithe|trawler|wintertodt|soul wars|last man|bounty|mage arena/i],
  ["combat", /combat|training|slayer|dungeon|cave|boss/i],
  ["pub", /pub|bar\b|inn\b/i],
  ["guide", /guide|tutor|advisor|bounty|tool|leprechaun/i],
];

let indexed = null; // { index, elements: Map(elementId -> name), objectsByElement: Map(elementId -> [objectId]) }

function slug(name) {
  return String(name ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function groupOf(name) {
  for (const [group, pattern] of GROUPS) if (pattern.test(name)) return group;
  return "other";
}

/** Builds the icon index (its own dump under data/saves; scanned once the regions are up, as the object index is). */
function startMapIcons(api) {
  if (indexed) return indexed;
  const { CacheDefinitions } = require("../../dist/game/cache/CacheDefinitions");
  const elements = new Map(CacheDefinitions.getMapElements().map((element) => [element.id, element.name]));
  const objectsByElement = new Map();
  const objects = CacheDefinitions.getMapIconObjects();
  // Most icons carry no text in the cache; the legend names them by what they mark ("Bank booth", "Anvil", "Altar"): the name
  // of the objects that draw them, the commonest one.
  const objectNames = new Map();
  for (const { element, name } of objects) {
    if (!name || name === "null") continue;
    const counts = objectNames.get(element) ?? new Map();
    counts.set(name, (counts.get(name) ?? 0) + 1);
    objectNames.set(element, counts);
  }
  for (const [element, counts] of objectNames) {
    if (!elements.get(element)) elements.set(element, [...counts].sort((a, b) => b[1] - a[1])[0][0]);
  }
  for (const { id, element } of objects) {
    if (!elements.get(element)) continue; // an icon with no name at all is not one a player reads
    const list = objectsByElement.get(element) ?? [];
    list.push(id);
    objectsByElement.set(element, list);
  }
  const objectIds = [...objectsByElement.values()].flat();
  const index = createObjectIndex(api, { objectIds, cachePath: CACHE_PATH, seedPath: null });
  index.initializePersistentIndex();
  index.schedulePersistentIndexInitialization(0);
  indexed = { index, elements, objectsByElement };
  return indexed;
}

/** The kinds of icon the map shows: `{ kind, name, group, count }`, the kind being the icon's name in lower case. */
function kinds() {
  if (!indexed) return [];
  const byObject = new Map();
  for (const [element, ids] of indexed.objectsByElement) for (const id of ids) byObject.set(id, element);
  const counts = new Map();
  for (const location of indexed.index.allIndexedLocations([...byObject.keys()])) {
    const element = byObject.get(location.id);
    counts.set(element, (counts.get(element) ?? 0) + 1);
  }
  return [...counts].map(([element, count]) => {
    const name = indexed.elements.get(element);
    return { kind: slug(name), name, group: groupOf(name), count };
  }).sort((a, b) => a.kind.localeCompare(b.kind));
}

/**
 * The icons on the map: `{ kind, name, group, x, y, z }` each. `query`: `kind` (the icon's name, lower case, or part of it),
 * `group`, `near` ({ x, y, z? }) with `radius` tiles, `limit`; nearest first when `near` is given.
 */
function icons(query = {}) {
  if (!indexed) return [];
  const wantedKind = query.kind ? slug(query.kind) : null;
  const byObject = new Map();
  for (const [element, ids] of indexed.objectsByElement) {
    const name = indexed.elements.get(element);
    if (wantedKind && !slug(name).includes(wantedKind)) continue;
    if (query.group && groupOf(name) !== query.group) continue;
    for (const id of ids) byObject.set(id, element);
  }
  if (!byObject.size) return [];
  const near = query.near ?? null;
  const out = [];
  const seen = new Set();
  for (const location of indexed.index.allIndexedLocations([...byObject.keys()])) {
    if (near && near.z != null && location.z !== near.z) continue;
    const distance = near ? Math.max(Math.abs(location.x - near.x), Math.abs(location.y - near.y)) : 0;
    if (near && query.radius != null && distance > query.radius) continue;
    const element = byObject.get(location.id);
    const key = `${element}:${location.x}:${location.y}:${location.z}`;
    if (seen.has(key)) continue; // one icon per spot however many objects draw it
    seen.add(key);
    const name = indexed.elements.get(element);
    out.push({ kind: slug(name), name, group: groupOf(name), x: location.x, y: location.y, z: location.z, distance });
  }
  if (near) out.sort((a, b) => a.distance - b.distance);
  return out.slice(0, Math.max(1, Math.min(query.limit ?? 50, 500))).map(({ distance, ...icon }) => (near ? { ...icon, distance } : icon));
}

module.exports = { startMapIcons, icons, kinds, groupOf, slug, GROUPS };
