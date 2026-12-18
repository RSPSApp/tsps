import { finishBuild } from "../../common/utils/BuildSteps";
import { vec3 } from "gl-matrix";

import { Model, computeTextureCoords } from "../../rs/model/Model";
import { Scene } from "../../rs/scene/Scene";
import { SceneTile } from "../../rs/scene/SceneTile";
import type { SceneTileModel, SceneTileVertex } from "../../rs/scene/SceneTileModel";
import { TextureLoader } from "../../rs/texture/TextureLoader";
import { HSL_RGB_MAP, INVALID_HSL_COLOR, packHsl } from "../../rs/util/ColorUtil";
import { clamp } from "../../common/utils/MathUtil";
import { addTerrainCell, addFarTerrainChunk, getForcedGroundTerrainTile, getRenderableTerrainTile, SCENERY_CHUNK_SIZE } from "../loader/FarScene";
import { addHdTerrainGapTile } from "../loader/HdTerrainGaps";
import type { AnimationDrawRange, AnimationFrames } from "../AnimationFrames";
import { DrawRange, HD_BACKFACES_ROUTE, NULL_DRAW_RANGE, hdBlendSlotForRoute, newDrawRange } from "../DrawRange";
import { InteractType, NO_INTERACT_ID } from "../InteractType";
import { LocAnimatedData } from "../loc/LocAnimatedData";
import { LocAnimatedGroup } from "../loc/LocAnimatedGroup";
import { SceneLocEntity } from "../loc/SceneLocEntity";
import { VertexBuffer } from "./VertexBuffer";
import { IndexBuffer } from "./IndexBuffer";
import { Int32IndexMap } from "../../common/utils/Int32IndexMap";
import { hdGroundFaceMatches, type HdGroundObjectColor } from "../../game/plugins/hd/HdGroundObjectColors";
import { weatherLocWindFlags } from "../../game/plugins/realweather/WeatherCanopy";
import type { HdGroundMaterial } from "../../game/plugins/hd/HdGroundMaterials";
import { HdGroundBlend, hdGroundFaceRecipe } from "../../game/plugins/hd/HdGroundBlend";
import { getBridgeLinkedBelow } from "../../game/scene/BridgeTiles";
import { isHdLightSourceFace } from "../../game/plugins/hd/HdLights";
import { ACTOR_FACE_NORMAL, ACTOR_NATIVE_LIGHTING_VALID, ACTOR_VERTEX_STRIDE, NATIVE_ACTOR_VERTEX_STRIDE, buildActorNormals, type ActorNormalData, type ActorVertexStride } from "./ActorNormals";
import { hdWindFlags } from "../../game/plugins/hd/HdWindProfiles";
import { hdFaceShadeCorrection, packHdActorFaceFlags, packHdModelColor } from "../../game/plugins/hd/HdModelShading";
import { HD_VOID_LOC_FLAG, HD_VOID_TEXTURE, hdVoidDenseLoc, hdVoidNpcProfile, hdVoidUntexturedFace } from "../../game/plugins/hd/HdVoidMaterial";
import { hdTzHaarFaceVariant, hdTzHaarProfileIndex, packHdTzHaarColor } from "../../game/plugins/hd/HdTzHaarReskin";
import { HD_FACE_BAKED_SHADOW, HD_FACE_DOUBLE_SIDED, HD_FACE_FLAT_NORMALS, HD_FACE_PRESERVE_SHADING,
    hdAuthoredFaceProfileIndex, hdFaceFlagsForProfile, hdFaceProfileCanBeDoubleSided, hdLocVisibilityFlags,
    hdAuthoredMaterialDoubleSided, hdAuthoredMaterialProfile, hdAuthoredMaterialTransparent, hdAuthoredStockTextures,
    hdStockTextureDoubleSided, type HdModelKind } from "../../game/plugins/hd/HdFaceOverrides";
import { fillHdFaceUvs, fitHdFaceUvsForPacking, packHdAuthoredVertex, selectHdMaterialFromProfile } from "../../game/plugins/hd/HdAuthoredMaterials";

export enum ContourGroundType {
    CENTER_TILE = 0,
    VERTEX = 1,
    NONE = 2,
    TERRAIN = 3, // Already positioned, with baked smooth vertex lighting.
}

export type ModelInfo = {
    hdGroundColor?: HdGroundObjectColor;
    hdFaceProfile?: number;
    // Roof undersides must occlude the sky when viewed below the eaves.
    doubleSided?: boolean;
    sceneX: number;
    sceneZ: number;
    heightOffset: number;
    level: number;
    planeCullLevel?: number; // Original physical level before bridge demotion, for roof/plane culling
    roofTile?: [number, number]; // Source tile, independent of the model centre or decoration offset.
    contourGround: ContourGroundType;
    priority: number;
    interactType: InteractType;
    interactId: number;
};

export function modelRoofTile(model: ModelInfo): [number, number] {
    return model.roofTile ?? [model.sceneX >> 7, model.sceneZ >> 7];
}

export type DrawCommand = {
    offset: number;
    elements: number;
    instances: ModelInfo[];
    chunk?: [number, number];
    roofTile?: [number, number];
    bounds?: number[]; // Union of every baked animation frame, in model units.
    wind?: { flags: number; modelHeight: number };
    hdTerrainGap?: true;
    hdVoidDense?: boolean;
    hdLocVisibility?: number;
    hdBlendSlot?: number;
    hdBackfaces?: true;
};

export type SceneModel = {
    model: Model;
    hdGroundTile?: [number, number];
    weatherCanopy?: boolean;
    // ModelData can bake contouring directly into verticesY before lighting,
    // leaving contourVerticesY unset. Keep that classification for far meshes.
    groundConforming?: boolean;
    sceneHeight: number;
    lowDetail: boolean;
    forceMerge: boolean;
} & ModelInfo;

export type ModelMergeGroup = {
    transparent: boolean;
    lowDetail: boolean;
    level: number;
    priority: number;
    planeCullLevel: number;
    models: SceneModel[];
    hdVoidDense?: boolean;
    hdLocVisibility?: number;
    wind?: DrawCommand["wind"];
};

/** Every draw command list of a SceneBuffer, in the order a SceneFragment stores them. */
const SCENE_COMMAND_LISTS = [
    "drawCommands",
    "drawCommandsAlpha",
    "drawCommandsLod",
    "drawCommandsLodAlpha",
    "drawCommandsInteract",
    "drawCommandsInteractAlpha",
    "drawCommandsInteractLod",
    "drawCommandsInteractLodAlpha",
] as const;

export type SceneFragment = {
    vertexBytes: Uint8Array;
    vertexStride: number;
    vertexCount: number;
    indices: Int32Array;
    /** Stored chunks can view the whole square's already-rebased index buffer. */
    indexBase?: number;
    usedTextureIds: number[];
    /** One list per SCENE_COMMAND_LISTS entry. */
    commands: DrawCommand[][];
    byteLength: number;
};

/**
 * A chunk that buildChunk or appendFragment put in a SceneBuffer: where its geometry lies in that
 * buffer, and what a stored fragment of it keeps besides the geometry.
 */
export type SceneChunk = {
    vertexOffset: number;
    vertexCount: number;
    /** In index elements, not bytes. */
    indexOffset: number;
    indexCount: number;
    usedTextureIds: number[];
    /** One list per SCENE_COMMAND_LISTS entry: offsets relative to the chunk, placement metadata only, with bounds. */
    commands: DrawCommand[][];
};

type GeometrySpan = { offset: number; elements: number };

function hdRouteCommand(command: DrawCommand, route: number, span?: GeometrySpan): DrawCommand {
    return {
        ...command, ...span,
        hdBlendSlot: hdBlendSlotForRoute(route) || undefined,
        hdBackfaces: (route & HD_BACKFACES_ROUTE) !== 0 ? true : undefined,
    };
}

export class SceneBuffer {
    vertexBuf: VertexBuffer;
    indices: IndexBuffer;
    /** Faces with a conditional HD alpha pass or an authored reverse face, in index-buffer order. */
    private hdRoutedFaces: { index: number; blendSlot: number; backface: boolean }[] = [];
    /** Vertex dedup table of the chunk buildChunk is building, kept for the next chunk. */
    private chunkVertexIndices?: Int32IndexMap;

    drawCommands: DrawCommand[] = [];
    drawCommandsAlpha: DrawCommand[] = [];

    drawCommandsLod: DrawCommand[] = [];
    drawCommandsLodAlpha: DrawCommand[] = [];

    drawCommandsInteract: DrawCommand[] = [];
    drawCommandsInteractAlpha: DrawCommand[] = [];

    drawCommandsInteractLod: DrawCommand[] = [];
    drawCommandsInteractLodAlpha: DrawCommand[] = [];

    usedTextureIds = new Set<number>();

    /**
     * Full-heightmap [level][x][y] HD ground recipe grid (0 = none), border included.
     * Populated by addTerrain for HD ground objects and grass.
     */
    groundMaterials?: Uint8Array[][];

    /** [level][x][y] average colour (0xRRGGBB, 0 = none) of each tile's untextured faces, for ground clutter. */
    groundColors?: Uint32Array[][];

