import {
    HEIGHT_MAP_LAYERS,
    TILE_SURFACE_NONE,
    TILE_SURFACE_PLAIN,
    TILE_SURFACE_SHAPED,
    TILE_SURFACE_WATER,
} from "../../game/scene/TileSurface";
import { resolveInstanceSourceTile } from "../../common/instance/InstanceTypes";
import { applyLocRenderYaw } from "../loc/LocRenderYaw";
import { isWeatherCanopyTree, WEATHER_MERGED_CANOPY, weatherLocWindFlags } from "../../game/plugins/realweather/WeatherCanopy";
import { BuildSteps } from "../../common/utils/BuildSteps";
import { customMapElement } from "../../custom/sprites/CustomMapElement";
import { nextSequenceFrame } from "../../rs/model/seq/FrameInterpolation";
import { ConfigType } from "../../rs/cache/ConfigType";
import { IndexType } from "../../rs/cache/IndexType";
import { BasTypeLoader } from "../../rs/config/bastype/BasTypeLoader";
import { ContourGroundInfo, LocModelLoader } from "../../rs/config/loctype/LocModelLoader";
import { LocModelType } from "../../rs/config/loctype/LocModelType";
import { LocType } from "../../rs/config/loctype/LocType";
import { LocTypeLoader } from "../../rs/config/loctype/LocTypeLoader";
import { ArchiveMapElementTypeLoader } from "../../rs/config/meltype/MapElementTypeLoader";
import { NpcModelLoader } from "../../rs/config/npctype/NpcModelLoader";
import { NpcType } from "../../rs/config/npctype/NpcType";
import { ObjModelLoader } from "../../rs/config/objtype/ObjModelLoader";
import type { SeqType } from "../../rs/config/seqtype/SeqType";
import { SeqTypeLoader } from "../../rs/config/seqtype/SeqTypeLoader";
import { VarManager } from "../../rs/config/vartype/VarManager";
import { getMapIndexFromTile, getMapSquareId } from "../../rs/map/MapFileIndex";
import { Model } from "../../rs/model/Model";
import { Scene } from "../../rs/scene/Scene";
import { collectObjSurfaceHeights, locItemSurfaceHeight } from "../../rs/scene/ObjSurfaceHeights";
import { LocLoadType } from "../../rs/scene/SceneBuilder";
import { preparedLocSequence } from "../../rs/scene/LocPacketAnimation";
import { SceneTile } from "../../rs/scene/SceneTile";
import type { SceneTileModel } from "../../rs/scene/SceneTileModel";
import { getIdFromTag } from "../../rs/scene/entity/EntityTag";
import { LocEntity } from "../../rs/scene/entity/LocEntity";
import { TextureLoader } from "../../rs/texture/TextureLoader";
import { INVALID_HSL_COLOR, hslToRgb } from "../../rs/util/ColorUtil";
import { getBridgeLinkedBelow, isBridgeSurfaceTile } from "../../game/scene/BridgeTiles";
import { hasHdGroundObjectColor, hdGroundObjectColor, type HdGroundObjectColor } from "../../game/plugins/hd/HdGroundObjectColors";
import { hdWindFlags } from "../../game/plugins/hd/HdWindProfiles";
import { createHdLocFaceProfileResolver, hdAuthoredFaceProfileIndex, hdAuthoredMaterialProfile, hdLocVisibilityFlags } from "../../game/plugins/hd/HdFaceOverrides";
import { hdVoidDenseLoc } from "../../game/plugins/hd/HdVoidMaterial";
import { hdTzHaarProfileIndex } from "../../game/plugins/hd/HdTzHaarReskin";
import { loadMinimapBlob, type MinimapData } from "../../game/worker/MinimapData";
import { RenderDataLoader, RenderDataResult } from "../../game/worker/RenderDataLoader";
import { WorkerState } from "../../game/worker/RenderDataWorker";
import { AnimationDrawRange, AnimationFrames } from "../AnimationFrames";
import { DrawRange, NULL_DRAW_RANGE, hdBlendSlotForRoute, newDrawRange } from "../DrawRange";
import { InteractType } from "../InteractType";
import { ModelHashBuffer, getModelHash, getModelSignature } from "../buffer/ModelHashBuffer";
import { SceneChunkCache } from "./SceneChunkCache";
import { buildActorNormals } from "../buffer/ActorNormals";
import { HD_OBJECT_LIGHTS_BY_ID } from "../../game/plugins/hd/hdObjectLightData";
import { EXCLUDED_SEQUENCES } from "../../game/plugins/animationsmoothing/exclusions";
import {
    ContourGroundType,
    DrawCommand,
    ModelFace,
    ModelMergeGroup,
    SceneBuffer,
    SceneChunk,
    SceneFragment,
    SceneModel,
    countModelFaces,
    getModelFaces,
    modelRoofTile,
    isModelFaceTransparent,
} from "../buffer/SceneBuffer";
import { canFitFloorDecoration, fitFloorDecoration } from "../loc/FloorDecorationFit";
import { LocAnimatedGroup } from "../loc/LocAnimatedGroup";
import { sceneryDisplayModels } from "../loc/SceneryDisplayItems";
import { SceneLocEntity } from "../loc/SceneLocEntity";
import { type SceneryVisibility, type SquareSceneryVariants, type VariantItemSurface, variantLocKey } from "../loc/SceneryVariants";
import type { SceneLoc } from "../../rs/scene/SceneLoc";
import { getSceneLocs, isDoorLoc, isDoorLocType, isLowDetail, isRoofLocModelType } from "../loc/SceneLocs";
import { createNpcDatas } from "../npc/NpcData";
import {
    type NpcInstance,
    type NpcRenderBundle,
    type NpcRenderTemplate,
    npcOwnerMapId,
} from "../npc/NpcRenderTemplate";
import { isKnownWaterTextureId } from "../water/WaterTextureIds";
import {
    buildWeatherObjectTops,
    findWeatherBasinFaces,
    isWeatherLocWaterTexture,
    type WeatherTopModel,
} from "./WeatherObjectTopData";
import { NpcGeometryData } from "./NpcGeometryData";
import { type LocGeometryData, type MinimapIcon, SdMapData } from "./SdMapData";
import { SdMapLoaderInput } from "./SdMapLoaderInput";
import { hdTerrainGapFilter } from "../../game/plugins/hd/HdSceneArea";
import { getForcedGroundTerrainTile, simplifyFarModel } from "./FarScene";
import { compactFarMap, mapTransferables } from "./FarMapData";

/** Heights per level, then each tile's surface kind per level (game/scene/TileSurface.ts). */
export function loadHeightMapTextureData(scene: Scene): Int16Array {
    const layerSize = scene.sizeX * scene.sizeY;
    const heightMapTextureData = new Int16Array(HEIGHT_MAP_LAYERS * layerSize);
    for (let level = 0; level < scene.levels; level++) {
        let surfaceIndex = (Scene.MAX_LEVELS + level) * layerSize;
        for (let y = 0; y < scene.sizeY; y++) {
            for (let x = 0; x < scene.sizeX; x++) {
                const tile = scene.tiles[level]?.[x]?.[y];
                const tileModel = tile?.tileModel;
                // Shapes 0 to 2 are the whole tile as two triangles. A tile whose ground is
                // hidden (the invisible overlay under a rooftop tightrope) draws no faces and
                // keeps the smooth blend.
                const kind = !tileModel || tileModel.faces.length === 0
                    ? TILE_SURFACE_NONE
                    : tileModel.shape <= 2 ? TILE_SURFACE_PLAIN : TILE_SURFACE_SHAPED;
                heightMapTextureData[surfaceIndex++] = kind | (isSubmergingWaterTile(tile) ? TILE_SURFACE_WATER : 0);
            }
        }
    }

    let dataIndex = 0;
    for (let level = 0; level < scene.levels; level++) {
        for (let y = 0; y < scene.sizeY; y++) {
            for (let x = 0; x < scene.sizeX; x++) {
                heightMapTextureData[dataIndex++] =
                    (-scene.tileHeights[level][x][y] / Scene.UNITS_TILE_HEIGHT_BASIS) | 0;
            }
        }
    }

    return heightMapTextureData;
}

function isWaterSceneTile(tile: SceneTile | undefined): boolean {
    const tileModel = tile?.tileModel;
    if (!tileModel || tile.skipRender) {
        return false;
    }
    if (isKnownWaterTextureId(tileModel.textureId)) {
        return true;
    }
    for (const face of tileModel.faces) {
        for (const vertex of face.vertices) {
            if (isKnownWaterTextureId(vertex.textureId)) {
                return true;
            }
        }
    }
    return false;
}

/** Ice (overlay 195) is a water texture for the water mask, but a solid floor. */
const ICE_TEXTURE_ID = 91;

function isLiquidWaterTexture(textureId: number): boolean {
    return textureId !== ICE_TEXTURE_ID && isKnownWaterTextureId(textureId);
}

/**
 * Whether a tile is water through and through, so an actor's parts under it are under water
 * (TileSurface.ts TILE_SURFACE_WATER). Stricter than the water mask (isWaterSceneTile): every
 * face of the tile is liquid water, so a shore tile cut half into land and ice don't count.
 */
export function isSubmergingWaterTile(tile: SceneTile | undefined): boolean {
    const tileModel = tile?.tileModel;
    if (!tileModel || tile.skipRender || tileModel.faces.length === 0) {
        return false;
    }
    for (const face of tileModel.faces) {
        for (const vertex of face.vertices) {
            if (!isLiquidWaterTexture(vertex.textureId)) {
                return false;
            }
        }
    }
    return true;
}

// Average of the tile's lit underlay corner colours; -1 when unavailable.
function averageUnderlayRgb(tile: SceneTile | undefined): number {
    const tileModel = tile?.tileModel;
    if (!tileModel) {
        return -1;
    }
    let r = 0;
    let g = 0;
    let b = 0;
    let count = 0;
    const cornerHsls = [
        tileModel.underlayHslSw,
        tileModel.underlayHslSe,
        tileModel.underlayHslNe,
        tileModel.underlayHslNw,
    ];
    for (const hsl of cornerHsls) {
        if (hsl < 0 || hsl === INVALID_HSL_COLOR) {
            continue;
        }
        const rgb = hslToRgb(hsl);
        r += (rgb >> 16) & 0xff;
        g += (rgb >> 8) & 0xff;
        b += rgb & 0xff;
        count++;
    }
    if (count === 0) {
        return -1;
    }
    return (Math.round(r / count) << 16) | (Math.round(g / count) << 8) | Math.round(b / count);
}

function loadWaterMaskTextureData(scene: Scene): Uint8Array {
    const width = scene.sizeX | 0;
    const height = scene.sizeY | 0;
    const layerSize = width * height;
    const water = new Uint8Array(Scene.MAX_LEVELS * layerSize);
    const bedColors = new Int32Array(Scene.MAX_LEVELS * layerSize).fill(-1);
    const waterMaskTextureData = new Uint8Array(Scene.MAX_LEVELS * layerSize * 4);

    const maskIndex = (level: number, x: number, y: number): number =>
        (level * layerSize + y * width + x) | 0;

    const markWater = (level: number, x: number, y: number, tile: SceneTile | undefined): void => {
        if (level < 0 || level >= Scene.MAX_LEVELS || x < 0 || y < 0 || x >= width || y >= height) {
            return;
        }
        if (isWaterSceneTile(tile)) {
            const index = maskIndex(level, x, y);
            water[index] = 255;
            const rgb = averageUnderlayRgb(tile);
            if (rgb !== -1) {
                bedColors[index] = rgb;
            }
        }
    };

    for (let level = 0; level < scene.levels; level++) {
        for (let x = 0; x < width; x++) {
            for (let y = 0; y < height; y++) {
                const tile = scene.tiles[level][x][y];
                bedColors[maskIndex(level, x, y)] = averageUnderlayRgb(tile);
                markWater(level, x, y, tile);

                if (level === 0) {
                    for (let above = 1; above < scene.levels; above++) {
                        markWater(0, x, y, getForcedGroundTerrainTile(scene, above, x, y));
                    }
                    const linked = getBridgeLinkedBelow(tile);
                    markWater(0, x, y, linked);
                }
            }
        }
    }

    // Underwater depth grows with the 4-connected distance from the shore,
    // following 117HD's DEPTH_LEVEL_SLOPE (units scaled by 0.55, capped at
    // 12 levels). Stored as 7 bits so the water bit fits alongside it.
    const depthBytesByLevel = [14, 28, 43, 56, 64, 69, 75, 85, 99, 120, 124, 127];
    const maxDepthLevel = depthBytesByLevel.length;
    const depthLevels = new Uint8Array(Scene.MAX_LEVELS * layerSize);
    const queue = new Int32Array(layerSize);

    for (let level = 0; level < Scene.MAX_LEVELS; level++) {
        let queueLength = 0;
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                const index = maskIndex(level, x, y);
                if (water[index] === 0) {
                    continue;
                }
                const landLeft = x === 0 || water[maskIndex(level, x - 1, y)] === 0;
                const landRight = x === width - 1 || water[maskIndex(level, x + 1, y)] === 0;
                const landDown = y === 0 || water[maskIndex(level, x, y - 1)] === 0;
                const landUp = y === height - 1 || water[maskIndex(level, x, y + 1)] === 0;
                if (landLeft || landRight || landDown || landUp) {
                    depthLevels[index] = 1;
                    queue[queueLength++] = index;
                }
            }
        }

        for (let head = 0; head < queueLength; head++) {
            const index = queue[head];
            const depthLevel = depthLevels[index];
            if (depthLevel >= maxDepthLevel) {
                continue;
            }
            const tileIndex = index - level * layerSize;
            const x = tileIndex % width;
            const y = (tileIndex / width) | 0;
            const neighbors = [
                x > 0 ? index - 1 : -1,
                x < width - 1 ? index + 1 : -1,
                y > 0 ? index - width : -1,
                y < height - 1 ? index + width : -1,
            ];
            for (const neighbor of neighbors) {
                if (neighbor !== -1 && water[neighbor] !== 0 && depthLevels[neighbor] === 0) {
                    depthLevels[neighbor] = depthLevel + 1;
                    queue[queueLength++] = neighbor;
                }
            }
        }
    }

    // rgb = lit underlay colour of the tile (the seabed under water, the
    // beach next to it); a = water bit (0x80) plus the 7-bit depth.
    const fallbackBedColor = 0xc2b89c;
    for (let i = 0; i < water.length; i++) {
        const out = (i * 4) | 0;
        const bedColor = bedColors[i] === -1 ? fallbackBedColor : bedColors[i];
        waterMaskTextureData[out] = (bedColor >> 16) & 0xff;
        waterMaskTextureData[out + 1] = (bedColor >> 8) & 0xff;
        waterMaskTextureData[out + 2] = bedColor & 0xff;
        if (water[i] !== 0) {
            // Water never reached by the shore search (open sea) is max depth.
            const depthLevel = depthLevels[i] === 0 ? maxDepthLevel : depthLevels[i];
            waterMaskTextureData[out + 3] = 0x80 | depthBytesByLevel[depthLevel - 1];
        }
    }

    return waterMaskTextureData;
}

