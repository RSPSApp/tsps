import type { VisualAssetBundle, VisualTexture } from "../../../common/cache/VisualAssetBundle";
import { isVisualSequenceId } from "../../../common/cache/VisualAssetBundle";
import { CustomModelRegistry } from "../../../custom/items/CustomModelRegistry";
import { CustomAnimationRegistry } from "../../../custom/animations/CustomAnimationRegistry";
import { ModelData } from "../../model/ModelData";
import { SeqBase } from "../../model/seq/SeqBase";
import { SeqFrame, Dat2SeqFrame } from "../../model/seq/SeqFrame";
import type { SeqFrameLoader } from "../../model/seq/SeqFrameLoader";
import type { SeqTypeLoader } from "../../config/seqtype/SeqTypeLoader";
import { SeqType } from "../../config/seqtype/SeqType";
import type { ModelLoader } from "../../model/ModelLoader";
import type { TextureLoader } from "../../texture/TextureLoader";
import type { CacheInfo } from "../CacheInfo";
import type { CacheLoaderFactory } from "./CacheLoaderFactory";
import { visualFloorLoader } from "./VisualFloorLoader";
import { withVisualObjects } from "./VisualObjectLoader";
import { withVisualKits } from "./VisualKitLoader";
import { withVisualNpcs } from "./VisualNpcLoader";
import { VISUAL_MODEL_NAMESPACE } from "../../../common/cache/VisualObject";
import { withVisualItems } from "./VisualItemLoader";
import { VISUAL_ITEM_MODEL_FIELDS } from "../../../common/cache/VisualItem";
import { visualBytes, type VisualBytes, type VisualFileReader } from "../../../common/cache/VisualFile";

/** Separate from cache and server-provided frame groups. Never aliases a native group. */
export const VISUAL_FRAME_NAMESPACE = 0x60000000;
const MAX_VISUAL_FRAME = 0x1fffffff;

export const decodeVisualBytes = visualBytes;

function indexed<T extends { id: number }>(rows: readonly T[], name: string): Map<number, T> {
    const result = new Map<number, T>();
    for (const row of rows) {
        if (!Number.isSafeInteger(row.id) || row.id < 0 || result.has(row.id)) throw new Error(`Invalid ${name} id ${row.id}`);
        result.set(row.id, row);
    }
    return result;
}

export function visualFrameId(id: number): number {
    if (!Number.isSafeInteger(id) || id < 0 || id > MAX_VISUAL_FRAME) throw new Error(`Invalid visual frame ${id}`);
    return VISUAL_FRAME_NAMESPACE + id;
}

