import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import { pathToFileURL } from "node:url";
import { visualSequenceId, type VisualAssetBundle } from "../../../../../common/cache/VisualAssetBundle";
import type { CacheInfo } from "../../../../../rs/cache/CacheInfo";
import { BasType } from "../../../../../rs/config/bastype/BasType";
import { CacheIndexDat2 } from "../../../../../rs/cache/CacheIndex";
import { Container } from "../../../../../rs/cache/Container";
import { ReferenceTable } from "../../../../../rs/cache/ref/ReferenceTable";
import { ByteBuffer } from "../../../../../rs/io/ByteBuffer";
import { Archive } from "../../../../../rs/cache/Archive";
import { ModelData } from "../../../../../rs/model/ModelData";
import { crc32 } from "../../../../../rs/util/Crc32";
import { LocType } from "../../../../../rs/config/loctype/LocType";
import { NpcType } from "../../../../../rs/config/npctype/NpcType";
import { UnderlayFloorType } from "../../../../../rs/config/floortype/UnderlayFloorType";
import { OverlayFloorType } from "../../../../../rs/config/floortype/OverlayFloorType";
import { decodeHdosObject } from "./HdosObjectFormats";
import { visualModelId, TITLE_SCENERY_NAMESPACE, VISUAL_MODEL_NAMESPACE } from "../../../../../common/cache/VisualObject";
import { Dat2MapIndex } from "../../../../../rs/map/MapFileIndex";
import { decodeHdosMergedScenery } from "../../src/HdosMergedScenery";
import { decodeHdosNpc, decodeHdosNpcType, isHdosNpcMaterialReplacement } from "./HdosActorFormats";
import { importHdosKits } from "./HdosKitMappings";
import { decodeHdosItem } from "./HdosItemFormats";
import { VISUAL_ITEM_MODEL_FIELDS } from "../../../../../common/cache/VisualItem";
import { importHdosEnvironments } from "./HdosEnvironmentFormats";
import { importHdosSkyAssets } from "./HdosSkyAssets";
import { decodeHdosWater } from "./HdosWaterFormats";
import { importHdosUnderwater } from "./HdosUnderwaterFormats";
import { collectHdosFloorTextures, decodeHdosBase, decodeHdosFloor, decodeHdosFrame, decodeHdosSequence, decodeHdosTexture,
    parseCompactModelMapping, parseMapping } from "./HdosFormats";
import { importHdosUiThemes, type HistoricalUiCache } from "./HdosUiThemes";
import { readHdosDefaultUiTheme } from "./HdosUiCacheSprites";
import { mergeRuneLite2010Ui } from "./RuneLite2010Ui";
import type { HdpsUiAssets } from "../../src/HdpsUiThemeData";
import { parseHdpsLoginScenes, type HdpsLoginTrack } from "../../src/HdpsLoginCamera";
import type { HdpsLoginNpcAssets, HdpsLoginNpcPoseRow } from "../../src/HdpsLoginNpcPoses";
import { parseHdpsLoginNpcSpawns } from "../../src/HdpsLoginNpcSpawns";

const MAX_ARCHIVE_BYTES = 64 * 1024 * 1024;

/** Read-only sectors, bounded archive caching. Neither cache is copied into memory wholesale. */
class DiskCache {
    private readonly dat: number;
    private readonly indices = new Map<number, CachedIndex>();
    private readonly indexFiles = new Map<number, number>();
    readonly datPath: string;
    constructor(readonly directory: string) {
        this.datPath = path.join(directory, "main_file_cache.dat2");
        this.dat = fs.openSync(this.datPath, "r");
    }
    read(index: number, group: number): Int8Array {
        let file = this.indexFiles.get(index);
        if (file === undefined) {
            file = fs.openSync(path.join(this.directory, `main_file_cache.idx${index}`), "r");
            this.indexFiles.set(index, file);
        }
        const record = Buffer.alloc(6);
        if (fs.readSync(file, record, 0, 6, group * 6) !== 6) throw new Error("Missing archive record");
        const length = record.readUIntBE(0, 3);
        let sector = record.readUIntBE(3, 3);
        if (length < 5 || length > MAX_ARCHIVE_BYTES || sector === 0) throw new Error("Missing or oversized archive");
        const output = Buffer.allocUnsafe(length);
        const block = Buffer.allocUnsafe(520);
        let offset = 0;
        for (let chunk = 0; offset < length; chunk++) {
            const actual = fs.readSync(this.dat, block, 0, 520, sector * 520);
            const header = group > 65535 ? 10 : 8;
            const take = Math.min(520 - header, length - offset);
            if (actual < header + take || block.readUIntBE(0, header - 6) !== group ||
                block.readUInt16BE(header - 6) !== chunk || block[header - 1] !== index) throw new Error("Invalid cache sector chain");
            block.copy(output, offset, header, header + take);
            offset += take;
            sector = block.readUIntBE(header - 4, 3);
            if (offset < length && sector === 0) throw new Error("Truncated cache sector chain");
        }
        const packed = output.readUInt32BE(1);
        if (![0, 1, 2].includes(output[0]) || packed > MAX_ARCHIVE_BYTES || packed + (output[0] ? 9 : 5) > length ||
            (output[0] && output.readUInt32BE(5) > MAX_ARCHIVE_BYTES)) throw new Error("Invalid or oversized cache container");
        return new Int8Array(output.buffer, output.byteOffset, output.byteLength);
    }
    index(id: number): CachedIndex {
        let cached = this.indices.get(id);
        if (!cached) {
            const bytes = Container.decode(new ByteBuffer(this.read(255, id))).data;
            const index = new CachedIndex(id, ReferenceTable.decode(new ByteBuffer(bytes)), this);
            cached = index;
            this.indices.set(id, cached);
        }
        return cached;
    }
    close(): void {
        fs.closeSync(this.dat);
        for (const file of this.indexFiles.values()) fs.closeSync(file);
    }
}

