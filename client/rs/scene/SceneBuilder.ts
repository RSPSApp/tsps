import { preparedLocSequence } from "./LocPacketAnimation";
import { finishBuild } from "../../common/utils/BuildSteps";
import {
    CHUNK_SIZE,
    INSTANCE_CHUNK_COUNT,
    INSTANCE_SIZE,
    PLANE_COUNT,
    deriveRegionsFromTemplates,
    rotateChunkX,
    rotateChunkY,
    rotateObjectChunkX,
    rotateObjectChunkY,
    unpackTemplateChunk,
} from "../../common/instance/InstanceTypes";
import { CacheInfo } from "../cache/CacheInfo";
import { FloorTypeLoader, OverlayFloorTypeLoader } from "../config/floortype/FloorTypeLoader";
import { ContourGroundInfo, LocModelLoader } from "../config/loctype/LocModelLoader";
import { LocModelType } from "../config/loctype/LocModelType";
import { defaultLocSequence, LocType } from "../config/loctype/LocType";
import { LocTypeLoader } from "../config/loctype/LocTypeLoader";
import { ByteBuffer } from "../io/ByteBuffer";
import { getMapSquareId } from "../map/MapFileIndex";
import { MapFileLoader } from "../map/MapFileLoader";
import { Model } from "../model/Model";
import { ModelData } from "../model/ModelData";

import { findModelBasinFaces, modelWaterOverlapsFloorHole } from "../model/ModelWater";
import { HSL_RGB_MAP, adjustOverlayLight, adjustUnderlayLight, packHsl } from "../util/ColorUtil";
import { generateHeight } from "../util/HeightCalc";
import { CollisionMap } from "./CollisionMap";
import { Scene } from "./Scene";
import type { SceneTile } from "./SceneTile";
import { SceneTileModel } from "./SceneTileModel";
import type { TerrainAppearanceProvider, TerrainPaint, TitleTerrainTile } from "./TerrainAppearance";
import { Entity } from "./entity/Entity";
import { EntityType, calculateEntityTag, getIdFromTag } from "./entity/EntityTag";
import { resolveLocOverrideId } from "./LocOverride";
import { LocEntity } from "./entity/LocEntity";
import { getCustomDefinitionKey, getCustomDefinitions } from "../../custom/definitions/CustomDefinitionStore";

export type TitleSceneryProvider = (mapX: number, mapZ: number, original: Int8Array) => Int8Array | undefined;
type SceneryDecoration = { id: number; position: number; rotation: number };
export type SceneryDecorationProvider = (mapX: number, mapZ: number, original: Int8Array) => readonly SceneryDecoration[] | undefined;
export interface SceneryPlacement {
    id: number;
    position: number;
    attributes: number;
}
export interface SceneryLayoutEdit {
    originals: readonly SceneryPlacement[];
    removed: readonly SceneryPlacement[];
    added: readonly SceneryPlacement[];
}
export type SceneryAppearance = ((id: number, position: number, attributes: number) => number | undefined) & {
    /** Apply each layout edit as a unit so protected locs can keep their original neighbours. */
    layout?: readonly SceneryLayoutEdit[];
};
export type SceneryAppearanceProvider =
    (mapX: number, mapZ: number, original: Int8Array) => SceneryAppearance | undefined;

function sceneryPlacementKey(id: number, position: number, attributes: number): number {
    return (id * 16384 + position) * 128 + attributes;
}

export enum LocLoadType {
    MODELS,
    NO_MODELS,
}

function readTerrainValue(buffer: ByteBuffer, newFormat: boolean, signed: boolean = false): number {
    if (newFormat) {
        return signed ? buffer.readShort() : buffer.readUnsignedShort();
    } else {
        return signed ? buffer.readByte() : buffer.readUnsignedByte();
    }
}

type TerrainOverride = {
    underlay?: number;
    overlay?: number;
    shape?: number;
    rotation?: number;
    renderFlags?: number;
};

/**
 * How deep floor holes (ladder and trapdoor openings) are drawn. The map gives those tiles
 * no floor, so without pit geometry the sky clear colour shows through the opening.
 */
const FLOOR_HOLE_DEPTH = 64;

/**
 * Pit walls stand this far outside the tile edges, beneath the neighbouring floor, so they never
 * share a plane with a trapdoor or ladder shaft's own walls on those edges (no z-fighting).
 */
const FLOOR_HOLE_WALL_OUTSET = 2;

/** How far a pit bottom stays below the lowest vertex of a shaft drawn in it. */
const FLOOR_HOLE_SHAFT_CLEARANCE = 16;

/** Surface drawn inside floor holes: the pit bottom. */
const FLOOR_HOLE_HSL = packHsl(0, 0, 0);

/** Pit walls, a touch lighter than the bottom so the rim reads as depth. */
const FLOOR_HOLE_WALL_HSL = packHsl(0, 0, 14);

export class SceneBuilder {
    static readonly BLEND_RADIUS = 5;

    private static readonly displacementX: number[] = [1, 0, -1, 0];
    private static readonly displacementY: number[] = [0, -1, 0, 1];
    private static readonly diagonalDisplacementX: number[] = [1, -1, -1, 1];
    private static readonly diagonalDisplacementY: number[] = [-1, -1, 1, 1];

    static readonly WATER_OVERLAY_ID = 5;

    newTerrainFormat: boolean;
    centerLocHeightWithSize: boolean;

    // Dynamic loc overrides: Map<"x,y,level,oldId", {newId,newRotation?,moveToX?,moveToY?,seqId?,seqRandomStart?,matchType?,matchRotation?}>
    private locOverrides: Map<
        string,
        {
            newId: number;
            newRotation?: number;
            moveToX?: number;
            moveToY?: number;
            seqId?: number;
            seqRandomStart?: boolean;
            matchType?: LocModelType;
            matchRotation?: number;
        }
    > = new Map();

    // Dynamic loc spawns: keyed by scene tile plus loc tuple, for locs not in base map data.
    private locSpawns: Map<string, { id: number; type: LocModelType; rotation: number }> =
        new Map();
    private terrainOverrides: Map<string, TerrainOverride> = new Map();
    private customLocsKey = "";
    private customLocIds = new Set<number>();

    constructor(
        readonly cacheInfo: CacheInfo,
        readonly mapFileLoader: MapFileLoader,
        readonly underlayTypeLoader: FloorTypeLoader,
        readonly overlayTypeLoader: OverlayFloorTypeLoader,
        readonly locTypeLoader: LocTypeLoader,
        readonly locModelLoader: LocModelLoader,
        readonly xteasMap: Map<number, number[]>,
        readonly terrainAppearance?: TerrainAppearanceProvider,
        readonly titleScenery?: TitleSceneryProvider,
        readonly sceneryDecorations?: SceneryDecorationProvider,
        readonly sceneryAppearance?: SceneryAppearanceProvider,
    ) {
        this.newTerrainFormat =
            this.cacheInfo.game === "oldschool" && this.cacheInfo.revision >= 209;
        this.centerLocHeightWithSize =
            this.cacheInfo.game === "oldschool" || this.cacheInfo.revision >= 465;
    }

    private sceneryAppearanceForMap(mapX: number, mapZ: number, original: Int8Array): SceneryAppearance | undefined {
        if (!this.sceneryAppearance || this.mapFileLoader.hasRegionReplacement(mapX, mapZ)) return;
        const appearance = this.sceneryAppearance(mapX, mapZ, original);
        if (!appearance) return;
        const key = getCustomDefinitionKey();
        if (key !== this.customLocsKey) {
            this.customLocsKey = key;
            this.customLocIds = new Set(getCustomDefinitions().filter(row => row.kind === "loc").map(row => row.id));
        }
        const custom = this.customLocIds;
        if (!custom.size) return appearance;
        const resolve: SceneryAppearance = (id, position, attributes) =>
            custom.has(id) ? undefined : appearance(id, position, attributes);
        resolve.layout = appearance.layout;
        return resolve;
    }

    setLocOverride(
        x: number,
        y: number,
        level: number,
        oldId: number,
        newId: number,
        newRotation?: number,
        moveToX?: number,
        moveToY?: number,
        seqId?: number,
        seqRandomStart?: boolean,
        matchType?: LocModelType,
        matchRotation?: number,
    ): void {
        const key = `${x},${y},${level},${oldId}${matchType === undefined ? "" : `,${matchType}`}`;
        this.locOverrides.set(key, {
            newId,
            newRotation,
            moveToX,
            moveToY,
            seqId,
            seqRandomStart,
            matchType,
            matchRotation,
        });
        console.log(
            `[SceneBuilder] setLocOverride: key="${key}" -> {id: ${newId}, rot: ${
                newRotation ?? "unchanged"
            }, move: ${
                typeof moveToX === "number" && typeof moveToY === "number"
                    ? `${moveToX},${moveToY}`
                    : "unchanged"
            }, seq: ${seqId ?? "unchanged"}}`,
        );
    }

    clearLocOverrides(): void {
        this.locOverrides.clear();
    }

    /**
     * A bridge tile (flag 0x2 on plane 1) is drawn a plane down, so the server (as OSRS) addresses
     * its locs one plane lower than the map stores them: the Motherlode Mine's upper level is on
     * plane 0 to the server and plane 1 in the map.
     */
    private static isBridge(scene: Scene, x: number, y: number): boolean {
        return ((scene.tileRenderFlags?.[1]?.[x]?.[y] ?? 0) & 0x2) === 2;
    }

    /** The server's plane for a loc the map stores on `level`. */
    private static serverLevel(scene: Scene, x: number, y: number, level: number): number {
        return level > 0 && SceneBuilder.isBridge(scene, x, y) ? level - 1 : level;
    }

    /** The map plane of a loc the server spawns on `level`. */
    private static mapLevel(scene: Scene, x: number, y: number, level: number): number {
        return level < scene.levels - 1 && SceneBuilder.isBridge(scene, x, y) ? level + 1 : level;
    }

    private getLocOverride(x: number, y: number, level: number, id: number, type: LocModelType, rotation: number) {
        for (const oldId of [id, -1]) {
            const key = `${x},${y},${level},${oldId}`;
            for (const candidate of [`${key},${type}`, key]) {
                const override = this.locOverrides.get(candidate);
                if (override &&
                    (override.matchType === undefined || override.matchType === type) &&
                    (override.matchRotation === undefined || (override.matchRotation & 3) === (rotation & 3))) {
                    return override;
                }
            }
        }
        return undefined;
    }

    setLocSpawn(
        x: number,
        y: number,
        level: number,
        id: number,
        type: LocModelType,
        rotation: number,
    ): void {
        const key = `${x},${y},${level},${id},${type},${rotation & 0x3}`;
        this.locSpawns.set(key, { id, type, rotation: rotation & 0x3 });
    }

    clearLocSpawns(): void {
        this.locSpawns.clear();
    }

    setTerrainOverride(
        x: number,
        y: number,
        level: number,
        override: TerrainOverride,
    ): void {
        const key = `${x},${y},${level}`;
        this.terrainOverrides.set(key, override);
    }

    clearTerrainOverrides(): void {
        this.terrainOverrides.clear();
    }

    static fillEmptyTerrain(info: CacheInfo): boolean {
        return info.game === "runescape" && info.revision <= 225;
    }

    getTerrainData(mapX: number, mapY: number): Int8Array | undefined {
        return this.mapFileLoader.getTerrainData(mapX, mapY, this.xteasMap);
    }

    getLocData(mapX: number, mapY: number): Int8Array | undefined {
        return this.mapFileLoader.getLocData(mapX, mapY, this.xteasMap);
    }

    buildScene(
        baseX: number,
        baseY: number,
        sizeX: number,
        sizeY: number,
        smoothUnderlays: boolean = false,
        locLoadType: LocLoadType = LocLoadType.MODELS,
    ): Scene {
        return finishBuild(this.buildSceneSteps(baseX, baseY, sizeX, sizeY, smoothUnderlays, locLoadType));
    }

