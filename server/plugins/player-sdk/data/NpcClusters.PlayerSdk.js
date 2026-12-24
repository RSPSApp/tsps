"use strict";

/**
 * NPC counterpart of the object index: spawns grouped (by name, combat level...)
 * into 32x32-tile cells, so a bot can find the nearest group of training
 * opponents or fishing spots
 * without hand-drawn areas or scanning every NPC. Built once per world from the
 * spawn records and plugin NPCs (spawn tiles, so wandering does not move a cluster).
 */

const CELL_SHIFT = 5;
// Surface Wilderness: bots training or gathering here would be farmed by PvP bots.
const WILDERNESS = { minX: 2944, maxX: 3392, minY: 3520, maxY: 3967 };

function inWilderness(x, y, z) {
  return z === 0 && x >= WILDERNESS.minX && x <= WILDERNESS.maxX &&
    y >= WILDERNESS.minY && y <= WILDERNESS.maxY;
}

/** Group keys are case-insensitive strings: an NPC name, or a combat level. */
const groupKey = (key) => String(key).toLowerCase();

/**
 * @param entries [{ key, x, y, z, spawn }] - key groups spawns (NPC name, combat level...); `spawn`, the same object on every
 *   entry of one spawn, so a query of several of its keys counts it once
 * @param exclude (x, y, z) => true drops a spawn (members land on a F2P world)
 * @returns Map(group key -> Map(cell key -> { key, x, y, z, count }))
 */
function buildNpcClusters(entries, exclude = () => false) {
  const byName = new Map();
  for (const entry of entries) {
    const { key: group, x, y, z } = entry;
    if (group === null || group === undefined || inWilderness(x, y, z) || exclude(x, y, z)) {
      continue;
    }
    const lower = groupKey(group);
    let cells = byName.get(lower);
    if (!cells) {
      byName.set(lower, (cells = new Map()));
    }
    const key = `${x >> CELL_SHIFT},${y >> CELL_SHIFT},${z}`;
    let cell = cells.get(key);
    if (!cell) {
      cells.set(key, (cell = { key, sumX: 0, sumY: 0, z, count: 0, spawns: new Map() }));
    }
    cell.count += 1;
    cell.sumX += x;
    cell.sumY += y;
    cell.spawns.set(entry.spawn ?? entry, entry);
  }
  for (const cells of byName.values()) {
    for (const cell of cells.values()) {
      cell.x = Math.round(cell.sumX / cell.count);
      cell.y = Math.round(cell.sumY / cell.count);
    }
  }
  return byName;
}

/**
 * Clusters of any of `keys` on the bot's plane, nearest first. Groups sharing a
 * cell merge into one cluster (cows and goblins in one field crowd each other);
 * a spawn that several of the keys name (a multi-NPC's forms) is one NPC in it.
 */
function nearestClusters(index, keys, from) {
  const merged = new Map();
  for (const key of keys) {
    for (const cell of index.get(groupKey(key))?.values() ?? []) {
      if (cell.z !== from.z) {
        continue;
      }
      const into = merged.get(cell.key);
      if (into) {
        const added = [...cell.spawns].filter(([spawn]) => !into.spawns.has(spawn));
        if (!added.length) continue;
        const sum = (axis) => added.reduce((total, [, at]) => total + at[axis], 0);
        into.x = Math.round((into.x * into.count + sum("x")) / (into.count + added.length));
        into.y = Math.round((into.y * into.count + sum("y")) / (into.count + added.length));
        into.count += added.length;
        for (const [spawn, at] of added) into.spawns.set(spawn, at);
      } else {
        merged.set(cell.key, { key: cell.key, x: cell.x, y: cell.y, z: cell.z, count: cell.count, spawns: new Map(cell.spawns) });
      }
    }
  }
  const clusters = [...merged.values()];
  for (const cluster of clusters) {
    delete cluster.spawns;
    cluster.distance = Math.max(Math.abs(cluster.x - from.x), Math.abs(cluster.y - from.y));
  }
  return clusters.sort((a, b) => a.distance - b.distance);
}

const INDEX_BY_WORLD = new WeakMap();

/**
 * The NPC types a client may draw for a type id. A multi-NPC (its form chosen by a varbit or varp, as `npcDefinitionFor` in
 * ClientWorld resolves it for one player) has a nameless parent: Thessalia spawns as 534, whose cache name is "null", and is drawn
 * as 10477 or 10478. A static index serves every player, so it holds every form a player could see (`forms` "all"); any other type
 * is itself. With `forms` "default" only the form a fresh account sees (its variable at 0: `transforms[0]`, none when that is -1):
 * the kinds that send a player to fight there must not count a quest boss or a guard hidden until one quest stage (Elvarg 816).
 */
