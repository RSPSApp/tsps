import { SampledAnimationRegistry } from "../../custom/animations/SampledAnimationRegistry";
import { interpolationKey, type ActorInterpolation } from "../../rs/model/seq/FrameInterpolation";
/**
 * DynamicNpcAnimLoader - Builds dynamic NPC sequence metadata and current-frame geometry on demand.
 *
 * OSRS applies NPC sequences at render time. We mirror that by resolving the
 * current posed model when needed rather than baking whole sequences into a
 * persistent GPU buffer.
 */
import { NpcModelLoader } from "../../rs/config/npctype/NpcModelLoader";
import { NpcType } from "../../rs/config/npctype/NpcType";
import { NpcTypeLoader } from "../../rs/config/npctype/NpcTypeLoader";
import { SeqType } from "../../rs/config/seqtype/SeqType";
import { SeqTypeLoader } from "../../rs/config/seqtype/SeqTypeLoader";
import { VarManager } from "../../rs/config/vartype/VarManager";
import { Model } from "../../rs/model/Model";
import { ModelLoader } from "../../rs/model/ModelLoader";
import { SeqFrameLoader } from "../../rs/model/seq/SeqFrameLoader";
import { SkeletalSeqLoader } from "../../rs/model/skeletal/SkeletalSeqLoader";
import { TextureLoader } from "../../rs/texture/TextureLoader";
import { prepareTriangleCorners } from "../buffer/MapTriangleCorners";
import { SceneBuffer } from "../buffer/SceneBuffer";
import type { HdOptions } from "../../game/plugins/hd/HdConfig";
import { actorVertexStride, buildActorNormalData, type ActorNormalData, type ActorVertexStride } from "../buffer/ActorNormals";
import { packedActorBounds, type ActorBounds } from "../ActorVisibility";
import type { AnimationFrames } from "../AnimationFrames";
import { isGroupMissingError } from "../../rs/cache/js5/GroupMissingError";
import { measureNpcGroundContact, type NpcGroundContact } from "./NpcGroundContact";
import { CustomModelRegistry } from "../../custom/items/CustomModelRegistry";
import { hdAuthoredFaceProfileIndex } from "../../game/plugins/hd/HdFaceOverrides";
import { hdVoidNpcProfile } from "../../game/plugins/hd/HdVoidMaterial";

export interface DynamicNpcSequenceMeta {
    key: string;
    npcTypeId: number;
    seqId: number;
    frameLengths: number[];
    frameCount: number;
    skeletal: boolean;
}

export interface DynamicNpcFrameGeometry {
    stride: ActorVertexStride;
    key: string;
    npcTypeId: number;
    seqId: number;
    frameId: number;
    overlaySeqId?: number;
    overlayFrameId?: number;
    opaqueVertices: Uint8Array;
    opaqueIndices: Int32Array;
    alphaVertices: Uint8Array;
    alphaIndices: Int32Array;
    approxBytes: number;
    bounds?: ActorBounds;
    snowContact?: NpcGroundContact;
}

export type NpcFrameRequest = Parameters<DynamicNpcAnimLoader["getFrameGeometry"]>;

export function npcBaseFrameRequest(npcTypeId: number, faceProfile?: number): NpcFrameRequest {
    const request: NpcFrameRequest = [npcTypeId, -1, 0];
    if (faceProfile !== undefined) request[6] = faceProfile;
    return request;
}

type AppearanceInputs = readonly [id: number, modelIds: unknown, recolorFrom: unknown, recolorTo: unknown,
    retextureFrom: unknown, retextureTo: unknown, ambient: number, contrast: number, widthScale: number, heightScale: number];

/**
 * Appearance keys by type object and face profile, with the fields each was built from. Every
 * frame asks for each NPC's key, so it is built again only when a field is replaced (a new id, a
 * new model or recolour array) or the profile is new; the HD profile tables are static.
 */
const appearanceKeys = new WeakMap<NpcType, Map<number, { inputs: AppearanceInputs; key: string }>>();