    constructor(
        readonly textureLoader: TextureLoader,
        readonly textureIdIndexMap: Map<number, number>,
        initVertexCount: number,
        readonly smoothActor: boolean = false,
        readonly hdMaterials: boolean = smoothActor,
        readonly nativeWorldLighting = false,
        actorStride: ActorVertexStride = ACTOR_VERTEX_STRIDE,
        readonly roofCutawayGeometry: boolean = false,
    ) {
        const worldStride = nativeWorldLighting ? VertexBuffer.NATIVE_STRIDE : hdMaterials ? VertexBuffer.HD_STRIDE : VertexBuffer.STRIDE;
        this.vertexBuf = new VertexBuffer(initVertexCount, smoothActor ? actorStride : worldStride,
            smoothActor ? "actor" : "world");
        this.indices = new IndexBuffer(initVertexCount);
    }

    static forActors(
        textureLoader: TextureLoader,
        textureIdIndexMap: Map<number, number>,
        initVertexCount: number,
        stride: ActorVertexStride,
    ): SceneBuffer {
        return new SceneBuffer(textureLoader, textureIdIndexMap, initVertexCount, true, true, false, stride);
    }

    createModelInfoTextureData(commands: DrawCommand[]): Uint16Array {
        return createModelInfoTextureData(commands, this.hdMaterials);
    }

    vertexCount(): number {
        return this.vertexBuf.offset;
    }

    indexByteOffset(): number {
        return this.indices.length * 4;
    }

    /**
     * Apply color override blending to an HSL color value.
     * Reference: player-animation.md lines 1158-1173
     *
     * @param originalHsl Original HSL color value (packed)
     * @param model Model containing override values
     * @returns Blended HSL color value
     */
    private applyColorOverride(originalHsl: number, model: Model): number {
        if (model.overrideAmount === 0) {
            return originalHsl;
        }

        // Extract original HSL components
        const origHue = (originalHsl >> 10) & 0x3f; // 6 bits
        const origSat = (originalHsl >> 7) & 0x7; // 3 bits
        const origLum = originalHsl & 0x7f; // 7 bits

        // Override components (0-127 range)
        const overHue = model.overrideHue & 0x7f;
        const overSat = model.overrideSaturation & 0x7f;
        const overLum = model.overrideLuminance & 0x7f;

        // Blend amount (0-255, where 255 = full override, 0 = no override)
        const amount = model.overrideAmount & 0xff;

        // Blend each component based on amount
        // amount / 255 gives us the blend factor
        const blendFactor = amount / 255.0;

        // Convert override components to same scale as original
        const overHue6bit = (overHue * 63) / 127; // Convert 0-127 to 0-63
        const overSat3bit = (overSat * 7) / 127; // Convert 0-127 to 0-7
        const overLum7bit = overLum; // Already 0-127, keep as 7-bit

        // Linear blend
        const newHue = Math.round(origHue * (1 - blendFactor) + overHue6bit * blendFactor);
        const newSat = Math.round(origSat * (1 - blendFactor) + overSat3bit * blendFactor);
        const newLum = Math.round(origLum * (1 - blendFactor) + overLum7bit * blendFactor);

        // Clamp to valid ranges
        const finalHue = clamp(newHue, 0, 0x3f);
        const finalSat = clamp(newSat, 0, 0x7);
        const finalLum = clamp(newLum, 0, 0x7f);

        // Pack back into HSL value
        return (finalHue << 10) + (finalSat << 7) + finalLum;
    }

    addTerrainTile(tile: SceneTile, offsetX: number, offsetY: number, blend?: HdGroundBlend, renderLevel = tile.level, blendOnly = false): void {
        const tileModel = tile.tileModel;
        if (!tileModel) {
            return;
        }
        if (blendOnly) {
            for (const face of tileModel.visualBlendFaces ?? []) {
                for (const vertex of face) this.addTerrainVertex(vertex, offsetX, offsetY, 0, vertex.alpha, 1);
            }
            return;
        }
        for (const face of tileModel.faces) {
            const recipe = this.hdMaterials ? hdGroundFaceRecipe(tileModel, face.isOverlay) : 0;
            if (this.nativeWorldLighting) {
                for (const vertex of face.vertices) this.addTerrainVertex(vertex, offsetX, offsetY, recipe, 255, 0);
            } else {
                this.addTerrainFace(tile, face.vertices, recipe, offsetX, offsetY, blend, renderLevel);
            }
        }
    }

    addTerrainFace(tile: SceneTile, vertices: SceneTileModel["faces"][number]["vertices"], recipe: HdGroundMaterial,
        offsetX: number, offsetY: number, blend: HdGroundBlend | undefined, renderLevel: number): void {
        const split = blend?.edgeSplit(tile, renderLevel, vertices, recipe);
        if (!split) {
            this.addTerrainTriangle(tile, vertices, recipe, offsetX, offsetY, blend, renderLevel);
            return;
        }
        const { edge, midpoint } = split;
        const a = vertices[edge], b = vertices[(edge + 1) % 3], c = vertices[(edge + 2) % 3];
        // Keep the winding and allow a second side of the original face to be split too.
        this.addTerrainFace(tile, [a, midpoint, c], recipe, offsetX, offsetY, blend, renderLevel);
        this.addTerrainFace(tile, [midpoint, b, c], recipe, offsetX, offsetY, blend, renderLevel);
    }

    private readonly groundBlendWords = new Uint32Array(3);

    addTerrainTriangle(tile: SceneTile, vertices: SceneTileModel["faces"][number]["vertices"], recipe: HdGroundMaterial,
        offsetX: number, offsetY: number, blend: HdGroundBlend | undefined, renderLevel: number): void {
        const words = this.groundBlendWords;
        const mixedRecipes = blend?.writeFace(words, tile, renderLevel, vertices, recipe) ?? false;
        for (let corner = 0; corner < 3; corner++) {
            const vertex = vertices[corner];
            const textureIndex = this.textureIdIndexMap.get(vertex.textureId) ?? -1;
            if (textureIndex !== -1) {
                this.usedTextureIds.add(vertex.textureId);
            }
            const blendWord = blend ? words[corner] : 0;
            // Stock terrain keeps its palette and base HD recipe. Only blendable untextured
            // triangles use the spare V and scenery metadata word for 117 HD interpolation.
            const index = this.vertexBuf.addVertex(vertex.x + offsetX, vertex.y, vertex.z + offsetY, vertex.hsl, 0xff,
                this.hdMaterials && vertex.textureId === -1 ? -recipe / 64 : vertex.u, blendWord ? (mixedRecipes ? corner : 0) : vertex.v,
                textureIndex, true, 0, false, 0, undefined, 0, false, false, false, blendWord);
            this.indices.push(index);
        }
    }

    private readonly authoredUvs = new Float32Array(6);
    private readonly faceScratch = new ModelFaceScratch();
    /** addModelGroup's per-model offset (addModel only reads it). */
    private readonly modelOffset: vec3 = [0, 0, 0];
    private addTerrainVertex(vertex: SceneTileVertex, offsetX: number, offsetY: number,
        groundMaterial: number, alpha: number, priority: number): void {
        const textureIndex = this.textureIdIndexMap.get(vertex.textureId) ?? -1;
        if (textureIndex !== -1) this.usedTextureIds.add(vertex.textureId);

        // Word 4 stores the visual floor HSL and light when bit 26 is present.
        // Bits 24–25 remain reserved for the optional surface draw passes.
        const visualColor = textureIndex !== -1 && vertex.visualHsl !== undefined && vertex.visualLight !== undefined
            ? (1 << 26) | ((vertex.visualLight & 255) << 16) | (vertex.visualHsl & 0xffff)
            : vertex.hsl;
        this.indices.push(this.vertexBuf.addVertex(
            vertex.x + offsetX, vertex.y, vertex.z + offsetY, vertex.hsl, alpha,
            // Untextured terrain uses negative U for the HD ground recipe.
            this.hdMaterials && vertex.textureId === -1 ? -groundMaterial / 64 : vertex.u,
            vertex.v, textureIndex, true, priority, false, visualColor,
        ));
    }

    private heightBounds: number[][] = [];
    private rangeCache = new WeakMap<DrawCommand, DrawRange>();
    private animationBounds = new WeakMap<AnimationFrames, number[] | null>();

    setHeightBounds(scene: Scene): void {
        this.heightBounds = scene.tileHeights.map(columns => {
            let min = Infinity, max = -Infinity;
            for (const column of columns) for (const height of column) {
                min = Math.min(min, height); max = Math.max(max, height);
            }
            return [min, max];
        });
    }