export function withVisualAssets(factory: CacheLoaderFactory, info: CacheInfo, bundle: VisualAssetBundle, readFile?: VisualFileReader): CacheLoaderFactory {
    if (bundle.format !== 1 || bundle.target.game !== info.game || bundle.target.revision !== info.revision || bundle.target.cacheName !== info.name) {
        throw new Error("Visual assets were imported for a different game cache");
    }
    const modelRows = indexed(bundle.models, "model");
    const aliases = new Map<number, number>();
    for (const [alias, backing] of bundle.modelAliases ?? []) {
        if (!Number.isSafeInteger(alias) || alias < 0 || aliases.has(alias) || modelRows.has(alias) || !modelRows.has(backing)) {
            throw new Error(`Invalid visual model alias ${alias}`);
        }
        aliases.set(alias, backing);
    }
    const scopedModelAliases = (rows: [number, number][] | undefined, kind: string) => {
        const result = new Map<number, number>();
        for (const [base, visual] of rows ?? []) {
            if (!Number.isSafeInteger(base) || base < 0 || base >= VISUAL_MODEL_NAMESPACE || result.has(base) ||
                !Number.isSafeInteger(visual) || visual < VISUAL_MODEL_NAMESPACE || visual >= VISUAL_MODEL_NAMESPACE * 2 ||
                !modelRows.has(aliases.get(visual) ?? visual)) {
                throw new Error(`Invalid ${kind} model alias ${base}`);
            }
            result.set(base, visual);
        }
        return result;
    };
    const worldAliases = scopedModelAliases(bundle.worldModelAliases, "world");
    const npcAliases = scopedModelAliases(bundle.npcModelAliases, "NPC");
    for (const object of bundle.objects ?? []) {
        if (object.models.flat().some(id => !modelRows.has(aliases.get(id) ?? id))) throw new Error(`Missing visual object model ${object.id}`);
    }
    for (const kit of bundle.kits ?? []) {
        if ([...kit.modelIds, ...kit.ifModelIds].some(id => id !== -1 && !modelRows.has(aliases.get(id) ?? id))) throw new Error(`Missing visual kit model ${kit.id}`);
    }
    for (const npc of bundle.npcs ?? []) {
        if ([...npc.modelIds, ...npc.chatheadModelIds].some(id => !modelRows.has(aliases.get(id) ?? id))) throw new Error(`Missing visual NPC model ${npc.id}`);
    }
    for (const item of bundle.items ?? []) {
        if (VISUAL_ITEM_MODEL_FIELDS.some(field => item[field] !== -1 && !modelRows.has(aliases.get(item[field]) ?? item[field]))) {
            throw new Error(`Missing visual item model ${item.id}`);
        }
    }
    const sequenceRows = indexed(bundle.sequences, "sequence");
    for (const object of bundle.objects ?? []) {
        const id = object.visualSequenceId;
        if (id !== undefined && (!isVisualSequenceId(id) || !sequenceRows.has(id))) {
            throw new Error(`Missing visual object sequence ${object.id}`);
        }
    }
    for (const npc of bundle.npcs ?? []) {
        for (const id of [npc.visualIdleSequenceId, npc.visualWalkSequenceId]) {
            if (id !== undefined && (!isVisualSequenceId(id) || !sequenceRows.has(id))) {
                throw new Error(`Missing visual NPC sequence ${npc.id}`);
            }
        }
    }
    const frameRows = indexed<VisualAssetBundle["frames"][number] | NonNullable<VisualAssetBundle["frameSources"]>[number]>(
        [...bundle.frames, ...bundle.frameSources ?? []], "frame");
    const baseRows = indexed(bundle.bases, "skeleton");
    const textureRows = indexed(bundle.textures, "texture");
    indexed(bundle.underlays ?? [], "underlay");
    indexed(bundle.overlays ?? [], "overlay");
    for (const floor of [...bundle.underlays ?? [], ...bundle.overlays ?? []]) {
        if (floor.textureId >= 0 && !textureRows.has(floor.textureId)) throw new Error(`Missing visual floor texture ${floor.textureId}`);
    }
    for (const row of frameRows.values()) {
        visualFrameId(row.id);
        if (!baseRows.has(row.baseId) || !("data" in row) && [row.x, row.y, row.z, row.reset].some(v => v.length !== row.groups.length)) {
            throw new Error(`Invalid visual frame data ${row.id}`);
        }
    }
    for (const row of sequenceRows.values()) {
        if (row.frameIds.length !== row.frameLengths.length || row.frameIds.some(id => !frameRows.has(id))) {
            throw new Error(`Incomplete visual sequence ${row.id}`);
        }
    }

    let modelLoader: ModelLoader | undefined;
    let sequenceLoader: SeqTypeLoader | undefined;
    let frameLoader: SeqFrameLoader | undefined;
    let textureLoader: TextureLoader | undefined;
    const models = () => {
        if (modelLoader) return modelLoader;
        const base = factory.getModelLoader();
        return modelLoader = {
            get revision() { return base.revision; }, get missCount() { return base.missCount; },
            nativeActorLighting: bundle.nativeActorLighting === true || base.nativeActorLighting === true,
            getModel(id: number) {
                const backing = aliases.get(id) ?? id;
                // Only explicit visual-definition references may use imported meshes. Raw
                // cache IDs can be shared by NPCs, players and scenery in different modes.
                const row = id >= VISUAL_MODEL_NAMESPACE ? modelRows.get(backing) : undefined;
                if (!row || CustomModelRegistry.get(id) || CustomAnimationRegistry.model(id)) return base.getModel(id);
                if (backing !== id && (CustomModelRegistry.get(backing) || CustomAnimationRegistry.model(backing))) return base.getModel(backing);
                const model = ModelData.decode(decodeVisualBytes(row.data, readFile));
                // HDOS projects raw face priorities; composition layers belong to the base renderer.
                model.faceDepthPriorities = Int8Array.from({ length: model.faceCount }, (_, face) => model.faceRenderPriorities?.[face] ?? model.priority);
                if (model.faceTextures && row.textureIds?.length) {
                    const remap = new Map(row.textureIds);
                    for (let i = 0; i < model.faceTextures.length; i++) {
                        const texture = model.faceTextures[i];
                        if (texture !== -1) model.faceTextures[i] = remap.get(texture) ?? texture;
                    }
                }
                return model;
            },
        };
    };
    const sequences = () => {
        if (sequenceLoader) return sequenceLoader;
        const base = factory.getSeqTypeLoader();
        const cache = new Map<number, SeqType>();
        let customRevision = CustomAnimationRegistry.revision;
        return sequenceLoader = {
            getCount: () => base.getCount(),
            clearCache() { cache.clear(); base.clearCache(); },
            load(id: number) {
                const row = sequenceRows.get(id);
                // Gameplay timing, interruption rules, sounds and equipped-item ids stay OSRS.
                if (!row || CustomAnimationRegistry.seq(id)) return base.load(id);
                if (customRevision !== CustomAnimationRegistry.revision) {
                    customRevision = CustomAnimationRegistry.revision;
                    cache.clear();
                }
                const cached = cache.get(id);
                if (cached) return cached;
                if (row.frameIds.some(frame => CustomAnimationRegistry.frameGroup(visualFrameId(frame) >>> 16))) return base.load(id);
                const original = isVisualSequenceId(id) ? undefined : base.load(id);
                const sequence: SeqType = original
                    ? Object.assign(Object.create(Object.getPrototypeOf(original)), original)
                    : new SeqType(id, info);
                sequence.frameIds = row.frameIds.map(visualFrameId);
                sequence.frameLengths = row.frameLengths.slice();
                sequence.frameStep = row.frameStep;
                sequence.masks = row.masks?.slice();
                sequence.chatFrameIds = row.chatFrameIds?.map(id => id === 65535 ? id : visualFrameId(id));
                sequence.cachedModelId = sequence.skeletalId = -1;
                cache.set(id, sequence);
                return sequence;
            },
        };
    };
    const frames = () => {
        if (frameLoader) return frameLoader;
        const base = factory.getSeqFrameLoader();
        const bases = new Map<number, SeqBase>();
        const cache = new Map<number, SeqFrame>();
        return frameLoader = {
            clearCache() { cache.clear(); bases.clear(); base.clearCache(); },
            load(id: number) {
                if (id < VISUAL_FRAME_NAMESPACE || id > VISUAL_FRAME_NAMESPACE + MAX_VISUAL_FRAME) return base.load(id);
                if (CustomAnimationRegistry.frameGroup(id >>> 16)) return base.load(id);
                const key = id - VISUAL_FRAME_NAMESPACE;
                const row = frameRows.get(key);
                if (!row) return undefined;
                const cached = cache.get(key);
                if (cached) return cached;
                let skeleton = bases.get(row.baseId);
                if (!skeleton) {
                    const data = baseRows.get(row.baseId)!;
                    skeleton = new SeqBase(data.id, data.types.length, data.types, data.transformActor,
                        Uint16Array.from(data.masks), data.labels);
                    bases.set(row.baseId, skeleton);
                }
                const frame = "data" in row
                    ? Dat2SeqFrame.load(bundle.frameSourceFormat ?? info,
                        { load: requested => requested === row.baseId ? skeleton : undefined, clearCache() {} },
                        decodeVisualBytes(row.data, readFile))
                    : new SeqFrame(-1, skeleton, row.groups.length, row.groups, row.x, row.y, row.z, row.reset, row.alpha, row.color);
                cache.set(key, frame);
                return frame;
            },
        };
    };
    const textures = () => textureLoader ??= new VisualTextureLoader(factory.getTextureLoader(), textureRows, readFile);
    const underlays = bundle.underlays?.length ? visualFloorLoader(factory.getUnderlayTypeLoader(), bundle.underlays) : undefined;
    const overlays = bundle.overlays?.length ? visualFloorLoader(factory.getOverlayTypeLoader(), bundle.overlays) : undefined;
    const objects = bundle.objects?.length || worldAliases.size
        ? withVisualObjects(factory.getLocTypeLoader(), bundle.objects ?? [], worldAliases, new Set(bundle.worldModelAliasExclusions)) : undefined;
    const kits = bundle.kits?.length ? withVisualKits(factory.getIdkTypeLoader(), bundle.kits) : undefined;
    const npcs = bundle.npcs?.length || npcAliases.size
        ? withVisualNpcs(factory.getNpcTypeLoader(), bundle.npcs ?? [], npcAliases, new Set(bundle.npcModelAliasExclusions)) : undefined;
    const items = bundle.items?.length ? withVisualItems(factory.getObjTypeLoader(), bundle.items, bundle.itemContexts) : undefined;
    const overrides = { getModelLoader: models, getSeqTypeLoader: sequences, getSeqFrameLoader: frames, getTextureLoader: textures,
        ...(underlays ? { getUnderlayTypeLoader: () => underlays } : {}), ...(overlays ? { getOverlayTypeLoader: () => overlays } : {}),
        ...(objects ? { getLocTypeLoader: () => objects } : {}), ...(kits ? { getIdkTypeLoader: () => kits } : {}),
        ...(npcs ? { getNpcTypeLoader: () => npcs } : {}), ...(items ? { getObjTypeLoader: () => items } : {}) };
    // Preserve the factory's own receiver for its cached config and sprite loaders.
    return new Proxy(factory, { get(target, key) {
        if (Object.prototype.hasOwnProperty.call(overrides, key)) return overrides[key as keyof typeof overrides];
        const value = Reflect.get(target, key, target);
        return typeof value === "function" ? value.bind(target) : value;
    } });
}