export function npcAppearanceKey(type: NpcType, faceProfile = hdAuthoredFaceProfileIndex("npc", type.id)): string {
    let byProfile = appearanceKeys.get(type);
    if (!byProfile) appearanceKeys.set(type, (byProfile = new Map()));
    const cached = byProfile.get(faceProfile);
    const inputs = cached?.inputs;
    if (inputs && inputs[0] === type.id && inputs[1] === type.modelIds && inputs[2] === type.recolorFrom &&
        inputs[3] === type.recolorTo && inputs[4] === type.retextureFrom && inputs[5] === type.retextureTo &&
        inputs[6] === type.ambient && inputs[7] === type.contrast && inputs[8] === type.widthScale &&
        inputs[9] === type.heightScale) return cached.key;
    const key = JSON.stringify([type.modelIds, type.recolorFrom, type.recolorTo,
        type.retextureFrom, type.retextureTo, type.ambient, type.contrast,
        type.widthScale, type.heightScale, faceProfile, hdVoidNpcProfile(type.id)]);
    byProfile.set(faceProfile, { key, inputs: [type.id, type.modelIds, type.recolorFrom, type.recolorTo,
        type.retextureFrom, type.retextureTo, type.ambient, type.contrast, type.widthScale, type.heightScale] });
    return key;
}

const CACHE_CONFIG = {
    /** Cap dynamic current-frame geometry cache to a bounded CPU budget. */
    MAX_GEOMETRY_BYTES: 16 * 1024 * 1024,
    MAX_WORKING_SET_BYTES: 128 * 1024 * 1024,
    EVICTION_HISTORY: 4096,
} as const;

export class DynamicNpcAnimLoader {
    revision = 0;
    collectSnowContact = false;
    private npcModelLoader: NpcModelLoader | undefined;
    private textureIdIndexMap: Map<number, number> | undefined;
    private seqMetaCache = new Map<string, DynamicNpcSequenceMeta>();
    private geomCache = new Map<string, DynamicNpcFrameGeometry>();
    private geomCacheBytes = 0;
    private geomCacheBudget = CACHE_CONFIG.MAX_GEOMETRY_BYTES;
    private readonly evictedGeometryKeys = new Set<string>();
    private geometryTypes = new Map<string, number>();
    private nextGeometryTypeId = 0;
    private geometryTypeCache = new WeakMap<NpcType, number>();
    private readonly modelAppearances = new Map<number, string>();
    private contentContext?: string;
    private contextKey?: string;
    private readonly contextInputs = {
        textures: -1, customModels: "", models: -1, revision: -1,
        removeVertexSnapping: false, preserveVanillaNormals: false, collectSnowContact: false,
    };
    private readonly sceneBuffers = new Map<ActorVertexStride, SceneBuffer>();

    constructor(
        private npcTypeLoader: NpcTypeLoader | undefined,
        private modelLoader: ModelLoader | undefined,
        private textureLoader: TextureLoader | undefined,
        private seqTypeLoader: SeqTypeLoader | undefined,
        private seqFrameLoader: SeqFrameLoader | undefined,
        private skeletalSeqLoader: SkeletalSeqLoader | undefined,
        private varManager: VarManager | undefined,
        existingModelLoader?: NpcModelLoader,
        private readonly readHdGeometryOptions?: () => Partial<Pick<HdOptions, "removeVertexSnapping" | "preserveVanillaNormals">> | undefined,
        readonly hdpsMountIdentity?: string,
    ) {
        this.npcModelLoader = existingModelLoader;
        this.initLoader();
    }

    private initLoader(): void {
        if (this.npcModelLoader) return;
        if (
            this.npcTypeLoader &&
            this.modelLoader &&
            this.textureLoader &&
            this.seqTypeLoader &&
            this.seqFrameLoader &&
            this.varManager
        ) {
            this.npcModelLoader = new NpcModelLoader(
                this.npcTypeLoader,
                this.modelLoader,
                this.textureLoader,
                this.seqTypeLoader,
                this.seqFrameLoader,
                this.skeletalSeqLoader,
                this.varManager,
            );
        }
    }

    setTextureIdIndexMap(map: Map<number, number>): void {
        this.clear();
        this.textureIdIndexMap = map;
    }

    actorVertexStride(model: Model): ActorVertexStride { return actorVertexStride(model, this.hdpsMountIdentity !== undefined); }

    getTextureIdIndexMap(): Map<number, number> | undefined { return this.textureIdIndexMap; }