    createDrawRange(command: DrawCommand): DrawRange {
        const cached = this.rangeCache.get(command);
        if (cached) return cached;
        const range = newDrawRange(command.offset, command.elements, command.instances.length);
        // Upper-floor scenery batches share a placement tile. Merged batches and
        // terrain record it explicitly, while instanced and animated locs retain it.
        const instance = command.instances[0];
        if (this.roofCutawayGeometry && (instance.planeCullLevel ?? instance.level) > 0) {
            range.roofTile = command.roofTile ??
                (instance.contourGround !== ContourGroundType.TERRAIN ? modelRoofTile(instance) : undefined);
        }
        if (command.hdTerrainGap) range.hdTerrainGap = true;
        if (command.hdBlendSlot) range.hdBlendSlot = command.hdBlendSlot;
        if (command.hdBackfaces) range.hdBackfaces = true;
        // Terrain ranges share identical instance data within each plane, so
        // contiguous visible chunks may be coalesced on the single-draw backend.
        if (command.instances.length === 1 && command.instances[0].contourGround === ContourGroundType.TERRAIN)
            range.batchKey = command.instances[0].level;
        range.chunk = command.chunk ?? [Math.floor(command.instances[0].sceneX / 1024) * 8, Math.floor(command.instances[0].sceneZ / 1024) * 8];
        if (command.bounds || command.elements > 0) {
            const base = command.bounds ?? this.geometryBounds(command.offset, command.elements);
            if (!base) return range;
            const bounds = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
            const margin = command.wind ? 2.05 : 0.05;
            for (const instance of command.instances) {
                const heights = instance.contourGround < ContourGroundType.NONE ? this.heightBounds[instance.level] ?? [-16384, 16384] : [0, 0];
                const height = Math.round(instance.heightOffset / 8) * 8;
                const shift = [instance.sceneX, -height, instance.sceneZ];
                for (let axis = 0; axis < 3; axis++) {
                    bounds[axis] = Math.min(bounds[axis], (base[axis] + shift[axis] + (axis === 1 ? heights[0] : 0)) / 128 - margin);
                    bounds[axis + 3] = Math.max(bounds[axis + 3], (base[axis + 3] + shift[axis] + (axis === 1 ? heights[1] : 0)) / 128 + margin);
                }
            }
            if (bounds.every(Number.isFinite)) range.bounds = bounds;
        }
        this.rangeCache.set(command, range);
        return range;
    }