export function buildTerrainPickData(
    scene: Scene,
    borderSize: number,
    maxLevel: number,
    coreSize: number = Scene.MAP_SQUARE_SIZE,
    worldTileOffset: number = borderSize,
): {
    tileOffsets: Uint32Array;
    vertices: Float32Array;
    planes: Uint8Array;
} {
    const tileCount = coreSize * coreSize;
    const perTileVertices: number[][] = new Array(tileCount);
    const perTilePlanes: number[][] = new Array(tileCount);
    const vertexOffset = worldTileOffset * -128;

    // Each triangle stores two planes packed in one byte:
    //   bits 0-1: height plane — the heightmap level the geometry sits on
    //             (grid level +1 on bridge columns, where the column is shifted down).
    //   bits 2-3: draw plane — the level the tile is emitted under for rendering;
    //             picking accepts a triangle only while this plane is visible and
    //             not above the player's plane.
    const addTile = (
        tile: SceneTile | undefined,
        drawPlane: number,
        heightPlane: number = drawPlane,
        only?: SceneTileModel["faces"],
    ): void => {
        const tileModel = tile?.tileModel;
        if (!tileModel) return;

        const localX = ((tile.x | 0) - (worldTileOffset | 0)) | 0;
        const localY = ((tile.y | 0) - (worldTileOffset | 0)) | 0;
        if (localX < 0 || localY < 0 || localX >= coreSize || localY >= coreSize) return;

        const idx = localY * coreSize + localX;
        const verts = perTileVertices[idx] ?? (perTileVertices[idx] = []);
        const planes = perTilePlanes[idx] ?? (perTilePlanes[idx] = []);
        const maxPlane = scene.levels - 1;
        const packed =
            (Math.max(0, Math.min(maxPlane, heightPlane | 0)) & 0x3) |
            ((Math.max(0, Math.min(maxPlane, drawPlane | 0)) & 0x3) << 2);

        const addFaces = (faces: typeof tileModel.faces): void => {
            for (const face of faces) {
                const fv = face.vertices;
                for (let i = 0; i < 3; i++) {
                    const v = fv[i];
                    verts.push(
                        (v.x + vertexOffset) / 128.0,
                        v.y / 128.0,
                        (v.z + vertexOffset) / 128.0,
                    );
                }
                planes.push(packed & 0xff);
            }
        };
        if (only) {
            addFaces(only);
            return;
        }
        addFaces(tileModel.faces);
        // Invisible faces (transparent overlays such as bridge decks) are not
        // rendered but stay click-testable, like every face of a drawn tile.
        addFaces(tileModel.hiddenFaces);
    };

    const startX = borderSize;
    const startY = borderSize;
    const endX = borderSize + coreSize;
    const endY = borderSize + coreSize;

    for (let level = 0; level < scene.levels; level++) {
        for (let x = startX; x < endX; x++) {
            for (let y = startY; y < endY; y++) {
                const bridgeColumn = (scene.tileRenderFlags[1][x][y] & 0x2) !== 0;
                const heightPlane = bridgeColumn ? level + 1 : level;
                const forcedGround = getForcedGroundTerrainTile(scene, level, x, y);
                const forcedModel = forcedGround?.tileModel;
                if (forcedModel) {
                    // Only what is drawn: an invisible layer above the floor (the bear caves'
                    // 0xff00ff overlay on plane 1) must not catch the click meant for the floor.
                    addTile(forcedGround, 0, heightPlane, forcedModel.faces);
                    // Someone standing on an invisible upper floor still clicks it from its own plane.
                    if (heightPlane > 1) addTile(forcedGround, level, heightPlane, forcedModel.hiddenFaces);
                    continue;
                }

                const tile = scene.tiles[level][x]?.[y];
                if (!tile || tile.skipRender || !scene.isPlayerLevel(level, x, y, maxLevel)) {
                    continue;
                }

                if (level === 0 && isBridgeSurfaceTile(tile)) {
                    addTile(tile, level, heightPlane);
                    const linked = getBridgeLinkedBelow(tile);
                    if (linked) addTile(linked, level, 0);
                    continue;
                }
                addTile(tile, level, heightPlane);
                if (level === 0) {
                    const linked = getBridgeLinkedBelow(tile);
                    if (linked) addTile(linked, level, 0);
                }
            }
        }
    }

    const tileOffsets = new Uint32Array(tileCount + 1);
    let totalTriangles = 0;
    for (let i = 0; i < tileCount; i++) {
        tileOffsets[i] = totalTriangles;
        totalTriangles += (perTilePlanes[i]?.length ?? 0) | 0;
    }
    tileOffsets[tileCount] = totalTriangles;

    const vertices = new Float32Array(totalTriangles * 9);
    const planes = new Uint8Array(totalTriangles);
    let vertexWrite = 0;
    let planeWrite = 0;
    for (let i = 0; i < tileCount; i++) {
        const verts = perTileVertices[i];
        if (verts && verts.length > 0) {
            vertices.set(verts, vertexWrite);
            vertexWrite += verts.length;
        }
        const tilePlanes = perTilePlanes[i];
        if (tilePlanes && tilePlanes.length > 0) {
            planes.set(tilePlanes, planeWrite);
            planeWrite += tilePlanes.length;
        }
    }

    return { tileOffsets, vertices, planes };
}

function transparentPng1x1(): Blob {
    // 1x1 transparent PNG
    const base64 =
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAoMBgYpRPiQAAAAASUVORK5CYII=";
    const binary = atob(base64);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type: "image/png" });
}

/**
 * Extract minimap icons from floor decorations in the scene.
 * Icons are objects (floor decorations) with a mapFunctionId set.
 * @param mapFunctionToSprite Function to resolve mapFunctionId -> sprite metadata
 */
function extractMinimapIcons(
    scene: Scene,
    locTypeLoader: LocTypeLoader,
    varManager: VarManager,
    borderSize: number,
    level: number,
    mapFunctionToSprite: (mapFunctionId: number) => MapElementMetadata | undefined,
): MinimapIcon[] {
    const icons: MinimapIcon[] = [];

    for (let tx = borderSize; tx < scene.sizeX - borderSize; tx++) {
        for (let ty = borderSize; ty < scene.sizeY - borderSize; ty++) {
            const tile = scene.tiles[level]?.[tx]?.[ty];
            if (!tile?.floorDecoration) continue;

            const tag = tile.floorDecoration.tag;
            if (tag === 0n) continue;

            const locId = getIdFromTag(tag);
            const locType = resolveMapIconLocType(locId, locTypeLoader, varManager);
            if (!locType) continue;

            if (locType.mapFunctionId !== -1) {
                const element = mapFunctionToSprite(locType.mapFunctionId);
                if (!element || element.spriteId === -1 || !element.minimapVisible) continue;

                // Convert from scene coords to local map square coords
                const localX = tx - borderSize;
                const localY = ty - borderSize;

                icons.push({
                    localX,
                    localY,
                    elementId: locType.mapFunctionId,
                    category: element.category,
                    spriteId: element.spriteId,
                    worldMapVisible: element.worldMapVisible,
                    name: element.name,
                    textColor: element.textColor,
                    textSize: element.textSize,
                    horizontalAlignment: element.horizontalAlignment,
                    verticalAlignment: element.verticalAlignment,
                });
            }
        }
    }

    return icons;
}

type MapElementMetadata = {
    spriteId: number;
    minimapVisible: boolean;
    worldMapVisible: boolean;
    category: number;
    name?: string;
    textColor: number;
    textSize: number;
    horizontalAlignment: number;
    verticalAlignment: number;
};

function resolveMapIconLocType(
    locId: number,
    locTypeLoader: LocTypeLoader,
    varManager: VarManager,
): LocType | undefined {
    const locType = locTypeLoader.load(locId | 0);
    if (!locType.transforms) return locType;
    return locType.transform(varManager, locTypeLoader);
}

function createMapIcon(
    locId: number,
    localX: number,
    localY: number,
    locTypeLoader: LocTypeLoader,
    varManager: VarManager,
    mapFunctionToElement: (mapFunctionId: number) => MapElementMetadata | undefined,
): MinimapIcon | undefined {
    const locType = resolveMapIconLocType(locId, locTypeLoader, varManager);
    if (!locType) return undefined;
    if ((locType.mapFunctionId | 0) === -1) return undefined;

    const element = mapFunctionToElement(locType.mapFunctionId | 0);
    if (!element || !element.worldMapVisible) return undefined;
    if ((element.spriteId | 0) === -1 && !element.name) return undefined;

    return {
        localX: localX | 0,
        localY: localY | 0,
        elementId: locType.mapFunctionId | 0,
        category: element.category | 0,
        spriteId: element.spriteId | 0,
        worldMapVisible: element.worldMapVisible,
        name: element.name,
        textColor: element.textColor | 0,
        textSize: element.textSize | 0,
        horizontalAlignment: element.horizontalAlignment | 0,
        verticalAlignment: element.verticalAlignment | 0,
    };
}

function extractWorldMapIcons(
    scene: Scene,
    locTypeLoader: LocTypeLoader,
    varManager: VarManager,
    borderSize: number,
    level: number,
    mapFunctionToElement: (mapFunctionId: number) => MapElementMetadata | undefined,
): MinimapIcon[] {
    const icons: MinimapIcon[] = [];
    const seen = new Set<string>();

    const pushIcon = (locId: number, localX: number, localY: number) => {
        const icon = createMapIcon(
            locId,
            localX,
            localY,
            locTypeLoader,
            varManager,
            mapFunctionToElement,
        );
        if (!icon) return false;
        const key = `${icon.elementId}:${icon.localX}:${icon.localY}`;
        if (seen.has(key)) return true;
        seen.add(key);
        icons.push(icon);
        return true;
    };

    for (let tx = borderSize; tx < scene.sizeX - borderSize; tx++) {
        for (let ty = borderSize; ty < scene.sizeY - borderSize; ty++) {
            const tile = scene.tiles[level]?.[tx]?.[ty];
            if (!tile) continue;

            const localX = tx - borderSize;
            const localY = ty - borderSize;

            if (tile.floorDecoration?.tag) {
                pushIcon(getIdFromTag(tile.floorDecoration.tag), localX, localY);
            }

            if (tile.wall?.tag) {
                pushIcon(getIdFromTag(tile.wall.tag), localX, localY);
            }

            if (tile.wallDecoration?.tag) {
                pushIcon(getIdFromTag(tile.wallDecoration.tag), localX, localY);
            }

            for (const loc of tile.locs) {
                if ((loc.startX | 0) !== tx || (loc.startY | 0) !== ty) continue;
                pushIcon(getIdFromTag(loc.tag), localX, localY);
            }
        }
    }

    return icons;
}

function createMapFunctionResolver(
    state: WorkerState,
): (id: number) => MapElementMetadata | undefined {
    try {
        const configIndex = state.cacheSystem.getIndex(IndexType.DAT2.configs);
        const cacheInfo = state.cache.info;
        if (
            cacheInfo.game === "oldschool" &&
            configIndex.archiveExists(ConfigType.OSRS.mapFunctions)
        ) {
            const mapElementArchive = configIndex.getArchive(ConfigType.OSRS.mapFunctions);
            const melLoader = new ArchiveMapElementTypeLoader(cacheInfo, mapElementArchive);
            const spriteCache = new Map<number, MapElementMetadata | undefined>();
            return (mapFuncId: number) => {
                const custom = customMapElement(mapFuncId);
                if (custom) return custom;
                if (!spriteCache.has(mapFuncId)) {
                    let sprite: MapElementMetadata | undefined = undefined;
                    try {
                        const mel = melLoader.load(mapFuncId);
                        sprite = {
                            spriteId: mel.spriteId,
                            minimapVisible: mel.minimapVisible,
                            worldMapVisible: mel.worldMapVisible,
                            category: mel.category,
                            name: mel.name,
                            textColor: mel.textColor,
                            textSize: mel.textSize,
                            horizontalAlignment: mel.horizontalAlignment,
                            verticalAlignment: mel.verticalAlignment,
                        };
                    } catch {
                        sprite = undefined;
                    }
                    spriteCache.set(mapFuncId, sprite);
                }
                return spriteCache.get(mapFuncId);
            };
        }
    } catch (e) {
        console.log("Failed to load MapElementTypeLoader for minimap icons", e);
    }
    return () => undefined;
}

function createModelGroups(
    modelGroupMap: Map<string, ModelMergeGroup>,
    sceneModels: SceneModel[],
    transparent: boolean,
    hdMaterials: boolean,
    roofCutawayGeometry: boolean,
    allowCanopy = false,
): void {
    for (const sceneModel of sceneModels) {
        const planeCullLevel = sceneModel.planeCullLevel ?? sceneModel.level;
        const key =
            Number(transparent) |
            ((sceneModel.lowDetail ? 1 : 0) << 1) |
            (sceneModel.level << 2) |
            (sceneModel.priority << 4) |
            (planeCullLevel << 7);

        const ground = hdMaterials ? sceneModel.hdGroundColor : undefined;
        const groundKey = ground ? ground.hsl | (Number(ground.winterOnly) << 16) : -1;
        const isLoc = hdMaterials && sceneModel.interactType === InteractType.LOC;
        const hdVoidDense = isLoc && hdVoidDenseLoc(sceneModel.interactId);
        const hdLocVisibility = isLoc ? hdLocVisibilityFlags(sceneModel.interactId, sceneModel.hdFaceProfile) : 0;
        let weatherCanopy: DrawCommand["wind"];
        if (allowCanopy && sceneModel.weatherCanopy) {
            sceneModel.model.calculateBoundsCylinder();
            // Group comparable crown heights so terrain-contoured trees can stay batched.
            weatherCanopy = {
                flags: WEATHER_MERGED_CANOPY | (hdMaterials ? hdWindFlags(sceneModel.interactId) : 0),
                modelHeight: Math.max(192, (Math.floor(sceneModel.model.height / 192) + 0.5) * 192),
            };
        }
        // The native draw filter needs one placement tile per upper-plane range.
        const tileKey = roofCutawayGeometry && planeCullLevel > 0 ? `:${modelRoofTile(sceneModel).join(":")}` : "";
        const chunkKey = `${key}:${Math.floor(sceneModel.sceneX / 1024)}:${Math.floor(sceneModel.sceneZ / 1024)}:${groundKey}:${Number(hdVoidDense)}:${hdLocVisibility}:${weatherCanopy?.flags ?? 0}:${weatherCanopy?.modelHeight ?? 0}${tileKey}`;
        const group = modelGroupMap.get(chunkKey);
        if (group) {
            group.models.push(sceneModel);
        } else {
            modelGroupMap.set(chunkKey, {
                transparent,
                lowDetail: sceneModel.lowDetail,
                level: sceneModel.level,
                priority: sceneModel.priority,
                planeCullLevel,
                models: [sceneModel],
                hdVoidDense,
                hdLocVisibility,
                wind: weatherCanopy,
            });
        }
    }
}

/**
 * Repeated scenery merges into the map square's shared geometry when its copies total fewer
 * faces than this; above it, the model is drawn instanced. Each instanced model is a draw of
 * its own, and where multi-draw is emulated (ANGLE on D3D11) every one costs a real draw call:
 * at 100 faces, Edgeville drew ~1,000 per frame. 3,000 merges ~9/10 of them for ~12 MB per
 * six map squares; big clusters (a forest of one tree) stay instanced.
 */
const MERGE_INSTANCED_FACES = 3000;

/** Instances share the native plane cutoff, and optionally the tile-local cutoff. */
function groupByLevelAndPlane(models: SceneModel[], splitRoofTiles = false): Map<string, SceneModel[]> {
    const groups = new Map<string, SceneModel[]>();
    for (const sm of models) {
        const planeCull = sm.planeCullLevel ?? sm.level;
        const tile = splitRoofTiles && planeCull > 0 ? `:${modelRoofTile(sm).join(":")}` : "";
        const key = `${sm.level}:${planeCull}${tile}`;
        const list = groups.get(key);
        if (list) list.push(sm);
        else groups.set(key, [sm]);
    }
    return groups;
}

/** Whether every level/plane group would draw one copy: then merging costs no duplication. */
function onlySingleCopyGroups(models: SceneModel[]): boolean {
    for (const group of groupByLevelAndPlane(models).values()) {
        if (group.length > 1) return false;
    }
    return true;
}

/** getModelFaces split by isModelFaceTransparent, each in model order. */
function splitModelFaces(model: Model, textureLoader: TextureLoader): { opaque: ModelFace[]; transparent: ModelFace[] } {
    const opaque: ModelFace[] = [];
    const transparent: ModelFace[] = [];
    for (const face of getModelFaces(model)) {
        if (isModelFaceTransparent(textureLoader, face)) transparent.push(face);
        else opaque.push(face);
    }
    return { opaque, transparent };
}

function addWindModels(sceneBuf: SceneBuffer, models: SceneModel[], opaque: ModelFace[], transparent: ModelFace[], flags: number): void {
    const first = models[0];
    first.model.calculateBoundsCylinder();
    const wind = { flags, modelHeight: Math.max(1, first.model.height, first.model.bottomY) };
    const groups = groupByLevelAndPlane(models, sceneBuf.roofCutawayGeometry);
    for (const alpha of [false, true]) {
        const faces = alpha ? transparent : opaque;
        if (!faces.length) continue;
        const offset = sceneBuf.indexByteOffset();
        sceneBuf.addModel(first.model, faces, undefined, true, undefined, first.doubleSided,
            first.interactId, "loc", first.hdGroundColor, first.hdFaceProfile);
        const elements = (sceneBuf.indexByteOffset() - offset) / 4;
        const lists = alpha
            ? [sceneBuf.drawCommandsAlpha, sceneBuf.drawCommandsInteractAlpha, sceneBuf.drawCommandsLodAlpha, sceneBuf.drawCommandsInteractLodAlpha]
            : [sceneBuf.drawCommands, sceneBuf.drawCommandsInteract, sceneBuf.drawCommandsLod, sceneBuf.drawCommandsInteractLod];
        for (const instances of groups.values()) {
            // An instance retains the model-local coordinates required for anchoring its roots.
            const command: DrawCommand = { offset, elements, instances, wind };
            lists[0].push(command);
            lists[1].push(command);
            const lod = instances.filter(model => !model.lowDetail);
            if (lod.length) {
                const lodCommand = { ...command, instances: lod };
                lists[2].push(lodCommand);
                lists[3].push(lodCommand);
            }
        }
    }
}