class CachedIndex extends CacheIndexDat2 {
    private readonly archives = new Map<number, Archive>();
    override getArchive(id: number, keys?: number[]): Archive {
        const cached = this.archives.get(id);
        if (cached) { this.archives.delete(id); this.archives.set(id, cached); return cached; }
        const archive = super.getArchive(id, keys);
        this.archives.set(id, archive);
        if (this.archives.size > 8) this.archives.delete(this.archives.keys().next().value!);
        return archive;
    }
}

function requireBytes(index: CachedIndex, group: number, file = 0): Int8Array {
    const bytes = index.getFile(group, file)?.data;
    if (!bytes) throw new Error(`Missing source file ${index.id}/${group}/${file}`);
    return bytes;
}

function sourceDirectory(input: string): string {
    for (const suffix of ["", "bin/cache/staged/runescape", "hdos/bin/cache/staged/runescape"]) {
        const candidate = path.join(input, suffix);
        if (fs.existsSync(path.join(candidate, "main_file_cache.dat2"))) return candidate;
    }
    throw new Error("No staged HDOS cache found under --hdos");
}

function targetInfo(directory: string): CacheInfo {
    const info = JSON.parse(fs.readFileSync(path.join(directory, "info.json"), "utf8"));
    const revision = info.revision ?? info.builds?.[0]?.major;
    if (info.game !== "oldschool" || !Number.isInteger(revision)) throw new Error("Target must have OSRS info.json build metadata");
    return { ...info, revision, name: info.name ?? path.basename(directory) };
}

function digest(file: string): string {
    const hash = createHash("sha256"), block = Buffer.allocUnsafe(1024 * 1024);
    const descriptor = fs.openSync(file, "r");
    try {
        let read: number;
        while ((read = fs.readSync(descriptor, block, 0, block.length, null)) > 0) hash.update(block.subarray(0, read));
        return hash.digest("hex");
    } finally { fs.closeSync(descriptor); }
}

function failureCategory(error: unknown): string {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes("material shader")) return "native material shader";
    if (message.includes("UV scrolling")) return "native UV scrolling";
    if (message.includes("archive") || message.includes("source file")) return "missing source archive or file";
    if (message.includes("skeleton")) return "unsupported skeleton";
    if (message.includes("frame") || message.includes("SeqFrame")) return "unsupported frame";
    if (message.includes("sequence")) return "unsupported sequence";
    return "unsupported geometry or texture data";
}

type HistoricalUiDirectories = Partial<Record<HistoricalUiCache["id"], string>>;
type ImportBundle = VisualAssetBundle & HdpsLoginNpcAssets & HdpsUiAssets;
type ImportResult = { bundle: ImportBundle; report: Record<string, unknown> };