    private geometryBounds(offset: number, elements: number,
        bounds = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]): number[] | undefined {
        const first = offset / 4;
        if (!Number.isInteger(first) || first < 0 || first + elements > this.indices.length) return undefined;
        for (let i = first; i < first + elements; i++) {
            const vertex = this.indices.get(i) * this.vertexBuf.stride;
            const x = (this.vertexBuf.view.getUint32(vertex, true) >>> 17) - 16384;
            const y = 16384 - (this.vertexBuf.view.getUint32(vertex + 4, true) & 32767);
            const z = (this.vertexBuf.view.getUint32(vertex + 8, true) >>> 17) - 16384;
            bounds[0] = Math.min(bounds[0], x); bounds[1] = Math.min(bounds[1], y); bounds[2] = Math.min(bounds[2], z);
            bounds[3] = Math.max(bounds[3], x); bounds[4] = Math.max(bounds[4], y); bounds[5] = Math.max(bounds[5], z);
        }
        return bounds.every(Number.isFinite) ? bounds : undefined;
    }

    /**
     * Runs `build` (geometry for this buffer) as if into a fresh SceneBuffer, but writes straight after
     * what this buffer holds: the chunk gets its own draw command lists, HD routed faces, texture set
     * and vertex dedup, so its output is what a fresh buffer appended with appendFragment would give,
     * without building, copying and copying again. Its commands then join this buffer's lists.
     */
    *buildChunk(build: Generator<void>): Generator<void, SceneChunk> {
        const outerLists = SCENE_COMMAND_LISTS.map((list) => this[list]);
        const outerRouted = this.hdRoutedFaces, outerTextures = this.usedTextureIds;
        const outerVertexIndices = this.vertexBuf.vertexIndices;
        const vertexOffset = this.vertexCount(), indexOffset = this.indices.length;
        const vertexIndices = this.chunkVertexIndices ??= new Int32IndexMap();
        vertexIndices.clear();
        for (const list of SCENE_COMMAND_LISTS) this[list] = [];
        this.hdRoutedFaces = [];
        this.usedTextureIds = new Set();
        this.vertexBuf.vertexIndices = vertexIndices;
        let lists: DrawCommand[][] = [], textures = this.usedTextureIds;
        try {
            yield* build;
        } finally {
            lists = SCENE_COMMAND_LISTS.map((list) => this[list]);
            textures = this.usedTextureIds;
            SCENE_COMMAND_LISTS.forEach((list, i) => { this[list] = outerLists[i]; });
            this.hdRoutedFaces = outerRouted;
            this.usedTextureIds = outerTextures;
            this.vertexBuf.vertexIndices = outerVertexIndices;
        }
        SCENE_COMMAND_LISTS.forEach((list, i) => {
            const target = this[list];
            for (const command of lists[i]) target.push(command);
        });
        for (const texture of textures) this.usedTextureIds.add(texture);
        return {
            vertexOffset, vertexCount: this.vertexCount() - vertexOffset,
            indexOffset, indexCount: this.indices.length - indexOffset,
            usedTextureIds: Array.from(textures),
            commands: this.placementCommands(lists, indexOffset * 4),
        };
    }

    /**
     * Copies of draw commands for a stored fragment, offsets made relative to `byteBase`. They carry
     * their bounds, so a re-used fragment skips the geometry scan, and placement metadata only.
     */
    private placementCommands(lists: DrawCommand[][], byteBase: number): DrawCommand[][] {
        const copies = new Map<DrawCommand, DrawCommand>();
        return lists.map((list) => list.map((command) => {
            let copy = copies.get(command);
            if (!copy) {
                // Packing needs placement metadata, never the SceneModel's decoded model mesh.
                const instances = command.instances.map((instance): ModelInfo => ({
                    sceneX: instance.sceneX, sceneZ: instance.sceneZ, heightOffset: instance.heightOffset,
                    level: instance.level, planeCullLevel: instance.planeCullLevel, roofTile: instance.roofTile,
                    contourGround: instance.contourGround, priority: instance.priority,
                    interactType: instance.interactType, interactId: instance.interactId,
                    hdGroundColor: instance.hdGroundColor, hdFaceProfile: instance.hdFaceProfile,
                    doubleSided: instance.doubleSided,
                }));
                copy = { ...command, offset: command.offset - byteBase, instances, bounds: command.bounds ?? (command.elements > 0
                    ? this.geometryBounds(command.offset, command.elements) : undefined) };
                copies.set(command, copy);
            }
            return copy;
        }));
    }

    toFragment(): SceneFragment {
        const vertexBytes = this.vertexBuf.byteArray().slice();
        const indices = this.indices.slice();
        return {
            vertexBytes, indices, vertexStride: this.vertexBuf.stride, vertexCount: this.vertexCount(),
            usedTextureIds: Array.from(this.usedTextureIds),
            commands: this.placementCommands(SCENE_COMMAND_LISTS.map(name => this[name]), 0),
            byteLength: vertexBytes.byteLength + indices.byteLength,
        };
    }

    /**
     * Fragments of consecutive chunks of this buffer, to keep after the buffer itself is handed off:
     * one compact copy of their geometry, which every fragment views (indices stay as this buffer
     * numbers them, with indexBase).
     */
    chunkFragments(chunks: readonly SceneChunk[]): SceneFragment[] {
        if (chunks.length === 0) return [];
        const stride = this.vertexBuf.stride, first = chunks[0], last = chunks[chunks.length - 1];
        const vertexBytes = this.vertexBuf.bytes.slice(first.vertexOffset * stride, (last.vertexOffset + last.vertexCount) * stride);
        const indices = new Int32Array(last.indexOffset + last.indexCount - first.indexOffset);
        const base = first.indexOffset;
        indices.set(this.indices.view(base, base + indices.length));
        return chunks.map((chunk) => {
            const vertexStart = (chunk.vertexOffset - first.vertexOffset) * stride, indexStart = chunk.indexOffset - base;
            const fragmentVertices = vertexBytes.subarray(vertexStart, vertexStart + chunk.vertexCount * stride);
            const fragmentIndices = indices.subarray(indexStart, indexStart + chunk.indexCount);
            return {
                vertexStride: stride, vertexBytes: fragmentVertices, vertexCount: chunk.vertexCount,
                indices: fragmentIndices, indexBase: chunk.vertexOffset,
                usedTextureIds: chunk.usedTextureIds, commands: chunk.commands,
                byteLength: fragmentVertices.byteLength + fragmentIndices.byteLength,
            };
        });
    }

    /** Adds a fragment after what this buffer holds, rebasing its indices and draw commands. */
    appendFragment(fragment: SceneFragment): SceneChunk {
        if (fragment.vertexStride !== this.vertexBuf.stride) throw new Error("Scene fragment vertex layout mismatch");
        const vertexOffset = this.vertexCount(), indexOffset = this.indexByteOffset();
        this.vertexBuf.ensureSize(fragment.vertexCount);
        this.vertexBuf.bytes.set(fragment.vertexBytes, this.vertexBuf.byteOffset());
        this.vertexBuf.offset += fragment.vertexCount;
        const source = fragment.indices;
        this.indices.appendRebased(source, vertexOffset - (fragment.indexBase ?? 0));
        for (const texture of fragment.usedTextureIds) this.usedTextureIds.add(texture);
        // A command shared by two lists (merged and interact) stays one object, as when built.
        const rebased = new Map<DrawCommand, DrawCommand>();
        SCENE_COMMAND_LISTS.forEach((list, i) => {
            for (const command of fragment.commands[i]) {
                let copy = rebased.get(command);
                if (!copy) {
                    copy = { ...command, offset: command.offset + indexOffset };
                    rebased.set(command, copy);
                }
                this[list].push(copy);
            }
        });
        return {
            vertexOffset, vertexCount: fragment.vertexCount,
            indexOffset: indexOffset / 4, indexCount: source.length,
            usedTextureIds: fragment.usedTextureIds, commands: fragment.commands,
        };
    }

    appendFarScenery(far: SceneBuffer): void {
        if (far.vertexBuf.stride !== this.vertexBuf.stride) throw new Error("Far scenery vertex layout mismatch");
        const vertexOffset = this.vertexCount(), indexOffset = this.indexByteOffset();
        this.vertexBuf.ensureSize(far.vertexCount());
        this.vertexBuf.bytes.set(far.vertexBuf.byteArray(), this.vertexBuf.byteOffset());
        this.vertexBuf.offset += far.vertexCount();
        this.indices.appendRebased(far.indices.view(), vertexOffset);
        for (const texture of far.usedTextureIds) this.usedTextureIds.add(texture);
        const commands = (items: DrawCommand[]) => items.map(command => ({ ...command, offset: command.offset + indexOffset }));
        this.drawCommandsLod = commands(far.drawCommands);
        this.drawCommandsLodAlpha = commands(far.drawCommandsAlpha);
    }

    addTerrain(scene: Scene, borderSize: number, maxLevel: number, coreSize: number = Scene.MAP_SQUARE_SIZE, worldTileOffset: number = borderSize): number {
        return finishBuild(this.addTerrainSteps(scene, borderSize, maxLevel, coreSize, worldTileOffset));
    }

    private groundBlend?: HdGroundBlend;

    *addTerrainSteps(scene: Scene, borderSize: number, maxLevel: number, coreSize: number = Scene.MAP_SQUARE_SIZE, worldTileOffset: number = borderSize, farOnly = false): Generator<void, number> {
        this.setHeightBounds(scene);
        // Use the same set of surfaces as the actual mesh, including the neighbours outside
        // the drawn core. The donor pass yields by column for the streaming worker.
        const blend = this.hdMaterials ? new HdGroundBlend(scene.sizeY * 128 + 1) : undefined;
        this.groundBlend = undefined;
        if (blend) {
            for (let x = 0; x < scene.sizeX; x++) {
                yield;
                for (let level = 0; level < scene.levels; level++) for (let y = 0; y < scene.sizeY; y++) {
                    const forced = getForcedGroundTerrainTile(scene, level, x, y);
                    if (forced) blend.addTile(forced, level);
                    const tile = getRenderableTerrainTile(scene, level, x, y, maxLevel);
                    if (!tile) continue;
                    blend.addTile(tile, level);
                    const linked = level === 0 ? getBridgeLinkedBelow(tile) : undefined;
                    if (linked) blend.addTile(linked, level);
                }
            }
            const hasShoreline = yield* blend.repairShorelines((x, y, originalLevel) => {
                if (x < 0 || x >= scene.sizeX || y < 0 || y >= scene.sizeY) return;
                const forced = getForcedGroundTerrainTile(scene, 0, x, y);
                if (forced?.originalLevel === originalLevel) return forced;
                const tile = getRenderableTerrainTile(scene, 0, x, y, maxLevel);
                if (tile?.originalLevel === originalLevel) return tile;
                const linked = getBridgeLinkedBelow(tile);
                return linked?.originalLevel === originalLevel ? linked : undefined;
            });
            this.groundBlend = hasShoreline ? blend : undefined;
            // Keep the bordered tile grids for grass and other consumers of the authored tile data.
            this.groundMaterials = buildGroundMaterialGrid(scene);
            this.groundColors = buildGroundColorGrid(scene);
        }
        const before = this.vertexCount(), offset = -worldTileOffset * 128;
        const endX = borderSize + coreSize, endY = borderSize + coreSize;
        for (let level = 0; level < scene.levels; level++) for (let detail = farOnly ? 1 : 0; detail < 2; detail++) {
            for (let cx = borderSize; cx < endX; cx += SCENERY_CHUNK_SIZE) for (let cy = borderSize; cy < endY; cy += SCENERY_CHUNK_SIZE) {
                yield;
                const ex = Math.min(cx + SCENERY_CHUNK_SIZE, endX), ey = Math.min(cy + SCENERY_CHUNK_SIZE, endY);
                const instance: ModelInfo = { sceneX: 0, sceneZ: 0, heightOffset: 0, level,
                    contourGround: ContourGroundType.TERRAIN, priority: 0, interactType: InteractType.NONE, interactId: NO_INTERACT_ID };
                const chunk: [number, number] = [cx - worldTileOffset, cy - worldTileOffset];
                const emit = (start: number, roofTile?: [number, number], alpha = false) => {
                    const elements = (this.indexByteOffset() - start) / 4;
                    if (elements === 0) return;
                    const command: DrawCommand = { offset: start, elements, instances: [instance], chunk, roofTile };
                    if (alpha) {
                        const target = detail === 0 ? this.drawCommandsAlpha : this.drawCommandsLodAlpha;
                        target.push(command);
                    } else if (detail === 0) {
                        this.drawCommands.push(command); this.drawCommandsInteract.push(command);
                    } else {
                        this.drawCommandsLod.push(command); this.drawCommandsInteractLod.push(command);
                    }
                };
                if (this.roofCutawayGeometry && level > 0 && !farOnly) {
                    for (let x = cx; x < ex; x++) for (let y = cy; y < ey; y++) {
                        const start = this.indexByteOffset();
                        addTerrainCell(this, scene, level, x, y, maxLevel, offset, blend);
                        const roofTile: [number, number] = [x - worldTileOffset, y - worldTileOffset];
                        emit(start, roofTile);
                        if (scene.hasTerrainBlends) {
                            const blendStart = this.indexByteOffset();
                            addTerrainCell(this, scene, level, x, y, maxLevel, offset, undefined, true);
                            emit(blendStart, roofTile, true);
                        }
                    }
                } else {
                    const start = this.indexByteOffset();
                    if (detail === 0) {
                        for (let x = cx; x < ex; x++) for (let y = cy; y < ey; y++) addTerrainCell(this, scene, level, x, y, maxLevel, offset, blend);
                    } else {
                        addFarTerrainChunk(this, scene, level, cx, cy, ex, ey, maxLevel, offset, blend);
                    }
                    emit(start);
                    if (scene.hasTerrainBlends) {
                        const blendStart = this.indexByteOffset();
                        for (let x = cx; x < ex; x++) for (let y = cy; y < ey; y++) {
                            addTerrainCell(this, scene, level, x, y, maxLevel, offset, undefined, true);
                        }
                        emit(blendStart, undefined, true);
                    }
                }
            }
        }
        return this.vertexCount() - before;
    }

    *addTerrainGapSteps(
        scene: Scene, border: number, size: number, farOnly: boolean,
        insideArea: (x: number, z: number) => boolean, locDraws: readonly DrawCommand[],
    ): Generator<void> {
        const occupied = new Set<string>();
        const terrain = farOnly ? this.drawCommandsLod : this.drawCommands;
        for (const commands of [terrain, locDraws]) for (const command of commands) {
            if (!command.elements) continue;
            const instance = command.instances[0];
            const [x, z] = command.chunk ?? [
                Math.floor(instance.sceneX / 1024) * 8,
                Math.floor(instance.sceneZ / 1024) * 8,
            ];
            occupied.add(`${x},${z}`);
        }
        const origin: ModelInfo = { sceneX: 0, sceneZ: 0, heightOffset: 0, level: 0,
            contourGround: ContourGroundType.TERRAIN, priority: 0, interactType: InteractType.NONE, interactId: 0xffff };
        const end = border + size, offset = -border * 128;
        for (let cx = border; cx < end; cx += SCENERY_CHUNK_SIZE) for (let cz = border; cz < end; cz += SCENERY_CHUNK_SIZE) {
            const chunk: [number, number] = [cx - border, cz - border];
            if (!occupied.has(`${chunk[0]},${chunk[1]}`)) continue;
            yield;
            const start = this.indexByteOffset();
            const endX = Math.min(end, cx + SCENERY_CHUNK_SIZE), endZ = Math.min(end, cz + SCENERY_CHUNK_SIZE);
            for (let x = cx; x < endX; x++) for (let z = cz; z < endZ; z++) {
                if (insideArea(x, z)) addHdTerrainGapTile(this, scene, x, z, offset, this.groundBlend);
            }
            const elements = (this.indexByteOffset() - start) / 4;
            if (!elements) continue;
            const command: DrawCommand = { offset: start, elements, instances: [origin], chunk, hdTerrainGap: true };
            // Share the same caps at both detail levels. Keep all pick data on the original terrain.
            if (!farOnly) this.drawCommands.push(command);
            this.drawCommandsLod.push(command);
        }
        this.groundBlend = undefined;
    }

    private splitHdScenerySpan(offset: number, elements: number, stockAlpha: boolean): Map<number, GeometrySpan> | undefined {
        const first = offset / 4, end = first + elements;
        const candidates = this.hdRoutedFaces;
        let lower = 0, upper = candidates.length;
        while (lower < upper) {
            const middle = (lower + upper) >>> 1;
            if (candidates[middle].index < first) lower = middle + 1;
            else upper = middle;
        }
        if (candidates[lower] === undefined || candidates[lower].index >= end) return undefined;

        const faces = new Map<number, { first: number; contiguous: boolean; indices: number[] }>();
        const append = (route: number, index: number, reverse: boolean) => {
            let group = faces.get(route);
            if (!group) {
                group = { first: index, contiguous: true, indices: [] };
                faces.set(route, group);
            }
            group.contiguous &&= !reverse && index === group.first + group.indices.length;
            const indices = this.indices;
            group.indices.push(indices.get(index + (reverse ? 2 : 0)), indices.get(index + 1), indices.get(index + (reverse ? 0 : 2)));
        };
        for (let index = first; index < end; index += 3) {
            const face = candidates[lower]?.index === index ? candidates[lower++] : undefined;
            const route = stockAlpha ? 0 : face?.blendSlot ?? 0;
            append(route, index, false);
            if (face?.backface) append(route | HD_BACKFACES_ROUTE, index, true);
        }
        if (faces.size === 1 && faces.has(0)) return undefined;

        const split = new Map<number, GeometrySpan>();
        for (const [route, group] of faces) {
            const span = { offset: group.contiguous ? group.first * 4 : this.indexByteOffset(), elements: group.indices.length };
            if (!group.contiguous) for (const index of group.indices) this.indices.push(index);
            split.set(route, span);
        }
        return split;
    }

    /** Share the flagged index spans between the two render passes, leaving the pick commands intact. */
    splitHdSceneryDrawCommands(): void {
        if (this.hdRoutedFaces.length === 0) return;
        const spans = new Map<string, Map<number, GeometrySpan> | undefined>();
        const splitCommands = (commands: DrawCommand[], stockAlpha: boolean, promoted?: DrawCommand[]) => {
            const result: DrawCommand[] = [];
            for (const command of commands) {
                const key = `${command.offset}:${command.elements}:${stockAlpha}`;
                if (!spans.has(key)) spans.set(key, this.splitHdScenerySpan(command.offset, command.elements, stockAlpha));
                const split = spans.get(key);
                if (!split) {
                    result.push(command);
                    continue;
                }
                for (const [route, span] of split) {
                    const subset = hdRouteCommand(command, route, span);
                    result.push(subset);
                    if (subset.hdBlendSlot) promoted?.push(subset);
                }
            }
            return result;
        };
        this.drawCommandsAlpha = splitCommands(this.drawCommandsAlpha, true);
        this.drawCommandsLodAlpha = splitCommands(this.drawCommandsLodAlpha, true);
        this.drawCommands = splitCommands(this.drawCommands, false, this.drawCommandsAlpha);
        this.drawCommandsLod = splitCommands(this.drawCommandsLod, false, this.drawCommandsLodAlpha);
    }

    addModelAnimFrame(
        model: Model,
        transparent: boolean,
        actorNormals?: Uint16Array | ActorNormalData,
        doubleSided: boolean = false,
        modelId: number = -1,
        kind: HdModelKind = "loc",
        hdGroundColor?: HdGroundObjectColor,
        faceProfile?: number,
    ): AnimationDrawRange {
        // Optimized: filter transparency in single pass instead of getModelFaces() + filter()
        const faces = getModelFacesFiltered(model, this.textureLoader, transparent, this.faceScratch, kind === "loc" && modelId >= 0);

        const offset = this.indexByteOffset();
        this.addModel(model, faces, undefined, true, actorNormals, doubleSided, modelId, kind, hdGroundColor, faceProfile);
        const elements = (this.indexByteOffset() - offset) / 4;

        const range: AnimationDrawRange = newDrawRange(offset, elements, 1);
        const split = !this.smoothActor ? this.splitHdScenerySpan(offset, elements, transparent) : undefined;
        if (split) {
            const base = split.get(0);
            const byRoute: Record<number, DrawRange> = {};
            for (const [route, span] of split) {
                if (route) byRoute[route] = newDrawRange(span.offset, span.elements);
            }
            range.hdParts = { base: base ? newDrawRange(base.offset, base.elements) : NULL_DRAW_RANGE, byRoute };
        }
        return range;
    }

    addLocAnimatedGroups(groups: Iterable<LocAnimatedGroup>): LocAnimatedData[] {
        const locsAnimated: LocAnimatedData[] = [];

        for (const group of groups) {
            for (const loc of group.locs) {
                locsAnimated.push(this.addLocAnimated(group, loc));
            }
        }

        return locsAnimated;
    }

    addLocAnimated(group: LocAnimatedGroup, loc: SceneLocEntity): LocAnimatedData {
        const anim = group.anim;

        let cachedBounds = this.animationBounds.get(anim);
        if (cachedBounds === undefined) {
            const bounds = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
            let complete = true;
            for (const frames of [anim.frames, anim.framesAlpha]) for (const frame of frames ?? []) {
                if (!frame || (frame[1] > 0 && !this.geometryBounds(frame[0], frame[1], bounds))) complete = false;
            }
            cachedBounds = complete && bounds.every(Number.isFinite) ? bounds : null;
            this.animationBounds.set(anim, cachedBounds);
        }
        const bounds = cachedBounds ?? undefined;
        const flags = loc.weatherCanopy ? weatherLocWindFlags(loc.interactId, true)
            : this.hdMaterials ? hdWindFlags(loc.interactId) : 0;
        const wind = flags && bounds ? { flags, modelHeight: Math.max(1, Math.abs(bounds[1]), Math.abs(bounds[4])) } : undefined;

        const visibleCommands = (opaque: DrawCommand[], alpha: DrawCommand[]) => {
            const indices = [opaque.length, alpha.length] as const;
            const placeholder = { offset: 0, elements: 0, instances: [loc], bounds, wind };
            opaque.push(placeholder);
            if (anim.framesAlpha || anim.hdRoutes?.alpha.length) alpha.push({ ...placeholder });
            for (const route of anim.hdRoutes?.opaque ?? []) opaque.push(hdRouteCommand(placeholder, route));
            for (const route of anim.hdRoutes?.alpha ?? []) alpha.push(hdRouteCommand(placeholder, route));
            return indices;
        };
        const [drawRangeIndex, drawRangeAlphaIndex] = visibleCommands(this.drawCommands, this.drawCommandsAlpha);
        const [drawRangeLodIndex, drawRangeLodAlphaIndex] = loc.lowDetail ? [-1, -1]
            : visibleCommands(this.drawCommandsLod, this.drawCommandsLodAlpha);

        // Interact (non merged)
        const drawRangeInteractIndex = this.drawCommandsInteract.length;
        this.drawCommandsInteract.push({
            offset: 0,
            elements: 0,
            instances: [loc], bounds,
        });
        const drawRangeInteractAlphaIndex = this.drawCommandsInteractAlpha.length;
        if (anim.framesAlpha) {
            this.drawCommandsInteractAlpha.push({
                offset: 0,
                elements: 0,
                instances: [loc], bounds,
            });
        }

        // Interact Lod (non merged)
        let drawRangeInteractLodIndex = -1;
        let drawRangeInteractLodAlphaIndex = -1;
        if (!loc.lowDetail) {
            drawRangeInteractLodIndex = this.drawCommandsInteractLod.length;
            this.drawCommandsInteractLod.push({
                offset: 0,
                elements: 0,
                instances: [loc], bounds,
            });
            if (anim.framesAlpha) {
                drawRangeInteractLodAlphaIndex = this.drawCommandsInteractLodAlpha.length;
                this.drawCommandsInteractLodAlpha.push({
                    offset: 0,
                    elements: 0,
                    instances: [loc], bounds,
                });
            }
        }
        return {
            drawRangeIndex,
            drawRangeAlphaIndex,

            drawRangeLodIndex,
            drawRangeLodAlphaIndex,

            drawRangeInteractIndex,
            drawRangeInteractAlphaIndex,

            drawRangeInteractLodIndex,
            drawRangeInteractLodAlphaIndex,

            anim,
            seqId: loc.entity.seqId,
            randomStart: loc.entity.seqRandomStart,
            preparedOrigin: loc.preparedOrigin,

            // Position and ID for ambient sounds
            locId: loc.interactId,
            x: loc.sceneX,
            y: loc.sceneZ,
            level: loc.level,
            rotation: loc.entity.rotation,
        };
    }

    addModelGroup(group: ModelMergeGroup): void {
        const groupOffset = this.indexByteOffset();

        for (const sceneModel of group.models) {
            const model = sceneModel.model;

            // Optimized: filter transparency in single pass instead of getModelFaces() + filter()
            const faces = getModelFacesFiltered(model, this.textureLoader, group.transparent, this.faceScratch, true);

            const vertexOffset = this.modelOffset;
            vertexOffset[0] = sceneModel.sceneX;
            vertexOffset[1] = sceneModel.heightOffset !== 0 ? -sceneModel.heightOffset : sceneModel.sceneHeight;
            vertexOffset[2] = sceneModel.sceneZ;
            const offset = this.indexByteOffset();
            this.addModel(model, faces, vertexOffset, true, undefined, sceneModel.doubleSided,
                sceneModel.interactType === InteractType.LOC ? sceneModel.interactId : -1, "loc", sceneModel.hdGroundColor,
                sceneModel.hdFaceProfile);
            const elements = (this.indexByteOffset() - offset) / 4;

            const drawCommand: DrawCommand = {
                offset: offset,
                elements: elements,
                hdLocVisibility: group.hdLocVisibility,
                chunk: [Math.floor(sceneModel.sceneX / 1024) * 8, Math.floor(sceneModel.sceneZ / 1024) * 8],
                roofTile: this.roofCutawayGeometry && group.planeCullLevel > 0 ? modelRoofTile(sceneModel) : undefined,
                instances: [
                    {
                        sceneX: 0,
                        sceneZ: 0,
                        heightOffset: 0,
                        level: group.level,
                        planeCullLevel: group.planeCullLevel,
                        contourGround: ContourGroundType.NONE,
                        priority: group.priority,
                        interactType: sceneModel.interactType,
                        interactId: sceneModel.interactId,
                        hdGroundColor: sceneModel.hdGroundColor,
                    },
                ],
            };
            if (group.transparent) {
                this.drawCommandsInteractAlpha.push(drawCommand);
                if (!group.lowDetail) {
                    this.drawCommandsInteractLodAlpha.push(drawCommand);
                }
            } else {
                this.drawCommandsInteract.push(drawCommand);
                if (!group.lowDetail) {
                    this.drawCommandsInteractLod.push(drawCommand);
                }
            }
        }

        const groupElements = (this.indexByteOffset() - groupOffset) / 4;

        if (groupElements > 0) {
            const drawCommand: DrawCommand = {
                offset: groupOffset,
                elements: groupElements,
                hdVoidDense: group.hdVoidDense,
                hdLocVisibility: group.hdLocVisibility,
                wind: group.wind,
                chunk: [Math.floor(group.models[0].sceneX / 1024) * 8, Math.floor(group.models[0].sceneZ / 1024) * 8],
                roofTile: this.roofCutawayGeometry && group.planeCullLevel > 0 ? modelRoofTile(group.models[0]) : undefined,
                instances: [
                    {
                        sceneX: 0,
                        sceneZ: 0,
                        heightOffset: 0,
                        level: group.level,
                        planeCullLevel: group.planeCullLevel,
                        contourGround: ContourGroundType.NONE,
                        priority: group.priority,
                        interactType: InteractType.NONE,
                        interactId: NO_INTERACT_ID,
                        hdGroundColor: group.models[0].hdGroundColor,
                    },
                ],
            };

            if (group.transparent) {
                this.drawCommandsAlpha.push(drawCommand);
                if (!group.lowDetail) {
                    this.drawCommandsLodAlpha.push(drawCommand);
                }
            } else {
                this.drawCommands.push(drawCommand);
                if (!group.lowDetail) {
                    this.drawCommandsLod.push(drawCommand);
                }
            }
        }
    }

    addModel(
        model: Model,
        faces: ModelFace[],
        offset?: vec3,
        reuseVertices: boolean = true,
        actorNormals?: Uint16Array | ActorNormalData,
        doubleSided: boolean = false,
        modelId: number = -1,
        kind: HdModelKind = "loc",
        hdGroundColor?: HdGroundObjectColor,
        faceProfile = this.hdMaterials ? hdAuthoredFaceProfileIndex(kind, modelId) : -1,
    ): void {
        if (faces.length === 0) {
            return;
        }

        const verticesX = model.verticesX;
        let verticesY = model.verticesY;
        const verticesZ = model.verticesZ;
        const normalData: ActorNormalData | undefined = actorNormals instanceof Uint16Array ? { smooth: actorNormals } : actorNormals;
        const normals = this.smoothActor ? normalData?.smooth ?? buildActorNormals(model) : undefined;
        const nativeActorLayout = this.vertexBuf.stride === NATIVE_ACTOR_VERTEX_STRIDE;
        const characterMesh = !!normals && (kind === "npc" || kind === "loc");
        const voidNpc = this.hdMaterials && kind === "npc" ? hdVoidNpcProfile(modelId) : 0;
        const tzHaarProfile = this.hdMaterials && kind === "loc" && !this.smoothActor ? hdTzHaarProfileIndex(modelId) : -1;

        let sceneX = 0;
        let sceneZ = 0;
        let sceneHeight = 0;
        if (offset) {
            sceneX = offset[0];
            sceneHeight = offset[1];
            sceneZ = offset[2];
            if (model.contourVerticesY) {
                verticesY = model.contourVerticesY;
            }
        }

        const facesA = model.indices1;
        const facesB = model.indices2;
        const facesC = model.indices3;

        // const modelTexCoords = computeTextureCoords(model);
        const modelTexCoords = model.uvs;
        const materialProfile = this.hdMaterials ? hdAuthoredMaterialProfile(faceProfile) : undefined;
        const authoredSidedness = this.hdMaterials && !this.smoothActor && !doubleSided && hdFaceProfileCanBeDoubleSided(faceProfile);
        const authoredUvs = this.authoredUvs;

        if (model.faceTextures && !modelTexCoords) {
            throw new Error("Model has face textures but no texture coordinates");
        }

        for (const face of faces) {
            const index = face.index;
            const alpha = face.alpha;
            const priority = face.priority;
            const renderLayer = face.renderLayer;
            const textureId = face.textureId;
            const textureIndex = this.textureIdIndexMap.get(textureId) ?? -1;

            let hslA = model.faceColors1[index];
            let hslB = model.faceColors2[index];
            let hslC = model.faceColors3[index];
            const flatShadedFace = hslC === -1;

            if (flatShadedFace) {
                hslC = hslB = hslA;
            }

            // Apply color override (damage/poison/freeze tints)
            // Reference: player-animation.md lines 1158-1166
            if (model.overrideAmount !== 0) {
                hslA = this.applyColorOverride(hslA, model);
                hslB = this.applyColorOverride(hslB, model);
                hslC = this.applyColorOverride(hslC, model);
            }

            let u0: number = 0;
            let v0: number = 0;
            let u1: number = 0;
            let v1: number = 0;
            let u2: number = 0;
            let v2: number = 0;

            if (modelTexCoords && textureIndex >= 0) {
                const texCoordIdx = index * 6;
                u0 = modelTexCoords[texCoordIdx];
                v0 = modelTexCoords[texCoordIdx + 1];
                u1 = modelTexCoords[texCoordIdx + 2];
                v1 = modelTexCoords[texCoordIdx + 3];
                u2 = modelTexCoords[texCoordIdx + 4];
                v2 = modelTexCoords[texCoordIdx + 5];

                // emulate wrapS: PicoGL.CLAMP_TO_EDGE
                // u0 = clamp(u0, 0.00390625 * 3, 1 - 0.00390625 * 3);
                // u1 = clamp(u1, 0.00390625 * 3, 1 - 0.00390625 * 3);
                // u2 = clamp(u2, 0.00390625 * 3, 1 - 0.00390625 * 3);
            }

            // Untextured faces have no UV use in vanilla; V=-1 marks HD light-source faces.
            const emitter = this.hdMaterials && kind === "loc" && textureIndex === -1 && isHdLightSourceFace(modelId, model, index);
            if (emitter) v0 = v1 = v2 = -1;

            const fa = facesA[index];
            const fb = facesB[index];
            const fc = facesC[index];
            const sourceHsl = model.faceColors?.[index] ?? (model.faceColors1[index] & 0xffff);
            const sourceOpacity = 255 - ((model.faceAlphas?.[index] ?? 0) & 255);
            const material = materialProfile && selectHdMaterialFromProfile(
                materialProfile, textureIndex, textureId, sourceHsl, sourceOpacity, index, model.faceCount,
            );
            if (material) {
                fillHdFaceUvs(authoredUvs, material, model, index, model.hdUvOrientation);
                fitHdFaceUvsForPacking(authoredUvs);
                const stockTextures = hdAuthoredStockTextures(material.slot);
                if (stockTextures) for (const stock of stockTextures) {
                    if (this.textureIdIndexMap.has(stock)) this.usedTextureIds.add(stock);
                }
            }
            const materialSlot = material?.slot ?? 0;

            // Keep vanilla shaded colours in the original words. HD actors use
            // the unshaded colour in the fourth word, with live tint overrides.
            let baseHsl = model.faceColors?.[index] ?? (hslA & 0xffff);
            if (model.overrideAmount !== 0) baseHsl = this.applyColorOverride(baseHsl, model);
            baseHsl &= 0xffff;
            const faceFlags = this.hdMaterials && faceProfile >= 0
                ? hdFaceFlagsForProfile(faceProfile, model, index, model.faceColors1[index], sourceOpacity) & ~HD_FACE_DOUBLE_SIDED : 0;
            const voidColor = textureId === -1 && hdVoidUntexturedFace(voidNpc, model.faceColors1[index]);
            const faceNormals = !characterMesh ? normals
                : (faceFlags & HD_FACE_FLAT_NORMALS) !== 0 ? undefined
                : flatShadedFace ? normalData?.vanillaFlat : normals;
            const fallbackNormal = characterMesh ? ACTOR_FACE_NORMAL : 0;
            const normalA = faceNormals?.[fa] || fallbackNormal;
            const normalB = faceNormals?.[fb] || fallbackNormal;
            const normalC = faceNormals?.[fc] || fallbackNormal;
            const geometricNormal = normalA === ACTOR_FACE_NORMAL || normalB === ACTOR_FACE_NORMAL || normalC === ACTOR_FACE_NORMAL;
            const compactColor = this.hdMaterials && textureId === -1 &&
                (!this.smoothActor || geometricNormal || voidColor || (faceFlags & (HD_FACE_BAKED_SHADOW | HD_FACE_PRESERVE_SHADING)) !== 0);
            const matchGroundColor = compactColor && !!hdGroundColor && hdGroundFaceMatches(hdGroundColor, model.faceColors1[index], alpha);
            const correction = compactColor && (!this.smoothActor || geometricNormal)
                ? hdFaceShadeCorrection(normalData?.bakedModel ?? model, fa, fb, fc) : 0;
            const tzHaarVariant = tzHaarProfile >= 0 && compactColor && !matchGroundColor && !emitter && !faceFlags
                ? hdTzHaarFaceVariant(tzHaarProfile, model, index, hslA, hslB, hslC) : 0;
            const actorFlags = this.smoothActor ? packHdActorFaceFlags(faceFlags) : 0;
            // Textured actor faces do not use the lower HSL word, leaving room for their override.
            const actorMaterial = textureIndex >= 0 && textureId === HD_VOID_TEXTURE ? Number((voidNpc & 1) !== 0) : baseHsl;
            const nativeLight = !this.smoothActor && this.nativeWorldLighting ? model.nativeLighting : undefined;
            const depthPriority = model.faceDepthPriorities?.[index] ?? -1;
            const nativeActor = nativeActorLayout && (model.nativeLighting?.trackActorPose || depthPriority >= 0);
            // World word four keeps compact-cache provenance independently of baked normals.
            const vertexColor = baseHsl | (!this.smoothActor && depthPriority >= 0 ? 0x08000000 : 0);
            const colorWord = vertexColor | ((nativeLight?.ambient[index] ?? 0) << 16);
            const nativeNormalA = nativeActor ? model.getNativeNormal(index, 0) : nativeLight?.normals[index * 3] ?? 0;
            const nativeNormalB = nativeActor ? model.getNativeNormal(index, 1) : nativeLight?.normals[index * 3 + 1] ?? 0;
            const nativeNormalC = nativeActor ? model.getNativeNormal(index, 2) : nativeLight?.normals[index * 3 + 2] ?? 0;
            const nativeAmbient = nativeActor ? (model.nativeLighting?.ambient[index] ?? 0) | ACTOR_NATIVE_LIGHTING_VALID : 0;

            const vxa = sceneX + verticesX[fa];
            const vxb = sceneX + verticesX[fb];
            const vxc = sceneX + verticesX[fc];

            const vya = sceneHeight + verticesY[fa];
            const vyb = sceneHeight + verticesY[fb];
            const vyc = sceneHeight + verticesY[fc];

            const vza = sceneZ + verticesZ[fa];
            const vzb = sceneZ + verticesZ[fb];
            const vzc = sceneZ + verticesZ[fc];

            if (textureIndex !== -1) {
                this.usedTextureIds.add(textureId);
            }

            const index0 = this.vertexBuf.addVertex(
                vxa,
                vya,
                vza,
                hslA,
                alpha,
                u0,
                v0,
                textureIndex,
                reuseVertices,
                renderLayer ?? priority,
                renderLayer !== undefined,
                this.smoothActor ? (normalA << 16) | actorMaterial : colorWord,
                compactColor ? packFaceColor(hslA, geometricNormal, baseHsl, correction, emitter, faceFlags, tzHaarVariant) : undefined,
                actorFlags,
                matchGroundColor,
                voidColor,
                tzHaarVariant !== 0,
                materialSlot ? packHdAuthoredVertex(materialSlot, authoredUvs[0], authoredUvs[1]) : 0,
                nativeNormalA,
                this.smoothActor ? depthPriority : -1,
                nativeActor && nativeNormalA !== 0 ? nativeAmbient : 0,
            );
            const index1 = this.vertexBuf.addVertex(
                vxb,
                vyb,
                vzb,
                hslB,
                alpha,
                u1,
                v1,
                textureIndex,
                reuseVertices,
                renderLayer ?? priority,
                renderLayer !== undefined,
                this.smoothActor ? (normalB << 16) | actorMaterial : colorWord,
                compactColor ? packFaceColor(hslB, geometricNormal, baseHsl, correction, emitter, faceFlags, tzHaarVariant) : undefined,
                actorFlags,
                matchGroundColor,
                voidColor,
                tzHaarVariant !== 0,
                materialSlot ? packHdAuthoredVertex(materialSlot, authoredUvs[2], authoredUvs[3]) : 0,
                nativeNormalB,
                this.smoothActor ? depthPriority : -1,
                nativeActor && nativeNormalB !== 0 ? nativeAmbient : 0,
            );
            const index2 = this.vertexBuf.addVertex(
                vxc,
                vyc,
                vzc,
                hslC,
                alpha,
                u2,
                v2,
                textureIndex,
                reuseVertices,
                renderLayer ?? priority,
                renderLayer !== undefined,
                this.smoothActor ? (normalC << 16) | actorMaterial : colorWord,
                compactColor ? packFaceColor(hslC, geometricNormal, baseHsl, correction, emitter, faceFlags, tzHaarVariant) : undefined,
                actorFlags,
                matchGroundColor,
                voidColor,
                tzHaarVariant !== 0,
                materialSlot ? packHdAuthoredVertex(materialSlot, authoredUvs[4], authoredUvs[5]) : 0,
                nativeNormalC,
                this.smoothActor ? depthPriority : -1,
                nativeActor && nativeNormalC !== 0 ? nativeAmbient : 0,
            );

            if (this.hdMaterials && !this.smoothActor) {
                const index = this.indices.length;
                const blendSlot = materialSlot && hdAuthoredMaterialTransparent(materialSlot) ? materialSlot : 0;
                const twoSidedOverride = authoredSidedness &&
                    (hdFaceFlagsForProfile(faceProfile, model, face.index, sourceHsl, sourceOpacity) & HD_FACE_DOUBLE_SIDED) !== 0;
                const backface = !doubleSided && (twoSidedOverride || (materialSlot
                    ? hdAuthoredMaterialDoubleSided(materialSlot) : textureId >= 0 && hdStockTextureDoubleSided(textureId)));
                if (blendSlot || backface) this.hdRoutedFaces.push({ index, blendSlot, backface });
                if (doubleSided && blendSlot) this.hdRoutedFaces.push({ index: index + 3, blendSlot, backface: false });
            }
            this.indices.push3(index0, index1, index2);
            // Only roofs need an underside. Reuse their packed vertices/UVs;
            // global culling still keeps actors and other scenery single-sided.
            if (doubleSided) this.indices.push3(index2, index1, index0);
        }
    }
}