    *buildSceneSteps(
        baseX: number,
        baseY: number,
        sizeX: number,
        sizeY: number,
        smoothUnderlays: boolean = false,
        locLoadType: LocLoadType = LocLoadType.MODELS,
        scenery?: "title" | "decorations",
        extraLocs: readonly { x: number; y: number; level: number }[] = [],
    ): Generator<void, Scene> {
        const scene = new Scene(Scene.MAX_LEVELS, sizeX, sizeY);
        const paint = this.terrainAppearance ? new Map<number, TerrainPaint>() : undefined;

        const mapStartX = Math.floor(baseX / Scene.MAP_SQUARE_SIZE);
        const mapStartY = Math.floor(baseY / Scene.MAP_SQUARE_SIZE);

        const mapEndX = Math.ceil((baseX + sizeX) / Scene.MAP_SQUARE_SIZE);
        const mapEndY = Math.ceil((baseY + sizeY) / Scene.MAP_SQUARE_SIZE);

        const emptyTerrainIds = new Set<number>();
        const decorationRegions: Array<{ x: number; y: number; rows: readonly SceneryDecoration[] }> = [];
        const protectedLocTiles = scenery === "decorations" && extraLocs.length
            ? new Set(extraLocs.map(loc => `${loc.x - baseX},${loc.y - baseY},${loc.level}`)) : undefined;
        const protectedTerrainColumns = scenery === "decorations" && this.terrainOverrides.size
            ? new Set([...this.terrainOverrides.keys()].map(key => key.split(",", 2).join(","))) : undefined;

        for (let mx = mapStartX; mx < mapEndX; mx++) {
            for (let my = mapStartY; my < mapEndY; my++) {
                yield;
                const terrainData = this.getTerrainData(mx, my);
                if (terrainData) {
                    const offsetX = mx * Scene.MAP_SQUARE_SIZE - baseX;
                    const offsetY = my * Scene.MAP_SQUARE_SIZE - baseY;
                    const replaced = this.mapFileLoader.hasRegionReplacement(mx, my);
                    const titleCoverage = scenery === "title" && !replaced;
                    const titleTopology = titleCoverage
                        ? this.terrainAppearance?.titleTopology?.(mx, my, terrainData, this.newTerrainFormat) : undefined;
                    const worldTopology = scenery === "decorations" && !replaced
                        ? this.terrainAppearance?.worldTopology?.(mx, my, terrainData, this.newTerrainFormat) : undefined;
                    const applicableTopology = worldTopology && protectedTerrainColumns
                        ? new Map([...worldTopology].filter(([index]) => !protectedTerrainColumns.has(
                            `${offsetX + ((index >> 6) & 63)},${offsetY + (index & 63)}`))) : worldTopology;
                    this.decodeTerrain(scene, terrainData, offsetX, offsetY, baseX, baseY, mx, my,
                        titleTopology ?? applicableTopology, titleCoverage);
                    if (paint) {
                        const square = this.terrainAppearance?.(mx, my, terrainData, this.newTerrainFormat);
                        for (const [index, tile] of square ?? []) {
                            const plane = index >> 12;
                            const x = offsetX + ((index >> 6) & 63);
                            const y = offsetY + (index & 63);
                            if (scene.isWithinBounds(plane, x, y)) {
                                const opensSurface = (!tile.underlay && !tile.overlay) ||
                                    (tile.shape === 0 && tile.overlay?.textureId === -1 && tile.overlay.primaryRgb === 0xff00ff);
                                // A roof visibility flag can allow a new surface, but does not itself block walking.
                                const coverageFlags = opensSurface || plane === 0 ? 0x1 : 0x11;
                                const authoredCoverage = applicableTopology?.has(index) &&
                                    (scene.tileRenderFlags[plane][x][y] & coverageFlags) !== 0 &&
                                    !SceneBuilder.isBridge(scene, x, y);
                                this.setCompatiblePaint(scene, paint, plane, x, y,
                                    authoredCoverage ? { ...tile, authoredCoverage: true } : tile,
                                    !titleCoverage && !authoredCoverage);
                            }
                        }
                    }
                } else {
                    emptyTerrainIds.add(getMapSquareId(mx, my));
                }
            }
        }

        for (let mx = mapStartX; mx < mapEndX; mx++) {
            for (let my = mapStartY; my < mapEndY; my++) {
                yield;
                if (!emptyTerrainIds.has(getMapSquareId(mx, my))) {
                    continue;
                }
                const endX = (mx + 1) * Scene.MAP_SQUARE_SIZE;
                const endY = (my + 1) * Scene.MAP_SQUARE_SIZE;
                const offsetX = mx * Scene.MAP_SQUARE_SIZE - baseX;
                const offsetY = my * Scene.MAP_SQUARE_SIZE - baseY;
                const tileX = Math.max(offsetX, 0);
                const tileY = Math.max(offsetY, 0);
                const emptySizeX = endX - baseX - tileX;
                const emptySizeY = endY - baseY - tileY;
                for (let level = 0; level < scene.levels; level++) {
                    this.loadEmptyTerrain(scene, level, tileX, tileY, emptySizeX, emptySizeY);
                }
            }
        }

        for (let mx = mapStartX; mx < mapEndX; mx++) {
            for (let my = mapStartY; my < mapEndY; my++) {
                yield;
                const locData = this.getLocData(mx, my);
                if (!locData) {
                    continue;
                }
                const offsetX = mx * Scene.MAP_SQUARE_SIZE - baseX;
                const offsetY = my * Scene.MAP_SQUARE_SIZE - baseY;
                const authored = scenery === "title" ? this.titleScenery?.(mx, my, locData) : undefined;
                const hasTerrain = !emptyTerrainIds.has(getMapSquareId(mx, my));
                const appearance = scenery === "decorations" && locLoadType === LocLoadType.MODELS && hasTerrain
                    ? this.sceneryAppearanceForMap(mx, my, locData) : undefined;
                this.decodeLocs(scene, authored ?? locData, offsetX, offsetY, locLoadType, appearance, protectedLocTiles);
                if (scenery === "decorations" && this.sceneryDecorations && hasTerrain &&
                    !this.mapFileLoader.hasRegionReplacement(mx, my)) {
                    const rows = this.sceneryDecorations(mx, my, locData);
                    if (rows?.length) decorationRegions.push({ x: offsetX, y: offsetY, rows });
                }
            }
        }

        this.applyTerrainOverrides(scene, paint);
        if (paint) this.keepBelowFloorOpenings(scene, paint);
        yield;
        this.addTileModels(scene, smoothUnderlays, paint, scenery === "title");
        for (const region of decorationRegions) {
            yield;
            this.addSceneryDecorations(scene, region.x, region.y, region.rows);
        }
        yield;
        scene.setTileMinLevels();

        // Set floor collision BEFORE bridge demotion (matches OSRS client order)
        this.setFloorCollision(scene);

        // Merge neighbouring scenery on its original planes before bridge columns move.
        if (locLoadType === LocLoadType.MODELS) {
            scene.light(this.locModelLoader.textureLoader, -50, -10, -50, this.locModelLoader.nativeWorldLighting);
        }

        // Retain the original base tile below the demoted bridge for roof/bridge culling.
        scene.applyBridgeLinks();
        scene.setTileMinLevels();

        yield;
        return scene;
    }

    private addSceneryDecorations(scene: Scene, offsetX: number, offsetY: number, rows: readonly SceneryDecoration[]): void {
        for (const { id, position, rotation } of rows) {
            if (!Number.isInteger(position) || position < 0 || position >= scene.levels * 4096 ||
                !Number.isInteger(rotation) || rotation < 0 || rotation > 3) continue;
            const level = position >> 12;
            const x = offsetX + ((position >> 6) & 63);
            const y = offsetY + (position & 63);
            if (x < 1 || y < 1 || x >= scene.sizeX - 1 || y >= scene.sizeY - 1) continue;
            const tile = scene.tiles[level][x][y];
            const model = tile?.tileModel;
            if (!model?.faces.length || model.hiddenFaces.length || model.floorHoleRimY !== undefined ||
                tile.renderFloorDecoration || this.terrainOverrides.has(`${x},${y},${level}`)) continue;
            const type = this.locTypeLoader.load(id);
            if (!type.visualOnly || type.isInteractive || type.clipType === 1 || defaultLocSequence(type) !== -1 || type.transforms) continue;
            this.addLoc(scene, level, x, y, id, LocModelType.FLOOR_DECORATION, rotation, undefined,
                LocLoadType.MODELS, undefined, undefined, level, true);
        }
    }

    private setCompatiblePaint(
        scene: Scene, paint: Map<number, TerrainPaint>, plane: number, x: number, y: number, tile: TerrainPaint,
        preserveCoverage = true,
    ): void {
        if (preserveCoverage) {
            const underlayId = scene.tileUnderlays[plane][x][y] - 1;
            const overlayId = (scene.tileOverlays[plane][x][y] & 0x7fff) - 1;
            const baseOverlay = overlayId < 0 ? undefined : this.overlayTypeLoader.load(overlayId);
            const opensFloor = (underlay: boolean, overlay: TerrainPaint["overlay"], shape: number) =>
                (!underlay && !overlay) ||
                (overlay?.textureId === -1 && overlay.primaryRgb === 0xff00ff && (!underlay || shape === 0));
            if (opensFloor(underlayId >= 0, baseOverlay, scene.tileShapes[plane][x][y]) ||
                opensFloor(!!tile.underlay, tile.overlay, tile.shape)) return;
            if (underlayId >= 0 && !tile.underlay && tile.overlay && tile.shape > 0) {
                // A shaped overlay covers only part of the tile. Keep the active floor under the uncovered faces.
                tile = { ...tile, underlay: this.underlayTypeLoader.load(underlayId) };
            }
        }
        paint.set((plane * scene.sizeX + x) * scene.sizeY + y, tile);
    }

    private keepBelowFloorOpenings(scene: Scene, paint: Map<number, TerrainPaint>): void {
        const isCutout = (overlay: TerrainPaint["overlay"]) =>
            overlay?.textureId === -1 && overlay.primaryRgb === 0xff00ff;
        for (const [index, tile] of paint) {
            if ((!tile.underlay && !tile.overlay) || (tile.shape === 0 && isCutout(tile.overlay))) continue;
            const y = index % scene.sizeY;
            const column = Math.floor(index / scene.sizeY);
            const x = column % scene.sizeX;
            const level = Math.floor(column / scene.sizeX);
            if (!scene.tiles[level][x][y]) continue;
            const base = this.tilePaintAt(scene, level, x, y);
            const baseCutout = isCutout(base.overlay);
            const empty = (!base.underlay && (!base.overlay || baseCutout)) || (base.shape === 0 && baseCutout);
            const partial = base.shape > 0 && base.overlay && (!base.underlay || baseCutout);
            if ((!empty && !partial) || !this.hasBelowFloorLoc(scene, level, x, y)) continue;
            // Authored material can recolor the pavement around a recess, but must
            // leave the original shaped opening for the model beneath the floor.
            if (empty) paint.delete(index);
            else if (baseCutout) paint.set(index, { ...base, underlay: tile.underlay ?? base.underlay });
            else paint.set(index, { ...base, overlay: isCutout(tile.overlay) ? base.overlay : tile.overlay ?? base.overlay });
        }
    }

    private applyTerrainOverrides(scene: Scene, paint?: Map<number, TerrainPaint>): void {
        if (this.terrainOverrides.size === 0) return;

        for (const [key, override] of this.terrainOverrides.entries()) {
            const parts = key.split(",");
            if (parts.length !== 3) continue;
            const x = Number(parts[0]) | 0;
            const y = Number(parts[1]) | 0;
            const level = Number(parts[2]) | 0;
            if (!scene.isWithinBounds(level, x, y)) continue;
            paint?.delete((level * scene.sizeX + x) * scene.sizeY + y);

            if (typeof override.underlay === "number") {
                scene.tileUnderlays[level][x][y] = Math.max(0, override.underlay | 0);
            }
            if (typeof override.overlay === "number") {
                scene.tileOverlays[level][x][y] = override.overlay | 0;
            }
            if (typeof override.shape === "number") {
                scene.tileShapes[level][x][y] = Math.max(0, override.shape | 0);
            }
            if (typeof override.rotation === "number") {
                scene.tileRotations[level][x][y] = override.rotation & 0x3;
            }
            if (typeof override.renderFlags === "number") {
                scene.tileRenderFlags[level][x][y] = override.renderFlags & 0xff;
            }
        }
    }