export function* addSceneModels(
    modelHashBuf: ModelHashBuffer,
    textureLoader: TextureLoader,
    sceneBuf: SceneBuffer,
    sceneModels: SceneModel[],
    minimizeDrawCalls: boolean,
    far: boolean = false,
    farOnly: boolean = false,
    weatherGround: boolean = false,
): Generator<void> {
    if (farOnly) {
        yield* appendFarSceneModels(modelHashBuf, textureLoader, sceneBuf, sceneModels);
        return;
    }
    const { hdMaterials, roofCutawayGeometry } = sceneBuf;
    const weatherCanopy = weatherGround && !far;
    const windFlags = (model: SceneModel): number => {
        if (far || model.forceMerge) return 0;
        if (weatherCanopy && minimizeDrawCalls && model.weatherCanopy) return 0;
        if (weatherCanopy && !minimizeDrawCalls) return weatherLocWindFlags(model.interactId, !!model.weatherCanopy);
        return hdMaterials ? hdWindFlags(model.interactId) : 0;
    };
    const groupedModels = new Map<string, SceneModel[]>();
    for (const sceneModel of sceneModels) {
        const model = sceneModel.model;
        const lightId = hdMaterials && HD_OBJECT_LIGHTS_BY_ID[sceneModel.interactId] ? sceneModel.interactId : -1;
        const wind = windFlags(sceneModel);
        const isLoc = hdMaterials && sceneModel.interactType === InteractType.LOC;
        const faceProfile = isLoc
            ? sceneModel.hdFaceProfile ?? hdAuthoredFaceProfileIndex("loc", sceneModel.interactId) : -1;
        const tzHaarProfile = isLoc ? hdTzHaarProfileIndex(sceneModel.interactId) : -1;
        const voidProfile = isLoc && hdVoidDenseLoc(sceneModel.interactId);
        const visibility = isLoc ? hdLocVisibilityFlags(sceneModel.interactId, faceProfile) : 0;
        const ground = hdMaterials ? sceneModel.hdGroundColor : undefined;
        const groundKey = ground ? `${ground.rule}:${ground.hsl}` : "";
        const modelHash = getModelHash(modelHashBuf, model, hdMaterials && hdAuthoredMaterialProfile(faceProfile) !== undefined);
        const hash = `${modelHash}:${lightId}:${wind}:${faceProfile}:${tzHaarProfile}:${groundKey}:${Number(voidProfile)}:${visibility}:${Number(!!sceneModel.doubleSided)}:${Math.floor(sceneModel.sceneX / 1024)}:${Math.floor(sceneModel.sceneZ / 1024)}`;
        const locs = groupedModels.get(hash);
        if (locs) {
            locs.push(sceneModel);
        } else {
            groupedModels.set(hash, [sceneModel]);
        }
    }

    const modelGroupMap: Map<string, ModelMergeGroup> = new Map();
    for (const sceneModels of groupedModels.values()) {
        yield;
        const model = sceneModels[0].model;
        const doubleSided = sceneModels[0].doubleSided;
        // Most groups are merged and only need the counts: the face lists are made when packed here.
        const counts = countModelFaces(model, textureLoader);
        const opaqueCount = counts[0], transparentCount = counts[1];
        let split: { opaque: ModelFace[]; transparent: ModelFace[] } | undefined;
        const faceLists = () => split ??= splitModelFaces(model, textureLoader);

        const first = sceneModels[0];
        const wind = windFlags(first);
        if (wind) {
            addWindModels(sceneBuf, sceneModels, faceLists().opaque, faceLists().transparent, wind);
            continue;
        }

        const mergeModels: SceneModel[] = [];
        const instancedModels: SceneModel[] = [];
        const lodModels: SceneModel[] = [];
        for (const sceneModel of sceneModels) {
            if (sceneModel.forceMerge) {
                mergeModels.push(sceneModel);
            } else {
                instancedModels.push(sceneModel);
                if (!sceneModel.lowDetail) {
                    lodModels.push(sceneModel);
                }
            }
        }

        createModelGroups(modelGroupMap, mergeModels, false, hdMaterials, roofCutawayGeometry, weatherCanopy);
        if (transparentCount > 0) {
            createModelGroups(modelGroupMap, mergeModels, true, hdMaterials, roofCutawayGeometry, weatherCanopy);
        }

        const instanceCount = instancedModels.length;
        const singleCopies = instanceCount > 1 && onlySingleCopyGroups(instancedModels);
        const mergeOpaque =
            instanceCount === 1 ||
            singleCopies ||
            instanceCount * opaqueCount < MERGE_INSTANCED_FACES ||
            minimizeDrawCalls;
        const mergeTransparent =
            instanceCount === 1 ||
            singleCopies ||
            instanceCount * transparentCount < MERGE_INSTANCED_FACES ||
            minimizeDrawCalls;
        const singleOpaque: SceneModel[] = [];
        const singleTransparent: SceneModel[] = [];

        // mergeOpaque = false;
        // mergeTransparent = false;

        if (mergeOpaque) {
            createModelGroups(modelGroupMap, instancedModels, false, hdMaterials, roofCutawayGeometry, weatherCanopy);
        } else if (opaqueCount > 0) {
            const indexOffset = sceneBuf.indexByteOffset();
            sceneBuf.addModel(model, faceLists().opaque, undefined, true, undefined, doubleSided,
                first.interactId, "loc", first.hdGroundColor, first.hdFaceProfile);
            const elementCount = (sceneBuf.indexByteOffset() - indexOffset) / 4;

            const byLevelAndPlane = groupByLevelAndPlane(instancedModels, roofCutawayGeometry);
            const byLevelAndPlaneLod = groupByLevelAndPlane(lodModels, roofCutawayGeometry);

            for (const [key, models] of byLevelAndPlane.entries()) {
                // Keep single upper-plane instances on the shared model mesh; grouping
                // them by tile made each instance a separate native culling decision.
                if (models.length === 1 && (!roofCutawayGeometry || (models[0].planeCullLevel ?? models[0].level) === 0)) {
                    singleOpaque.push(models[0]);
                    continue;
                }
                const drawCommand: DrawCommand = {
                    offset: indexOffset,
                    elements: elementCount,
                    instances: models,
                };
                sceneBuf.drawCommands.push(drawCommand);
                sceneBuf.drawCommandsInteract.push(drawCommand);
                const lodForLevel = byLevelAndPlaneLod.get(key);
                if (lodForLevel && lodForLevel.length > 0) {
                    const drawCommandLod: DrawCommand = {
                        offset: indexOffset,
                        elements: elementCount,
                        instances: lodForLevel,
                    };
                    sceneBuf.drawCommandsLod.push(drawCommandLod);
                    sceneBuf.drawCommandsInteractLod.push(drawCommandLod);
                }
            }
        }

        if (mergeTransparent && transparentCount > 0) {
            createModelGroups(modelGroupMap, instancedModels, true, hdMaterials, roofCutawayGeometry, weatherCanopy);
        } else if (transparentCount > 0) {
            const indexOffset = sceneBuf.indexByteOffset();
            sceneBuf.addModel(model, faceLists().transparent, undefined, true, undefined, doubleSided,
                first.interactId, "loc", first.hdGroundColor, first.hdFaceProfile);
            const elementCount = (sceneBuf.indexByteOffset() - indexOffset) / 4;

            const byLevelAndPlane = groupByLevelAndPlane(instancedModels, roofCutawayGeometry);
            const byLevelAndPlaneLod = groupByLevelAndPlane(lodModels, roofCutawayGeometry);

            for (const [key, models] of byLevelAndPlane.entries()) {
                if (models.length === 1 && (!roofCutawayGeometry || (models[0].planeCullLevel ?? models[0].level) === 0)) {
                    singleTransparent.push(models[0]);
                    continue;
                }
                const drawCommand: DrawCommand = {
                    offset: indexOffset,
                    elements: elementCount,
                    instances: models,
                };
                sceneBuf.drawCommandsAlpha.push(drawCommand);
                sceneBuf.drawCommandsInteractAlpha.push(drawCommand);

                const lodForLevel = byLevelAndPlaneLod.get(key);
                if (lodForLevel && lodForLevel.length > 0) {
                    const drawCommandLod: DrawCommand = {
                        offset: indexOffset,
                        elements: elementCount,
                        instances: lodForLevel,
                    };
                    sceneBuf.drawCommandsLodAlpha.push(drawCommandLod);
                    sceneBuf.drawCommandsInteractLodAlpha.push(drawCommandLod);
                }
            }
        }
        if (singleOpaque.length > 0) createModelGroups(modelGroupMap, singleOpaque, false, hdMaterials, roofCutawayGeometry, weatherCanopy);
        if (singleTransparent.length > 0) createModelGroups(modelGroupMap, singleTransparent, true, hdMaterials, roofCutawayGeometry, weatherCanopy);
    }

    for (const group of modelGroupMap.values()) {
        yield;
        sceneBuf.addModelGroup(group);
    }
    sceneBuf.splitHdSceneryDrawCommands();
    if (!far) yield* appendFarSceneModels(modelHashBuf, textureLoader, sceneBuf, sceneModels);
}

const CHUNK_SIGNATURE_HEADER = 5;
const CHUNK_SIGNATURE_WORDS = 26;
let chunkSignatureScratch = new Float64Array(1024);

/** Whether a stored chunk signature equals the first `words` of `scratch` (NaN never matches: a repack). */
function sameSignature(stored: Float64Array | string, scratch: Float64Array, words: number): stored is Float64Array {
    if (!(stored instanceof Float64Array) || stored.length !== words) return false;
    for (let i = 0; i < words; i++) if (stored[i] !== scratch[i]) return false;
    return true;
}

/** Scenery chunks packed by loc-only builds, per worker state (a new cache gets an empty one). */
const sceneChunkCaches = new WeakMap<object, SceneChunkCache>();

export function getSceneChunkCache(state: object): SceneChunkCache {
    let cache = sceneChunkCaches.get(state);
    if (!cache) sceneChunkCaches.set(state, cache = new SceneChunkCache());
    return cache;
}

/**
 * addSceneModels for a loc-only rebuild, chunk by chunk (the 8x8 tiles its models are already
 * grouped by): a chunk whose models and positions match the last build of this square reuses
 * its packed fragment, so felling one tree packs one chunk and not the whole square.
 */
export function* addSceneModelsByChunk(
    modelHashBuf: ModelHashBuffer,
    textureLoader: TextureLoader,
    sceneBuf: SceneBuffer,
    sceneModels: SceneModel[],
    minimizeDrawCalls: boolean,
    cache: SceneChunkCache,
    squareId: number,
    weatherGround: boolean = false,
): Generator<void> {
    // Chunk output also depends on the texture slots the buffer packs into.
    let textureSlots = sceneBuf.textureIdIndexMap.size;
    for (const [id, index] of sceneBuf.textureIdIndexMap) textureSlots = (Math.imul(textureSlots, 31) + id * 4099 + index) | 0;

    const byChunk = new Map<number, SceneModel[]>();
    for (const sceneModel of sceneModels) {
        const key = (Math.floor(sceneModel.sceneX / 1024) + 16) * 64 + Math.floor(sceneModel.sceneZ / 1024) + 16;
        const models = byChunk.get(key);
        if (models) models.push(sceneModel);
        else byChunk.set(key, [sceneModel]);
    }

    const modelSignatures = new Map<Model, number>();
    const previous = cache.chunksOf(squareId);
    const placed: { key: number; signature: Float64Array; chunk: SceneChunk }[] = [];
    let signatureBytes = 0;
    for (const [key, models] of byChunk) {
        yield;
        // Every input the packing reads, as numbers (a string per chunk was garbage, then kept).
        const words = CHUNK_SIGNATURE_HEADER + models.length * CHUNK_SIGNATURE_WORDS;
        if (chunkSignatureScratch.length < words) chunkSignatureScratch = new Float64Array(Math.max(words, chunkSignatureScratch.length * 2));
        const sig = chunkSignatureScratch;
        sig[0] = minimizeDrawCalls ? 1 : 0;
        sig[1] = textureSlots;
        sig[2] = sceneBuf.vertexBuf.stride;
        sig[3] = Number(sceneBuf.roofCutawayGeometry);
        sig[4] = Number(weatherGround);
        let at = CHUNK_SIGNATURE_HEADER;
        for (const sm of models) {
            const model = sm.model;
            let hash = modelSignatures.get(model);
            if (hash === undefined) {
                hash = getModelSignature(modelHashBuf, model);
                modelSignatures.set(model, hash);
            }
            const ground = sm.hdGroundColor;
            sig[at++] = hash; sig[at++] = model.faceCount; sig[at++] = model.verticesCount;
            sig[at++] = sm.interactId; sig[at++] = sm.interactType; sig[at++] = sm.level;
            sig[at++] = sm.planeCullLevel ?? sm.level; sig[at++] = sm.priority;
            sig[at++] = sm.sceneX; sig[at++] = sm.sceneZ; sig[at++] = sm.sceneHeight;
            sig[at++] = sm.roofTile ? 1 : 0; sig[at++] = sm.roofTile?.[0] ?? 0; sig[at++] = sm.roofTile?.[1] ?? 0;
            sig[at++] = sm.heightOffset; sig[at++] = sm.doubleSided ? 1 : 0; sig[at++] = sm.lowDetail ? 1 : 0;
            sig[at++] = sm.forceMerge ? 1 : 0; sig[at++] = sm.groundConforming ? 1 : 0; sig[at++] = sm.contourGround;
            sig[at++] = sm.hdFaceProfile ?? 0;
            sig[at++] = ground ? 1 : 0; sig[at++] = ground?.rule ?? 0; sig[at++] = ground?.hsl ?? 0;
            sig[at++] = ground ? Number(ground.winterOnly) : 0;
            sig[at++] = Number(!!sm.weatherCanopy);
        }
        const stored = previous?.get(key);
        const kept = stored !== undefined && sameSignature(stored.signature, sig, words) ? stored.signature : undefined;
        const signature = kept ?? sig.slice(0, words);
        signatureBytes += signature.byteLength;
        // Animated geometry may already precede these chunks in the destination buffer.
        const chunk = stored && kept
            ? sceneBuf.appendFragment(stored.fragment)
            : yield* sceneBuf.buildChunk(addSceneModels(modelHashBuf, textureLoader, sceneBuf, models, minimizeDrawCalls, false, false, weatherGround));
        placed.push({ key, signature, chunk });
    }
    // The destination's own buffers keep growing and are handed off: keep one compact copy of the
    // chunks for the next build, unless the cache would refuse it anyway.
    const last = placed[placed.length - 1]?.chunk;
    const geometryBytes = !last ? 0 : (last.vertexOffset + last.vertexCount - placed[0].chunk.vertexOffset) * sceneBuf.vertexBuf.stride +
        (last.indexOffset + last.indexCount - placed[0].chunk.indexOffset) * 4;
    if (!cache.fits(geometryBytes + signatureBytes)) {
        cache.forget(squareId);
        return;
    }
    const fragments = sceneBuf.chunkFragments(placed.map((entry) => entry.chunk));
    const next = new Map<number, { signature: Float64Array; fragment: SceneFragment;
        vertexByteOffset: number; vertexOffset: number; indexOffset: number }>();
    placed.forEach(({ key, signature, chunk }, i) => next.set(key, {
        signature, fragment: fragments[i],
        vertexByteOffset: chunk.vertexOffset * sceneBuf.vertexBuf.stride, vertexOffset: chunk.vertexOffset, indexOffset: chunk.indexOffset,
    }));
    cache.store(squareId, next);
}