/** HD ground recipe of the tile's dominant face: overlay when it has one, else underlay. */
function tileGroundMaterial(tile: SceneTile | undefined): number {
    const tileModel = tile?.tileModel;
    if (!tileModel || tile.skipRender) {
        return 0;
    }
    let underlayMaterial = 0;
    for (const face of tileModel.faces) {
        const material = hdGroundFaceRecipe(tileModel, face.isOverlay);
        if (face.isOverlay) {
            if (material > 0) return material;
        } else if (material > 0) {
            underlayMaterial = material;
        }
    }
    return underlayMaterial;
}

/**
 * [level][x][y] HD ground recipe grid over the scene's full heightmap (border included).
 * Same coordinate space as heightMapTextureData so the shader can look up tile borders.
 */
function buildGroundMaterialGrid(scene: Scene): Uint8Array[][] {
    const grid: Uint8Array[][] = new Array(Scene.MAX_LEVELS);
    for (let level = 0; level < Scene.MAX_LEVELS; level++) {
        const columns: Uint8Array[] = new Array(scene.sizeX);
        for (let x = 0; x < scene.sizeX; x++) {
            const column = new Uint8Array(scene.sizeY);
            for (let y = 0; y < scene.sizeY; y++) {
                column[y] = tileGroundMaterial(scene.tiles[level]?.[x]?.[y]);
            }
            columns[x] = column;
        }
        grid[level] = columns;
    }
    return grid;
}