    loadEmptyTerrain(
        scene: Scene,
        level: number,
        tileX: number,
        tileY: number,
        sizeX: number,
        sizeY: number,
    ): void {
        const fillEmptyTerrain = SceneBuilder.fillEmptyTerrain(this.cacheInfo);
        for (let ty = tileY; ty < tileY + sizeY; ty++) {
            for (let tx = tileX; tx < tileX + sizeX; tx++) {
                if (tx >= 0 && tx < scene.sizeX && ty >= 0 && ty < scene.sizeY) {
                    if (level === 0) {
                        scene.tileHeights[level][tx][ty] = 0;
                        if (fillEmptyTerrain) {
                            scene.tileOverlays[level][tx][ty] = SceneBuilder.WATER_OVERLAY_ID + 1;
                        }
                    } else {
                        scene.tileHeights[level][tx][ty] =
                            scene.tileHeights[level - 1][tx][ty] - Scene.UNITS_LEVEL_HEIGHT;
                    }
                }
            }
        }
        if (tileX > 0 && scene.sizeX > tileX) {
            for (let ty = tileY + 1; ty < tileY + sizeY; ty++) {
                if (ty >= 0 && ty < scene.sizeY) {
                    scene.tileHeights[level][tileX][ty] = scene.tileHeights[level][tileX - 1][ty];
                }
            }
        }
        if (tileY > 0 && scene.sizeY > tileY) {
            for (let tx = tileX + 1; tx < tileX + sizeX; tx++) {
                if (tx >= 0 && tx < scene.sizeX) {
                    scene.tileHeights[level][tx][tileY] = scene.tileHeights[level][tx][tileY - 1];
                }
            }
        }
        if (tileX >= 0 && tileY >= 0 && tileX < scene.sizeX && tileY < scene.sizeY) {
            if (level !== 0) {
                if (
                    tileX > 0 &&
                    scene.tileHeights[level][tileX - 1][tileY] !==
                        scene.tileHeights[level - 1][tileX - 1][tileY]
                ) {
                    scene.tileHeights[level][tileX][tileY] =
                        scene.tileHeights[level][tileX - 1][tileY];
                } else if (
                    tileY <= 0 ||
                    scene.tileHeights[level][tileX][tileY - 1] ===
                        scene.tileHeights[level - 1][tileX][tileY - 1]
                ) {
                    if (
                        tileX > 0 &&
                        tileY > 0 &&
                        scene.tileHeights[level][tileX - 1][tileY - 1] !==
                            scene.tileHeights[level - 1][tileX - 1][tileY - 1]
                    ) {
                        scene.tileHeights[level][tileX][tileY] =
                            scene.tileHeights[level][tileX - 1][tileY - 1];
                    }
                } else {
                    scene.tileHeights[level][tileX][tileY] =
                        scene.tileHeights[level][tileX][tileY - 1];
                }
            } else if (tileX > 0 && scene.tileHeights[level][tileX - 1][tileY] !== 0) {
                scene.tileHeights[level][tileX][tileY] = scene.tileHeights[level][tileX - 1][tileY];
            } else if (tileY > 0 && scene.tileHeights[level][tileX][tileY - 1] !== 0) {
                scene.tileHeights[level][tileX][tileY] = scene.tileHeights[level][tileX][tileY - 1];
            } else if (
                tileX > 0 &&
                tileY > 0 &&
                scene.tileHeights[level][tileX - 1][tileY - 1] !== 0
            ) {
                scene.tileHeights[level][tileX][tileY] =
                    scene.tileHeights[level][tileX - 1][tileY - 1];
            }
        }
    }

    decodeTerrain(
        scene: Scene,
        data: Int8Array,
        offsetX: number,
        offsetY: number,
        baseX: number,
        baseY: number,
        mapX: number,
        mapY: number,
        authoredTopology?: ReadonlyMap<number, TitleTerrainTile>,
        authoredRenderFlags = true,
    ): void {
        const buffer = new ByteBuffer(data);
        try {
            for (let level = 0; level < Scene.MAX_LEVELS; level++) {
                for (let x = 0; x < Scene.MAP_SQUARE_SIZE; x++) {
                    for (let y = 0; y < Scene.MAP_SQUARE_SIZE; y++) {
                        const sceneX = x + offsetX;
                        const sceneY = y + offsetY;

                        // Determine if this map file is authoritative for this world tile
                        // A map is authoritative for tiles within its 64x64 core region (no borders)
                        const worldX = mapX * Scene.MAP_SQUARE_SIZE + x;
                        const worldY = mapY * Scene.MAP_SQUARE_SIZE + y;
                        const authMapX = Math.floor(worldX / Scene.MAP_SQUARE_SIZE);
                        const authMapY = Math.floor(worldY / Scene.MAP_SQUARE_SIZE);
                        const isAuthoritative = mapX === authMapX && mapY === authMapY;

                        this.decodeTerrainTile(
                            scene,
                            buffer,
                            level,
                            sceneX,
                            sceneY,
                            baseX,
                            baseY,
                            0,
                            isAuthoritative,
                            authoredTopology?.get((level * Scene.MAP_SQUARE_SIZE + x) * Scene.MAP_SQUARE_SIZE + y),
                            authoredRenderFlags,
                        );
                    }
                }
            }
        } catch (e) {
            // Map squares at the edge of the world (e.g. the southeast corner
            // beyond the last column) have terrain data shorter than the
            // fixed 4x64x64 tile loop expects. The buffer is exhausted before
            // all tiles are read. Treat this as "end of data" / "world edge
            // reached" — the remaining tiles keep their default values
            // (height 0, no overlay/underlay/render flags). Re-throw any
            // other error.
            if (!(e instanceof Error) || e.message !== "Buffer overflow") {
                throw e;
            }
        }
    }

    // OSRS-accurate: Set floor collision based on tileRenderFlags.
    // Must be called BEFORE applyBridgeLinks() to match OSRS client order.
    setFloorCollision(scene: Scene): void {
        for (let level = 0; level < Scene.MAX_LEVELS; level++) {
            for (let x = 0; x < scene.sizeX; x++) {
                for (let y = 0; y < scene.sizeY; y++) {
                    if ((scene.tileRenderFlags[level][x][y] & 0x1) === 1) {
                        let collisionLevel = level;
                        if ((scene.tileRenderFlags[1][x][y] & 0x2) === 0x2) {
                            collisionLevel = level - 1;
                        }

                        if (collisionLevel >= 0 && scene.collisionMaps[collisionLevel]) {
                            scene.collisionMaps[collisionLevel].setBlockedByFloor(x, y);
                        }
                    }
                }
            }
        }
    }

    decodeTerrainTile(
        scene: Scene,
        buffer: ByteBuffer,
        level: number,
        x: number,
        y: number,
        baseX: number,
        baseY: number,
        rotOffset: number,
        isAuthoritative: boolean = true,
        authoredTile?: TitleTerrainTile,
        authoredRenderFlags = true,
    ): void {
        if (scene.isWithinBounds(level, x, y)) {
            // Clear render flags and track what we read from the terrain data
            scene.tileRenderFlags[level][x][y] = 0;
            let readRenderFlags = 0;

            while (true) {
                const v = readTerrainValue(buffer, this.newTerrainFormat);
                if (v <= 1) {
                    const encodedHeight = v === 0 ? -1 : buffer.readUnsignedByte();
                    const height = authoredTile?.height ?? (encodedHeight === 1 ? 0 : encodedHeight);
                    const delta = height >= 0 ? height * Scene.UNITS_TILE_HEIGHT_BASIS : level === 0
                        ? generateHeight(baseX + x + 932731, baseY + y + 556238) * Scene.UNITS_TILE_HEIGHT_BASIS
                        : Scene.UNITS_LEVEL_HEIGHT;
                    scene.tileHeights[level][x][y] = (level === 0 ? 0 : scene.tileHeights[level - 1][x][y]) - delta;
                    if (authoredTile && authoredRenderFlags) scene.tileRenderFlags[level][x][y] = authoredTile.renderFlags;
                    break;
                }

                if (v <= 49) {
                    scene.tileOverlays[level][x][y] = readTerrainValue(
                        buffer,
                        this.newTerrainFormat,
                        true,
                    );
                    scene.tileShapes[level][x][y] = (v - 2) / 4;
                    scene.tileRotations[level][x][y] = (v - 2 + rotOffset) & 3;
                } else if (v <= 81) {
                    readRenderFlags = v - 49;
                    // Only persist render flags if this map is authoritative for this tile
                    // But always use the read value for loc building below
                    if (isAuthoritative) {
                        scene.tileRenderFlags[level][x][y] = readRenderFlags;
                    } else {
                        // Non-authoritative: temporarily set the flags so loc building
                        // uses the correct values, but they won't be persisted
                        scene.tileRenderFlags[level][x][y] = readRenderFlags;
                    }
                } else {
                    scene.tileUnderlays[level][x][y] = v - 81;
                }
            }
        } else {
            while (true) {
                const v = readTerrainValue(buffer, this.newTerrainFormat);
                if (v === 0) {
                    break;
                }

                if (v === 1) {
                    buffer.readUnsignedByte();
                    break;
                }

                if (v <= 49) {
                    readTerrainValue(buffer, this.newTerrainFormat);
                }
            }
        }
    }

    decodeLocs(
        scene: Scene,
        data: Int8Array,
        offsetX: number,
        offsetY: number,
        locLoadType: LocLoadType,
        appearance?: SceneryAppearance,
        protectedLocTiles?: ReadonlySet<string>,
    ): void {
        const buffer = new ByteBuffer(data);
        const layout = locLoadType === LocLoadType.MODELS && appearance?.layout
            ? this.resolveSceneryLayout(scene, offsetX, offsetY, appearance.layout, protectedLocTiles) : undefined;
        const deferredDecorations: Array<() => void> = [];
        const movedLocs: Array<{
            level: number;
            x: number;
            y: number;
            id: number;
            type: LocModelType;
            rotation: number;
            seqId?: number;
            seqRandomStart?: boolean;
        }> = [];

        let id = -1;
        let idDelta: number;
        try {
            while ((idDelta = buffer.readSmart3()) !== 0) {
                id += idDelta;

                let pos = 0;
                let posDelta: number;
                while ((posDelta = buffer.readUnsignedSmart()) !== 0) {
                    pos += posDelta - 1;

                    const localX = (pos >> 6) & 0x3f;
                    const localY = pos & 0x3f;
                    const level = pos >> 12;

                    const attributes = buffer.readUnsignedByte();

                    const type: LocModelType = attributes >> 2;
                    const rotation = attributes & 0x3;

                    const sceneX = localX + offsetX;
                    const sceneY = localY + offsetY;

                    if (
                        sceneX > 0 &&
                        sceneY > 0 &&
                        sceneX < scene.sizeX - 1 &&
                        sceneY < scene.sizeY - 1
                    ) {
                        let collisionMap: CollisionMap | undefined = scene.collisionMaps[level];

                        // Check for dynamic loc override, which the server sends on its plane
                        const override = this.getLocOverride(
                            sceneX,
                            sceneY,
                            SceneBuilder.serverLevel(scene, sceneX, sceneY, level),
                            id,
                            type,
                            rotation,
                        );
                        const finalId = resolveLocOverrideId(override, id);
                        const finalRotation = override?.newRotation ?? rotation;
                        const moveToX = override?.moveToX;
                        const moveToY = override?.moveToY;
                        const seqId = override?.seqId;
                        const seqRandomStart = override?.seqRandomStart;

                        // Loc id 0 is a real loc; a removal resolves to -1.
                        if ((finalId | 0) < 0) {
                            continue;
                        }

                        if (
                            typeof moveToX === "number" &&
                            Number.isFinite(moveToX) &&
                            typeof moveToY === "number" &&
                            Number.isFinite(moveToY) &&
                            ((moveToX | 0) !== (sceneX | 0) || (moveToY | 0) !== (sceneY | 0))
                        ) {
                            movedLocs.push({
                                level: level | 0,
                                x: moveToX | 0,
                                y: moveToY | 0,
                                id: finalId | 0,
                                type,
                                rotation: finalRotation & 0x3,
                                seqId,
                                seqRandomStart,
                            });
                            continue;
                        }

                        if (!override && layout?.removed.has(sceneryPlacementKey(id, pos, attributes))) {
                            this.addLocCollision(sceneX, sceneY, this.locTypeLoader.load(id), type, rotation, collisionMap);
                            scene.recordScenerySource(SceneBuilder.serverLevel(scene, sceneX, sceneY, level),
                                sceneX, sceneY, id, attributes);
                            continue;
                        }
                        const appearanceId = override ? undefined : appearance?.(id, pos, attributes);
                        if (layout?.newWalls.has(pos) && type >= LocModelType.WALL_DECORATION_INSIDE &&
                            type <= LocModelType.WALL_DECORATION_DIAGONAL_DOUBLE) {
                            deferredDecorations.push(() => this.addLoc(scene, level, sceneX, sceneY, finalId, type,
                                finalRotation, collisionMap, locLoadType, seqId, seqRandomStart, level, false, appearanceId));
                            continue;
                        }
                        this.addLoc(
                            scene,
                            level,
                            sceneX,
                            sceneY,
                            finalId,
                            type,
                            finalRotation,
                            collisionMap,
                            locLoadType,
                            seqId,
                            seqRandomStart,
                            level,
                            false,
                            appearanceId,
                        );
                    }
                }
            }
        } catch (e) {
            // Same edge-of-world behaviour as decodeTerrain: a short loc
            // data buffer at the edge of the world is not a fatal error.
            // Whatever locs we have already parsed are kept in `movedLocs`
            // and applied below. Re-throw any other error.
            if (!(e instanceof Error) || e.message !== "Buffer overflow") {
                throw e;
            }
        }

        for (const { id, position, attributes } of layout?.added ?? []) {
            scene.visualSceneryIds.add(id);
            this.addLoc(scene, position >> 12, offsetX + ((position >> 6) & 63), offsetY + (position & 63),
                id, attributes >> 2, attributes & 3, undefined, LocLoadType.MODELS);
        }
        for (const add of deferredDecorations) add();

        // Process loc spawns (locs not present in base map data, e.g. fires placed on empty ground)
        for (const [key, spawn] of this.locSpawns.entries()) {
            const parts = key.split(",");
            if (parts.length < 3) continue;
            const sx = parseInt(parts[0]);
            const sy = parseInt(parts[1]);
            const sl = parseInt(parts[2]);
            if (
                sx > 0 &&
                sy > 0 &&
                sx < scene.sizeX - 1 &&
                sy < scene.sizeY - 1 &&
                sl >= 0 &&
                sl < scene.levels
            ) {
                // Spawns come on the server's plane; a bridge's are a map plane up.
                const mapLevel = SceneBuilder.mapLevel(scene, sx, sy, sl);
                this.addLoc(
                    scene,
                    mapLevel,
                    sx,
                    sy,
                    spawn.id,
                    spawn.type,
                    spawn.rotation,
                    scene.collisionMaps[mapLevel],
                    locLoadType,
                );
            }
        }

        for (const moved of movedLocs) {
            if (
                (moved.level | 0) < 0 ||
                (moved.level | 0) >= scene.levels ||
                (moved.x | 0) <= 0 ||
                (moved.y | 0) <= 0 ||
                (moved.x | 0) >= scene.sizeX - 1 ||
                (moved.y | 0) >= scene.sizeY - 1
            ) {
                continue;
            }

            this.addLoc(
                scene,
                moved.level | 0,
                moved.x | 0,
                moved.y | 0,
                moved.id | 0,
                moved.type,
                moved.rotation & 0x3,
                scene.collisionMaps[moved.level | 0],
                locLoadType,
                moved.seqId,
                moved.seqRandomStart,
            );
        }
    }