    get removeVertexSnapping(): boolean { return this.readHdGeometryOptions?.()?.removeVertexSnapping === true; }
    get preserveVanillaNormals(): boolean { return this.readHdGeometryOptions?.()?.preserveVanillaNormals === true; }
    private get geometryOptionsKey(): string {
        return (this.contextInputs.preserveVanillaNormals ? ":vanilla-normals" : "") +
            (this.collectSnowContact ? ":snow-contact" : "");
    }

    getContextKey(): string {
        // Read for every actor every frame: the strings are rebuilt only when an input changes.
        const textures = this.textureIdIndexMap?.size ?? 0;
        const customModels = `${CustomModelRegistry.revision}:${SampledAnimationRegistry.revision}`;
        const models = (this.modelLoader ?? this.npcModelLoader?.modelLoader)?.revision ?? 0;
        const inputs = this.contextInputs;
        const options = this.readHdGeometryOptions?.();
        const removeVertexSnapping = options?.removeVertexSnapping === true;
        const preserveVanillaNormals = options?.preserveVanillaNormals === true;
        if (
            this.contextKey !== undefined &&
            inputs.textures === textures &&
            inputs.customModels === customModels &&
            inputs.models === models &&
            inputs.removeVertexSnapping === removeVertexSnapping &&
            inputs.preserveVanillaNormals === preserveVanillaNormals &&
            inputs.collectSnowContact === this.collectSnowContact &&
            inputs.revision === this.revision
        ) {
            return this.contextKey;
        }
        const content = `${textures}:${customModels}:${models}`;
        if (this.contentContext !== undefined && this.contentContext !== content) this.clear();
        this.contentContext = content;
        inputs.textures = textures;
        inputs.customModels = customModels;
        inputs.models = models;
        inputs.revision = this.revision;
        inputs.removeVertexSnapping = removeVertexSnapping;
        inputs.preserveVanillaNormals = preserveVanillaNormals;
        inputs.collectSnowContact = this.collectSnowContact;
        this.contextKey = `${this.revision}:${content}${removeVertexSnapping ? ":precise" : ""}${this.geometryOptionsKey}` +
            (this.hdpsMountIdentity ? `:hdps:${this.hdpsMountIdentity}` : "");
        return this.contextKey;
    }

    getCachedGeometry(key: string): DynamicNpcFrameGeometry | undefined {
        const geometry = this.geomCache.get(key);
        if (geometry) this.promoteGeometryEntry(key, geometry);
        return geometry;
    }

    adoptGeometry(geometry: DynamicNpcFrameGeometry): void {
        // A recurring animation whose working set exceeds the initial budget
        // otherwise rebuilds the same mesh on every loop. Grow only on measured
        // eviction/rebuild cycles, retaining an absolute bound and exact poses.
        if (this.evictedGeometryKeys.delete(geometry.key)) {
            this.geomCacheBudget = Math.min(CACHE_CONFIG.MAX_WORKING_SET_BYTES, this.geomCacheBudget * 2);
        }
        this.geomCacheBytes -= this.geomCache.get(geometry.key)?.approxBytes ?? 0;
        this.geomCache.set(geometry.key, geometry);
        this.geomCacheBytes += geometry.approxBytes;
        this.evictGeometryEntriesIfNeeded();
    }

    /** Transfer ownership out of a worker cache without leaving detached buffers cached. */
    takeGeometry(key: string): DynamicNpcFrameGeometry | undefined {
        const geometry = this.geomCache.get(key);
        if (geometry) { this.geomCache.delete(key); this.geomCacheBytes -= geometry.approxBytes; }
        return geometry;
    }

    getAsyncPoseRequest(...request: NpcFrameRequest) {
        this.getContextKey();
        if (!this.isReady()) return undefined;
        const resolved = this.resolveFrameRequest(...request);
        const type = resolved?.resolvedNpcType ?? this.getResolvedNpcType(request[0]);
        if (!type) return undefined;
        const sequence = resolved ? this.seqTypeLoader?.load(request[1]) : undefined;
        const normalized: NpcFrameRequest = resolved ? [type.id, request[1], resolved.normalizedFrame, request[3] ?? -1,
            resolved.normalizedOverlayFrame, resolved.interpolation] : npcBaseFrameRequest(type.id);
        if (request[6] !== undefined) normalized[6] = request[6];
        return { key: resolved?.key ?? `${this.geometryTypeKey(type, request[6])}:base${this.geometryOptionsKey}`, appearance: npcAppearanceKey(type, request[6]),
            frameCount: sequence ? this.getFrameCount(sequence) : 0,
            request: normalized };
    }