/** Average shaded colour of a tile's untextured faces (0xRRGGBB), or 0 when it has none. */
function tileGroundColor(tile: SceneTile | undefined): number {
    const tileModel = tile?.tileModel;
    if (!tileModel || tile.skipRender) return 0;
    let r = 0, g = 0, b = 0, count = 0;
    for (const face of tileModel.faces) {
        for (const vertex of face.vertices) {
            if (vertex.textureId !== -1 || vertex.hsl === INVALID_HSL_COLOR || vertex.hsl < 0) continue;
            const rgb = HSL_RGB_MAP[vertex.hsl & 0xffff];
            r += (rgb >> 16) & 0xff;
            g += (rgb >> 8) & 0xff;
            b += rgb & 0xff;
            count++;
        }
    }
    if (count === 0) return 0;
    // Never 0, which means "no colour".
    return ((Math.round(r / count) << 16) | (Math.round(g / count) << 8) | Math.round(b / count)) || 1;
}

/** [level][x][y] tile colour grid over the scene's full heightmap, like buildGroundMaterialGrid. */
function buildGroundColorGrid(scene: Scene): Uint32Array[][] {
    const grid: Uint32Array[][] = new Array(Scene.MAX_LEVELS);
    for (let level = 0; level < Scene.MAX_LEVELS; level++) {
        const columns: Uint32Array[] = new Array(scene.sizeX);
        for (let x = 0; x < scene.sizeX; x++) {
            const column = new Uint32Array(scene.sizeY);
            for (let y = 0; y < scene.sizeY; y++) column[y] = tileGroundColor(scene.tiles[level]?.[x]?.[y]);
            columns[x] = column;
        }
        grid[level] = columns;
    }
    return grid;
}

