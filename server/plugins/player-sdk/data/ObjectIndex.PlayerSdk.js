const { ownTile } = require("../client/mirror/ClientScene.PlayerSdk"); // the client's own position: one feed (ClientScene), not a live-player read here
const mapLayer = (player) => require("../client/navigation/ObjectReach.PlayerSdk").mapLayer(player); // the instance map the client's scene was built from
/** The client's own tile as a location (`getX`, `getY`, `getZ`), or null before its first frames. */
const ownLocation = (player) => {
  const tile = player ? ownTile(player) : null;
  return tile && { getX: () => tile.x, getY: () => tile.y, getZ: () => tile.z };
};
const fs = require("fs");
const path = require("path");
const { core } = require("../core/Core.PlayerSdk");

// Bump when the dump shape or its inputs change; older dumps are rescanned.
const INDEX_FORMAT_VERSION = 2;

/**
 * The cache revision the server loaded, so a dump from another cache is rebuilt.
 * `target.txt` sits beside the server process, and is packaged into browser worlds.
 */
function readCacheTarget() {
  try {
    return fs.readFileSync(path.join(process.cwd(), "target.txt"), "utf8").trim();
  } catch (_) {
    return null;
  }
}

function regionBounds(regionId) {
  return {
    absX: (regionId >> 8) * 64,
    absY: (regionId & 0xff) * 64,
  };
}

function regionIdsForBounds(regionManager, minX, maxX, minY, maxY) {
  const startRegionX = minX >> 6;
  const endRegionX = maxX >> 6;
  const startRegionY = minY >> 6;
  const endRegionY = maxY >> 6;
  const ids = [];
  for (let regionX = startRegionX; regionX <= endRegionX; regionX++) {
    for (let regionY = startRegionY; regionY <= endRegionY; regionY++) {
      ids.push(regionManager.regionIdForTile(regionX << 6, regionY << 6));
    }
  }
  return ids;
}

function distanceSquared(aX, aY, bX, bY) {
  const dx = aX - bX;
  const dy = aY - bY;
  return dx * dx + dy * dy;
}

/**
 * The world's object index: where every tracked object id stands, region by region, over the
 * whole map (loaded or not), so a far tree, rock or bank booth is found without loading its
 * region. `api` is a plugin API (getRegionManager, core, log, onRegionLoaded).
 */
// Tracked seed, read only; a rebuild is written to the untracked runtime file under data/saves.
const DEFAULT_SEED_PATH = path.join(__dirname, "object-index.json");
const DEFAULT_CACHE_PATH = path.join(__dirname, "..", "..", "..", "data", "saves", "bot-object-index.json");

