import { updateGearVisuals } from "../../../custom/items/GearVisualRuntime";
import { resolveHeightSamplePlaneForLocal } from "../../../game/scene/PlaneResolver";
import type { Frustum } from "../../../game/Frustum";
import { actorBoundsVisible, type ActorBounds } from "../../ActorVisibility";
import { actorMaterialOffset, ACTOR_NATIVE_AMBIENT_FLAGS_OFFSET, ACTOR_NATIVE_NORMAL_OFFSET, ACTOR_VERTEX_STRIDE, NATIVE_ACTOR_VERTEX_STRIDE, type ActorVertexStride } from "../../buffer/ActorNormals";
import { VertexBuffer } from "../../buffer/VertexBuffer";
import { recordNpcSnowContact, type NpcGroundContact, type SnowActorSubmissions } from "../../npc/NpcGroundContact";
import type { IProjectileManager } from "../../../game/interfaces/IProjectileManager";
import type { OsrsClient } from "../../../game/OsrsClient";
import type { ActorMutation } from "../../../game/ecs/ActorMutation";
import { getClientCycle } from "../../../network/ServerConnection";
import type { PlayerSpotAnimationEvent } from "../../../game/sync/PlayerSyncTypes";
import type { NpcSpotAnimationEvent, WorldSpotAnimationEvent } from "../../../game/GameRenderer";
import { BridgePlaneStrategy } from "../../../game/scene/PlaneResolver";
import { sampleActorHeightForWorldTile } from "../../../game/scene/BridgeHeightSampler";
import { getMapSquareId } from "../../../rs/map/MapFileIndex";
import type { SdMapData } from "../../loader/SdMapData";
import { MAX_TEXTURES, RENDER_CONSTANTS } from "../../render/constants";
import { GPU_SHADER_STAGE, SCENE_DEPTH_FORMAT, SCENE_UNIFORM_BYTES } from "../bindings";
import { resolveWebGPURenderDistance } from "../frameConfig";
import { createScenePipeline, withSampleCount, type ScenePipeline } from "../multisample";
import type { WebGPUMapSquare } from "../WebGPUMapSquare";
import type { WebGPURenderer } from "../WebGPURenderer";
import type { WorldResources } from "../WorldResources";
import type { WebGPUSceneExtension } from "../sceneExtension";
import {
    ACTOR_DEPTH_FRAGMENT_ENTRY,
    ACTOR_FRAGMENT_ENTRY,
    ACTOR_MASK_FRAGMENT_ENTRY,
    actorVertexEntry,
    createActorShaderModule,
    type ActorKind,
} from "../shaders/actor.wgsl";
import { ActorGfxRuntime } from "./actorGfx";
import { dispatchGfxFrameSounds, type GfxSoundOwner } from "../../gfx/GfxFrameSounds";
import {
    ACTOR_MAX,
    ActorDataTexture,
    ActorGeometryCache,
    MapActorUniforms,
    POSE_ROWS,
    POSE_WIDTH,
    type GpuGeometry,
    type ActorPose,
} from "./actorGpu";
import { POSE_FLOATS_PER_LABEL } from "../../player/LabelPose";
import {
    ActorDataWriter,
    ActorTileSelection,
    getRenderPlayersForMap,
    getNpcGeometryRequest,
    packNpcActorData,
    packPlayerActorData,
    packProjectileActorData,
    packWorldGfxActorData,
    resolveUnbatchedNpcGeometry,
    updateNpcClientAnimations,
    updateDeckNpcClientAnimations,
} from "./actorPacking";
import { PlayerPoseGeometry, type PosedActorGeometry } from "./actorPlayers";
import { NpcPoseGeometry } from "./actorNpcs";
import { DynamicNpcAnimLoader, type NpcFrameRequest, type DynamicNpcFrameGeometry } from "../../npc/DynamicNpcAnimLoader";
import { AsyncNpcPoseCache } from "../../npc/AsyncNpcPoseCache";
import { getNpcPriorityGeometry, getPainterIndices, hasMixedPriorities, usesNpcPriorityPass } from "../../npc/NpcPriorityPass";
import { graphicAgeMs, TILE_GFX_LIFT_UNITS, type GfxInstance, type GfxManager } from "../../gfx/GfxManager";
import type { GfxCache } from "../../gfx/GfxCache";
import { resolveGfxFaceProfile, type GfxAttachment } from "../../gfx/GfxFaceScope";
import { resolveLiveNpcFaceProfile, resolveNpcFaceProfile } from "../../npc/NpcFaceScope";

/** Actor model clearance, same constant the WebGL renderer uses (npc offset is its negation). */
const ACTOR_GROUND_CLEARANCE_MODEL_UNITS = -10;
const NPC_MODEL_Y_OFFSET = -ACTOR_GROUND_CLEARANCE_MODEL_UNITS;
const PLAYER_MODEL_Y_OFFSET = ACTOR_GROUND_CLEARANCE_MODEL_UNITS;

/** Actor geometry LRU: several hundred animated frames fit this budget. */
const ACTOR_GEOMETRY_CACHE_ENTRIES = 2048;

type ActorPipelineVariant = { extended: ScenePipeline; depth?: ScenePipeline };
type PipelinePair = [ScenePipeline, ScenePipeline];

function actorVertexLayouts(kind: ActorKind, stride: ActorVertexStride, authored: boolean): GPUVertexBufferLayout[] {
    const attributes: GPUVertexAttribute[] = [
        { shaderLocation: 0, offset: 0, format: "uint32x4" },
        { shaderLocation: 3, offset: 16, format: "uint32" },
    ];
    if (stride === NATIVE_ACTOR_VERTEX_STRIDE) {
        attributes.push(
            { shaderLocation: 4, offset: ACTOR_NATIVE_NORMAL_OFFSET, format: "uint32" },
            { shaderLocation: 5, offset: ACTOR_NATIVE_AMBIENT_FLAGS_OFFSET, format: "uint32" },
        );
    }
    if (authored) attributes.push({
        shaderLocation: VertexBuffer.AUTHORED_MATERIAL_LOCATION, offset: actorMaterialOffset(stride), format: "uint32",
    });
    const buffers: GPUVertexBufferLayout[] = [{ arrayStride: stride, attributes }];
    if (kind === "player" || kind === "npc") {
        buffers.push({ arrayStride: 4, attributes: [{ shaderLocation: 1, offset: 0, format: "uint32" }] });
    }
    return buffers;
}

interface ActorDrawItem {
    /** The base pipeline; extended/depth twins are looked up from it. */
    pipeline: ScenePipeline;
    geometry: GpuGeometry;
    entry: number;
    priorityPass?: boolean;
    cosmetic?: boolean;
    /** A player's ECS index, for the Shader Effects silhouette. */
    playerPid?: number;
    gearTextureIds?: readonly number[];
    /** A visible NPC body's ECS index, absent for cosmetic and fully faded models. */
    npcEcsId?: number;
    npcContact?: NpcGroundContact;
    npcLift?: number;
}

interface MapActorState {
    id: number;
    uniforms: MapActorUniforms;
    opaque: ActorDrawItem[];
    alpha: ActorDrawItem[];
    /** Absolute actor-data indices for actor-attached GFX lookups. */
    npcByEcsId: Map<number, number>;
    playerByPid: Map<number, number>;
}

/**
 * WebGPU actor rendering (stage 3): NPCs, players via the CPU pose path, spot animations and
 * projectiles. Wire-up points match the WebGL renderer's renderOpaqueActorPass /
 * renderTransparentNpcPass / renderTransparentPlayerPass.
 *
 * Deviations from the WebGL path:
 * - The WebGPU map stream loads squares with `loadNpcs: false`, so there is no baked per-map
 *   NPC geometry; every NPC goes through DynamicNpcAnimLoader current-frame geometry.
 * - Instances and first-person arm rendering are not ported (instanceActive is false under
 *   WebGPU). World entity decks are: their actors are packed from the ECS worldViewId
 *   (packDeckActors) and placed by the map's deck transform. Player frame sounds play from
 *   PlayerAnimController, for every renderer.
 */
export class WebGPUActors {
    readonly stats = { npcCandidates: 0, npcBoundsTests: 0, npcsCulled: 0,
        playerCandidates: 0, playerBoundsTests: 0, playersCulled: 0 };
    private shadow: Frustum | null | undefined = null;
    private readonly npcPoseMetrics = new Map<string, Pick<DynamicNpcFrameGeometry, "bounds" | "snowContact">>();
    private readonly writer = new ActorDataWriter();
    private readonly mapStates = new Map<number, MapActorState>();
    private readonly frameMaps: MapActorState[] = [];
    private readonly tileSelection = new ActorTileSelection();

    private world?: WorldResources;
    private textureIdIndexMap = new Map<number, number>();
    private actorData?: ActorDataTexture;
    private geometry?: ActorGeometryCache;
    private priorityGeometry?: ActorGeometryCache;
    private gfx?: ActorGfxRuntime;
    private playerPose?: PlayerPoseGeometry;
    private playerVisible?: (geometry: PosedActorGeometry) => boolean;
    private playerCull?: { map: WebGPUMapSquare; dataIndex: number; modelYOffset: number; pid: number };
    private dynamicNpcLoader?: DynamicNpcAnimLoader;
    private npcPose?: NpcPoseGeometry;
    private asyncNpcPoses?: AsyncNpcPoseCache;
    private readonly npcPoseMutation = (event: ActorMutation) => {
        if (event.kind === "despawn") this.asyncNpcPoses?.forgetActor(event.index);
    };
    private lastUpdateTimeSec = -1;
    /** Client-cycle accounting, mirroring the WebGL frame's pendingClientTicks. */
    private hasClientTickBaseline = false;
    private lastClientTick = 0;
    private pendingClientTicks = 0;