    private resolveSceneryLayout(scene: Scene, offsetX: number, offsetY: number, edits: readonly SceneryLayoutEdit[],
        protectedLocTiles?: ReadonlySet<string>) {
        const removed = new Set<number>();
        const added: SceneryPlacement[] = [];
        const newWalls = new Set<number>();
        const spawnTiles = new Set([...this.locSpawns.keys()].map(key => key.split(",", 3).join(",")));
        const isProtectedTile = (x: number, y: number, level: number) => {
            const key = `${x},${y},${level}`;
            return spawnTiles.has(key) || protectedLocTiles?.has(key);
        };
        const originalProtected = ({ id, position, attributes }: SceneryPlacement) => {
            const level = position >> 12;
            const x = offsetX + ((position >> 6) & 63);
            const y = offsetY + (position & 63);
            const serverLevel = SceneBuilder.serverLevel(scene, x, y, level);
            const loc = this.locTypeLoader.load(id);
            return isProtectedTile(x, y, serverLevel) || this.customLocIds.has(id) || loc.isInteractive !== 0 ||
                loc.actions.some(Boolean) || loc.name !== "null" || loc.transforms !== undefined ||
                defaultLocSequence(loc) !== -1 || loc.mapFunctionId !== -1 || loc.mapSceneId !== -1 ||
                loc.ambientSoundId !== -1 || !!loc.ambientSoundIds?.length ||
                preparedLocSequence(id, attributes >> 2) !== undefined ||
                !!this.getLocOverride(x, y, serverLevel, id, attributes >> 2, attributes & 3);
        };
        const validAddition = ({ id, position, attributes }: SceneryPlacement) => {
            const level = position >> 12;
            const x = offsetX + ((position >> 6) & 63);
            const y = offsetY + (position & 63);
            if (level < 0 || level >= scene.levels || x < 1 || y < 1 ||
                x >= scene.sizeX - 1 || y >= scene.sizeY - 1 ||
                attributes < 0 || attributes >= LocModelType.FLOOR_DECORATION * 4) return false;
            const serverLevel = SceneBuilder.serverLevel(scene, x, y, level);
            if (isProtectedTile(x, y, serverLevel) ||
                this.getLocOverride(x, y, serverLevel, id, attributes >> 2, attributes & 3)) return false;
            const loc = this.locTypeLoader.load(id);
            return loc.visualOnly && loc.transforms === undefined && defaultLocSequence(loc) === -1;
        };
        for (const edit of edits) {
            // A column can contain independent walls on different planes. Keep protection on
            // every changed slot without blocking an authored attachment above an unchanged door.
            const changedPositions = new Set(edit.added.map(row => row.position));
            for (const row of edit.removed) changedPositions.add(row.position);
            if (edit.originals.some(row => changedPositions.has(row.position) && originalProtected(row)) ||
                !edit.added.every(validAddition)) continue;
            for (const row of edit.removed) removed.add(sceneryPlacementKey(row.id, row.position, row.attributes));
            for (const row of edit.added) {
                added.push(row);
                if (row.attributes >> 2 <= LocModelType.WALL_RECT_CORNER) newWalls.add(row.position);
            }
        }
        added.sort((a, b) => (a.attributes >> 2) - (b.attributes >> 2));
        return { removed, added, newWalls };
    }

    private addLocCollision(x: number, y: number, loc: LocType, type: LocModelType, rotation: number,
        collision: CollisionMap | undefined): void {
        if (!collision || loc.clipType === 0) return;
        if (type <= LocModelType.WALL_RECT_CORNER) {
            collision.addWall(x, y, type, rotation, loc.blocksProjectile);
        } else if (type >= LocModelType.WALL_DIAGONAL && type <= LocModelType.NORMAL_DIAGIONAL) {
            const sizeX = rotation & 1 ? loc.sizeY : loc.sizeX;
            const sizeY = rotation & 1 ? loc.sizeX : loc.sizeY;
            collision.addLoc(x, y, sizeX, sizeY, loc.blocksProjectile);
        } else if (type === LocModelType.FLOOR_DECORATION && loc.clipType === 1) {
            collision.setBlockedByFloorDec(x, y);
        }
    }

    /**
     * Adds a loc the server spawned (LOC_ADD_CHANGE) to a scene already built. Bridges are
     * demoted by then, so the server's plane is the one it is drawn on, but its heights are still
     * the map plane's: the Motherlode Mine's upper veins stand on plane 1's heights, not on the
     * cave floor 320 units below.
     */
    addLocToBuiltScene(
        scene: Scene,
        level: number,
        tileX: number,
        tileY: number,
        id: number,
        type: LocModelType,
        rotation: number,
        locLoadType: LocLoadType,
        seqOverride?: number,
        seqRandomStartOverride?: boolean,
    ): void {
        this.addLoc(
            scene,
            level,
            tileX,
            tileY,
            id,
            type,
            rotation,
            scene.collisionMaps[level],
            locLoadType,
            seqOverride,
            seqRandomStartOverride,
            SceneBuilder.mapLevel(scene, tileX, tileY, level),
        );
        // A trapdoor opened in a reload is injected after terrain: drop the pit below its shaft.
        const pit = scene.tiles?.[level]?.[tileX]?.[tileY]?.tileModel;
        if (pit?.floorHoleRimY !== undefined) {
            this.deepenFloorHole(pit, this.locDepthBelowFloor(id, type, rotation));
        }
    }