function createObjectIndex(api, options = {}) {
  const RegionManager = api.getRegionManager();
  const MapObjects = (api.core ?? core()).MapObjects;
  const trackedObjectIds = new Set(options.objectIds ?? []);
  const objectsByRegion = new Map();
  // Every object of the map by region, whatever its kind, so that a kind asked for later is looked up here: reading the map again
  // for it held up the game for a second or more. Null until the map is read.
  let placed = null; // Map(regionId -> { ids: Int32Array, tiles: Uint16Array of (localX << 8) | (localY << 2) | z })
  const addedIds = new Set(); // kinds asked for since the index was made, not in it yet
  const cacheTarget = readCacheTarget();
  let indexInitialized = false;
  let nextInitAttemptAtMs = 0;
  const INIT_RETRY_BACKOFF_MS = 5000;
  // The tracked dump is a read-only seed: a rebuild goes to the untracked runtime file, so a live
  // checkout never has local edits to a tracked file (they block the deploy's fast-forward).
  const persistentIndexPath =
    options.cachePath ?? DEFAULT_CACHE_PATH;
  const seedIndexPath =
    options.seedPath === undefined
      ? DEFAULT_SEED_PATH
      : options.seedPath;

  /** Sorted id list: a dump built for a different set of tracked kinds is rejected. */
  function trackedIdsFingerprint() {
    return [...trackedObjectIds].sort((a, b) => a - b).join(",");
  }

  function parseNumber(value) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) {
      return null;
    }
    return Math.floor(parsed);
  }

  function ensureRegionMap(regionId) {
    let byId = objectsByRegion.get(regionId);
    if (!byId) {
      byId = new Map();
      objectsByRegion.set(regionId, byId);
    }
    return byId;
  }

  function addIndexedLocation(regionId, objectId, x, y, z) {
    const byId = ensureRegionMap(regionId);
    let locations = byId.get(objectId);
    if (!locations) {
      locations = [];
      byId.set(objectId, locations);
    }
    locations.push({ lx: x, ly: y, z });
  }

  function serializeIndexData() {
    // Store the index as region -> objectId -> [localX,localY,z][], so runtime lookups can
    // scope to nearby regions without any full map scans.
    const regions = {};

    for (const [regionId, byId] of objectsByRegion.entries()) {
      const regionData = {};
      for (const [objectId, locations] of byId.entries()) {
        if (!Array.isArray(locations) || locations.length === 0) {
          continue;
        }
        const key = String(objectId);
        // Scan order varies with how a region is read, so sort: a rescan of the same world then
        // writes the same bytes, and the tracked dump stops churning.
        regionData[key] = locations
          .map((entry) => [entry.lx, entry.ly, entry.z])
          .sort((a, b) => a[2] - b[2] || a[0] - b[0] || a[1] - b[1]);
      }
      if (Object.keys(regionData).length > 0) {
        regions[String(regionId)] = regionData;
      }
    }

    return {
      v: INDEX_FORMAT_VERSION,
      t: Date.now(),
      cache: cacheTarget,
      ids: trackedIdsFingerprint(),
      r: regions,
    };
  }

  /** Returns counts, or null when the dump is from another format/cache/id set. */
  function loadIndexData(data) {
    if (!data || typeof data !== "object" || data.v !== INDEX_FORMAT_VERSION) {
      return null;
    }
    if (data.cache !== cacheTarget) {
      return null;
    }
    if (data.ids !== trackedIdsFingerprint()) {
      return null;
    }

    const regions = data.r;
    if (!regions || typeof regions !== "object") {
      return null;
    }

    objectsByRegion.clear();
    let objectCount = 0;
    for (const [rawRegionId, byId] of Object.entries(regions)) {
      const regionId = parseNumber(rawRegionId);
      if (!Number.isFinite(regionId) || !byId || typeof byId !== "object") {
        continue;
      }
      for (const [rawObjectId, entries] of Object.entries(byId)) {
        const objectId = parseNumber(rawObjectId);
        if (
          !Number.isFinite(objectId) ||
          !trackedObjectIds.has(objectId) ||
          !Array.isArray(entries)
        ) {
          continue;
        }
        for (const entry of entries) {
          if (!Array.isArray(entry) || entry.length < 3) {
            continue;
          }
          const x = parseNumber(entry[0]);
          const y = parseNumber(entry[1]);
          const z = parseNumber(entry[2]);
          if (
            !Number.isFinite(x) ||
            !Number.isFinite(y) ||
            !Number.isFinite(z) ||
            x < 0 || x > 63 || y < 0 || y > 63
          ) {
            continue;
          }
          addIndexedLocation(regionId, objectId, x, y, z);
          objectCount++;
        }
      }
    }

    return {
      regionCount: objectsByRegion.size,
      objectCount,
    };
  }

  function loadIndexFile(filePath) {
    if (!filePath || !fs.existsSync(filePath)) {
      return null;
    }
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw);
    return loadIndexData(parsed);
  }

  /** The runtime rebuild first, then the tracked seed; null when neither is valid for this world. */
  function loadPersistentIndexFromFile() {
    for (const [source, filePath] of [["cache", persistentIndexPath], ["seed", seedIndexPath]]) {
      try {
        const loaded = loadIndexFile(filePath);
        if (loaded && loaded.objectCount > 0) {
          return { ...loaded, source, path: filePath };
        }
      } catch (error) {
        api?.log?.("object_index_load_failed", {
          path: filePath,
          message: error?.message ?? String(error),
        });
      }
    }
    return null;
  }

  /** Every object of a region: as it stands when the region is loaded, else as the cache's map has it. */
  function readRegion(regionId) {
    const ids = [];
    const tiles = [];
    const add = (id, localX, localY, z) => {
      ids.push(id);
      tiles.push((localX << 8) | (localY << 2) | z);
    };
    const region = RegionManager.getRegionid(regionId);
    if (region?.isLoaded?.()) {
      const { absX, absY } = regionBounds(regionId);
      // Ids and tiles only: reading each tile's objects would make every object of the map.
      MapObjects.mapObjects.visitRegion(regionId, (objectId, x, y, z) => {
        const localX = x - absX;
        const localY = y - absY;
        if (localX < 0 || localX > 63 || localY < 0 || localY > 63) return;
        add(objectId, localX, localY, z);
      });
    } else if (region) {
      // A stale index must not populate the live world with every map's objects and collision grids.
      const template = (api.core ?? core()).readTemplateRegion(regionId);
      for (const chunk of template?.chunks ?? []) {
        for (const loc of chunk) {
          const bridge = template.settings[(1 << 12) | (loc.localX << 6) | loc.localY] & 2;
          const plane = loc.plane - (bridge ? 1 : 0);
          if (plane < 0 || plane > 3) continue;
          add(loc.id, loc.localX, loc.localY, plane);
        }
      }
    }
    return { ids: Int32Array.from(ids), tiles: Uint16Array.from(tiles) };
  }

  /** Reads the whole map, once (not before the world has its regions). */
  function readMap() {
    if (placed || RegionManager.regions.size === 0) return;
    const read = new Map();
    for (const regionId of [...RegionManager.regions.keys()].sort((a, b) => a - b)) read.set(regionId, readRegion(regionId));
    placed = read;
  }

  /** Indexes a region's objects of these kinds; appends to whatever is there. */
  function indexRegion(regionId, { ids, tiles }, wanted) {
    let matches = 0;
    for (let i = 0; i < ids.length; i++) {
      if (!wanted.has(ids[i])) continue;
      addIndexedLocation(regionId, ids[i], tiles[i] >> 8, (tiles[i] >> 2) & 63, tiles[i] & 3);
      matches++;
    }
    return matches;
  }

  /** Region loads replace its entries, so late maps and region packs are indexed. */
  function indexLoadedRegion(regionId) {
    const objects = readRegion(regionId);
    placed?.set(regionId, objects);
    objectsByRegion.delete(regionId);
    // The kinds still to be added are looked up in every region at once, this one too.
    indexRegion(regionId, objects, addedIds.size ? new Set([...trackedObjectIds].filter((id) => !addedIds.has(id))) : trackedObjectIds);
  }

  /** Puts the kinds asked for since the index was made into it. False when the map could not be read (tried again later). */
  function indexAddedKinds() {
    if (addedIds.size === 0) return true;
    if (Date.now() < nextInitAttemptAtMs) return false;
    try {
      readMap();
    } catch (error) {
      nextInitAttemptAtMs = Date.now() + INIT_RETRY_BACKOFF_MS;
      api?.log?.("object_index_read_failed", { message: error?.message ?? String(error), retryAfterMs: INIT_RETRY_BACKOFF_MS });
      return false;
    }
    if (!placed) return false;
    for (const [regionId, objects] of placed) indexRegion(regionId, objects, addedIds);
    addedIds.clear();
    return true;
  }

  function buildPersistentIndexByScanningMap(forceRescan) {
    if (forceRescan) placed = null;
    readMap();
    objectsByRegion.clear();
    addedIds.clear();
    let objectCount = 0;
    for (const [regionId, objects] of placed) objectCount += indexRegion(regionId, objects, trackedObjectIds);

    // The file only spares the next start this work: the index is whole without it.
    try {
      const payload = serializeIndexData();
      fs.mkdirSync(path.dirname(persistentIndexPath), { recursive: true });
      const tempPath = `${persistentIndexPath}.tmp`;
      fs.writeFileSync(tempPath, JSON.stringify(payload));
      fs.renameSync(tempPath, persistentIndexPath);
    } catch (error) {
      api?.log?.("object_index_save_failed", { path: persistentIndexPath, message: error?.message ?? String(error) });
    }
    return {
      regionCount: objectsByRegion.size,
      objectCount,
    };
  }

  function initializePersistentIndex(options = {}) {
    const forceRescan = options.forceRescan === true;
    const nowMs = Date.now();
    if (indexInitialized && !forceRescan) {
      return true;
    }
    if (!forceRescan && nowMs < nextInitAttemptAtMs) {
      return false;
    }

    const startedAt = Date.now();

    // The dump needs no regions, so load it before core has initialized them; a
    // missing or stale dump falls through to the post-startup scan below.
    if (!forceRescan) {
      const loaded = loadPersistentIndexFromFile();
      if (loaded) {
        indexInitialized = true;
        nextInitAttemptAtMs = 0;
        api?.log?.("object_index_loaded", {
          source: loaded.source,
          path: loaded.path,
          regionCount: loaded.regionCount,
          objectCount: loaded.objectCount,
          trackedObjectIds: trackedObjectIds.size,
          durationMs: Date.now() - startedAt,
        });
        return true;
      }
    }

    if (RegionManager.regions.size === 0) {
      nextInitAttemptAtMs = nowMs + INIT_RETRY_BACKOFF_MS;
      api?.log?.("object_index_init_deferred", {
        reason: "regions_not_initialized",
        retryAfterMs: INIT_RETRY_BACKOFF_MS,
      });
      return false;
    }

    try {
      const scanned = buildPersistentIndexByScanningMap(forceRescan);
      indexInitialized = true;
      nextInitAttemptAtMs = 0;
      api?.log?.("object_index_built", {
        source: "scan",
        path: persistentIndexPath,
        regionCount: scanned.regionCount,
        objectCount: scanned.objectCount,
        trackedObjectIds: trackedObjectIds.size,
        durationMs: Date.now() - startedAt,
      });
      return true;
    } catch (error) {
      nextInitAttemptAtMs = Date.now() + INIT_RETRY_BACKOFF_MS;
      api?.log?.("object_index_build_failed", {
        path: persistentIndexPath,
        message: error?.message ?? String(error),
        retryAfterMs: INIT_RETRY_BACKOFF_MS,
      });
      return false;
    }
  }

  /** Reads the map and finishes the index with it, so nothing is left to read once people play. False before the world has its regions. */
  function readNow() {
    if (RegionManager.regions.size === 0) return false;
    readMap();
    nextInitAttemptAtMs = 0; // the regions were not there when the index was started
    return ensurePersistentIndex();
  }

  function ensurePersistentIndex() {
    return indexInitialized ? indexAddedKinds() : initializePersistentIndex();
  }

  function schedulePersistentIndexInitialization(delayMs = 0) {
    const normalizedDelay = Number.isFinite(delayMs)
      ? Math.max(0, Math.floor(delayMs))
      : 0;
    setTimeout(() => {
      let initialized = false;
      try {
        initialized = initializePersistentIndex();
      } catch (error) {
        api?.log?.("object_index_schedule_init_failed", {
          path: persistentIndexPath,
          message: error?.message ?? String(error),
        });
      }
      // Regions may not exist yet on the first pass; retry until indexing lands.
      if (!initialized) {
        schedulePersistentIndexInitialization(INIT_RETRY_BACKOFF_MS);
      }
    }, normalizedDelay).unref?.();
  }

  function ensureRegionsLoaded(regionIds) {
    for (const regionId of regionIds) {
      const region = RegionManager.getRegionid(regionId);
      if (!region || region.isLoaded()) {
        continue;
      }
      const { absX, absY } = regionBounds(regionId);
      RegionManager.loadMapFiles(absX, absY);
    }
  }

  function resolveWorldObjectAt(objectId, x, y, z, privateArea = null) {
    if (privateArea) {
      const objects = privateArea.getObjects?.() ?? [];
      for (const object of objects) {
        if (object?.getId?.() !== objectId) {
          continue;
        }
        const loc = object.getLocation?.();
        if (!loc) {
          continue;
        }
        if (loc.getX() === x && loc.getY() === y && loc.getZ() === z) {
          return object;
        }
      }
      return null;
    }

    const hash = MapObjects.getHash(x, y, z);
    const bucket = MapObjects.mapObjects.get(hash);
    if (!bucket || bucket.length === 0) {
      return null;
    }
    for (const object of bucket) {
      if (object?.getId?.() !== objectId) {
        continue;
      }
      const loc = object.getLocation?.();
      if (!loc) {
        continue;
      }
      if (loc.getX() === x && loc.getY() === y && loc.getZ() === z) {
        return object;
      }
    }
    return null;
  }

  function trackObjectId(objectId) {
    if (!Number.isFinite(objectId) || objectId < 0 || trackedObjectIds.has(objectId)) {
      return;
    }
    trackedObjectIds.add(objectId);
    if (indexInitialized) addedIds.add(objectId);
  }

  function trackObjectIds(objectIds = []) {
    for (const objectId of objectIds) {
      trackObjectId(objectId);
    }
  }

  function findNearestInPrivateArea(
    player,
    privateArea,
    objectId,
    minX,
    maxX,
    minY,
    maxY,
    z
  ) {
    const objects = privateArea?.getObjects?.() ?? [];
    const playerX = ownTile(player).x;
    const playerY = ownTile(player).y;
    let closest = null;
    let closestDistance = Number.MAX_SAFE_INTEGER;

    for (const object of objects) {
      if (object?.getId?.() !== objectId) {
        continue;
      }
      const loc = object.getLocation?.();
      if (!loc || loc.getZ() !== z) {
        continue;
      }
      const x = loc.getX();
      const y = loc.getY();
      if (x < minX || x > maxX || y < minY || y > maxY) {
        continue;
      }
      const dist = distanceSquared(playerX, playerY, x, y);
      if (dist < closestDistance) {
        closestDistance = dist;
        closest = object;
      }
    }

    return closest;
  }

  function indexedFindInBounds(player, objectId, minX, maxX, minY, maxY, z) {
    ensurePersistentIndex();

    const playerX = ownTile(player).x;
    const playerY = ownTile(player).y;
    let closest = null;
    let closestDistance = Number.MAX_SAFE_INTEGER;
    const regionIds = regionIdsForBounds(RegionManager, minX, maxX, minY, maxY);
    ensureRegionsLoaded(regionIds);
    const privateArea = mapLayer(player);

    for (const regionId of regionIds) {
      const byId = objectsByRegion.get(regionId);
      if (!byId) {
        continue;
      }
      const { absX, absY } = regionBounds(regionId);
      const locations = byId.get(objectId);
      if (!locations || locations.length === 0) {
        continue;
      }
      for (const entry of locations) {
        if (entry.z !== z) {
          continue;
        }
        const x = absX + entry.lx;
        const y = absY + entry.ly;
        if (x < minX || x > maxX || y < minY || y > maxY) {
          continue;
        }
        const object = resolveWorldObjectAt(objectId, x, y, z, privateArea);
        if (!object) {
          continue;
        }
        const dist = distanceSquared(playerX, playerY, x, y);
        if (dist < closestDistance) {
          closestDistance = dist;
          closest = object;
        }
      }
    }

    return closest;
  }

  function findNearestObject(player, objectId, radius = 10) {
    if (!player) {
      return null;
    }
    trackObjectId(objectId);

    const loc = ownTile(player);
    const baseX = loc.x;
    const baseY = loc.y;
    const z = loc.z;
    const minX = baseX - radius;
    const maxX = baseX + radius;
    const minY = baseY - radius;
    const maxY = baseY + radius;

    const privateArea = mapLayer(player);
    if (privateArea) {
      return findNearestInPrivateArea(
        player,
        privateArea,
        objectId,
        minX,
        maxX,
        minY,
        maxY,
        z
      );
    }

    return indexedFindInBounds(player, objectId, minX, maxX, minY, maxY, z);
  }

  function findObjectOnRoute(player, from, to, objectId, margin = 1) {
    if (!player || !from || !to) {
      return null;
    }
    trackObjectId(objectId);

    const z = from.z ?? ownTile(player).z;
    const minX = Math.min(from.x, to.x) - margin;
    const maxX = Math.max(from.x, to.x) + margin;
    const minY = Math.min(from.y, to.y) - margin;
    const maxY = Math.max(from.y, to.y) + margin;

    const privateArea = mapLayer(player);
    if (privateArea) {
      return findNearestInPrivateArea(
        player,
        privateArea,
        objectId,
        minX,
        maxX,
        minY,
        maxY,
        z
      );
    }

    return indexedFindInBounds(player, objectId, minX, maxX, minY, maxY, z);
  }

  function regionIdsAroundPlayer(player, regionRadius = 1) {
    if (!player) {
      return [];
    }
    const loc = ownLocation(player);
    if (!loc) {
      return [];
    }
    const radius = Math.max(0, Math.floor(regionRadius));
    const minX = loc.getX() - radius * 64;
    const maxX = loc.getX() + radius * 64;
    const minY = loc.getY() - radius * 64;
    const maxY = loc.getY() + radius * 64;
    return regionIdsForBounds(RegionManager, minX, maxX, minY, maxY);
  }

  function findCandidatesByIds(player, objectIds, options = {}) {
    if (!player || !Array.isArray(objectIds) || objectIds.length === 0) {
      return [];
    }
    const loc = ownLocation(player);
    if (!loc) {
      return [];
    }

    const privateArea = options.privateArea ?? mapLayer(player);
    const targetZ = Number.isFinite(options.z) ? Math.floor(options.z) : loc.getZ();
    const regionRadius = Number.isFinite(options.regionRadius)
      ? Math.max(0, Math.floor(options.regionRadius))
      : 1;

    const uniqueIds = [...new Set(objectIds.filter((id) => Number.isFinite(id)))];
    if (uniqueIds.length === 0) {
      return [];
    }

    for (const objectId of uniqueIds) {
      trackObjectId(objectId);
    }
    const hasIndex = ensurePersistentIndex();

    if (privateArea) {
      const objects = privateArea.getObjects?.() ?? [];
      const regionX = loc.getX() >> 6;
      const regionY = loc.getY() >> 6;
      const result = [];
      for (const object of objects) {
        const objectId = object?.getId?.();
        if (!uniqueIds.includes(objectId)) {
          continue;
        }
        const objectLoc = object.getLocation?.();
        if (!objectLoc || objectLoc.getZ() !== targetZ) {
          continue;
        }
        const objectRegionX = objectLoc.getX() >> 6;
        const objectRegionY = objectLoc.getY() >> 6;
        if (
          Math.abs(objectRegionX - regionX) > regionRadius ||
          Math.abs(objectRegionY - regionY) > regionRadius
        ) {
          continue;
        }
        result.push(object);
      }
      return result;
    }

    const regionIds = regionIdsAroundPlayer(player, regionRadius);
    ensureRegionsLoaded(regionIds);
    const candidates = [];
    const privateAreaRef = mapLayer(player);

    if (!hasIndex) {
      return [];
    }

    for (const regionId of regionIds) {
      const byId = objectsByRegion.get(regionId);
      if (!byId) {
        continue;
      }
      const { absX, absY } = regionBounds(regionId);
      for (const objectId of uniqueIds) {
        const objects = byId.get(objectId);
        if (!objects || objects.length === 0) {
          continue;
        }
        for (const entry of objects) {
          if (entry.z !== targetZ) {
            continue;
          }
          const object = resolveWorldObjectAt(
            objectId,
            absX + entry.lx,
            absY + entry.ly,
            entry.z,
            privateAreaRef
          );
          if (!object) {
            continue;
          }
          candidates.push(object);
        }
      }
    }

    return candidates;
  }

  /**
   * Nearest indexed tile of any of `objectIds` within `regionRadius` regions, else
   * anywhere in the index (`options.anywhere === false` keeps to the radius), straight
   * from the index: no region is loaded. Near first, so an object in the far corner of
   * the radius box wins over a closer one just outside it. A walk target for when
   * nothing is in live range; `accept(id, x, y, z)` filters.
   */
  function findNearestIndexedLocation(player, objectIds, options = {}) {
    const loc = ownLocation(player);
    if (!loc || mapLayer(player) || !Array.isArray(objectIds) || objectIds.length === 0) {
      return null;
    }
    trackObjectIds(objectIds);
    if (!ensurePersistentIndex()) {
      return null;
    }
    const radius = Math.max(0, Math.floor(options.regionRadius ?? 8));
    const z = loc.getZ();
    const regionX = loc.getX() >> 6;
    const regionY = loc.getY() >> 6;
    // The regions round the player first (cheap); with none there, every indexed region, so a far object is still found (from
    // Lumbridge, the Gnome Stronghold course's log balance is 12 regions away). `options.anywhere === false` keeps to the radius.
    const near = [];
    for (let rx = regionX - radius; rx <= regionX + radius; rx += 1) {
      for (let ry = regionY - radius; ry <= regionY + radius; ry += 1) near.push((rx << 8) + ry);
    }
    return nearestIn(near, objectIds, loc, z, options)
      ?? (options.anywhere === false ? null : nearestIn(objectsByRegion.keys(), objectIds, loc, z, options));
  }

  /** The nearest entry of these ids on floor `z` in these regions that `options.accept` allows: `{ x, y, z }` or null. */
  function nearestIn(regionIds, objectIds, loc, z, options) {
    let best = null;
    let bestDistSq = Infinity;
    for (const regionId of regionIds) {
      const byId = objectsByRegion.get(regionId);
      if (!byId) {
        continue;
      }
      const rx = regionId >> 8;
      const ry = regionId & 0xff;
      for (const objectId of objectIds) {
        for (const entry of byId.get(objectId) ?? []) {
          const x = rx * 64 + entry.lx;
          const y = ry * 64 + entry.ly;
          const distSq = (x - loc.getX()) ** 2 + (y - loc.getY()) ** 2;
          if (entry.z !== z || distSq >= bestDistSq || options.accept?.(objectId, x, y, z) === false) {
            continue;
          }
          best = { x, y, z };
          bestDistSq = distSq;
        }
      }
    }
    return best;
  }

  /** Every indexed tile of any of these object ids, whole world: `{ id, x, y, z }` each (empty until the index is ready). */
  // Keep the index authoritative: a region loaded after startup (lazy region, region
  // pack, edited map) replaces its entries, so searches never read stale coordinates.
  if (typeof api?.onRegionLoaded === "function") {
    api.onRegionLoaded((event) => {
      const regionId = Number(event?.regionId);
      if (!Number.isFinite(regionId)) {
        return;
      }
      indexLoadedRegion(Math.floor(regionId));
    });
  }

  return {
    regionIdForTile: RegionManager.regionIdForTile,
    findNearestObject,
    findObjectOnRoute,
    findCandidatesByIds,
    findNearestIndexedLocation,
    trackObjectId,
    trackObjectIds,
    initializePersistentIndex,
    readNow,
    schedulePersistentIndexInitialization,
  };
}