export function buildLocGeometryData(sceneBuf: SceneBuffer): LocGeometryData {
    const drawRanges = (commands: DrawCommand[]): DrawRange[] =>
        commands.map((cmd) => sceneBuf.createDrawRange(cmd));
    const drawRangePlanes = (commands: DrawCommand[]): Uint8Array =>
        new Uint8Array(
            commands.map((cmd) => cmd.instances[0].planeCullLevel ?? cmd.instances[0].level),
        );

    return {
        vertexStride: sceneBuf.vertexBuf.stride,
        vertices: sceneBuf.vertexBuf.byteArray().slice(),
        indices: sceneBuf.indices.slice(),

        modelTextureData: sceneBuf.createModelInfoTextureData(sceneBuf.drawCommands),
        modelTextureDataAlpha: sceneBuf.createModelInfoTextureData(sceneBuf.drawCommandsAlpha),
        modelTextureDataLod: sceneBuf.createModelInfoTextureData(sceneBuf.drawCommandsLod),
        modelTextureDataLodAlpha: sceneBuf.createModelInfoTextureData(sceneBuf.drawCommandsLodAlpha),
        modelTextureDataInteract: sceneBuf.createModelInfoTextureData(sceneBuf.drawCommandsInteract),
        modelTextureDataInteractAlpha: sceneBuf.createModelInfoTextureData(sceneBuf.drawCommandsInteractAlpha),
        modelTextureDataInteractLod: sceneBuf.createModelInfoTextureData(sceneBuf.drawCommandsInteractLod),
        modelTextureDataInteractLodAlpha: sceneBuf.createModelInfoTextureData(sceneBuf.drawCommandsInteractLodAlpha),

        drawRanges: drawRanges(sceneBuf.drawCommands),
        drawRangesAlpha: drawRanges(sceneBuf.drawCommandsAlpha),
        drawRangesPlanes: drawRangePlanes(sceneBuf.drawCommands),
        drawRangesAlphaPlanes: drawRangePlanes(sceneBuf.drawCommandsAlpha),
        drawRangesLod: drawRanges(sceneBuf.drawCommandsLod),
        drawRangesLodAlpha: drawRanges(sceneBuf.drawCommandsLodAlpha),
        drawRangesLodPlanes: drawRangePlanes(sceneBuf.drawCommandsLod),
        drawRangesLodAlphaPlanes: drawRangePlanes(sceneBuf.drawCommandsLodAlpha),
        drawRangesInteract: drawRanges(sceneBuf.drawCommandsInteract),
        drawRangesInteractAlpha: drawRanges(sceneBuf.drawCommandsInteractAlpha),
        drawRangesInteractPlanes: drawRangePlanes(sceneBuf.drawCommandsInteract),
        drawRangesInteractAlphaPlanes: drawRangePlanes(sceneBuf.drawCommandsInteractAlpha),
        drawRangesInteractLod: drawRanges(sceneBuf.drawCommandsInteractLod),
        drawRangesInteractLodAlpha: drawRanges(sceneBuf.drawCommandsInteractLodAlpha),
        drawRangesInteractLodPlanes: drawRangePlanes(sceneBuf.drawCommandsInteractLod),
        drawRangesInteractLodAlphaPlanes: drawRangePlanes(sceneBuf.drawCommandsInteractLodAlpha),
    };
}

/** Native ground-item supports, with the same visibility as their models. */
function sceneryItemSurfaces(scene: Scene, border: number, size: number,
    visibilityOf: (loc: SceneLoc, level: number) => SceneryVisibility | undefined): VariantItemSurface[] {
    const surfaces: VariantItemSurface[] = [];
    for (let plane = 0; plane < scene.levels; plane++) {
        for (let x = 0; x < size; x++) for (let y = 0; y < size; y++) {
            const tile = scene.tiles[plane][x + border][y + border];
            if (!tile) continue;
            for (const loc of tile.locs) {
                const height = locItemSurfaceHeight(loc);
                if (height > 0) surfaces.push({ x, y, plane, height, visibility: visibilityOf(loc, tile.originalLevel) });
            }
        }
    }
    return surfaces;
}

const sceneryObjLoaders = new WeakMap<WorkerState, ObjModelLoader>();

/** Compile alternate scenery against the square's existing terrain. */
function alternateSceneLocs(
    state: WorkerState, ground: Scene, layouts: SquareSceneryVariants["layouts"],
    baseX: number, baseY: number, border: number, size: number, maxLevel: number, weatherGround: boolean,
): ReturnType<typeof getSceneLocs> & { surfaces: VariantItemSurface[] } {
    const locs: SceneModel[] = [], locEntities: SceneLocEntity[] = [];
    const surfaces: VariantItemSurface[] = [];
    for (const layout of layouts) {
        const rows = layout.alternate.filter(([x, y]) =>
            x >= baseX + border && x < baseX + border + size &&
            y >= baseY + border && y < baseY + border + size);
        if (rows.length === 0) continue;
        const scene = new Scene(ground.levels, ground.sizeX, ground.sizeY);
        scene.tileHeights = ground.tileHeights;
        scene.tileRenderFlags = ground.tileRenderFlags;
        scene.tileUnderlays = ground.tileUnderlays;
        scene.tileOverlays = ground.tileOverlays;
        for (const [x, y, level, id, shape, rotation, offsetX, offsetY, yaw] of rows) {
            state.sceneBuilder.addLocToBuiltScene(scene, level, x - baseX, y - baseY, id,
                shape, rotation, LocLoadType.MODELS, undefined, undefined,
                offsetX === undefined ? undefined : [offsetX, offsetY ?? 0, yaw], ground);
        }
        scene.light(state.textureLoader, -50, -10, -50);
        scene.applyBridgeLinks();
        const visibility = { id: layout.id, alternate: true };
        const group = getSceneLocs(state.locTypeLoader, scene, border, maxLevel, size, border, undefined, false, weatherGround, ground);
        for (const model of group.locs) { model.visibility = visibility; locs.push(model); }
        for (const entity of group.locEntities) { entity.visibility = visibility; locEntities.push(entity); }
        if (layout.displayItems?.length) {
            let loader = sceneryObjLoaders.get(state);
            if (!loader) {
                loader = new ObjModelLoader(state.objTypeLoader, state.locModelLoader.modelLoader, state.textureLoader);
                sceneryObjLoaders.set(state, loader);
            }
            locs.push(...sceneryDisplayModels(layout.displayItems, group.locs, loader, baseX, baseY));
        }
        if (rows.some(row => row[4] >= 9 && row[4] < 22)) {
            surfaces.push(...sceneryItemSurfaces(scene, border, size, () => visibility));
        }
    }
    return { locs, locEntities, surfaces };
}

function baseLocVisibility(
    variants: SquareSceneryVariants | undefined, baseX: number, baseY: number,
): (loc: SceneLoc | undefined, level: number) => SceneryVisibility | undefined {
    if (!variants) return () => undefined;
    const byLoc = new Map<string, SceneryVisibility>();
    for (const layout of variants.layouts) {
        const visibility = { id: layout.id, alternate: false };
        for (const [x, y, level, id, shape, rotation] of layout.base) {
            byLoc.set(variantLocKey(x, y, level, id, shape, rotation), visibility);
        }
    }
    return (loc, level) => {
        if (!loc) return undefined;
        const tile = Number(loc.tag & 0x3fffn);
        return byLoc.get(variantLocKey(baseX + (tile & 127), baseY + (tile >> 7), level,
            getIdFromTag(loc.tag), loc.flags & 63, (loc.flags >> 6) & 3));
    };
}

function partitionSceneryModels(models: SceneModel[]): { shared: SceneModel[]; variants: SceneModel[][] } {
    const shared: SceneModel[] = [], groups = new Map<SceneryVisibility, SceneModel[]>();
    for (const model of models) {
        if (!model.visibility) { shared.push(model); continue; }
        const group = groups.get(model.visibility);
        if (group) group.push(model);
        else groups.set(model.visibility, [model]);
    }
    return { shared, variants: [...groups.values()] };
}

/**
 * Blended frames baked per keyframe at most. One per client cycle grows a busy square's
 * geometry by about half (Varrock's pigeons and signs); 4 keeps it near a sixth, and a
 * 6-cycle fire or flag frame still moves every cycle and a half.
 */
const SMOOTHED_STEPS_PER_FRAME = 4;

function* appendFarSceneModels(modelHashBuf: ModelHashBuffer, textureLoader: TextureLoader,
    sceneBuf: SceneBuffer, sceneModels: SceneModel[]): Generator<void> {
    const simplified = new Map<Model, Model>();
    const farModels = sceneModels.filter(model => !model.lowDetail).map(model => {
        if (model.groundConforming || model.priority === 3 || model.contourGround === ContourGroundType.VERTEX)
            return { ...model, forceMerge: true };
        let mesh = simplified.get(model.model);
        if (!mesh) { mesh = simplifyFarModel(model.model); simplified.set(model.model, mesh); }
        return { ...model, model: mesh, forceMerge: true };
    });
    const farBuffer = new SceneBuffer(textureLoader, sceneBuf.textureIdIndexMap, 1024, false, sceneBuf.hdMaterials, sceneBuf.roofCutawayGeometry);
    yield* addSceneModels(modelHashBuf, textureLoader, farBuffer, farModels, true, true);
    sceneBuf.appendFarScenery(farBuffer);
}

/**
 * Each keyframe's baked frames when smoothed (Animation Smoothing), as [keyframe, cycles into
 * it]: evenly spaced through its length, one per client cycle up to SMOOTHED_STEPS_PER_FRAME.
 * A final keyframe blends only when the object has a valid loop target.
 */
function smoothedFrameRuns(
    locModelLoader: LocModelLoader,
    seqType: SeqType,
    maxSteps: number,
): { frame: number; cycle: number }[] {
    const runs: { frame: number; cycle: number }[] = [];
    const count = seqType.frameIds.length;
    for (let frame = 0; frame < count; frame++) {
        const length =
            nextSequenceFrame(seqType, frame, "object") !== undefined ? seqType.getFrameLength(locModelLoader.seqFrameLoader, frame) | 0 : 1;
        const steps = Math.max(1, Math.min(length, maxSteps === 0 ? length : maxSteps));
        for (let step = 0; step < steps; step++) {
            runs.push({ frame, cycle: Math.round((step * length) / steps) });
        }
    }
    return runs;
}

function addLocAnimationFrames(
    locModelLoader: LocModelLoader,
    sceneBuf: SceneBuffer,
    entity: LocEntity,
    locType: LocType,
    smoothAnimations: boolean,
    maxSteps: number,
    yaw: number,
    hdGroundColor?: HdGroundObjectColor,
    hdFaceProfile?: number,
): AnimationFrames | undefined {
    const seqType = locModelLoader.seqTypeLoader.load(entity.seqId);
    // [keyframe, cycles into it] per baked frame; skeletal seqs already bake every cycle.
    let bakes: { frame: number; cycle: number }[];
    let frameStarts: number[] | undefined;
    if (seqType.isSkeletalSeq()) {
        const duration = seqType.getSkeletalDuration();
        bakes = Array.from({ length: duration }, (_, frame) => ({ frame, cycle: 0 }));
    } else {
        if (!seqType.frameIds) {
            return undefined;
        }
        if (smoothAnimations && !EXCLUDED_SEQUENCES.has(seqType.id)) {
            bakes = smoothedFrameRuns(locModelLoader, seqType, maxSteps);
            frameStarts = [];
            bakes.forEach((bake, index) => {
                if (bake.cycle === 0) frameStarts![bake.frame] = index;
            });
        } else {
            bakes = seqType.frameIds.map((_, frame) => ({ frame, cycle: 0 }));
        }
    }
    const frameCount = bakes.length;
    if (frameCount === 0) {
        return undefined;
    }
    const doubleSided = isRoofLocModelType(entity.type);
    const frames = new Array<AnimationDrawRange>(frameCount);
    const framesAlpha = new Array<AnimationDrawRange>(frameCount);
    let alphaFrameCount = 0;
    for (let i = 0; i < frameCount; i++) {
        const model = locModelLoader.getModelAnimated(
            locType,
            entity.type,
            entity.rotation,
            entity.seqId,
            bakes[i].frame,
            undefined,
            bakes[i].cycle,
            frameStarts !== undefined,
        );
        if (model) {
            const oriented = applyLocRenderYaw(model, yaw);
            frames[i] = sceneBuf.addModelAnimFrame(oriented, false, undefined, doubleSided, locType.id, "loc", hdGroundColor, hdFaceProfile);
            framesAlpha[i] = sceneBuf.addModelAnimFrame(oriented, true, undefined, doubleSided, locType.id, "loc", hdGroundColor, hdFaceProfile);
            if (framesAlpha[i][1] > 0) {
                alphaFrameCount++;
            }
        } else {
            frames[i] = NULL_DRAW_RANGE;
            framesAlpha[i] = NULL_DRAW_RANGE;
        }
    }

    let baseFrame: number | undefined;
    if (seqType.frameStep <= 0) {
        const model = locModelLoader.getModelAnimated(locType, entity.type, entity.rotation, -1, 0);
        if (model) {
            const oriented = applyLocRenderYaw(model, yaw);
            baseFrame = frames.length;
            frames.push(sceneBuf.addModelAnimFrame(oriented, false, undefined, doubleSided, locType.id, "loc", hdGroundColor, hdFaceProfile));
            const alpha = sceneBuf.addModelAnimFrame(oriented, true, undefined, doubleSided, locType.id, "loc", hdGroundColor, hdFaceProfile);
            framesAlpha.push(alpha);
            if (alpha[1] > 0) alphaFrameCount++;
        }
    }

    const opaqueRoutes = new Set<number>();
    const alphaRoutes = new Set<number>();
    for (const frame of frames) if (frame.hdParts) {
        for (const key of Object.keys(frame.hdParts.byRoute)) {
            const route = Number(key);
            opaqueRoutes.add(route);
            if (hdBlendSlotForRoute(route)) alphaRoutes.add(route);
        }
    }
    for (const frame of framesAlpha) if (frame.hdParts) {
        for (const key of Object.keys(frame.hdParts.byRoute)) alphaRoutes.add(Number(key));
    }
    return {
        frames,
        framesAlpha: alphaFrameCount > 0 ? framesAlpha : undefined,
        hdRoutes: opaqueRoutes.size || alphaRoutes.size
            ? { opaque: Array.from(opaqueRoutes), alpha: Array.from(alphaRoutes) } : undefined,
        frameStarts,
        baseFrame,
    };
}

/** A loc type's own default sequence: its seq, else the first of its random ones, else -1. */
function defaultLocSequence(locType: LocType): number {
    return locType.seqId !== -1 ? locType.seqId : locType.randomSeqIds?.[0] ?? -1;
}