    addLoc(
        scene: Scene,
        level: number,
        tileX: number,
        tileY: number,
        id: number,
        type: LocModelType,
        rotation: number,
        collisionMap: CollisionMap | undefined,
        locLoadType: LocLoadType,
        seqOverride?: number,
        seqRandomStartOverride?: boolean,
        heightLevel: number = level,
        visualFloorDecoration = false,
        appearanceId?: number,
    ): void {
        if ((id | 0) < 0) {
            return;
        }

        const locType = this.locTypeLoader.load(id);

        let sizeX = locType.sizeX;
        let sizeY = locType.sizeY;
        if (rotation === 1 || rotation === 3) {
            sizeX = locType.sizeY;
            sizeY = locType.sizeX;
        }
        this.addLocCollision(tileX, tileY, locType, type, rotation, collisionMap);
        let startX: number;
        let endX: number;
        if (tileX + sizeX <= scene.sizeX) {
            startX = (sizeX >> 1) + tileX;
            endX = ((sizeX + 1) >> 1) + tileX;
        } else {
            startX = tileX;
            endX = tileX + 1;
        }

        let startY: number;
        let endY: number;
        if (tileY + sizeY <= scene.sizeY) {
            startY = (sizeY >> 1) + tileY;
            endY = tileY + ((sizeY + 1) >> 1);
        } else {
            startY = tileY;
            endY = tileY + 1;
        }

        if (!this.centerLocHeightWithSize) {
            startX = tileX;
            endX = tileX + 1;
            startY = tileY;
            endY = tileY + 1;
        }

        // Heights come from the map plane: after bridge demotion a bridge's locs are drawn a
        // plane below the heights they stand on (`heightLevel`, see addLocToBuiltScene).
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
        const entityY = (tileY << 7) + (sizeY << 6);

        const tag = calculateEntityTag(
            tileX,
            tileY,
            EntityType.LOC,
            locType.isInteractive === 0,
            id,
        );

        let flags = (rotation << 6) | type;
        if (locType.supportItems === 1) {
            flags += 256;
        }

        const seqId = seqOverride ?? defaultLocSequence(locType);
        const seqRandomStart = seqRandomStartOverride ?? locType.seqRandomStart;

        const isEntity =
            seqId !== -1 ||
            preparedLocSequence(id, type) !== undefined ||
            locType.transforms !== undefined ||
            locLoadType === LocLoadType.NO_MODELS;

        // The source loc remains authoritative for tags, footprint, collision and animation.
        const visual = !isEntity && appearanceId !== undefined ? this.locTypeLoader.load(appearanceId) : undefined;
        const appearanceType = visual?.visualOnly && visual.sizeX === locType.sizeX && visual.sizeY === locType.sizeY &&
            visual.transforms === undefined && defaultLocSequence(visual) === -1 ? visual : locType;
        const contourGroundInfo: ContourGroundInfo = {
            type: appearanceType.contourGroundType,
            param: appearanceType.contourGroundParam,
            heightMap,
            heightMapAbove,
            entityX,
            entityY: centerHeight,
            entityZ: entityY,
        };
        const getModel = (shape: LocModelType, orientation: number) => {
            const model = this.locModelLoader.getModel(appearanceType, shape, orientation, contourGroundInfo);
            if (model || appearanceType === locType) return model;
            return this.locModelLoader.getModel(locType, shape, orientation, {
                ...contourGroundInfo,
                type: locType.contourGroundType,
                param: locType.contourGroundParam,
            });
        };

        if (type === LocModelType.FLOOR_DECORATION) {
            let entity: Entity | undefined;
            if (isEntity) {
                entity = new LocEntity(
                    id,
                    type,
                    rotation,
                    heightLevel,
                    tileX,
                    tileY,
                    seqId,
                    seqRandomStart,
                    seqOverride,
                    seqRandomStartOverride,
                );
            } else {
                entity = getModel(type, rotation);
            }

            scene.newFloorDecoration(level, tileX, tileY, centerHeight, entity, tag, flags, visualFloorDecoration);
        } else if (type === LocModelType.NORMAL || type === LocModelType.NORMAL_DIAGIONAL) {
            const locRotation = type === LocModelType.NORMAL ? rotation : rotation + 4;
            let entity: Entity | undefined;
            if (isEntity) {
                entity = new LocEntity(
                    id,
                    LocModelType.NORMAL,
                    locRotation,
                    heightLevel,
                    tileX,
                    tileY,
                    seqId,
                    seqRandomStart,
                    seqOverride,
                    seqRandomStartOverride,
                );
            } else {
                entity = getModel(LocModelType.NORMAL, locRotation);
            }

            if (entity) {
                const added = scene.newLoc(
                    level,
                    tileX,
                    tileY,
                    centerHeight,
                    sizeX,
                    sizeY,
                    entity,
                    0,
                    tag,
                    flags,
                );
                if (added && locType.clipped) {
                    let lightOcclusion = 15;
                    if (entity instanceof Model) {
                        lightOcclusion = (entity.getXZRadius() / 4) | 0;
                        if (lightOcclusion > 30) {
                            lightOcclusion = 30;
                        }
                    }

                    for (let sx = tileX; sx <= tileX + sizeX; sx++) {
                        for (let sy = tileY; sy <= tileY + sizeY; sy++) {
                            const currentOcclusion = scene.tileLightOcclusions[level][sx][sy];
                            if (lightOcclusion > currentOcclusion) {
                                scene.tileLightOcclusions[level][sx][sy] = lightOcclusion;
                            }
                        }
                    }
                }
            }

        } else if (type >= LocModelType.ROOF_SLOPED) {
            let entity: Entity | undefined;
            if (isEntity) {
                entity = new LocEntity(
                    id,
                    type,
                    rotation,
                    heightLevel,
                    tileX,
                    tileY,
                    seqId,
                    seqRandomStart,
                    seqOverride,
                    seqRandomStartOverride,
                );
            } else {
                entity = getModel(type, rotation);
            }

            scene.newLoc(level, tileX, tileY, centerHeight, 1, 1, entity, 0, tag, flags);
        } else if (type === LocModelType.WALL) {
            let entity: Entity | undefined;
            if (isEntity) {
                entity = new LocEntity(
                    id,
                    type,
                    rotation,
                    heightLevel,
                    tileX,
                    tileY,
                    seqId,
                    seqRandomStart,
                    seqOverride,
                    seqRandomStartOverride,
                );
            } else {
                entity = getModel(type, rotation);
            }

            scene.newWall(level, tileX, tileY, centerHeight, entity, undefined, tag, flags);

            if (rotation === 0) {
                if (locType.clipped) {
                    scene.tileLightOcclusions[level][tileX][tileY] = 50;
                    scene.tileLightOcclusions[level][tileX][tileY + 1] = 50;
                }
            } else if (rotation === 1) {
                if (locType.clipped) {
                    scene.tileLightOcclusions[level][tileX][tileY + 1] = 50;
                    scene.tileLightOcclusions[level][tileX + 1][tileY + 1] = 50;
                }
            } else if (rotation === 2) {
                if (locType.clipped) {
                    scene.tileLightOcclusions[level][tileX + 1][tileY] = 50;
                    scene.tileLightOcclusions[level][tileX + 1][tileY + 1] = 50;
                }
            } else if (rotation === 3) {
                if (locType.clipped) {
                    scene.tileLightOcclusions[level][tileX][tileY] = 50;
                    scene.tileLightOcclusions[level][tileX + 1][tileY] = 50;
                }
            }
        } else if (type === LocModelType.WALL_TRI_CORNER) {
            let entity: Entity | undefined;
            if (isEntity) {
                entity = new LocEntity(
                    id,
                    type,
                    rotation,
                    heightLevel,
                    tileX,
                    tileY,
                    seqId,
                    seqRandomStart,
                    seqOverride,
                    seqRandomStartOverride,
                );
            } else {
                entity = getModel(type, rotation);
            }

            scene.newWall(level, tileX, tileY, centerHeight, entity, undefined, tag, flags);

            if (locType.clipped) {
                if (rotation === 0) {
                    scene.tileLightOcclusions[level][tileX][tileY + 1] = 50;
                } else if (rotation === 1) {
                    scene.tileLightOcclusions[level][tileX + 1][tileY + 1] = 50;
                } else if (rotation === 2) {
                    scene.tileLightOcclusions[level][tileX + 1][tileY] = 50;
                } else if (rotation === 3) {
                    scene.tileLightOcclusions[level][tileX][tileY] = 50;
                }
            }
        } else if (type === LocModelType.WALL_CORNER) {
            let entity0: Entity | undefined;
            let entity1: Entity | undefined;
            if (isEntity) {
                entity0 = new LocEntity(
                    id,
                    type,
                    rotation + 4,
                    heightLevel,
                    tileX,
                    tileY,
                    seqId,
                    seqRandomStart,
                    seqOverride,
                    seqRandomStartOverride,
                );
                entity1 = new LocEntity(
                    id,
                    type,
                    (rotation + 1) & 3,
                    heightLevel,
                    tileX,
                    tileY,
                    seqId,
                    seqRandomStart,
                    seqOverride,
                    seqRandomStartOverride,
                );
            } else {
                entity0 = getModel(type, rotation + 4);
                entity1 = getModel(type, (rotation + 1) & 3);
            }

            scene.newWall(level, tileX, tileY, centerHeight, entity0, entity1, tag, flags);

        } else if (type === LocModelType.WALL_RECT_CORNER) {
            let entity: Entity | undefined;
            if (isEntity) {
                entity = new LocEntity(
                    id,
                    type,
                    rotation,
                    heightLevel,
                    tileX,
                    tileY,
                    seqId,
                    seqRandomStart,
                    seqOverride,
                    seqRandomStartOverride,
                );
            } else {
                entity = getModel(type, rotation);
            }

            scene.newWall(level, tileX, tileY, centerHeight, entity, undefined, tag, flags);

            if (locType.clipped) {
                if (rotation === 0) {
                    scene.tileLightOcclusions[level][tileX][tileY + 1] = 50;
                } else if (rotation === 1) {
                    scene.tileLightOcclusions[level][tileX + 1][tileY + 1] = 50;
                } else if (rotation === 2) {
                    scene.tileLightOcclusions[level][tileX + 1][tileY] = 50;
                } else if (rotation === 3) {
                    scene.tileLightOcclusions[level][tileX][tileY] = 50;
                }
            }
        } else if (type === LocModelType.WALL_DIAGONAL) {
            let entity: Entity | undefined;
            if (isEntity) {
                entity = new LocEntity(
                    id,
                    type,
                    rotation,
                    heightLevel,
                    tileX,
                    tileY,
                    seqId,
                    seqRandomStart,
                    seqOverride,
                    seqRandomStartOverride,
                );
            } else {
                entity = getModel(type, rotation);
            }

            scene.newLoc(level, tileX, tileY, centerHeight, 1, 1, entity, 0, tag, flags);

        } else if (type === LocModelType.WALL_DECORATION_INSIDE) {
            let entity: Entity | undefined;
            if (isEntity) {
                entity = new LocEntity(
                    id,
                    LocModelType.WALL_DECORATION_INSIDE,
                    rotation,
                    heightLevel,
                    tileX,
                    tileY,
                    seqId,
                    seqRandomStart,
                    seqOverride,
                    seqRandomStartOverride,
                );
            } else {
                entity = getModel(LocModelType.WALL_DECORATION_INSIDE, rotation);
            }

            // Straight decorations use their model position; shape 5 adds wall displacement.
            scene.newWallDecoration(
                level,
                tileX,
                tileY,
                centerHeight,
                entity,
                undefined,
                0,
                0,
                tag,
                flags,
            );
        } else if (type === LocModelType.WALL_DECORATION_OUTSIDE) {
            let displacement = LocType.DEFAULT_DECOR_DISPLACEMENT;
            const wallTag = scene.getWallTag(level, tileX, tileY);
            if (wallTag !== 0n) {
                displacement = this.locTypeLoader.load(getIdFromTag(wallTag)).decorDisplacement;
            }

            let entity: Entity | undefined;
            if (isEntity) {
                entity = new LocEntity(
                    id,
                    LocModelType.WALL_DECORATION_INSIDE,
                    rotation,
                    heightLevel,
                    tileX,
                    tileY,
                    seqId,
                    seqRandomStart,
                    seqOverride,
                    seqRandomStartOverride,
                );
            } else {
                entity = getModel(LocModelType.WALL_DECORATION_INSIDE, rotation);
            }

            const displacementX = displacement * SceneBuilder.displacementX[rotation];
            const displacementY = displacement * SceneBuilder.displacementY[rotation];

            scene.newWallDecoration(
                level,
                tileX,
                tileY,
                centerHeight,
                entity,
                undefined,
                displacementX,
                displacementY,
                tag,
                flags,
            );
        } else if (type === LocModelType.WALL_DECORATION_DIAGONAL_OUTSIDE) {
            let displacement = LocType.DEFAULT_DECOR_DISPLACEMENT / 2;
            const wallTag = scene.getWallTag(level, tileX, tileY);
            if (wallTag !== 0n) {
                displacement =
                    (this.locTypeLoader.load(getIdFromTag(wallTag)).decorDisplacement / 2) | 0;
            }

            let entity: Entity | undefined;
            if (isEntity) {
                entity = new LocEntity(
                    id,
                    LocModelType.WALL_DECORATION_INSIDE,
                    rotation + 4,
                    heightLevel,
                    tileX,
                    tileY,
                    seqId,
                    seqRandomStart,
                    seqOverride,
                    seqRandomStartOverride,
                );
            } else {
                entity = getModel(LocModelType.WALL_DECORATION_INSIDE, rotation + 4);
            }

            const displacementX = displacement * SceneBuilder.diagonalDisplacementX[rotation];
            const displacementY = displacement * SceneBuilder.diagonalDisplacementY[rotation];

            scene.newWallDecoration(
                level,
                tileX,
                tileY,
                centerHeight,
                entity,
                undefined,
                displacementX,
                displacementY,
                tag,
                flags,
            );
        } else if (type === LocModelType.WALL_DECORATION_DIAGONAL_INSIDE) {
            const insideRotation = (rotation + 2) & 3;

            let entity: Entity | undefined;
            if (isEntity) {
                entity = new LocEntity(
                    id,
                    LocModelType.WALL_DECORATION_INSIDE,
                    insideRotation + 4,
                    heightLevel,
                    tileX,
                    tileY,
                    seqId,
                    seqRandomStart,
                    seqOverride,
                    seqRandomStartOverride,
                );
            } else {
                entity = getModel(LocModelType.WALL_DECORATION_INSIDE, insideRotation + 4);
            }

            scene.newWallDecoration(
                level,
                tileX,
                tileY,
                centerHeight,
                entity,
                undefined,
                0,
                0,
                tag,
                flags,
            );
        } else if (type === LocModelType.WALL_DECORATION_DIAGONAL_DOUBLE) {
            let displacement = LocType.DEFAULT_DECOR_DISPLACEMENT / 2;
            const wallTag = scene.getWallTag(level, tileX, tileY);
            if (wallTag !== 0n) {
                displacement =
                    (this.locTypeLoader.load(getIdFromTag(wallTag)).decorDisplacement / 2) | 0;
            }

            const insideRotation = (rotation + 2) & 3;

            let entity0: Entity | undefined;
            let entity1: Entity | undefined;
            if (isEntity) {
                entity0 = new LocEntity(
                    id,
                    LocModelType.WALL_DECORATION_INSIDE,
                    rotation + 4,
                    heightLevel,
                    tileX,
                    tileY,
                    seqId,
                    seqRandomStart,
                    seqOverride,
                    seqRandomStartOverride,
                );
                entity1 = new LocEntity(
                    id,
                    LocModelType.WALL_DECORATION_INSIDE,
                    insideRotation + 4,
                    heightLevel,
                    tileX,
                    tileY,
                    seqId,
                    seqRandomStart,
                    seqOverride,
                    seqRandomStartOverride,
                );
            } else {
                entity0 = getModel(LocModelType.WALL_DECORATION_INSIDE, rotation + 4);
                entity1 = getModel(LocModelType.WALL_DECORATION_INSIDE, insideRotation + 4);
            }

            const displacementX = displacement * SceneBuilder.diagonalDisplacementX[rotation];
            const displacementY = displacement * SceneBuilder.diagonalDisplacementY[rotation];

            scene.newWallDecoration(
                level,
                tileX,
                tileY,
                centerHeight,
                entity0,
                entity1,
                displacementX,
                displacementY,
                tag,
                flags,
            );
        }
    }

    blendUnderlays(scene: Scene, level: number, paint?: ReadonlyMap<number, TerrainPaint>): Int32Array[] {
        const colors: Int32Array[] = new Array(scene.sizeX);
        for (let i = 0; i < scene.sizeX; i++) {
            colors[i] = new Int32Array(scene.sizeY).fill(-1);
        }

        const maxSize = Math.max(scene.sizeX, scene.sizeY);

        const hues = new Int32Array(maxSize);
        const sats = new Int32Array(hues.length);
        const light = new Int32Array(hues.length);
        const mul = new Int32Array(hues.length);
        const num = new Int32Array(hues.length);

        const blendStartX = -SceneBuilder.BLEND_RADIUS;
        const blendStartY = -SceneBuilder.BLEND_RADIUS;
        const blendEndX = scene.sizeX + SceneBuilder.BLEND_RADIUS;
        const blendEndY = scene.sizeY + SceneBuilder.BLEND_RADIUS;
        const underlayIds = scene.tileUnderlays[level];
        const paintAt = (x: number, y: number) => paint?.get((level * scene.sizeX + x) * scene.sizeY + y);
        const underlayAt = (x: number, y: number) => {
            const tile = paintAt(x, y);
            if (tile) return tile.underlay;
            const id = underlayIds[x][y];
            return id > 0 ? this.underlayTypeLoader.load(id - 1) : undefined;
        };

        for (let xi = blendStartX; xi < blendEndX; xi++) {
            for (let yi = 0; yi < scene.sizeY; yi++) {
                const xEast = xi + SceneBuilder.BLEND_RADIUS;
                if (xEast >= 0 && xEast < scene.sizeX) {
                    const underlay = underlayAt(xEast, yi);
                    if (underlay) {
                        hues[yi] += underlay.getHueBlend();
                        sats[yi] += underlay.saturation;
                        light[yi] += underlay.lightness;
                        mul[yi] += underlay.getHueMultiplier();
                        num[yi]++;
                    }
                }
                const xWest = xi - SceneBuilder.BLEND_RADIUS;
                if (xWest >= 0 && xWest < scene.sizeX) {
                    const underlay = underlayAt(xWest, yi);
                    if (underlay) {
                        hues[yi] -= underlay.getHueBlend();
                        sats[yi] -= underlay.saturation;
                        light[yi] -= underlay.lightness;
                        mul[yi] -= underlay.getHueMultiplier();
                        num[yi]--;
                    }
                }
            }

            if (xi < 0 || xi >= scene.sizeX) {
                continue;
            }

            let runningHues = 0;
            let runningSat = 0;
            let runningLight = 0;
            let runningMultiplier = 0;
            let runningNumber = 0;

            for (let yi = blendStartY; yi < blendEndY; yi++) {
                const yNorth = yi + SceneBuilder.BLEND_RADIUS;
                if (yNorth >= 0 && yNorth < scene.sizeY) {
                    runningHues += hues[yNorth];
                    runningSat += sats[yNorth];
                    runningLight += light[yNorth];
                    runningMultiplier += mul[yNorth];
                    runningNumber += num[yNorth];
                }
                const ySouth = yi - SceneBuilder.BLEND_RADIUS;
                if (ySouth >= 0 && ySouth < scene.sizeY) {
                    runningHues -= hues[ySouth];
                    runningSat -= sats[ySouth];
                    runningLight -= light[ySouth];
                    runningMultiplier -= mul[ySouth];
                    runningNumber -= num[ySouth];
                }

                if (yi < 0 || yi >= scene.sizeY) {
                    continue;
                }

                const tile = paintAt(xi, yi);
                if (tile ? tile.underlay : underlayIds[xi][yi] > 0) {
                    const avgHue = ((runningHues * 256) / runningMultiplier) | 0;
                    const avgSat = (runningSat / runningNumber) | 0;
                    const avgLight = (runningLight / runningNumber) | 0;

                    colors[xi][yi] = packHsl(avgHue, avgSat, avgLight);
                }
            }
        }

        return colors;
    }