export class VisualTextureLoader implements TextureLoader {
    private readonly pixels = new Map<number, Int32Array>();
    private readonly ids: number[];
    constructor(private readonly base: TextureLoader, private readonly rows: Map<number, VisualTexture>, private readonly readFile?: VisualFileReader) {
        const native = base.getTextureIds();
        if (native.some(id => rows.has(id))) throw new Error("Visual texture aliases collide with the game cache");
        this.ids = [...native, ...rows.keys()];
    }
    getTextureIds(): number[] { return this.ids.slice(); }
    getTextureIndex(id: number): number { return this.rows.has(id) ? this.ids.indexOf(id) : this.base.getTextureIndex(id); }
    isSmall(id: number): boolean { return this.rows.has(id) ? this.rows.get(id)!.size <= 64 : this.base.isSmall(id); }
    isSd(id: number): boolean { return this.rows.has(id) || this.base.isSd(id); }
    isSoftwareTexture(id: number): boolean {
        const row = this.rows.get(id);
        return row ? row.softwareTexture ?? true : this.base.isSoftwareTexture?.(id) ?? this.base.isSd(id);
    }
    isTransparent(id: number): boolean { return this.rows.get(id)?.transparent ?? this.base.isTransparent(id); }
    isAlphaMasked(id: number): boolean {
        const row = this.rows.get(id);
        return row ? row.transparent && row.material.alphaCutOff > 0 && row.color?.effect !== 1
            : this.base.isAlphaMasked?.(id) ?? false;
    }
    getAverageHsl(id: number): number { return this.rows.get(id)?.averageHsl ?? this.base.getAverageHsl(id); }
    getAnimationUv(id: number): [number, number] {
        const row = this.rows.get(id);
        return row ? [row.material.animU, row.material.animV] : this.base.getAnimationUv(id);
    }
    getMaterial(id: number) {
        const row = this.rows.get(id);
        return row ? { ...row.material, ...(row.color ? { color: { grayBlend: row.color.grayBlend,
            brightness: row.color.brightness, paletteGamma: 0.7 } } : {}), alphaIsCoverage: row.color?.effect !== 1 }
            : this.base.getMaterial(id);
    }
    getFrameCount(id: number): number { return this.rows.get(id)?.material.frameCount ?? this.base.getFrameCount(id); }
    getPixelsArgb(id: number, size: number, flipH: boolean, brightness: number, frame = 0): Int32Array {
        const row = this.rows.get(id);
        if (!row) return this.base.getPixelsArgb(id, size, flipH, brightness, frame);
        let source = this.pixels.get(id);
        if (!source) {
            const bytes = decodeVisualBytes(row.pixels, this.readFile);
            if (bytes.byteLength !== row.size * row.size * 4) throw new Error(`Invalid visual texture ${id}`);
            const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
            source = new Int32Array(row.size * row.size);
            for (let i = 0; i < source.length; i++) source[i] = view.getInt32(i * 4, typeof row.pixels === "string" || row.pixels.byteOrder !== "big");
            this.pixels.set(id, source);
        }
        const out = new Int32Array(size * size);
        const gamma = new Uint8Array(256);
        for (let i = 0; i < 256; i++) gamma[i] = Math.min(255, Math.pow(i / 256, brightness) * 256);
        for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
            const sx = Math.min(row.size - 1, Math.floor((flipH ? size - 1 - x : x) * row.size / size));
            const sy = Math.min(row.size - 1, Math.floor(y * row.size / size));
            const color = source[sy * row.size + sx];
            out[y * size + x] = (color & 0xff000000) | (gamma[color >>> 16 & 255] << 16) | (gamma[color >>> 8 & 255] << 8) | gamma[color & 255];
        }
        return out;
    }
    getPixelsRgb(id: number, size: number, flipH: boolean, brightness: number, frame = 0): Int32Array {
        return this.rows.has(id) ? this.getPixelsArgb(id, size, flipH, brightness, frame) : this.base.getPixelsRgb(id, size, flipH, brightness, frame);
    }
}