export function addLocEntities(
    centerLocHeightWithSize: boolean,
    locModelLoader: LocModelLoader,
    varManager: VarManager,
    scene: Scene,
    sceneModels: SceneModel[],
    doorSceneModels: SceneModel[],
    sceneBuf: SceneBuffer,
    locEntities: SceneLocEntity[],
    smoothAnimations: boolean = false,
    maxSteps: number = SMOOTHED_STEPS_PER_FRAME,
    staticOnly: boolean = false,
    groundColorAt?: (id: number, x: number, y: number, plane: number) => HdGroundObjectColor | undefined,
    faceProfileAt?: (id: number, x: number, y: number, plane: number) => number,
    waterBearingLocs?: WeatherTopModel[],
): Iterable<LocAnimatedGroup> {
    const locAnimatedGroupMap = new Map<string, LocAnimatedGroup>();
    const basinFacesByModel = new Map<Model, ReadonlySet<number>>();

    for (const sceneLocEntity of locEntities) {
        const entity = sceneLocEntity.entity;
        const id = entity.id;
        const type = entity.type;
        const rotation = entity.rotation;
        const tileX = entity.tileX;
        const tileY = entity.tileY;
        // Use the render level carried by SceneLocEntity (already bridge/force-visible aware).
        const level = sceneLocEntity.level | 0;

        let locType = locModelLoader.locTypeLoader.load(id);
        let sizeX = locType.sizeX;
        let sizeY = locType.sizeY;
        if (rotation === 1 || rotation === 3) {
            sizeX = locType.sizeY;
            sizeY = locType.sizeX;
        }

        let animatedEntity = entity;
        if (locType.transforms) {
            const parent = locType;
            const transformed = locType.transform(varManager, locModelLoader.locTypeLoader);
            if (!transformed) {
                continue;
            }
            locType = transformed;
            // The selected variant's own default animation plays when it has one (the Tree Gnome
            // orbs' completed form); a variant without one plays the map parent's, as the
            // OSRS client animates a multiloc with its parent's sequence. Every Runecrafting
            // ruins keeps its pulsing glow (seq 2714) on the parent only, as do 2,300 other
            // variants (fireplaces, fire pits, braziers, torches, barriers, portals): taking the
            // variant's alone left the ruins' dome solid and banded and their flames still.
            // A LOC_ANIM override (including -1) remains authoritative even when its
            // numeric id happens to equal that parent's default.
            const variantSequence = defaultLocSequence(locType);
            const ownSequence = variantSequence !== -1;
            animatedEntity = new LocEntity(id, type, rotation, entity.level, tileX, tileY,
                entity.seqOverride ?? (ownSequence ? variantSequence : defaultLocSequence(parent)),
                entity.seqRandomStartOverride ?? (ownSequence ? locType : parent).seqRandomStart,
                entity.seqOverride, entity.seqRandomStartOverride);
        }

        const yaw = sceneLocEntity.sceneLoc.renderOffset?.[2] ?? 0;
        const isDoor = !sceneLocEntity.visibility && isDoorLocType(locType);
        const ground = groundColorAt?.(locType.id, tileX, tileY, entity.level);
        const weatherCanopy = !!waterBearingLocs && type === LocModelType.NORMAL && isWeatherCanopyTree(locType);

        let startX = (sizeX >> 1) + tileX;
        let endX = ((sizeX + 1) >> 1) + tileX;
        let startY = (sizeY >> 1) + tileY;
        let endY = ((sizeY + 1) >> 1) + tileY;

        if (!centerLocHeightWithSize) {
            startX = tileX;
            endX = tileX + 1;
            startY = tileY;
            endY = tileY + 1;
        }

        // Sample heights on the plane the map stores the loc on, as SceneBuilder.addLoc
        // does. Bridge demotion moves tiles, not heights, so a bridge's locs (map plane 1,
        // drawn on 0) sit on the walkway and the locs under it (map plane 0) stay below.
        const heightLevel = entity.level;
        const heightMap = scene.tileHeights[heightLevel];
        let heightMapAbove: Int32Array[] | undefined;
        if (heightLevel < scene.levels - 1) {
            heightMapAbove = scene.tileHeights[heightLevel + 1];
        }

        const centerHeight =
            (heightMap[endX][endY] +
                heightMap[startX][endY] +
                heightMap[startX][startY] +
                heightMap[endX][startY]) >>
            2;
        const entityX = (tileX << 7) + (sizeX << 6);
        const entityZ = (tileY << 7) + (sizeY << 6);

        const contourGroundInfo: ContourGroundInfo = {
            type: locType.contourGroundType,
            param: locType.contourGroundParam,
            heightMap,
            heightMapAbove,
            entityX: entityX,
            entityY: centerHeight,
            entityZ: entityZ,
        };
        const lowDetail = isLowDetail(scene, level, tileX, tileY, locType, type);
        // The server starts these short swings in the same tick as player exact movement.
        // Bake the mesh during the ordinary map load so the packet can play it immediately.
        const preparedSequence = animatedEntity.seqId === -1 && entity.seqOverride === undefined
            ? preparedLocSequence(id, type) : undefined;
        if (preparedSequence !== undefined) {
            animatedEntity = new LocEntity(id, type, rotation, entity.level, tileX, tileY, preparedSequence, false);
        }
        // Upstream queries streamed models at their render center and baked models at their
        // placement tile. Keep an animation's scope when its far tier displays the rest mesh.
        const usesAnimatedProfile = !isDoor && animatedEntity.seqId !== -1;
        const faceProfile = faceProfileAt?.(locType.id,
            usesAnimatedProfile ? (sceneLocEntity.sceneLoc?.x ?? entityX) >> 7 : tileX,
            usesAnimatedProfile ? (sceneLocEntity.sceneLoc?.y ?? entityZ) >> 7 : tileY,
            entity.level);
        if (animatedEntity.seqId !== -1 && !staticOnly) {
            if (isDoor) {
                const model = locModelLoader.getModelAnimated(
                    locType,
                    type,
                    rotation,
                    -1,
                    -1,
                    contourGroundInfo,
                );
                if (!model) {
                    continue;
                }
                doorSceneModels.push({
                    ...sceneLocEntity,
                    hdGroundColor: ground,
                    hdFaceProfile: faceProfile,
                    model: applyLocRenderYaw(model, yaw),
                    groundConforming: locType.contourGroundType > 0,
                    sceneHeight: centerHeight,
                    lowDetail,
                    forceMerge: locType.contourGroundType > 1,
                    interactId: locType.id,
                });
                continue;
            }

            const loc = {
                ...sceneLocEntity,
                hdGroundColor: ground,
                hdFaceProfile: faceProfile,
                weatherCanopy,
                // The drawn variant decides, not the map parent the entity was made from: the
                // Sophanem pyramid doors' parents follow the ground and their doors hold the
                // slope already, so they were sloped twice.
                contourGround: locType.contourGroundType > 0 ? ContourGroundType.VERTEX : ContourGroundType.CENTER_TILE,
                entity: animatedEntity,
                preparedOrigin: preparedSequence !== undefined ? {
                    tileX: (sceneLocEntity.sceneX - (sizeX << 6)) >> 7,
                    tileY: (sceneLocEntity.sceneZ - (sizeY << 6)) >> 7,
                    shape: type,
                } : undefined,
                lowDetail,
                interactId: locType.id,
            };

            // A shared model can use a different sequence, ground color or authored face rule.
            const key = `${locType.id},${type},${rotation},${animatedEntity.seqId},${yaw},${ground?.rule ?? -1},${faceProfile ?? ""}`;
            const group = locAnimatedGroupMap.get(key);
            if (group) {
                group.locs.push(loc);
            } else {
                const anim = addLocAnimationFrames(
                    locModelLoader,
                    sceneBuf,
                    animatedEntity,
                    locType,
                    smoothAnimations,
                    maxSteps,
                    yaw,
                    ground,
                    faceProfile,
                );
                if (!anim) {
                    continue;
                }

                locAnimatedGroupMap.set(key, {
                    anim,
                    locs: [loc],
                });
            }
            if (waterBearingLocs) {
                // Fountain/stream fixtures keep their stone shell while water animates.
                // Use the unposed model as the static exposure source for that shell.
                const model = locModelLoader.getModelAnimated(locType, type, rotation, -1, -1, contourGroundInfo);
                if (model) {
                    let basinFaces = basinFacesByModel.get(model);
                    if (!basinFaces) {
                        basinFaces = findWeatherBasinFaces(model);
                        basinFacesByModel.set(model, basinFaces);
                    }
                    if (basinFaces.size > 0 || weatherCanopy ||
                        model.faceTextures?.some(isWeatherLocWaterTexture)) {
                        waterBearingLocs.push({ ...sceneLocEntity, model, sceneHeight: centerHeight, basinFaces, weatherCanopy });
                    }
                }
            }
        } else {
            const model = locModelLoader.getModelAnimated(
                locType,
                type,
                rotation,
                -1,
                -1,
                contourGroundInfo,
            );
            if (!model) {
                continue;
            }
            const { sceneLoc, decoratedFloor } = sceneLocEntity;
            const target = isDoor ? doorSceneModels : sceneModels;
            target.push({
                ...sceneLocEntity,
                hdGroundColor: ground,
                hdFaceProfile: faceProfile,
                weatherCanopy,
                model: applyLocRenderYaw(decoratedFloor && canFitFloorDecoration(faceProfile)
                    ? fitFloorDecoration(model, sceneLoc.x, sceneLoc.y, centerHeight, decoratedFloor) : model, yaw),
                groundConforming: locType.contourGroundType > 0,
                sceneHeight: centerHeight,
                lowDetail,
                forceMerge: locType.contourGroundType > 1,
                interactId: locType.id,
            });
        }
    }

    return locAnimatedGroupMap.values();
}

function addNpcAnimationFrames(
    npcModelLoader: NpcModelLoader,
    sceneBuf: SceneBuffer,
    npcType: NpcType,
    seqId: number,
): AnimationFrames | undefined {
    const seqType = npcModelLoader.seqTypeLoader.load(seqId);
    if (!seqType) {
        return undefined;
    }
    let frameCount: number;
    if (seqType.isSkeletalSeq()) {
        frameCount = seqType.getSkeletalDuration();
    } else {
        if (!seqType.frameIds) {
            return undefined;
        }
        frameCount = seqType.frameIds.length;
    }
    if (frameCount === 0) {
        return undefined;
    }
    const frames = new Array<DrawRange>(frameCount);
    const framesAlpha = new Array<DrawRange>(frameCount);
    let alphaFrameCount = 0;
    for (let i = 0; i < frameCount; i++) {
        const model = npcModelLoader.getModel(npcType, seqId, i);
        if (model) {
            const normals = buildActorNormals(model, npcModelLoader.modelCache.get(npcType.id) ?? model);
            frames[i] = sceneBuf.addModelAnimFrame(model, false, normals, false, npcType.id, "npc");
            framesAlpha[i] = sceneBuf.addModelAnimFrame(model, true, normals, false, npcType.id, "npc");
            if (framesAlpha[i][1] > 0) {
                alphaFrameCount++;
            }
        } else {
            frames[i] = NULL_DRAW_RANGE;
            framesAlpha[i] = NULL_DRAW_RANGE;
        }
    }

    return {
        frames,
        framesAlpha: alphaFrameCount > 0 ? framesAlpha : undefined,
    };
}

function addNpcStaticFrame(
    npcModelLoader: NpcModelLoader,
    sceneBuf: SceneBuffer,
    npcType: NpcType,
): AnimationFrames | undefined {
    let model;
    let staticType = npcType;
    try {
        for (let depth = 0; staticType.transforms && depth < 32; depth++) {
            const transformed = staticType.transform(npcModelLoader.varManager, npcModelLoader.npcTypeLoader);
            if (!transformed) return undefined;
            staticType = transformed;
        }
        if (staticType.transforms) return undefined;
        model = npcModelLoader.getModel(staticType, -1, -1);
    } catch {
        return undefined;
    }
    if (!model) {
        return undefined;
    }

    const normals = buildActorNormals(model, npcModelLoader.modelCache.get(npcType.id) ?? model);
    const frame = sceneBuf.addModelAnimFrame(model, false, normals, false, npcType.id, "npc");
    const alphaFrame = sceneBuf.addModelAnimFrame(model, true, normals, false, npcType.id, "npc");
    return {
        frames: [frame],
        framesAlpha: alphaFrame[1] > 0 ? [alphaFrame] : undefined,
        staticNpcTypeId: staticType.id,
    };
}

function getSeqFrameLengths(npcModelLoader: NpcModelLoader, seqId: number): number[] {
    const seqType = npcModelLoader.seqTypeLoader.load(seqId);
    if (!seqType) return [];

    if (seqType.isSkeletalSeq()) {
        const duration = Math.max(1, seqType.getSkeletalDuration() | 0);
        return new Array<number>(duration).fill(1);
    }

    const frameCount = Math.max(1, seqType.frameIds?.length ?? 0);
    const lengths = new Array<number>(frameCount);
    for (let i = 0; i < frameCount; i++) {
        const len = seqType.getFrameLength(npcModelLoader.seqFrameLoader, i);
        lengths[i] = len | 0;
    }
    return lengths;
}

function collectNpcPrebakedMovementSeqs(npcType: NpcType, basTypeLoader: BasTypeLoader): number[] {
    const movementSet = npcType.getMovementSeqSet(basTypeLoader);
    const unique = new Set<number>();
    const maybeAdd = (seqId: number) => {
        const next = seqId | 0;
        if (next >= 0) {
            unique.add(next);
        }
    };

    maybeAdd(movementSet.walkBack);
    maybeAdd(movementSet.walkLeft);
    maybeAdd(movementSet.walkRight);
    maybeAdd(movementSet.run);
    maybeAdd(movementSet.runBack);
    maybeAdd(movementSet.runLeft);
    maybeAdd(movementSet.runRight);
    maybeAdd(movementSet.crawl);
    maybeAdd(movementSet.crawlBack);
    maybeAdd(movementSet.crawlLeft);
    maybeAdd(movementSet.crawlRight);

    unique.delete(movementSet.idle | 0);
    unique.delete(movementSet.walk | 0);
    return Array.from(unique.values());
}

/** The NPCs a map square draws: its own (or its world view's overlay square), up to maxLevel. */
export function squareNpcInstances(all: NpcInstance[], mapX: number, mapY: number, maxLevel: number): NpcInstance[] {
    const maxPlane = Math.max(0, maxLevel | 0);
    const currentMapId = getMapSquareId(mapX, mapY);
    return all.filter((instance) => {
        if ((instance.level | 0) > maxPlane) return false;
        const worldViewId = instance.worldViewId;
        if (typeof worldViewId === "number" && worldViewId >= 0) {
            const overlayMapX = 200 + (worldViewId | 0);
            const overlayMapY = 200 + (worldViewId | 0);
            return getMapSquareId(overlayMapX, overlayMapY) === currentMapId;
        }
        return npcOwnerMapId(instance) === currentMapId;
    });
}

function createNpcRenderBundles(
    npcModelLoader: NpcModelLoader,
    basTypeLoader: BasTypeLoader,
    npcSceneBuf: SceneBuffer,
    npcInstances: NpcInstance[],
): NpcRenderBundle[] {
    const groupedInstances = new Map<number, NpcInstance[]>();
    for (const instance of npcInstances) {
        const group = groupedInstances.get(instance.typeId);
        if (group) {
            group.push(instance);
        } else {
            groupedInstances.set(instance.typeId, [instance]);
        }
    }

    const bundles: NpcRenderBundle[] = [];

    for (const instances of groupedInstances.values()) {
        const npcType = npcModelLoader.npcTypeLoader.load(instances[0].typeId);

        // Region geometry only needs one always-valid graphical state. Sequence
        // frames are produced and cached by DynamicNpcAnimLoader at render time.
        // Baking every idle/walk frame here delays newly streamed NPCs by seconds
        // and leaves no drawable fallback when an animation frame is malformed.
        const baseAnim = addNpcStaticFrame(npcModelLoader, npcSceneBuf, npcType);
        if (!baseAnim) {
            continue;
        }

        const template: NpcRenderTemplate = {
            typeId: npcType.id,
            idleAnim: baseAnim,
            walkAnim: baseAnim,
        };

        bundles.push({
            template,
            instances,
        });
    }

    return bundles;
}

function buildNpcGeometry(
    npcModelLoader: NpcModelLoader,
    basTypeLoader: BasTypeLoader,
    textureLoader: TextureLoader,
    textureIdIndexMap: Map<number, number>,
    npcInstances: NpcInstance[],
    baseTileX: number,
    baseTileY: number,
) {
    const npcSceneBuf = new SceneBuffer(textureLoader, textureIdIndexMap, 20000, true);
    const npcRenderBundles = createNpcRenderBundles(
        npcModelLoader,
        basTypeLoader,
        npcSceneBuf,
        npcInstances,
    );
    const npcs = createNpcDatas(npcRenderBundles, baseTileX, baseTileY);
    return { npcSceneBuf, npcs };
}

export class SdMapDataLoader implements RenderDataLoader<SdMapLoaderInput, SdMapData | undefined> {
    __type = "sdMapDataLoader" as const;

    modelHashBuf?: ModelHashBuffer;

    init(): void {
        if (!this.modelHashBuf) {
            this.modelHashBuf = new ModelHashBuffer(5000);
        }
    }

