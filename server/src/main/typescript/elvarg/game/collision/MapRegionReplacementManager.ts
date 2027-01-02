import * as fs from "fs";
import * as path from "path";
import * as zlib from "zlib";
import { CacheMaps } from "../cache/CacheMaps";
import { Buffer as CollisionBuffer } from "./Buffer";
import { encodeCachedRegionReplacement, regionReplacementPacket, MAX_REGION_REPLACEMENT_PAYLOAD, type RegionReplacementPacket } from "../../net/protocol/ClientProtocol";

export type ReplaceMapRegionSource = string | [string, string];

type MapBytes = { terrain: Uint8Array; objects: Uint8Array };
type PatchLayer = (base: MapBytes, claimed: Set<string>) => MapBytes;
export type MapPatchRow = { region: number } & (MapBytes | { apply: PatchLayer });

type RegionReplacement = {
  layers?: Map<string, PatchLayer>;
  regionId: number;
  source: string;
  terrainData: Uint8Array;
  objectData: Uint8Array | null;
  /** Encoded once: dense regions deflate, and a scene-window change re-sends them. */
  packet: RegionReplacementPacket;
};

export type ReplaceMapRegionResult = {
  regionId: number;
  source: string;
  terrainBytes: number;
  objectBytes: number;
  objectCount: number;
};

export class MapRegionReplacementManager {
  // Region replacements are encoded into a short packet, so the payload has to leave
  // room inside the browser transport's 64 KiB frame. A region whose raw terrain and
  // objects do not fit is deflated (see encodeRegionReplacement), which is why the check
  // here is the encoded size rather than the raw size.
  public static readonly MAX_PACKET_PAYLOAD = MAX_REGION_REPLACEMENT_PAYLOAD;

  private static replacements: Map<number, RegionReplacement> = new Map();

  public static replaceMapRegion(
    regionId: number,
    source: ReplaceMapRegionSource
  ): ReplaceMapRegionResult {
    if (!Number.isInteger(regionId) || regionId < 0 || regionId > 0xffff) {
      throw new Error(`invalid regionId: ${regionId}`);
    }

    const loadedSource = this.loadSource(regionId, source);
    return this.register(regionId, loadedSource.terrainData, loadedSource.objectData, loadedSource.resolvedSource);
  }

  public static replaceMapRegionData(
    regionId: number,
    terrainData: Uint8Array,
    objectData: Uint8Array | null,
    source: string = "runtime"
  ): ReplaceMapRegionResult {
    if (!Number.isInteger(regionId) || regionId < 0 || regionId > 0xffff) {
      throw new Error(`invalid regionId: ${regionId}`);
    }
    return this.register(regionId, terrainData, objectData, source);
  }

  /** Encode every square before publishing any of them, including squares without a native map. */
  public static registerPatch(
    rows: readonly MapPatchRow[],
    source: string
  ): ReplaceMapRegionResult[] {
    const staged = new Map<number, RegionReplacement>();
    const results = rows.map(row => {
      const { region } = row;
      const current = this.replacements.get(region);
      if (!Number.isInteger(region) || region < 0 || region > 0xffff || staged.has(region) ||
          (current && (!current.layers || !("apply" in row) || current.layers.has(source)))) {
        throw new Error(`Invalid or occupied patch region ${region}`);
      }
      if ("apply" in row) {
        const layers = new Map(current?.layers);
        layers.set(source, row.apply);
        return this.compose(region, layers, staged);
      }
      if (!(row.terrain instanceof Uint8Array) || !row.terrain.length || !(row.objects instanceof Uint8Array))
        throw new Error(`Invalid patch region ${region}`);
      return this.register(region, row.terrain, row.objects, source, staged);
    });
    for (const [id, replacement] of staged) this.replacements.set(id, replacement);
    return results;
  }

  public static hasPatchLayers(region: number): boolean {
    return !!this.replacements.get(region)?.layers;
  }

  private static compose(region: number, layers: Map<string, PatchLayer>, target: Map<number, RegionReplacement>) {
    const native = CacheMaps.getRegion(region);
    if (!native?.terrainData || !native.objectData) throw new Error(`Missing base region ${region}`);
    let data: MapBytes = { terrain: native.terrainData, objects: native.objectData };
    const claimed = new Set<string>();
    for (const apply of layers.values()) data = apply(data, claimed);
    const result = this.register(region, data.terrain, data.objects, [...layers.keys()].join(", "), target);
    target.get(region)!.layers = layers;
    return result;
  }