function formsOf(core, id, fallback = null, forms = "all") {
  const transforms = id == null ? null : core.CacheDefinitions?.getNpc?.(id)?.transforms;
  if (!transforms?.length) return [fallback ?? (id == null ? null : core.NpcDefinition.forId(id))].filter(Boolean);
  const shown = forms === "default" ? transforms.slice(0, 1) : transforms;
  return [...new Set(shown.filter((form) => form !== -1))].map((form) => core.NpcDefinition.forId(form)).filter(Boolean);
}

/**
 * The group keys of an NPC type: its own (a shop or store that lists the parent id still finds it; its "null" name is no name) and
 * each form's, each once.
 */
function keysFor(core, keyOf, id, fallback = null, forms = "all") {
  const own = fallback ?? (id == null ? null : core.NpcDefinition.forId(id));
  return keysOf(keyOf, [own, ...formsOf(core, id, fallback, forms)].filter(Boolean));
}

/** The group keys of some NPC types, each once. */
function keysOf(keyOf, definitions) {
  const keys = definitions.flatMap((definition) => { const key = keyOf(definition); return Array.isArray(key) ? key : [key]; });
  return [...new Set(keys.filter((key) => key !== null && key !== undefined))];
}

/**
 * The world's cluster index for one grouping. `keyOf(definition)` returns the group key, or several (a fishing spot with both a
 * cage and a harpoon); null skips the NPC. `cacheKey` names that grouping.
 *
 * The spawn file's entries are static and the costly part (every spawn's keys and forms), so they are worked out once per world
 * and grouping. NPCs a plugin spawned (a world boss, the Gemstone Crab that moves between mines, event and quest NPCs outside
 * private areas) come and go, so they are read on every query, their keys kept per NPC type; the index is rebuilt only when that
 * set differs from the last query's.
 */
function npcClustersFor(world, cacheKey, keyOf, { forms = "all" } = {}) {
  let byKey = INDEX_BY_WORLD.get(world);
  if (!byKey) {
    INDEX_BY_WORLD.set(world, (byKey = new Map()));
  }
  const { World, WorldDefinition, NpcSpawnDefinition } = world.core;
  let cached = byKey.get(cacheKey);
  const fresh = !cached;
  if (!cached) {
    const spawns = NpcSpawnDefinition?.all() ?? [];
    const fixed = [];
    for (const spawn of spawns) {
      const at = spawn.getPosition();
      for (const key of keysFor(world.core, keyOf, spawn.getId(), null, forms)) {
        fixed.push({ key, x: at.getX(), y: at.getY(), z: at.getZ(), spawn });
      }
    }
    cached = { fixed, spawnFile: spawns.length > 0, keysByType: new Map(), signature: null, index: null };
  }
  // The plugin-spawned NPCs now, each by its type and spawn tile.
  const live = [];
  for (const npc of World.getNpcs()) {
    if (!npc || npc.getPrivateArea?.() || (cached.spawnFile && npc.getSpawnLineage?.()?.owner === "npc-spawns")) {
      continue;
    }
    const spawn = npc.getSpawnPosition?.() ?? npc.getLocation();
    const definition = npc.getDefinition?.();
    live.push({ type: definition?.getId?.() ?? null, definition, x: spawn.getX(), y: spawn.getY(), z: spawn.getZ() });
  }
  // An empty world (queried before NPCs load) is not kept, so the next query reads the spawn file again.
  if (fresh && (cached.fixed.length || live.length)) {
    byKey.set(cacheKey, cached);
  }
  const signature = live.map((npc) => `${npc.type}@${npc.x},${npc.y},${npc.z}`).join(";");
  if (cached.index && cached.signature === signature) {
    return cached.index;
  }
  const entries = [...cached.fixed];
  for (const npc of live) {
    let keys = npc.type === null ? null : cached.keysByType.get(npc.type);
    if (!keys) {
      keys = keysFor(world.core, keyOf, npc.type, npc.definition, forms);
      if (npc.type !== null) cached.keysByType.set(npc.type, keys);
    }
    for (const key of keys) {
      entries.push({ key, x: npc.x, y: npc.y, z: npc.z, spawn: npc });
    }
  }
  const index = buildNpcClusters(entries, (x, y) => WorldDefinition?.isMembersArea?.(x, y) === true);
  Object.assign(cached, { signature, index });
  return index;
}

module.exports = {
  buildNpcClusters,
  formsOf,
  nearestClusters,
  npcClustersFor,
};
