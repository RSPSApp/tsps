import { bindActorVertexBuffer } from "./ActorVertexArray";
import { HEIGHT_MAP_LAYERS, withSurfaceLayers } from "../game/scene/TileSurface";
import { prepareMapTriangleCorners, prepareTriangleCorners } from "./buffer/MapTriangleCorners";
import { mat4, vec2 } from "gl-matrix";
import { objSurfaceHeightAt } from "../rs/scene/ObjSurfaceHeights";
import PicoGL, {
    DrawCall,
    App as PicoApp,
    Program,
    Texture,
    UniformBuffer,
    VertexArray,
    VertexBuffer,
} from "picogl";

import { VertexBuffer as PackedVertexBuffer } from "./buffer/VertexBuffer";
import { MapGeometryUpload, mapGeometrySources } from "./MapGeometryUpload";
import { BasTypeLoader } from "../rs/config/bastype/BasTypeLoader";
import { NpcTypeLoader } from "../rs/config/npctype/NpcTypeLoader";
import { SeqTypeLoader } from "../rs/config/seqtype/SeqTypeLoader";
import { getMapIndexFromTile, getMapSquareId } from "../rs/map/MapFileIndex";
import { SeqFrameLoader } from "../rs/model/seq/SeqFrameLoader";
import { CollisionMap } from "../rs/scene/CollisionMap";
import { Scene } from "../rs/scene/Scene";
import { CollisionFlag } from "../game/collision/CollisionFlags";
import { NpcEcs } from "../game/ecs/NpcEcs";
import { AnimationFrames } from "./AnimationFrames";
import { DrawRange, newDrawRange } from "./DrawRange";
import type { GroundItemGeometryBuildData } from "./ground/GroundItemMeshBuilder";
import { NpcGeometryData } from "./loader/NpcGeometryData";
import { type LocGeometryData, SdMapData } from "./loader/SdMapData";
import { LocAnimated, type LocFrameSoundHandler } from "./loc/LocAnimated";
import { LocAnimationUpdater } from "./loc/LocAnimationUpdater";
import { clearWaterColumnTexture, setWaterColumnTexture } from "./water/WaterColumnTextures";
import { expandTerrainShadowMask } from "./loader/TerrainShadowMask";
import { setTerrainShadowTexture } from "./TerrainShadowTextures";

const FRAME_RENDER_DELAY = 0;

const NPC_DATA_TEXTURE_BUFFER_SIZE = 5;

type GpuInterleavedBuffer = ReturnType<PicoApp["createInterleavedBuffer"]>;
type GpuIndexBuffer = ReturnType<PicoApp["createIndexBuffer"]>;

function takePreparedBuffer(prepared: Map<ArrayBufferView, VertexBuffer> | undefined, data: ArrayBufferView): VertexBuffer | undefined {
    const buffer = prepared?.get(data);
    prepared?.delete(data);
    return buffer;
}

function createWorldVertexArray(
    app: PicoApp, vertices: GpuInterleavedBuffer, indices: GpuIndexBuffer, stride: number,
): VertexArray {
    const native = stride === PackedVertexBuffer.NATIVE_STRIDE;
    const array = app.createVertexArray()
        .vertexAttributeBuffer(0, vertices, {
            type: PicoGL.UNSIGNED_INT, size: native ? 4 : 3, stride, integer: true as any,
        })
        // A compact map can remain visible during HDPS activation. Keep the integer input
        // bound to an in-range word while HDPS bypasses native shading for these draws.
        .vertexAttributeBuffer(1, vertices, {
            type: PicoGL.UNSIGNED_INT, size: 1, stride, offset: native ? 16 : 0, integer: true as any,
        });
    const location = PackedVertexBuffer.AUTHORED_MATERIAL_LOCATION;
    if (stride === PackedVertexBuffer.HD_STRIDE) {
        array.vertexAttributeBuffer(location, vertices, {
            type: PicoGL.UNSIGNED_INT, size: 1, stride, offset: PackedVertexBuffer.AUTHORED_MATERIAL_OFFSET, integer: true as any,
        });
    } else {
        (app.gl as WebGL2RenderingContext).vertexAttribI4ui(location, 0, 0, 0, 0);
    }
    return array.indexBuffer(indices);
}

function createModelInfoTexture(app: PicoApp, data: Uint16Array): Texture {
    return app.createTexture2D(data, 16, Math.max(Math.ceil(data.length / 16 / 4), 1), {
        internalFormat: PicoGL.RGBA16UI,
        minFilter: PicoGL.NEAREST,
        magFilter: PicoGL.NEAREST,
    });
}

export type DrawCallRange = {
    drawCall: DrawCall;
    drawRanges: DrawRange[];
};

function releaseDrawCallRange(drawCallRange: DrawCallRange | undefined): void {
    if (!drawCallRange) return;
    clearWaterColumnTexture(drawCallRange.drawCall);
    drawCallRange.drawRanges.length = 0;
}

type DeleteableResource = {
    delete(): void;
};

function logMapSquareFailure(mapX: number, mapY: number, label: string, error: unknown): void {
    console.log("[WebGLMapSquare] Resource operation failed", {
        mapX,
        mapY,
        label,
        error,
    });
}

function runMapSquareAction(mapX: number, mapY: number, label: string, action: () => void): void {
    try {
        action();
    } catch (error) {
        logMapSquareFailure(mapX, mapY, label, error);
    }
}

function deleteMapSquareResource(
    mapX: number,
    mapY: number,
    label: string,
    resource: DeleteableResource | undefined,
): void {
    if (!resource) return;
    runMapSquareAction(mapX, mapY, label, () => resource.delete());
}

function getWorldEntityOverlayMapId(worldViewId: number): number {
    const overlayMapX = 200 + (worldViewId | 0);
    const overlayMapY = 200 + (worldViewId | 0);
    return getMapSquareId(overlayMapX, overlayMapY);
}

function resolveNpcOwnerPlacement(
    currentMapId: number,
    currentMapX: number,
    currentMapY: number,
    renderBaseTileX: number,
    renderBaseTileY: number,
    tileX: number,
    tileY: number,
    size: number,
    worldViewId?: number,
): {
    mapX: number;
    mapY: number;
    tileX: number;
    tileY: number;
    startX: number;
    startY: number;
    usesOverlayWorldView: boolean;
} {
    const normalizedWorldViewId =
        typeof worldViewId === "number" && worldViewId >= 0 ? worldViewId | 0 : -1;
    const overlayMapId =
        normalizedWorldViewId >= 0 ? getWorldEntityOverlayMapId(normalizedWorldViewId) : -1;
    const usesOverlayWorldView = normalizedWorldViewId >= 0 && (currentMapId | 0) === overlayMapId;

    if (usesOverlayWorldView) {
        const worldTileX = (renderBaseTileX + (tileX | 0)) | 0;
        const worldTileY = (renderBaseTileY + (tileY | 0)) | 0;
        const mapX = getMapIndexFromTile(worldTileX);
        const mapY = getMapIndexFromTile(worldTileY);
        const localTileX = worldTileX & (Scene.MAP_SQUARE_SIZE - 1);
        const localTileY = worldTileY & (Scene.MAP_SQUARE_SIZE - 1);
        return {
            mapX,
            mapY,
            tileX: localTileX,
            tileY: localTileY,
            startX: (localTileX * 128 + (size | 0) * 64) | 0,
            startY: (localTileY * 128 + (size | 0) * 64) | 0,
            usesOverlayWorldView: true,
        };
    }

    const localTileX = tileX | 0;
    const localTileY = tileY | 0;
    return {
        mapX: currentMapX | 0,
        mapY: currentMapY | 0,
        tileX: localTileX,
        tileY: localTileY,
        startX: (localTileX * 128 + (size | 0) * 64) | 0,
        startY: (localTileY * 128 + (size | 0) * 64) | 0,
        usesOverlayWorldView: false,
    };
}

type DoorGeometryResources = {
    interleavedBuffer: GpuInterleavedBuffer;
    indexBuffer: GpuIndexBuffer;
    vertexArray: VertexArray;
    modelInfoTexture: Texture;
    modelInfoTextureAlpha: Texture;
    modelInfoTextureLod: Texture;
    modelInfoTextureLodAlpha: Texture;
    modelInfoTextureInteract: Texture;
    modelInfoTextureInteractAlpha: Texture;
    modelInfoTextureInteractLod: Texture;
    modelInfoTextureInteractLodAlpha: Texture;
    drawCall: DrawCallRange;
    drawCallAlpha: DrawCallRange;
    drawCallLod: DrawCallRange;
    drawCallLodAlpha: DrawCallRange;
    drawCallInteract: DrawCallRange;
    drawCallInteractAlpha: DrawCallRange;
    drawCallInteractLod: DrawCallRange;
    drawCallInteractLodAlpha: DrawCallRange;
    planes?: {
        main: Uint8Array;
        alpha: Uint8Array;
        lod: Uint8Array;
        lodAlpha: Uint8Array;
        interact: Uint8Array;
        interactAlpha: Uint8Array;
        interactLod: Uint8Array;
        interactLodAlpha: Uint8Array;
    };
};

type GroundItemGeometryResources = {
    gearTexturesByOffset?: ReadonlyMap<number, readonly number[]>;
    interleavedBuffer: GpuInterleavedBuffer;
    indexBuffer: GpuIndexBuffer;
    vertexArray: VertexArray;
    modelInfoTexture: Texture;
    modelInfoTextureAlpha: Texture;
    modelInfoTextureLod: Texture;
    modelInfoTextureLodAlpha: Texture;
    modelInfoTextureInteract: Texture;
    modelInfoTextureInteractAlpha: Texture;
    modelInfoTextureInteractLod: Texture;
    modelInfoTextureInteractLodAlpha: Texture;
    drawCall: DrawCallRange;
    drawCallAlpha: DrawCallRange;
    drawCallLod: DrawCallRange;
    drawCallLodAlpha: DrawCallRange;
    drawCallInteract: DrawCallRange;
    drawCallInteractAlpha: DrawCallRange;
    drawCallInteractLod: DrawCallRange;
    drawCallInteractLodAlpha: DrawCallRange;
    planes?: {
        main: Uint8Array;
        alpha: Uint8Array;
        lod: Uint8Array;
        lodAlpha: Uint8Array;
        interact: Uint8Array;
        interactAlpha: Uint8Array;
        interactLod: Uint8Array;
        interactLodAlpha: Uint8Array;
    };
};

type UnderwaterDraw = {
    batch: DrawCallRange;
    planes?: Uint8Array;
    alpha: boolean;
    background: boolean;
};

type UnderwaterGeometryResources = {
    bed?: DoorGeometryResources;
    background?: DoorGeometryResources;
    columns: Texture;
    columnBytes: number;
    draws: UnderwaterDraw[];
};

function createLocGeometryResources(
    app: PicoApp,
    mainProgram: Program,
    mainAlphaProgram: Program,
    textureArray: Texture,
    textureMaterials: Texture,
    waterTextures: Texture,
    sceneUniformBuffer: UniformBuffer,
    heightMapTexture: Texture,
    waterMaskTexture: Texture,
    mapPos: vec2,
    borderSize: number,
    timeLoaded: number,
    geometry: LocGeometryData,
    prepared?: Map<ArrayBufferView, VertexBuffer>,
): DoorGeometryResources | undefined {
    if (geometry.vertices.length === 0 || geometry.indices.length === 0) {
        return undefined;
    }

    const stride = geometry.vertexStride ?? PackedVertexBuffer.STRIDE;
    const interleavedBuffer = takePreparedBuffer(prepared, geometry.vertices) ?? app.createInterleavedBuffer(stride, geometry.vertices);
    const indexBuffer = takePreparedBuffer(prepared, geometry.indices) ?? app.createIndexBuffer(PicoGL.UNSIGNED_INT, geometry.indices);
    const vertexArray = createWorldVertexArray(app, interleavedBuffer, indexBuffer, stride);

    const modelInfoTexture = createModelInfoTexture(app, geometry.modelTextureData);
    const modelInfoTextureAlpha = createModelInfoTexture(app, geometry.modelTextureDataAlpha);
    const modelInfoTextureLod = createModelInfoTexture(app, geometry.modelTextureDataLod);
    const modelInfoTextureLodAlpha = createModelInfoTexture(app, geometry.modelTextureDataLodAlpha);
    const modelInfoTextureInteract = createModelInfoTexture(app, geometry.modelTextureDataInteract);
    const modelInfoTextureInteractAlpha = createModelInfoTexture(
        app,
        geometry.modelTextureDataInteractAlpha,
    );
    const modelInfoTextureInteractLod = createModelInfoTexture(
        app,
        geometry.modelTextureDataInteractLod,
    );
    const modelInfoTextureInteractLodAlpha = createModelInfoTexture(
        app,
        geometry.modelTextureDataInteractLodAlpha,
    );

    const createDrawCall = (
        program: Program,
        modelInfoTexture: Texture,
        drawRanges: DrawRange[],
    ): DrawCallRange => {
        const drawCall = app
            .createDrawCall(program, vertexArray)
            .uniformBlock("SceneUniforms", sceneUniformBuffer)
            .uniform("u_hdpsNativeGeometry", stride === PackedVertexBuffer.NATIVE_STRIDE)
            .uniform("u_timeLoaded", timeLoaded)
            .uniform("u_mapPos", mapPos)
            .uniform("u_roofPlaneLimit", 3.0)
            .uniform("u_worldEntityTransform", WebGLMapSquare.IDENTITY_MAT4)
            .uniform("u_worldEntityOpacity", 1.0)
            .texture("u_textures", textureArray)
            .texture("u_textureMaterials", textureMaterials)
            .texture("u_waterTextures", waterTextures)
            .texture("u_heightMap", heightMapTexture)
            .texture("u_waterMask", waterMaskTexture)
            .uniform("u_sceneBorderSize", borderSize)
            .texture("u_modelInfoTexture", modelInfoTexture)
            .drawRanges(...drawRanges);
        return { drawCall, drawRanges };
    };

    const planes =
        geometry.drawRangesPlanes.length > 0
            ? {
                  main: geometry.drawRangesPlanes,
                  alpha: geometry.drawRangesAlphaPlanes,
                  lod: geometry.drawRangesLodPlanes,
                  lodAlpha: geometry.drawRangesLodAlphaPlanes,
                  interact: geometry.drawRangesInteractPlanes,
                  interactAlpha: geometry.drawRangesInteractAlphaPlanes,
                  interactLod: geometry.drawRangesInteractLodPlanes,
                  interactLodAlpha: geometry.drawRangesInteractLodAlphaPlanes,
              }
            : undefined;

    return {
        interleavedBuffer,
        indexBuffer,
        vertexArray,
        modelInfoTexture,
        modelInfoTextureAlpha,
        modelInfoTextureLod,
        modelInfoTextureLodAlpha,
        modelInfoTextureInteract,
        modelInfoTextureInteractAlpha,
        modelInfoTextureInteractLod,
        modelInfoTextureInteractLodAlpha,
        drawCall: createDrawCall(mainProgram, modelInfoTexture, geometry.drawRanges),
        drawCallAlpha: createDrawCall(
            mainAlphaProgram,
            modelInfoTextureAlpha,
            geometry.drawRangesAlpha,
        ),
        drawCallLod: createDrawCall(mainProgram, modelInfoTextureLod, geometry.drawRangesLod),
        drawCallLodAlpha: createDrawCall(
            mainAlphaProgram,
            modelInfoTextureLodAlpha,
            geometry.drawRangesLodAlpha,
        ),
        drawCallInteract: createDrawCall(
            mainProgram,
            modelInfoTextureInteract,
            geometry.drawRangesInteract,
        ),
        drawCallInteractAlpha: createDrawCall(
            mainAlphaProgram,
            modelInfoTextureInteractAlpha,
            geometry.drawRangesInteractAlpha,
        ),
        drawCallInteractLod: createDrawCall(
            mainProgram,
            modelInfoTextureInteractLod,
            geometry.drawRangesInteractLod,
        ),
        drawCallInteractLodAlpha: createDrawCall(
            mainAlphaProgram,
            modelInfoTextureInteractLodAlpha,
            geometry.drawRangesInteractLodAlpha,
        ),
        planes,
    };
}