  /** The last owner uses the ordinary native-map restore path. */
  public static removeSharedPatch(region: number, source: string): RegionReplacementPacket | null {
    const layers = new Map(this.replacements.get(region)?.layers);
    if (layers.size < 2 || !layers.delete(source)) return null;
    this.compose(region, layers, this.replacements);
    return this.replacements.get(region)!.packet;
  }

  private static register(
    regionId: number,
    terrainData: Uint8Array,
    objectData: Uint8Array | null,
    source: string,
    target = this.replacements
  ): ReplaceMapRegionResult {
    // Encode once here so a region that could never be streamed (not even deflated) is
    // rejected at load time instead of failing while a player's scene goes out.
    const packet = regionReplacementPacket(regionId, true, terrainData, objectData);
    const objectCount = this.countObjectPlacements(objectData);

    target.set(regionId, {
      regionId,
      source,
      terrainData: Uint8Array.from(terrainData),
      objectData: objectData ? Uint8Array.from(objectData) : null,
      packet,
    });

    return {
      regionId,
      source,
      terrainBytes: terrainData.length,
      objectBytes: objectData?.length ?? 0,
      objectCount,
    };
  }

  /** Terrain-only replacement: clients keep the cache's objects for the region. */
  public static replaceMapRegionTerrain(
    regionId: number,
    terrainData: Uint8Array,
    source: string = "runtime"
  ): ReplaceMapRegionResult {
    if (!Number.isInteger(regionId) || regionId < 0 || regionId > 0xffff) {
      throw new Error(`invalid regionId: ${regionId}`);
    }
    return this.register(regionId, terrainData, null, source);
  }

  public static getReplacementMapData(
    regionId: number
  ): { terrainData: Uint8Array; objectData: Uint8Array | null } | null {
    const replacement = this.replacements.get(regionId);
    if (!replacement) {
      return null;
    }
    return {
      terrainData: replacement.terrainData,
      objectData: replacement.objectData,
    };
  }

  /** Who installed a region's replacement (a .pack path, "agent-mcp", a plugin name). */
  public static getSource(regionId: number): string | null {
    return this.replacements.get(regionId)?.source ?? null;
  }

  /** Keep the patch layers as well as the encoded bytes if a saved map fails to load. */
  public static rollbackPoint(region: number): () => void {
    const previous = this.replacements.get(region);
    return () => {
      if (previous) this.replacements.set(region, previous);
      else this.replacements.delete(region);
    };
  }

  /** Forget a runtime replacement; the caller reloads clipping and re-streams the native map. */
  public static removeMapRegion(regionId: number): boolean {
    return this.replacements.delete(regionId);
  }

  /**
   * Clients keep a streamed replacement for the session, so restoring a region sends
   * them its native cache map the same way (there is no separate "forget" packet).
   * Null when the cache has no native map for the region.
   */
  public static nativeRegionPacket(regionId: number): RegionReplacementPacket | null {
    const native = CacheMaps.getRegion(regionId);
    return native ? regionReplacementPacket(regionId, true, native.terrainData, native.objectData ?? null) : null;
  }

  public static sendRegionPacketToPlayer(player: any, packet: RegionReplacementPacket): boolean {
    const session = player?.getSession?.();
    if (!session || typeof session.sendClientPacket !== "function") return false;
    return session.sendClientPacket(encodeCachedRegionReplacement(packet, true));
  }

  public static getRegionIds(): number[] {
    return Array.from(this.replacements.keys()).sort((a, b) => a - b);
  }

  /**
   * The .pack the map editor exports and the server loads from data/regions:
   * header (28 bytes) + object archive + terrain archive.
   *
   * `objectDataOverride` lets a caller build a pack for a region whose live
   * replacement is terrain-only - the pack still has to carry the region's objects,
   * because a .pack is a complete region, not a patch. Pass the objects that belong
   * there (the cache's, or the ones a previously loaded pack carried).
   */
  public static getRegionPack(regionId: number, objectDataOverride?: Uint8Array): Buffer | null {
    const replacement = this.replacements.get(regionId);
    const files = CacheMaps.getArchiveIds(regionId);
    if (!replacement || (!files && !replacement.objectData)) return null;
    const objects = objectDataOverride ?? replacement.objectData;
    if (!objects) return null;
    const objectData = Buffer.from(objects);
    const terrainData = Buffer.from(replacement.terrainData);
    const pack = Buffer.alloc(28 + objectData.length + terrainData.length);
    pack.writeInt32BE(1, 0);
    pack.writeInt32BE(files?.objectFile ?? -1, 4);
    pack.writeInt32BE(files?.terrainFile ?? -1, 8);
    pack.writeInt32BE(regionId >> 8, 12);
    pack.writeInt32BE(regionId & 0xff, 16);
    pack.writeInt32BE(objectData.length, 20);
    objectData.copy(pack, 24);
    pack.writeInt32BE(terrainData.length, 24 + objectData.length);
    terrainData.copy(pack, 28 + objectData.length);
    return pack;
  }