    private actorUniformLayout?: GPUBindGroupLayout;
    private actorDataLayout?: GPUBindGroupLayout;
    /** Base pipelines per kind: [opaque, alpha]. Draw items record the base pipeline. */
    private readonly pipelines = new Map<ActorKind, PipelinePair>();
    private readonly nativePipelines = new Map<ActorKind, PipelinePair>();
    /** Base pipeline -> its scene-extension twin and depth twin (see ../sceneExtension.ts). */
    private readonly variants = new Map<ScenePipeline, ActorPipelineVariant>();
    private readonly providerVariants = new Map<WebGPUSceneExtension, Map<ScenePipeline, ActorPipelineVariant>>();
    private readonly providerPriorityPasses = new Map<WebGPUSceneExtension, Map<ScenePipeline, PipelinePair>>();
    private posePipelines = new Set<ScenePipeline>();
    /** Base player pipeline -> the same vertex stage writing a coverage mask (Shader Effects aura). */
    private readonly maskPipelines = new Map<ScenePipeline, GPURenderPipeline>();
    private maskPipelineLayout?: GPUPipelineLayout;
    /** The base actor shader modules ([opaque, alpha]); they already hold the mask fragment entry. */
    private readonly baseModules = new Map<ActorVertexStride, GPUShaderModule[]>();
    private maskPipelinesPending = false;
    /**
     * Base pipeline -> its painter-pass twins ([colour without depth writes, depth only]): the
     * museum lizard's opaque NPC mesh, and translucent graphics that mix priorities (r241
     * Model's depthSorted mode).
     */
    private readonly priorityPasses = new Map<ScenePipeline, {
        base: [ScenePipeline, ScenePipeline];
        extended?: [ScenePipeline, ScenePipeline];
    }>();
    /** This frame's GPU actor poses: pose key -> pose texture row, packed into poseUpload. */
    private readonly poseRows = new Map<string, ActorPose>();
    private readonly poseUpload = new Float32Array(POSE_ROWS * POSE_WIDTH * 4);
    private poseTexels = 0;

    constructor(protected readonly renderer: WebGPURenderer) {}

    async init(): Promise<void> {
        const renderer = this.renderer;
        const world = (renderer as unknown as { world?: WorldResources }).world;
        if (!world) {
            console.warn("[webgpu] actors init before world resources exist");
            return;
        }
        this.world = world;
        const device = renderer.device;
        const client = renderer.osrsClient;

        this.textureIdIndexMap = this.buildTextureIdIndexMap(client);
        this.actorUniformLayout = device.createBindGroupLayout({
            label: "webgpu actor uniforms layout",
            entries: [
                {
                    binding: 0,
                    visibility: GPU_SHADER_STAGE.VERTEX,
                    buffer: { type: "read-only-storage", minBindingSize: 128 },
                },
                {
                    binding: 1,
                    visibility: GPU_SHADER_STAGE.VERTEX,
                    texture: { sampleType: "sint", viewDimension: "2d-array" },
                },
            ],
        });
        this.actorDataLayout = device.createBindGroupLayout({
            label: "webgpu actor data layout",
            entries: [
                {
                    binding: 0,
                    visibility: GPU_SHADER_STAGE.VERTEX | GPU_SHADER_STAGE.FRAGMENT,
                    texture: { sampleType: "uint", viewDimension: "2d" },
                },
                {
                    binding: 1,
                    visibility: GPU_SHADER_STAGE.VERTEX,
                    texture: { sampleType: "unfilterable-float", viewDimension: "2d" },
                },
            ],
        });
        this.actorData = new ActorDataTexture(device, this.actorDataLayout, "webgpu actor data");
        this.geometry = new ActorGeometryCache(device, ACTOR_GEOMETRY_CACHE_ENTRIES);
        this.priorityGeometry = new ActorGeometryCache(device, 64);

        // GPUBindGroup has no getLayout(); build group-equivalent layouts for the renderer's
        // existing scene and world-texture bind groups instead.
        const sceneCompatLayout = device.createBindGroupLayout({
            label: "webgpu actor scene compat layout",
            entries: [
                {
                    binding: 0,
                    visibility: GPU_SHADER_STAGE.VERTEX | GPU_SHADER_STAGE.FRAGMENT,
                    buffer: { type: "uniform", minBindingSize: SCENE_UNIFORM_BYTES },
                },
            ],
        });
        const worldTexturesCompatLayout = device.createBindGroupLayout({
            label: "webgpu actor world textures compat layout",
            entries: [
                {
                    binding: 0,
                    visibility: GPU_SHADER_STAGE.VERTEX | GPU_SHADER_STAGE.FRAGMENT,
                    texture: { sampleType: "float", viewDimension: "2d-array" },
                },
                {
                    binding: 1,
                    visibility: GPU_SHADER_STAGE.VERTEX | GPU_SHADER_STAGE.FRAGMENT,
                    texture: { sampleType: "uint", viewDimension: "2d" },
                },
                {
                    binding: 2,
                    visibility: GPU_SHADER_STAGE.VERTEX | GPU_SHADER_STAGE.FRAGMENT,
                    texture: { sampleType: "float", viewDimension: "2d-array" },
                },
                {
                    binding: 3,
                    visibility: GPU_SHADER_STAGE.VERTEX | GPU_SHADER_STAGE.FRAGMENT,
                    texture: { sampleType: "sint", viewDimension: "2d-array" },
                },
                {
                    binding: 4,
                    visibility: GPU_SHADER_STAGE.VERTEX | GPU_SHADER_STAGE.FRAGMENT,
                    texture: { sampleType: "float", viewDimension: "2d-array" },
                },
                {
                    binding: 5,
                    visibility: GPU_SHADER_STAGE.VERTEX | GPU_SHADER_STAGE.FRAGMENT,
                    sampler: { type: "filtering" },
                },
            ],
        });
        const pipelineLayout = device.createPipelineLayout({
            label: "webgpu actor pipeline layout",
            bindGroupLayouts: [
                sceneCompatLayout,
                worldTexturesCompatLayout,
                this.actorUniformLayout,
                this.actorDataLayout,
            ],
        });

        // Every provider gets compatible actor pipelines. Draw items retain the shared base
        // pipeline, so changing the active provider does not rebuild actor geometry or rows.
        const providers = world.extensionResources.map(resource => ({
            extension: resource.extension,
            depthPipelines: resource.depthPipelines,
            pipelineLayout: device.createPipelineLayout({
                label: "webgpu actor extended pipeline layout",
                bindGroupLayouts: [sceneCompatLayout, resource.texturesLayout, this.actorUniformLayout!, this.actorDataLayout!],
            }),
        }));
        type Mode = "base" | "extended" | "depth";
        const blend: GPUBlendState = {
            color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha", operation: "add" },
            alpha: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha", operation: "add" },
        };
        const kinds: { kind: ActorKind; cullMode: GPUCullMode }[] = [
            { kind: "npc", cullMode: "back" },
            { kind: "gfx", cullMode: "none" },
            { kind: "projectile", cullMode: "none" },
            { kind: "player", cullMode: "back" },
        ];
        const actorModules = new Map<WebGPUSceneExtension | undefined, Map<string, GPUShaderModule>>();
        const createPipelines = (
            stride: ActorVertexStride, alpha: boolean, mode: Mode,
            priorityPass?: "color" | "depth", provider?: typeof providers[number],
        ) => {
            const extension = provider?.extension;
            const depth = mode === "depth";
            const native = stride === NATIVE_ACTOR_VERTEX_STRIDE;
            // The priority variants share the ordinary pass's shader for each layout.
            let modules = actorModules.get(extension);
            if (!modules) actorModules.set(extension, (modules = new Map()));
            const moduleKey = `${alpha}|${mode}|${stride}`;
            let module = modules.get(moduleKey);
            if (!module) {
                module = createActorShaderModule(device, {
                    alpha, ext: mode === "base" ? undefined : extension!.shaders, depth, native,
                });
                modules.set(moduleKey, module);
            }
            if (mode === "base" && !priorityPass) {
                const modules = this.baseModules.get(stride) ?? [];
                modules[alpha ? 1 : 0] = module;
                this.baseModules.set(stride, modules);
            }
            const out = new Map<ActorKind, ScenePipeline>();
            for (const { kind, cullMode } of kinds) {
                // Painter passes: opaque NPCs (the lizard) and translucent graphics only.
                if (priorityPass && kind !== (alpha ? "gfx" : "npc")) continue;
                const buffers = actorVertexLayouts(kind, stride, extension?.shaders.actor.materialAttribute === true);
                out.set(kind, createScenePipeline(device, {
                    label: `webgpu actor ${kind}${alpha ? " alpha" : ""} ${mode}${priorityPass ? ` priority ${priorityPass}` : ""}${native ? " native" : ""}`,
                    layout: mode === "base" ? pipelineLayout : provider!.pipelineLayout,
                    vertex: { module, entryPoint: actorVertexEntry(kind, depth), buffers },
                    fragment: depth
                        ? { module, entryPoint: ACTOR_DEPTH_FRAGMENT_ENTRY, targets: [] }
                        : {
                              module,
                              entryPoint: ACTOR_FRAGMENT_ENTRY,
                              targets: [
                                  {
                                      format:
                                          mode === "extended"
                                              ? extension!.sceneColorFormat ?? renderer.format
                                              : renderer.format,
                                      // NPCs blend in the opaque pass too: a fading NPC's opaque faces carry its fade.
                                      blend: alpha || kind === "npc" ? blend : undefined,
                                      writeMask: priorityPass === "depth" ? 0 : undefined,
                                  },
                              ],
                          },
                    primitive: {
                        topology: "triangle-list",
                        // Cull opaque projectile backfaces while keeping translucent glow shells two-sided.
                        cullMode: kind === "projectile" && !alpha ? "back" : cullMode,
                        frontFace: "ccw",
                    },
                    depthStencil: {
                        format: depth ? extension!.depthFormat ?? SCENE_DEPTH_FORMAT : SCENE_DEPTH_FORMAT,
                        depthWriteEnabled: priorityPass !== "color",
                        depthCompare: "less-equal",
                    },
                }));
            }
            return out;
        };

        this.pipelines.clear();
        this.nativePipelines.clear();
        this.baseModules.clear();
        this.variants.clear();
        this.providerVariants.clear();
        this.providerPriorityPasses.clear();
        this.posePipelines.clear();
        this.priorityPasses.clear();
        const hdpsMountIdentity = client.loadedCache?.pluginCaches?.get("hdps")?.identity;
        const strides: ActorVertexStride[] = [ACTOR_VERTEX_STRIDE];
        if (hdpsMountIdentity !== undefined) strides.push(NATIVE_ACTOR_VERTEX_STRIDE);
        for (const stride of strides) {
            const pipelines = stride === ACTOR_VERTEX_STRIDE ? this.pipelines : this.nativePipelines;
            for (const alpha of [false, true]) {
                for (const [kind, pipeline] of createPipelines(stride, alpha, "base")) {
                    const pair = pipelines.get(kind) ?? ([] as unknown as PipelinePair);
                    pair[alpha ? 1 : 0] = pipeline;
                    pipelines.set(kind, pair);
                    if (kind === "player" || kind === "npc") this.posePipelines.add(pipeline);
                }
            }
            for (const [index, provider] of providers.entries()) {
                const variants = this.providerVariants.get(provider.extension) ??
                    (index === 0 ? this.variants : new Map<ScenePipeline, ActorPipelineVariant>());
                this.providerVariants.set(provider.extension, variants);
                for (const alpha of [false, true]) {
                    const extended = createPipelines(stride, alpha, "extended", undefined, provider);
                    const depth = provider.depthPipelines ? createPipelines(stride, alpha, "depth", undefined, provider) : undefined;
                    for (const [kind, pair] of pipelines) {
                        variants.set(pair[alpha ? 1 : 0], { extended: extended.get(kind)!, depth: depth?.get(kind) });
                        if (kind === "player" || kind === "npc") {
                            this.posePipelines.add(extended.get(kind)!);
                            if (depth) this.posePipelines.add(depth.get(kind)!);
                        }
                    }
                }
            }

            for (const [kind, alpha] of [["npc", false], ["gfx", true]] as const) {
                const passes = (provider?: typeof providers[number]): PipelinePair => [
                    createPipelines(stride, alpha, provider ? "extended" : "base", "color", provider).get(kind)!,
                    createPipelines(stride, alpha, provider ? "extended" : "base", "depth", provider).get(kind)!,
                ];
                const pipeline = pipelines.get(kind)![alpha ? 1 : 0];
                const basePasses = { base: passes(), extended: undefined as PipelinePair | undefined };
                this.priorityPasses.set(pipeline, basePasses);
                for (const [index, provider] of providers.entries()) {
                    const byPipeline = this.providerPriorityPasses.get(provider.extension) ?? new Map<ScenePipeline, PipelinePair>();
                    const pair = passes(provider);
                    byPipeline.set(pipeline, pair);
                    this.providerPriorityPasses.set(provider.extension, byPipeline);
                    if (index === 0) basePasses.extended = pair;
                }
            }
        }
        this.maskPipelineLayout = pipelineLayout;

        const loader = new DynamicNpcAnimLoader(
            client.npcTypeLoader,
            client.modelLoader,
            client.textureLoader,
            client.seqTypeLoader,
            client.seqFrameLoader,
            client.loaderFactory?.getSkeletalSeqLoader?.(),
            client.varManager,
            undefined,
            () => client.clientPlugins.hdSettings?.(),
            hdpsMountIdentity,
        );
        loader.setTextureIdIndexMap(this.textureIdIndexMap);
        this.dynamicNpcLoader = loader;
        this.npcPose = new NpcPoseGeometry(client, loader, this.textureIdIndexMap);
        client.npcEcs.mutationListeners.add(this.npcPoseMutation);

        this.gfx = new ActorGfxRuntime(
            renderer,
            world,
            this.textureIdIndexMap,
            (map) => getRenderPlayersForMap(client, map, this.tileSelection),
            (map, ecsId) => (this.tileSelection.shouldRenderNpc(client, map, ecsId) && this.renderer.interactionHost.shouldRenderNpcFromMap(map, ecsId)),
        );

        this.playerPose = new PlayerPoseGeometry(
            client,
            this.textureIdIndexMap,
            world.loadedTextureIds,
            (textures) => world.uploadMapTextures(textures),
        );
    }

