const fs = require("fs");
const { effectiveFile, isWorldFile, commitWorldFiles, readLayers } = require("../../world/MapEditFiles");
const path = require("path");
const geometry = require("./EditGeometry.AgentMcp");
const { nativeTerrainHeight } = require("../../world/TerrainHeight");

// Ground-tile tools for the agent MCP server: inspect and repaint terrain overlays and
// underlays, raise/lower/flatten height, and clear tiles back to base. Changes apply per
// region through the server's region replacement manager, so online players see them when
// their scene rebuilds (walk, teleport, relog; Refresh map in the ?edit editor), and they
// persist as a map layer with region packs, as in the visual editor. The live server
// keeps its existing clipping until the saved region is reloaded.
const MAP_SIZE = 64;
const PLANE_COUNT = 4;
const MAX_RECT_TILES = 4096;

module.exports = function registerEditTerrainTools(ctx) {
  const { core, tool, z } = ctx;
  const { CacheMaps, CachePipeline, MapRegionReplacementManager } = core;

  // The client picks wide (2-byte) terrain values on oldschool caches rev 209+.
  const wideTerrain = () => (CachePipeline.getActive()?.revision ?? 0) >= 209;

  // Overridable for tests.
  const regionsDir = () =>
    process.env.AGENT_MCP_REGIONS_DIR ?? path.resolve(process.cwd(), "data/regions");

  const baseBytes = (regionId) => {
    const replacement = MapRegionReplacementManager.getReplacementMapData(regionId);
    if (replacement) return replacement;
    const region = CacheMaps.getRegion(regionId);
    if (!region || !region.terrainData) throw new Error(`Region ${regionId} is not in the cache`);
    return { terrainData: region.terrainData, objectData: region.objectData ?? null };
  };

  // Port of client/game/plugins/editmode/RegionPack.ts patchTerrain: splices overlay,
  // height, flag and underlay values into encoded region terrain bytes. Edits are
  // EditModeEdit-shaped: {kind, tileX, tileY, plane, locId, shape, rotation}.
  function patchTerrain(data, edits, mapX, mapY, wide) {
    const overlays = new Map();
    const heights = new Map();
    const flags = new Map();
    const underlays = new Map();
    for (const edit of edits) {
      if ((edit.tileX >> 6) !== mapX || (edit.tileY >> 6) !== mapY) continue;
      const x = edit.tileX & 0x3f;
      const y = edit.tileY & 0x3f;
      if (edit.kind === "clear") {
        for (let plane = 0; plane < PLANE_COUNT; plane++) {
          overlays.set(`${plane}:${x}:${y}`, edit);
        }
      } else if (edit.kind === "terrain") {
        overlays.set(`${edit.plane}:${x}:${y}`, edit);
      } else if (edit.kind === "height") {
        heights.set(`${edit.plane}:${x}:${y}`, edit.locId);
      } else if (edit.kind === "underlay") {
        underlays.set(`${edit.plane}:${x}:${y}`, edit.locId);
      } else if (edit.kind === "flag") {
        flags.set(`${edit.plane}:${x}:${y}`, edit.locId);
      }
    }
    if (overlays.size === 0 && heights.size === 0 && flags.size === 0 && underlays.size === 0) {
      return data.slice();
    }

    const width = wide ? 2 : 1;
    const output = [];
    let offset = 0;
    const readValue = () => {
      if (offset + width > data.length) throw new Error("Truncated region terrain data");
      const value = wide ? (data[offset] << 8) | data[offset + 1] : data[offset];
      offset += width;
      return value;
    };
    const writeTerrainValue = (value) => {
      if (wide) output.push((value >> 8) & 0xff, value & 0xff);
      else output.push(value & 0xff);
    };

    for (let plane = 0; plane < PLANE_COUNT; plane++) {
      for (let x = 0; x < MAP_SIZE; x++) {
        for (let y = 0; y < MAP_SIZE; y++) {
          const overlay = overlays.get(`${plane}:${x}:${y}`);
          const height = heights.get(`${plane}:${x}:${y}`);
          const underlay = underlays.get(`${plane}:${x}:${y}`);
          const flag = flags.get(`${plane}:${x}:${y}`);
          const tileParts = [];
          let terminator;
          const tileStart = offset;
          while (true) {
            const partStart = offset;
            const opcode = readValue();
            if (opcode === 0) {
              terminator = data.subarray(partStart, offset);
              break;
            }
            if (opcode === 1) {
              if (offset >= data.length) throw new Error("Truncated region terrain data");
              offset++;
              terminator = data.subarray(partStart, offset);
              break;
            }
            if (opcode <= 49) readValue();
            if ((!overlay || opcode > 49) && (flag === undefined || opcode < 50 || opcode > 81)
              && (underlay === undefined || opcode <= 81)) {
              tileParts.push(data.subarray(partStart, offset));
            }
          }
          if (!overlay && height === undefined && flag === undefined && underlay === undefined) {
            output.push(...data.subarray(tileStart, offset));
            continue;
          }
          for (const part of tileParts) output.push(...part);
          if (overlay?.kind === "terrain" && overlay.locId > 0) {
            writeTerrainValue(2 + overlay.shape * 4 + (overlay.rotation & 3));
            writeTerrainValue(overlay.locId);
          }
          if (underlay !== undefined && underlay > 0) writeTerrainValue(81 + underlay);
          if (flag !== undefined && flag > 0) writeTerrainValue(49 + flag);
          if (height === undefined) {
            output.push(...terminator);
          } else {
            writeTerrainValue(1);
            output.push(height & 0xff);
          }
        }
      }
    }
    output.push(...data.subarray(offset));
    return Uint8Array.from(output);
  }

  // Restores a set of tiles ("plane:x:y" keys) to bytes from another encoding of the
  // same region (e.g. the cache originals), keeping every other tile as-is.
  function restoreTiles(current, original, tiles, wide) {
    const width = wide ? 2 : 1;
    const output = [];
    const cursors = [0, 0];
    const sources = [current, original];
    const skipTile = (which) => {
      const data = sources[which];
      let offset = cursors[which];
      const start = offset;
      const readValue = () => {
        if (offset + width > data.length) throw new Error("Truncated region terrain data");
        const value = wide ? (data[offset] << 8) | data[offset + 1] : data[offset];
        offset += width;
        return value;
      };
      while (true) {
        const opcode = readValue();
        if (opcode === 0) break;
        if (opcode === 1) {
          if (offset >= data.length) throw new Error("Truncated region terrain data");
          offset++;
          break;
        }
        if (opcode <= 49) readValue();
      }
      cursors[which] = offset;
      return data.subarray(start, offset);
    };
    for (let plane = 0; plane < PLANE_COUNT; plane++) {
      for (let x = 0; x < MAP_SIZE; x++) {
        for (let y = 0; y < MAP_SIZE; y++) {
          const fromOriginal = tiles.has(`${plane}:${x}:${y}`);
          const tile = skipTile(fromOriginal ? 1 : 0);
          skipTile(fromOriginal ? 0 : 1);
          output.push(...tile);
        }
      }
    }
    output.push(...current.subarray(cursors[0]));
    return Uint8Array.from(output);
  }

  // Reads one tile's values back out of encoded region terrain bytes.
  function decodeTile(data, plane, x, y, wide) {
    const width = wide ? 2 : 1;
    let offset = 0;
    const readValue = () => {
      if (offset + width > data.length) throw new Error("Truncated region terrain data");
      const value = wide ? (data[offset] << 8) | data[offset + 1] : data[offset];
      offset += width;
      return value;
    };
    const result = { overlay: null, underlay: null, height: null, flag: null };
    for (let p = 0; p < PLANE_COUNT; p++) {
      for (let tx = 0; tx < MAP_SIZE; tx++) {
        for (let ty = 0; ty < MAP_SIZE; ty++) {
          const wanted = p === plane && tx === x && ty === y;
          while (true) {
            const opcode = readValue();
            if (opcode === 0) break;
            if (opcode === 1) {
              if (offset >= data.length) throw new Error("Truncated region terrain data");
              const height = data[offset++];
              if (wanted) result.height = height;
              break;
            }
            if (opcode <= 49) {
              const overlayId = readValue();
              if (wanted) {
                result.overlay = {
                  id: overlayId, shape: (opcode - 2) >> 2, rotation: (opcode - 2) & 3,
                };
              }
            } else if (opcode <= 81) {
              if (wanted) result.flag = opcode - 49;
            } else if (wanted) {
              result.underlay = opcode - 81;
            }
          }
          if (wanted) return result;
        }
      }
    }
    return result;
  }

  const rectSchema = {
    x1: z.number().int().describe("Rectangle corner x"),
    y1: z.number().int().describe("Rectangle corner y"),
    x2: z.number().int().describe("Opposite corner x"),
    y2: z.number().int().describe("Opposite corner y"),
    z: z.number().int().min(0).max(3).default(0).describe("Plane, 0 is ground level"),
  };

  const normalizeRect = ({ x1, y1, x2, y2, z = 0 }) => {
    for (const [name, value] of [["x1", x1], ["x2", x2], ["y1", y1], ["y2", y2]]) {
      if (!Number.isInteger(value) || value < 0 || value > 16383) {
        throw new Error(`Tile ${name}=${value} is outside the world (0-16383)`);
      }
    }
    if (!Number.isInteger(z) || z < 0 || z >= PLANE_COUNT) throw new Error("Plane z must be between 0 and 3");
    const minX = Math.min(x1, x2);
    const maxX = Math.max(x1, x2);
    const minY = Math.min(y1, y2);
    const maxY = Math.max(y1, y2);
    const tiles = (maxX - minX + 1) * (maxY - minY + 1);
    if (tiles > MAX_RECT_TILES) {
      throw new Error(`Rectangle covers ${tiles} tiles; split it under ${MAX_RECT_TILES}`);
    }
    return { minX, maxX, minY, maxY, z };
  };

  const regionIdFor = (x, y) => ((x >> 6) << 8) | (y >> 6);

  const toU8 = (data) => (data instanceof Uint8Array ? data : Uint8Array.from(data));

  const sameBytes = (a, b) => a != null && b != null && a.length === b.length && a.every((value, index) => value === b[index]);
  const dryRunSchema = z.boolean().default(false).describe("Inspect candidate terrain sizes without saving or changing the live world");

  const persistedPaths = (regionId) => {
    const dir = regionsDir();
    return [path.join(dir, `${regionId}.pack`), path.join(dir, `${regionId}.terrain.dat`)];
  };

  // A browser save only becomes live after the pack is loaded or the server restarts.
  // Patching the older live bytes would silently overwrite that save.
  const assertSavedBase = (regionId, base, cache, layers) => {
    if (!layers) return;
    const [packPath, terrainPath] = persistedPaths(regionId);
    const packFile = effectiveFile(packPath, layers);
    const terrainFile = effectiveFile(terrainPath, layers);
    const instructions = `Region ${regionId} has a newer saved edit. Load it with reload_saved_region or restart before editing it.`;
    if (packFile && fs.existsSync(packFile)) {
      const saved = MapRegionReplacementManager.readRegionPack(regionId, packFile);
      const liveObjects = base.objectData ?? cache?.objectData;
      if (!sameBytes(saved.terrainData, base.terrainData) || !liveObjects || !sameBytes(saved.objectData, liveObjects)) {
        throw new Error(instructions);
      }
    } else if (terrainFile && fs.existsSync(terrainFile)) {
      if (!sameBytes(fs.readFileSync(terrainFile), base.terrainData)) throw new Error(instructions);
    } else if (packFile === null || terrainFile === null) {
      if (!cache || !sameBytes(cache.terrainData, base.terrainData) ||
          (base.objectData && (!cache.objectData || !sameBytes(base.objectData, cache.objectData)))) {
        throw new Error(`Region ${regionId} has a saved removal. Restart before editing it.`);
      }
    }
  };

  const persistLoose = (files) => {
    const originals = new Map([...files.keys()].map((file) =>
      [file, fs.existsSync(file) ? fs.readFileSync(file) : null]));
    const write = (file, bytes) => {
      if (bytes) fs.writeFileSync(file, bytes);
      else fs.rmSync(file, { force: true });
    };
    const changed = [];
    try {
      for (const [file, bytes] of files) {
        changed.push(file);
        write(file, bytes);
      }
    } catch (error) {
      for (const file of changed.reverse()) write(file, originals.get(file));
      throw error;
    }
  };

  const commitRegions = (prepared, change, dryRun, latest) => {
    const results = prepared.map(({ regionId, terrain, tiles }) => ({
      regionId, mapX: regionId >> 8, mapY: regionId & 0xff, tiles, terrainBytes: terrain.length,
    }));
    if (dryRun) return { change, dryRun: true, regions: results };
    if (!prepared.length) return { change, regions: [] };
    const files = new Map();
    const installed = [];
    const manager = MapRegionReplacementManager;
    let directory;
    try {
      for (const [index, region] of prepared.entries()) {
        const { regionId, terrain, base, cache } = region;
        const prior = manager.getReplacementMapData(regionId);
        const priorSource = manager.getSource?.(regionId);
        const cacheObjects = cache?.objectData;
        const objects = base.objectData ?? cacheObjects ?? null;
        const objectsAreCache = !objects || (cacheObjects && sameBytes(objects, cacheObjects));
        let result;
        let streamed = "pack";
        try {
          result = manager.replaceMapRegionData(regionId, terrain, objects, "agent-mcp");
        } catch (error) {
          // Falling back to cache objects is only valid when they already match the pack.
          if (!objects || !objectsAreCache || !/too large/i.test(String(error?.message ?? error))) {
            throw new Error(`Region ${regionId}: ${error?.message ?? error}`);
          }
          result = manager.replaceMapRegionData(regionId, terrain, null, "agent-mcp");
          streamed = "terrain";
        }
        installed.push({ regionId, prior, priorSource });

        const matchesCache = Boolean(objectsAreCache && cache && sameBytes(terrain, cache.terrainData));
        const pack = matchesCache ? null : manager.getRegionPack(regionId, objects ?? undefined);
        const [packPath, terrainPath] = persistedPaths(regionId);
        files.set(packPath, pack);
        files.set(terrainPath, pack || matchesCache ? null : Buffer.from(terrain));
        Object.assign(results[index], result, {
          persisted: !matchesCache, ...(matchesCache ? { matchesCache } : {}), streamed,
        });
      }
      if (latest !== undefined) {
        directory = path.join(commitWorldFiles(files, latest), "regions");
      } else {
        fs.mkdirSync(regionsDir(), { recursive: true });
        persistLoose(files);
        directory = regionsDir();
      }
    } catch (error) {
      for (const { regionId, prior, priorSource } of installed.reverse()) {
        if (prior) manager.replaceMapRegionData(regionId, prior.terrainData, prior.objectData, priorSource);
        else manager.removeMapRegion(regionId);
      }
      throw error;
    }
    for (const result of results) {
      const [packPath, terrainPath] = persistedPaths(result.regionId);
      result.packFile = files.get(packPath) ? path.join(directory, path.basename(packPath)) : null;
      result.terrainFile = files.get(terrainPath) ? path.join(directory, path.basename(terrainPath)) : null;
    }
    return { change, regions: results, ...(latest !== undefined ? { layer: path.basename(path.dirname(directory)) } : {}) };
  };

  const savedState = () => isWorldFile(persistedPaths(0)[0]) ? readLayers() : null;
  const prepareRegion = (regionId, saved, transform, tiles) => {
    const base = baseBytes(regionId);
    const cache = CacheMaps.getRegion(regionId);
    assertSavedBase(regionId, base, cache, saved?.effective);
    return { regionId, base, cache, terrain: transform(base.terrainData, cache?.terrainData), tiles };
  };

  const applyEdits = (edits, label, dryRun = false) => {
    const wide = wideTerrain();
    const byRegion = new Map();
    for (const edit of edits) {
      const regionId = regionIdFor(edit.tileX, edit.tileY);
      if (!byRegion.has(regionId)) byRegion.set(regionId, []);
      byRegion.get(regionId).push(edit);
    }
    const saved = savedState();
    const prepared = Array.from(byRegion, ([regionId, regionEdits]) => prepareRegion(regionId, saved,
      (data) => patchTerrain(toU8(data), regionEdits, regionId >> 8, regionId & 0xff, wide), regionEdits.length));
    return commitRegions(prepared, label, dryRun, saved ? saved.latest ?? null : undefined);
  };

  tool(
    "describe_tile",
    "Read a ground tile's terrain: overlay (painted texture), underlay (ground texture), height (0-255) and flag, on one plane. Reports the live value, including agent or editor replacements.",
    {
      x: z.number().int().describe("World tile x"),
      y: z.number().int().describe("World tile y"),
      z: z.number().int().min(0).max(3).default(0),
    },
    ({ x, y, z = 0 }) => {
      if (!Number.isInteger(x) || x < 0 || x > 16383 || !Number.isInteger(y) || y < 0 || y > 16383) {
        throw new Error(`Tile ${x},${y} is outside the world (0-16383)`);
      }
      if (!Number.isInteger(z) || z < 0 || z >= PLANE_COUNT) throw new Error("Plane z must be between 0 and 3");
      const base = baseBytes(regionIdFor(x, y));
      const terrain = base.terrainData instanceof Uint8Array
        ? base.terrainData : Uint8Array.from(base.terrainData);
      return { x, y, z, ...decodeTile(terrain, z, x & 0x3f, y & 0x3f, wideTerrain()) };
    }
  );

  tool(
    "paint_ground",
    "Paint an overlay (paths, floors) and/or an underlay (grass, sand, rock). Use 0 to erase that layer on the selected plane or describe_tile to sample a texture ID. Changes do not affect collision. Players see them on scene rebuild.",
    {
      ...rectSchema,
      overlay: z.number().int().min(0).max(65535).optional().describe("Overlay texture ID. Omit to keep it or use 0 to erase it on z."),
      overlayShape: z.number().int().min(0).max(11).default(0),
      overlayRotation: z.number().int().min(0).max(3).default(0),
      underlay: z.number().int().min(0).max(65454).optional().describe("Underlay texture ID. Omit to keep it or use 0 to erase it."),
      clear: z.boolean().default(false).describe("Erase overlays on all planes before applying the new paint"),
      dryRun: dryRunSchema,
    },
    ({ overlay, overlayShape = 0, overlayRotation = 0, underlay, clear = false, dryRun = false, ...rect }) => {
      if (overlay === undefined && underlay === undefined && !clear) {
        throw new Error("Give overlay and/or underlay, or clear:true");
      }
      const maxValue = wideTerrain() ? 65535 : 255;
      for (const [name, value, max] of [
        ["overlay", overlay, maxValue], ["underlay", underlay, maxValue - 81],
        ["overlayShape", overlayShape, 11], ["overlayRotation", overlayRotation, 3],
      ]) {
        if (value !== undefined && (!Number.isInteger(value) || value < 0 || value > max)) {
          throw new Error(`${name} must be between 0 and ${max} for the active cache`);
        }
      }
      const { minX, maxX, minY, maxY, z } = normalizeRect(rect);
      const edits = [];
      for (let x = minX; x <= maxX; x++) {
        for (let y = minY; y <= maxY; y++) {
          if (clear) edits.push({ kind: "clear", tileX: x, tileY: y, plane: z });
          if (overlay !== undefined) {
            edits.push({
              kind: "terrain", tileX: x, tileY: y, plane: z,
              locId: overlay, shape: overlayShape, rotation: overlayRotation,
            });
          }
          if (underlay !== undefined) {
            edits.push({ kind: "underlay", tileX: x, tileY: y, plane: z, locId: underlay });
          }
        }
      }
      return applyEdits(edits, `paint ${edits.length} edits`, dryRun);
    }
  );

  tool(
    "set_height",
    "Set the encoded terrain height (0-255) over a rectangle. On upper planes the value is the gap from the previous plane. Pass allPlanes:true to set the same byte on all four planes. Players see the change on scene rebuild.",
    {
      ...rectSchema,
      height: z.number().int().min(0).max(255).describe("Height value"),
      allPlanes: z.boolean().default(false).describe("Apply to planes 0-3 (flatten)"),
      dryRun: dryRunSchema,
    },
    ({ height, allPlanes = false, dryRun = false, ...rect }) => {
      if (!Number.isInteger(height) || height < 0 || height > 255) {
        throw new Error(`Height ${height} is outside 0-255`);
      }
      const { minX, maxX, minY, maxY, z } = normalizeRect(rect);
      const planes = allPlanes ? [0, 1, 2, 3] : [z];
      const edits = [];
      for (const plane of planes) {
        for (let x = minX; x <= maxX; x++) {
          for (let y = minY; y <= maxY; y++) {
            edits.push({ kind: "height", tileX: x, tileY: y, plane, locId: height });
          }
        }
      }
      return applyEdits(edits, `height ${height} over ${edits.length} tiles`, dryRun);
    }
  );

  tool(
    "clear_terrain",
    "Restore a rectangle to the base map on every plane: painted overlays, heights, flags and underlays all go back to the cached originals. Other tiles in the touched regions keep their edits.",
    {
      x1: rectSchema.x1, y1: rectSchema.y1, x2: rectSchema.x2, y2: rectSchema.y2,
      dryRun: dryRunSchema,
    },
    ({ dryRun = false, ...rect }) => {
      const { minX, maxX, minY, maxY } = normalizeRect({ ...rect, z: 0 });
      const wide = wideTerrain();
      const byRegion = new Map();
      for (let x = minX; x <= maxX; x++) {
        for (let y = minY; y <= maxY; y++) {
          const regionId = regionIdFor(x, y);
          if (!byRegion.has(regionId)) byRegion.set(regionId, new Set());
          const tiles = byRegion.get(regionId);
          for (let plane = 0; plane < PLANE_COUNT; plane++) {
            tiles.add(`${plane}:${x & 0x3f}:${y & 0x3f}`);
          }
        }
      }
      const saved = savedState();
      const prepared = Array.from(byRegion, ([regionId, tiles]) => prepareRegion(regionId, saved,
        (data, cache) => {
          if (!cache) throw new Error(`Region ${regionId} is not in the cache`);
          return restoreTiles(toU8(data), toU8(cache), tiles, wide);
        }, tiles.size / PLANE_COUNT));
      const count = prepared.reduce((sum, region) => sum + region.tiles, 0);
      return commitRegions(prepared, `clear ${count} tiles on every plane`, dryRun, saved ? saved.latest ?? null : undefined);
    }
  );

  tool(
    "list_region_packs",
    "Regions with active agent/editor replacements (regionId, map tile range). These persist as data/regions/<regionId>.pack - the map editor's own format - and load on startup; matchesCache marks one cleared back to the cache, which has no file and is gone after a restart.",
    {},
    () => ({
      count: MapRegionReplacementManager.getRegionIds().length,
      regions: MapRegionReplacementManager.getRegionIds().map((regionId) => {
        const mapX = regionId >> 8;
        const mapY = regionId & 0xff;
        const replacement = MapRegionReplacementManager.getReplacementMapData(regionId);
        const cache = CacheMaps.getRegion(regionId)?.terrainData;
        const cacheObjects = CacheMaps.getRegion(regionId)?.objectData;
        // A replacement is back to the cache only when both halves match: its terrain
        // and its objects (a .pack carries the cache's objects, a live edit may too).
        const objectsAreCache = !replacement?.objectData || !cacheObjects
          || sameBytes(toU8(replacement.objectData), toU8(cacheObjects));
        const matchesCache = Boolean(replacement && objectsAreCache && cache
          && sameBytes(toU8(replacement.terrainData), toU8(cache)));
        return {
          regionId, mapX, mapY, x1: mapX * 64, y1: mapY * 64, x2: mapX * 64 + 63, y2: mapY * 64 + 63, matchesCache,
        };
      }),
    })
  );

  // Templates read and write terrain through these, so a pasted floor goes through the
  // same patching, budget check and persistence as paint_ground.
  const tileAt = (x, y, z) => decodeTile(
    toU8(baseBytes(regionIdFor(x, y)).terrainData), z, x & 0x3f, y & 0x3f, wideTerrain(),
  );
  tool("set_walkability", "Set the terrain blocking flag in a rectangle and preserve the other tile flags. Reload the saved pack to update live clipping.", {
    ...rectSchema,
    blocked: z.boolean(),
    dryRun: dryRunSchema,
  }, ({ blocked, dryRun = false, ...rect }) => {
    if (typeof blocked !== "boolean") throw new Error("Choose whether the tiles should be blocked");
    const { minX, maxX, minY, maxY, z } = normalizeRect(rect);
    const edits = [];
    for (let x = minX; x <= maxX; x++) {
      for (let y = minY; y <= maxY; y++) {
        const before = tileAt(x, y, z).flag ?? 0;
        const after = blocked ? before | 1 : before & ~1;
        if (after > 32) throw new Error(`Tile ${x},${y} cannot combine its existing flags with a walking block`);
        if (before !== after) edits.push({ kind: "flag", tileX: x, tileY: y, plane: z, locId: after });
      }
    }
    return applyEdits(edits, `updated walkability on ${edits.length} tiles`, dryRun);
  });
  /**
   * Height edits that level a building's footprint and blend its edge (levelPlan), read from
   * the live terrain on the placement plane. Callers apply them with their own edits, before placing.
   */
  const levelEdits = (x0, y0, x1, y1, options = {}) => {
    const { plane = 0, ...levelOptions } = options;
    const vertices = new Map();
    const regions = new Map();
    const wide = wideTerrain();
    const read = (x, y, z) => {
      if (x < 0 || x > 16383 || y < 0 || y > 16383) return;
      const key = `${x}:${y}:${z}`;
      if (vertices.has(key)) return vertices.get(key);
      const id = regionIdFor(x, y);
      if (!regions.has(id)) {
        const data = MapRegionReplacementManager.getReplacementMapData(id)?.terrainData ?? CacheMaps.getRegion(id)?.terrainData;
        regions.set(id, data && toU8(data));
      }
      const data = regions.get(id);
      if (!data) return;
      const tile = decodeTile(data, z, x & 63, y & 63, wide);
      vertices.set(key, tile);
      return tile;
    };
    const absolute = (x, y, z) => {
      if (z < 0) return 0;
      const tile = read(x, y, z);
      if (!tile) return;
      const gap = tile.height ?? (z === 0 ? nativeTerrainHeight(x, y) : 30);
      return (gap === 1 ? 0 : gap) + absolute(x, y, z - 1);
    };
    // Tiles on or next to an indoor floor (flag 4) belong to a building already standing:
    // its walls sit on those corners, so the blend leaves them be.
    const indoor = (x, y) => ((read(x, y, plane)?.flag ?? 0) & 4) !== 0;
    const keep = (x, y) => {
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) if (indoor(x + dx, y + dy)) return true;
      return false;
    };
    const plan = geometry.levelPlan((x, y) => absolute(x, y, plane), x0, y0, x1, y1, { keep, ...levelOptions });
    if (plan.unknown) throw new Error("The foundation reaches terrain that has no map square");
    const edits = [];
    for (const { x, y, height } of plan.tiles) {
      const gap = height - absolute(x, y, plane - 1);
      if (gap < 0 || gap > 255) {
        if (x >= x0 && x <= x1 + 1 && y >= y0 && y <= y1 + 1) {
          throw new Error("The ground below varies too much to level the footprint on this plane");
        }
        continue;
      }
      edits.push({ kind: "height", tileX: x, tileY: y, plane, locId: gap === 1 ? 0 : gap });
    }
    return { edits, level: plan.level, spread: plan.spread, moved: plan.moved, unknown: plan.unknown };
  };
  return { applyEdits, tileAt, levelEdits };
};