    private tilePaintAt(scene: Scene, level: number, x: number, y: number, paint?: ReadonlyMap<number, TerrainPaint>): TerrainPaint {
        const replacement = paint?.get((level * scene.sizeX + x) * scene.sizeY + y);
        if (replacement) return replacement;
        const underlayId = scene.tileUnderlays[level][x][y] - 1;
        // The high bit is an overlay flag, separate from the definition id.
        const overlayId = (scene.tileOverlays[level][x][y] & 0x7fff) - 1;
        return {
            underlay: underlayId < 0 ? undefined : this.underlayTypeLoader.load(underlayId),
            overlay: overlayId < 0 ? undefined : this.overlayTypeLoader.load(overlayId),
            shape: scene.tileShapes[level][x][y],
            rotation: scene.tileRotations[level][x][y],
        };
    }

    addTileModels(scene: Scene, smoothUnderlays: boolean, paint?: ReadonlyMap<number, TerrainPaint>, titleCoverage = false): void {
        const heights = scene.tileHeights;
        const underlayIds = scene.tileUnderlays;
        const overlayIds = scene.tileOverlays;
        const basinFacesByModel = new WeakMap<Model, ReadonlySet<number>>();

        for (let level = 0; level < scene.levels; level++) {
            const blendedColors = this.blendUnderlays(scene, level, paint);
            const lights = scene.calculateTileLights(level);

            for (let x = 1; x < scene.sizeX - 1; x++) {
                for (let y = 1; y < scene.sizeY - 1; y++) {
                    const { underlay, overlay, shape: tileShape, rotation } = this.tilePaintAt(scene, level, x, y, paint);
                    const tile = scene.tiles[level][x][y];
                    if (tile?.waterFillsFloorHole) tile.waterFillsFloorHole = false;
                    // A full, untextured magenta overlay cuts out the floor even when an underlay exists.
                    const cutout = tileShape === 0 &&
                        overlay?.textureId === -1 && overlay.primaryRgb === 0xff00ff;
                    const opening = (!underlay && !overlay) || cutout;
                    // Gameplay infers pit geometry from empty tiles. The title map specifies its openings directly.
                    const authoredPaint = paint?.get((level * scene.sizeX + x) * scene.sizeY + y);
                    if (opening && (authoredPaint?.authoredCoverage || (titleCoverage && authoredPaint))) continue;
                    const enclosedOpening = opening && this.isEnclosedFloorHole(scene, level, x, y, cutout);
                    if (!underlay && !overlay && !enclosedOpening) continue;

                    const heightSw = heights[level][x][y];
                    const heightSe = heights[level][x + 1][y];
                    const heightNe = heights[level][x + 1][y + 1];
                    const heightNw = heights[level][x][y + 1];
                    const rimY = Math.min(heightSw, heightSe, heightNe, heightNw);
                    const bottomY = Math.max(heightSw, heightSe, heightNe, heightNw) + FLOOR_HOLE_DEPTH;
                    if (enclosedOpening && tile && this.hasWaterInFloorHole(tile, basinFacesByModel, rimY, bottomY)) {
                        tile.waterFillsFloorHole = true;
                        tile.tileModel = undefined;
                        continue;
                    }
                    const floorHole = enclosedOpening && !this.hasBelowFloorLoc(scene, level, x, y, basinFacesByModel);
                    if (!underlay && !overlay && !floorHole) continue;

                    const lightSw = lights[x][y];
                    const lightSe = lights[x + 1][y];
                    const lightNe = lights[x + 1][y + 1];
                    const lightNw = lights[x][y + 1];

                    let underlayHslSw = -1;
                    let underlayHslSe = -1;
                    let underlayHslNe = -1;
                    let underlayHslNw = -1;
                    if (underlay) {
                        underlayHslSw = blendedColors[x][y];
                        underlayHslSe = blendedColors[x + 1][y];
                        underlayHslNe = blendedColors[x + 1][y + 1];
                        underlayHslNw = blendedColors[x][y + 1];
                        if (underlayHslSe === -1 || !smoothUnderlays) {
                            underlayHslSe = underlayHslSw;
                        }
                        if (underlayHslNe === -1 || !smoothUnderlays) {
                            underlayHslNe = underlayHslSw;
                        }
                        if (underlayHslNw === -1 || !smoothUnderlays) {
                            underlayHslNw = underlayHslSw;
                        }
                    } else if (!overlay) {
                        // An enclosed hole (the tile was not skipped above): its pit model is built below.
                        underlayHslSw = underlayHslSe = underlayHslNe = underlayHslNw = FLOOR_HOLE_HSL;
                    }

                    let underlayRgb = 0;
                    if (underlayHslSw !== -1) {
                        underlayRgb = HSL_RGB_MAP[adjustUnderlayLight(underlayHslSw, 96)];
                    }

                    let tileModel: SceneTileModel;
                    if (floorHole) {
                        tileModel = this.buildFloorHoleModel(
                            x,
                            y,
                            heightSw,
                            heightSe,
                            heightNe,
                            heightNw,
                        );
                        // A closed trapdoor is flat; the server opens it in place without rebuilding terrain.
                        this.deepenFloorHole(tileModel, this.openedShaftDepth(scene, level, x, y));
                    } else if (!overlay) {
                        tileModel = new SceneTileModel(
                            0,
                            0,
                            -1,
                            x,
                            y,
                            heightSw,
                            heightSe,
                            heightNe,
                            heightNw,
                            lightSw,
                            lightSe,
                            lightNe,
                            lightNw,
                            underlayHslSw,
                            underlayHslSe,
                            underlayHslNe,
                            underlayHslNw,
                            0,
                            0,
                            underlayRgb,
                            0,
                        );
                    } else {
                        const shape = tileShape + 1;

                        let overlayHsl: number;
                        let overlayMinimapHsl: number;
                        if (
                            overlay.textureId !== -1 &&
                            this.locModelLoader.textureLoader.isSd(overlay.textureId)
                        ) {
                            overlayMinimapHsl = this.locModelLoader.textureLoader.getAverageHsl(
                                overlay.textureId,
                            );
                            overlayHsl = -1;
                        } else if (overlay.primaryRgb === 0xff00ff) {
                            overlayHsl = overlayMinimapHsl = -2;
                        } else {
                            overlayHsl = overlayMinimapHsl = packHsl(
                                overlay.hue,
                                overlay.saturation,
                                overlay.lightness,
                            );
                        }

                        if (overlay.secondaryRgb !== -1) {
                            overlayMinimapHsl = packHsl(
                                overlay.secondaryHue,
                                overlay.secondarySaturation,
                                overlay.secondaryLightness,
                            );
                        }

                        let overlayRgb = 0;
                        if (overlayMinimapHsl !== -2) {
                            overlayRgb = HSL_RGB_MAP[adjustOverlayLight(overlayMinimapHsl, 96)];
                        }

                        // if (overlayMinimapHsl === -2) {
                        //     overlayMinimapHsl = overlayHsl;
                        // }

                        tileModel = new SceneTileModel(
                            shape,
                            rotation,
                            overlay.textureId,
                            x,
                            y,
                            heightSw,
                            heightSe,
                            heightNe,
                            heightNw,
                            lightSw,
                            lightSe,
                            lightNe,
                            lightNw,
                            underlayHslSw,
                            underlayHslSe,
                            underlayHslNe,
                            underlayHslNw,
                            overlayHsl,
                            overlayMinimapHsl,
                            underlayRgb,
                            overlayRgb,
                        );
                    }

                    if (tile && tileModel.hiddenFaces.length) {
                        for (const face of tileModel.hiddenFaces) {
                            const ys = face.vertices.map(vertex => vertex.y);
                            if (!this.hasWaterInFloorHole(tile, basinFacesByModel,
                                Math.min(...ys), Math.max(...ys) + FLOOR_HOLE_DEPTH, face.vertices)) continue;
                            face.waterFillsGap = true;
                            if (!tileModel.faces.length && tileModel.shape <= 1) tile.waterFillsFloorHole = true;
                        }
                    }
                    // Pit faces stay untextured in HD too, independent of the cutout's ground materials.
                    if (!floorHole) {
                        tileModel.underlayId = underlayIds[level][x][y];
                        tileModel.overlayId = overlayIds[level][x][y] & 0x7fff;
                        tileModel.applySurfaceTextures(underlay?.visualTexture, overlay?.visualTexture);
                        const overlayTint = overlay?.visualTexture && overlay.primaryRgb !== 0xff00ff
                            ? packHsl(overlay.hue, overlay.saturation, overlay.lightness) : undefined;
                        const underlayTint = underlay?.visualTexture && underlayHslSw !== -1 ? [
                            underlayHslSw,
                            blendedColors[x + 1][y] === -1 ? underlayHslSw : blendedColors[x + 1][y],
                            blendedColors[x + 1][y + 1] === -1 ? underlayHslSw : blendedColors[x + 1][y + 1],
                            blendedColors[x][y + 1] === -1 ? underlayHslSw : blendedColors[x][y + 1],
                        ] as const : undefined;
                        if (overlayTint !== undefined || underlayTint !== undefined) {
                            // Native terrain tint starts at 74 and subtracts the corner's baked shadow.
                            tileModel.applyVisualFloorTint([
                                74 - scene.getTileLightOcclusion(level, x, y),
                                74 - scene.getTileLightOcclusion(level, x + 1, y),
                                74 - scene.getTileLightOcclusion(level, x + 1, y + 1),
                                74 - scene.getTileLightOcclusion(level, x, y + 1),
                            ], underlayTint, overlayTint);
                        }
                    }
                    scene.newTileModel(level, x, y, tileModel);
                }
            }
        }
        this.terrainAppearance?.addSurfaceBlends?.(scene, (level, x, y) =>
            scene.isWithinBounds(level, x, y) && !this.terrainOverrides.has(`${x},${y},${level}`)
                ? this.tilePaintAt(scene, level, x, y, paint) : undefined);
    }

    private hasWaterInFloorHole(
        tile: SceneTile, basinFacesByModel: WeakMap<Model, ReadonlySet<number>>, rimY: number, bottomY: number,
        opening?: readonly Readonly<{ x: number; z: number }>[],
    ): boolean {
        const fixtures = tile.floorDecoration ? [...tile.locs, tile.floorDecoration] : tile.locs;
        for (const fixture of fixtures) {
            const model = fixture.entity instanceof Model ? fixture.entity : this.locModelLoader.getModelAnimated(
                this.locTypeLoader.load(getIdFromTag(fixture.tag)), fixture.flags & 31, (fixture.flags >> 6) & 3, -1, -1,
            );
            if (!model) continue;
            let basinFaces = basinFacesByModel.get(model);
            if (!basinFaces) {
                basinFaces = findModelBasinFaces(model);
                basinFacesByModel.set(model, basinFaces);
            }
            if (modelWaterOverlapsFloorHole(model, basinFaces,
                tile.x * 128 + 64 - fixture.x, tile.y * 128 + 64 - fixture.y,
                rimY - fixture.height, bottomY - fixture.height,
                opening?.map(point => ({ x: point.x - fixture.x, z: point.z - fixture.y })))) return true;
        }
        return false;
    }

    /**
     * True when a floor-less tile is enclosed by floor on all four sides (a ladder or
     * trapdoor opening inside a building) rather than an unloaded map edge. Those holes
     * get a pit model so the sky is not visible through them.
     */
    private isEnclosedFloorHole(scene: Scene, level: number, x: number, y: number, visibleFloorOnly = false): boolean {
        const floored = (tileX: number, tileY: number): boolean => {
            if (tileX < 0 || tileY < 0 || tileX >= scene.sizeX || tileY >= scene.sizeY) return false;
            const underlay = scene.tileUnderlays[level][tileX][tileY] > 0;
            const overlayId = (scene.tileOverlays[level][tileX][tileY] & 0x7fff) - 1;
            if (!visibleFloorOnly || overlayId === -1) return underlay || overlayId !== -1;
            const overlay = this.overlayTypeLoader.load(overlayId);
            // Full transparent overlays hide their underlay too: adjacent cutouts cannot enclose a new pit.
            return overlay.textureId !== -1 || overlay.primaryRgb !== 0xff00ff ||
                (scene.tileShapes[level][tileX][tileY] !== 0 && underlay);
        };
        return floored(x - 1, y) && floored(x + 1, y) && floored(x, y - 1) && floored(x, y + 1);
    }