    isReady(): boolean {
        return !!(this.npcModelLoader && this.textureLoader && this.textureIdIndexMap);
    }

    getSequenceMeta(npcTypeId: number, seqId: number): DynamicNpcSequenceMeta | undefined {
        this.getContextKey();
        if (seqId < 0 || !this.isReady()) {
            return undefined;
        }

        const npcType = this.getResolvedNpcType(npcTypeId);
        if (!npcType) {
            return undefined;
        }

        const key = `${npcType.id}:${seqId}`;
        const cached = this.seqMetaCache.get(key);
        if (cached) {
            return cached;
        }

        const seqType = this.seqTypeLoader?.load(seqId);
        if (!seqType) {
            return undefined;
        }

        const frameCount = this.getFrameCount(seqType);
        if (frameCount <= 0) {
            return undefined;
        }

        // Validate that this NPC model can actually be resolved for the sequence
        // before the renderer commits to the dynamic path.
        const validationModel = this.npcModelLoader?.getModel(npcType, seqId, 0);
        if (!validationModel) {
            return undefined;
        }

        const meta: DynamicNpcSequenceMeta = {
            key,
            npcTypeId: npcType.id | 0,
            seqId: seqId | 0,
            frameLengths: this.getFrameLengths(seqType, frameCount),
            frameCount,
            skeletal: seqType.isSkeletalSeq(),
        };
        this.seqMetaCache.set(key, meta);
        return meta;
    }

    getFrameGeometry(
        npcTypeId: number,
        seqId: number,
        frameId: number,
        overlaySeqId: number = -1,
        overlayFrameId: number = -1,
        interpolation?: ActorInterpolation,
        faceProfile?: number,
    ): DynamicNpcFrameGeometry | undefined {
        const request = this.resolveFrameRequest(npcTypeId, seqId, frameId, overlaySeqId, overlayFrameId, interpolation, faceProfile);
        if (!request) return undefined;
        const { resolvedNpcType, normalizedFrame, normalizedOverlayFrame, key } = request;
        interpolation = request.interpolation;
        const cached = this.geomCache.get(key);
        if (cached) {
            this.promoteGeometryEntry(key, cached);
            return cached.npcTypeId === resolvedNpcType.id
                ? cached : { ...cached, npcTypeId: resolvedNpcType.id };
        }

        if (
            !this.isSequenceFrameReady(seqId, normalizedFrame) ||
            (overlaySeqId >= 0 &&
                !this.isSequenceFrameReady(overlaySeqId, normalizedOverlayFrame))
        ) {
            return undefined;
        }

        const model = this.npcModelLoader?.getModel(
            resolvedNpcType,
            seqId,
            normalizedFrame,
            overlaySeqId | 0,
            normalizedOverlayFrame | 0,
            interpolation,
            request.removeVertexSnapping,
        );
        if (!model) {
            return undefined;
        }

        return this.cacheModelGeometry(
            key,
            resolvedNpcType.id | 0,
            seqId | 0,
            normalizedFrame | 0,
            model,
            faceProfile,
            overlaySeqId >= 0 ? overlaySeqId | 0 : undefined,
            overlaySeqId >= 0 ? normalizedOverlayFrame | 0 : undefined,
        );
    }

    /** The same normalized pose identity used by the CPU cache, without building its mesh. */
    getFrameGeometryKey(...request: Parameters<DynamicNpcAnimLoader["getFrameGeometry"]>): string | undefined {
        return this.resolveFrameRequest(...request)?.key;
    }

    /** Shared rest model/sequence implementation for label poses; the model remains immutable. */
    getModelLoader(): NpcModelLoader | undefined { return this.npcModelLoader; }

    peekBaseModel(npcTypeId: number): Model | undefined {
        this.getContextKey();
        const type = this.getResolvedNpcType(npcTypeId);
        if (type) this.getGeometryTypeId(type);
        return type ? this.npcModelLoader?.modelCache.get(type.id) : undefined;
    }