    /**
     * Rebuilds the atlas texture id map exactly as WorldResources.create does. The map is
     * private there and this module may only read its public API.
     */
    private buildTextureIdIndexMap(client: OsrsClient): Map<number, number> {
        const map = new Map<number, number>();
        try {
            const textureLoader = client.textureLoader;
            if (!textureLoader) return map;
            const textureIds = textureLoader
                .getTextureIds()
                .filter((id) => textureLoader.isSd(id))
                .slice(0, MAX_TEXTURES - 1);
            for (let i = 0; i < textureIds.length; i++) {
                map.set(textureIds[i], i + 1);
            }
        } catch {}
        return map;
    }

    update(timeSec: number, shadow?: Frustum | null): void {
        const world = this.world;
        if (!world) return;
        const client = this.renderer.osrsClient;
        if (this.dynamicNpcLoader) this.dynamicNpcLoader.collectSnowContact = !!this.renderer.frameSnowActors;
        this.setNpcPoseWorkerEnabled(client.clientPlugins.hdSettings?.()?.asyncModelProcessing !== false);
        this.shadow = shadow;
        const stats = this.stats;
        stats.npcCandidates = stats.npcBoundsTests = stats.npcsCulled = 0;
        stats.playerCandidates = stats.playerBoundsTests = stats.playersCulled = 0;
        const deltaSec =
            this.lastUpdateTimeSec >= 0 ? Math.min(1, Math.max(0, timeSec - this.lastUpdateTimeSec)) : 0;
        this.lastUpdateTimeSec = timeSec;

        // Same order as the WebGL frame: projectiles advance before actor data is packed;
        // GfxManager.update() runs once per frame, and NPC animation tracks step on client
        // ticks before their geometry is resolved below.
        this.gfx?.projectiles.update(deltaSec * 1000);
        this.gfx?.manager.update();
        this.geometry?.beginFrame();
        this.priorityGeometry?.beginFrame();
        this.stepNpcClientAnimations();
        // One winner per occupied tile for this frame, built before any actor is packed.
        this.tileSelection.ensureForFrame(
            this.renderer.osrsClient,
            this.renderer.stats.frameCount | 0,
            this.renderer.mapManager.visibleMaps,
        );

        const writer = this.writer;
        writer.reset();
        this.poseRows.clear();
        this.poseTexels = 0;
        this.frameMaps.length = 0;
        for (const state of this.mapStates.values()) {
            state.opaque.length = 0;
            state.alpha.length = 0;
        }

        this.gfx?.manager.resetWorldBindings();

        const cullTile = this.getCullTile();
        const renderDistanceTiles = this.resolveRenderDistanceTiles();

        const visible = this.renderer.mapManager.visibleMaps;
        const cosmeticMaps = new Map<number, WebGPUMapSquare>();
        for (let i = 0; i < visible.length; i++) {
            const map = visible[i];
            const state = this.mapStates.get(getMapSquareId(map.mapX, map.mapY));
            if (!state) continue;
            const deck = this.renderer.worldEntityForMap(map);
            state.uniforms.reset();
            state.uniforms.setWorldEntityTransform(deck?.transform);
            state.npcByEcsId.clear();
            state.playerByPid.clear();
            // A world entity deck lives in its own coordinates (far from its drawn position),
            // so the world-tile cull never applies to it.
            if (!deck && !this.isMapWithinRenderDistance(map, cullTile, renderDistanceTiles)) {
                continue;
            }
            this.packMapNpcs(state, map);
            this.packMapPlayers(state, map);
            if (deck) {
                // Before attached GFX: its lookups read this state's actor maps.
                this.packDeckActors(state, map, deck.entityIndex, deck.overlay.deckHeight ?? 0);
            }
            this.packMapProjectiles(state, map);
            this.packMapWorldGfx(state, map);
            this.packMapAttachedGfx(state, map);
            this.frameMaps.push(state);
            cosmeticMaps.set(getMapSquareId(map.mapX, map.mapY), map);
        }

        // Cosmetic actors allocate only after every authoritative actor and GFX.
        for (const npc of client.clientPlugins.cosmeticNpcs?.() ?? []) {
            const id = getMapSquareId(Math.floor(npc.x / 64), Math.floor(npc.y / 64));
            const map = cosmeticMaps.get(id);
            if (!map) continue;
            const state = this.mapStates.get(id);
            if (!state) continue;
            this.packCosmeticNpc(state, map, npc);
        }
        for (const state of this.frameMaps) state.uniforms.flush();

        // Zero the padding texels so stale actors from previous frames never leak in.
        const rows = Math.max(1, Math.ceil((writer.count * 2) / 16));
        const paddedU16 = rows * 16 * 4;
        if (writer.data.length < paddedU16) {
            const next = new Uint16Array(paddedU16);
            next.set(writer.data);
            writer.data = next;
        }
        writer.data.fill(0, writer.count * 8, paddedU16);
        this.actorData?.update(this.renderer.device, writer.data, writer.count);
        this.actorData?.updatePoses(this.renderer.device, this.poseUpload, this.poseTexels, this.poseRows);
    }