export class WebGLMapSquare {
    farOnly = false;
    get geometryGpuBytes(): number {
        let bytes = this.interleavedBuffer.byteLength + this.indexBuffer.byteLength;
        for (const group of [this.loc, this.door, this.groundItems]) {
            if (group) bytes += group.interleavedBuffer.byteLength + group.indexBuffer.byteLength;
        }
        for (const group of [this.underwater?.bed, this.underwater?.background]) {
            if (group) bytes += group.interleavedBuffer.byteLength + group.indexBuffer.byteLength;
        }
        bytes += this.underwater?.columnBytes ?? 0;
        return bytes + (this.npcInterleavedBuffer?.byteLength ?? 0) + (this.npcIndexBuffer?.byteLength ?? 0);
    }
    private static readonly pendingGeometry = new Map<SdMapData,
        { app: PicoApp; upload: MapGeometryUpload<VertexBuffer> }>();

    static prepareLoad(app: PicoApp, data: SdMapData): boolean {
        prepareMapTriangleCorners(data);
        let pending = this.pendingGeometry.get(data);
        if (!pending) {
            const sources = mapGeometrySources(data, true);
            if (sources.reduce((sum, source) => sum + source.data.byteLength, 0) <= MapGeometryUpload.FRAME_BYTES) return true;
            const upload = new MapGeometryUpload(sources, (source) => source.index
                ? app.createIndexBuffer(PicoGL.UNSIGNED_INT, 3, source.data.byteLength / 4)
                : app.createInterleavedBuffer(source.stride, source.data.byteLength),
                (buffer, bytes, offset) => buffer.data(bytes, offset), (buffer) => buffer.delete());
            pending = { app, upload };
            this.pendingGeometry.set(data, pending);
        }
        try {
            return pending.upload.step();
        } catch (error) {
            this.cancelPreparedLoad(data);
            throw error;
        }
    }

    static cancelPreparedLoad(data: SdMapData): void {
        this.pendingGeometry.get(data)?.upload.dispose();
        this.pendingGeometry.delete(data);
    }

    static cancelPreparedLoads(app: PicoApp): void {
        for (const [data, pending] of this.pendingGeometry) {
            if (pending.app === app) this.cancelPreparedLoad(data);
        }
    }
    readonly locDataChangedListeners = new Set<() => void>();
    tileOverlays?: Int16Array[][];
    tileGroundMaterials?: Uint8Array[][];

    static readonly IDENTITY_MAT4 = mat4.create() as Float32Array;

    readonly id: number;
    interactionPlane: number;

    npcDataTextureOffsets: number[];
    projectileDataTextureOffsets?: number[];
    playerDataTextureOffsets: number[];
    worldGfxDataTextureOffsets: number[];
    // Dynamic NPC occupancy counters per plane
    private npcOccCounts: Uint16Array[];
    // Dynamic Player occupancy counters per plane
    private playerOccCounts: Uint16Array[];
    // Reusable buffer for getLocIdsAtLocal to avoid per-call allocations
    private locIdsAtLocalBuffer: number[] = [];
    // Reusable buffer for getLocTypeRotsAtLocal to avoid per-call allocations
    private locTypeRotsAtLocalBuffer: number[] = [];
    /** Static loc ambient sound emitters; built lazily by the renderer, cleared on scene data refresh. */
    private loc?: DoorGeometryResources;
    private readonly locAnimationUpdater = new LocAnimationUpdater();
    private locDrawRangePlanes?: NonNullable<DoorGeometryResources["planes"]>;
    private door?: DoorGeometryResources;
    private doorDrawRangePlanes?: NonNullable<DoorGeometryResources["planes"]>;
    private groundItems?: GroundItemGeometryResources;
    private groundItemDrawRangePlanes?: NonNullable<GroundItemGeometryResources["planes"]>;
    private underwater?: UnderwaterGeometryResources;

    private npcInterleavedBuffer?: GpuInterleavedBuffer;
    private npcIndexBuffer?: GpuIndexBuffer;
    private npcVertexArray?: VertexArray;
    drawCallNpc?: DrawCallRange;

    objSurfaceHeights?: Int16Array[][];
    weatherObjectTops?: SdMapData["weatherObjectTops"];

    npcEntityIds: number[] = [];
    npcIdleFrames: AnimationFrames[] = [];
    npcWalkFrames: (AnimationFrames | undefined)[] = [];
    npcExtraAnims: Array<Record<number, AnimationFrames> | undefined> = [];
    npcExtraFrameLengths: Array<Record<number, number[] | undefined> | undefined> = [];
    npcIdleFrameLengths: number[][] = [];
    npcWalkFrameLengths: (number[] | undefined)[] = [];