    async load(state: WorkerState, input: SdMapLoaderInput & { minimapOnly: true }, build?: BuildSteps): Promise<RenderDataResult<MinimapData | undefined>>;
    async load(state: WorkerState, input: SdMapLoaderInput, build?: BuildSteps): Promise<RenderDataResult<SdMapData | undefined>>;
    async load(
        state: WorkerState,
        {
            mapProfileEnabled = false,
            farOnly: requestedFarOnly = false,
            weatherGround = false,
            mapX,
            mapY,
            maxLevel,
            loadNpcs,
            smoothTerrain,
            hdMaterials = false,
            roofCutawayGeometry: requestedRoofCutawayGeometry = false,
            smoothLocAnimations = false,
            smoothLocAnimationSteps = SMOOTHED_STEPS_PER_FRAME,
            minimizeDrawCalls,
            doorOnly = false,
            locOnly = false,
            sceneryVariants,
            minimapLevel,
            minimapOnly = false,
            loadedTextureIds,
            locOverrides,
            locSpawns,
            terrainOverrides,
            mapRegionReplacements,
            instance: instanceInput,
            extraLocs: extraLocsInput,
            extraNpcs: extraNpcsInput,
            overrideRenderPos,
        }: SdMapLoaderInput,
        build = new BuildSteps(),
    ): Promise<RenderDataResult<SdMapData | MinimapData | undefined>> {
        if (mapProfileEnabled) console.time(`load map ${mapX},${mapY}`);
        const sparseMissesBefore = state.js5?.store.missCount;
        state.sceneBuilder.mapFileLoader.setRegionReplacements(mapRegionReplacements);

        const locTypeLoader = state.locTypeLoader;
        const npcTypeLoader = state.npcTypeLoader;
        const basTypeLoader = state.basTypeLoader;
        const textureLoader = state.textureLoader;

        const locModelLoader = state.locModelLoader;
        const npcModelLoader = state.npcModelLoader;

        const varManager = state.varManager;

        const borderSize = 6;

        const isInstance = !!instanceInput;
        // Partial loc updates apply to a map square (or instance scene) already
        // on screen. They only need one loc group, collision, and interaction data.
        const shouldLoadDoorOnly = doorOnly && !locOnly;
        const shouldLoadLocOnly = locOnly && !doorOnly;
        const shouldLoadPartial = doorOnly || locOnly;
        // Partial updates must preserve interaction metadata on an existing full square.
        const farOnly = requestedFarOnly && !shouldLoadPartial && !minimapOnly && !isInstance && !overrideRenderPos;
        const roofCutawayGeometry = requestedRoofCutawayGeometry && !farOnly && !minimapOnly && !overrideRenderPos;
        const CHUNK_SIZE = 8;
        const INSTANCE_SIZE = 13 * CHUNK_SIZE; // 104

        // Instance scenes use the full 13x13 chunk grid (104 tiles) with no border.
        // Normal scenes use MAP_SQUARE_SIZE + 2*border (76 tiles).
        const usedBorderSize = isInstance ? 0 : borderSize;
        const mapSize = isInstance ? INSTANCE_SIZE : Scene.MAP_SQUARE_SIZE + borderSize * 2;

        let baseX: number;
        let baseY: number;
        let renderPosX: number | undefined;
        let renderPosY: number | undefined;
        if (isInstance) {
            // Scene is in instance-local coordinates.
            // sceneX=0 corresponds to instance world origin.
            const instanceBaseX = (instanceInput!.regionX - 6) * CHUNK_SIZE;
            const instanceBaseY = (instanceInput!.regionY - 6) * CHUNK_SIZE;
            baseX = instanceBaseX;
            baseY = instanceBaseY;
            if (overrideRenderPos) {
                // World entity overlay: scene built at source coords,
                // rendered at entity's world position.
                renderPosX = overrideRenderPos.x / Scene.MAP_SQUARE_SIZE;
                renderPosY = overrideRenderPos.y / Scene.MAP_SQUARE_SIZE;
            } else {
                // Normal instance: renderPos matches scene base.
                // Shader: worldX = vertexLocalX + renderPosX * 64
                renderPosX = instanceBaseX / Scene.MAP_SQUARE_SIZE;
                renderPosY = instanceBaseY / Scene.MAP_SQUARE_SIZE;
            }
        } else {
            baseX = mapX * Scene.MAP_SQUARE_SIZE - borderSize;
            baseY = mapY * Scene.MAP_SQUARE_SIZE - borderSize;
        }

        // Apply loc overrides to scene builder (after baseX/baseY are calculated)
        if (locOverrides && locOverrides.size > 0) {
            if (mapProfileEnabled) console.log(
                `[SdMapDataLoader] Received ${locOverrides.size} loc overrides for map (${mapX},${mapY})`,
            );
            state.sceneBuilder.clearLocOverrides();
            for (const [key, overrideValue] of locOverrides.entries()) {
                const newId = overrideValue.newId | 0;
                const newRotation =
                    typeof overrideValue.newRotation === "number"
                        ? overrideValue.newRotation & 0x3
                        : undefined;
                const moveToX =
                    typeof overrideValue.moveToX === "number" &&
                    Number.isFinite(overrideValue.moveToX)
                        ? overrideValue.moveToX | 0
                        : undefined;
                const moveToY =
                    typeof overrideValue.moveToY === "number" &&
                    Number.isFinite(overrideValue.moveToY)
                        ? overrideValue.moveToY | 0
                        : undefined;
                const seqId =
                    typeof overrideValue.seqId === "number" && Number.isFinite(overrideValue.seqId)
                        ? overrideValue.seqId | 0
                        : undefined;
                const seqRandomStart =
                    typeof overrideValue.seqRandomStart === "boolean"
                        ? overrideValue.seqRandomStart
                        : undefined;
                const matchType =
                    typeof overrideValue.matchType === "number" &&
                    Number.isFinite(overrideValue.matchType)
                        ? overrideValue.matchType | 0
                        : undefined;
                const matchRotation =
                    typeof overrideValue.matchRotation === "number" &&
                    Number.isFinite(overrideValue.matchRotation)
                        ? overrideValue.matchRotation & 0x3
                        : undefined;
                if (mapProfileEnabled) console.log(`[SdMapDataLoader] Processing override: ${key} -> ${newId}`);
                const parts = key.split(",");
                if (parts.length === 4 || parts.length === 5) {
                    const worldX = parseInt(parts[0]);
                    const worldY = parseInt(parts[1]);
                    const level = parseInt(parts[2]);
                    const oldId = parseInt(parts[3]);

                    // Convert world coordinates to scene coordinates
                    const sceneX = worldX - baseX;
                    const sceneY = worldY - baseY;
                    const moveToSceneX =
                        moveToX !== undefined ? (moveToX | 0) - (baseX | 0) : undefined;
                    const moveToSceneY =
                        moveToY !== undefined ? (moveToY | 0) - (baseY | 0) : undefined;

                    if (mapProfileEnabled) console.log(
                        `[SdMapDataLoader] Converted world (${worldX},${worldY}) to scene (${sceneX},${sceneY}), baseX=${baseX}, baseY=${baseY}`,
                    );

                    state.sceneBuilder.setLocOverride(
                        sceneX,
                        sceneY,
                        level,
                        oldId,
                        newId,
                        newRotation,
                        moveToSceneX,
                        moveToSceneY,
                        seqId,
                        seqRandomStart,
                        matchType,
                        matchRotation,
                    );
                }
            }
        } else {
            state.sceneBuilder.clearLocOverrides();
        }

        // Apply loc spawns (locs not present in base map data, e.g. fires on empty ground)
        if (locSpawns && locSpawns.size > 0) {
            state.sceneBuilder.clearLocSpawns();
            for (const [key, spawnValue] of locSpawns.entries()) {
                const parts = key.split(",");
                if (parts.length < 3) continue;
                const worldX = parseInt(parts[0]);
                const worldY = parseInt(parts[1]);
                const level = parseInt(parts[2]);
                const sceneX = worldX - baseX;
                const sceneY = worldY - baseY;
                state.sceneBuilder.setLocSpawn(
                    sceneX,
                    sceneY,
                    level,
                    spawnValue.id | 0,
                    spawnValue.type as LocModelType,
                    spawnValue.rotation & 0x3,
                );
            }
        } else {
            state.sceneBuilder.clearLocSpawns();
        }

        if (terrainOverrides && terrainOverrides.size > 0) {
            state.sceneBuilder.clearTerrainOverrides();
            for (const [key, overrideValue] of terrainOverrides.entries()) {
                const parts = key.split(",");
                if (parts.length !== 3) continue;
                const worldX = parseInt(parts[0]);
                const worldY = parseInt(parts[1]);
                const level = parseInt(parts[2]);
                const sceneX = worldX - baseX;
                const sceneY = worldY - baseY;
                state.sceneBuilder.setTerrainOverride(sceneX, sceneY, level, {
                    underlay:
                        typeof overrideValue.underlay === "number"
                            ? overrideValue.underlay | 0
                            : undefined,
                    overlay:
                        typeof overrideValue.overlay === "number"
                            ? overrideValue.overlay | 0
                            : undefined,
                    shape:
                        typeof overrideValue.shape === "number"
                            ? overrideValue.shape | 0
                            : undefined,
                    rotation:
                        typeof overrideValue.rotation === "number"
                            ? overrideValue.rotation & 0x3
                            : undefined,
                    renderFlags:
                        typeof overrideValue.renderFlags === "number"
                            ? overrideValue.renderFlags & 0xff
                            : undefined,
                });
            }
        } else {
            state.sceneBuilder.clearTerrainOverrides();
        }

        if (mapProfileEnabled) console.time(`build scene ${mapX},${mapY}`);
        let scene: Scene;
        // Non-door loc reloads still merge adjoining scenery normals. Loading each wall
        // as an independent entity made the castle look tiled after a rope was added.
        const locLoadType = shouldLoadDoorOnly || minimapOnly ? LocLoadType.NO_MODELS : LocLoadType.MODELS;
        if (instanceInput) {
            scene = await build.run(state.sceneBuilder.buildInstanceSceneSteps(
                instanceInput.templateChunks,
                baseX,
                baseY,
                INSTANCE_SIZE,
                INSTANCE_SIZE,
                smoothTerrain,
                locLoadType,
            ));
        } else {
            scene = await build.run(state.sceneBuilder.buildSceneSteps(
                baseX,
                baseY,
                mapSize,
                mapSize,
                smoothTerrain,
                locLoadType,
            ));
        }
        // Inject extra locs (from LOC_ADD_CHANGE) into the built scene
        if (extraLocsInput && extraLocsInput.length > 0) {
            for (const loc of extraLocsInput) {
                const sceneX = loc.x - baseX;
                const sceneY = loc.y - baseY;
                if (
                    sceneX > 0 &&
                    sceneY > 0 &&
                    sceneX < scene.sizeX - 1 &&
                    sceneY < scene.sizeY - 1
                ) {
                    // A LOC_ANIM on an added loc (such as a boat's salvaging hook) is an
                    // override keyed by the loc's own tile and id.
                    const animated = locOverrides?.get(`${loc.x},${loc.y},${loc.level},${loc.id}`);
                    state.sceneBuilder.addLocToBuiltScene(
                        scene,
                        loc.level,
                        sceneX,
                        sceneY,
                        loc.id,
                        loc.shape,
                        loc.rotation,
                        locLoadType,
                        typeof animated?.seqId === "number" ? animated.seqId : undefined,
                        animated?.seqRandomStart,
                        loc.renderOffset,
                    );
                }
            }
            // Dynamic locs are added after SceneBuilder's normal lighting pass.
            // Light them before extracting render geometry so merge-normal locs
            // are converted from ModelData to Model.
            if (!minimapOnly) scene.light(textureLoader, -50, -10, -50);
        }
        if (mapProfileEnabled) console.timeEnd(`build scene ${mapX},${mapY}`);
        // Sparse model misses return undefined; wait before packing a scene we'll discard.
        if (state.js5?.store.missCount !== sparseMissesBefore) {
            if (mapProfileEnabled) console.timeEnd(`load map ${mapX},${mapY}`);
            return { data: undefined, transferables: [] };
        }

        if (minimapOnly) {
            const level = minimapLevel ?? -1;
            if (!Number.isInteger(level) || level < 0 || level >= Scene.MAX_LEVELS) {
                throw new Error("Invalid minimap floor");
            }
            const minimapBlobs: Blob[] = new Array(Scene.MAX_LEVELS);
            minimapBlobs[level] = typeof OffscreenCanvas !== "undefined"
                ? await loadMinimapBlob(state.minimapImageRenderer, scene, level, usedBorderSize)
                : transparentPng1x1();
            if (mapProfileEnabled) console.timeEnd(`load map ${mapX},${mapY}`);
            return { data: { mapX, mapY, minimapBlobs }, transferables: [] };
        }

        this.init();
        const textureIds = textureLoader.getTextureIds().filter((id) => textureLoader.isSd(id)).slice(0, 2047);
        const textureIdIndexMap = new Map(textureIds.map((id, index) => [id, index + 1]));

        // Terrain does not change for LOC_ADD_CHANGE packets. Keep it in the
        // primary mesh and put mutable non-door locs in their own mesh.
        const sceneBuf = new SceneBuffer(textureLoader, textureIdIndexMap, 100000, false, hdMaterials, roofCutawayGeometry);
        const locSceneBuf = new SceneBuffer(textureLoader, textureIdIndexMap, 100000, false, hdMaterials, roofCutawayGeometry);
        const doorSceneBuf = new SceneBuffer(textureLoader, textureIdIndexMap, 20000, false, hdMaterials, roofCutawayGeometry);
        locSceneBuf.setHeightBounds(scene);
        doorSceneBuf.setHeightBounds(scene);
        const coreSize = isInstance ? INSTANCE_SIZE : Scene.MAP_SQUARE_SIZE;
        const templateChunks = instanceInput?.templateChunks;
        const faceProfileAt = hdMaterials ? createHdLocFaceProfileResolver(baseX, baseY, templateChunks) : undefined;

        const groundColorAt = hdMaterials ? (id: number, x: number, y: number, plane: number) => {
            if (!hasHdGroundObjectColor(id)) return undefined;
            const tile = scene.tiles[plane]?.[x]?.[y];
            const demoted = scene.tiles[plane - 1]?.[x]?.[y];
            const model = [tile, tile?.linkedBelow, demoted].find(candidate => candidate?.originalLevel === plane)?.tileModel;
            const source = templateChunks && resolveInstanceSourceTile(templateChunks, x, y, plane);
            return source ? hdGroundObjectColor(id, model, ...source)
                : hdGroundObjectColor(id, model, baseX + x, baseY + y, plane);
        } : undefined;
        const sceneLocs = getSceneLocs(
            locTypeLoader,
            scene,
            usedBorderSize,
            maxLevel,
            coreSize,
            usedBorderSize,
            faceProfileAt,
            roofCutawayGeometry,
            weatherGround && !farOnly && !overrideRenderPos,
        );
        const sceneModels: SceneModel[] = [];
        const doorSceneModels: SceneModel[] = [];
        const visibilityOf = baseLocVisibility(sceneryVariants, baseX, baseY);
        let itemSurfaces: VariantItemSurface[] | undefined;
        const waterBearingLocs: WeatherTopModel[] | undefined =
            weatherGround && !farOnly && !shouldLoadDoorOnly && !overrideRenderPos ? [] : undefined;
        if (!shouldLoadDoorOnly) {
            for (const locModel of sceneLocs.locs) {
                if (locModel.hdGroundTile) {
                    const [x, y] = locModel.hdGroundTile;
                    locModel.hdGroundColor = groundColorAt?.(locModel.interactId, x, y, locModel.level);
                }
                locModel.visibility = visibilityOf(locModel.sourceLoc, locModel.level);
                const locType = locTypeLoader.load(locModel.interactId);
                if (!locModel.visibility && isDoorLocType(locType)) {
                    doorSceneModels.push(locModel);
                } else {
                    sceneModels.push(locModel);
                }
            }
        }
        for (const loc of sceneLocs.locEntities) loc.visibility = visibilityOf(loc.sceneLoc, loc.entity.level);
        if (sceneryVariants && !shouldLoadDoorOnly) {
            const alternate = alternateSceneLocs(state, scene, sceneryVariants.layouts, baseX, baseY,
                usedBorderSize, coreSize, maxLevel, weatherGround && !farOnly && !overrideRenderPos);
            sceneModels.push(...alternate.locs);
            sceneLocs.locEntities.push(...alternate.locEntities);
            const baseSurfaces = sceneryItemSurfaces(scene, usedBorderSize, coreSize, visibilityOf);
            const affected = new Set([...baseSurfaces.filter(row => row.visibility), ...alternate.surfaces]
                .map(({x, y, plane}) => (plane << 12) | (y << 6) | x));
            itemSurfaces = baseSurfaces.filter(({x, y, plane}) => affected.has((plane << 12) | (y << 6) | x));
            itemSurfaces.push(...alternate.surfaces);
        }
        // Split as addLocEntities draws them: a multiloc by the variant it shows.
        const isDoorEntity = (loc: SceneLocEntity) =>
            !loc.visibility && isDoorLoc(locTypeLoader.load(loc.interactId), varManager, locTypeLoader);
        const locEntities = shouldLoadDoorOnly
            ? sceneLocs.locEntities.filter(isDoorEntity)
            : shouldLoadLocOnly
              ? sceneLocs.locEntities.filter((loc) => !isDoorEntity(loc))
              : sceneLocs.locEntities;

        // Create loc animated groups and add transformed locs
        const locAnimatedGroups = addLocEntities(
            state.sceneBuilder.centerLocHeightWithSize,
            locModelLoader,
            varManager,
            scene,
            sceneModels,
            doorSceneModels,
            locSceneBuf,
            locEntities,
            smoothLocAnimations,
            smoothLocAnimationSteps,
            farOnly,
            groundColorAt,
            faceProfileAt,
            waterBearingLocs,
        );

        // Npcs

        let npcInstances: NpcInstance[] = [];
        if (!shouldLoadPartial && loadNpcs) {
            npcInstances = squareNpcInstances(state.npcInstances, mapX, mapY, maxLevel);
        }
        if (!shouldLoadPartial && extraNpcsInput) {
            for (const npc of extraNpcsInput) {
                npcInstances.push({
                    typeId: npc.id,
                    x: npc.x,
                    y: npc.y,
                    level: npc.level,
                });
            }
        }
        const { npcSceneBuf, npcs } = shouldLoadPartial
            ? { npcSceneBuf: new SceneBuffer(textureLoader, textureIdIndexMap, 1, true), npcs: [] }
            : buildNpcGeometry(
                  npcModelLoader,
                  basTypeLoader,
                  textureLoader,
                  textureIdIndexMap,
                  npcInstances,
                  renderPosX != null
                      ? Math.floor(renderPosX * Scene.MAP_SQUARE_SIZE)
                      : mapX * Scene.MAP_SQUARE_SIZE,
                  renderPosY != null
                      ? Math.floor(renderPosY * Scene.MAP_SQUARE_SIZE)
                      : mapY * Scene.MAP_SQUARE_SIZE,
              );

        // A late animation/NPC miss makes every packed output from this pass disposable.
        if (state.js5?.store.missCount !== sparseMissesBefore) {
            if (mapProfileEnabled) console.timeEnd(`load map ${mapX},${mapY}`);
            return { data: undefined, transferables: [] };
        }

        if (!shouldLoadPartial) {
            await build.run(sceneBuf.addTerrainSteps(scene, usedBorderSize, maxLevel, coreSize, usedBorderSize, farOnly));
        }

        if (!shouldLoadDoorOnly) {
            const groups = sceneryVariants ? partitionSceneryModels(sceneModels) : undefined;
            const sharedModels = groups?.shared ?? sceneModels;
            // Seed the initial square too: its first tree/stall change must already find chunks.
            const chunkCache = getSceneChunkCache(state);
            await build.run(!isInstance && !farOnly && !minimapOnly && !overrideRenderPos
                ? addSceneModelsByChunk(
                    this.modelHashBuf!,
                    textureLoader,
                    locSceneBuf,
                    sharedModels,
                    minimizeDrawCalls,
                    chunkCache,
                    getMapSquareId(mapX, mapY),
                    weatherGround,
                )
                : addSceneModels(
                    this.modelHashBuf!,
                    textureLoader,
                    locSceneBuf,
                    sharedModels,
                    minimizeDrawCalls,
                    false,
                    farOnly,
                    weatherGround,
                ));
            for (const models of groups?.variants ?? []) {
                await build.run(locSceneBuf.addSceneryVariant(models[0].visibility!, addSceneModels(
                    this.modelHashBuf!, textureLoader, locSceneBuf, models, minimizeDrawCalls, false, farOnly, weatherGround,
                )));
            }
        }
        if (!shouldLoadLocOnly && !farOnly) {
            await build.run(addSceneModels(
                this.modelHashBuf!,
                textureLoader,
                doorSceneBuf,
                doorSceneModels,
                minimizeDrawCalls,
                false,
                false,
                weatherGround,
            ));
        }

        if (hdMaterials && !shouldLoadPartial && !overrideRenderPos) {
            const insideGapArea = hdTerrainGapFilter(baseX, baseY, mapSize, mapSize, instanceInput?.templateChunks);
            if (insideGapArea) {
                const opaqueLocs = farOnly ? locSceneBuf.drawCommandsLod : locSceneBuf.drawCommands;
                await build.run(sceneBuf.addTerrainGapSteps(scene, usedBorderSize, coreSize, farOnly,
                    insideGapArea, [...opaqueLocs, ...doorSceneBuf.drawCommands]));
            }
        }

        // Animated locs
        const locsAnimated = shouldLoadDoorOnly
            ? []
            : locSceneBuf.addLocAnimatedGroups(locAnimatedGroups);
        if (mapProfileEnabled) console.log(`animated locs: ${locsAnimated.length}`);

        // Build per-level CSR mappings of loc IDs per interior tile (64x64 region) at tile origin.
        // We only include object IDs for origins (e.g., loc.startX/startY matches the tile) and direct
        // wall/wallDecoration/floorDecoration anchored at that tile.
        const TILE_SIZE = isInstance ? INSTANCE_SIZE : Scene.MAP_SQUARE_SIZE;
        const interiorMin = usedBorderSize;
        const interiorMaxX = usedBorderSize + TILE_SIZE - 1;
        const interiorMaxY = usedBorderSize + TILE_SIZE - 1;

        const tilePresenceByLevel: Uint8Array[] = Array.from({ length: Scene.MAX_LEVELS }, () => new Uint8Array(TILE_SIZE * TILE_SIZE));
        const tileLocOffsetsByLevel: Uint32Array[] = new Array(Scene.MAX_LEVELS);
        const tileLocIdsByLevel: Int32Array[] = new Array(Scene.MAX_LEVELS);
        const tileLocTypeRotByLevel: Uint8Array[] = new Array(Scene.MAX_LEVELS);
        const bridgeSurfaceFlags: Uint8Array[][] = new Array(Scene.MAX_LEVELS);

        for (let lvl = 0; lvl < Scene.MAX_LEVELS; lvl++) {
            // First pass: collect arrays per tile, then flatten.
            // Each entry keeps ID + packed modelType/rotation from SceneLoc.flags.
            const perTileIds: number[][] = new Array(TILE_SIZE * TILE_SIZE);
            const perTileTypeRots: number[][] = new Array(TILE_SIZE * TILE_SIZE);
            for (let ty = 0; ty < TILE_SIZE; ty++) {
                for (let tx = 0; tx < TILE_SIZE; tx++) {
                    const sceneX = interiorMin + tx;
                    const sceneY = interiorMin + ty;
                    const tile = scene.tiles[lvl][sceneX]?.[sceneY];
                    tilePresenceByLevel[lvl][ty * TILE_SIZE + tx] = tile ? 1 : 0;
                    const ids: number[] = [];
                    const typeRots: number[] = [];
                    const pushLoc = (id: number, flags: number): void => {
                        const locId = id | 0;
                        // Loc id 0 is a real loc (a multiloc, rebuilt when its varp changes).
                        if (!(locId >= 0)) return;
                        const packedTypeRot =
                            ((((flags | 0) >> 6) & 0x3) << 6) | ((flags | 0) & 0x3f);
                        const packed = packedTypeRot & 0xff;
                        for (let i = 0; i < ids.length; i++) {
                            if ((ids[i] | 0) === locId && (typeRots[i] | 0) === packed) {
                                return;
                            }
                        }
                        ids.push(locId);
                        typeRots.push(packed);
                    };
                    if (tile) {
                        // Wall
                        if (tile.wall) {
                            try {
                                const wid = getIdFromTag(tile.wall.tag) | 0;
                                pushLoc(wid, tile.wall.flags | 0);
                            } catch {}
                        }
                        // Wall decoration
                        if (tile.wallDecoration) {
                            try {
                                const did = getIdFromTag(tile.wallDecoration.tag) | 0;
                                pushLoc(did, tile.wallDecoration.flags | 0);
                            } catch {}
                        }
                        // Floor decoration
                        if (tile.floorDecoration) {
                            try {
                                const fid = getIdFromTag(tile.floorDecoration.tag) | 0;
                                pushLoc(fid, tile.floorDecoration.flags | 0);
                            } catch {}
                        }
                        // Locs (filter to origin at this tile)
                        for (const loc of tile.locs) {
                            if (loc.startX === sceneX && loc.startY === sceneY) {
                                try {
                                    const lid = getIdFromTag(loc.tag) | 0;
                                    pushLoc(lid, loc.flags | 0);
                                } catch {}
                            }
                        }
                    }
                    const idx = ty * TILE_SIZE + tx;
                    perTileIds[idx] = ids;
                    perTileTypeRots[idx] = typeRots;
                }
            }
            // Flatten to CSR
            const offsets = new Uint32Array(TILE_SIZE * TILE_SIZE + 1);
            let total = 0;
            for (let i = 0; i < TILE_SIZE * TILE_SIZE; i++) {
                offsets[i] = total;
                total += perTileIds[i].length;
            }
            offsets[TILE_SIZE * TILE_SIZE] = total;
            const ids = new Int32Array(total);
            const typeRots = new Uint8Array(total);
            let p = 0;
            for (let i = 0; i < TILE_SIZE * TILE_SIZE; i++) {
                const arrIds = perTileIds[i];
                const arrTypeRots = perTileTypeRots[i];
                for (let j = 0; j < arrIds.length; j++) {
                    ids[p] = arrIds[j] | 0;
                    typeRots[p] = (arrTypeRots[j] | 0) & 0xff;
                    p++;
                }
            }
            tileLocOffsetsByLevel[lvl] = offsets;
            tileLocIdsByLevel[lvl] = ids;
            tileLocTypeRotByLevel[lvl] = typeRots;
            const levelBridgeFlags: Uint8Array[] = new Array(scene.sizeX);
            for (let x = 0; x < scene.sizeX; x++) {
                const column = new Uint8Array(scene.sizeY);
                for (let y = 0; y < scene.sizeY; y++) {
                    const tile = scene.tiles[lvl][x]?.[y];
                    column[y] = isBridgeSurfaceTile(tile) ? 1 : 0;
                }
                levelBridgeFlags[x] = column;
            }
            bridgeSurfaceFlags[lvl] = levelBridgeFlags;
        }

        // Draw ranges

        // Normal (merged)
        const drawRanges = sceneBuf.drawCommands.map(cmd => sceneBuf.createDrawRange(cmd));
        const drawRangesPlanes = new Uint8Array(
            sceneBuf.drawCommands.map((cmd) => {
                const planeCull = cmd.instances[0].planeCullLevel ?? cmd.instances[0].level;
                return planeCull;
            }),
        );
        const drawRangesAlpha = sceneBuf.drawCommandsAlpha.map(cmd => sceneBuf.createDrawRange(cmd));
        const drawRangesAlphaPlanes = new Uint8Array(
            sceneBuf.drawCommandsAlpha.map(
                (cmd) => cmd.instances[0].planeCullLevel ?? cmd.instances[0].level,
            ),
        );

        if (mapProfileEnabled) console.log(
            `draw ranges: ${drawRanges.length}, alpha: ${drawRangesAlpha.length}`,
            mapX,
            mapY,
        );

        // Lod (merged)
        const drawRangesLod = sceneBuf.drawCommandsLod.map(cmd => sceneBuf.createDrawRange(cmd));
        const drawRangesLodPlanes = new Uint8Array(
            sceneBuf.drawCommandsLod.map(
                (cmd) => cmd.instances[0].planeCullLevel ?? cmd.instances[0].level,
            ),
        );
        const drawRangesLodAlpha = sceneBuf.drawCommandsLodAlpha.map(cmd => sceneBuf.createDrawRange(cmd));
        const drawRangesLodAlphaPlanes = new Uint8Array(
            sceneBuf.drawCommandsLodAlpha.map(
                (cmd) => cmd.instances[0].planeCullLevel ?? cmd.instances[0].level,
            ),
        );

        if (mapProfileEnabled) console.log(
            `draw ranges lod: ${drawRangesLod.length}, alpha: ${drawRangesLodAlpha.length}`,
            mapX,
            mapY,
        );

        // Interact (non merged)
        const drawRangesInteract = sceneBuf.drawCommandsInteract.map(cmd => sceneBuf.createDrawRange(cmd));
        const drawRangesInteractPlanes = new Uint8Array(
            sceneBuf.drawCommandsInteract.map(
                (cmd) => cmd.instances[0].planeCullLevel ?? cmd.instances[0].level,
            ),
        );
        const drawRangesInteractAlpha = sceneBuf.drawCommandsInteractAlpha.map(cmd => sceneBuf.createDrawRange(cmd));
        const drawRangesInteractAlphaPlanes = new Uint8Array(
            sceneBuf.drawCommandsInteractAlpha.map(
                (cmd) => cmd.instances[0].planeCullLevel ?? cmd.instances[0].level,
            ),
        );

        if (mapProfileEnabled) console.log(`draw ranges interact: ${drawRangesInteract.length}`, mapX, mapY);

        // Interact Lod (non merged)
        const drawRangesInteractLod = sceneBuf.drawCommandsInteractLod.map(cmd => sceneBuf.createDrawRange(cmd));
        const drawRangesInteractLodPlanes = new Uint8Array(
            sceneBuf.drawCommandsInteractLod.map(
                (cmd) => cmd.instances[0].planeCullLevel ?? cmd.instances[0].level,
            ),
        );
        const drawRangesInteractLodAlpha = sceneBuf.drawCommandsInteractLodAlpha.map(cmd => sceneBuf.createDrawRange(cmd));
        const drawRangesInteractLodAlphaPlanes = new Uint8Array(
            sceneBuf.drawCommandsInteractLodAlpha.map(
                (cmd) => cmd.instances[0].planeCullLevel ?? cmd.instances[0].level,
            ),
        );

        const doorDrawRanges = doorSceneBuf.drawCommands.map(cmd => doorSceneBuf.createDrawRange(cmd));
        const doorDrawRangesPlanes = new Uint8Array(
            doorSceneBuf.drawCommands.map(
                (cmd) => cmd.instances[0].planeCullLevel ?? cmd.instances[0].level,
            ),
        );
        const doorDrawRangesAlpha = doorSceneBuf.drawCommandsAlpha.map(cmd => doorSceneBuf.createDrawRange(cmd));
        const doorDrawRangesAlphaPlanes = new Uint8Array(
            doorSceneBuf.drawCommandsAlpha.map(
                (cmd) => cmd.instances[0].planeCullLevel ?? cmd.instances[0].level,
            ),
        );
        const doorDrawRangesLod = doorSceneBuf.drawCommandsLod.map(cmd => doorSceneBuf.createDrawRange(cmd));
        const doorDrawRangesLodPlanes = new Uint8Array(
            doorSceneBuf.drawCommandsLod.map(
                (cmd) => cmd.instances[0].planeCullLevel ?? cmd.instances[0].level,
            ),
        );
        const doorDrawRangesLodAlpha = doorSceneBuf.drawCommandsLodAlpha.map(cmd => doorSceneBuf.createDrawRange(cmd));
        const doorDrawRangesLodAlphaPlanes = new Uint8Array(
            doorSceneBuf.drawCommandsLodAlpha.map(
                (cmd) => cmd.instances[0].planeCullLevel ?? cmd.instances[0].level,
            ),
        );
        const doorDrawRangesInteract = doorSceneBuf.drawCommandsInteract.map(cmd => doorSceneBuf.createDrawRange(cmd));
        const doorDrawRangesInteractPlanes = new Uint8Array(
            doorSceneBuf.drawCommandsInteract.map(
                (cmd) => cmd.instances[0].planeCullLevel ?? cmd.instances[0].level,
            ),
        );
        const doorDrawRangesInteractAlpha = doorSceneBuf.drawCommandsInteractAlpha.map(cmd => doorSceneBuf.createDrawRange(cmd));
        const doorDrawRangesInteractAlphaPlanes = new Uint8Array(
            doorSceneBuf.drawCommandsInteractAlpha.map(
                (cmd) => cmd.instances[0].planeCullLevel ?? cmd.instances[0].level,
            ),
        );
        const doorDrawRangesInteractLod = doorSceneBuf.drawCommandsInteractLod.map(cmd => doorSceneBuf.createDrawRange(cmd));
        const doorDrawRangesInteractLodPlanes = new Uint8Array(
            doorSceneBuf.drawCommandsInteractLod.map(
                (cmd) => cmd.instances[0].planeCullLevel ?? cmd.instances[0].level,
            ),
        );
        const doorDrawRangesInteractLodAlpha = doorSceneBuf.drawCommandsInteractLodAlpha.map(
            (cmd) => doorSceneBuf.createDrawRange(cmd),
        );
        const doorDrawRangesInteractLodAlphaPlanes = new Uint8Array(
            doorSceneBuf.drawCommandsInteractLodAlpha.map(
                (cmd) => cmd.instances[0].planeCullLevel ?? cmd.instances[0].level,
            ),
        );

        // Model info textures
        const modelTextureData = sceneBuf.createModelInfoTextureData(sceneBuf.drawCommands);
        const modelTextureDataAlpha = sceneBuf.createModelInfoTextureData(sceneBuf.drawCommandsAlpha);

        const modelTextureDataLod = sceneBuf.createModelInfoTextureData(sceneBuf.drawCommandsLod);
        const modelTextureDataLodAlpha = sceneBuf.createModelInfoTextureData(sceneBuf.drawCommandsLodAlpha);

        const modelTextureDataInteract = sceneBuf.createModelInfoTextureData(sceneBuf.drawCommandsInteract);
        const modelTextureDataInteractAlpha = sceneBuf.createModelInfoTextureData(
            sceneBuf.drawCommandsInteractAlpha);

        const modelTextureDataInteractLod = sceneBuf.createModelInfoTextureData(
            sceneBuf.drawCommandsInteractLod);
        const modelTextureDataInteractLodAlpha = sceneBuf.createModelInfoTextureData(
            sceneBuf.drawCommandsInteractLodAlpha);

        const doorModelTextureData = doorSceneBuf.createModelInfoTextureData(doorSceneBuf.drawCommands);
        const doorModelTextureDataAlpha = doorSceneBuf.createModelInfoTextureData(
            doorSceneBuf.drawCommandsAlpha);

        const doorModelTextureDataLod = doorSceneBuf.createModelInfoTextureData(doorSceneBuf.drawCommandsLod);
        const doorModelTextureDataLodAlpha = doorSceneBuf.createModelInfoTextureData(
            doorSceneBuf.drawCommandsLodAlpha);

        const doorModelTextureDataInteract = doorSceneBuf.createModelInfoTextureData(
            doorSceneBuf.drawCommandsInteract);
        const doorModelTextureDataInteractAlpha = doorSceneBuf.createModelInfoTextureData(
            doorSceneBuf.drawCommandsInteractAlpha);

        const doorModelTextureDataInteractLod = doorSceneBuf.createModelInfoTextureData(
            doorSceneBuf.drawCommandsInteractLod);
        const doorModelTextureDataInteractLodAlpha = doorSceneBuf.createModelInfoTextureData(
            doorSceneBuf.drawCommandsInteractLodAlpha);

        const locGeometry = buildLocGeometryData(locSceneBuf);

        const heightMapTextureData = shouldLoadPartial
            ? new Int16Array(0)
            : loadHeightMapTextureData(scene);
        const waterMaskTextureData = shouldLoadPartial
            ? new Uint8Array(0)
            : loadWaterMaskTextureData(scene);
        const terrainPickData = shouldLoadPartial || farOnly
            ? {
                  tileOffsets: new Uint32Array(0),
                  vertices: new Float32Array(0),
                  planes: new Uint8Array(0),
              }
            : buildTerrainPickData(scene, usedBorderSize, maxLevel, coreSize, usedBorderSize);

        const vertices = sceneBuf.vertexBuf.byteArray().slice();
        const indices = sceneBuf.indices.slice();
        const doorVertices = doorSceneBuf.vertexBuf.byteArray().slice();
        const doorIndices = doorSceneBuf.indices.slice();
        const npcVertices = npcSceneBuf.vertexBuf.byteArray().slice();
        const npcIndices = npcSceneBuf.indices.slice();

        const minimapBlobs: Blob[] = shouldLoadPartial ? [] : new Array(Scene.MAX_LEVELS);
        if (!shouldLoadPartial && !farOnly) {
            const levels = minimapLevel === undefined || isInstance || overrideRenderPos
                ? [0, 1, 2, 3] : [Math.max(0, Math.min(Scene.MAX_LEVELS - 1, minimapLevel | 0))];
            if (typeof OffscreenCanvas !== "undefined") {
                for (const level of levels) {
                    minimapBlobs[level] = await loadMinimapBlob(
                        state.minimapImageRenderer,
                        scene,
                        level,
                        usedBorderSize,
                    );
                }
            } else {
                const transparent = transparentPng1x1();
                for (const level of levels) {
                    minimapBlobs[level] = transparent;
                }
            }
        }

        // Extract dynamic minimap icons for ordinary loc changes as well. The
        // raster minimap image remains static on partial updates, but map
        // function icons need to appear/disappear with their locs.
        const minimapIcons: MinimapIcon[][] = shouldLoadDoorOnly
            ? []
            : new Array(Scene.MAX_LEVELS);
        const worldMapIcons: MinimapIcon[][] = shouldLoadDoorOnly
            ? []
            : new Array(Scene.MAX_LEVELS);
        if (!shouldLoadDoorOnly) {
            const mapFunctionToSprite = createMapFunctionResolver(state);
            for (let level = 0; level < Scene.MAX_LEVELS; level++) {
                minimapIcons[level] = extractMinimapIcons(
                    scene,
                    state.locTypeLoader,
                    state.varManager,
                    usedBorderSize,
                    level,
                    mapFunctionToSprite,
                );
                worldMapIcons[level] = extractWorldMapIcons(
                    scene,
                    state.locTypeLoader,
                    state.varManager,
                    usedBorderSize,
                    level,
                    mapFunctionToSprite,
                );
            }
        }

        const loadedTextures = new Map<number, Int32Array>();
        const usedTextureIds = new Set<number>();
        if (!shouldLoadDoorOnly) {
            for (const textureId of sceneBuf.usedTextureIds) {
                if (!loadedTextureIds.has(textureId)) {
                    try {
                        const pixels = textureLoader.getPixelsArgb(textureId, 128, true, 1.0);
                        loadedTextures.set(textureId, pixels);
                    } catch (e) {
                        console.warn(
                            `SdMapDataLoader: failed to load primary texture ${textureId}`,
                            e,
                        );
                    }
                }
                usedTextureIds.add(textureId);
            }
            for (const textureId of locSceneBuf.usedTextureIds) {
                if (!loadedTextureIds.has(textureId) && !loadedTextures.has(textureId)) {
                    try {
                        const pixels = textureLoader.getPixelsArgb(textureId, 128, true, 1.0);
                        loadedTextures.set(textureId, pixels);
                    } catch (e) {
                        console.warn(`SdMapDataLoader: failed to load loc texture ${textureId}`, e);
                    }
                }
                usedTextureIds.add(textureId);
            }
        }
        for (const textureId of doorSceneBuf.usedTextureIds) {
            if (!loadedTextureIds.has(textureId) && !loadedTextures.has(textureId)) {
                try {
                    const pixels = textureLoader.getPixelsArgb(textureId, 128, true, 1.0);
                    loadedTextures.set(textureId, pixels);
                } catch (e) {
                    console.warn(`SdMapDataLoader: failed to load door texture ${textureId}`, e);
                }
            }
            usedTextureIds.add(textureId);
        }
        if (!shouldLoadPartial) {
            for (const textureId of npcSceneBuf.usedTextureIds) {
                if (!loadedTextureIds.has(textureId) && !loadedTextures.has(textureId)) {
                    try {
                        const pixels = textureLoader.getPixelsArgb(textureId, 128, true, 1.0);
                        loadedTextures.set(textureId, pixels);
                    } catch (e) {
                        console.warn(`SdMapDataLoader: failed to load NPC texture ${textureId}`, e);
                    }
                }
                usedTextureIds.add(textureId);
            }
        }

        const objSurfaceHeights = collectObjSurfaceHeights(scene);
        const weatherObjectTops = waterBearingLocs
            ? await build.run(buildWeatherObjectTops([...sceneModels, ...waterBearingLocs], coreSize, textureLoader,
                { scene, border: usedBorderSize, maxLevel }))
            : undefined;
        if (mapProfileEnabled) console.timeEnd(`load map ${mapX},${mapY}`);

        const transferables = [
            ...objSurfaceHeights.flat().map((buf) => buf.buffer),
            ...(weatherObjectTops ? [weatherObjectTops.cells.buffer, weatherObjectTops.samples.buffer,
                weatherObjectTops.terrainWaterTiles.buffer] : []),
            ...(weatherObjectTops?.sceneryEdges ? [weatherObjectTops.sceneryEdges.buffer] : []),
            ...(weatherObjectTops?.terrainSurfacePlanes ? [weatherObjectTops.terrainSurfacePlanes.buffer] : []),
            ...(weatherObjectTops?.terrainPartialPlanes ? [weatherObjectTops.terrainPartialPlanes.buffer] : []),
            ...(weatherObjectTops?.terrainRoofCoverage ? [weatherObjectTops.terrainRoofCoverage.buffer] : []),
            ...(weatherObjectTops?.sceneryRoofCoverage ? [weatherObjectTops.sceneryRoofCoverage.buffer] : []),
            ...(weatherObjectTops?.sceneryOverhangCoverage ? [weatherObjectTops.sceneryOverhangCoverage.buffer] : []),
            ...(weatherObjectTops?.terrainWallCoverage ? [weatherObjectTops.terrainWallCoverage.buffer] : []),
            ...scene.tileRenderFlags.flat().map((buf) => buf.buffer),
            ...scene.tileOverlays.flat().map((buf) => buf.buffer),
            ...(sceneBuf.groundMaterials?.flat().map((column) => column.buffer) ?? []),
            ...(sceneBuf.groundColors?.flat().map((column) => column.buffer) ?? []),
            ...scene.collisionMaps.map((map) => map.flags.buffer),
            ...Array.from(loadedTextures.values()).map((pixels) => pixels.buffer),

            vertices.buffer,
            indices.buffer,
            locGeometry.vertices.buffer,
            locGeometry.indices.buffer,
            doorVertices.buffer,
            doorIndices.buffer,
            npcVertices.buffer,
            npcIndices.buffer,
            heightMapTextureData.buffer,
            waterMaskTextureData.buffer,
            terrainPickData.tileOffsets.buffer,
            terrainPickData.vertices.buffer,
            terrainPickData.planes.buffer,

            modelTextureData.buffer,
            modelTextureDataAlpha.buffer,

            modelTextureDataLod.buffer,
            modelTextureDataLodAlpha.buffer,

            modelTextureDataInteract.buffer,
            modelTextureDataInteractAlpha.buffer,

            modelTextureDataInteractLod.buffer,
            modelTextureDataInteractLodAlpha.buffer,

            locGeometry.modelTextureData.buffer,
            locGeometry.modelTextureDataAlpha.buffer,
            locGeometry.modelTextureDataLod.buffer,
            locGeometry.modelTextureDataLodAlpha.buffer,
            locGeometry.modelTextureDataInteract.buffer,
            locGeometry.modelTextureDataInteractAlpha.buffer,
            locGeometry.modelTextureDataInteractLod.buffer,
            locGeometry.modelTextureDataInteractLodAlpha.buffer,

            doorModelTextureData.buffer,
            doorModelTextureDataAlpha.buffer,

            doorModelTextureDataLod.buffer,
            doorModelTextureDataLodAlpha.buffer,

            doorModelTextureDataInteract.buffer,
            doorModelTextureDataInteractAlpha.buffer,

            doorModelTextureDataInteractLod.buffer,
            doorModelTextureDataInteractLodAlpha.buffer,
            drawRangesPlanes.buffer,
            drawRangesAlphaPlanes.buffer,
            drawRangesLodPlanes.buffer,
            drawRangesLodAlphaPlanes.buffer,
            drawRangesInteractPlanes.buffer,
            drawRangesInteractAlphaPlanes.buffer,
            drawRangesInteractLodPlanes.buffer,
            drawRangesInteractLodAlphaPlanes.buffer,
            locGeometry.drawRangesPlanes.buffer,
            locGeometry.drawRangesAlphaPlanes.buffer,
            locGeometry.drawRangesLodPlanes.buffer,
            locGeometry.drawRangesLodAlphaPlanes.buffer,
            locGeometry.drawRangesInteractPlanes.buffer,
            locGeometry.drawRangesInteractAlphaPlanes.buffer,
            locGeometry.drawRangesInteractLodPlanes.buffer,
            locGeometry.drawRangesInteractLodAlphaPlanes.buffer,
            doorDrawRangesPlanes.buffer,
            doorDrawRangesAlphaPlanes.buffer,
            doorDrawRangesLodPlanes.buffer,
            doorDrawRangesLodAlphaPlanes.buffer,
            doorDrawRangesInteractPlanes.buffer,
            doorDrawRangesInteractAlphaPlanes.buffer,
            doorDrawRangesInteractLodPlanes.buffer,
            doorDrawRangesInteractLodAlphaPlanes.buffer,
            ...bridgeSurfaceFlags.flat().map((column) => column.buffer),
            ...tilePresenceByLevel.map((a) => a.buffer),
            ...(sceneLocs.roofLocPlanes ? [sceneLocs.roofLocPlanes.buffer] : []),
            ...tileLocOffsetsByLevel.map((a) => a.buffer),
            ...tileLocIdsByLevel.map((a) => a.buffer),
            ...tileLocTypeRotByLevel.map((a) => a.buffer),
        ];

        const totalBytes = transferables.reduce((sum, buf) => sum + buf.byteLength, 0);

        if (mapProfileEnabled) console.log(
            `total bytes: ${totalBytes} ${mapX},${mapY}`,
            usedTextureIds,
            loadedTextures.size,
        );

        const data: SdMapData = {
                mapX,
                mapY,

                cacheName: state.cache.info.name,

                maxLevel,
                loadNpcs,

                smoothTerrain,
                doorOnly,
                locOnly,
                sceneryVariants,
                sceneryItemSurfaces: itemSurfaces,

                borderSize: usedBorderSize,
                heightMapSize: mapSize,
                renderPosX,
                renderPosY,
                tileRenderFlags: scene.tileRenderFlags,
                objSurfaceHeights,
                weatherObjectTops,
                tileOverlays: scene.tileOverlays,
                groundMaterials: sceneBuf.groundMaterials,
                groundColors: sceneBuf.groundColors,
                collisionDatas: scene.collisionMaps,

                minimapBlobs,
                minimapIcons,
                worldMapIcons,

                vertexStride: sceneBuf.vertexBuf.stride,
                vertices,
                indices,
                loc: locGeometry,
                doorVertices,
                doorIndices,
                npcVertices,
                npcIndices,

                modelTextureData,
                modelTextureDataAlpha,

                modelTextureDataLod,
                modelTextureDataLodAlpha,

                modelTextureDataInteract,
                modelTextureDataInteractAlpha,

                modelTextureDataInteractLod,
                modelTextureDataInteractLodAlpha,

                doorModelTextureData,
                doorModelTextureDataAlpha,

                doorModelTextureDataLod,
                doorModelTextureDataLodAlpha,

                doorModelTextureDataInteract,
                doorModelTextureDataInteractAlpha,

                doorModelTextureDataInteractLod,
                doorModelTextureDataInteractLodAlpha,

                heightMapTextureData,
                waterMaskTextureData,
                terrainPickTileOffsets: terrainPickData.tileOffsets,
                terrainPickVertices: terrainPickData.vertices,
                terrainPickPlanes: terrainPickData.planes,

                drawRanges,
                drawRangesAlpha,
                drawRangesPlanes,
                drawRangesAlphaPlanes,

                drawRangesLod,
                drawRangesLodAlpha,
                drawRangesLodPlanes,
                drawRangesLodAlphaPlanes,

                drawRangesInteract,
                drawRangesInteractAlpha,
                drawRangesInteractPlanes,
                drawRangesInteractAlphaPlanes,

                drawRangesInteractLod,
                drawRangesInteractLodAlpha,
                drawRangesInteractLodPlanes,
                drawRangesInteractLodAlphaPlanes,

                doorDrawRanges,
                doorDrawRangesAlpha,
                doorDrawRangesPlanes,
                doorDrawRangesAlphaPlanes,

                doorDrawRangesLod,
                doorDrawRangesLodAlpha,
                doorDrawRangesLodPlanes,
                doorDrawRangesLodAlphaPlanes,

                doorDrawRangesInteract,
                doorDrawRangesInteractAlpha,
                doorDrawRangesInteractPlanes,
                doorDrawRangesInteractAlphaPlanes,

                doorDrawRangesInteractLod,
                doorDrawRangesInteractLodAlpha,
                doorDrawRangesInteractLodPlanes,
                doorDrawRangesInteractLodAlphaPlanes,

                locsAnimated,
                npcs,

                loadedTextures,

                bridgeSurfaceFlags,

                tilePresenceByLevel,
                roofLocPlanes: sceneLocs.roofLocPlanes,
                tileLocOffsetsByLevel,
                tileLocIdsByLevel,
                tileLocTypeRotByLevel,
        };
        if (farOnly) compactFarMap(data);
        return { data, transferables: farOnly ? mapTransferables(data) : transferables };
    }