  public static sendAllReplacementsToPlayer(player: any): number {
    let sent = 0;
    const ordered = Array.from(this.replacements.values()).sort(
      (a, b) => a.regionId - b.regionId
    );
    for (const replacement of ordered) {
      if (this.sendPayloadToPlayer(player, replacement, true)) {
        sent++;
      }
    }
    return sent;
  }

  /** The replaced regions within `chunkRadius` of the tile, in id order. */
  public static visibleReplacementIds(tileX: number, tileY: number, chunkRadius: number = 6): number[] {
    return [...this.computeVisibleRegionIds(tileX, tileY, chunkRadius)]
      .filter((regionId) => this.replacements.has(regionId))
      .sort((a, b) => a - b);
  }

  public static sendVisibleReplacementsToPlayer(
    player: any,
    tileX: number,
    tileY: number,
    chunkRadius: number = 6,
    excludeRegionIds: readonly number[] = [],
    allowReload: boolean = true
  ): number {
    if (!Number.isInteger(tileX) || !Number.isInteger(tileY)) {
      return 0;
    }
    const excluded = new Set<number>(excludeRegionIds);
    let sent = 0;
    for (const regionId of this.visibleReplacementIds(tileX, tileY, chunkRadius)) {
      if (excluded.has(regionId)) {
        continue;
      }
      if (this.sendReplacementToPlayer(player, regionId, allowReload)) {
        sent++;
      }
    }
    return sent;
  }

  public static sendNonVisibleReplacementsToPlayer(
    player: any,
    tileX: number,
    tileY: number,
    chunkRadius: number = 6
  ): number {
    if (!Number.isInteger(tileX) || !Number.isInteger(tileY)) {
      return this.sendAllReplacementsToPlayer(player);
    }
    const visibleRegionIds = this.computeVisibleRegionIds(tileX, tileY, chunkRadius);
    let sent = 0;
    const ordered = Array.from(this.replacements.values()).sort(
      (a, b) => a.regionId - b.regionId
    );
    for (const replacement of ordered) {
      if (visibleRegionIds.has(replacement.regionId)) {
        continue;
      }
      if (this.sendPayloadToPlayer(player, replacement, true)) {
        sent++;
      }
    }
    return sent;
  }

  public static sendReplacementToPlayer(
    player: any,
    regionId: number,
    allowReload: boolean = true
  ): boolean {
    const replacement = this.replacements.get(regionId);
    if (!replacement) {
      return false;
    }
    return this.sendPayloadToPlayer(player, replacement, allowReload);
  }

  private static sendPayloadToPlayer(
    player: any,
    replacement: RegionReplacement,
    allowReload: boolean
  ): boolean {
    const session = player?.getSession?.();
    if (!session || typeof session.sendClientPacket !== "function") {
      return false;
    }
    return session.sendClientPacket(
      encodeCachedRegionReplacement(replacement.packet, allowReload)
    );
  }

  private static computeVisibleRegionIds(
    tileX: number,
    tileY: number,
    chunkRadius: number
  ): Set<number> {
    const chunkX = tileX >> 3;
    const chunkY = tileY >> 3;
    const minRegionX = (chunkX - chunkRadius) >> 3;
    const maxRegionX = (chunkX + chunkRadius) >> 3;
    const minRegionY = (chunkY - chunkRadius) >> 3;
    const maxRegionY = (chunkY + chunkRadius) >> 3;
    const ids = new Set<number>();

    for (let regionX = minRegionX; regionX <= maxRegionX; regionX++) {
      if (regionX < 0 || regionX > 0xff) {
        continue;
      }
      for (let regionY = minRegionY; regionY <= maxRegionY; regionY++) {
        if (regionY < 0 || regionY > 0xff) {
          continue;
        }
        ids.add(((regionX & 0xff) << 8) | (regionY & 0xff));
      }
    }
    return ids;
  }