    /** Scenery can supply the surface below an opening, such as a shaft or a basin. */
    private hasBelowFloorLoc(scene: Scene, level: number, x: number, y: number,
        testedBasinFaces?: WeakMap<Model, ReadonlySet<number>>,
    ): boolean {
        const tile = scene.tiles[level][x][y];
        if (!tile) return false;
        const entities = [tile.floorDecoration?.entity, tile.wall?.entity0, tile.wall?.entity1,
            tile.wallDecoration?.entity0, tile.wallDecoration?.entity1, ...tile.locs.map(loc => loc.entity)];
        return entities.some(entity => {
            if (!entity) return false;
            if (entity instanceof Model) {
                // Basin water only keeps openings it intersects. The caller has tested that above.
                if (testedBasinFaces?.get(entity)?.size) return false;
                return (entity.contourVerticesY ?? entity.verticesY).some(height => height > 0);
            }
            if (entity instanceof ModelData) return entity.verticesY.some(height => height > 0);
            // Animated/multiloc geometry is deferred: do not put an opaque floor through an unknown model.
            return true;
        });
    }

    /**
     * How far below the floor the open variant of a closed trapdoor on this tile reaches: the
     * server swaps it in place (1579 to 1581, 2446 to 2445) and the open variant is a same-named
     * loc next to it in the cache. 0 when the tile has no such loc.
     */
    private openedShaftDepth(scene: Scene, level: number, x: number, y: number): number {
        const tile = scene.tiles[level][x][y];
        if (!tile) return 0;
        let depth = 0;
        for (const loc of [tile.floorDecoration, tile.wall, tile.wallDecoration, ...tile.locs]) {
            if (!loc) continue;
            const id = getIdFromTag(loc.tag);
            const closed = this.locTypeLoader.load(id);
            if (!closed.actions.some(action => action?.toLowerCase() === "open")) continue;
            for (let variantId = Math.max(0, id - 2); variantId <= id + 2; variantId++) {
                if (variantId === id || this.locTypeLoader.load(variantId)?.name !== closed.name) continue;
                depth = Math.max(depth, this.locDepthBelowFloor(variantId, loc.flags & 0x3f, (loc.flags >> 6) & 3));
            }
        }
        return depth;
    }

    /** The lowest vertex of a loc's model below its floor (terrain y grows downwards), or 0. */
    private locDepthBelowFloor(id: number, type: LocModelType, rotation: number): number {
        const locType = this.locTypeLoader.load(id);
        const model = locType && this.locModelLoader.getLocModelData(locType, type, rotation);
        let depth = 0;
        for (let i = 0; model && i < model.verticesCount; i++) depth = Math.max(depth, model.verticesY[i]);
        return depth;
    }

    /** Lowers a pit's bottom so a shaft `shaftDepth` deep stays fully in front of it. */
    private deepenFloorHole(pit: SceneTileModel, shaftDepth: number): void {
        if (shaftDepth <= 0 || pit.floorHoleRimY === undefined || pit.floorHoleBottomY === undefined) return;
        const bottomY = pit.floorHoleRimY + shaftDepth + FLOOR_HOLE_SHAFT_CLEARANCE;
        if (bottomY <= pit.floorHoleBottomY) return;
        for (const face of pit.faces) {
            for (const vertex of face.vertices) {
                if (vertex.y === pit.floorHoleBottomY) vertex.y = bottomY;
            }
        }
        pit.floorHoleBottomY = bottomY;
    }

    /**
     * A ladder/trapdoor opening: the tile's top rim sits at the map heights and a black pit
     * drops FLOOR_HOLE_DEPTH below it, with dark walls linking the two so the opening reads
     * as a hole instead of a painted square. Terrain y is stored negated (higher ground is
     * more negative), so below the floor means a larger y. Faces are added in both windings
     * because terrain back-face culling is a client setting (the constructor's flat quad is
     * dropped).
     */
    private buildFloorHoleModel(
        x: number,
        y: number,
        heightSw: number,
        heightSe: number,
        heightNe: number,
        heightNw: number,
    ): SceneTileModel {
        const model = new SceneTileModel(
            0,
            0,
            -1,
            x,
            y,
            heightSw,
            heightSe,
            heightNe,
            heightNw,
            0,
            0,
            0,
            0,
            FLOOR_HOLE_HSL,
            FLOOR_HOLE_HSL,
            FLOOR_HOLE_HSL,
            FLOOR_HOLE_HSL,
            -1,
            -1,
            0,
            0,
        );

        const rimY = Math.max(heightSw, heightSe, heightNe, heightNw);
        const bottomY = rimY + FLOOR_HOLE_DEPTH;
        model.floorHoleRimY = rimY;
        model.floorHoleBottomY = bottomY;
        // The walls stand just outside the tile, beneath the neighbouring floor.
        const westX = x * 128 - FLOOR_HOLE_WALL_OUTSET;
        const eastX = x * 128 + 128 + FLOOR_HOLE_WALL_OUTSET;
        const southZ = y * 128 - FLOOR_HOLE_WALL_OUTSET;
        const northZ = y * 128 + 128 + FLOOR_HOLE_WALL_OUTSET;
        const vertex = (vx: number, vy: number, vz: number, hsl: number) => ({
            x: vx,
            y: vy,
            z: vz,
            hsl,
            u: 0,
            v: 0,
            textureId: -1,
        });
        const sw = vertex(westX, heightSw, southZ, FLOOR_HOLE_WALL_HSL);
        const se = vertex(eastX, heightSe, southZ, FLOOR_HOLE_WALL_HSL);
        const ne = vertex(eastX, heightNe, northZ, FLOOR_HOLE_WALL_HSL);
        const nw = vertex(westX, heightNw, northZ, FLOOR_HOLE_WALL_HSL);
        const bsw = vertex(westX, bottomY, southZ, FLOOR_HOLE_HSL);
        const bse = vertex(eastX, bottomY, southZ, FLOOR_HOLE_HSL);
        const bne = vertex(eastX, bottomY, northZ, FLOOR_HOLE_HSL);
        const bnw = vertex(westX, bottomY, northZ, FLOOR_HOLE_HSL);

        const addQuad = (a: any, b: any, c: any, d: any): void => {
            model.faces.push({ isOverlay: false, vertices: [a, b, c] });
            model.faces.push({ isOverlay: false, vertices: [a, c, d] });
            model.faces.push({ isOverlay: false, vertices: [a, c, b] });
            model.faces.push({ isOverlay: false, vertices: [a, d, c] });
        };
        // The constructor's flat quad at floor level would cover the pit.
        model.isFloorHole = true;
        model.faces.length = 0;
        addQuad(bsw, bse, bne, bnw); // pit bottom
        addQuad(sw, se, bse, bsw); // south wall
        addQuad(se, ne, bne, bse); // east wall
        addQuad(ne, nw, bnw, bne); // north wall
        addQuad(nw, sw, bsw, bnw); // west wall
        model.normalFaceCount = model.faces.length;
        return model;
    }

    // ====================================================================
    // REBUILD_REGION — Instance scene building
    // ====================================================================

    /**
     * Build a scene from instance template chunks.
     *
     * Each template chunk maps an 8×8 destination area to an 8×8 source area
     * in the cache, optionally rotated. The scene is built as one monolithic
     * 104×104 tile grid (13 chunks × 8 tiles).
     *
     * @param templateChunks 4×13×13 grid of packed template references (-1 = empty)
     * @param smoothUnderlays Whether to smooth underlay colors
     * @param locLoadType Whether to load loc models
     * @param xteas Optional XTEA keys to merge (from REBUILD_REGION packet)
     */
    buildInstanceScene(
        templateChunks: number[][][],
        _baseX: number,
        _baseY: number,
        sizeX: number,
        sizeY: number,
        smoothUnderlays: boolean = false,
        locLoadType: LocLoadType = LocLoadType.MODELS,
    ): Scene {
        return finishBuild(this.buildInstanceSceneSteps(templateChunks, _baseX, _baseY, sizeX, sizeY, smoothUnderlays, locLoadType));
    }

    *buildInstanceSceneSteps(
        templateChunks: number[][][],
        _baseX: number,
        _baseY: number,
        sizeX: number,
        sizeY: number,
        smoothUnderlays: boolean = false,
        locLoadType: LocLoadType = LocLoadType.MODELS,
    ): Generator<void, Scene> {
        const scene = new Scene(Scene.MAX_LEVELS, INSTANCE_SIZE, INSTANCE_SIZE);
        const paint = this.terrainAppearance ? new Map<number, TerrainPaint>() : undefined;

        // Phase 1: Load all source region archives referenced by the template grid
        const archives = this.loadInstanceRegionArchives(templateChunks, this.xteasMap, locLoadType);

        // Phase 2: Decode terrain chunk-by-chunk
        const terrainRowOffsets = new Map<Int8Array, Uint32Array>();
        for (let plane = 0; plane < PLANE_COUNT; plane++) {
            for (let cx = 0; cx < INSTANCE_CHUNK_COUNT; cx++) {
                for (let cy = 0; cy < INSTANCE_CHUNK_COUNT; cy++) {
                    yield;
                    const packed = templateChunks[plane]?.[cx]?.[cy] ?? -1;
                    if (packed === -1) {
                        this.clearTerrainChunk(scene, plane, cx * CHUNK_SIZE, cy * CHUNK_SIZE);
                        continue;
                    }
                    const {
                        plane: sourcePlane,
                        chunkX,
                        chunkY,
                        rotation,
                    } = unpackTemplateChunk(packed);
                    const regionId = ((chunkX >> 3) << 8) | (chunkY >> 3);
                    const archive = archives.get(regionId);
                    if (!archive?.terrain) {
                        this.clearTerrainChunk(scene, plane, cx * CHUNK_SIZE, cy * CHUNK_SIZE);
                        continue;
                    }
                    const sourceChunkX = (chunkX & 7) * CHUNK_SIZE;
                    const sourceChunkY = (chunkY & 7) * CHUNK_SIZE;
                    const noiseXOffset = (chunkX - cx) * CHUNK_SIZE;
                    const noiseYOffset = (chunkY - cy) * CHUNK_SIZE;
                    let rowOffsets = terrainRowOffsets.get(archive.terrain);
                    if (!rowOffsets) {
                        rowOffsets = this.indexTerrainRows(scene, archive.terrain);
                        terrainRowOffsets.set(archive.terrain, rowOffsets);
                    }
                    this.decodeInstanceTerrainChunk(
                        scene,
                        archive.terrain,
                        plane,
                        cx * CHUNK_SIZE,
                        cy * CHUNK_SIZE,
                        sourcePlane,
                        sourceChunkX,
                        sourceChunkY,
                        rotation,
                        noiseXOffset,
                        noiseYOffset,
                        rowOffsets,
                        archive.paint,
                        paint,
                    );
                }
            }
        }

        // Phase 2b: Fill missing terrain for plane 0 empty chunks
        for (let cx = 0; cx < INSTANCE_CHUNK_COUNT; cx++) {
            for (let cy = 0; cy < INSTANCE_CHUNK_COUNT; cy++) {
                const packed = templateChunks[0]?.[cx]?.[cy] ?? -1;
                if (packed === -1) {
                    this.fillMissingTerrain(
                        scene,
                        cx * CHUNK_SIZE,
                        cy * CHUNK_SIZE,
                        CHUNK_SIZE,
                        CHUNK_SIZE,
                    );
                }
            }
        }

        // Phase 3: Decode locs chunk-by-chunk
        for (let plane = 0; plane < PLANE_COUNT; plane++) {
            for (let cx = 0; cx < INSTANCE_CHUNK_COUNT; cx++) {
                for (let cy = 0; cy < INSTANCE_CHUNK_COUNT; cy++) {
                    yield;
                    const packed = templateChunks[plane]?.[cx]?.[cy] ?? -1;
                    if (packed === -1) continue;
                    const {
                        plane: sourcePlane,
                        chunkX,
                        chunkY,
                        rotation,
                    } = unpackTemplateChunk(packed);
                    const regionId = ((chunkX >> 3) << 8) | (chunkY >> 3);
                    const archive = archives.get(regionId);
                    if (!archive?.loc) continue;
                    const sourceChunkX = (chunkX & 7) * CHUNK_SIZE;
                    const sourceChunkY = (chunkY & 7) * CHUNK_SIZE;
                    this.decodeInstanceLocs(
                        scene,
                        archive.loc,
                        plane,
                        cx * CHUNK_SIZE,
                        cy * CHUNK_SIZE,
                        sourcePlane,
                        sourceChunkX,
                        sourceChunkY,
                        rotation,
                        locLoadType,
                        archive.appearance,
                    );
                }
            }
        }

        // Phase 4: Post-processing (same as buildScene)
        yield;
        this.addTileModels(scene, smoothUnderlays, paint);
        yield;
        scene.setTileMinLevels();
        this.setFloorCollision(scene);
        if (locLoadType === LocLoadType.MODELS) {
            scene.light(this.locModelLoader.textureLoader, -50, -10, -50, this.locModelLoader.nativeWorldLighting);
        }
        scene.applyBridgeLinks();
        scene.setTileMinLevels();

        yield;
        return scene;
    }