    static load(
        seqTypeLoader: SeqTypeLoader,
        seqFrameLoader: SeqFrameLoader,
        npcTypeLoader: NpcTypeLoader,
        basTypeLoader: BasTypeLoader,
        app: PicoApp,
        mainProgram: Program,
        mainAlphaProgram: Program,
        npcProgram: Program,
        textureArray: Texture,
        textureMaterials: Texture,
        waterTextures: Texture,
        sceneUniformBuffer: UniformBuffer,
        mapData: SdMapData,
        time: number,
        clientCycle: number,
        frame: number,
        npcEcs?: NpcEcs,
    ): WebGLMapSquare {
        prepareMapTriangleCorners(mapData);
        const prepared = this.pendingGeometry.get(mapData)?.upload.take();
        this.pendingGeometry.delete(mapData);
        const { mapX, mapY, borderSize, tileRenderFlags } = mapData;

        const collisionMaps = mapData.collisionDatas.map(CollisionMap.fromData);

        const usedRenderX = mapData.renderPosX ?? mapX;
        const usedRenderY = mapData.renderPosY ?? mapY;
        if (mapData.renderPosX != null) {
            console.log(
                `[WebGLMapSquare] Using renderPos: (${usedRenderX}, ${usedRenderY}) instead of mapXY (${mapX}, ${mapY})`,
            );
        }
        const mapPos = vec2.fromValues(usedRenderX, usedRenderY);

        const stride = mapData.vertexStride ?? PackedVertexBuffer.STRIDE;
        const interleavedBuffer = takePreparedBuffer(prepared, mapData.vertices) ?? app.createInterleavedBuffer(stride, mapData.vertices);
        const indexBuffer = takePreparedBuffer(prepared, mapData.indices) ?? app.createIndexBuffer(PicoGL.UNSIGNED_INT, mapData.indices);

        const vertexArray = createWorldVertexArray(app, interleavedBuffer, indexBuffer, stride);

        const modelInfoTexture = createModelInfoTexture(app, mapData.modelTextureData);
        const modelInfoTextureAlpha = createModelInfoTexture(app, mapData.modelTextureDataAlpha);

        const modelInfoTextureLod = createModelInfoTexture(app, mapData.modelTextureDataLod);
        const modelInfoTextureLodAlpha = createModelInfoTexture(
            app,
            mapData.modelTextureDataLodAlpha,
        );

        const modelInfoTextureInteract = createModelInfoTexture(
            app,
            mapData.modelTextureDataInteract,
        );
        const modelInfoTextureInteractAlpha = createModelInfoTexture(
            app,
            mapData.modelTextureDataInteractAlpha,
        );

        const modelInfoTextureInteractLod = createModelInfoTexture(
            app,
            mapData.modelTextureDataInteractLod,
        );
        const modelInfoTextureInteractLodAlpha = createModelInfoTexture(
            app,
            mapData.modelTextureDataInteractLodAlpha,
        );

        const heightMapSize = mapData.heightMapSize ?? Scene.MAP_SQUARE_SIZE + borderSize * 2;
        const heightMapTexture = app.createTextureArray(
            withSurfaceLayers(mapData.heightMapTextureData, heightMapSize),
            heightMapSize,
            heightMapSize,
            HEIGHT_MAP_LAYERS,
            {
                internalFormat: PicoGL.R16I,
                minFilter: PicoGL.NEAREST,
                magFilter: PicoGL.NEAREST,
                type: PicoGL.SHORT,
                wrapS: PicoGL.CLAMP_TO_EDGE,
                wrapT: PicoGL.CLAMP_TO_EDGE,
            },
        );
        const waterMaskTexture = app.createTextureArray(
            mapData.waterMaskTextureData,
            heightMapSize,
            heightMapSize,
            Scene.MAX_LEVELS,
            {
                internalFormat: PicoGL.RGBA8,
                minFilter: PicoGL.NEAREST,
                magFilter: PicoGL.NEAREST,
                type: PicoGL.UNSIGNED_BYTE,
                wrapS: PicoGL.CLAMP_TO_EDGE,
                wrapT: PicoGL.CLAMP_TO_EDGE,
            },
        );

        // const time = performance.now() * 0.001;

        const createDrawCall = (
            program: Program,
            modelInfoTexture: Texture | undefined,
            drawRanges: DrawRange[],
            vertexArrayOverride?: VertexArray,
        ): DrawCallRange => {
            const vao = vertexArrayOverride ?? vertexArray;
            const drawCall = app
                .createDrawCall(program, vao)
                .uniformBlock("SceneUniforms", sceneUniformBuffer)
                .uniform("u_hdpsNativeGeometry", stride === PackedVertexBuffer.NATIVE_STRIDE)
                .uniform("u_timeLoaded", time)
                .uniform("u_mapPos", mapPos)
                .uniform("u_roofPlaneLimit", 3.0)
                .uniform("u_worldEntityTransform", WebGLMapSquare.IDENTITY_MAT4)
                .uniform("u_worldEntityOpacity", 1.0)
                // .uniform("u_drawIdOffset", drawIdOffset)
                .texture("u_textures", textureArray)
                .texture("u_textureMaterials", textureMaterials)
                .texture("u_waterTextures", waterTextures)
                .texture("u_heightMap", heightMapTexture)
                .texture("u_waterMask", waterMaskTexture)
                .uniform("u_sceneBorderSize", borderSize)
                // .texture("u_modelInfoTexture", modelInfoTexture)
                .drawRanges(...drawRanges);
            if (modelInfoTexture) {
                drawCall.texture("u_modelInfoTexture", modelInfoTexture);
            }
            return {
                drawCall,
                drawRanges,
            };
        };

        const drawCall = createDrawCall(mainProgram, modelInfoTexture, mapData.drawRanges);
        const drawCallAlpha = createDrawCall(
            mainAlphaProgram,
            modelInfoTextureAlpha,
            mapData.drawRangesAlpha,
        );

        const drawCallLod = createDrawCall(mainProgram, modelInfoTextureLod, mapData.drawRangesLod);
        const drawCallLodAlpha = createDrawCall(
            mainAlphaProgram,
            modelInfoTextureLodAlpha,
            mapData.drawRangesLodAlpha,
        );

        const drawCallInteract = createDrawCall(
            mainProgram,
            modelInfoTextureInteract,
            mapData.drawRangesInteract,
        );
        const drawCallInteractAlpha = createDrawCall(
            mainAlphaProgram,
            modelInfoTextureInteractAlpha,
            mapData.drawRangesInteractAlpha,
        );

        const drawCallInteractLod = createDrawCall(
            mainProgram,
            modelInfoTextureInteractLod,
            mapData.drawRangesInteractLod,
        );
        const drawCallInteractLodAlpha = createDrawCall(
            mainAlphaProgram,
            modelInfoTextureInteractLodAlpha,
            mapData.drawRangesInteractLodAlpha,
        );

        let doorResources: DoorGeometryResources | undefined;
        if (mapData.doorVertices.length > 0 && mapData.doorIndices.length > 0) {
            const doorInterleavedBuffer = takePreparedBuffer(prepared, mapData.doorVertices) ?? app.createInterleavedBuffer(stride, mapData.doorVertices);
            const doorIndexBuffer = takePreparedBuffer(prepared, mapData.doorIndices) ?? app.createIndexBuffer(PicoGL.UNSIGNED_INT, mapData.doorIndices);
            const doorVertexArray = createWorldVertexArray(app, doorInterleavedBuffer, doorIndexBuffer, stride);

            const doorModelInfoTexture = createModelInfoTexture(app, mapData.doorModelTextureData);
            const doorModelInfoTextureAlpha = createModelInfoTexture(
                app,
                mapData.doorModelTextureDataAlpha,
            );

            const doorModelInfoTextureLod = createModelInfoTexture(
                app,
                mapData.doorModelTextureDataLod,
            );
            const doorModelInfoTextureLodAlpha = createModelInfoTexture(
                app,
                mapData.doorModelTextureDataLodAlpha,
            );

            const doorModelInfoTextureInteract = createModelInfoTexture(
                app,
                mapData.doorModelTextureDataInteract,
            );
            const doorModelInfoTextureInteractAlpha = createModelInfoTexture(
                app,
                mapData.doorModelTextureDataInteractAlpha,
            );

            const doorModelInfoTextureInteractLod = createModelInfoTexture(
                app,
                mapData.doorModelTextureDataInteractLod,
            );
            const doorModelInfoTextureInteractLodAlpha = createModelInfoTexture(
                app,
                mapData.doorModelTextureDataInteractLodAlpha,
            );

            const doorDrawCall = createDrawCall(
                mainProgram,
                doorModelInfoTexture,
                mapData.doorDrawRanges,
                doorVertexArray,
            );
            const doorDrawCallAlpha = createDrawCall(
                mainAlphaProgram,
                doorModelInfoTextureAlpha,
                mapData.doorDrawRangesAlpha,
                doorVertexArray,
            );
            const doorDrawCallLod = createDrawCall(
                mainProgram,
                doorModelInfoTextureLod,
                mapData.doorDrawRangesLod,
                doorVertexArray,
            );
            const doorDrawCallLodAlpha = createDrawCall(
                mainAlphaProgram,
                doorModelInfoTextureLodAlpha,
                mapData.doorDrawRangesLodAlpha,
                doorVertexArray,
            );
            const doorDrawCallInteract = createDrawCall(
                mainProgram,
                doorModelInfoTextureInteract,
                mapData.doorDrawRangesInteract,
                doorVertexArray,
            );
            const doorDrawCallInteractAlpha = createDrawCall(
                mainAlphaProgram,
                doorModelInfoTextureInteractAlpha,
                mapData.doorDrawRangesInteractAlpha,
                doorVertexArray,
            );
            const doorDrawCallInteractLod = createDrawCall(
                mainProgram,
                doorModelInfoTextureInteractLod,
                mapData.doorDrawRangesInteractLod,
                doorVertexArray,
            );
            const doorDrawCallInteractLodAlpha = createDrawCall(
                mainAlphaProgram,
                doorModelInfoTextureInteractLodAlpha,
                mapData.doorDrawRangesInteractLodAlpha,
                doorVertexArray,
            );

            const doorPlanes =
                mapData.doorDrawRangesPlanes.length > 0
                    ? {
                          main: mapData.doorDrawRangesPlanes,
                          alpha: mapData.doorDrawRangesAlphaPlanes,
                          lod: mapData.doorDrawRangesLodPlanes,
                          lodAlpha: mapData.doorDrawRangesLodAlphaPlanes,
                          interact: mapData.doorDrawRangesInteractPlanes,
                          interactAlpha: mapData.doorDrawRangesInteractAlphaPlanes,
                          interactLod: mapData.doorDrawRangesInteractLodPlanes,
                          interactLodAlpha: mapData.doorDrawRangesInteractLodAlphaPlanes,
                      }
                    : undefined;

            doorResources = {
                interleavedBuffer: doorInterleavedBuffer,
                indexBuffer: doorIndexBuffer,
                vertexArray: doorVertexArray,
                modelInfoTexture: doorModelInfoTexture,
                modelInfoTextureAlpha: doorModelInfoTextureAlpha,
                modelInfoTextureLod: doorModelInfoTextureLod,
                modelInfoTextureLodAlpha: doorModelInfoTextureLodAlpha,
                modelInfoTextureInteract: doorModelInfoTextureInteract,
                modelInfoTextureInteractAlpha: doorModelInfoTextureInteractAlpha,
                modelInfoTextureInteractLod: doorModelInfoTextureInteractLod,
                modelInfoTextureInteractLodAlpha: doorModelInfoTextureInteractLodAlpha,
                drawCall: doorDrawCall,
                drawCallAlpha: doorDrawCallAlpha,
                drawCallLod: doorDrawCallLod,
                drawCallLodAlpha: doorDrawCallLodAlpha,
                drawCallInteract: doorDrawCallInteract,
                drawCallInteractAlpha: doorDrawCallInteractAlpha,
                drawCallInteractLod: doorDrawCallInteractLod,
                drawCallInteractLodAlpha: doorDrawCallInteractLodAlpha,
                planes: doorPlanes,
            };
        }

        const locResources = createLocGeometryResources(
            app,
            mainProgram,
            mainAlphaProgram,
            textureArray,
            textureMaterials,
            waterTextures,
            sceneUniformBuffer,
            heightMapTexture,
            waterMaskTexture,
            mapPos,
            borderSize,
            time,
            mapData.loc,
            prepared,
        );

        let npcInterleavedBuffer: GpuInterleavedBuffer | undefined;
        let npcIndexBuffer: GpuIndexBuffer | undefined;
        let npcVertexArray: VertexArray | undefined;

        if (mapData.npcVertices.length > 0 && mapData.npcIndices.length > 0) {
            npcInterleavedBuffer = takePreparedBuffer(prepared, mapData.npcVertices) ?? app.createInterleavedBuffer(mapData.npcVertexStride, mapData.npcVertices);
            npcIndexBuffer = takePreparedBuffer(prepared, mapData.npcIndices) ?? app.createIndexBuffer(PicoGL.UNSIGNED_INT, mapData.npcIndices);
            npcVertexArray = bindActorVertexBuffer(app.createVertexArray(), npcInterleavedBuffer)
                .indexBuffer(npcIndexBuffer);
        }

        // DynamicObject/loc animations are driven by Client.cycle (20ms).
        const cycle = clientCycle | 0;

        const locsAnimated: LocAnimated[] = [];
        for (const loc of mapData.locsAnimated) {
            const seqType = seqTypeLoader.load(loc.seqId);
            locsAnimated.push(
                new LocAnimated(
                    loc.drawRangeIndex,
                    loc.drawRangeAlphaIndex,

                    loc.drawRangeLodIndex,
                    loc.drawRangeLodAlphaIndex,

                    loc.drawRangeInteractIndex,
                    loc.drawRangeInteractAlphaIndex,

                    loc.drawRangeInteractLodIndex,
                    loc.drawRangeInteractLodAlphaIndex,

                    loc.anim,
                    seqType,
                    cycle,
                    loc.randomStart,

                    // Position and ID for ambient sounds
                    loc.locId,
                    loc.x,
                    loc.y,
                    loc.level,
                    loc.rotation,
                    loc.preparedOrigin,
                ),
            );
        }

        const npcEntityIds: number[] = [];
        const npcIdleFrames: AnimationFrames[] = [];
        const npcWalkFrames: (AnimationFrames | undefined)[] = [];
        const npcExtraAnims: (Record<number, AnimationFrames> | undefined)[] = [];
        const npcExtraFrameLengths: (Record<number, number[] | undefined> | undefined)[] = [];
        const npcIdleFrameLengths: number[][] = [];
        const npcWalkFrameLengths: (number[] | undefined)[] = [];
        const currentMapId = getMapSquareId(mapX, mapY) | 0;
        const renderBaseTileX = Math.floor(usedRenderX * Scene.MAP_SQUARE_SIZE);
        const renderBaseTileY = Math.floor(usedRenderY * Scene.MAP_SQUARE_SIZE);
        for (const npc of mapData.npcs) {
            const npcType = npcTypeLoader.load(npc.id);
            npcIdleFrames.push(npc.idleAnim);
            npcWalkFrames.push(npc.walkAnim);
            // Build per-frame durations based on SeqType frameLengths (or skeletal: 1 per frame)
            const idleSeqId = npcType.getIdleSeqId(basTypeLoader);
            let idleLens: number[] = new Array(npc.idleAnim.frames.length).fill(1);
            if (idleSeqId !== -1) {
                const seq = seqTypeLoader.load(idleSeqId);
                if (seq.isSkeletalSeq()) {
                    // already baked per-timestep
                    idleLens.fill(1);
                } else {
                    for (let i = 0; i < idleLens.length; i++) {
                        idleLens[i] = seq.getFrameLength(seqFrameLoader, i) | 0;
                    }
                }
            }
            npcIdleFrameLengths.push(idleLens);

            const walkSeqId = npcType.getWalkSeqId(basTypeLoader);
            if (npc.walkAnim) {
                let walkLens: number[] = new Array(npc.walkAnim.frames.length).fill(1);
                if (walkSeqId !== -1) {
                    const seqW = seqTypeLoader.load(walkSeqId);
                    if (seqW.isSkeletalSeq()) {
                        walkLens.fill(1);
                    } else {
                        for (let i = 0; i < walkLens.length; i++) {
                            walkLens[i] = seqW.getFrameLength(seqFrameLoader, i) | 0;
                        }
                    }
                }
                npcWalkFrameLengths.push(walkLens);
            } else {
                npcWalkFrameLengths.push(undefined);
            }
            if (npc.extraAnims && npc.extraAnims.length > 0) {
                const extraAnimMap: Record<number, AnimationFrames> = {};
                const extraLenMap: Record<number, number[] | undefined> = {};
                for (const extra of npc.extraAnims) {
                    extraAnimMap[extra.seqId] = extra.anim;
                    extraLenMap[extra.seqId] = extra.frameLengths.slice();
                }
                npcExtraAnims.push(extraAnimMap);
                npcExtraFrameLengths.push(extraLenMap);
            } else {
                npcExtraAnims.push(undefined);
                npcExtraFrameLengths.push(undefined);
            }
            if (npcEcs) {
                runMapSquareAction(mapX, mapY, "npcEcs.createNpc.initial", () => {
                    const npcWorldViewId =
                        typeof npc.worldViewId === "number" ? npc.worldViewId | 0 : -1;
                    const serverIdRaw =
                        typeof npc.serverId === "number" ? npc.serverId | 0 : undefined;
                    const placement = resolveNpcOwnerPlacement(
                        currentMapId,
                        mapX,
                        mapY,
                        renderBaseTileX,
                        renderBaseTileY,
                        npc.tileX | 0,
                        npc.tileY | 0,
                        npcType.size | 0,
                        npcWorldViewId,
                    );
                    let ecsId = 0;
                    if (serverIdRaw !== undefined && serverIdRaw > 0) {
                        const mapped = npcEcs.getEcsIdForServer(serverIdRaw | 0);
                        if (mapped !== undefined && npcEcs.isActive(mapped | 0)) {
                            const ownerMapId = getMapSquareId(placement.mapX, placement.mapY) | 0;
                            const mappedMapId = npcEcs.getMapId(mapped | 0) | 0;
                            if ((mappedMapId | 0) !== (ownerMapId | 0)) {
                                npcEcs.rebaseToMapSquare(
                                    mapped | 0,
                                    placement.mapX,
                                    placement.mapY,
                                );
                            }
                            ecsId = mapped | 0;
                        }
                    }
                    if (ecsId === 0) {
                        ecsId = npcEcs.createNpc(
                            placement.mapX,
                            placement.mapY,
                            npcType.id | 0,
                            npcType.size | 0,
                            placement.startX,
                            placement.startY,
                            npc.level | 0,
                            0,
                            placement.tileX,
                            placement.tileY,
                            (npcType.rotationSpeed | 0) as number,
                        );
                    }
                    if (npcWorldViewId >= 0) {
                        npcEcs.setWorldViewId(ecsId, npcWorldViewId);
                    }
                    if (serverIdRaw !== undefined && serverIdRaw > 0) {
                        if ((npcEcs.getServerId(ecsId) | 0) !== (serverIdRaw | 0)) {
                            npcEcs.setServerMapping(ecsId, serverIdRaw | 0);
                        }
                    }
                    npcEntityIds.push(ecsId);
                });
            }
        }

        // Initial collision flagging at spawn positions (ECS-only)
        const occInit: { plane: number; x: number; y: number }[] = [];
        for (let idx = 0; idx < mapData.npcs.length; idx++) {
            const npc = mapData.npcs[idx];
            const npcType = npcTypeLoader.load(npc.id);
            const size = npcType.size | 0;
            const tileX = npc.tileX | 0;
            const tileY = npc.tileY | 0;
            // Effective plane considering bridge flag
            let plane = npc.level | 0;
            if (
                plane < 3 &&
                ((tileRenderFlags[1]?.[tileX + borderSize]?.[tileY + borderSize] ?? 0) & 0x2) === 2
            ) {
                plane++;
            }
            const cm = collisionMaps[plane];
            for (let fx = tileX; fx < tileX + size; fx++) {
                for (let fy = tileY; fy < tileY + size; fy++) {
                    cm.flag(fx + borderSize, fy + borderSize, CollisionFlag.BLOCK_NPCS);
                    occInit.push({ plane, x: fx, y: fy });
                }
            }
        }

        const hasNpcGeometry = mapData.npcs.length > 0;
        const drawRangesNpc = hasNpcGeometry
            ? new Array(mapData.npcs.length).fill(0).map(() => newDrawRange(0, 0, 1))
            : [];

        const drawCallNpc =
            hasNpcGeometry && npcVertexArray
                ? createDrawCall(npcProgram, undefined, drawRangesNpc, npcVertexArray)
                : undefined;

        const planes = {
            main: mapData.drawRangesPlanes,
            alpha: mapData.drawRangesAlphaPlanes,
            lod: mapData.drawRangesLodPlanes,
            lodAlpha: mapData.drawRangesLodAlphaPlanes,
            interact: mapData.drawRangesInteractPlanes,
            interactAlpha: mapData.drawRangesInteractAlphaPlanes,
            interactLod: mapData.drawRangesInteractLodPlanes,
            interactLodAlpha: mapData.drawRangesInteractLodAlphaPlanes,
        } as const;

        const mapSquare = new WebGLMapSquare(
            mapX,
            mapY,
            usedRenderX,
            usedRenderY,

            borderSize,
            tileRenderFlags,
            mapData.bridgeSurfaceFlags,
            collisionMaps,

            time,
            frame,

            interleavedBuffer,
            indexBuffer,
            vertexArray,

            heightMapTexture,
            waterMaskTexture,

            modelInfoTexture,
            modelInfoTextureAlpha,

            modelInfoTextureLod,
            modelInfoTextureLodAlpha,

            modelInfoTextureInteract,
            modelInfoTextureInteractAlpha,

            modelInfoTextureInteractLod,
            modelInfoTextureInteractLodAlpha,

            drawCall,
            drawCallAlpha,

            drawCallLod,
            drawCallLodAlpha,

            drawCallInteract,
            drawCallInteractAlpha,

            drawCallInteractLod,
            drawCallInteractLodAlpha,
            locResources,
            doorResources,

            npcInterleavedBuffer,
            npcIndexBuffer,
            npcVertexArray,
            drawCallNpc,

            locsAnimated,
            npcEntityIds,
            npcIdleFrames,
            npcWalkFrames,
            npcExtraAnims,
            npcExtraFrameLengths,
            npcIdleFrameLengths,
            npcWalkFrameLengths,

            mapData.heightMapTextureData,
            mapData.terrainPickTileOffsets,
            mapData.terrainPickVertices,
            mapData.terrainPickPlanes,
            heightMapSize,
            npcEcs,
            planes,
            mapData.tileLocOffsetsByLevel,
            mapData.tileLocIdsByLevel,
            mapData.tileLocTypeRotByLevel,
            mapData.tilePresenceByLevel,
        );
        mapSquare.roofLocPlanes = mapData.roofLocPlanes;
        mapSquare.objSurfaceHeights = mapData.objSurfaceHeights;
        mapSquare.weatherObjectTops = mapData.weatherObjectTops;
        mapSquare.tileOverlays = mapData.tileOverlays;
        mapSquare.tileGroundMaterials = mapData.groundMaterials;
        mapSquare.setTerrainShadow(app, mapData.terrainShadow);
        mapSquare.refreshUnderwaterGeometry(app, mainProgram, mainAlphaProgram, textureArray,
            textureMaterials, waterTextures, sceneUniformBuffer, mapData, time, prepared);
        // Initialize occupancy counters to match initial flags
        for (const c of occInit) {
            mapSquare.incNpcOcc(c.plane, c.x, c.y);
        }
        for (const unused of prepared?.values() ?? []) unused.delete();
        mapSquare.farOnly = !!mapData.farOnly;
        return mapSquare;
    }