export type ModelFace = {
    index: number;
    alpha: number;
    priority: number;
    renderLayer?: number;
    textureId: number;
};

/**
 * ModelFace objects reused from one model to the next. addModel keeps none of the faces it is
 * given, and a list of fresh objects per packed model was a large share of a square's garbage.
 */
export class ModelFaceScratch {
    private readonly pool: ModelFace[] = [];
    readonly list: ModelFace[] = [];

    face(n: number): ModelFace {
        return this.pool[n] ??= { index: 0, alpha: 0, priority: 0, renderLayer: undefined, textureId: -1 };
    }
}

function isFaceBlended(textureLoader: TextureLoader, alpha: number, textureId: number, world: boolean): boolean {
    if (alpha < 0xff) return true;
    return textureId !== -1 && textureLoader.isTransparent(textureId) &&
        !(world && textureLoader.isAlphaMasked?.(textureId));
}

export function isModelFaceTransparent(textureLoader: TextureLoader, face: ModelFace, world = false): boolean {
    return isFaceBlended(textureLoader, face.alpha, face.textureId, world);
}

/** A compact HD face colour (a module function: a closure per face was a large share of build garbage). */
function packFaceColor(hsl: number, geometricNormal: boolean, baseHsl: number, correction: number, emitter: boolean,
    faceFlags: number, tzHaarVariant: number): number {
    const color = packHdModelColor(hsl, geometricNormal ? hsl : baseHsl, correction, emitter, faceFlags);
    return tzHaarVariant ? packHdTzHaarColor(color, tzHaarVariant) : color;
}