    getGpuPoseSource(...request: NpcFrameRequest) {
        const resolved = this.resolveFrameRequest(...request);
        if (!resolved || !this.isSequenceFrameReady(request[1], resolved.normalizedFrame) ||
            ((request[3] ?? -1) >= 0 && !this.isSequenceFrameReady(request[3]!, resolved.normalizedOverlayFrame))) return undefined;
        const npcType = resolved.resolvedNpcType;
        const models = this.npcModelLoader?.modelCache;
        if (!models?.has(npcType.id) && !this.npcModelLoader?.getModel(npcType, -1, -1)) return undefined;
        const baseModel = models?.get(npcType.id);
        if (!baseModel) return undefined;
        return { key: `${this.getContextKey()}:${resolved.key}`, baseKey: `${this.getContextKey()}:${this.geometryTypeKey(npcType, request[6])}:base`, npcType, baseModel,
            interpolation: resolved.interpolation, removeVertexSnapping: resolved.removeVertexSnapping,
            frameId: resolved.normalizedFrame,
            overlayFrameId: resolved.normalizedOverlayFrame, faceProfile: request[6] };
    }

    private resolveFrameRequest(
        npcTypeId: number,
        seqId: number,
        frameId: number,
        overlaySeqId = -1,
        overlayFrameId = -1,
        interpolation?: ActorInterpolation,
        faceProfile?: number,
    ) {
        this.getContextKey();
        if (!this.isReady() || seqId < 0) {
            return undefined;
        }

        const sequence = this.seqTypeLoader?.load(seqId);
        const frameCount = sequence ? this.getFrameCount(sequence) : 0;
        if (frameCount <= 0) {
            return undefined;
        }

        const resolvedNpcType = this.getResolvedNpcType(npcTypeId);
        if (!resolvedNpcType) {
            return undefined;
        }

        const normalizedFrame =
            Math.max(0, frameId | 0) % frameCount;
        const normalizedOverlayFrame = Math.max(0, overlayFrameId | 0);
        const overlayKey =
            overlaySeqId >= 0 ? `:${overlaySeqId | 0}:${normalizedOverlayFrame | 0}` : "";
        if (interpolation) {
            const ready = (id: number, blend: ActorInterpolation["base"]) =>
                blend?.next !== undefined && !this.isSequenceFrameReady(id, blend.next)
                    ? { next: undefined, alpha: 0 } : blend;
            interpolation = { base: ready(seqId, interpolation.base), overlay: ready(overlaySeqId, interpolation.overlay) };
        }
        const removeVertexSnapping = this.contextInputs.removeVertexSnapping;
        const precisionKey = removeVertexSnapping ? ":precise" : "";
        const key = `${this.geometryTypeKey(resolvedNpcType, faceProfile)}:${seqId}:${normalizedFrame}${interpolationKey(interpolation)}${overlayKey}${precisionKey}${this.geometryOptionsKey}`;
        return { resolvedNpcType, normalizedFrame, normalizedOverlayFrame, interpolation, removeVertexSnapping, key };
    }

    private isSequenceFrameReady(seqId: number, frameId: number): boolean {
        const seqType = this.seqTypeLoader?.load(seqId | 0);
        if (!seqType) return false;
        if (SampledAnimationRegistry.isSampledSequence(seqType)) return true;
        if (seqType.isSkeletalSeq()) {
            return !!this.skeletalSeqLoader?.load(seqType.skeletalId);
        }
        const ids = seqType.frameIds;
        if (!ids?.length) return false;
        return !!this.seqFrameLoader?.load(ids[Math.max(0, frameId | 0) % ids.length] | 0);
    }

    getStaticSnowContact(anim: AnimationFrames): NpcGroundContact | undefined {
        if (!this.collectSnowContact || anim.staticNpcTypeId === undefined) return undefined;
        if (anim.npcSnowContact === undefined) {
            try {
                const type = this.npcTypeLoader?.load(anim.staticNpcTypeId);
                const model = type && this.npcModelLoader?.getModel(type, -1, -1);
                if (!model) return undefined;
                anim.npcSnowContact = measureNpcGroundContact(model) ?? null;
            } catch (error) {
                if (!isGroupMissingError(error)) throw error;
            }
        }
        return anim.npcSnowContact ?? undefined;
    }