    constructor(
        readonly mapX: number,
        readonly mapY: number,
        readonly renderPosX: number,
        readonly renderPosY: number,

        readonly borderSize: number,
        readonly tileRenderFlags: Uint8Array[][],
        readonly bridgeSurfaceFlags: Uint8Array[][] | undefined,
        public collisionMaps: CollisionMap[],

        readonly timeLoaded: number,
        readonly frameLoaded: number,

        public interleavedBuffer: VertexBuffer,
        public indexBuffer: VertexBuffer,
        public vertexArray: VertexArray,

        readonly heightMapTexture: Texture,
        readonly waterMaskTexture: Texture,

        // Model info
        public modelInfoTexture: Texture,
        public modelInfoTextureAlpha: Texture,

        public modelInfoTextureLod: Texture,
        public modelInfoTextureLodAlpha: Texture,

        public modelInfoTextureInteract: Texture,
        public modelInfoTextureInteractAlpha: Texture,

        public modelInfoTextureInteractLod: Texture,
        public modelInfoTextureInteractLodAlpha: Texture,

        // Draw calls
        public drawCall: DrawCallRange,
        public drawCallAlpha: DrawCallRange,

        public drawCallLod: DrawCallRange,
        public drawCallLodAlpha: DrawCallRange,

        public drawCallInteract: DrawCallRange,
        public drawCallInteractAlpha: DrawCallRange,

        public drawCallInteractLod: DrawCallRange,
        public drawCallInteractLodAlpha: DrawCallRange,
        loc: DoorGeometryResources | undefined,
        door: DoorGeometryResources | undefined,

        npcInterleavedBuffer: GpuInterleavedBuffer | undefined,
        npcIndexBuffer: GpuIndexBuffer | undefined,
        npcVertexArray: VertexArray | undefined,
        drawCallNpc: DrawCallRange | undefined,

        // Animated locs
        public locsAnimated: LocAnimated[],

        // ECS entity ids corresponding to spawns for this map
        npcEntityIds: number[],
        // Per-NPC anim frames (idle/walk) aligned with npcEntityIds index
        npcIdleFrames: AnimationFrames[],
        npcWalkFrames: (AnimationFrames | undefined)[],
        npcExtraAnims: Array<Record<number, AnimationFrames> | undefined>,
        npcExtraFrameLengths: Array<Record<number, number[] | undefined> | undefined>,
        // Per-NPC per-frame lengths (ticks) aligned with the above
        npcIdleFrameLengths: number[][],
        npcWalkFrameLengths: (number[] | undefined)[],
        // CPU-side height map copy
        readonly heightMapData: Int16Array,
        public terrainPickTileOffsets: Uint32Array,
        public terrainPickVertices: Float32Array,
        public terrainPickPlanes: Uint8Array,
        readonly heightMapSize: number,
        private readonly _npcEcs?: NpcEcs,
        public drawRangePlanes?: {
            main: Uint8Array;
            alpha: Uint8Array;
            lod: Uint8Array;
            lodAlpha: Uint8Array;
            interact: Uint8Array;
            interactAlpha: Uint8Array;
            interactLod: Uint8Array;
            interactLodAlpha: Uint8Array;
        },
        // Per-level CSR mapping of interior 64x64 tiles to loc IDs
        public tileLocOffsetsByLevel?: Uint32Array[],
        public tileLocIdsByLevel?: Int32Array[],
        public tileLocTypeRotByLevel?: Uint8Array[],
        public tilePresenceByLevel?: Uint8Array[],
        public roofLocPlanes?: Uint8Array,
    ) {
        this.id = getMapSquareId(mapX, mapY);
        /** When >= 0, all interaction/height queries on this map use this plane
         *  instead of the caller's basePlane.  Set for world entity overlays
         *  whose content lives on a specific source plane (e.g. boat deck = 1). */
        this.interactionPlane = -1;
        this.npcDataTextureOffsets = new Array(NPC_DATA_TEXTURE_BUFFER_SIZE).fill(-1);
        this.playerDataTextureOffsets = new Array(NPC_DATA_TEXTURE_BUFFER_SIZE).fill(-1);
        this.worldGfxDataTextureOffsets = new Array(NPC_DATA_TEXTURE_BUFFER_SIZE).fill(-1);
        this.npcInterleavedBuffer = npcInterleavedBuffer;
        this.npcIndexBuffer = npcIndexBuffer;
        this.npcVertexArray = npcVertexArray;
        this.drawCallNpc = drawCallNpc;
        this.loc = loc;
        if (loc?.planes) {
            this.locDrawRangePlanes = loc.planes;
        }
        this.door = door;
        if (door?.planes) {
            this.doorDrawRangePlanes = door.planes;
        }
        this.npcEntityIds = npcEntityIds;
        this.npcIdleFrames = npcIdleFrames;
        this.npcWalkFrames = npcWalkFrames;
        this.npcExtraAnims = npcExtraAnims;
        this.npcExtraFrameLengths = npcExtraFrameLengths;
        this.npcIdleFrameLengths = npcIdleFrameLengths;
        this.npcWalkFrameLengths = npcWalkFrameLengths;
        // Initialize per-plane occupancy counters aligned to collision map dimensions
        this.npcOccCounts = new Array(this.collisionMaps.length);
        this.playerOccCounts = new Array(this.collisionMaps.length);
        for (let p = 0; p < this.collisionMaps.length; p++) {
            const cm = this.collisionMaps[p];
            this.npcOccCounts[p] = new Uint16Array(cm.sizeX * cm.sizeY);
            this.playerOccCounts[p] = new Uint16Array(cm.sizeX * cm.sizeY);
        }
    }

    canRender(frameCount: number): boolean {
        return frameCount - this.frameLoaded >= FRAME_RENDER_DELAY;
    }

    getRenderBaseWorldX(): number {
        return this.renderPosX * Scene.MAP_SQUARE_SIZE;
    }

    getRenderBaseWorldY(): number {
        return this.renderPosY * Scene.MAP_SQUARE_SIZE;
    }

    getRenderBaseTileX(): number {
        return Math.floor(this.getRenderBaseWorldX());
    }

    getRenderBaseTileY(): number {
        return Math.floor(this.getRenderBaseWorldY());
    }

    getLocalTileSpan(): number {
        return Math.max(0, (this.heightMapSize | 0) - (this.borderSize | 0) * 2);
    }

    getObjSurfaceHeight(level: number, tileX: number, tileY: number): number {
        return objSurfaceHeightAt(this.objSurfaceHeights, level, tileX + this.borderSize, tileY + this.borderSize);
    }

    getTileRenderFlag(level: number, tileX: number, tileY: number): number {
        const row = this.tileRenderFlags[level]?.[tileX + this.borderSize];
        return row ? row[tileY + this.borderSize] | 0 : 0;
    }

    getGroundMaterial(level: number, tileX: number, tileY: number): number {
        return this.tileGroundMaterials?.[level]?.[tileX + this.borderSize]?.[tileY + this.borderSize] ?? 0;
    }

    isBridgeSurface(level: number, tileX: number, tileY: number): boolean {
        const flags = this.bridgeSurfaceFlags?.[level];
        if (!flags) return false;
        const column = flags[tileX + this.borderSize];
        if (!column) return false;
        return column[tileY + this.borderSize] !== 0;
    }

    getMapDistance(mapX: number, mapY: number): number {
        return Math.max(Math.abs(mapX - this.mapX), Math.abs(mapY - this.mapY));
    }

    getDrawCall(isAlpha: boolean, isInteract: boolean, isLod: boolean): DrawCallRange {
        if (isInteract) {
            if (isLod) {
                return isAlpha ? this.drawCallInteractLodAlpha : this.drawCallInteractLod;
            } else {
                return isAlpha ? this.drawCallInteractAlpha : this.drawCallInteract;
            }
        } else {
            if (isLod) {
                return isAlpha ? this.drawCallLodAlpha : this.drawCallLod;
            } else {
                return isAlpha ? this.drawCallAlpha : this.drawCall;
            }
        }
    }

    updateAnimatedLocs(seqFrameLoader: SeqFrameLoader, cycle: number, onFrameSound?: LocFrameSoundHandler): void {
        this.locAnimationUpdater.update(this.locsAnimated, this.loc, seqFrameLoader, cycle, onFrameSound);
    }

    getLocDrawCall(
        isAlpha: boolean,
        isInteract: boolean,
        isLod: boolean,
    ): DrawCallRange | undefined {
        if (!this.loc) return undefined;
        if (isInteract) {
            if (isLod) {
                return isAlpha ? this.loc.drawCallInteractLodAlpha : this.loc.drawCallInteractLod;
            }
            return isAlpha ? this.loc.drawCallInteractAlpha : this.loc.drawCallInteract;
        }
        if (isLod) {
            return isAlpha ? this.loc.drawCallLodAlpha : this.loc.drawCallLod;
        }
        return isAlpha ? this.loc.drawCallAlpha : this.loc.drawCall;
    }

    getDoorDrawCall(
        isAlpha: boolean,
        isInteract: boolean,
        isLod: boolean,
    ): DrawCallRange | undefined {
        if (!this.door) return undefined;
        if (isInteract) {
            if (isLod) {
                return isAlpha ? this.door.drawCallInteractLodAlpha : this.door.drawCallInteractLod;
            }
            return isAlpha ? this.door.drawCallInteractAlpha : this.door.drawCallInteract;
        }
        if (isLod) {
            return isAlpha ? this.door.drawCallLodAlpha : this.door.drawCallLod;
        }
        return isAlpha ? this.door.drawCallAlpha : this.door.drawCall;
    }

    getDrawRangesPlanes(
        isAlpha: boolean,
        isInteract: boolean,
        isLod: boolean,
    ): Uint8Array | undefined {
        const p = this.drawRangePlanes;
        if (!p) return undefined;
        if (isInteract) {
            if (isLod) return isAlpha ? p.interactLodAlpha : p.interactLod;
            return isAlpha ? p.interactAlpha : p.interact;
        } else {
            if (isLod) return isAlpha ? p.lodAlpha : p.lod;
            return isAlpha ? p.alpha : p.main;
        }
    }

    getDoorDrawRangesPlanes(
        isAlpha: boolean,
        isInteract: boolean,
        isLod: boolean,
    ): Uint8Array | undefined {
        const p = this.doorDrawRangePlanes;
        if (!p) return undefined;
        if (isInteract) {
            if (isLod) return isAlpha ? p.interactLodAlpha : p.interactLod;
            return isAlpha ? p.interactAlpha : p.interact;
        } else {
            if (isLod) return isAlpha ? p.lodAlpha : p.lod;
            return isAlpha ? p.alpha : p.main;
        }
    }

    getLocDrawRangesPlanes(
        isAlpha: boolean,
        isInteract: boolean,
        isLod: boolean,
    ): Uint8Array | undefined {
        const p = this.locDrawRangePlanes;
        if (!p) return undefined;
        if (isInteract) {
            if (isLod) return isAlpha ? p.interactLodAlpha : p.interactLod;
            return isAlpha ? p.interactAlpha : p.interact;
        }
        if (isLod) return isAlpha ? p.lodAlpha : p.lod;
        return isAlpha ? p.alpha : p.main;
    }

    getGroundItemGearTextures(): GroundItemGeometryResources["gearTexturesByOffset"] {
        return this.groundItems?.gearTexturesByOffset;
    }

    getGroundItemDrawCall(
        isAlpha: boolean,
        isInteract: boolean,
        isLod: boolean,
    ): DrawCallRange | undefined {
        if (!this.groundItems) return undefined;
        const batch = this.groundItems;
        if (isInteract) {
            if (isLod) {
                return isAlpha ? batch.drawCallInteractLodAlpha : batch.drawCallInteractLod;
            }
            return isAlpha ? batch.drawCallInteractAlpha : batch.drawCallInteract;
        } else {
            if (isLod) {
                return isAlpha ? batch.drawCallLodAlpha : batch.drawCallLod;
            }
            return isAlpha ? batch.drawCallAlpha : batch.drawCall;
        }
    }

    getGroundItemDrawRangesPlanes(
        isAlpha: boolean,
        isInteract: boolean,
        isLod: boolean,
    ): Uint8Array | undefined {
        const p = this.groundItemDrawRangePlanes;
        if (!p) return undefined;
        if (isInteract) {
            if (isLod) return isAlpha ? p.interactLodAlpha : p.interactLod;
            return isAlpha ? p.interactAlpha : p.interact;
        }
        if (isLod) return isAlpha ? p.lodAlpha : p.lod;
        return isAlpha ? p.alpha : p.main;
    }

