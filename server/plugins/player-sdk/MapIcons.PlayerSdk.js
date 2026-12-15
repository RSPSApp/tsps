"use strict";

// The world map's icons, as a player sees them on the map: banks, altars, anvils, fishing spots, mines, agility courses and the
// rest. The cache says which objects draw an icon (a marker placed in the world) but gives the icon no text, so the icon is
// named by what a player sees at it: the clickable object beside the marker ("Bank booth", "Anvil", "Altar"). Positions come
// from the server's own map (WorldLocations), so they are always the world's. `sdk.mapIcons` and `sdk.mapKinds` are client
// reads (docs/agents/bot-scripts.md).

const WorldLocations = require("./WorldLocations.PlayerSdk");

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

let started = null; // the plugin api, from startMapIcons
let indexed = null; // { names: Map(elementId -> name), markersByElement: Map(elementId -> [objectId]) }

function slug(name) {
  return String(name ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function groupOf(name) {
  for (const [group, pattern] of GROUPS) if (pattern.test(name)) return group;
  return "other";
}

/** Remembers the plugin API; the icon index is built on first use (it scans the world's map once). */
function startMapIcons(api) {
  started = api;
}

function ensure() {
  if (indexed || !started) return indexed;
  const { CacheDefinitions } = require("../../dist/game/cache/CacheDefinitions");
  const markersByElement = new Map();
  for (const { id, element } of CacheDefinitions.getMapIconObjects()) {
    const list = markersByElement.get(element) ?? [];
    list.push(id);
    markersByElement.set(element, list);
  }
  WorldLocations.build(started, [...markersByElement.values()].flat());
  indexed = { names: WorldLocations.nameElements(markersByElement), markersByElement };
  return indexed;
}

/** All icons: `{ element, kind, name, group, x, y, z }`, one per spot and kind. */
function allIcons() {
  const index = ensure();
  if (!index) return [];
  const out = [];
  const seen = new Set();
  for (const [element, name] of index.names) {
    for (const id of index.markersByElement.get(element) ?? []) {
      for (const at of WorldLocations.markersOf(id)) {
        const key = `${element}:${at.x}:${at.y}:${at.z}`;
        if (seen.has(key)) continue; // one icon per spot however many markers draw it
        seen.add(key);
        out.push({ kind: slug(name), name, group: groupOf(name), x: at.x, y: at.y, z: at.z });
      }
    }
  }
  return out;
}

/** The kinds of icon the map shows: `{ kind, name, group, count }`, the kind being the icon's name in lower case. */
function kinds() {
  const counts = new Map();
  for (const icon of allIcons()) {
    const entry = counts.get(icon.kind) ?? { kind: icon.kind, name: icon.name, group: icon.group, count: 0 };
    entry.count += 1;
    counts.set(icon.kind, entry);
  }
  return [...counts.values()].sort((a, b) => a.kind.localeCompare(b.kind));
}

/**
 * The icons on the map: `{ kind, name, group, x, y, z }` each. `query`: `kind` (the icon's name, lower case, or part of it),
 * `group`, `near` ({ x, y, z? }) with `radius` tiles, `limit`; nearest first when `near` is given.
 */
function icons(query = {}) {
  const wantedKind = query.kind ? slug(query.kind) : null;
  const near = query.near ?? null;
  const out = [];
  for (const icon of allIcons()) {
    if (wantedKind && !icon.kind.includes(wantedKind)) continue;
    if (query.group && icon.group !== query.group) continue;
    if (near && near.z != null && icon.z !== near.z) continue;
    const distance = near ? Math.max(Math.abs(icon.x - near.x), Math.abs(icon.y - near.y)) : 0;
    if (near && query.radius != null && distance > query.radius) continue;
    out.push(near ? { ...icon, distance } : icon);
  }
  if (near) out.sort((a, b) => a.distance - b.distance);
  return out.slice(0, Math.max(1, Math.min(query.limit ?? 50, 500)));
}

/** Where objects of a name are placed anywhere in the world (see WorldLocations.objectSites). */
function objectSites(query = {}) {
  ensure();
  return WorldLocations.objectSites(query);
}

module.exports = { startMapIcons, objectSites, icons, kinds, groupOf, slug, GROUPS };