    drawOpaque(pass: GPURenderPassEncoder, snowActors?: SnowActorSubmissions | null): void {
        this.draw(pass, false, false, snowActors);
    }

    drawAlpha(pass: GPURenderPassEncoder, snowActors?: SnowActorSubmissions | null): void {
        this.draw(pass, true, false, snowActors);
    }

    /**
     * Replays this frame's actor draws through the scene extension's depth pipelines, opaque
     * then alpha (the WebGL drawActors order). The renderer has bound the depth-pass group(1).
     */
    drawDepth(pass: GPURenderPassEncoder): void {
        this.draw(pass, false, true);
        this.draw(pass, true, true);
    }

    /**
     * Draws one player's posed geometry as a coverage mask with the scene's camera, for the
     * Shader Effects prayer aura. Returns whether anything was drawn.
     */
    drawPlayerMask(pass: GPURenderPassEncoder, playerPid: number): boolean {
        const world = this.world;
        if (!world || !this.actorData || this.maskPipelines.size === 0) return false;
        pass.setBindGroup(0, world.sceneBindGroup);
        pass.setBindGroup(1, world.worldTextureBindGroup);
        pass.setBindGroup(3, this.actorData.bindGroup);
        let drew = false;
        for (const state of this.frameMaps) {
            if (!state.playerByPid.has(playerPid)) continue;
            const bindGroup = state.uniforms.bindGroupFor();
            if (!bindGroup) continue;
            pass.setBindGroup(2, bindGroup);
            for (const items of [state.opaque, state.alpha]) {
                for (const item of items) {
                    if (item.playerPid !== playerPid) continue;
                    const pipeline = this.maskPipelines.get(item.pipeline);
                    if (!pipeline) continue;
                    pass.setPipeline(pipeline);
                    pass.setVertexBuffer(0, item.geometry.vertices);
                    pass.setVertexBuffer(1, item.geometry.labels ?? item.geometry.vertices);
                    pass.setIndexBuffer(item.geometry.indices, "uint32");
                    pass.drawIndexed(item.geometry.indexCount, 1, 0, 0, item.entry);
                    drew = true;
                }
            }
        }
        return drew;
    }

    /**
     * Whether the player silhouette can be drawn yet. The first call starts building the mask
     * pipelines (the player pipelines' twins: the same vertex stage as the scene draw, writing
     * coverage into a single-sampled r8 target) off the frame, so showing the aura for the first time
     * does not hitch; until they are ready the aura uses its generic figure.
     */
    playerMaskReady(): boolean {
        if (this.maskPipelines.size > 0) return true;
        const device = this.renderer.device;
        if (this.maskPipelinesPending || !device || !this.maskPipelineLayout || !this.baseModules.size) return false;
        this.maskPipelinesPending = true;
        const layout = this.maskPipelineLayout;
        const builds = [...this.baseModules].flatMap(([stride, modules]) => modules.map(async (module, index) => {
            const alpha = index === 1;
            const base = this.pipelineFor("player", alpha, stride)!;
            const pipeline = await device.createRenderPipelineAsync({
                label: `webgpu actor player mask${alpha ? " alpha" : ""}${stride === NATIVE_ACTOR_VERTEX_STRIDE ? " native" : ""}`,
                layout,
                vertex: {
                    module,
                    entryPoint: actorVertexEntry("player"),
                    buffers: actorVertexLayouts("player", stride, false),
                },
                fragment: { module, entryPoint: ACTOR_MASK_FRAGMENT_ENTRY, targets: [{ format: "r8unorm" }] },
                primitive: { topology: "triangle-list", cullMode: "back", frontFace: "ccw" },
            });
            return [base, pipeline] as const;
        }));
        void Promise.all(builds)
            .then((pipelines) => {
                // Drop results from an earlier renderer generation.
                if (this.maskPipelineLayout !== layout) return;
                for (const [base, mask] of pipelines) this.maskPipelines.set(base, mask);
            })
            .catch((error) => console.warn("[webgpu] player mask pipelines unavailable", error))
            .finally(() => {
                this.maskPipelinesPending = false;
            });
        return false;
    }

    private pipelineFor(kind: ActorKind, alpha: boolean, stride: ActorVertexStride): ScenePipeline | undefined {
        const pipelines = stride === NATIVE_ACTOR_VERTEX_STRIDE ? this.nativePipelines : this.pipelines;
        return pipelines.get(kind)?.[alpha ? 1 : 0];
    }

    private draw(pass: GPURenderPassEncoder, alpha: boolean, depth: boolean,
        snowActors?: SnowActorSubmissions | null): void {
        const world = this.world;
        if (!world || !this.actorData) return;
        pass.setBindGroup(0, world.sceneBindGroup);
        const extended = depth || world.extensionActive;
        const providerVariants = this.providerVariants?.get(world.extension!) ?? this.variants;
        const providerPriorityPasses = this.providerPriorityPasses?.get(world.extension!);
        if (!depth) {
            pass.setBindGroup(1, extended ? world.extensionTextureBindGroup! : world.worldTextureBindGroup);
        }
        pass.setBindGroup(3, this.actorData.bindGroup);
        let boundPipeline: GPURenderPipeline | undefined;
        let boundGeometry: GpuGeometry | undefined;
        let boundLabels: GPUBuffer | undefined;
        const maps = this.frameMaps;
        for (let m = 0; m < maps.length; m++) {
            const state = alpha ? maps[maps.length - 1 - m] : maps[m];
            const items = alpha ? state.alpha : state.opaque;
            if (items.length === 0) continue;
            const bindGroup = state.uniforms.bindGroupFor();
            if (!bindGroup) continue;
            pass.setBindGroup(2, bindGroup);
            for (let i = 0; i < items.length; i++) {
                const item = items[i];
                if (depth && item.cosmetic) continue;
                const variants = extended ? providerVariants.get(item.pipeline) : undefined;
                const pipeline = depth ? variants?.depth : variants?.extended ?? item.pipeline;
                if (!pipeline) continue;
                let instances = 1;
                // Keep draw order: only adjacent opaque actors with consecutive records merge.
                if (!alpha && !item.priorityPass) {
                    while (i + 1 < items.length) {
                        const next = items[i + 1];
                        if (next.cosmetic !== item.cosmetic || next.priorityPass || next.pipeline !== item.pipeline || next.geometry !== item.geometry ||
                            next.entry !== item.entry + instances) break;
                        instances++;
                        i++;
                    }
                }
                const painter = !depth && item.priorityPass ? this.priorityPasses.get(item.pipeline) : undefined;
                const priorityPasses = painter
                    ? extended ? providerPriorityPasses?.get(item.pipeline) ?? painter.extended : painter.base
                    : undefined;
                const selected = withSampleCount(priorityPasses?.[0] ?? pipeline, depth ? 1 : world.sampleCount);
                if (selected !== boundPipeline) {
                    pass.setPipeline(selected);
                    boundPipeline = selected;
                }
                if (item.geometry !== boundGeometry) {
                    pass.setVertexBuffer(0, item.geometry.vertices);
                    pass.setIndexBuffer(item.geometry.indices, "uint32");
                    boundGeometry = item.geometry;
                }
                if (this.posePipelines.has(pipeline)) {
                    const labels = item.geometry.labels ?? item.geometry.vertices;
                    if (labels !== boundLabels) {
                        pass.setVertexBuffer(1, labels);
                        boundLabels = labels;
                    }
                }
                if (item.gearTextureIds) {
                    updateGearVisuals(world, this.renderer.osrsClient.textureLoader, item.gearTextureIds);
                }
                pass.drawIndexed(item.geometry.indexCount, instances, 0, 0, item.entry);
                if (snowActors && item.geometry.indexCount > 0) {
                    for (let j = i - instances + 1; j <= i; j++) {
                        const { playerPid, npcEcsId, npcContact, npcLift } = items[j];
                        if (playerPid !== undefined) snowActors.players.add(playerPid);
                        if (npcEcsId !== undefined && npcLift !== undefined && !snowActors.npcs.has(npcEcsId)) {
                            recordNpcSnowContact(snowActors.npcs, npcEcsId, npcContact, npcLift);
                        }
                    }
                }
                if (priorityPasses) {
                    // The first draw tests against scene depth. This draw updates depth only.
                    boundPipeline = withSampleCount(priorityPasses[1], world.sampleCount);
                    pass.setPipeline(boundPipeline);
                    pass.drawIndexed(item.geometry.indexCount, 1, 0, 0, item.entry);
                }
            }
        }
    }