    // Collision flags at local map tile (0..63) including border offset
    getCollisionFlag(level: number, tileX: number, tileY: number): number {
        const cm = this.collisionMaps[level];
        const x = tileX + this.borderSize;
        const y = tileY + this.borderSize;
        if (!cm.isWithinBounds(x, y)) return 0;
        return cm.getFlag(x, y) | 0;
    }

    private terrainShadow?: Texture;

    private setTerrainShadow(app: PicoApp, source: SdMapData["terrainShadow"]): void {
        this.terrainShadow?.delete();
        this.terrainShadow = source ? app.createTexture2D(expandTerrainShadowMask(source), source.size, source.size, {
            internalFormat: PicoGL.R8, minFilter: PicoGL.LINEAR, magFilter: PicoGL.LINEAR,
            wrapS: PicoGL.CLAMP_TO_EDGE, wrapT: PicoGL.CLAMP_TO_EDGE,
        }) : undefined;
        for (const group of [this.drawCall, this.drawCallAlpha, this.drawCallLod, this.drawCallLodAlpha,
            this.drawCallInteract, this.drawCallInteractAlpha, this.drawCallInteractLod, this.drawCallInteractLodAlpha]) {
            setTerrainShadowTexture(group.drawCall, this.terrainShadow);
        }
    }

    delete() {
        this.terrainShadow?.delete();
        // An instance scene or a boat deck is drawn away from its square's corner and is only
        // ever replaced by a rebuilt copy of itself: its server NPCs live on into the copy (the
        // server still has them in view and removes them itself). A world square is unloaded
        // because the player went far away, and its NPCs go with it.
        const rebuiltInPlace = this.renderPosX !== this.mapX || this.renderPosY !== this.mapY;
        runMapSquareAction(this.mapX, this.mapY, "npcEcs.destroyNpcsForMap", () =>
            this._npcEcs?.destroyNpcsForMap(this.mapX, this.mapY, rebuiltInPlace),
        );
        releaseDrawCallRange(this.drawCall);
        releaseDrawCallRange(this.drawCallAlpha);
        releaseDrawCallRange(this.drawCallLod);
        releaseDrawCallRange(this.drawCallLodAlpha);
        releaseDrawCallRange(this.drawCallInteract);
        releaseDrawCallRange(this.drawCallInteractAlpha);
        releaseDrawCallRange(this.drawCallInteractLod);
        releaseDrawCallRange(this.drawCallInteractLodAlpha);
        releaseDrawCallRange(this.drawCallNpc);
        this.vertexArray.delete();
        this.interleavedBuffer.delete();
        this.indexBuffer.delete();
        this.npcVertexArray?.delete();
        this.npcInterleavedBuffer?.delete();
        this.npcIndexBuffer?.delete();

        this.heightMapTexture.delete();
        this.waterMaskTexture.delete();

        // Model info
        this.modelInfoTexture.delete();
        this.modelInfoTextureAlpha.delete();

        this.modelInfoTextureLod.delete();
        this.modelInfoTextureLodAlpha.delete();

        this.modelInfoTextureInteract.delete();
        this.modelInfoTextureInteractAlpha.delete();

        this.modelInfoTextureInteractLod.delete();
        this.modelInfoTextureInteractLodAlpha.delete();

        this.clearGroundItemGeometry();
        this.clearLocGeometry();
        this.clearUnderwaterGeometry();

        const door = this.door;
        if (door) {
            releaseDrawCallRange(door.drawCall);
            releaseDrawCallRange(door.drawCallAlpha);
            releaseDrawCallRange(door.drawCallLod);
            releaseDrawCallRange(door.drawCallLodAlpha);
            releaseDrawCallRange(door.drawCallInteract);
            releaseDrawCallRange(door.drawCallInteractAlpha);
            releaseDrawCallRange(door.drawCallInteractLod);
            releaseDrawCallRange(door.drawCallInteractLodAlpha);
            deleteMapSquareResource(this.mapX, this.mapY, "door.vertexArray", door.vertexArray);
            deleteMapSquareResource(
                this.mapX,
                this.mapY,
                "door.interleavedBuffer",
                door.interleavedBuffer,
            );
            deleteMapSquareResource(this.mapX, this.mapY, "door.indexBuffer", door.indexBuffer);
            door.modelInfoTexture.delete();
            door.modelInfoTextureAlpha.delete();
            door.modelInfoTextureLod.delete();
            door.modelInfoTextureLodAlpha.delete();
            door.modelInfoTextureInteract.delete();
            door.modelInfoTextureInteractAlpha.delete();
            door.modelInfoTextureInteractLod.delete();
            door.modelInfoTextureInteractLodAlpha.delete();
            this.door = undefined;
            this.doorDrawRangePlanes = undefined;
        }
    }

    private clearLocGeometry(): void {
        this.locAnimationUpdater.clear();
        const loc = this.loc;
        if (!loc) return;
        releaseDrawCallRange(loc.drawCall);
        releaseDrawCallRange(loc.drawCallAlpha);
        releaseDrawCallRange(loc.drawCallLod);
        releaseDrawCallRange(loc.drawCallLodAlpha);
        releaseDrawCallRange(loc.drawCallInteract);
        releaseDrawCallRange(loc.drawCallInteractAlpha);
        releaseDrawCallRange(loc.drawCallInteractLod);
        releaseDrawCallRange(loc.drawCallInteractLodAlpha);
        deleteMapSquareResource(this.mapX, this.mapY, "loc.vertexArray", loc.vertexArray);
        deleteMapSquareResource(
            this.mapX,
            this.mapY,
            "loc.interleavedBuffer",
            loc.interleavedBuffer,
        );
        deleteMapSquareResource(this.mapX, this.mapY, "loc.indexBuffer", loc.indexBuffer);
        loc.modelInfoTexture.delete();
        loc.modelInfoTextureAlpha.delete();
        loc.modelInfoTextureLod.delete();
        loc.modelInfoTextureLodAlpha.delete();
        loc.modelInfoTextureInteract.delete();
        loc.modelInfoTextureInteractAlpha.delete();
        loc.modelInfoTextureInteractLod.delete();
        loc.modelInfoTextureInteractLodAlpha.delete();
        this.loc = undefined;
        this.locDrawRangePlanes = undefined;
    }

    getUnderwaterDraws(): readonly UnderwaterDraw[] | undefined {
        return this.underwater?.draws;
    }

    private clearUnderwaterGeometry(): void {
        const underwater = this.underwater;
        if (!underwater) return;
        this.underwater = undefined;
        for (const group of [underwater.bed, underwater.background]) {
            if (!group) continue;
            for (const key of ["drawCall", "drawCallAlpha", "drawCallLod", "drawCallLodAlpha",
                "drawCallInteract", "drawCallInteractAlpha", "drawCallInteractLod", "drawCallInteractLodAlpha"] as const) {
                releaseDrawCallRange(group[key]);
            }
            for (const key of ["vertexArray", "interleavedBuffer", "indexBuffer", "modelInfoTexture",
                "modelInfoTextureAlpha", "modelInfoTextureLod", "modelInfoTextureLodAlpha",
                "modelInfoTextureInteract", "modelInfoTextureInteractAlpha", "modelInfoTextureInteractLod",
                "modelInfoTextureInteractLodAlpha"] as const) {
                deleteMapSquareResource(this.mapX, this.mapY, `underwater.${key}`, group[key]);
            }
        }
        deleteMapSquareResource(this.mapX, this.mapY, "underwater.columns", underwater.columns);
        underwater.draws.length = 0;
    }

    private refreshUnderwaterGeometry(
        app: PicoApp, mainProgram: Program, mainAlphaProgram: Program, textureArray: Texture,
        textureMaterials: Texture, waterTextures: Texture, sceneUniformBuffer: UniformBuffer,
        mapData: SdMapData, time: number, prepared?: Map<ArrayBufferView, VertexBuffer>,
    ): void {
        this.clearUnderwaterGeometry();
        const source = mapData.underwater;
        if (!source) return;
        const columns = app.createTexture2D(source.columns, source.columnSize, source.columnSize, {
            internalFormat: PicoGL.RGBA32F, type: PicoGL.FLOAT,
            minFilter: PicoGL.NEAREST, magFilter: PicoGL.NEAREST,
            wrapS: PicoGL.CLAMP_TO_EDGE, wrapT: PicoGL.CLAMP_TO_EDGE,
        });
        const resources: UnderwaterGeometryResources = {
            columns, columnBytes: source.columns.byteLength, draws: [],
        };
        this.underwater = resources;
        const create = (geometry: LocGeometryData) => createLocGeometryResources(app, mainProgram,
            mainAlphaProgram, textureArray, textureMaterials, waterTextures, sceneUniformBuffer,
            this.heightMapTexture, this.waterMaskTexture, vec2.fromValues(this.renderPosX, this.renderPosY),
            this.borderSize, time, geometry, prepared);
        try {
            resources.bed = create(source.geometry);
            resources.background = create(source.background);
            for (const group of [resources.bed, resources.background]) {
                if (!group) continue;
                for (const key of ["drawCall", "drawCallAlpha", "drawCallLod", "drawCallLodAlpha",
                    "drawCallInteract", "drawCallInteractAlpha", "drawCallInteractLod", "drawCallInteractLodAlpha"] as const) {
                    setWaterColumnTexture(group[key].drawCall, columns);
                }
            }
            if (resources.background) resources.draws.push({ batch: resources.background.drawCallAlpha,
                planes: resources.background.planes?.alpha, alpha: true, background: true });
            if (resources.bed) {
                resources.draws.push({ batch: resources.bed.drawCall, planes: resources.bed.planes?.main,
                    alpha: false, background: false });
                resources.draws.push({ batch: resources.bed.drawCallAlpha, planes: resources.bed.planes?.alpha,
                    alpha: true, background: false });
            }
        } catch (error) {
            this.clearUnderwaterGeometry();
            throw error;
        }
    }

    // Increment/decrement NPC occupancy at local map tile coordinates (0..63), bridge-aware plane provided by caller.
    incNpcOcc(plane: number, tileX: number, tileY: number): void {
        const cm = this.collisionMaps[plane];
        const x = tileX + this.borderSize;
        const y = tileY + this.borderSize;
        if (!cm.isWithinBounds(x, y)) return;
        const idx = x + y * cm.sizeX;
        const counts = this.npcOccCounts[plane];
        const prev = counts[idx] | 0;
        counts[idx] = (prev + 1) as any;
        if (prev === 0) {
            cm.flag(x, y, CollisionFlag.BLOCK_NPCS);
        }
    }
    decNpcOcc(plane: number, tileX: number, tileY: number): void {
        const cm = this.collisionMaps[plane];
        const x = tileX + this.borderSize;
        const y = tileY + this.borderSize;
        if (!cm.isWithinBounds(x, y)) return;
        const idx = x + y * cm.sizeX;
        const counts = this.npcOccCounts[plane];
        const prev = counts[idx] | 0;
        if (prev <= 0) return;
        const next = prev - 1;
        counts[idx] = next as any;
        if (next === 0) {
            cm.unflag(x, y, CollisionFlag.BLOCK_NPCS);
        }
    }

    incPlayerOcc(plane: number, tileX: number, tileY: number): void {
        const cm = this.collisionMaps[plane];
        const x = tileX + this.borderSize;
        const y = tileY + this.borderSize;
        if (!cm.isWithinBounds(x, y)) return;
        const idx = x + y * cm.sizeX;
        const counts = this.playerOccCounts[plane];
        const prev = counts[idx] | 0;
        counts[idx] = (prev + 1) as any;
        if (prev === 0) {
            cm.flag(x, y, CollisionFlag.BLOCK_PLAYERS);
        }
    }
    decPlayerOcc(plane: number, tileX: number, tileY: number): void {
        const cm = this.collisionMaps[plane];
        const x = tileX + this.borderSize;
        const y = tileY + this.borderSize;
        if (!cm.isWithinBounds(x, y)) return;
        const idx = x + y * cm.sizeX;
        const counts = this.playerOccCounts[plane];
        const prev = counts[idx] | 0;
        if (prev <= 0) return;
        const next = prev - 1;
        counts[idx] = next as any;
        if (next === 0) {
            cm.unflag(x, y, CollisionFlag.BLOCK_PLAYERS);
        }
    }