// The SDK's own index, shared by everything that searches the world's objects (bot scripts through
// sdk.admin, the bots plugin, the MCP).
let shared = null;

/**
 * Starts the shared index with the PlayerSdk plugin's API: it tracks the object catalog's trees,
 * rocks, ranges and furnaces, the bank booths and the Wilderness ditch, and loads its dump (or
 * scans once regions are up).
 */
function startObjectIndex(api) {
  if (shared) return shared;
  const { listCatalogObjectIds } = require("./DataServer.PlayerSdk").DataServer;
  const { BANK_BOOTH_IDS } = require("../client/navigation/BankBooths.PlayerSdk");
  shared = createObjectIndex(api, {
    objectIds: [api.core.ObjectIdentifiers.WILDERNESS_DITCH, ...listCatalogObjectIds(), ...BANK_BOOTH_IDS],
  });
  // A valid dump loads here, before regions load; a missing/stale one is scanned and
  // rewritten once core startup has initialized regions.
  shared.initializePersistentIndex();
  shared.schedulePersistentIndexInitialization(0);
  require("./MapIcons.PlayerSdk").startMapIcons(api);
  return shared;
}

/**
 * Reads the map for every search of the world's objects now, so the first one does not hold up the game: about two seconds for
 * this index and the sites by name (MapIcons). For the server's start, once its regions are there. What cannot be read now is
 * tried again by the first search.
 */
function readWorldMap() {
  try {
    if (shared?.readNow()) require("./MapIcons.PlayerSdk").readMapIcons();
  } catch (error) {
    console.error("[PlayerSdk] could not read the world's map at the start", error);
  }
}

/** The shared object index (null until the PlayerSdk plugin has started it). */
function objectIndex() {
  return shared;
}

/** Tests: use this index as the shared one (null clears it). */
function setObjectIndex(index) {
  shared = index ?? null;
}

module.exports = {
  DEFAULT_SEED_PATH,
  DEFAULT_CACHE_PATH,
  createObjectIndex,
  startObjectIndex,
  readWorldMap,
  objectIndex,
  setObjectIndex,
};