  private static countObjectPlacements(data: Uint8Array | null): number {
    if (!data || data.length === 0) {
      return 0;
    }

    const stream = new CollisionBuffer(data);
    let count = 0;

    while (stream.offset < stream.length()) {
      const objectIdDelta = stream.getUSmart();
      if (objectIdDelta === 0) {
        break;
      }

      let location = 0;
      while (stream.offset < stream.length()) {
        const locationDelta = stream.getUSmart();
        if (locationDelta === 0) {
          break;
        }
        location += locationDelta - 1;

        if (stream.offset >= stream.length()) {
          break;
        }
        stream.readUnsignedByte();
        count++;
      }
    }

    return count;
  }

  private static loadSource(
    regionId: number,
    source: ReplaceMapRegionSource
  ): { terrainData: Uint8Array; objectData: Uint8Array | null; resolvedSource: string } {
    if (Array.isArray(source)) {
      if (source.length !== 2) {
        throw new Error("array source must be [terrainPath, objectPath]");
      }
      const terrainPath = this.resolveSourcePath(source[0]);
      const objectPath = this.resolveSourcePath(source[1]);
      return {
        terrainData: this.readMapFile(terrainPath),
        objectData: this.readMapFile(objectPath),
        resolvedSource: `[${terrainPath}, ${objectPath}]`,
      };
    }

    if (typeof source !== "string" || source.trim().length === 0) {
      throw new Error("source must be a non-empty string or [terrainPath, objectPath]");
    }

    const sourcePath = this.resolveSourcePath(source);
    if (sourcePath.toLowerCase().endsWith(".pack")) {
      return this.readRegionPack(regionId, sourcePath);
    }

    throw new Error(
      `single-file source '${sourcePath}' is unsupported; use .pack or [terrainPath, objectPath]`
    );
  }

  public static readRegionPack(
    regionId: number,
    packPath: string
  ): { terrainData: Uint8Array; objectData: Uint8Array | null; resolvedSource: string } {
    const data = fs.readFileSync(packPath);
    if (data.length < 28) {
      throw new Error(`pack file too short: ${packPath}`);
    }

    if (data.readInt32BE(0) !== 1 || data.readInt32BE(12) !== (regionId >> 8) ||
        data.readInt32BE(16) !== (regionId & 0xff)) {
      throw new Error(`pack region does not match ${regionId}: ${packPath}`);
    }
    const files = CacheMaps.getArchiveIds(regionId);
    if (data.readInt32BE(4) !== (files?.objectFile ?? -1) ||
        data.readInt32BE(8) !== (files?.terrainFile ?? -1)) {
      throw new Error(`pack archive IDs do not match the active cache: ${packPath}`);
    }
    const firstLength = data.readInt32BE(20);
    if (firstLength <= 0) {
      throw new Error(`invalid first entry length in pack: ${packPath}`);
    }

    const firstDataStart = 24;
    const firstDataEnd = firstDataStart + firstLength;
    if (firstDataEnd + 4 > data.length) {
      throw new Error(`truncated first entry in pack: ${packPath}`);
    }

    const secondLength = data.readInt32BE(firstDataEnd);
    if (secondLength < 0) {
      throw new Error(`invalid second entry length in pack: ${packPath}`);
    }
    const secondDataStart = firstDataEnd + 4;
    const secondDataEnd = secondDataStart + secondLength;
    if (secondDataEnd > data.length) {
      throw new Error(`truncated second entry in pack: ${packPath}`);
    }

    return {
      objectData: this.decodeMapFileBytes(data.subarray(firstDataStart, firstDataEnd), `${packPath}#object`),
      terrainData: this.decodeMapFileBytes(data.subarray(secondDataStart, secondDataEnd), `${packPath}#terrain`),
      resolvedSource: packPath,
    };
  }

  private static resolveSourcePath(rawPath: string): string {
    const trimmed = String(rawPath ?? "").trim();
    if (!trimmed) {
      throw new Error("source path must not be empty");
    }
    if (path.isAbsolute(trimmed)) {
      return trimmed;
    }
    return path.resolve(process.cwd(), trimmed);
  }

  private static readMapFile(filePath: string): Uint8Array {
    const data = fs.readFileSync(filePath);
    return this.decodeMapFileBytes(data, filePath);
  }

  private static decodeMapFileBytes(
    data: Uint8Array,
    sourceLabel: string
  ): Uint8Array {
    if (!data || data.length === 0) {
      throw new Error(`empty map data: ${sourceLabel}`);
    }

    const raw = Buffer.from(data);
    if (raw.length >= 2 && raw[0] === 0x1f && raw[1] === 0x8b) {
      try {
        return zlib.gunzipSync(raw);
      } catch (err) {
        throw new Error(
          `failed to gunzip '${sourceLabel}': ${(err as Error)?.message ?? String(err)}`
        );
      }
    }
    return raw;
  }

}