    refreshNpcGeometry(
        app: PicoApp,
        npcProgram: Program,
        textureArray: Texture,
        textureMaterials: Texture,
        waterTextures: Texture,
        sceneUniformBuffer: UniformBuffer,
        seqTypeLoader: SeqTypeLoader,
        seqFrameLoader: SeqFrameLoader,
        npcTypeLoader: NpcTypeLoader,
        basTypeLoader: BasTypeLoader,
        npcGeometry: NpcGeometryData,
    ): void {
        prepareTriangleCorners(npcGeometry, npcGeometry.stride);
        if (npcGeometry.mapX !== this.mapX || npcGeometry.mapY !== this.mapY) {
            console.warn("[WebGLMapSquare] NPC geometry map mismatch", npcGeometry);
            return;
        }

        releaseDrawCallRange(this.drawCallNpc);
        deleteMapSquareResource(this.mapX, this.mapY, "npc.vertexArray", this.npcVertexArray);
        deleteMapSquareResource(
            this.mapX,
            this.mapY,
            "npc.interleavedBuffer",
            this.npcInterleavedBuffer,
        );
        deleteMapSquareResource(this.mapX, this.mapY, "npc.indexBuffer", this.npcIndexBuffer);

        for (let plane = 0; plane < this.npcOccCounts.length; plane++) {
            const cm = this.collisionMaps[plane];
            const counts = this.npcOccCounts[plane];
            for (let idx = 0; idx < counts.length; idx++) {
                if (counts[idx] > 0) {
                    const x = idx % cm.sizeX;
                    const y = Math.floor(idx / cm.sizeX);
                    cm.unflag(x, y, CollisionFlag.BLOCK_NPCS);
                }
                counts[idx] = 0;
            }
        }

        this.npcDataTextureOffsets.fill(-1);

        const existingEcsIds = new Set<number>();
        const npcEcs = this._npcEcs;
        if (npcEcs) {
            for (const id of this.npcEntityIds) {
                if (id > 0 && npcEcs.isActive(id)) {
                    existingEcsIds.add(id);
                }
            }
        }

        if (npcGeometry.vertices.length > 0 && npcGeometry.indices.length > 0) {
            this.npcInterleavedBuffer = app.createInterleavedBuffer(npcGeometry.stride, npcGeometry.vertices);
            this.npcIndexBuffer = app.createIndexBuffer(PicoGL.UNSIGNED_INT, npcGeometry.indices);
            this.npcVertexArray = bindActorVertexBuffer(app.createVertexArray(), this.npcInterleavedBuffer)
                .indexBuffer(this.npcIndexBuffer);

            const drawRangesNpc = new Array(npcGeometry.npcs.length)
                .fill(0)
                .map(() => newDrawRange(0, 0, 1));

            const mapPos = vec2.fromValues(this.renderPosX, this.renderPosY);
            const drawCall = app
                .createDrawCall(npcProgram, this.npcVertexArray)
                .uniformBlock("SceneUniforms", sceneUniformBuffer)
                .uniform("u_timeLoaded", this.timeLoaded)
                .uniform("u_mapPos", mapPos)
                .uniform("u_worldEntityTransform", WebGLMapSquare.IDENTITY_MAT4)
                .uniform("u_worldEntityOpacity", 1.0)
                .texture("u_textures", textureArray)
                .texture("u_textureMaterials", textureMaterials)
                .texture("u_waterTextures", waterTextures)
                .texture("u_heightMap", this.heightMapTexture)
                .texture("u_waterMask", this.waterMaskTexture)
                .uniform("u_sceneBorderSize", this.borderSize)
                .drawRanges(...drawRangesNpc);

            this.drawCallNpc = { drawCall, drawRanges: drawRangesNpc };
        } else {
            this.npcInterleavedBuffer = undefined;
            this.npcIndexBuffer = undefined;
            this.npcVertexArray = undefined;
            this.drawCallNpc = undefined;
        }

        const newNpcEntityIds: number[] = [];
        const reusedIds = new Set<number>();
        this.npcIdleFrames = [];
        this.npcWalkFrames = [];
        this.npcExtraAnims = [];
        this.npcExtraFrameLengths = [];
        this.npcIdleFrameLengths = [];
        this.npcWalkFrameLengths = [];

        const borderSize = this.borderSize;

        for (const npc of npcGeometry.npcs) {
            const npcType = npcTypeLoader.load(npc.id);
            this.npcIdleFrames.push(npc.idleAnim);
            this.npcWalkFrames.push(npc.walkAnim);

            const idleSeqId = npcType.getIdleSeqId(basTypeLoader);
            let idleLens: number[] = new Array(npc.idleAnim.frames.length).fill(1);
            if (idleSeqId !== -1) {
                const seq = seqTypeLoader.load(idleSeqId);
                if (seq.isSkeletalSeq()) {
                    idleLens.fill(1);
                } else {
                    for (let i = 0; i < idleLens.length; i++) {
                        idleLens[i] = seq.getFrameLength(seqFrameLoader, i) | 0;
                    }
                }
            }
            this.npcIdleFrameLengths.push(idleLens);

            const walkSeqId = npcType.getWalkSeqId(basTypeLoader);
            if (npc.walkAnim) {
                let walkLens: number[] = new Array(npc.walkAnim.frames.length).fill(1);
                if (walkSeqId !== -1) {
                    const seqW = seqTypeLoader.load(walkSeqId);
                    if (seqW.isSkeletalSeq()) {
                        walkLens.fill(1);
                    } else {
                        for (let i = 0; i < walkLens.length; i++) {
                            walkLens[i] = seqW.getFrameLength(seqFrameLoader, i) | 0;
                        }
                    }
                }
                this.npcWalkFrameLengths.push(walkLens);
            } else {
                this.npcWalkFrameLengths.push(undefined);
            }

            if (npc.extraAnims && npc.extraAnims.length > 0) {
                const extraAnimMap: Record<number, AnimationFrames> = {};
                const extraLenMap: Record<number, number[] | undefined> = {};
                for (const extra of npc.extraAnims) {
                    extraAnimMap[extra.seqId] = extra.anim;
                    extraLenMap[extra.seqId] = extra.frameLengths.slice();
                }
                this.npcExtraAnims.push(extraAnimMap);
                this.npcExtraFrameLengths.push(extraLenMap);
            } else {
                this.npcExtraAnims.push(undefined);
                this.npcExtraFrameLengths.push(undefined);
            }

            const tileX = npc.tileX | 0;
            const tileY = npc.tileY | 0;
            let plane = npc.level | 0;
            if (
                plane < 3 &&
                ((this.tileRenderFlags[1]?.[tileX + borderSize]?.[tileY + borderSize] ?? 0) & 0x2) === 2
            ) {
                plane++;
            }

            const size = npcType.size | 0;
            for (let fx = tileX; fx < tileX + size; fx++) {
                for (let fy = tileY; fy < tileY + size; fy++) {
                    this.incNpcOcc(plane, fx, fy);
                }
            }

            let ecsId = 0;
            if (npcEcs) {
                const serverIdRaw = typeof npc.serverId === "number" ? npc.serverId | 0 : undefined;
                const npcWorldViewId =
                    typeof npc.worldViewId === "number" ? npc.worldViewId | 0 : -1;
                const placement = resolveNpcOwnerPlacement(
                    getMapSquareId(this.mapX, this.mapY) | 0,
                    this.mapX,
                    this.mapY,
                    this.getRenderBaseTileX(),
                    this.getRenderBaseTileY(),
                    tileX,
                    tileY,
                    npcType.size | 0,
                    npcWorldViewId,
                );
                if (serverIdRaw !== undefined && serverIdRaw > 0) {
                    const mapped = npcEcs.getEcsIdForServer(serverIdRaw | 0);
                    if (mapped !== undefined && npcEcs.isActive(mapped | 0)) {
                        const ownerMapId = getMapSquareId(placement.mapX, placement.mapY) | 0;
                        const mappedMapId = npcEcs.getMapId(mapped | 0) | 0;
                        if ((mappedMapId | 0) !== (ownerMapId | 0)) {
                            // Keep a single ECS entity per server NPC id; rebase local coords when
                            // geometry ownership crosses a map-square boundary.
                            npcEcs.rebaseToMapSquare(mapped | 0, placement.mapX, placement.mapY);
                        }
                        ecsId = mapped | 0;
                    }
                }
                if (ecsId === 0) {
                    ecsId =
                        npcEcs.findBySpawn(
                            placement.mapX,
                            placement.mapY,
                            placement.tileX,
                            placement.tileY,
                            npc.level | 0,
                            npcType.id | 0,
                        ) ?? 0;
                }
                if (ecsId > 0) {
                    reusedIds.add(ecsId);
                    if (!placement.usesOverlayWorldView) {
                        runMapSquareAction(this.mapX, this.mapY, "npcEcs.setMapSquare", () => {
                            // Ensure the reused ECS entity is attached to this map square.
                            (npcEcs as any).setMapSquare?.(ecsId, this.mapX, this.mapY);
                        });
                    }
                    if (npcWorldViewId >= 0) {
                        npcEcs.setWorldViewId(ecsId, npcWorldViewId);
                    }
                    if (serverIdRaw !== undefined && serverIdRaw > 0) {
                        runMapSquareAction(
                            this.mapX,
                            this.mapY,
                            "npcEcs.setServerMapping.reused",
                            () => {
                                if ((npcEcs.getServerId(ecsId) | 0) !== (serverIdRaw | 0)) {
                                    npcEcs.setServerMapping(ecsId, serverIdRaw | 0);
                                }
                            },
                        );
                    }
                } else {
                    try {
                        ecsId = npcEcs.createNpc(
                            placement.mapX,
                            placement.mapY,
                            npcType.id | 0,
                            npcType.size | 0,
                            placement.startX,
                            placement.startY,
                            npc.level | 0,
                            0,
                            placement.tileX,
                            placement.tileY,
                            (npcType.rotationSpeed | 0) as number,
                        );
                        if (npcWorldViewId >= 0) {
                            npcEcs.setWorldViewId(ecsId, npcWorldViewId);
                        }
                        if (serverIdRaw !== undefined && serverIdRaw > 0) {
                            npcEcs.setServerMapping(ecsId, serverIdRaw | 0);
                        }
                    } catch {
                        ecsId = 0;
                    }
                }
            }
            newNpcEntityIds.push(ecsId);
        }

        if (npcEcs) {
            for (const id of existingEcsIds) {
                if (!reusedIds.has(id)) {
                    // Do not destroy server-linked NPCs here; they may have moved maps and been
                    // reused by a different map refresh in the same frame.
                    if (!npcEcs.isLinked(id)) {
                        npcEcs.destroyNpc(id);
                    }
                }
            }
        }

        this.npcEntityIds = newNpcEntityIds;
    }

    private refreshLocSceneMetadata(mapData: SdMapData): void {
        const collisionLevelCount = Math.min(
            this.collisionMaps.length,
            mapData.collisionDatas.length,
        );
        for (let level = 0; level < collisionLevelCount; level++) {
            const current = this.collisionMaps[level];
            const incoming = mapData.collisionDatas[level];
            if (!current || !incoming) continue;

            const incomingSizeX = incoming.sizeX | 0;
            const incomingSizeY = incoming.sizeY | 0;
            const needsResize =
                current.sizeX !== incomingSizeX ||
                current.sizeY !== incomingSizeY ||
                current.flags.length !== incoming.flags.length;

            current.sizeX = incomingSizeX;
            current.sizeY = incomingSizeY;
            current.offsetX = 0;
            current.offsetY = 0;

            if (needsResize) {
                current.flags = new Int32Array(incoming.flags);
                this.npcOccCounts[level] = new Uint16Array(incomingSizeX * incomingSizeY);
                this.playerOccCounts[level] = new Uint16Array(incomingSizeX * incomingSizeY);
            } else {
                current.flags.set(incoming.flags);
            }
        }

        // Collision payloads contain only static scene flags. Preserve actors
        // already occupying this map while a loc update replaces that payload.
        for (let level = 0; level < this.collisionMaps.length; level++) {
            const collision = this.collisionMaps[level];
            const npcCounts = this.npcOccCounts[level];
            const playerCounts = this.playerOccCounts[level];
            const count = Math.min(
                collision.flags.length,
                npcCounts?.length ?? 0,
                playerCounts?.length ?? 0,
            );
            for (let index = 0; index < count; index++) {
                const x = index % collision.sizeX;
                const y = (index / collision.sizeX) | 0;
                if ((npcCounts[index] | 0) > 0) {
                    collision.flag(x, y, CollisionFlag.BLOCK_NPCS);
                }
                if ((playerCounts[index] | 0) > 0) {
                    collision.flag(x, y, CollisionFlag.BLOCK_PLAYERS);
                }
            }
        }

        this.tilePresenceByLevel = mapData.tilePresenceByLevel;
        this.roofLocPlanes = mapData.roofLocPlanes;
        if (this.tileLocOffsetsByLevel && this.tileLocIdsByLevel && this.tileLocTypeRotByLevel) {
            this.tileLocOffsetsByLevel.length = 0;
            this.tileLocIdsByLevel = mapData.tileLocIdsByLevel;
            this.tileLocTypeRotByLevel.length = 0;
            for (let level = 0; level < mapData.tileLocOffsetsByLevel.length; level++) {
                this.tileLocOffsetsByLevel.push(mapData.tileLocOffsetsByLevel[level]);
                this.tileLocTypeRotByLevel.push(mapData.tileLocTypeRotByLevel[level]);
            }
            this.locIdsAtLocalBuffer.length = 0;
            this.locTypeRotsAtLocalBuffer.length = 0;
            for (const listener of this.locDataChangedListeners) listener();
        }
    }

    refreshLocGeometry(
        seqTypeLoader: SeqTypeLoader,
        app: PicoApp,
        mainProgram: Program,
        mainAlphaProgram: Program,
        textureArray: Texture,
        textureMaterials: Texture,
        waterTextures: Texture,
        sceneUniformBuffer: UniformBuffer,
        mapData: SdMapData,
        clientCycle: number,
        time?: number,
    ): void {
        prepareMapTriangleCorners(mapData);
        if (mapData.mapX !== this.mapX || mapData.mapY !== this.mapY) {
            console.warn("[WebGLMapSquare] Loc geometry map mismatch", mapData.mapX, mapData.mapY);
            return;
        }

        this.refreshLocSceneMetadata(mapData);
        this.objSurfaceHeights = mapData.objSurfaceHeights;
        this.weatherObjectTops = mapData.weatherObjectTops;
        this.clearLocGeometry();

        const loadTime = time ?? this.timeLoaded;
        this.loc = createLocGeometryResources(
            app,
            mainProgram,
            mainAlphaProgram,
            textureArray,
            textureMaterials,
            waterTextures,
            sceneUniformBuffer,
            this.heightMapTexture,
            this.waterMaskTexture,
            vec2.fromValues(this.renderPosX, this.renderPosY),
            this.borderSize,
            loadTime,
            mapData.loc,
        );
        this.locDrawRangePlanes = this.loc?.planes;

        const cycle = clientCycle | 0;
        const locsAnimated: LocAnimated[] = [];
        for (const loc of mapData.locsAnimated) {
            locsAnimated.push(
                new LocAnimated(
                    loc.drawRangeIndex,
                    loc.drawRangeAlphaIndex,
                    loc.drawRangeLodIndex,
                    loc.drawRangeLodAlphaIndex,
                    loc.drawRangeInteractIndex,
                    loc.drawRangeInteractAlphaIndex,
                    loc.drawRangeInteractLodIndex,
                    loc.drawRangeInteractLodAlphaIndex,
                    loc.anim,
                    seqTypeLoader.load(loc.seqId),
                    cycle,
                    loc.randomStart,
                    loc.locId,
                    loc.x,
                    loc.y,
                    loc.level,
                    loc.rotation,
                    loc.preparedOrigin,
                ),
            );
        }
        LocAnimated.carryOver(this.locsAnimated, locsAnimated);
        this.locsAnimated = locsAnimated;
    }

