import { clientNow } from "../../../common/utils/ClientClock";
import { flattenedGraphicHeight } from "../../../game/scene/ActorFlatten";
import { ACTOR_FLOOR_CLEARANCE, packActorLift, sequenceHeightOffset } from "../../../game/scene/ActorHeight";
import { updateGearVisuals } from "../../../custom/items/GearVisualRuntime";
import { resolveHeightSamplePlaneForLocal } from "../../../game/scene/PlaneResolver";
import type { Frustum } from "../../../game/Frustum";
import { actorBoundsVisible, type ActorBounds } from "../../ActorVisibility";
import { ACTOR_AUTHORED_MATERIAL_OFFSET, ACTOR_VERTEX_STRIDE } from "../../buffer/ActorNormals";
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
import { actorMove, attachmentMove } from "../../../content/ActorMove";
import type { ActorPoint, ActorRef } from "../../../content/Hooks";

/** Actor model clearance, same constant the WebGL renderer uses (npc offset is its negation). */
const NPC_MODEL_Y_OFFSET = ACTOR_FLOOR_CLEARANCE;
const PLAYER_MODEL_Y_OFFSET = -ACTOR_FLOOR_CLEARANCE;

/** Actor geometry LRU: several hundred animated frames fit this budget. */
const ACTOR_GEOMETRY_CACHE_ENTRIES = 2048;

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
    private readonly pipelines = new Map<ActorKind, [ScenePipeline, ScenePipeline]>();
    /** Base pipeline -> its scene-extension twin and depth twin (see ../sceneExtension.ts). */
    private readonly variants = new Map<
        ScenePipeline,
        { extended: ScenePipeline; depth?: ScenePipeline }
    >();
    private posePipelines = new Set<ScenePipeline>();
    /** Base player pipeline -> the same vertex stage writing a coverage mask (Shader Effects aura). */
    private readonly maskPipelines = new Map<ScenePipeline, GPURenderPipeline>();
    private maskPipelineLayout?: GPUPipelineLayout;
    /** The base actor shader modules ([opaque, alpha]); they already hold the mask fragment entry. */
    private readonly baseModules: (GPUShaderModule | undefined)[] = [undefined, undefined];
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

        // A scene extension (117 HD) gets a twin of every base pipeline with its WGSL and the
        // extended group(1) (WorldResources.extensionTexturesLayout), plus a depth twin that
        // replays the frame's draws into the extension's depth pass.
        const extension = world.extension;
        const extendedPipelineLayout = world.extensionTexturesLayout
            ? device.createPipelineLayout({
                  label: "webgpu actor extended pipeline layout",
                  bindGroupLayouts: [
                      sceneCompatLayout,
                      world.extensionTexturesLayout,
                      this.actorUniformLayout,
                      this.actorDataLayout,
                  ],
              })
            : undefined;
        type Mode = "base" | "extended" | "depth";
        const blend: GPUBlendState = {
            color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha", operation: "add" },
            alpha: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha", operation: "add" },
        };
        // DynamicNpcAnimLoader poses NPCs (and the CPU player path) into ACTOR_VERTEX_STRIDE
        // SceneBuffers: normal/base HSL in word 4, position fractions in word 5, and authored material in word 6.
        // Players also take a per-vertex GPU pose label at @location(1).
        const KINDS: { kind: ActorKind; stride: number; cullMode: GPUCullMode }[] = [
            { kind: "npc", stride: ACTOR_VERTEX_STRIDE, cullMode: "back" },
            { kind: "gfx", stride: ACTOR_VERTEX_STRIDE, cullMode: "none" },
            { kind: "projectile", stride: ACTOR_VERTEX_STRIDE, cullMode: "none" },
            { kind: "player", stride: ACTOR_VERTEX_STRIDE, cullMode: "back" },
        ];
        const actorModules = new Map<string, GPUShaderModule>();
        const createPipelines = (alpha: boolean, mode: Mode, priorityPass?: "color" | "depth") => {
            const depth = mode === "depth";
            // The painter passes have the shader of the pass they split: sharing the module lets
            // them share one compile (../multisample.ts).
            const moduleKey = `${alpha}|${mode}`;
            let module = actorModules.get(moduleKey);
            if (!module) {
                module = createActorShaderModule(device, {
                    alpha,
                    ext: mode === "base" ? undefined : extension!.shaders,
                    depth,
                });
                actorModules.set(moduleKey, module);
            }
            if (mode === "base" && !priorityPass) this.baseModules[alpha ? 1 : 0] = module;
            const out = new Map<ActorKind, ScenePipeline>();
            for (const { kind, stride, cullMode } of KINDS) {
                // Painter passes: opaque NPCs (the lizard) and translucent graphics only.
                if (priorityPass && kind !== (alpha ? "gfx" : "npc")) continue;
                const buffers: GPUVertexBufferLayout[] = [
                    {
                        arrayStride: stride,
                        attributes: [
                            { shaderLocation: 0, offset: 0, format: stride === ACTOR_VERTEX_STRIDE ? "uint32x4" : "uint32x3" },
                            ...(stride === ACTOR_VERTEX_STRIDE ? [{ shaderLocation: 3, offset: 16, format: "uint32" as GPUVertexFormat }] : []),
                            ...(mode !== "base" && extension?.shaders.actor.materialAttribute
                                ? [{
                                    shaderLocation: 4, offset: ACTOR_AUTHORED_MATERIAL_OFFSET, format: "uint32" as GPUVertexFormat,
                                }]
                                : []),
                        ],
                    },
                ];
                if (kind === "player" || kind === "npc") {
                    buffers.push({
                        arrayStride: 4,
                        attributes: [{ shaderLocation: 1, offset: 0, format: "uint32" }],
                    });
                }
                out.set(kind, createScenePipeline(device, {
                    label: `webgpu actor ${kind}${alpha ? " alpha" : ""} ${mode}${priorityPass ? ` priority ${priorityPass}` : ""}`,
                    layout: mode === "base" ? pipelineLayout : extendedPipelineLayout!,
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
                                      // So do graphics: their opaque faces fade under water.
                                      blend: alpha || kind === "npc" || kind === "gfx" ? blend : undefined,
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
                }, mode === "extended"));
            }
            return out;
        };

        for (const alpha of [false, true]) {
            const base = createPipelines(alpha, "base");
            const extended = extendedPipelineLayout ? createPipelines(alpha, "extended") : undefined;
            const depth = extendedPipelineLayout && world.depthPipelines ? createPipelines(alpha, "depth") : undefined;
            for (const [kind, pipeline] of base) {
                const pair = this.pipelines.get(kind) ?? ([] as unknown as [ScenePipeline, ScenePipeline]);
                pair[alpha ? 1 : 0] = pipeline;
                this.pipelines.set(kind, pair);
                if (extended) this.variants.set(pipeline, { extended: extended.get(kind)!, depth: depth?.get(kind) });
                if (kind === "player" || kind === "npc") {
                    this.posePipelines.add(pipeline);
                    if (extended) this.posePipelines.add(extended.get(kind)!);
                    if (depth) this.posePipelines.add(depth.get(kind)!);
                }
            }
        }

        // The prayer aura's silhouette pipelines are built on first use (createMaskPipelines), so a
        // player who never uses the aura pays nothing for them.
        this.maskPipelineLayout = pipelineLayout;

        this.priorityPasses.clear();
        for (const [kind, alpha] of [["npc", false], ["gfx", true]] as const) {
            const passes = (mode: "base" | "extended"): [ScenePipeline, ScenePipeline] => [
                createPipelines(alpha, mode, "color").get(kind)!,
                createPipelines(alpha, mode, "depth").get(kind)!,
            ];
            this.priorityPasses.set(this.pipelines.get(kind)![alpha ? 1 : 0], {
                base: passes("base"),
                extended: extendedPipelineLayout ? passes("extended") : undefined,
            });
        }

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
            const flattened = !!deck && client.worldViewManager.isFlattened(deck.entityIndex);
            if (deck && !flattened) {
                // Before attached GFX: its lookups read this state's actor maps.
                this.packDeckActors(state, map, deck.entityIndex, deck.overlay.deckHeight ?? 0);
            }
            this.packMapProjectiles(state, map);
            if (!flattened) this.packMapWorldGfx(state, map);
            this.packMapAttachedGfx(state, map);
            if (deck && !flattened) this.packDeckAttachedGfx(state, map);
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
        const playerPipelines = this.pipelines.get("player");
        if (this.maskPipelinesPending || !device || !playerPipelines || !this.maskPipelineLayout) return false;
        this.maskPipelinesPending = true;
        const layout = this.maskPipelineLayout;
        const builds = [false, true].map((alpha) => {
            const maskModule = this.baseModules[alpha ? 1 : 0];
            if (!maskModule) return Promise.resolve(undefined);
            return device.createRenderPipelineAsync({
                label: `webgpu actor player mask${alpha ? " alpha" : ""}`,
                layout,
                vertex: {
                    module: maskModule,
                    entryPoint: actorVertexEntry("player"),
                    buffers: [
                        {
                            arrayStride: ACTOR_VERTEX_STRIDE,
                            attributes: [
                                { shaderLocation: 0, offset: 0, format: "uint32x4" },
                                { shaderLocation: 3, offset: 16, format: "uint32" },
                            ],
                        },
                        { arrayStride: 4, attributes: [{ shaderLocation: 1, offset: 0, format: "uint32" }] },
                    ],
                },
                fragment: { module: maskModule, entryPoint: ACTOR_MASK_FRAGMENT_ENTRY, targets: [{ format: "r8unorm" }] },
                primitive: { topology: "triangle-list", cullMode: "back", frontFace: "ccw" },
            });
        });
        void Promise.all(builds)
            .then(([opaque, alpha]) => {
                // Dropped if the actors were torn down while the pipelines compiled.
                if (!this.maskPipelineLayout || !opaque || !alpha) return;
                this.maskPipelines.set(playerPipelines[0], opaque);
                this.maskPipelines.set(playerPipelines[1], alpha);
            })
            .catch((error) => console.warn("[webgpu] player mask pipelines unavailable", error))
            .finally(() => {
                this.maskPipelinesPending = false;
            });
        return false;
    }

    private draw(pass: GPURenderPassEncoder, alpha: boolean, depth: boolean,
        snowActors?: SnowActorSubmissions | null): void {
        const world = this.world;
        if (!world || !this.actorData) return;
        pass.setBindGroup(0, world.sceneBindGroup);
        const extended = depth || world.extensionActive;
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
                const variants = extended ? this.variants.get(item.pipeline) : undefined;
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
                const priorityPasses = extended ? painter?.extended : painter?.base;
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
        this.maskPipelineLayout = undefined;
        this.baseModules.fill(undefined);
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
                    opaque = this.priorityGeometry?.getOrCreate(sorted.key, sorted.opaqueVertices, sorted.opaqueIndices) ?? null;
                    alpha = this.geometry?.getOrCreate(`${geometry.key}|a`, geometry.alphaVertices, geometry.alphaIndices) ?? null;
                    priorityPass = !!opaque;
                }
            }
            const posed = priorityPass ? undefined : this.npcPose?.resolve(request, !!this.world?.extensionActive,
                !!this.renderer.frameSnowActors);
            if (posed?.matrices) poseRow = this.poseRowFor(posed.poseKey!, posed.matrices);
            if (posed && poseRow >= 0) {
                npcContact = posed.snowContact;
                opaque = this.geometry?.getOrCreate(posed.key + "|o", posed.opaqueVertices, posed.opaqueIndices, posed.opaqueLabels) ?? null;
                alpha = this.geometry?.getOrCreate(posed.key + "|a", posed.alphaVertices, posed.alphaIndices, posed.alphaLabels) ?? null;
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
                opaque = this.geometry?.getOrCreate(`${geometry.key}|o`, geometry.opaqueVertices, geometry.opaqueIndices);
                alpha = this.geometry?.getOrCreate(`${geometry.key}|a`, geometry.alphaVertices, geometry.alphaIndices);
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
        if (opaque && this.pipelines.get("npc")?.[0]) {
            state.opaque.push({
                pipeline: this.pipelines.get("npc")![0],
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
        if (alpha && this.pipelines.get("npc")?.[1]) {
            state.alpha.push({
                pipeline: this.pipelines.get("npc")![1],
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
        this.writer.data[o + 7] = packActorLift(sequenceHeightOffset(this.renderer.osrsClient.seqTypeLoader, npc.seqId));
        const entry = this.actorEntry(state, map, map.timeLoaded, NPC_MODEL_Y_OFFSET, dataIndex, 0, 0, 0, poseRow);
        for (const alpha of [false, true]) {
            const gpu = geometry ? this.geometry?.getOrCreate(`${geometry.key}|${alpha ? "a" : "o"}`,
                alpha ? geometry.alphaVertices : geometry.opaqueVertices, alpha ? geometry.alphaIndices : geometry.opaqueIndices,
                poseRow >= 0 ? (alpha ? posed!.alphaLabels : posed!.opaqueLabels) : undefined)
                : this.geometry?.get(`${fallbackKey}|${alpha ? "a" : "o"}`);
            const pipeline = this.pipelines.get("npc")?.[alpha ? 1 : 0];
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
        firstInMap = 0,
    ): void {
        const client = this.renderer.osrsClient;
        let indexInMap = firstInMap;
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
            const pipelines = this.pipelines.get("player")!;
            const opaque = this.geometry?.getOrCreate(keys.opaque, posed.opaqueVertices, posed.opaqueIndices, posed.opaqueLabels);
            const alpha = this.geometry?.getOrCreate(keys.alpha, posed.alphaVertices, posed.alphaIndices, posed.alphaLabels);
            if (!opaque && !alpha) continue;
            const entry = this.actorEntry(state, map, map.timeLoaded, modelYOffset, dataIndex, 0, 0, 0, poseRow);
            if (opaque) state.opaque.push({ pipeline: pipelines[0], geometry: opaque, entry, playerPid: pid, gearTextureIds: undefined });
            if (alpha) state.alpha.push({ pipeline: pipelines[1], geometry: alpha, entry, playerPid: pid, gearTextureIds: posed.gearTextureIds });
        }
    }

    /** Packs something with this actor's own move instead of that of the deck. */
    private withOwnMove(state: MapActorState, actor: ActorRef, which: ActorPoint, pack: () => void): void {
        const deck = state.uniforms.getWorldEntityTransform();
        const move = which === "feet" ? attachmentMove(this.renderer, actor, deck) : actorMove(this.renderer, actor, "body") ?? deck;
        if (!move) return;
        state.uniforms.setWorldEntityTransform(move);
        try {
            pack();
        } finally {
            state.uniforms.setWorldEntityTransform(deck);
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
        // Some have a move of their own (content/ActorMove.ts); anybody else that of the deck.
        const moved = pids.filter((pid) => actorMove(this.renderer, { kind: "player", index: pid }, "body"));
        this.packPlayers(state, map, pids.filter((pid) => !moved.includes(pid)), PLAYER_MODEL_Y_OFFSET + deckHeight);
        moved.forEach((pid, i) => this.withOwnMove(state, { kind: "player", index: pid }, "body", () => this.packPlayers(state, map, [pid], PLAYER_MODEL_Y_OFFSET + deckHeight, pids.length - moved.length + i)));

        const npcEcs = client.npcEcs;
        npcEcs.forEachActive((ecsId) => {
            if ((npcEcs.getWorldViewId(ecsId) | 0) !== entityIndex) return;
            if (client.clientPlugins?.hideActor?.("npc", ecsId)) return;
            this.withOwnMove(state, { kind: "npc", index: ecsId | 0 }, "body", () => this.packNpc(state, map, ecsId | 0, NPC_MODEL_Y_OFFSET - deckHeight));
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
                this.pushInstanceGeometry(state, map, entry.inst, dataIndex, ACTOR_FLOOR_CLEARANCE, entry);
            }
        }
        const playerEntries = runtime.manager.getAttachedPlayersForMap(
            map as unknown as Parameters<typeof runtime.manager.getAttachedPlayersForMap>[0],
        );
        for (const entry of playerEntries) {
            const dataIndex = state.playerByPid.get(entry.pid);
            if (dataIndex === undefined) continue;
            this.pushInstanceGeometry(state, map, entry.inst, dataIndex, ACTOR_FLOOR_CLEARANCE, entry);
        }
    }

    /** Map lookups exclude deck actors, even when they have no custom transform. */
    private packDeckAttachedGfx(state: MapActorState, map: WebGPUMapSquare): void {
        if (!this.gfx) return;
        const { playerEcs, npcEcs } = this.renderer.osrsClient;
        for (const [pid, dataIndex] of state.playerByPid) this.packGfxAboard(state, map, { kind: "player", index: pid }, playerEcs.getServerIdForIndex(pid), dataIndex, { pid });
        for (const [ecsId, dataIndex] of state.npcByEcsId) this.packGfxAboard(state, map, { kind: "npc", index: ecsId }, npcEcs.getServerId(ecsId), dataIndex, { ecsId });
    }

    private packGfxAboard(state: MapActorState, map: WebGPUMapSquare, actor: ActorRef, serverId: number | undefined, dataIndex: number, attachment: GfxAttachment): void {
        if (serverId === undefined) return;
        const now = getClientCycle() | 0;
        this.withOwnMove(state, actor, "feet", () => {
            for (const inst of this.gfx!.manager.getActorInstances(actor.kind, serverId)) {
                if ((inst.startCycle | 0) <= now) this.pushInstanceGeometry(state, map, inst, dataIndex, ACTOR_FLOOR_CLEARANCE, attachment);
            }
        });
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
        const nowMs = clientNow();
        const ageMs = graphicAgeMs(inst,nowMs);
        const frameIdx = runtime.frameIndexByAge(inst.spotId, Math.floor(ageMs));
        // Its frame sounds, as the WebGL renderer plays them (11428 on the Demonic Pacts reflect).
        dispatchGfxFrameSounds(this.renderer.osrsClient, inst, frameIdx, attachment);
        const frameCycle = runtime.frameCycleFor(inst.spotId, frameIdx, ageMs);
        let tiles =
            inst.anchor === "offset"
                ? inst.yOffsetTiles ?? inst.world?.heightOffsetTiles ?? 0
                : 0;
        if (attachment.ecsId !== undefined && this.renderer.osrsClient.worldViewManager?.flattenedNpcs?.has(attachment.ecsId)) {
            tiles = flattenedGraphicHeight(tiles);
        }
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
        if (opaqueGeometry && this.pipelines.get(kind)?.[0]) {
            const gpu = this.geometry?.getOrCreate(
                `s:${opaqueGeometry.key}`,
                opaqueGeometry.vertices,
                opaqueGeometry.indices,
            );
            if (gpu) {
                state.opaque.push({
                    pipeline: this.pipelines.get(kind)![0],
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
        if (alphaGeometry && this.pipelines.get(kind)?.[1]) {
            const alphaKey = `s:${alphaGeometry.key}`;
            // Translucent layers of several priorities (the Echo Amoxliatl icicle's black, dark red
            // and bright red shells) are painted in the OSRS painter's order. Projectiles also
            // pitch and roll, so they keep the static priority order.
            const painter = kind === "gfx" &&
                hasMixedPriorities(alphaGeometry.vertices, alphaGeometry.indices, alphaGeometry.facePriorities);
            let gpu: GpuGeometry | undefined;
            if (painter) {
                const rotation = (this.writer.data[dataIndex * 8 + 2] >> 2) & 2047;
                const sorted = getPainterIndices(alphaKey, alphaGeometry.vertices, alphaGeometry.indices,
                    this.renderer.osrsClient.camera.viewMatrix, rotation, alphaGeometry.facePriorities);
                gpu = this.priorityGeometry?.getOrCreate(sorted.key, alphaGeometry.vertices, sorted.indices);
            } else {
                gpu = this.geometry?.getOrCreate(alphaKey, alphaGeometry.vertices, alphaGeometry.indices);
            }
            if (gpu) {
                state.alpha.push({
                    pipeline: this.pipelines.get(kind)![1],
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
        // A square is 64 tiles, but an instance scene is drawn as one wider square.
        const tileSpan = map.getLocalTileSpan();
        const mapMaxZoneX = ((map.getRenderBaseTileX() | 0) + tileSpan - 1) >> 3;
        const mapMaxZoneY = ((map.getRenderBaseTileY() | 0) + tileSpan - 1) >> 3;
        const dx = zoneX < mapMinZoneX ? mapMinZoneX - zoneX : zoneX > mapMaxZoneX ? zoneX - mapMaxZoneX : 0;
        const dy = zoneY < mapMinZoneY ? mapMinZoneY - zoneY : zoneY > mapMaxZoneY ? zoneY - mapMaxZoneY : 0;
        return Math.max(dx, dy) <= renderDistanceZones;
    }
}