    onMapAdded(map: WebGPUMapSquare, mapData: SdMapData): void {
        const device = this.renderer.device;
        if (!device || !this.actorUniformLayout) return;
        const id = getMapSquareId(map.mapX, map.mapY);
        this.mapStates.get(id)?.uniforms.destroy();
        this.mapStates.set(id, {
            id,
            uniforms: new MapActorUniforms(
                device,
                this.actorUniformLayout,
                mapData,
            ),
            opaque: [],
            alpha: [],
            npcByEcsId: new Map(),
            playerByPid: new Map(),
        });
    }

    onMapRemoved(mapX: number, mapY: number): void {
        const id = getMapSquareId(mapX, mapY);
        const state = this.mapStates.get(id);
        if (!state) return;
        state.uniforms.destroy();
        this.mapStates.delete(id);
    }

    getActorGraphic(kind: "player" | "npc", serverId: number): number {
        return this.gfx?.manager.getActorGraphic(kind, serverId) ?? -1;
    }
    getActorGfxManager():GfxManager|undefined { return this.gfx?.manager; }
    getActorGfxCache():GfxCache|undefined { return this.gfx?.cache; }

    registerSpotAnimation(event: PlayerSpotAnimationEvent): void {
        try {
            const manager = this.gfx?.manager;
            if (!manager) return;
            const serverId = event.serverId | 0;
            const spotId = event.spotId | 0;
            const slot = typeof event.slot === "number" ? (event.slot | 0) & 0xff : 0;
            if (spotId < 0) {
                manager.clearAttachedSlotPlayer(serverId, slot);
                return;
            }
            const offsetTiles = ((event.height ?? 0) | 0) / 128;
            manager.spawnAttachedToPlayer(
                spotId,
                serverId,
                offsetTiles !== 0 ? "offset" : "ground",
                offsetTiles !== 0 ? offsetTiles : undefined,
                false,
                event.startCycle | 0,
                slot,
            );
        } catch (error) {
            console.warn("[webgpu] registerSpotAnimation failed", error);
        }
    }

    clearNpcSpotAnimations(serverId: number): void {
        this.gfx?.manager.removeActorInstances("npc", serverId);
    }

    /** Port of overlays4.ts registerNpcSpotAnimation (spells, specials on an NPC target). */
    registerNpcSpotAnimation(event: NpcSpotAnimationEvent): void {
        try {
            const manager = this.gfx?.manager;
            if (!manager) return;
            const serverId = event.npcServerId | 0;
            const spotId = event.spotId | 0;
            const slot = typeof event.slot === "number" ? (event.slot | 0) & 0xff : 0;
            if (spotId < 0) {
                manager.clearAttachedSlotNpc(serverId, slot);
                return;
            }
            const offsetTiles = ((event.height ?? 0) | 0) / 128;
            manager.spawnAttachedToNpc(
                spotId,
                serverId,
                offsetTiles !== 0 ? "offset" : "ground",
                offsetTiles !== 0 ? offsetTiles : undefined,
                false,
                event.startCycle | 0,
                slot,
            );
        } catch (error) {
            console.warn("[webgpu] registerNpcSpotAnimation failed", error);
        }
    }

    /** Port of overlays4.ts registerWorldSpotAnimation (graphics anchored to a tile). */
    registerWorldSpotAnimation(event: WorldSpotAnimationEvent): number | undefined {
        try {
            const heightUnits = Number(event.height ?? 0) | 0;
            return this.gfx?.manager.spawnAtTile(
                event.spotId | 0,
                { x: event.tile.x | 0, y: event.tile.y | 0, level: event.tile.level ?? 0 },
                {
                    heightTiles: heightUnits !== 0 ? heightUnits / 128 : undefined,
                    startCycle: event.startCycle | 0,
                    loop: event.loop,
                },
            );
        } catch (error) {
            console.warn("[webgpu] registerWorldSpotAnimation failed", error);
        }
        return undefined;
    }

    killWorldSpotAnimation(id: number): void {
        this.gfx?.manager.kill(id);
    }

    getProjectileManager(): IProjectileManager | undefined {
        return this.gfx?.projectiles;
    }

    /** Custom animations or graphics changed: graphics and NPC poses are built again. */
    invalidateAnimations(): void {
        this.gfx?.clear();
        this.asyncNpcPoses?.invalidate();
        this.npcPose?.clear();
    }

    invalidateNpcDefinitions(): void {
        this.asyncNpcPoses?.invalidate();
        this.npcPoseMetrics.clear();
        this.npcPose?.clear();
        this.dynamicNpcLoader?.clear();
        // This cache remains usable after releasing its buffers. Player entries
        // are rebuilt too, so no draw can keep a retired shared buffer reference.
        this.geometry?.destroy();
        this.priorityGeometry?.destroy();
    }

    dispose(): void {
        this.renderer.osrsClient.npcEcs.mutationListeners.delete(this.npcPoseMutation);
        this.asyncNpcPoses?.dispose();
        this.asyncNpcPoses = undefined;
        for (const state of this.mapStates.values()) {
            state.uniforms.destroy();
        }
        this.mapStates.clear();
        this.frameMaps.length = 0;
        this.gfx?.projectiles.clear();
        this.gfx = undefined;
        this.maskPipelines.clear();
        this.pipelines.clear();
        this.nativePipelines.clear();
        this.variants.clear();
        this.providerVariants.clear();
        this.providerPriorityPasses.clear();
        this.priorityPasses.clear();
        this.posePipelines.clear();
        this.maskPipelineLayout = undefined;
        this.baseModules.clear();
        this.playerPose?.clear();
        this.playerPose = undefined;
        this.geometry?.destroy();
        this.geometry = undefined;
        this.priorityGeometry?.destroy();
        this.priorityGeometry = undefined;
        this.actorData?.destroy();
        this.actorData = undefined;
        this.npcPoseMetrics.clear();
        this.npcPose?.clear();
        this.npcPose = undefined;
        this.dynamicNpcLoader?.clear();
        this.dynamicNpcLoader = undefined;
    }

    // ── Packing ────────────────────────────────────────────────────────────────────────────────

    /**
     * Port of the WebGL tickPass NPC client update: accumulate authoritative client cycles into
     * pending ticks and advance every visible map's NPC facing and animation tracks by them.
     */
    private stepNpcClientAnimations(): void {
        const client = this.renderer.osrsClient;
        if (!client.isLoggedIn()) return;
        const clientTick = getClientCycle() | 0;
        if (!this.hasClientTickBaseline) {
            this.lastClientTick = clientTick;
            this.hasClientTickBaseline = true;
            this.pendingClientTicks = 0;
        } else {
            const deltaTicks = clientTick - this.lastClientTick;
            if (deltaTicks < 0) {
                this.lastClientTick = clientTick;
                this.pendingClientTicks = 0;
            } else if (deltaTicks > 0) {
                this.pendingClientTicks = Math.min(
                    RENDER_CONSTANTS.MAX_CLIENT_TICK_DEBT,
                    this.pendingClientTicks + deltaTicks,
                );
                this.lastClientTick = clientTick;
            }
        }
        if (this.pendingClientTicks <= 0) return;
        const ticks = Math.min(
            RENDER_CONSTANTS.MAX_CLIENT_TICKS_PER_FRAME,
            this.pendingClientTicks,
        );
        this.pendingClientTicks -= ticks;
        const visible = this.renderer.mapManager.visibleMaps;
        for (let i = 0; i < visible.length; i++) {
            updateNpcClientAnimations(client, visible[i], ticks);
        }
        updateDeckNpcClientAnimations(client, ticks);
    }

    private packMapNpcs(state: MapActorState, map: WebGPUMapSquare): void {
        const client = this.renderer.osrsClient;
        const ids = client.npcEcs.queryByMap(map.mapX, map.mapY);
        for (let i = 0; i < ids.length; i++) {
            const ecsId = ids[i] | 0;
            if (!this.tileSelection.shouldRenderNpc(client, map, ecsId) ||
                !this.renderer.interactionHost.shouldRenderNpcFromMap(map, ecsId)) continue;
            this.packNpc(state, map, ecsId, NPC_MODEL_Y_OFFSET);
        }
    }