    refreshDoorGeometry(
        app: PicoApp,
        mainProgram: Program,
        mainAlphaProgram: Program,
        textureArray: Texture,
        textureMaterials: Texture,
        waterTextures: Texture,
        sceneUniformBuffer: UniformBuffer,
        mapData: SdMapData,
        time?: number,
    ): void {
        prepareMapTriangleCorners(mapData);
        if (mapData.mapX !== this.mapX || mapData.mapY !== this.mapY) {
            console.warn("[WebGLMapSquare] Door geometry map mismatch", mapData.mapX, mapData.mapY);
            return;
        }

        this.refreshLocSceneMetadata(mapData);

        const loadTime = time ?? this.timeLoaded;

        if (this.door) {
            releaseDrawCallRange(this.door.drawCall);
            releaseDrawCallRange(this.door.drawCallAlpha);
            releaseDrawCallRange(this.door.drawCallLod);
            releaseDrawCallRange(this.door.drawCallLodAlpha);
            releaseDrawCallRange(this.door.drawCallInteract);
            releaseDrawCallRange(this.door.drawCallInteractAlpha);
            releaseDrawCallRange(this.door.drawCallInteractLod);
            releaseDrawCallRange(this.door.drawCallInteractLodAlpha);
            deleteMapSquareResource(
                this.mapX,
                this.mapY,
                "door.vertexArray.refresh",
                this.door.vertexArray,
            );
            deleteMapSquareResource(
                this.mapX,
                this.mapY,
                "door.interleavedBuffer.refresh",
                this.door.interleavedBuffer,
            );
            deleteMapSquareResource(
                this.mapX,
                this.mapY,
                "door.indexBuffer.refresh",
                this.door.indexBuffer,
            );
            this.door.modelInfoTexture.delete();
            this.door.modelInfoTextureAlpha.delete();
            this.door.modelInfoTextureLod.delete();
            this.door.modelInfoTextureLodAlpha.delete();
            this.door.modelInfoTextureInteract.delete();
            this.door.modelInfoTextureInteractAlpha.delete();
            this.door.modelInfoTextureInteractLod.delete();
            this.door.modelInfoTextureInteractLodAlpha.delete();
        }
        this.door = undefined;
        this.doorDrawRangePlanes = undefined;

        if (mapData.doorVertices.length === 0 || mapData.doorIndices.length === 0) {
            return;
        }

        const stride = mapData.vertexStride ?? PackedVertexBuffer.STRIDE;
        const doorInterleavedBuffer = app.createInterleavedBuffer(stride, mapData.doorVertices);
        const doorIndexBuffer = app.createIndexBuffer(PicoGL.UNSIGNED_INT, mapData.doorIndices);
        const doorVertexArray = createWorldVertexArray(app, doorInterleavedBuffer, doorIndexBuffer, stride);

        const doorModelInfoTexture = createModelInfoTexture(app, mapData.doorModelTextureData);
        const doorModelInfoTextureAlpha = createModelInfoTexture(
            app,
            mapData.doorModelTextureDataAlpha,
        );
        const doorModelInfoTextureLod = createModelInfoTexture(
            app,
            mapData.doorModelTextureDataLod,
        );
        const doorModelInfoTextureLodAlpha = createModelInfoTexture(
            app,
            mapData.doorModelTextureDataLodAlpha,
        );
        const doorModelInfoTextureInteract = createModelInfoTexture(
            app,
            mapData.doorModelTextureDataInteract,
        );
        const doorModelInfoTextureInteractAlpha = createModelInfoTexture(
            app,
            mapData.doorModelTextureDataInteractAlpha,
        );
        const doorModelInfoTextureInteractLod = createModelInfoTexture(
            app,
            mapData.doorModelTextureDataInteractLod,
        );
        const doorModelInfoTextureInteractLodAlpha = createModelInfoTexture(
            app,
            mapData.doorModelTextureDataInteractLodAlpha,
        );

        const mapPos = vec2.fromValues(
            mapData.renderPosX ?? mapData.mapX,
            mapData.renderPosY ?? mapData.mapY,
        );

        const buildDrawCall = (
            program: Program,
            modelInfoTexture: Texture | undefined,
            drawRanges: DrawRange[],
        ): DrawCallRange => {
            const drawCall = app
                .createDrawCall(program, doorVertexArray)
                .uniformBlock("SceneUniforms", sceneUniformBuffer)
                .uniform("u_hdpsNativeGeometry", stride === PackedVertexBuffer.NATIVE_STRIDE)
                .uniform("u_timeLoaded", loadTime)
                .uniform("u_mapPos", mapPos)
                .uniform("u_roofPlaneLimit", 3.0)
                .uniform("u_worldEntityTransform", WebGLMapSquare.IDENTITY_MAT4)
                .uniform("u_worldEntityOpacity", 1.0)
                .texture("u_textures", textureArray)
                .texture("u_textureMaterials", textureMaterials)
                .texture("u_waterTextures", waterTextures)
                .texture("u_heightMap", this.heightMapTexture)
                .texture("u_waterMask", this.waterMaskTexture)
                .uniform("u_sceneBorderSize", this.borderSize)
                .drawRanges(...drawRanges);
            if (modelInfoTexture) {
                drawCall.texture("u_modelInfoTexture", modelInfoTexture);
            }
            return {
                drawCall,
                drawRanges,
            };
        };

        const doorDrawCall = buildDrawCall(
            mainProgram,
            doorModelInfoTexture,
            mapData.doorDrawRanges,
        );
        const doorDrawCallAlpha = buildDrawCall(
            mainAlphaProgram,
            doorModelInfoTextureAlpha,
            mapData.doorDrawRangesAlpha,
        );
        const doorDrawCallLod = buildDrawCall(
            mainProgram,
            doorModelInfoTextureLod,
            mapData.doorDrawRangesLod,
        );
        const doorDrawCallLodAlpha = buildDrawCall(
            mainAlphaProgram,
            doorModelInfoTextureLodAlpha,
            mapData.doorDrawRangesLodAlpha,
        );
        const doorDrawCallInteract = buildDrawCall(
            mainProgram,
            doorModelInfoTextureInteract,
            mapData.doorDrawRangesInteract,
        );
        const doorDrawCallInteractAlpha = buildDrawCall(
            mainAlphaProgram,
            doorModelInfoTextureInteractAlpha,
            mapData.doorDrawRangesInteractAlpha,
        );
        const doorDrawCallInteractLod = buildDrawCall(
            mainProgram,
            doorModelInfoTextureInteractLod,
            mapData.doorDrawRangesInteractLod,
        );
        const doorDrawCallInteractLodAlpha = buildDrawCall(
            mainAlphaProgram,
            doorModelInfoTextureInteractLodAlpha,
            mapData.doorDrawRangesInteractLodAlpha,
        );

        const doorPlanes =
            mapData.doorDrawRangesPlanes.length > 0
                ? {
                      main: mapData.doorDrawRangesPlanes,
                      alpha: mapData.doorDrawRangesAlphaPlanes,
                      lod: mapData.doorDrawRangesLodPlanes,
                      lodAlpha: mapData.doorDrawRangesLodAlphaPlanes,
                      interact: mapData.doorDrawRangesInteractPlanes,
                      interactAlpha: mapData.doorDrawRangesInteractAlphaPlanes,
                      interactLod: mapData.doorDrawRangesInteractLodPlanes,
                      interactLodAlpha: mapData.doorDrawRangesInteractLodAlphaPlanes,
                  }
                : undefined;

        this.door = {
            interleavedBuffer: doorInterleavedBuffer,
            indexBuffer: doorIndexBuffer,
            vertexArray: doorVertexArray,
            modelInfoTexture: doorModelInfoTexture,
            modelInfoTextureAlpha: doorModelInfoTextureAlpha,
            modelInfoTextureLod: doorModelInfoTextureLod,
            modelInfoTextureLodAlpha: doorModelInfoTextureLodAlpha,
            modelInfoTextureInteract: doorModelInfoTextureInteract,
            modelInfoTextureInteractAlpha: doorModelInfoTextureInteractAlpha,
            modelInfoTextureInteractLod: doorModelInfoTextureInteractLod,
            modelInfoTextureInteractLodAlpha: doorModelInfoTextureInteractLodAlpha,
            drawCall: doorDrawCall,
            drawCallAlpha: doorDrawCallAlpha,
            drawCallLod: doorDrawCallLod,
            drawCallLodAlpha: doorDrawCallLodAlpha,
            drawCallInteract: doorDrawCallInteract,
            drawCallInteractAlpha: doorDrawCallInteractAlpha,
            drawCallInteractLod: doorDrawCallInteractLod,
            drawCallInteractLodAlpha: doorDrawCallInteractLodAlpha,
            planes: doorPlanes,
        };
        if (doorPlanes) {
            this.doorDrawRangePlanes = doorPlanes;
        }
    }

    refreshSceneGeometry(
        seqTypeLoader: SeqTypeLoader,
        seqFrameLoader: SeqFrameLoader,
        app: PicoApp,
        mainProgram: Program,
        mainAlphaProgram: Program,
        textureArray: Texture,
        textureMaterials: Texture,
        waterTextures: Texture,
        sceneUniformBuffer: UniformBuffer,
        mapData: SdMapData,
        clientCycle: number,
        time?: number,
    ): void {
        prepareMapTriangleCorners(mapData);
        if (mapData.mapX !== this.mapX || mapData.mapY !== this.mapY) {
            console.warn(
                "[WebGLMapSquare] Scene geometry map mismatch",
                mapData.mapX,
                mapData.mapY,
            );
            return;
        }

        this.heightMapData.set(mapData.heightMapTextureData);
        this.heightMapTexture.data(withSurfaceLayers(mapData.heightMapTextureData, this.heightMapSize));
        this.waterMaskTexture.data(mapData.waterMaskTextureData);
        this.tileGroundMaterials = mapData.groundMaterials;
        this.weatherObjectTops = mapData.weatherObjectTops;
        this.refreshUnderwaterGeometry(app, mainProgram, mainAlphaProgram, textureArray,
            textureMaterials, waterTextures, sceneUniformBuffer, mapData, time ?? this.timeLoaded);
        this.tileOverlays = mapData.tileOverlays;
        this.terrainPickTileOffsets = mapData.terrainPickTileOffsets;
        this.terrainPickVertices = mapData.terrainPickVertices;
        this.terrainPickPlanes = mapData.terrainPickPlanes;

        const collisionLevelCount = Math.min(
            this.collisionMaps.length,
            mapData.collisionDatas.length,
        );
        for (let level = 0; level < collisionLevelCount; level++) {
            const current = this.collisionMaps[level];
            const incoming = mapData.collisionDatas[level];
            if (!current || !incoming) continue;

            const incomingSizeX = incoming.sizeX | 0;
            const incomingSizeY = incoming.sizeY | 0;
            const needsResize =
                current.sizeX !== incomingSizeX ||
                current.sizeY !== incomingSizeY ||
                current.flags.length !== incoming.flags.length;

            current.sizeX = incomingSizeX;
            current.sizeY = incomingSizeY;
            current.offsetX = 0;
            current.offsetY = 0;

            if (needsResize) {
                current.flags = new Int32Array(incoming.flags);
                this.npcOccCounts[level] = new Uint16Array(incomingSizeX * incomingSizeY);
                this.playerOccCounts[level] = new Uint16Array(incomingSizeX * incomingSizeY);
            } else {
                current.flags.set(incoming.flags);
            }
        }

        this.tilePresenceByLevel = mapData.tilePresenceByLevel;
        this.roofLocPlanes = mapData.roofLocPlanes;
        if (this.tileLocOffsetsByLevel && this.tileLocIdsByLevel && this.tileLocTypeRotByLevel) {
            this.tileLocOffsetsByLevel.length = 0;
            this.tileLocIdsByLevel = mapData.tileLocIdsByLevel;
            this.tileLocTypeRotByLevel.length = 0;
            for (let level = 0; level < mapData.tileLocOffsetsByLevel.length; level++) {
                this.tileLocOffsetsByLevel.push(mapData.tileLocOffsetsByLevel[level]);
                this.tileLocTypeRotByLevel.push(mapData.tileLocTypeRotByLevel[level]);
            }
            this.locIdsAtLocalBuffer.length = 0;
            this.locTypeRotsAtLocalBuffer.length = 0;
            for (const listener of this.locDataChangedListeners) listener();
        }
        const loadTime = time ?? this.timeLoaded;

        releaseDrawCallRange(this.drawCall);
        releaseDrawCallRange(this.drawCallAlpha);
        releaseDrawCallRange(this.drawCallLod);
        releaseDrawCallRange(this.drawCallLodAlpha);
        releaseDrawCallRange(this.drawCallInteract);
        releaseDrawCallRange(this.drawCallInteractAlpha);
        releaseDrawCallRange(this.drawCallInteractLod);
        releaseDrawCallRange(this.drawCallInteractLodAlpha);
        deleteMapSquareResource(this.mapX, this.mapY, "vertexArray.refresh", this.vertexArray);
        deleteMapSquareResource(
            this.mapX,
            this.mapY,
            "interleavedBuffer.refresh",
            this.interleavedBuffer,
        );
        deleteMapSquareResource(this.mapX, this.mapY, "indexBuffer.refresh", this.indexBuffer);
        this.modelInfoTexture.delete();
        this.modelInfoTextureAlpha.delete();
        this.modelInfoTextureLod.delete();
        this.modelInfoTextureLodAlpha.delete();
        this.modelInfoTextureInteract.delete();
        this.modelInfoTextureInteractAlpha.delete();
        this.modelInfoTextureInteractLod.delete();
        this.modelInfoTextureInteractLodAlpha.delete();

        const stride = mapData.vertexStride ?? PackedVertexBuffer.STRIDE;
        this.interleavedBuffer = app.createInterleavedBuffer(stride, mapData.vertices);
        this.indexBuffer = app.createIndexBuffer(PicoGL.UNSIGNED_INT, mapData.indices);
        this.vertexArray = createWorldVertexArray(app, this.interleavedBuffer, this.indexBuffer, stride);

        this.modelInfoTexture = createModelInfoTexture(app, mapData.modelTextureData);
        this.modelInfoTextureAlpha = createModelInfoTexture(app, mapData.modelTextureDataAlpha);
        this.modelInfoTextureLod = createModelInfoTexture(app, mapData.modelTextureDataLod);
        this.modelInfoTextureLodAlpha = createModelInfoTexture(
            app,
            mapData.modelTextureDataLodAlpha,
        );
        this.modelInfoTextureInteract = createModelInfoTexture(
            app,
            mapData.modelTextureDataInteract,
        );
        this.modelInfoTextureInteractAlpha = createModelInfoTexture(
            app,
            mapData.modelTextureDataInteractAlpha,
        );
        this.modelInfoTextureInteractLod = createModelInfoTexture(
            app,
            mapData.modelTextureDataInteractLod,
        );
        this.modelInfoTextureInteractLodAlpha = createModelInfoTexture(
            app,
            mapData.modelTextureDataInteractLodAlpha,
        );

        const mapPos = vec2.fromValues(this.renderPosX, this.renderPosY);
        const buildDrawCall = (
            program: Program,
            modelInfoTex: Texture | undefined,
            drawRanges: DrawRange[],
            vertexArrayOverride?: VertexArray,
        ): DrawCallRange => {
            const vao = vertexArrayOverride ?? this.vertexArray;
            const drawCall = app
                .createDrawCall(program, vao)
                .uniformBlock("SceneUniforms", sceneUniformBuffer)
                .uniform("u_hdpsNativeGeometry", stride === PackedVertexBuffer.NATIVE_STRIDE)
                .uniform("u_timeLoaded", loadTime)
                .uniform("u_mapPos", mapPos)
                .uniform("u_roofPlaneLimit", 3.0)
                .uniform("u_worldEntityTransform", WebGLMapSquare.IDENTITY_MAT4)
                .uniform("u_worldEntityOpacity", 1.0)
                .texture("u_textures", textureArray)
                .texture("u_textureMaterials", textureMaterials)
                .texture("u_waterTextures", waterTextures)
                .texture("u_heightMap", this.heightMapTexture)
                .texture("u_waterMask", this.waterMaskTexture)
                .uniform("u_sceneBorderSize", this.borderSize)
                .drawRanges(...drawRanges);
            if (modelInfoTex) {
                drawCall.texture("u_modelInfoTexture", modelInfoTex);
            }
            return { drawCall, drawRanges };
        };

        this.drawCall = buildDrawCall(mainProgram, this.modelInfoTexture, mapData.drawRanges);
        this.drawCallAlpha = buildDrawCall(
            mainAlphaProgram,
            this.modelInfoTextureAlpha,
            mapData.drawRangesAlpha,
        );
        this.drawCallLod = buildDrawCall(
            mainProgram,
            this.modelInfoTextureLod,
            mapData.drawRangesLod,
        );
        this.drawCallLodAlpha = buildDrawCall(
            mainAlphaProgram,
            this.modelInfoTextureLodAlpha,
            mapData.drawRangesLodAlpha,
        );
        this.drawCallInteract = buildDrawCall(
            mainProgram,
            this.modelInfoTextureInteract,
            mapData.drawRangesInteract,
        );
        this.drawCallInteractAlpha = buildDrawCall(
            mainAlphaProgram,
            this.modelInfoTextureInteractAlpha,
            mapData.drawRangesInteractAlpha,
        );
        this.drawCallInteractLod = buildDrawCall(
            mainProgram,
            this.modelInfoTextureInteractLod,
            mapData.drawRangesInteractLod,
        );
        this.drawCallInteractLodAlpha = buildDrawCall(
            mainAlphaProgram,
            this.modelInfoTextureInteractLodAlpha,
            mapData.drawRangesInteractLodAlpha,
        );
        this.setTerrainShadow(app, mapData.terrainShadow);

        this.drawRangePlanes = {
            main: mapData.drawRangesPlanes,
            alpha: mapData.drawRangesAlphaPlanes,
            lod: mapData.drawRangesLodPlanes,
            lodAlpha: mapData.drawRangesLodAlphaPlanes,
            interact: mapData.drawRangesInteractPlanes,
            interactAlpha: mapData.drawRangesInteractAlphaPlanes,
            interactLod: mapData.drawRangesInteractLodPlanes,
            interactLodAlpha: mapData.drawRangesInteractLodAlphaPlanes,
        };

        const cycle = clientCycle | 0;
        const newLocsAnimated: LocAnimated[] = [];
        for (const loc of mapData.locsAnimated) {
            const seqType = seqTypeLoader.load(loc.seqId);
            newLocsAnimated.push(
                new LocAnimated(
                    loc.drawRangeIndex,
                    loc.drawRangeAlphaIndex,
                    loc.drawRangeLodIndex,
                    loc.drawRangeLodAlphaIndex,
                    loc.drawRangeInteractIndex,
                    loc.drawRangeInteractAlphaIndex,
                    loc.drawRangeInteractLodIndex,
                    loc.drawRangeInteractLodAlphaIndex,
                    loc.anim,
                    seqType,
                    cycle,
                    loc.randomStart,
                    loc.locId,
                    loc.x,
                    loc.y,
                    loc.level,
                    loc.rotation,
                    loc.preparedOrigin,
                ),
            );
        }
        LocAnimated.carryOver(this.locsAnimated, newLocsAnimated);
        this.locsAnimated = newLocsAnimated;

        this.refreshLocGeometry(
            seqTypeLoader,
            app,
            mainProgram,
            mainAlphaProgram,
            textureArray,
            textureMaterials,
            waterTextures,
            sceneUniformBuffer,
            mapData,
            clientCycle,
            loadTime,
        );

        this.refreshDoorGeometry(
            app,
            mainProgram,
            mainAlphaProgram,
            textureArray,
            textureMaterials,
            waterTextures,
            sceneUniformBuffer,
            mapData,
            loadTime,
        );
    }