    async loadNpcGeometry(
        state: WorkerState,
        {
            mapX,
            mapY,
            maxLevel,
            loadedTextureIds,
            renderBaseTile,
        }: {
            mapX: number;
            mapY: number;
            maxLevel: number;
            loadedTextureIds: Set<number>;
            /** Where the map is drawn from, when not its corner (an instance's scene base). */
            renderBaseTile?: { x: number; y: number };
        },
    ): Promise<RenderDataResult<NpcGeometryData>> {
        this.init();

        const textureLoader = state.textureLoader;
        const npcModelLoader = state.npcModelLoader;
        const basTypeLoader = state.basTypeLoader;

        let textureIds = textureLoader.getTextureIds().filter((id) => textureLoader.isSd(id));
        textureIds = textureIds.slice(0, 2047);
        const textureIdIndexMap = new Map<number, number>();
        for (let i = 0; i < textureIds.length; i++) {
            textureIdIndexMap.set(textureIds[i], i + 1);
        }

        const borderSize = 6;
        const maxPlane = Math.max(0, maxLevel | 0);
        const ownerMapId = getMapSquareId(mapX, mapY);
        const npcInstances = state.npcInstances.filter((instance) => {
            if ((instance.level | 0) > maxPlane) return false;
            return npcOwnerMapId(instance) === ownerMapId;
        });

        const { npcSceneBuf, npcs } = buildNpcGeometry(
            npcModelLoader,
            basTypeLoader,
            textureLoader,
            textureIdIndexMap,
            npcInstances,
            renderBaseTile ? renderBaseTile.x | 0 : mapX * Scene.MAP_SQUARE_SIZE,
            renderBaseTile ? renderBaseTile.y | 0 : mapY * Scene.MAP_SQUARE_SIZE,
        );

        const vertices = npcSceneBuf.vertexBuf.byteArray().slice();
        const indices = npcSceneBuf.indices.slice();

        const loadedTextures = new Map<number, Int32Array>();
        for (const textureId of npcSceneBuf.usedTextureIds) {
            if (!loadedTextureIds.has(textureId)) {
                try {
                    const pixels = textureLoader.getPixelsArgb(textureId, 128, true, 1.0);
                    loadedTextures.set(textureId, pixels);
                } catch (err) {
                    console.warn(`SdMapDataLoader: failed to load NPC texture ${textureId}`, err);
                }
            }
        }

        const transferables = [
            vertices.buffer,
            indices.buffer,
            ...Array.from(loadedTextures.values()).map((p) => p.buffer),
        ];

        return {
            data: {
                mapX,
                mapY,
                borderSize,
                npcs,
                vertices,
                indices,
                loadedTextures,
            },
            transferables,
        };
    }

    reset(): void {
        this.modelHashBuf = undefined;
    }
}