    /** Packs one NPC's data, geometry and draw entries onto `map`'s state. */
    private packNpc(
        state: MapActorState,
        map: WebGPUMapSquare,
        ecsId: number,
        modelYOffset: number,
    ): void {
        const client = this.renderer.osrsClient;
        const loader = this.dynamicNpcLoader;
        if (!loader) return;
        this.stats.npcCandidates++;
        const dataIndex = packNpcActorData(client, this.writer, map, ecsId);
        if (dataIndex < 0) return;
        state.npcByEcsId.set(ecsId, dataIndex);

        let request: Parameters<DynamicNpcAnimLoader["getFrameGeometry"]> | undefined;
        let opaque: GpuGeometry | null | undefined;
        let alpha: GpuGeometry | null | undefined;
        let poseRow = -1;
        let priorityPass = false;
        let npcContact: NpcGroundContact | undefined;
        let faceProfile: number | undefined;
        try {
            faceProfile = resolveLiveNpcFaceProfile(loader, this.renderer, map, ecsId);
            request = getNpcGeometryRequest(client, ecsId);
            if (faceProfile !== undefined) request[6] = faceProfile;
            if (usesNpcPriorityPass(request[0]) && client.npcEcs.getWorldViewId(ecsId) < 0) {
                const geometry = loader.getFrameGeometry(...request);
                if (geometry) {
                    npcContact = geometry.snowContact;
                    const sorted = getNpcPriorityGeometry(geometry, client.camera.viewMatrix,
                        client.npcEcs.getRotation(ecsId));
                    opaque = this.priorityGeometry?.getOrCreate(sorted.key, sorted.opaqueVertices, sorted.opaqueIndices, sorted.stride) ?? null;
                    alpha = this.geometry?.getOrCreate(`${geometry.key}|a`, geometry.alphaVertices, geometry.alphaIndices, geometry.stride) ?? null;
                    priorityPass = !!opaque;
                }
            }
            const posed = priorityPass ? undefined : this.npcPose?.resolve(request, !!this.world?.extensionActive,
                !!this.renderer.frameSnowActors);
            if (posed?.matrices) poseRow = this.poseRowFor(posed.poseKey!, posed.matrices);
            if (posed && poseRow >= 0) {
                npcContact = posed.snowContact;
                opaque = this.geometry?.getOrCreate(posed.key + "|o", posed.opaqueVertices, posed.opaqueIndices, posed.stride, posed.opaqueLabels) ?? null;
                alpha = this.geometry?.getOrCreate(posed.key + "|a", posed.alphaVertices, posed.alphaIndices, posed.stride, posed.alphaLabels) ?? null;
            } else if (!priorityPass) {
                const key = this.getNpcCpuKey(request, ecsId);
                if (key) {
                    const metrics = this.npcPoseMetrics.get(key);
                    npcContact = metrics?.snowContact;
                    const bounds = metrics?.bounds;
                    if (bounds) {
                        this.stats.npcBoundsTests++;
                        if (!this.actorVisible(bounds, map, dataIndex, -modelYOffset,
                            (client.npcEcs.getWorldViewId(ecsId) | 0) >= 0)) {
                            this.stats.npcsCulled++;
                            return;
                        }
                    }
                    opaque = this.geometry?.get(`${key}|o`);
                    alpha = this.geometry?.get(`${key}|a`);
                }
            }
        } catch {
            if (!request) {
                request = [client.npcEcs.getNpcTypeId(ecsId) | 0, -1, 0];
                if (faceProfile !== undefined) request[6] = faceProfile;
            }
        }
        // The smaller CPU pose cache may evict a mesh whose two GPU passes are still resident.
        if (opaque === undefined || alpha === undefined || (!opaque && !alpha)) {
            poseRow = -1;
            if (!request) return;
            const geometry = this.getNpcCpuGeometry(request, ecsId);
            if (geometry) {
                npcContact = geometry.snowContact;
                this.npcPoseMetrics.delete(geometry.key);
                this.npcPoseMetrics.set(geometry.key, { bounds: geometry.bounds, snowContact: npcContact });
                if (this.npcPoseMetrics.size > ACTOR_GEOMETRY_CACHE_ENTRIES) {
                    this.npcPoseMetrics.delete(this.npcPoseMetrics.keys().next().value!);
                }
                opaque = this.geometry?.getOrCreate(`${geometry.key}|o`, geometry.opaqueVertices, geometry.opaqueIndices, geometry.stride);
                alpha = this.geometry?.getOrCreate(`${geometry.key}|a`, geometry.alphaVertices, geometry.alphaIndices, geometry.stride);
            } else {
                const key = this.asyncNpcPoses?.getFallbackKey(request, ecsId);
                if (!key || !this.hasResidentNpcPose(key)) return;
                opaque = this.geometry?.get(`${key}|o`);
                alpha = this.geometry?.get(`${key}|a`);
                npcContact = this.npcPoseMetrics.get(key)?.snowContact;
            }
        }
        const timeLoaded = map.timeLoaded;
        const npcEcsId = (this.writer.data[dataIndex * 8 + 6] & 0xff) < 255 ? ecsId : undefined;
        const npcLift = modelYOffset + ((this.writer.data[dataIndex * 8 + 7] << 16) >> 16);
        let entry: number | undefined;
        const opaquePipeline = opaque && this.pipelineFor("npc", false, opaque.stride);
        if (opaque && opaquePipeline) {
            state.opaque.push({
                pipeline: opaquePipeline,
                geometry: opaque,
                priorityPass,
                npcEcsId,
                npcContact,
                npcLift,
                entry: entry ??= this.actorEntry(
                    state,
                    map,
                    timeLoaded,
                    modelYOffset,
                    dataIndex,
                    0,
                    0,
                    0,
                    poseRow,
                ),
            });
        }
        const alphaPipeline = alpha && this.pipelineFor("npc", true, alpha.stride);
        if (alpha && alphaPipeline) {
            state.alpha.push({
                pipeline: alphaPipeline,
                geometry: alpha,
                npcEcsId,
                npcContact,
                npcLift,
                entry: entry ??= this.actorEntry(
                    state,
                    map,
                    timeLoaded,
                    modelYOffset,
                    dataIndex,
                    0,
                    0,
                    0,
                    poseRow,
                ),
            });
        }
    }

    get geometryGpuBytes(): number {
        return (this.geometry?.geometryGpuBytes ?? 0) + (this.priorityGeometry?.geometryGpuBytes ?? 0);
    }

    private packCosmeticNpc(state: MapActorState, map: WebGPUMapSquare,
        npc: import("../../../game/plugins/ScenePresentation").CosmeticNpc): void {
        if (this.writer.count >= ACTOR_MAX) return;
        const request: Parameters<DynamicNpcAnimLoader["getFrameGeometry"]> = [npc.typeId, npc.seqId, npc.frameId];
        const faceProfile = resolveNpcFaceProfile(this.dynamicNpcLoader, this.renderer, map,
            npc.typeId, Math.floor(npc.x), Math.floor(npc.y), npc.plane);
        if (faceProfile !== undefined) request[6] = faceProfile;
        let posed: ReturnType<NpcPoseGeometry["resolve"]>, poseRow = -1;
        // Eligible classic animations keep one rest mesh on the GPU and update shared label matrices.
        // Unsupported animations and HD normals use the existing asynchronous mesh fallback.
        if (npc.seqId >= 0) try {
            posed = this.npcPose?.resolve([npc.typeId, npc.seqId, npc.frameId, -1, 0,
                { base: { next: npc.frameId, alpha: 0 } }, faceProfile], !!this.world?.extensionActive);
            if (posed?.matrices) poseRow = this.poseRowFor(posed.poseKey!, posed.matrices);
        } catch {}
        const geometry = poseRow >= 0 ? posed! : this.getNpcCpuGeometry(request);
        const fallbackKey = !geometry ? this.asyncNpcPoses?.getFallbackKey(request) : undefined;
        if (!geometry && !fallbackKey) return;
        const dataIndex = this.writer.alloc();
        if (dataIndex < 0) return;
        this.writer.writeZero(dataIndex);
        const o = dataIndex * 8;
        this.writer.data[o] = Math.round((npc.x - map.getRenderBaseTileX()) * 128);
        this.writer.data[o + 1] = Math.round((npc.y - map.getRenderBaseTileY()) * 128);
        // No server interaction id is written for a cosmetic actor.
        const plane = resolveHeightSamplePlaneForLocal(map, npc.plane, Math.floor(npc.x) & 63, Math.floor(npc.y) & 63);
        this.writer.data[o + 2] = plane | (npc.rotation << 2);
        const entry = this.actorEntry(state, map, map.timeLoaded, NPC_MODEL_Y_OFFSET, dataIndex, 0, 0, 0, poseRow);
        for (const alpha of [false, true]) {
            const gpu = geometry ? this.geometry?.getOrCreate(`${geometry.key}|${alpha ? "a" : "o"}`,
                alpha ? geometry.alphaVertices : geometry.opaqueVertices, alpha ? geometry.alphaIndices : geometry.opaqueIndices,
                geometry.stride, poseRow >= 0 ? (alpha ? posed!.alphaLabels : posed!.opaqueLabels) : undefined)
                : this.geometry?.get(`${fallbackKey}|${alpha ? "a" : "o"}`);
            const pipeline = gpu && this.pipelineFor("npc", alpha, gpu.stride);
            if (gpu && pipeline) (alpha ? state.alpha : state.opaque).push({ pipeline, geometry: gpu, entry, cosmetic: true });
        }
    }

    private hasResidentNpcPose(key: string): boolean {
        const opaque = this.geometry?.get(`${key}|o`);
        const alpha = this.geometry?.get(`${key}|a`);
        return opaque !== undefined && alpha !== undefined && !!(opaque || alpha);
    }

    private setNpcPoseWorkerEnabled(enabled: boolean): void {
        const loader = this.dynamicNpcLoader;
        if (!loader) return;
        if (enabled) {
            this.asyncNpcPoses ??= new AsyncNpcPoseCache(loader, this.renderer.osrsClient.workerPool,
                key => this.hasResidentNpcPose(key));
        } else if (this.asyncNpcPoses) {
            this.asyncNpcPoses.dispose();
            this.asyncNpcPoses = undefined;
        }
    }