    clearGroundItemGeometry(): void {
        const resources = this.groundItems;
        if (!resources) return;
        releaseDrawCallRange(resources.drawCall);
        releaseDrawCallRange(resources.drawCallAlpha);
        releaseDrawCallRange(resources.drawCallLod);
        releaseDrawCallRange(resources.drawCallLodAlpha);
        releaseDrawCallRange(resources.drawCallInteract);
        releaseDrawCallRange(resources.drawCallInteractAlpha);
        releaseDrawCallRange(resources.drawCallInteractLod);
        releaseDrawCallRange(resources.drawCallInteractLodAlpha);
        deleteMapSquareResource(this.mapX, this.mapY, "ground.vertexArray", resources.vertexArray);
        deleteMapSquareResource(
            this.mapX,
            this.mapY,
            "ground.interleavedBuffer",
            resources.interleavedBuffer,
        );
        deleteMapSquareResource(this.mapX, this.mapY, "ground.indexBuffer", resources.indexBuffer);
        resources.modelInfoTexture.delete();
        resources.modelInfoTextureAlpha.delete();
        resources.modelInfoTextureLod.delete();
        resources.modelInfoTextureLodAlpha.delete();
        resources.modelInfoTextureInteract.delete();
        resources.modelInfoTextureInteractAlpha.delete();
        resources.modelInfoTextureInteractLod.delete();
        resources.modelInfoTextureInteractLodAlpha.delete();
        this.groundItems = undefined;
        this.groundItemDrawRangePlanes = undefined;
    }

    updateGroundItemGeometry(
        app: PicoApp,
        mainProgram: Program,
        mainAlphaProgram: Program,
        textureArray: Texture,
        textureMaterials: Texture,
        waterTextures: Texture,
        sceneUniformBuffer: UniformBuffer,
        data?: GroundItemGeometryBuildData,
    ): void {
        this.clearGroundItemGeometry();
        if (!data || data.vertices.length === 0 || data.indices.length === 0) {
            return;
        }
        prepareTriangleCorners(data, data.vertexStride);

        const stride = data.vertexStride ?? PackedVertexBuffer.STRIDE;
        const interleavedBuffer = app.createInterleavedBuffer(stride, data.vertices);
        const indexBuffer = app.createIndexBuffer(PicoGL.UNSIGNED_INT, data.indices);
        const vertexArray = createWorldVertexArray(app, interleavedBuffer, indexBuffer, stride);

        const mapPos = vec2.fromValues(this.renderPosX, this.renderPosY);
        // Use -1 to skip the fog fade-in animation for ground items
        // (u_currentTime - u_timeLoaded will always be > 1, so loadAlpha = 1 immediately)
        const loadTime = -1.0;

        const buildDrawCall = (
            program: Program,
            modelInfoTexture: Texture,
            drawRanges: DrawRange[],
        ): DrawCallRange => {
            const drawCall = app
                .createDrawCall(program, vertexArray)
                .uniformBlock("SceneUniforms", sceneUniformBuffer)
                .uniform("u_hdpsNativeGeometry", stride === PackedVertexBuffer.NATIVE_STRIDE)
                .uniform("u_timeLoaded", loadTime)
                .uniform("u_mapPos", mapPos)
                .uniform("u_roofPlaneLimit", 3.0)
                .uniform("u_worldEntityTransform", WebGLMapSquare.IDENTITY_MAT4)
                .uniform("u_worldEntityOpacity", 1.0)
                .texture("u_textures", textureArray)
                .texture("u_textureMaterials", textureMaterials)
                .texture("u_waterTextures", waterTextures)
                .texture("u_heightMap", this.heightMapTexture)
                .texture("u_waterMask", this.waterMaskTexture)
                .uniform("u_sceneBorderSize", this.borderSize)
                .drawRanges(...drawRanges);
            if (modelInfoTexture) {
                drawCall.texture("u_modelInfoTexture", modelInfoTexture);
            }
            return {
                drawCall,
                drawRanges,
            };
        };

        const modelInfoTexture = createModelInfoTexture(app, data.modelTextureData);
        const modelInfoTextureAlpha = createModelInfoTexture(app, data.modelTextureDataAlpha);
        const modelInfoTextureLod = createModelInfoTexture(app, data.modelTextureDataLod);
        const modelInfoTextureLodAlpha = createModelInfoTexture(app, data.modelTextureDataLodAlpha);
        const modelInfoTextureInteract = createModelInfoTexture(app, data.modelTextureDataInteract);
        const modelInfoTextureInteractAlpha = createModelInfoTexture(
            app,
            data.modelTextureDataInteractAlpha,
        );
        const modelInfoTextureInteractLod = createModelInfoTexture(
            app,
            data.modelTextureDataInteractLod,
        );
        const modelInfoTextureInteractLodAlpha = createModelInfoTexture(
            app,
            data.modelTextureDataInteractLodAlpha,
        );

        const groundResources: GroundItemGeometryResources = {
            gearTexturesByOffset: data.gearTexturesByOffset,
            interleavedBuffer,
            indexBuffer,
            vertexArray,
            modelInfoTexture,
            modelInfoTextureAlpha,
            modelInfoTextureLod,
            modelInfoTextureLodAlpha,
            modelInfoTextureInteract,
            modelInfoTextureInteractAlpha,
            modelInfoTextureInteractLod,
            modelInfoTextureInteractLodAlpha,
            drawCall: buildDrawCall(mainProgram, modelInfoTexture, data.drawRanges),
            drawCallAlpha: buildDrawCall(
                mainAlphaProgram,
                modelInfoTextureAlpha,
                data.drawRangesAlpha,
            ),
            drawCallLod: buildDrawCall(mainProgram, modelInfoTextureLod, data.drawRangesLod),
            drawCallLodAlpha: buildDrawCall(
                mainAlphaProgram,
                modelInfoTextureLodAlpha,
                data.drawRangesLodAlpha,
            ),
            drawCallInteract: buildDrawCall(
                mainProgram,
                modelInfoTextureInteract,
                data.drawRangesInteract,
            ),
            drawCallInteractAlpha: buildDrawCall(
                mainAlphaProgram,
                modelInfoTextureInteractAlpha,
                data.drawRangesInteractAlpha,
            ),
            drawCallInteractLod: buildDrawCall(
                mainProgram,
                modelInfoTextureInteractLod,
                data.drawRangesInteractLod,
            ),
            drawCallInteractLodAlpha: buildDrawCall(
                mainAlphaProgram,
                modelInfoTextureInteractLodAlpha,
                data.drawRangesInteractLodAlpha,
            ),
            planes: data.planes,
        };

        this.groundItems = groundResources;
        this.groundItemDrawRangePlanes = data.planes;
    }

    // Returns a reusable buffer - caller must consume results before next call.
    getLocIdsAtLocal(level: number, localX: number, localY: number): number[] {
        const out = this.locIdsAtLocalBuffer;
        out.length = 0;
        try {
            if (!this.tileLocOffsetsByLevel || !this.tileLocIdsByLevel) return out;
            if (level < 0 || level >= this.tileLocOffsetsByLevel.length) return out;
            const span = this.getLocalTileSpan();
            if (localX < 0 || localY < 0 || localX >= span || localY >= span) return out;
            const offsets = this.tileLocOffsetsByLevel[level];
            const ids = this.tileLocIdsByLevel[level];
            const idx = (localY | 0) * span + (localX | 0);
            const start = offsets[idx] | 0;
            const end = offsets[idx + 1] | 0;
            if (end <= start) return out;
            const count = end - start;
            // Grow buffer if needed, but reuse existing capacity
            for (let i = start, j = 0; j < count; i++, j++) {
                out[j] = ids[i] | 0;
            }
            out.length = count;
            return out;
        } catch {
            out.length = 0;
            return out;
        }
    }

    // Return packed loc modelType/rotation values parallel to getLocIdsAtLocal.
    // Packed format: bits 0..5 = LocModelType, bits 6..7 = rotation (0..3).
    // Returns a reusable buffer - caller must consume results before next call.
    getLocTypeRotsAtLocal(level: number, localX: number, localY: number): number[] {
        const out = this.locTypeRotsAtLocalBuffer;
        out.length = 0;
        try {
            if (
                !this.tileLocOffsetsByLevel ||
                !this.tileLocIdsByLevel ||
                !this.tileLocTypeRotByLevel
            ) {
                return out;
            }
            if (level < 0 || level >= this.tileLocOffsetsByLevel.length) return out;
            const span = this.getLocalTileSpan();
            if (localX < 0 || localY < 0 || localX >= span || localY >= span) return out;
            const offsets = this.tileLocOffsetsByLevel[level];
            const ids = this.tileLocIdsByLevel[level];
            const typeRots = this.tileLocTypeRotByLevel[level];
            const idx = (localY | 0) * span + (localX | 0);
            const start = offsets[idx] | 0;
            const end = offsets[idx + 1] | 0;
            if (end <= start) return out;
            const count = end - start;
            // Keep buffers aligned with getLocIdsAtLocal data layout.
            if (ids.length < end || typeRots.length < end) return out;
            for (let i = start, j = 0; j < count; i++, j++) {
                out[j] = typeRots[i] | 0;
            }
            out.length = count;
            return out;
        } catch {
            out.length = 0;
            return out;
        }
    }

}