    getBaseGeometry(npcTypeId: number, faceProfile?: number): DynamicNpcFrameGeometry | undefined {
        this.getContextKey();
        if (!this.isReady()) return undefined;

        const resolvedNpcType = this.getResolvedNpcType(npcTypeId);
        if (!resolvedNpcType) return undefined;

        const key = `${this.geometryTypeKey(resolvedNpcType, faceProfile)}:base${this.geometryOptionsKey}`;
        const cached = this.geomCache.get(key);
        if (cached) {
            this.promoteGeometryEntry(key, cached);
            return cached.npcTypeId === resolvedNpcType.id
                ? cached : { ...cached, npcTypeId: resolvedNpcType.id };
        }

        const model = this.npcModelLoader?.getModel(resolvedNpcType, -1, -1);
        if (!model) return undefined;

        return this.cacheModelGeometry(key, resolvedNpcType.id | 0, -1, 0, model, faceProfile);
    }

    private cacheModelGeometry(
        key: string,
        npcTypeId: number,
        seqId: number,
        frameId: number,
        model: Model,
        faceProfile?: number,
        overlaySeqId?: number,
        overlayFrameId?: number,
    ): DynamicNpcFrameGeometry {
        const actorNormals = buildActorNormalData(model, this.npcModelLoader?.modelCache.get(npcTypeId) ?? model,
            this.contextInputs.preserveVanillaNormals);
        const stride = this.actorVertexStride(model);
        const opaque = this.buildGeometry(model, false, actorNormals, npcTypeId, stride, faceProfile);
        const alpha = this.buildGeometry(model, true, actorNormals, npcTypeId, stride, faceProfile);
        const entry: DynamicNpcFrameGeometry = {
            key,
            stride,
            npcTypeId,
            seqId,
            frameId,
            overlaySeqId,
            overlayFrameId,
            opaqueVertices: opaque.vertices,
            opaqueIndices: opaque.indices,
            alphaVertices: alpha.vertices,
            alphaIndices: alpha.indices,
            bounds: packedActorBounds(opaque.vertices, alpha.vertices, stride),
            snowContact: this.collectSnowContact ? measureNpcGroundContact(model) : undefined,
            approxBytes:
                opaque.vertices.byteLength +
                opaque.indices.byteLength +
                alpha.vertices.byteLength +
                alpha.indices.byteLength,
        };

        this.adoptGeometry(entry);
        return entry;
    }

    clear(): void {
        this.revision++;
        this.npcModelLoader?.modelCache.clear();
        this.modelAppearances.clear();
        this.seqMetaCache.clear();
        this.geomCache.clear();
        this.geomCacheBytes = 0;
        this.geomCacheBudget = CACHE_CONFIG.MAX_GEOMETRY_BYTES;
        this.evictedGeometryKeys.clear();
        this.geometryTypes.clear();
        this.geometryTypeCache = new WeakMap();
        this.sceneBuffers.clear();
    }

    getStats(): {
        sequenceMetaEntries: number;
        geometryEntries: number;
        geometryBytes: number;
        geometryBudgetBytes: number;
        topEntries: Array<{ key: string; approxBytes: number }>;
    } {
        return {
            sequenceMetaEntries: this.seqMetaCache.size,
            geometryEntries: this.geomCache.size,
            geometryBytes: this.geomCacheBytes,
            geometryBudgetBytes: this.geomCacheBudget,
            topEntries: Array.from(this.geomCache.values())
                .sort((a, b) => b.approxBytes - a.approxBytes || a.key.localeCompare(b.key))
                .slice(0, 8)
                .map((entry) => ({ key: entry.key, approxBytes: entry.approxBytes })),
        };
    }

    logStats(reason: string = "manual"): void {
        const stats = this.getStats();
        console.log(
            `[DynamicNpcAnimLoader] ${reason}: ` +
                `sequenceMetaEntries=${stats.sequenceMetaEntries}, ` +
                `geometryEntries=${stats.geometryEntries}, ` +
                `geometryBytes=${stats.geometryBytes}`,
        );
        for (const entry of stats.topEntries) {
            console.log(
                `[DynamicNpcAnimLoader] top geometry ${entry.key}: approxBytes=${entry.approxBytes}`,
            );
        }
    }