    private getNpcCpuKey(request: NpcFrameRequest, ecsId: number): string | undefined {
        if (this.asyncNpcPoses) return this.asyncNpcPoses.getKey(request, ecsId);
        const loader = this.dynamicNpcLoader;
        const pose = loader?.getAsyncPoseRequest(...request);
        return loader && pose ? `sync-npc:${loader.revision}:${pose.key}` : undefined;
    }

    private getNpcCpuGeometry(request: NpcFrameRequest, ecsId?: number) {
        if (this.asyncNpcPoses) return this.asyncNpcPoses.get(request, ecsId);
        const loader = this.dynamicNpcLoader;
        if (!loader) return undefined;
        const geometry = resolveUnbatchedNpcGeometry(loader, request);
        return geometry && { ...geometry, key: `sync-npc:${loader.revision}:${geometry.key}` };
    }

    private packMapPlayers(state: MapActorState, map: WebGPUMapSquare): void {
        const client = this.renderer.osrsClient;
        const pids = getRenderPlayersForMap(client, map, this.tileSelection);
        this.packPlayers(state, map, pids, PLAYER_MODEL_Y_OFFSET);
    }

    /** Packs each player's data, pose and draw entries onto `map`'s state. */
    private packPlayers(
        state: MapActorState,
        map: WebGPUMapSquare,
        pids: readonly number[],
        modelYOffset: number,
    ): void {
        const client = this.renderer.osrsClient;
        let indexInMap = 0;
        for (const pid of pids) {
            if (!this.renderer.interactionHost.shouldRenderPlayerIndex(pid)) continue;
            this.stats.playerCandidates++;
            const dataIndex = packPlayerActorData(client, this.writer, map, pid, indexInMap++);
            if (dataIndex < 0) continue;
            state.playerByPid.set(pid, dataIndex);

            // One cull callback for every player: it reads the player being packed from these fields.
            const cull = (this.playerCull ??= { map, dataIndex, modelYOffset, pid });
            cull.map = map;
            cull.dataIndex = dataIndex;
            cull.modelYOffset = modelYOffset;
            cull.pid = pid;
            const visible = (this.playerVisible ??= (geometry: PosedActorGeometry) => this.playerInView(geometry));
            let posed = this.playerPose?.resolve(pid, true, visible);
            let poseRow = posed?.matrices ? this.poseRowFor(posed.poseKey!, posed.matrices) : -1;
            if (posed?.matrices && poseRow < 0) {
                posed = this.playerPose?.resolve(pid, false, visible);
                poseRow = -1;
            }
            if (!posed) continue;
            if (posed.logicalHeight !== undefined) client.playerEcs.setAnimatedHeight(pid, posed.logicalHeight);
            // The geometry keys are kept on the mesh: the same mesh is drawn every frame it is unchanged.
            let keys = posed.geometryKeys;
            if (!keys || keys.from !== posed.key) {
                keys = posed.geometryKeys = { from: posed.key, opaque: `p:${posed.key}|o`, alpha: `p:${posed.key}|a` };
            }
            const pipelines = (posed.stride === NATIVE_ACTOR_VERTEX_STRIDE ? this.nativePipelines : this.pipelines).get("player")!;
            const opaque = this.geometry?.getOrCreate(keys.opaque, posed.opaqueVertices, posed.opaqueIndices, posed.stride, posed.opaqueLabels);
            const alpha = this.geometry?.getOrCreate(keys.alpha, posed.alphaVertices, posed.alphaIndices, posed.stride, posed.alphaLabels);
            if (!opaque && !alpha) continue;
            const entry = this.actorEntry(state, map, map.timeLoaded, modelYOffset, dataIndex, 0, 0, 0, poseRow);
            if (opaque) state.opaque.push({ pipeline: pipelines[0], geometry: opaque, entry, playerPid: pid, gearTextureIds: undefined });
            if (alpha) state.alpha.push({ pipeline: pipelines[1], geometry: alpha, entry, playerPid: pid, gearTextureIds: posed.gearTextureIds });
        }
    }

    /** The view cull for the player packPlayers is packing (playerCull). */
    private playerInView(geometry: PosedActorGeometry): boolean {
        if (!geometry.bounds) return true;
        const { map, dataIndex, modelYOffset, pid } = this.playerCull!;
        this.stats.playerBoundsTests++;
        const keep = this.actorVisible(geometry.bounds, map, dataIndex, modelYOffset,
            (this.renderer.osrsClient.playerEcs.getWorldViewId(pid) | 0) >= 0);
        if (!keep) this.stats.playersCulled++;
        return keep;
    }

    /**
     * Actors aboard a world entity: their ECS tiles are deck coordinates and their worldViewId
     * names the entity, so the world-tile selection and cull do not apply. The map's uniform
     * world-entity transform places them with the deck (WebGL draws these in a second per-map
     * pass with the same transform).
     */
    private packDeckActors(
        state: MapActorState,
        map: WebGPUMapSquare,
        entityIndex: number,
        deckHeight: number,
    ): void {
        const client = this.renderer.osrsClient;
        // The ECS worldViewId is authoritative; WorldViewManager's player/NPC sets are only
        // populated while a sync packet is being applied, so enumerate the streams instead.
        const pids: number[] = [];
        const pe = client.playerEcs;
        for (const pid of pe.getAllActiveIndices()) {
            if ((pe.getWorldViewId(pid) | 0) === entityIndex) pids.push(pid | 0);
        }
        this.packPlayers(state, map, pids, PLAYER_MODEL_Y_OFFSET + deckHeight);

        const npcEcs = client.npcEcs;
        npcEcs.forEachActive((ecsId) => {
            if ((npcEcs.getWorldViewId(ecsId) | 0) !== entityIndex) return;
            if (client.clientPlugins?.hideActor?.("npc", ecsId)) return;
            this.packNpc(state, map, ecsId | 0, NPC_MODEL_Y_OFFSET - deckHeight);
        });
    }

    /** The frame's pose texture row for a GPU pose, shared by actors in the same pose; -1 when full. */
    private poseRowFor(poseKey: string, matrices: Float32Array): number {
        const existing = this.poseRows.get(poseKey);
        if (existing !== undefined) return existing.row;
        const row = this.poseRows.size;
        if (row >= POSE_ROWS) return -1;
        if (!this.actorData?.hasPose(poseKey, row, matrices)) {
            this.poseUpload.set(matrices, row * POSE_WIDTH * 4);
        }
        this.poseTexels = Math.max(this.poseTexels, (matrices.length / POSE_FLOATS_PER_LABEL) * 3);
        this.poseRows.set(poseKey, { row, matrices });
        return row;
    }

    private packMapProjectiles(state: MapActorState, map: WebGPUMapSquare): void {
        const client = this.renderer.osrsClient;
        const runtime = this.gfx;
        if (!runtime) return;
        const list = runtime.projectiles.getProjectilesForMap(map.mapX, map.mapY);
        for (let i = 0; i < list.length; i++) {
            const projectile = list[i];
            const dataIndex = packProjectileActorData(client, this.writer, map, projectile as any);
            if (dataIndex < 0) continue;

            const spotId = projectile.projectileId | 0;
            const frameCount = Math.max(1, runtime.cache.getFrameCount(spotId) | 0);
            const raw = projectile.animationFrame | 0;
            const frameIdx = ((raw % frameCount) + frameCount) % frameCount;
            let frameCycle = 0;
            try {
                frameCycle = runtime.cache.smoothingCycle(
                    spotId,
                    frameIdx,
                    (projectile as any).getFrameCycle?.() ?? 0,
                );
            } catch {}

            const pos = projectile.getPosition();
            const mapWorldX = map.getRenderBaseTileX() * 128;
            const mapWorldY = map.getRenderBaseTileY() * 128;
            const relativeXf = pos.x - mapWorldX;
            const relativeYf = pos.y - mapWorldY;
            const subX = relativeXf - Math.floor(relativeXf);
            const subY = relativeYf - Math.floor(relativeYf);

            let modelYOffset = pos.z;
            try {
                const sample = sampleActorHeightForWorldTile(
                    this.renderer.mapManager as any,
                    pos.x / 128,
                    pos.y / 128,
                    projectile.plane | 0,
                    BridgePlaneStrategy.RENDER,
                );
                if (sample.valid && Number.isFinite(sample.height)) {
                    modelYOffset = sample.height * 128 - pos.z;
                }
            } catch {}

            this.pushSpotGeometry(
                state,
                map,
                -1,
                spotId,
                frameIdx,
                frameCycle,
                modelYOffset,
                dataIndex,
                subX,
                subY,
                "projectile",
            );
        }
    }

    private packMapWorldGfx(state: MapActorState, map: WebGPUMapSquare): void {
        const runtime = this.gfx;
        if (!runtime) return;
        // A boat deck's overlay map draws the graphics on its own tiles (draw.ts addWorldGfxRenderData).
        const overlayView = this.renderer.osrsClient?.worldViewManager?.getWorldViewByOverlayMapId?.(map.id);
        const instances = overlayView
            ? runtime.manager.listWorldInstancesInView(overlayView)
            : runtime.manager.listWorldInstancesForDrawnMap(map);
        for (const inst of instances) {
            const world = inst.world;
            if (!world) continue;
            const dataIndex = packWorldGfxActorData(this.writer, map, world);
            if (dataIndex < 0) continue;
            // Drawn over the floor's flat decorations, as the WebGL renderer does (GfxRenderer).
            this.pushInstanceGeometry(state, map, inst, dataIndex, TILE_GFX_LIFT_UNITS, {});
        }
    }