    /**
     * Load all cache region archives referenced by the template chunks.
     */
    private loadInstanceRegionArchives(
        templateChunks: number[][][],
        xteas: Map<number, number[]>,
        locLoadType: LocLoadType,
    ): Map<number, { terrain?: Int8Array; loc?: Int8Array; paint?: ReadonlyMap<number, TerrainPaint>; appearance?: SceneryAppearance }> {
        const regions = deriveRegionsFromTemplates(templateChunks);
        const archives = new Map<number, { terrain?: Int8Array; loc?: Int8Array; paint?: ReadonlyMap<number, TerrainPaint>; appearance?: SceneryAppearance }>();

        for (const regionId of regions) {
            const mapX = (regionId >> 8) & 0xff;
            const mapY = regionId & 0xff;
            const terrain = this.mapFileLoader.getTerrainData(mapX, mapY, xteas);
            const loc = this.mapFileLoader.getLocData(mapX, mapY, xteas);
            console.log(
                `[SceneBuilder] loadInstanceRegion ${regionId} (m${mapX}_${mapY}): terrain=${
                    terrain?.length ?? "null"
                } loc=${loc?.length ?? "null"}`,
            );
            const paint = terrain && this.terrainAppearance?.(mapX, mapY, terrain, this.newTerrainFormat);
            const appearance = loc && locLoadType === LocLoadType.MODELS
                ? this.sceneryAppearanceForMap(mapX, mapY, loc) : undefined;
            archives.set(regionId, { terrain: terrain ?? undefined, loc: loc ?? undefined, paint, appearance });
        }

        return archives;
    }

    private indexTerrainRows(scene: Scene, data: Int8Array): Uint32Array {
        const offsets = new Uint32Array(Scene.MAX_LEVELS * Scene.MAP_SQUARE_SIZE ** 2 / CHUNK_SIZE);
        const buffer = new ByteBuffer(data);
        for (let row = 0; row < offsets.length; row++) {
            offsets[row] = buffer.offset;
            for (let tile = 0; tile < CHUNK_SIZE; tile++) {
                this.decodeTerrainTile(scene, buffer, -1, -1, -1, 0, 0, 0, false);
            }
        }
        return offsets;
    }

    /** Decode only the selected 8×8 terrain tiles, retaining destination height/noise rules. */
    private decodeInstanceTerrainChunk(
        scene: Scene,
        regionMapData: Int8Array,
        targetPlane: number,
        chunkSceneX: number,
        chunkSceneY: number,
        sourcePlane: number,
        sourceChunkX: number,
        sourceChunkY: number,
        rotation: number,
        noiseXOffset: number,
        noiseYOffset: number,
        rowOffsets: Uint32Array,
        sourcePaint?: ReadonlyMap<number, TerrainPaint>,
        paint?: Map<number, TerrainPaint>,
    ): void {
        // Clear bridge collision flags in the chunk area before decoding
        const collisionMap = scene.collisionMaps[targetPlane];
        if (collisionMap) {
            for (let x = chunkSceneX; x < chunkSceneX + CHUNK_SIZE; x++) {
                for (let y = chunkSceneY; y < chunkSceneY + CHUNK_SIZE; y++) {
                    if (collisionMap.isWithinBounds(x, y)) {
                        collisionMap.unflag(x, y, 0x40000000);
                    }
                }
            }
        }

        const buffer = new ByteBuffer(regionMapData);

        for (let x = sourceChunkX; x < sourceChunkX + CHUNK_SIZE; x++) {
            const sourceTile = (sourcePlane * Scene.MAP_SQUARE_SIZE + x) * Scene.MAP_SQUARE_SIZE + sourceChunkY;
            buffer.offset = rowOffsets[sourceTile / CHUNK_SIZE];
            for (let y = sourceChunkY; y < sourceChunkY + CHUNK_SIZE; y++) {
                const localX = x & 7;
                const localY = y & 7;
                const destX = chunkSceneX + rotateChunkX(localX, localY, rotation);
                const destY = chunkSceneY + rotateChunkY(localX, localY, rotation);
                const noiseX = chunkSceneX + localX + noiseXOffset;
                const noiseY = chunkSceneY + localY + noiseYOffset;
                this.decodeTerrainTile(
                    scene,
                    buffer,
                    targetPlane,
                    destX,
                    destY,
                    noiseX - destX,
                    noiseY - destY,
                    rotation,
                    true,
                );
                const tile = sourcePaint?.get((sourcePlane * 64 + x) * 64 + y);
                if (paint && tile) {
                    const rotated = rotation === 0 ? tile : { ...tile, rotation: (tile.rotation + rotation) & 3 };
                    this.setCompatiblePaint(scene, paint, targetPlane, destX, destY, rotated);
                }
            }
        }
    }

    /**
     * Clear an 8×8 terrain chunk with edge blending from adjacent chunks.
     */
    private clearTerrainChunk(
        scene: Scene,
        level: number,
        chunkSceneX: number,
        chunkSceneY: number,
    ): void {
        // Zero all heights in the chunk (reference does NOT clear tileRenderFlags here)
        for (let lx = 0; lx < CHUNK_SIZE; lx++) {
            for (let ly = 0; ly < CHUNK_SIZE; ly++) {
                const x = lx + chunkSceneX;
                const y = ly + chunkSceneY;
                if (x >= 0 && x < scene.sizeX && y >= 0 && y < scene.sizeY) {
                    scene.tileHeights[level][x][y] = 0;
                }
            }
        }

        // Copy left edge heights from west neighbor
        if (chunkSceneX > 0) {
            for (let ly = 1; ly < CHUNK_SIZE; ly++) {
                const x = chunkSceneX;
                const y = ly + chunkSceneY;
                if (x < scene.sizeX && y >= 0 && y < scene.sizeY) {
                    scene.tileHeights[level][x][y] = scene.tileHeights[level][x - 1][y];
                }
            }
        }

        // Copy top edge heights from south neighbor
        if (chunkSceneY > 0) {
            for (let lx = 1; lx < CHUNK_SIZE; lx++) {
                const x = lx + chunkSceneX;
                const y = chunkSceneY;
                if (x >= 0 && x < scene.sizeX && y < scene.sizeY) {
                    scene.tileHeights[level][x][y] = scene.tileHeights[level][x][y - 1];
                }
            }
        }

        // Copy corner from diagonal neighbor
        if (
            chunkSceneX > 0 &&
            chunkSceneY >= 0 &&
            chunkSceneX < scene.sizeX &&
            chunkSceneY < scene.sizeY
        ) {
            if (chunkSceneX > 0 && scene.tileHeights[level][chunkSceneX - 1][chunkSceneY] !== 0) {
                scene.tileHeights[level][chunkSceneX][chunkSceneY] =
                    scene.tileHeights[level][chunkSceneX - 1][chunkSceneY];
            } else if (
                chunkSceneY > 0 &&
                scene.tileHeights[level][chunkSceneX][chunkSceneY - 1] !== 0
            ) {
                scene.tileHeights[level][chunkSceneX][chunkSceneY] =
                    scene.tileHeights[level][chunkSceneX][chunkSceneY - 1];
            } else if (
                chunkSceneX > 0 &&
                chunkSceneY > 0 &&
                scene.tileHeights[level][chunkSceneX - 1][chunkSceneY - 1] !== 0
            ) {
                scene.tileHeights[level][chunkSceneX][chunkSceneY] =
                    scene.tileHeights[level][chunkSceneX - 1][chunkSceneY - 1];
            }
        }
    }

    /**
     * Fill missing terrain for empty chunks on plane 0 by smoothing edge heights.
     */
    private fillMissingTerrain(
        scene: Scene,
        startSceneX: number,
        startSceneY: number,
        width: number,
        height: number,
    ): void {
        for (let sceneY = startSceneY; sceneY <= startSceneY + height; sceneY++) {
            for (let sceneX = startSceneX; sceneX <= width + startSceneX; sceneX++) {
                if (sceneX >= 0 && sceneX < scene.sizeX && sceneY >= 0 && sceneY < scene.sizeY) {
                    scene.tileLightOcclusions[0][sceneX][sceneY] = 127;
                    if (sceneX === startSceneX && sceneX > 0) {
                        scene.tileHeights[0][sceneX][sceneY] =
                            scene.tileHeights[0][sceneX - 1][sceneY];
                    }
                    if (sceneX === width + startSceneX && sceneX < scene.sizeX - 1) {
                        scene.tileHeights[0][sceneX][sceneY] =
                            scene.tileHeights[0][sceneX + 1][sceneY];
                    }
                    if (sceneY === startSceneY && sceneY > 0) {
                        scene.tileHeights[0][sceneX][sceneY] =
                            scene.tileHeights[0][sceneX][sceneY - 1];
                    }
                    if (sceneY === startSceneY + height && sceneY < scene.sizeY - 1) {
                        scene.tileHeights[0][sceneX][sceneY] =
                            scene.tileHeights[0][sceneX][sceneY + 1];
                    }
                }
            }
        }
    }

    /**
     * Decode locs for an 8×8 instance chunk from a source region with rotation.
     */
    private decodeInstanceLocs(
        scene: Scene,
        regionLocData: Int8Array,
        targetPlane: number,
        chunkSceneX: number,
        chunkSceneY: number,
        sourcePlane: number,
        sourceChunkX: number,
        sourceChunkY: number,
        rotation: number,
        locLoadType: LocLoadType,
        appearance?: SceneryAppearance,
    ): void {
        const buffer = new ByteBuffer(regionLocData);
        let id = -1;
        let locsMatched = 0;
        let locsTotal = 0;
        let idDelta: number;
        while ((idDelta = buffer.readSmart3()) !== 0) {
            id += idDelta;

            let pos = 0;
            let posDelta: number;
            while ((posDelta = buffer.readUnsignedSmart()) !== 0) {
                pos += posDelta - 1;

                const localY = pos & 0x3f;
                const localX = (pos >> 6) & 0x3f;
                const localPlane = pos >> 12;

                const attributes = buffer.readUnsignedByte();
                const type: LocModelType = attributes >> 2;
                const orientation = attributes & 0x3;
                locsTotal++;

                if (
                    localPlane === sourcePlane &&
                    localX >= sourceChunkX &&
                    localX < sourceChunkX + CHUNK_SIZE &&
                    localY >= sourceChunkY &&
                    localY < sourceChunkY + CHUNK_SIZE
                ) {
                    locsMatched++;
                    const locType = this.locTypeLoader.load(id);
                    const sizeX = locType.sizeX;
                    const sizeY = locType.sizeY;

                    const sceneX =
                        chunkSceneX +
                        rotateObjectChunkX(
                            localX & 7,
                            localY & 7,
                            rotation,
                            sizeX,
                            sizeY,
                            orientation,
                        );
                    const sceneY =
                        chunkSceneY +
                        rotateObjectChunkY(
                            localX & 7,
                            localY & 7,
                            rotation,
                            sizeX,
                            sizeY,
                            orientation,
                        );

                    if (
                        sceneX > 0 &&
                        sceneY > 0 &&
                        sceneX < scene.sizeX - 1 &&
                        sceneY < scene.sizeY - 1
                    ) {
                        // Overrides use destination tiles and orientation, after chunk rotation.
                        // A server-spawned loc suppresses the template hotspot at that tile.
                        const finalRotation = (orientation + rotation) & 3;
                        const override = this.getLocOverride(sceneX, sceneY, targetPlane, id, type, finalRotation);
                        const finalId = resolveLocOverrideId(override, id);
                        if (finalId < 0) continue;
                        const moved = Number.isFinite(override?.moveToX) && Number.isFinite(override?.moveToY);
                        const targetX = moved ? override!.moveToX! | 0 : sceneX;
                        const targetY = moved ? override!.moveToY! | 0 : sceneY;
                        if (targetX <= 0 || targetY <= 0 || targetX >= scene.sizeX - 1 || targetY >= scene.sizeY - 1) continue;

                        let collisionLevel = targetPlane;
                        if ((scene.tileRenderFlags[1]?.[targetX]?.[targetY] & 0x2) === 0x2) {
                            collisionLevel = targetPlane - 1;
                        }

                        const collisionMap =
                            collisionLevel >= 0 ? scene.collisionMaps[collisionLevel] : undefined;

                        this.addLoc(
                            scene,
                            targetPlane,
                            targetX,
                            targetY,
                            finalId,
                            type,
                            override?.newRotation ?? finalRotation,
                            collisionMap,
                            locLoadType,
                            override?.seqId,
                            override?.seqRandomStart,
                            targetPlane,
                            false,
                            override ? undefined : appearance?.(id, pos, attributes),
                        );
                    }
                }
            }
        }
        if (locsMatched > 0 || locsTotal > 100) {
            console.log(
                `[SceneBuilder] decodeInstanceLocs: plane=${targetPlane} chunk=(${chunkSceneX},${chunkSceneY}) src=(${sourceChunkX},${sourceChunkY}) srcPlane=${sourcePlane}: ${locsMatched}/${locsTotal} matched`,
            );
        }
    }
}