function faceTransparencyToAlpha(transparency: number): number {
    const value = transparency === -1 ? 253 : transparency & 0xff;
    return clamp(256 - value, 0, 0xff);
}

/**
 * How many faces getModelFaces gives, split as isModelFaceTransparent splits them: [opaque,
 * transparent], in a scratch array valid until the next call. Counting makes no face objects.
 */
export function countModelFaces(model: Model, textureLoader: TextureLoader): Int32Array {
    const counts = FACE_COUNTS;
    counts[0] = counts[1] = 0;
    const faceTransparencies = model.faceAlphas;
    for (let index = 0; index < model.faceCount; index++) {
        if (model.faceColors3[index] === -2) continue;
        const textureId = model.faceTextures ? model.faceTextures[index] : -1;
        const alpha = faceTransparencies ? faceTransparencyToAlpha(faceTransparencies[index]) : 0xff;
        if (alpha === 0) continue;
        const transparent = isFaceBlended(textureLoader, alpha, textureId, true);
        counts[transparent ? 1 : 0]++;
    }
    return counts;
}
const FACE_COUNTS = new Int32Array(2);

export function getModelFaces(model: Model): ModelFace[] {
    const faces: ModelFace[] = [];

    const faceTransparencies = model.faceAlphas;

    const priorities = model.faceRenderPriorities;
    const renderLayers = model.faceRenderLayers;

    for (let index = 0; index < model.faceCount; index++) {
        let hslC = model.faceColors3[index];

        if (hslC === -2) {
            continue;
        }

        let textureId = -1;
        if (model.faceTextures) {
            textureId = model.faceTextures[index];
        }

        let alpha = 0xff;
        if (faceTransparencies) {
            alpha = faceTransparencyToAlpha(faceTransparencies[index]);
        }

        // Skip fully transparent faces
        if (alpha === 0) {
            continue;
        }

        let priority = 0;
        if (priorities) {
            priority = priorities[index];
        }

        faces.push({
            index,
            alpha,
            priority,
            renderLayer: renderLayers?.[index],
            textureId,
        });
    }

    return faces;
}

/**
 * Optimized version that filters faces by transparency in a single pass.
 * Avoids double allocation: getModelFaces() + filter()
 */
export function getModelFacesFiltered(
    model: Model,
    textureLoader: TextureLoader,
    transparent: boolean,
    scratch?: ModelFaceScratch,
    world = false,
): ModelFace[] {
    // With scratch, the faces are its reused objects, valid until its next use.
    const faces: ModelFace[] = scratch ? scratch.list : [];
    let count = 0;

    const faceTransparencies = model.faceAlphas;
    const priorities = model.faceRenderPriorities;
    const renderLayers = model.faceRenderLayers;

    for (let index = 0; index < model.faceCount; index++) {
        let hslC = model.faceColors3[index];

        if (hslC === -2) {
            continue;
        }

        let textureId = -1;
        if (model.faceTextures) {
            textureId = model.faceTextures[index];
        }

        let alpha = 0xff;
        if (faceTransparencies) {
            alpha = faceTransparencyToAlpha(faceTransparencies[index]);
        }

        // Skip fully transparent faces
        if (alpha === 0) {
            continue;
        }

        // Check transparency and filter in one pass
        const isTransparent = isFaceBlended(textureLoader, alpha, textureId, world);
        if (isTransparent !== transparent) {
            continue;
        }

        let priority = 0;
        if (priorities) {
            priority = priorities[index];
        }

        if (scratch) {
            const face = scratch.face(count);
            face.index = index;
            face.alpha = alpha;
            face.priority = priority;
            face.renderLayer = renderLayers?.[index];
            face.textureId = textureId;
            faces[count] = face;
        } else {
            faces.push({
                index,
                alpha,
                priority,
                renderLayer: renderLayers?.[index],
                textureId,
            });
        }
        count++;
    }
    faces.length = count;

    // Translucent faces write depth, so their buffer order is their draw order. The OSRS
    // client paints a model's faces lowest priority first: the Aberrant spectre's body
    // (priority 0) comes before its glow shell and eyes (priority 1), which come first in
    // the model and would otherwise hide the body behind the shell.
    if (transparent && faces.some((face) => (face.renderLayer ?? face.priority) !== (faces[0].renderLayer ?? faces[0].priority))) {
        faces.sort((a, b) => (a.renderLayer ?? a.priority) - (b.renderLayer ?? b.priority));
    }

    return faces;
}

export function createModelInfoTextureData(drawCommands: DrawCommand[], hdMaterials = true): Uint16Array {
    const instances: ModelInfo[] = [];
    for (const cmd of drawCommands) {
        instances.push(...cmd.instances);
    }
    const instanceCount = instances.length;

    const dataLength = Math.ceil((drawCommands.length * 4 + instanceCount) / 16) * 16;
    const textureData = new Uint16Array(Math.max(dataLength, 16) * 4);
    let dataOffset = 0;
    drawCommands.forEach((cmd, index) => {
        textureData[index * 4] = drawCommands.length + dataOffset;
        // Wind uses spare draw-header bits in both compact vertex layouts.
        if (cmd.wind) {
            textureData[index * 4 + 1] = cmd.wind.flags;
            textureData[index * 4 + 2] = clamp(Math.round(cmd.wind.modelHeight), 1, 65535);
        }

        dataOffset += cmd.instances.length;
        if (!hdMaterials) return;

        const ground = cmd.instances[0]?.hdGroundColor;
        if (ground !== undefined) {
            textureData[index * 4 + 1] |= ground.winterOnly ? 0xc000 : 0x8000;
            textureData[index * 4 + 3] = ground.hsl;
        }
        const first = cmd.instances[0];
        textureData[index * 4 + 1] |= cmd.hdLocVisibility ??
            (first?.interactType === InteractType.LOC ? hdLocVisibilityFlags(first.interactId, first.hdFaceProfile) : 0);
        if (cmd.hdVoidDense || (first?.interactType === InteractType.LOC && hdVoidDenseLoc(first.interactId))) {
            textureData[index * 4 + 1] |= HD_VOID_LOC_FLAG;
        }
    });

    instances.forEach((data, index) => {
        let offset = drawCommands.length * 4 + index * 4;

        const contourGround = data.contourGround;

        const height = data.heightOffset;
        const planeCullLevel = data.planeCullLevel ?? data.level;
        const interactId = data.interactId < 0 ? NO_INTERACT_ID : data.interactId;

        textureData[offset++] = data.sceneX | (data.level << 14);
        textureData[offset++] = data.sceneZ | (contourGround << 14);
        textureData[offset++] =
            (data.priority & 0x7) |
            (((interactId >>> 16) & 1) << 3) |
            (data.interactType << 4) |
            (planeCullLevel << 6) |
            (Math.round(height / 8) << 8);
        textureData[offset++] = interactId;
    });

    return textureData;
}