export async function importHdos(hdosRoot: string, targetDirectory: string, nativeCacheId?: string,
    desktopTracks: readonly HdpsLoginTrack[] = [], historicalUiDirectories: HistoricalUiDirectories = {},
    runeLiteDirectory?: string): Promise<ImportResult> {
    if (nativeCacheId && !/^[a-z][a-z0-9-]{0,63}$/.test(nativeCacheId)) throw new Error("Invalid native cache id");
    const source = new DiskCache(sourceDirectory(hdosRoot));
    let target: DiskCache | undefined;
    const skipped = new Map<string, number>();
    const examples = new Map<string, string>();
    const skip = (reason: string, error?: unknown) => {
        skipped.set(reason, (skipped.get(reason) ?? 0) + 1);
        if (error && !examples.has(reason)) examples.set(reason, error instanceof Error ? error.message : String(error));
    };
    try {
        target = new DiskCache(targetDirectory);
        const info = targetInfo(targetDirectory);
        const bundle: ImportBundle = {
            format: 1, target: { game: "oldschool", revision: info.revision, cacheName: info.name },
            source: { name: "Native local cache", sha256: digest(source.datPath) },
            models: [], modelAliases: [], objects: [], kits: [], npcs: [], items: [], sequences: [], frames: [], bases: [], textures: [], underlays: [], overlays: [],
        };
        const binary = source.index(10);
        const mapping = (name: string) => {
            const archive = binary.getArchiveId(name);
            if (archive < 0) throw new Error(`HDOS mapping table ${name} is absent`);
            const bytes = requireBytes(binary, archive);
            return parseMapping(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
        };
        const meshes = mapping("mesh"), animations = mapping("anim"), objects = mapping("obj"), kits = mapping("kit"), npcs = mapping("npc"), items = mapping("item");
        const compactArchive = binary.getArchiveId("cmodel");
        const worldMeshes = compactArchive < 0 ? [] : parseCompactModelMapping(requireBytes(binary, compactArchive)).filter(row => !row.native);
        const nativeModels = source.index(7), targetModels = target.index(7), configs = target.index(2);
        const nativeSequences = source.index(20), nativeFrames = source.index(0), nativeBases = source.index(1);
        const frames = new Map<number, VisualAssetBundle["frames"][number]>();
        const bases = new Map<number, VisualAssetBundle["bases"][number]>();
        const failures = new Map<number, string>();
        const loadFrame = (id: number) => {
            if (id === -1 || id === 65535 || frames.has(id)) return;
            if (failures.has(id)) throw new Error(failures.get(id));
            try {
                const bytes = requireBytes(nativeFrames, id >>> 16, id & 65535);
                if (bytes.length < 3) throw new Error("Truncated HD frame");
                const baseId = (bytes[0] & 255) * 256 + (bytes[1] & 255);
                let base = bases.get(baseId);
                if (!base) { base = decodeHdosBase(baseId, requireBytes(nativeBases, baseId)); bases.set(baseId, base); }
                frames.set(id, decodeHdosFrame(id, bytes, base));
            } catch (error) {
                failures.set(id, error instanceof Error ? error.message : String(error));
                throw error;
            }
        };
        const importSequence = (id: number, nativeId: number) => {
            const sequence = decodeHdosSequence(id, requireBytes(nativeSequences, nativeId >>> 7, nativeId & 127));
            for (const frame of [...sequence.frameIds, ...sequence.chatFrameIds ?? []]) loadFrame(frame);
            bundle.sequences.push(sequence);
        };
        const nativeSequenceIds = new Map<number, number | undefined>();
        const importNativeVisualSequence = (nativeId: number): number | undefined => {
            if (nativeId < 0 || nativeId === 65535) return;
            if (nativeSequenceIds.has(nativeId)) return nativeSequenceIds.get(nativeId);
            try {
                const id = visualSequenceId(nativeId);
                importSequence(id, nativeId);
                nativeSequenceIds.set(nativeId, id);
                return id;
            } catch (error) {
                nativeSequenceIds.set(nativeId, undefined);
                skip(`native visual sequence: ${failureCategory(error)}`, error);
            }
        };
        const nativeTextures = source.index(30);
        const textureAliases = new Map<number, number>();
        const failedTextures = new Map<number, string>();
        const targetTextureIds = new Set(target.index(9).getFileIds(0) ?? []);
        const texture = (id: number) => {
            if (failedTextures.has(id)) throw new Error(failedTextures.get(id));
            const known = textureAliases.get(id);
            if (known !== undefined) return known;
            try {
                const alias = 10000 + id;
                if (id < 0 || alias >= 30000 || targetTextureIds.has(alias)) throw new Error("Texture alias collides with reserved ids");
                const decoded = decodeHdosTexture(alias, requireBytes(nativeTextures, 0, id), requireBytes(nativeTextures, id + 1, 7));
                if (nativeCacheId) decoded.pixels = { cache: nativeCacheId, index: 30, archive: id + 1, file: 7, byteOrder: "big" };
                bundle.textures.push(decoded);
                textureAliases.set(id, alias);
                return alias;
            } catch (error) {
                const reason = error instanceof Error ? error.message : String(error);
                failedTextures.set(id, reason);
                throw error;
            }
        };
        const nativePayloads = new Map<number, number>();
        const nativeAliases = new Map<number, number>();
        const failedModels = new Map<number, string>();
        const exportModel = (nativeId: number, id: number) => {
            const failure = failedModels.get(nativeId);
            if (failure) throw new Error(failure);
            try {
                const bytes = requireBytes(nativeModels, nativeId);
                const model = ModelData.decode(bytes);
                // Zero-face native meshes intentionally suppress geometry; do not restore the OSRS mesh.
                if (model.verticesCount > 65535 || model.faceCount > 65535 ||
                    [...model.indices1, ...model.indices2, ...model.indices3].some(id => id < 0 || id >= model.verticesCount)) throw new Error("Invalid decoded mesh geometry");
                const remaps: Array<[number, number]> = [];
                for (const id of new Set(model.faceTextures ?? [])) if (id >= 0) remaps.push([id, texture(id)]);
                bundle.models.push({ id, data: nativeCacheId ? { cache: nativeCacheId, index: 7, archive: nativeId, file: 0 }
                    : Buffer.from(bytes).toString("base64"), ...(remaps.length ? { textureIds: remaps } : {}) });
                if (!nativePayloads.has(nativeId)) nativePayloads.set(nativeId, id);
            } catch (error) {
                failedModels.set(nativeId, error instanceof Error ? error.message : String(error));
                throw error;
            }
        };
        for (const row of meshes) {
            if (targetModels.getArchiveReference(row.id)?.crc !== row.crc) { skip("model CRC mismatch"); continue; }
            try { exportModel(row.target, row.id);
            } catch (error) { skip(`mesh: ${failureCategory(error)}`, error); }
        }
        const aliasModel = (nativeId: number): number => {
            const known = nativeAliases.get(nativeId);
            if (known !== undefined) return known;
            const alias = visualModelId(nativeId);
            if (targetModels.archiveExists(alias)) throw new Error("Native model namespace collides with target cache");
            const payload = nativePayloads.get(nativeId);
            if (payload === undefined) exportModel(nativeId, alias);
            else if (payload !== alias) bundle.modelAliases!.push([alias, payload]);
            nativeAliases.set(nativeId, alias);
            return alias;
        };
        const worldModelAliases: NonNullable<VisualAssetBundle["worldModelAliases"]> = [];
        const compactModelSources = new Map<number, number>();
        if (worldMeshes.length && binary.getArchiveId("amesh") >= 0) {
            const baseline = new Map(mapping("amesh").map(row => [row.id, row.crc]));
            for (const row of worldMeshes) {
                const crc = baseline.get(row.id);
                if (crc === undefined || targetModels.getArchiveReference(row.id)?.crc !== crc) {
                    skip("compact world model CRC mismatch");
                    continue;
                }
                try {
                    worldModelAliases.push([row.id, aliasModel(row.target)]);
                    compactModelSources.set(row.id, row.target);
                }
                catch (error) { skip(`compact world mesh: ${failureCategory(error)}`, error); }
            }
        } else if (worldMeshes.length) {
            skipped.set("missing compact world model CRC table", worldMeshes.length);
        }
        if (worldModelAliases.length) bundle.worldModelAliases = worldModelAliases;
        const nativeObjects = source.index(16);
        const nativeConfigs = source.index(2);
        for (const row of objects) {
            try {
                const original = configs.getFile(6, row.id)?.data;
                if (!original || (crc32(new Uint8Array(original.buffer, original.byteOffset, original.byteLength)) | 0) !== row.crc) {
                    skip("object CRC mismatch"); continue;
                }
                bundle.objects!.push(decodeHdosObject(row.id, requireBytes(nativeObjects, row.target >>> 8, row.target & 255),
                    { aliasModel, aliasTexture: texture, aliasSequence: importNativeVisualSequence }));
            } catch (error) { skip(`object: ${failureCategory(error)}`, error); }
        }
        const nativeMaps = source.index(5);
        const targetMaps = target.index(5);
        const targetMapIndex = new Dat2MapIndex(targetMaps);
        const titleSceneryIds = new Set<number>();
        let titleSceneryRegions = 0;
        for (let region = 0; region <= 65535; region++) {
            const x = region >> 8;
            const z = region & 255;
            const nativeGroup = nativeMaps.getArchiveId(`ml${x}_${z}`);
            if (nativeGroup < 0) continue;
            const targetGroup = targetMapIndex.getLocArchiveId(x, z);
            if (targetGroup < 0) continue;
            try {
                const original = targetMaps.getFile(targetGroup, targetMapIndex.getLocFileId(x, z))?.data;
                if (!original) continue;
                const placements = decodeHdosMergedScenery(requireBytes(nativeMaps, nativeGroup), original);
                if (!placements) continue;
                titleSceneryRegions++;
                for (const { nativeId } of placements) if (nativeId !== undefined) titleSceneryIds.add(nativeId);
            } catch (error) { skip("title scenery region", error); }
        }
        let titleSceneryObjects = 0;
        const pendingTitleObjects = [...titleSceneryIds].sort((a, b) => a - b);
        for (const nativeId of pendingTitleObjects) {
            try {
                const id = TITLE_SCENERY_NAMESPACE + nativeId;
                if (configs.getFile(6, id)) throw new Error("Title scenery namespace collides with the target cache");
                const row = decodeHdosObject(id, requireBytes(nativeObjects, nativeId >>> 8, nativeId & 255),
                    { aliasModel, aliasTexture: texture, aliasSequence: importNativeVisualSequence }, true);
                for (const alias of row.titlePlacement?.morph?.locIds ?? []) {
                    const childId = alias - TITLE_SCENERY_NAMESPACE;
                    if (childId < 0 || titleSceneryIds.has(childId)) continue;
                    titleSceneryIds.add(childId);
                    pendingTitleObjects.push(childId);
                }
                bundle.objects!.push(row);
                titleSceneryObjects++;
            } catch (error) { skip(`title scenery object: ${failureCategory(error)}`, error); }
        }
        const kitImport = importHdosKits(nativeConfigs, configs, info, kits, { aliasModel, aliasTexture: texture }, skip);
        bundle.kits = kitImport.kits;
        const nativeNpcs = source.index(18);
        const titleNpcIds = new Set(desktopTracks.flatMap(track => track.npcs?.map(npc => npc[0]) ?? []));
        try {
            const titleSpawns = parseHdpsLoginNpcSpawns(requireBytes(binary, binary.getArchiveId("npc_spawns")));
            for (const rows of titleSpawns.values()) for (const [id] of rows) titleNpcIds.add(id);
        } catch (error) { skip("title NPC spawns", error); }
        const titleNpcPoses: HdpsLoginNpcPoseRow[] = [];
        for (const row of npcs) {
            try {
                const original = configs.getFile(9, row.id)?.data;
                if (!original || (crc32(new Uint8Array(original.buffer, original.byteOffset, original.byteLength)) | 0) !== row.crc) {
                    skip("NPC CRC mismatch"); continue;
                }
                const bytes = requireBytes(nativeNpcs, row.target >>> 7, row.target & 127);
                const npc = decodeHdosNpc(row.id, bytes, { aliasModel, aliasTexture: texture });
                bundle.npcs!.push(npc);
                if (npc.modelIds.length) {
                    try {
                        const type = decodeHdosNpcType(row.id, bytes);
                        let movement: Pick<BasType, "idleSeqId" | "walkSeqId"> = type;
                        if (type.basTypeId >= 0 && type.basTypeId < 65535) {
                            const bas = new BasType(type.basTypeId, type.cacheInfo);
                            const basBuffer = new ByteBuffer(requireBytes(nativeConfigs, 32, type.basTypeId));
                            bas.decode(basBuffer);
                            if (basBuffer.remaining !== 0) throw new Error("Trailing native BAS bytes");
                            movement = bas;
                        }
                        const idle = importNativeVisualSequence(movement.idleSeqId);
                        const walk = importNativeVisualSequence(movement.walkSeqId);
                        npc.visualIdleSequenceId = idle;
                        npc.visualWalkSequenceId = walk;
                        if (titleNpcIds.has(row.id) && (idle !== undefined || walk !== undefined)) {
                            titleNpcPoses.push([row.id, idle ?? -1, walk ?? -1]);
                        }
                    } catch (error) { skip("NPC animation set", error); }
                }
            } catch (error) { skip(`NPC: ${failureCategory(error)}`, error); }
        }
        bundle.titleNpcPoses = titleNpcPoses;
        if (compactModelSources.size) {
            // Native pw.C resolves compact replacements for stock NPC meshes as well.
            // Retain the stock animation contract when only the materials have changed.
            const authoredNpcs = new Set(bundle.npcs!.map(row => row.id));
            const stockNpcModels = new Set<number>();
            for (const id of configs.getFileIds(9) ?? []) {
                if (authoredNpcs.has(id)) continue;
                try {
                    const npc = new NpcType(id, info);
                    npc.decode(new ByteBuffer(requireBytes(configs, 9, id)));
                    for (const model of [...npc.modelIds ?? [], ...npc.chatheadModelIds ?? []]) {
                        if (compactModelSources.has(model)) stockNpcModels.add(model);
                    }
                } catch (error) { skip("compact stock NPC definition", error); }
            }
            const npcModelAliases: NonNullable<VisualAssetBundle["npcModelAliases"]> = [];
            for (const id of stockNpcModels) {
                const nativeId = compactModelSources.get(id)!;
                try {
                    const stock = ModelData.decode(requireBytes(targetModels, id));
                    const replacement = ModelData.decode(requireBytes(nativeModels, nativeId));
                    if (isHdosNpcMaterialReplacement(stock, replacement)) npcModelAliases.push([id, nativeAliases.get(nativeId)!]);
                    else skip("compact NPC model changes geometry or animation bindings");
                } catch (error) { skip(`compact NPC mesh: ${failureCategory(error)}`, error); }
            }
            if (npcModelAliases.length) bundle.npcModelAliases = npcModelAliases;
        }
        const nativeItems = source.index(19);
        for (const row of items) {
            try {
                const original = configs.getFile(10, row.id)?.data;
                if (!original || (crc32(new Uint8Array(original.buffer, original.byteOffset, original.byteLength)) | 0) !== row.crc) {
                    skip("item CRC mismatch"); continue;
                }
                bundle.items!.push(decodeHdosItem(row.id, requireBytes(nativeItems, row.target >>> 8, row.target & 255), { aliasModel, aliasTexture: texture }));
            } catch (error) { skip(`item: ${failureCategory(error)}`, error); }
        }
        const underwaterImport = importHdosUnderwater({ maps: source.index(5), aliasModel, aliasTexture: texture,
            floor: (overlay, id) => requireBytes(nativeConfigs, overlay ? 4 : 1, id),
            object: id => requireBytes(nativeObjects, id >>> 8, id & 255) });
        bundle.underwater = underwaterImport.underwater;
        const objectModels = new Set([...bundle.objects!.flatMap(object => object.models.flat()),
            ...bundle.underwater.objects.flatMap(object => object.models.flat()),
            ...bundle.kits!.flatMap(kit => [...kit.modelIds, ...kit.ifModelIds]).filter(id => id !== -1),
            ...bundle.npcs!.flatMap(npc => [...npc.modelIds, ...npc.chatheadModelIds]),
            ...bundle.items!.flatMap(item => VISUAL_ITEM_MODEL_FIELDS.map(field => item[field])).filter(id => id !== -1),
            ...worldModelAliases.map(([, visual]) => visual)]);
        bundle.modelAliases = bundle.modelAliases!.filter(([alias]) => objectModels.has(alias));
        const payloadModels = new Set(bundle.modelAliases.map(([, payload]) => payload));
        bundle.models = bundle.models.filter(row => row.id < VISUAL_MODEL_NAMESPACE || objectModels.has(row.id) || payloadModels.has(row.id));
        for (const row of animations) {
            try {
                const original = configs.getFile(12, row.id)?.data;
                if (!original || (crc32(new Uint8Array(original.buffer, original.byteOffset, original.byteLength)) | 0) !== row.crc) { skip("sequence CRC mismatch"); continue; }
                importSequence(row.id, row.target);
            } catch (error) { skip(`sequence: ${failureCategory(error)}`, error); }
        }
        const usedFrames = new Set(bundle.sequences.flatMap(sequence => [...sequence.frameIds, ...sequence.chatFrameIds ?? []]).filter(id => id !== -1 && id !== 65535));
        bundle.frames = [...usedFrames].sort((a, b) => a - b).map(id => frames.get(id)!);
        const usedBases = new Set(bundle.frames.map(frame => frame.baseId));
        bundle.bases = [...usedBases].sort((a, b) => a - b).map(id => bases.get(id)!);
        for (const [name, group, overlay] of [["under", 1, false], ["over", 4, true]] as const) {
            for (const row of mapping(name)) {
                try {
                    const original = configs.getFile(group, row.id)?.data;
                    if (!original || (crc32(new Uint8Array(original.buffer, original.byteOffset, original.byteLength)) | 0) !== row.crc) {
                        skip(`${name}: CRC mismatch`); continue;
                    }
                    const floor = decodeHdosFloor(row.id, requireBytes(nativeConfigs, group, row.target), overlay, texture);
                    (overlay ? bundle.overlays! : bundle.underlays!).push(floor);
                } catch (error) { skip(`${name}: ${failureCategory(error)}`, error); }
            }
        }
        const skyImport = importHdosSkyAssets(nativeConfigs, { model: id => requireBytes(nativeModels, id),
            texture: id => {
                const alias = texture(id);
                const row = bundle.textures.find(row => row.id === alias);
                if (!row) throw new Error("Missing imported sky texture");
                return row;
            } });
        bundle.sky = skyImport.sky;
        const regionalFloorTextures = nativeCacheId ? collectHdosFloorTextures(nativeConfigs, texture,
            error => skip(`regional floor: ${failureCategory(error)}`, error)) : [];
        const usedTextures = new Set([...regionalFloorTextures, ...bundle.models.flatMap(model => model.textureIds?.map(row => row[1]) ?? []),
            ...bundle.underlays!.map(row => row.textureId), ...bundle.overlays!.map(row => row.textureId),
            ...bundle.underwater.underlays.map(row => row.textureId), ...bundle.underwater.overlays.map(row => row.textureId),
            ...bundle.underwater.objects.flatMap(row => [...row.retextureFrom, ...row.retextureTo]),
            ...bundle.objects!.flatMap(row => [...row.retextureFrom, ...row.retextureTo]),
            ...bundle.kits!.flatMap(row => [...row.retextureFrom, ...row.retextureTo]),
            ...bundle.npcs!.flatMap(row => [...row.retextureFrom, ...row.retextureTo]),
            ...bundle.items!.flatMap(row => [...row.retextureFrom, ...row.retextureTo])].filter(id => id >= 0));
        bundle.textures = bundle.textures.filter(texture => usedTextures.has(texture.id)).sort((a, b) => a.id - b.id);
        const targetSprites = target.index(8);
        bundle.uiThemes = [];
        try {
            const stockTheme = readHdosDefaultUiTheme(source.index(8), targetSprites, requireBytes(binary, binary.getArchiveId("osprites")));
            if (stockTheme.sprites.length) bundle.uiThemes.push(stockTheme);
        } catch (error) { skip("UI: missing default HDOS sprite map", error); }
        const historicalCaches: DiskCache[] = [];
        try {
            const installation = path.resolve(source.directory, "../../../..");
            const historical: HistoricalUiCache[] = [];
            for (const id of ["2009", "2010"] as const) {
                const directory = historicalUiDirectories[id];
                if (!directory) continue;
                try {
                    const cache = new DiskCache(directory);
                    historicalCaches.push(cache);
                    historical.push({ id, sprites: cache.index(8), interfaces: cache.index(3) });
                } catch (error) { skip(`UI: could not read ${id} cache`, error); }
            }
            const { themes, legacy } = await importHdosUiThemes(installation, targetSprites, historical);
            bundle.sprites = legacy;
            bundle.uiThemes.push(...themes);
        } catch (error) { skip("UI: missing theme or mapping", error); }
        finally { for (const cache of historicalCaches) cache.close(); }
        if (runeLiteDirectory) mergeRuneLite2010Ui(bundle, runeLiteDirectory, targetSprites);
        const uiReport = bundle.uiThemes.map(theme => ({ name: theme.name, sprites: theme.sprites.length, widgetRules: theme.widgets.length }));
        const environmentImport = importHdosEnvironments(source.index(5));
        bundle.environments = environmentImport.environments;
        try {
            bundle.water = decodeHdosWater(
                name => requireBytes(binary, binary.getArchiveId(name)),
                nativeCacheId ? name => ({ cache: nativeCacheId, index: 10, archive: binary.getArchiveId(name), file: 0 }) : undefined,
            );
        }
        catch (error) { skip("water: missing or unsupported resources", error); }
        if (nativeCacheId) {
            for (const texture of bundle.sky?.textures ?? []) texture.pixels = {
                cache: nativeCacheId, index: 30, archive: texture.id - 10000 + 1, file: 7, byteOrder: "big" };
            bundle.frameSources = bundle.frames.map(frame => ({ id: frame.id, baseId: frame.baseId,
                data: { cache: nativeCacheId, index: 0, archive: frame.id >>> 16, file: frame.id & 65535 } }));
            bundle.frames = [];
            // Format selector for native legacy frame rotation widths, not an asserted source build.
            bundle.frameSourceFormat = { name: "Native visual frames", game: "oldschool", revision: 225, environment: "local", timestamp: "", size: 0 };
        }
        bundle.contentHash = createHash("sha256").update(JSON.stringify(bundle)).digest("hex");
        return { bundle, report: { source: bundle.source, target: bundle.target, contentHash: bundle.contentHash, candidates: { models: meshes.length, worldModelAliases: worldMeshes.length, objects: objects.length, kits: kits.length, npcs: npcs.length, items: items.length, sequences: animations.length },
            imported: { models: bundle.models.length, modelAliases: bundle.modelAliases.length, worldModelAliases: worldModelAliases.length,
                npcModelAliases: bundle.npcModelAliases?.length ?? 0,
                objects: bundle.objects!.length, kits: bundle.kits!.length,
                kitFallbacks: kitImport.fallbacks, emptyKitFallbacks: kitImport.emptyFallbacks,
                npcs: bundle.npcs!.length, items: bundle.items!.length,
                sequences: bundle.sequences.length, titleNpcPoses: titleNpcPoses.length, titleSceneryRegions, titleSceneryObjects,
                npcMovementPoses: bundle.npcs!.filter(npc => npc.visualIdleSequenceId !== undefined || npc.visualWalkSequenceId !== undefined).length,
                frames: bundle.frames.length + (bundle.frameSources?.length ?? 0), bases: bundle.bases.length, textures: bundle.textures.length,
                underlays: bundle.underlays!.length, overlays: bundle.overlays!.length, environments: bundle.environments.length,
                water: !!bundle.water, underwaterRegions: bundle.underwater.regions.length,
                underwaterObjects: bundle.underwater.objects.length, skies: bundle.sky.definitions.length, skyMeshes: bundle.sky.meshes.length,
                skyTextures: bundle.sky.textures.length, sprites: bundle.sprites?.length ?? 0 }, ui: uiReport,
            environments: environmentImport.report, sky: skyImport.report, underwater: underwaterImport.report,
            skipped: Object.fromEntries(skipped), examples: Object.fromEntries(examples),
            limitations: ["Native material shaders and unsupported UV scrolling precision, range or clamp modes are skipped.", "Extended frame records and unsupported skeleton transforms are skipped.", "Global definition replacements require a matching OSRS CRC. Regional scenery retains active placements near changes to the embedded base map."] } };
    } finally { source.close(); target?.close(); }
}

/** Read native mapping and material evidence for a small set of visibly missing models. */
export function inspectHdosModels(hdosRoot: string, ids: number[]): unknown[] {
    const source = new DiskCache(sourceDirectory(hdosRoot));
    try {
        const binary = source.index(10);
        const bytes = requireBytes(binary, binary.getArchiveId("mesh"));
        const mappings = parseMapping(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
        return ids.map(id => {
            const row = mappings.find(row => row.id === id);
            if (!row) return { id, mapped: false };
            const model = ModelData.decode(requireBytes(source.index(7), row.target));
            const textures = [...new Set(model.faceTextures ?? [])].filter(id => id >= 0).map(id => {
                const metadata = requireBytes(source.index(30), 0, id);
                const view = new DataView(metadata.buffer, metadata.byteOffset, metadata.byteLength);
                return { id, effect: view.getUint8(6), argument: view.getUint8(7), scroll: [view.getFloat32(13), view.getFloat32(17)] };
            });
            return { ...row, vertices: model.verticesCount, faces: model.faceCount, textures };
        });
    } finally { source.close(); }
}

/** Inspect the client's named translation tables without importing a complete pack. */
export function inspectHdosMappings(hdosRoot: string, names: string[], ids: number[]): unknown[] {
    const source = new DiskCache(sourceDirectory(hdosRoot));
    try {
        const binary = source.index(10);
        return names.map(name => {
            const archive = binary.getArchiveId(name);
            if (archive < 0) return { name, present: false };
            const bytes = requireBytes(binary, archive);
            try {
                const rows = parseMapping(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
                return { name, archive, count: rows.length, rows: rows.filter(row => ids.includes(row.id)) };
            } catch { return { name, archive, bytes: bytes.length, header: Array.from(bytes.subarray(0, 24)) }; }
        });
    } finally { source.close(); }
}

export function inspectHdosDefinitions(hdosRoot: string, kind: "obj" | "under" | "over", ids: number[]): unknown[] {
    const source = new DiskCache(sourceDirectory(hdosRoot));
    try {
        const binary = source.index(10);
        const mapping = requireBytes(binary, binary.getArchiveId(kind));
        const rows = parseMapping(new Uint8Array(mapping.buffer, mapping.byteOffset, mapping.byteLength));
        // Native object opcode 1 retains the pre-582 [uint16 mesh, uint8 type] layout.
        const info: CacheInfo = { name: "hdos-inspection", game: "runescape", revision: 530, environment: "live", timestamp: "", size: 0 };
        return ids.map(id => {
            const row = rows.find(row => row.id === id);
            if (!row) return { id, mapped: false };
            const bytes = kind === "obj" ? requireBytes(source.index(16), row.target >>> 8, row.target & 255)
                : requireBytes(source.index(2), kind === "under" ? 1 : 4, row.target);
            const type = kind === "obj" ? new LocType(row.target, info)
                : kind === "under" ? new UnderlayFloorType(row.target, info) : new OverlayFloorType(row.target, info);
            const buffer = new ByteBuffer(bytes);
            try {
                // Inspection deliberately requires an explicit terminator and complete byte consumption.
                for (;;) { const opcode = buffer.readUnsignedByte(); if (opcode === 0) break; type.decodeOpcode(opcode, buffer); }
                if (buffer.offset !== buffer.length) throw new Error("Trailing native definition bytes");
                type.post();
                const { cacheInfo, cacheType, ...fields } = type;
                return { ...row, bytes: bytes.length, fields };
            } catch (error) {
                return { ...row, bytes: bytes.length, header: Array.from(bytes.subarray(0, 35)), offset: buffer.offset,
                    error: error instanceof Error ? error.message : String(error) };
            }
        });
    } finally { source.close(); }
}

function enrich2010Ui(input: string, targetDirectory: string, runeLiteDirectory: string): ImportResult {
    const bundle: ImportBundle = JSON.parse(gunzipSync(fs.readFileSync(input)).toString("utf8"));
    const info = targetInfo(targetDirectory);
    if (bundle.format !== 1 || bundle.target?.game !== info.game || bundle.target?.revision !== info.revision ||
        bundle.target?.cacheName !== info.name) throw new Error("Base translations target a different OSRS cache");
    const target = new DiskCache(targetDirectory);
    try {
        const runeLiteSprites = mergeRuneLite2010Ui(bundle, runeLiteDirectory, target.index(8));
        const theme = bundle.uiThemes?.find(row => row.id === "2010");
        return { bundle, report: { runeLiteSprites, total2010Sprites: theme?.sprites.length } };
    } finally { target.close(); }
}

async function main(): Promise<void> {
    const values = new Map<string, string>();
    for (let i = 2; i < process.argv.length; i += 2) {
        const flag = process.argv[i], value = process.argv[i + 1];
        if (!["--hdos", "--target", "--out", "--cache-id", "--login-scenes", "--ui-2009", "--ui-2010", "--ui-runelite",
            "--base-translations"].includes(flag) || !value || value.startsWith("--") || values.has(flag)) {
            throw new Error("Usage: import-hdos.ts --target /absolute/OSRS-cache [--out file.json.gz] " +
                "(--hdos /absolute/HDOS [--cache-id plugin-id] [--login-scenes login-scenes.json] [--ui-2009 /absolute/cache] " +
                "[--ui-2010 /absolute/cache] [--ui-runelite /absolute/InterfaceStyles] | " +
                "--base-translations translations.json.gz --ui-runelite /absolute/InterfaceStyles)");
        }
        values.set(flag, value);
    }
    const hdos = values.get("--hdos"), target = values.get("--target"), base = values.get("--base-translations");
    const runeLite = values.get("--ui-runelite");
    if (!target || !path.isAbsolute(target)) throw new Error("--target must be an absolute local path");
    if (runeLite && !path.isAbsolute(runeLite)) throw new Error("--ui-runelite must be an absolute local path");
    const out = path.resolve(values.get("--out") ?? path.join(__dirname, "../../.cache/translations.json.gz"));
    let result: ImportResult;
    if (base) {
        if (!runeLite || ["--hdos", "--cache-id", "--login-scenes", "--ui-2009", "--ui-2010"].some(flag => values.has(flag))) {
            throw new Error("--base-translations requires --ui-runelite and can only update UI art");
        }
        if (path.resolve(base) === out) throw new Error("Use a separate output file for enriched translations");
        result = enrich2010Ui(base, target, runeLite);
    } else {
        if (!hdos || !path.isAbsolute(hdos)) throw new Error("--hdos must be an absolute local path");
        const loginScenes = values.get("--login-scenes");
        const desktopTracks = loginScenes ? parseHdpsLoginScenes(fs.readFileSync(loginScenes, "utf8")) : undefined;
        const historical: HistoricalUiDirectories = { "2009": values.get("--ui-2009"), "2010": values.get("--ui-2010") };
        if (Object.values(historical).some(directory => directory && !path.isAbsolute(directory))) throw new Error("Historical UI caches must be absolute local paths");
        result = await importHdos(hdos, target, values.get("--cache-id") ?? "hdps", desktopTracks, historical, runeLite);
    }
    const { bundle, report } = result;
    if (bundle.models.length === 0 && bundle.sequences.length === 0) throw new Error(`No compatible assets imported: ${JSON.stringify(report)}`);
    const compressed = gzipSync(JSON.stringify(bundle), { level: 9 });
    fs.mkdirSync(path.dirname(out), { recursive: true });
    const temporary = path.join(path.dirname(out), `.${path.basename(out)}.${process.pid}.tmp`);
    try { fs.writeFileSync(temporary, compressed, { flag: "wx" }); fs.renameSync(temporary, out); }
    finally { fs.rmSync(temporary, { force: true }); }
    console.log(JSON.stringify({ ...report, output: out, compressedBytes: compressed.length }, null, 2));
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === pathToFileURL(__filename).href) {
    void main().catch(error => { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1; });
}