    /** Identical appearances share poses and GPU keys, while NPC identity stays per instance. */
    getGeometryTypeId(type: NpcType): number {
        // Include authored face metadata in addition to the cached model's appearance.
        const key = npcAppearanceKey(type);
        const previous = this.modelAppearances.get(type.id);
        if (previous !== undefined && previous !== key) this.clear();
        this.modelAppearances.set(type.id, key);
        const cached = this.geometryTypeCache.get(type);
        if (cached !== undefined) return cached;
        let id = this.geometryTypes.get(key);
        if (id === undefined) {
            id = ++this.nextGeometryTypeId;
            this.geometryTypes.set(key, id);
        }
        this.geometryTypeCache.set(type, id);
        return id;
    }

    private geometryTypeKey(type: NpcType, faceProfile?: number): string {
        const id = this.getGeometryTypeId(type);
        return faceProfile === undefined || faceProfile === hdAuthoredFaceProfileIndex("npc", type.id)
            ? `${id}` : `${id}@${faceProfile}`;
    }

    getResolvedNpcType(npcTypeId: number): NpcType | undefined {
        let type = this.npcTypeLoader?.load(npcTypeId);
        for (let remaining = 32; type?.transforms && remaining > 0; remaining--) {
            type = type.transform(this.varManager!, this.npcTypeLoader!) ?? undefined;
        }
        return type?.transforms ? undefined : type;
    }

    private getFrameCount(seqType: SeqType): number {
        if (seqType.isSkeletalSeq()) {
            return Math.max(0, seqType.getSkeletalDuration() | 0);
        }
        return Math.max(0, seqType.frameIds?.length ?? 0);
    }

    private getFrameLengths(seqType: SeqType, frameCount: number): number[] {
        if (seqType.isSkeletalSeq()) {
            return new Array(frameCount).fill(1);
        }

        const lengths = new Array<number>(frameCount);
        for (let i = 0; i < frameCount; i++) {
            lengths[i] = seqType.getFrameLength(this.seqFrameLoader!, i) | 0;
        }
        return lengths;
    }

    private buildGeometry(
        model: Model,
        transparent: boolean,
        actorNormals: ActorNormalData,
        npcTypeId: number,
        stride: ActorVertexStride,
        faceProfile?: number,
    ): { vertices: Uint8Array; indices: Int32Array } {
        if (!this.textureLoader || !this.textureIdIndexMap) {
            return {
                vertices: new Uint8Array(0),
                indices: new Int32Array(0),
            };
        }

        let sceneBuf = this.sceneBuffers.get(stride);
        if (!sceneBuf) {
            sceneBuf = SceneBuffer.forActors(
                this.textureLoader,
                this.textureIdIndexMap,
                Math.max(16, (model.verticesCount | 0) + 16),
                stride,
            );
            this.sceneBuffers.set(stride, sceneBuf);
        }

        this.resetSceneBuf(sceneBuf);
        sceneBuf.addModelAnimFrame(model, transparent, actorNormals, false, npcTypeId, "npc", undefined, faceProfile);

        const geometry = {
            vertices: new Uint8Array(sceneBuf.vertexBuf.byteArray()),
            indices: sceneBuf.indices.slice(),
        };
        prepareTriangleCorners(geometry, stride);
        return geometry;
    }

    private resetSceneBuf(sceneBuf: SceneBuffer): void {
        sceneBuf.vertexBuf.offset = 0;
        sceneBuf.vertexBuf.vertexIndices.clear();
        sceneBuf.indices.length = 0;
        sceneBuf.usedTextureIds.clear();
    }

    private promoteGeometryEntry(key: string, entry: DynamicNpcFrameGeometry): void {
        this.geomCache.delete(key);
        this.geomCache.set(key, entry);
    }

    private evictGeometryEntriesIfNeeded(): void {
        while (this.geomCacheBytes > this.geomCacheBudget && this.geomCache.size > 1) {
            const oldestKey = this.geomCache.keys().next().value as string | undefined;
            if (!oldestKey) {
                break;
            }
            const oldest = this.geomCache.get(oldestKey);
            this.geomCache.delete(oldestKey);
            this.evictedGeometryKeys.add(oldestKey);
            if (this.evictedGeometryKeys.size > CACHE_CONFIG.EVICTION_HISTORY) {
                this.evictedGeometryKeys.delete(this.evictedGeometryKeys.values().next().value!);
            }
            if (!oldest) {
                continue;
            }
            this.geomCacheBytes = Math.max(0, this.geomCacheBytes - oldest.approxBytes);
        }
    }
}