    private packMapAttachedGfx(state: MapActorState, map: WebGPUMapSquare): void {
        const runtime = this.gfx;
        if (!runtime) return;
        if (state.npcByEcsId.size > 0) {
            const npcMapView: any = Object.create(map);
            npcMapView.npcEntityIds = Array.from(state.npcByEcsId.keys());
            const entries = runtime.manager.getAttachedNpcsForMap(npcMapView);
            for (const entry of entries) {
                const dataIndex = state.npcByEcsId.get(entry.ecsId);
                if (dataIndex === undefined) continue;
                this.pushInstanceGeometry(state, map, entry.inst, dataIndex, 0, entry);
            }
        }
        const playerEntries = runtime.manager.getAttachedPlayersForMap(
            map as unknown as Parameters<typeof runtime.manager.getAttachedPlayersForMap>[0],
        );
        for (const entry of playerEntries) {
            const dataIndex = state.playerByPid.get(entry.pid);
            if (dataIndex === undefined) continue;
            this.pushInstanceGeometry(state, map, entry.inst, dataIndex, 0, entry);
        }
    }

    private pushInstanceGeometry(
        state: MapActorState,
        map: WebGPUMapSquare,
        inst: GfxInstance,
        dataIndex: number,
        liftUnits = 0,
        attachment: GfxAttachment & GfxSoundOwner = {},
    ): void {
        const runtime = this.gfx;
        if (!runtime || inst.startTimeMs == null) return;
        const nowMs = (performance?.now?.() as number) || Date.now();
        const ageMs = graphicAgeMs(inst,nowMs);
        const frameIdx = runtime.frameIndexByAge(inst.spotId, Math.floor(ageMs));
        // Its frame sounds, as the WebGL renderer plays them (11428 on the Demonic Pacts reflect).
        dispatchGfxFrameSounds(this.renderer.osrsClient, inst, frameIdx, attachment);
        const frameCycle = runtime.frameCycleFor(inst.spotId, frameIdx, ageMs);
        const tiles =
            inst.anchor === "offset"
                ? inst.yOffsetTiles ?? inst.world?.heightOffsetTiles ?? 0
                : 0;
        const modelYOffset = Math.round(tiles * 128) + liftUnits;
        this.pushSpotGeometry(
            state,
            map,
            -1,
            inst.spotId,
            frameIdx,
            frameCycle,
            modelYOffset,
            dataIndex,
            0,
            0,
            "gfx",
            inst.hueShift ?? 0,
            resolveGfxFaceProfile(this.renderer, map, inst, attachment),
        );
    }

    private pushSpotGeometry(
        state: MapActorState,
        map: WebGPUMapSquare,
        timeLoaded: number,
        spotId: number,
        frameIdx: number,
        frameCycle: number,
        modelYOffset: number,
        dataIndex: number,
        subX: number,
        subY: number,
        kind: "gfx" | "projectile" = "gfx",
        hueShift: number = 0,
        faceProfile?: number,
    ): void {
        const cache = this.gfx?.cache;
        if (!cache) return;
        let entry: number | undefined;
        const opaqueGeometry = cache.ensureFrameGeometry(spotId, frameIdx, false, frameCycle, kind, faceProfile);
        if (opaqueGeometry) {
            const gpu = this.geometry?.getOrCreate(
                `s:${opaqueGeometry.key}`,
                opaqueGeometry.vertices,
                opaqueGeometry.indices,
                opaqueGeometry.stride,
            );
            const pipeline = gpu && this.pipelineFor(kind, false, gpu.stride);
            if (gpu && pipeline) {
                state.opaque.push({
                    pipeline,
                    geometry: gpu,
                    entry: entry ??= this.actorEntry(
                        state,
                        map,
                        timeLoaded,
                        modelYOffset,
                        dataIndex,
                        0,
                        subX,
                        subY,
                        -1,
                        hueShift,
                    ),
                });
            }
        }
        const alphaGeometry = cache.ensureFrameGeometry(spotId, frameIdx, true, frameCycle, kind, faceProfile);
        if (alphaGeometry) {
            const alphaKey = `s:${alphaGeometry.key}`;
            // Translucent layers of several priorities (the Echo Amoxliatl icicle's black, dark red
            // and bright red shells) are painted in the OSRS painter's order. Projectiles also
            // pitch and roll, so they keep the static priority order.
            const painter = kind === "gfx" &&
                hasMixedPriorities(alphaGeometry.vertices, alphaGeometry.indices, alphaGeometry.facePriorities, alphaGeometry.stride);
            let gpu: GpuGeometry | undefined;
            if (painter) {
                const rotation = (this.writer.data[dataIndex * 8 + 2] >> 2) & 2047;
                const sorted = getPainterIndices(alphaKey, alphaGeometry.vertices, alphaGeometry.indices,
                    this.renderer.osrsClient.camera.viewMatrix, rotation, alphaGeometry.facePriorities, alphaGeometry.stride);
                gpu = this.priorityGeometry?.getOrCreate(sorted.key, alphaGeometry.vertices, sorted.indices, alphaGeometry.stride);
            } else {
                gpu = this.geometry?.getOrCreate(alphaKey, alphaGeometry.vertices, alphaGeometry.indices, alphaGeometry.stride);
            }
            const pipeline = gpu && this.pipelineFor(kind, true, gpu.stride);
            if (gpu && pipeline) {
                state.alpha.push({
                    pipeline,
                    geometry: gpu,
                    priorityPass: painter,
                    entry: entry ??= this.actorEntry(
                        state,
                        map,
                        timeLoaded,
                        modelYOffset,
                        dataIndex,
                        0,
                        subX,
                        subY,
                        -1,
                        hueShift,
                    ),
                });
            }
        }
    }

    private actorEntry(
        state: MapActorState,
        map: WebGPUMapSquare,
        timeLoaded: number,
        modelYOffset: number,
        dataIndex: number,
        drawId: number,
        subX: number,
        subY: number,
        poseRow: number = -1,
        hueShift: number = 0,
    ): number {
        // u_mapPos is where the map is drawn: an instance scene's base, not its square's corner
        // (WebGL passes renderPosX/Y too); the two match for normal squares.
        return state.uniforms.addEntry(
            state.uniforms.renderPosX,
            state.uniforms.renderPosY,
            timeLoaded,
            modelYOffset,
            dataIndex,
            drawId,
            subX,
            subY,
            poseRow,
            hueShift,
        );
    }

    // ── Culling ────────────────────────────────────────────────────────────────────────────────

    private actorVisible(bounds: ActorBounds, map: WebGPUMapSquare, dataIndex: number,
        modelYOffset: number, worldEntity: boolean): boolean {
        // Deck transforms are applied in view space; their local tiles are not world positions.
        if (worldEntity || !map.heightMapData || !this.renderer.osrsClient.camera) return true;
        const offset = dataIndex * 8;
        modelYOffset -= (this.writer.data[offset + 7] << 16) >> 16;
        const localX = (this.writer.data[offset] << 16) >> 16;
        const localZ = (this.writer.data[offset + 1] << 16) >> 16;
        const plane = this.writer.data[offset + 2] & 3;
        const size = map.heightMapSize;
        const tx = (localX >> 7) + map.borderSize, tz = (localZ >> 7) + map.borderSize;
        if (tx < 0 || tz < 0 || tx + 1 >= size || tz + 1 >= size) return true;
        const start = plane * size * size + tz * size + tx;
        const data = map.heightMapData;
        const heights = [data[start], data[start + 1], data[start + size], data[start + size + 1]];
        if (!heights.every(Number.isFinite)) return true;
        const groundMin = (-Math.max(...heights) * 8 + modelYOffset) / 128;
        const groundMax = (-Math.min(...heights) * 8 + modelYOffset) / 128;
        return actorBoundsVisible(bounds, map.getRenderBaseWorldX() + localX / 128,
            map.getRenderBaseWorldY() + localZ / 128, groundMin, groundMax,
            this.renderer.osrsClient.camera.frustum, this.shadow);
    }

    private getCullTile(): { x: number; y: number } {
        return {
            x: this.renderer.playerPosUni[0],
            y: this.renderer.playerPosUni[1],
        };
    }

    private resolveRenderDistanceTiles(): number {
        return resolveWebGPURenderDistance(this.renderer);
    }

    /** Port of draw2.ts getMapZoneDistanceFromPoint / isMapWithinRenderDistance. */
    private isMapWithinRenderDistance(
        map: WebGPUMapSquare,
        tile: { x: number; y: number },
        renderDistanceTiles: number,
    ): boolean {
        const renderDistanceZones = Math.max(0, Math.ceil(renderDistanceTiles / 8));
        const zoneX = tile.x >> 3;
        const zoneY = tile.y >> 3;
        const mapMinZoneX = map.getRenderBaseTileX() >> 3;
        const mapMinZoneY = map.getRenderBaseTileY() >> 3;
        const mapMaxZoneX = mapMinZoneX + 7;
        const mapMaxZoneY = mapMinZoneY + 7;
        const dx = zoneX < mapMinZoneX ? mapMinZoneX - zoneX : zoneX > mapMaxZoneX ? zoneX - mapMaxZoneX : 0;
        const dy = zoneY < mapMinZoneY ? mapMinZoneY - zoneY : zoneY > mapMaxZoneY ? zoneY - mapMaxZoneY : 0;
        return Math.max(dx, dy) <= renderDistanceZones;
    }
}
