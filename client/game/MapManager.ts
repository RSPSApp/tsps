import { CHUNK_SIZE } from "../common/instance/InstanceTypes";
import { MapFileIndex, getMapSquareId } from "../rs/map/MapFileIndex";
import { Scene } from "../rs/scene/Scene";
import { Camera } from "./Camera";
import { ClientState } from "./ClientState";

// Returns squared distance (no sqrt needed for sorting)
function getMapDistanceSq(x: number, z: number, mapX: number, mapY: number): number {
    const centerX = mapX * Scene.MAP_SQUARE_SIZE + 32;
    const centerY = mapY * Scene.MAP_SQUARE_SIZE + 32;
    const dx = Math.max(Math.abs(x - centerX) - 32, 0);
    const dz = Math.max(Math.abs(z - centerY) - 32, 0);
    return dx * dx + dz * dz;
}

function countMapsWithinAxis(position: number, range: number, minMap: number, maxMap: number): number {
    // A square touching the view at its upper edge also intersects the footprint.
    const first = Math.ceil((position - range) / Scene.MAP_SQUARE_SIZE) - 1;
    const last = Math.floor((position + range) / Scene.MAP_SQUARE_SIZE);
    return Math.max(0, Math.min(last, maxMap) - Math.max(first, minMap) + 1);
}

type LoadMapFunction = (mapX: number, mapY: number, streamGeneration?: number) => void;

const MAP_LOAD_RETRY_BASE_DELAY_MS = 250;
const MAP_LOAD_RETRY_MAX_DELAY_MS = 5000;

export interface MapSquare {
    farOnly?: boolean;
    mapX: number;
    mapY: number;
    getRenderBaseTileX?(): number;
    getRenderBaseTileY?(): number;
    getLocalTileSpan?(): number;

    canRender(frameCount: number): boolean;

    /** GPU buffer bytes for this square, when the backend can report them. */
    readonly geometryGpuBytes?: number;

    delete(): void;
}

interface MapStreamingPolicy {
    concurrency: number;
    waitForVisible: boolean;
    preloadOffscreen: boolean;
    retainOffscreen: boolean;
}

type MapListener<T> = { changed(map: T, replaced?: T): void }["changed"];

export class MapManager<T extends MapSquare> {
    readonly preMapLoadListeners = new Set<MapListener<T>>();
    readonly mapAddedListeners = new Set<MapListener<T>>();
    readonly mapRemovedListeners = new Set<MapListener<T>>();

    static readonly MAX_MAP_X = 100;
    static readonly MAX_MAP_Y = 200;
    // OSRS top-level scene window is 104x104 tiles, rebased by server packets.
    static readonly SCENE_STREAM_SIZE_TILES = 104;
    static readonly SCENE_STREAM_HALF_TILES = MapManager.SCENE_STREAM_SIZE_TILES >> 1;
    // OSRS preferences use 0..5 levels; distant scenery can request a wider static window.
    static readonly SCENE_EXPANDED_STEP_TILES = 8;
    // Keep the default browser view together; farther scenery streams after publication.
    static readonly SCENE_READY_RANGE_TILES = 25;
    static readonly SCENE_MAX_EXPANDED_LEVEL = 20;
    // Scene base rebases when local player exits [16, 88) in the 104x104 window.
    static readonly SCENE_REBASE_MIN_LOCAL_TILE = 16;
    static readonly SCENE_REBASE_MAX_LOCAL_TILE = 88;

    static getSceneryPadding(renderDistance: number): number {
        // At a rebase edge only 16 tiles remain; load the rest of the view outside the scene.
        return Math.ceil(
            Math.max(0, renderDistance - MapManager.SCENE_REBASE_MIN_LOCAL_TILE) /
                MapManager.SCENE_EXPANDED_STEP_TILES,
        );
    }

    /** The Low preset only builds squares within render distance + margin (tests flip this). */
    static lowEnd: boolean = false;
    static readonly LOW_END_RANGE_MARGIN_TILES = 16;
    // Re-evaluate the in-range set once the player has walked this far since the last grid build.
    static readonly LOW_END_REBUILD_MOVE_TILES = 8;

    static mapIntersectBox: number[][] = [
        [0, (-Scene.UNITS_LEVEL_HEIGHT * 10) / 128, 0],
        [0, (Scene.UNITS_LEVEL_HEIGHT * 3) / 128, 0],
    ];

    invalidMapIds: Set<number> = new Set();
    loadingMapIds: Set<number> = new Set();
    private mapLoadFailureCounts: Map<number, number> = new Map();
    private mapLoadRetryAfter: Map<number, number> = new Map();
    /** Map IDs that belong to world entity overlays — always included in visible set. */
    worldEntityMapIds: Set<number> = new Set();

    // Bounds warm scenery and the low-end square-footprint selection.
    maxResidentMaps: number = 128;
    /** Aggregate GPU geometry budget; only off-grid warm squares are evicted. */
    maxResidentGeometryBytes: number = Number.POSITIVE_INFINITY;
    private lastGeometryTrimAt = 0;

    // Current map square the player is in
    currentMapX: number = -1;
    currentMapY: number = -1;
    currentMapRadius: number = -1;
    // Player tile / range the last grid was culled for (low-end only).
    private rangeBuiltX = 0;
    private rangeBuiltZ = 0;
    private rangeBuiltTiles = -1;
    private rangeBuiltMapBudget = -1;
    /** A walk or run moves the view a fraction of a tile per frame; more than this is a teleport. */
    static readonly VIEW_JUMP_TILES = 8;
    /** The view jumped and its required near group is not built yet (see isSquareDrawnAt). */
    private viewJumped = false;
    private viewX = 0;
    private viewZ = 0;
    private viewRangeTiles = -1;

    // Target streaming grid (what we are currently loading toward).
    gridMapCount: number = 0;
    gridMapIds: number[] = [];
    private gridMapIdSet: Set<number> = new Set();
    gridMinMapX: number = -1;
    gridMaxMapX: number = -1;
    gridMinMapY: number = -1;
    gridMaxMapY: number = -1;
    private usingSceneBaseStreaming: boolean = false;
    private currentSceneBaseX: number = -1;
    private currentSceneBaseY: number = -1;
    private currentExpandedMapLoading: number = 0;
    // Pre-calculated distances for sorting (avoids recalculating in sort comparator)
    private gridMapDistances: Map<number, number> = new Map();
    private gridRevision: number = 0;
    // Active render grid (what is currently shown).
    private activeGridMapCount: number = 0;
    private activeGridMapIds: number[] = [];
    private activeGridMapIdSet: Set<number> = new Set();
    private activeGridMinMapX: number = -1;
    private activeGridMaxMapX: number = -1;
    private activeGridMinMapY: number = -1;
    private activeGridMaxMapY: number = -1;
    private activeUsingSceneBaseStreaming: boolean = false;
    private activeSceneBaseX: number = -1;
    private activeSceneBaseY: number = -1;
    private activeExpandedMapLoading: number = 0;
    private gridTransitionPending: boolean = false;
    private streamingPolicy?: MapStreamingPolicy;
    private retainedSceneryMapIds = new Set<number>();

    visibleMapCount: number = 0;
    visibleMaps: T[] = [];

    mapSquares: Map<number, T> = new Map();

    /**
     * Optional hooks for systems that need to react to map loads / view changes.
     * Kept as lightweight callbacks to avoid introducing an event-emitter dependency.
     */
    onMapAdded?: (mapX: number, mapY: number) => void;
    onMapRemoved?: (mapX: number, mapY: number) => void;
    onCurrentMapChanged?: (mapX: number, mapY: number, mapRadius: number) => void;

    constructor(
        readonly maxQueuedTasks: number,
        readonly loadMapFunction: LoadMapFunction,
    ) {}

    setStreamingPolicy(policy: MapStreamingPolicy | undefined): void {
        this.streamingPolicy = policy;
    }

    setMaxResidentMaps(limit: number): void {
        // Hard safety cap to avoid accidental multi-GB GPU/CPU memory growth.
        this.maxResidentMaps = Math.max(0, Math.min(limit | 0, 256));
    }

    setMaxResidentGeometryBytes(limit: number): void {
        this.maxResidentGeometryBytes = Number.isFinite(limit) && limit > 0
            ? Math.floor(limit)
            : Number.POSITIVE_INFINITY;
    }

    init(mapFileIndex: MapFileIndex, fillEmptyTerrain: boolean): void {
        this.cleanUp();
        for (let x = 0; x < MapManager.MAX_MAP_X; x++) {
            for (let y = 0; y < MapManager.MAX_MAP_Y; y++) {
                const exists = mapFileIndex.getTerrainArchiveId(x, y) !== -1;
                if (exists) {
                    continue;
                }
                if (y < 100 && fillEmptyTerrain) {
                    let hasNeighbour = false;
                    loop: for (let nx = x - 2; nx <= x + 2; nx++) {
                        for (let ny = y - 2; ny <= y + 2; ny++) {
                            const neighbourExists = mapFileIndex.getTerrainArchiveId(nx, ny) !== -1;
                            if (neighbourExists) {
                                hasNeighbour = true;
                                break loop;
                            }
                        }
                    }
                    if (hasNeighbour) {
                        continue;
                    }
                }
                this.invalidMapIds.add(getMapSquareId(x, y));
            }
        }
        console.log("Invalid map count", this.invalidMapIds.size);
    }

    isMapVisible(camera: Camera, mapX: number, mapY: number): boolean {
        const baseX = mapX * Scene.MAP_SQUARE_SIZE;
        const baseY = mapY * Scene.MAP_SQUARE_SIZE;
        const endX = baseX + Scene.MAP_SQUARE_SIZE;
        const endY = baseY + Scene.MAP_SQUARE_SIZE;

        MapManager.mapIntersectBox[0][0] = baseX;
        MapManager.mapIntersectBox[0][2] = baseY;

        MapManager.mapIntersectBox[1][0] = endX;
        MapManager.mapIntersectBox[1][2] = endY;

        return camera.frustum.intersectsBox(MapManager.mapIntersectBox);
    }

    clearMaps(): void {
        this.invalidMapIds.clear();
        this.loadingMapIds.clear();
        this.mapLoadFailureCounts.clear();
        this.mapLoadRetryAfter.clear();
        this.retainedSceneryMapIds.clear();
        this.gridMapIdSet.clear();
        this.gridMinMapX = -1;
        this.gridMaxMapX = -1;
        this.gridMinMapY = -1;
        this.gridMaxMapY = -1;
        this.activeGridMapCount = 0;
        this.activeGridIdsClear();
        this.activeGridBoundsReset();
        this.activeUsingSceneBaseStreaming = false;
        this.activeSceneBaseX = -1;
        this.activeSceneBaseY = -1;
        this.currentExpandedMapLoading = 0;
        this.activeExpandedMapLoading = 0;
        this.gridTransitionPending = false;
        for (const map of this.mapSquares.values()) {
            for (const listener of this.mapRemovedListeners) listener(map);
            map.delete();
            try {
                this.onMapRemoved?.(map.mapX | 0, map.mapY | 0);
            } catch (error) {
                console.log("[MapManager] onMapRemoved callback failed", {
                    mapX: map.mapX | 0,
                    mapY: map.mapY | 0,
                    error,
                });
            }
        }
        this.mapSquares.clear();
        this.visibleMaps.length = 0;
        this.visibleMapCount = 0;
    }

    getMap(mapX: number, mapY: number): T | undefined {
        return this.mapSquares.get(getMapSquareId(mapX, mapY));
    }

    /** Resolve world tiles against scene bounds; instances span multiple map squares. */
    getMapForWorldTile(tileX: number, tileY: number): T | undefined {
        const contains = (map: T): boolean => {
            const x = map.getRenderBaseTileX?.() ?? map.mapX * Scene.MAP_SQUARE_SIZE;
            const y = map.getRenderBaseTileY?.() ?? map.mapY * Scene.MAP_SQUARE_SIZE;
            const span = map.getLocalTileSpan?.() ?? Scene.MAP_SQUARE_SIZE;
            return tileX >= x && tileX < x + span && tileY >= y && tileY < y + span;
        };
        const id = getMapSquareId(Math.floor(tileX / Scene.MAP_SQUARE_SIZE), Math.floor(tileY / Scene.MAP_SQUARE_SIZE));
        const direct = this.mapSquares.get(id);
        if (direct && !this.worldEntityMapIds.has(id) && contains(direct)) return direct;
        for (const [mapId, map] of this.mapSquares) {
            // Ship overlays have their own coordinate space and are selected by world view.
            if (!this.worldEntityMapIds.has(mapId) && contains(map)) return map;
        }
        return undefined;
    }

    getGridRevision(): number {
        return this.gridRevision | 0;
    }

    getGridMapIdsSnapshot(): number[] {
        return this.gridMapIds.slice(0, this.gridMapCount);
    }

    isMapInCurrentGrid(mapX: number, mapY: number): boolean {
        const mapId = getMapSquareId(mapX, mapY);
        if (this.activeGridMapIdSet.has(mapId)) return true;
        return this.gridTransitionPending && this.gridMapIdSet.has(mapId);
    }

    isMapInTargetGrid(mapX: number, mapY: number): boolean {
        return this.gridMapIdSet.has(getMapSquareId(mapX, mapY));
    }

    isRetainedSceneryMap(mapId: number): boolean {
        return this.retainedSceneryMapIds.has(mapId) && !this.gridMapIdSet.has(mapId);
    }

    private resolveGridTileBounds(
        useSceneBaseStreaming: boolean,
        sceneBaseX: number,
        sceneBaseY: number,
        expandedMapLoading: number,
        minMapX: number,
        maxMapX: number,
        minMapY: number,
        maxMapY: number,
    ):
        | {
              minX: number;
              maxX: number;
              minY: number;
              maxY: number;
          }
        | undefined {
        if (useSceneBaseStreaming && sceneBaseX >= 0 && sceneBaseY >= 0) {
            const expandedTiles = this.resolveExpandedMapLoading(expandedMapLoading, this.viewRangeTiles) *
                MapManager.SCENE_EXPANDED_STEP_TILES;
            return {
                minX: sceneBaseX - expandedTiles,
                maxX: sceneBaseX + MapManager.SCENE_STREAM_SIZE_TILES + expandedTiles,
                minY: sceneBaseY - expandedTiles,
                maxY: sceneBaseY + MapManager.SCENE_STREAM_SIZE_TILES + expandedTiles,
            };
        }
        if (minMapX < 0 || minMapY < 0 || maxMapX < minMapX || maxMapY < minMapY) {
            return undefined;
        }
        return {
            minX: minMapX * Scene.MAP_SQUARE_SIZE,
            maxX: (maxMapX + 1) * Scene.MAP_SQUARE_SIZE,
            minY: minMapY * Scene.MAP_SQUARE_SIZE,
            maxY: (maxMapY + 1) * Scene.MAP_SQUARE_SIZE,
        };
    }

    getGridTileBounds():
        | {
              minX: number;
              maxX: number;
              minY: number;
              maxY: number;
          }
        | undefined {
        return this.resolveGridTileBounds(
            this.activeUsingSceneBaseStreaming,
            this.activeSceneBaseX,
            this.activeSceneBaseY,
            this.activeExpandedMapLoading,
            this.activeGridMinMapX,
            this.activeGridMaxMapX,
            this.activeGridMinMapY,
            this.activeGridMaxMapY,
        );
    }

    addMap(mapX: number, mapY: number, mapSquare: T): void {
        const mapId = getMapSquareId(mapX, mapY);
        this.loadingMapIds.delete(mapId);
        this.mapLoadFailureCounts.delete(mapId);
        this.mapLoadRetryAfter.delete(mapId);
        this.invalidMapIds.delete(mapId);
        const prev = this.mapSquares.get(mapId);
        for (const listener of this.preMapLoadListeners) listener(mapSquare, prev);
        this.mapSquares.set(mapId, mapSquare);
        for (const listener of this.mapAddedListeners) listener(mapSquare, prev);
        if (prev && prev !== mapSquare) {
            try {
                prev.delete();
            } catch (error) {
                console.log("[MapManager] Failed to delete replaced map", {
                    mapX: mapX | 0,
                    mapY: mapY | 0,
                    error,
                });
            }
        }
        try {
            this.onMapAdded?.(mapX | 0, mapY | 0);
        } catch (error) {
            console.log("[MapManager] onMapAdded callback failed", {
                mapX: mapX | 0,
                mapY: mapY | 0,
                error,
            });
        }
    }

    removeMap(mapX: number, mapY: number): void {
        const mapId = getMapSquareId(mapX, mapY);
        this.retainedSceneryMapIds.delete(mapId);
        const map = this.mapSquares.get(mapId);
        if (map) {
            for (const listener of this.mapRemovedListeners) listener(map);
            map.delete();
            this.mapSquares.delete(mapId);
            try {
                this.onMapRemoved?.(map.mapX | 0, map.mapY | 0);
            } catch (error) {
                console.log("[MapManager] onMapRemoved callback failed", {
                    mapX: map.mapX | 0,
                    mapY: map.mapY | 0,
                    error,
                });
            }
        }
    }

    addInvalidMap(mapX: number, mapY: number): void {
        const mapId = getMapSquareId(mapX, mapY);
        this.invalidMapIds.add(mapId);
        this.loadingMapIds.delete(mapId);
        this.mapLoadFailureCounts.delete(mapId);
        this.mapLoadRetryAfter.delete(mapId);
    }

    deferFailedMapLoad(mapX: number, mapY: number): void {
        const mapId = getMapSquareId(mapX, mapY);
        const failures = Math.min(6, (this.mapLoadFailureCounts.get(mapId) ?? 0) + 1);
        const delay = Math.min(
            MAP_LOAD_RETRY_MAX_DELAY_MS,
            MAP_LOAD_RETRY_BASE_DELAY_MS * 2 ** (failures - 1),
        );
        this.loadingMapIds.delete(mapId);
        this.mapLoadFailureCounts.set(mapId, failures);
        this.mapLoadRetryAfter.set(mapId, Date.now() + delay);
    }

    loadMap(
        mapX: number,
        mapY: number,
        forceReload: boolean = false,
        streamGeneration: number = this.gridRevision,
    ): boolean {
        const mapId = getMapSquareId(mapX, mapY);
        if (
            (!forceReload && this.mapSquares.has(mapId)) ||
            this.invalidMapIds.has(mapId) ||
            this.loadingMapIds.has(mapId) ||
            this.loadingMapIds.size >= (this.streamingPolicy?.concurrency ?? Infinity)
        ) {
            return false;
        }
        const retryAfter = this.mapLoadRetryAfter.get(mapId);
        if (retryAfter !== undefined && Date.now() < retryAfter) return false;
        this.mapLoadRetryAfter.delete(mapId);
        this.loadingMapIds.add(mapId);
        try {
            this.loadMapFunction(mapX, mapY, streamGeneration | 0);
        } catch (error) {
            this.loadingMapIds.delete(mapId);
            throw error;
        }
        return true;
    }

    private pruneOutsideGrid(gridSet: Set<number>): void {
        // In instance mode, don't prune — the instance map won't be in the normal grid
        if (ClientState.inInstance) return;

        const staleMapIds: number[] = [];
        for (const mapId of this.mapSquares.keys()) {
            // A world entity's map (a boat deck) is never in the grid: it lives as long as the
            // entity, or every move of the grid while sailing would drop the deck and rebuild it.
            const outsideView = this.streamingPolicy?.retainOffscreen === false && !this.isMapInView(mapId);
            if ((!gridSet.has(mapId) || outsideView) && !this.worldEntityMapIds.has(mapId) &&
                !this.retainedSceneryMapIds.has(mapId)) {
                staleMapIds.push(mapId);
            }
        }

        for (const mapId of staleMapIds) {
            const map = this.mapSquares.get(mapId);
            if (!map) continue;
            try {
                for (const listener of this.mapRemovedListeners) listener(map);
                map.delete();
            } catch (error) {
                console.log("[MapManager] Failed to delete pruned map", {
                    mapX: map.mapX | 0,
                    mapY: map.mapY | 0,
                    error,
                });
            }
            this.mapSquares.delete(mapId);
            try {
                this.onMapRemoved?.(map.mapX | 0, map.mapY | 0);
            } catch (error) {
                console.log("[MapManager] onMapRemoved callback failed", {
                    mapX: map.mapX | 0,
                    mapY: map.mapY | 0,
                    error,
                });
            }
        }

        const staleLoadingIds: number[] = [];
        for (const mapId of this.loadingMapIds) {
            if (!gridSet.has(mapId)) {
                staleLoadingIds.push(mapId);
            }
        }
        for (const mapId of staleLoadingIds) {
            this.loadingMapIds.delete(mapId);
        }
        for (const mapId of this.mapLoadRetryAfter.keys()) {
            if (!gridSet.has(mapId)) {
                this.mapLoadFailureCounts.delete(mapId);
                this.mapLoadRetryAfter.delete(mapId);
            }
        }
    }

    private activeGridIdsClear(): void {
        this.activeGridMapIds.length = 0;
        this.activeGridMapIdSet.clear();
    }

    private activeGridBoundsReset(): void {
        this.activeGridMinMapX = -1;
        this.activeGridMaxMapX = -1;
        this.activeGridMinMapY = -1;
        this.activeGridMaxMapY = -1;
    }

    isSceneReady(frameCount: number): boolean {
        if (ClientState.inInstance) {
            // Applying an instance clears the normal grid before installing its composed scene.
            if (this.gridMapCount > 0 || this.activeGridMapCount > 0) return false;
            for (const [mapId, map] of this.mapSquares) {
                if (!this.worldEntityMapIds.has(mapId) && map.canRender(frameCount)) {
                    return true;
                }
            }
            return false;
        }
        return this.gridRevision > 0 && !this.gridTransitionPending && this.isTargetGridReady(frameCount);
    }

    /**
     * Whether the square the view is centred on, the player's, can be drawn. A teleport leaves it
     * unbuilt for a moment; walking over a square edge streams the next squares in while it stays.
     */
    isViewSquareReady(frameCount: number): boolean {
        return this.isSquareReadyAt(this.viewX, this.viewZ, frameCount);
    }

    /**
     * Whether the square holding the tile (`tileX`, `tileZ`) is drawn: built, and in the active
     * grid, which switches once the required near view of the new one is built. A frame asks
     * this of the player's tile before streaming has caught up with it (the view is last frame's).
     */
    isSquareReadyAt(tileX: number, tileZ: number, frameCount: number): boolean {
        if (ClientState.inInstance) return this.isSceneReady(frameCount);
        // Walking can bring an unfinished optional neighbor into the required near group.
        // The loading UI must wait for that group, not only our own map. The frame holds ask
        // isSquareDrawnAt.
        if (!this.isTargetGridReady(frameCount)) return false;
        const mapId = getMapSquareId(
            Math.floor(tileX / Scene.MAP_SQUARE_SIZE),
            Math.floor(tileZ / Scene.MAP_SQUARE_SIZE),
        );
        if (this.invalidMapIds.has(mapId)) return true;
        const map = this.mapSquares.get(mapId);
        return this.activeGridMapIdSet.has(mapId) && !map?.farOnly && map?.canRender(frameCount) === true;
    }

    /**
     * Whether the square holding the tile is on screen now: built, and in the grid being drawn.
     * The frame holds ask this, not {@link isSquareReadyAt}. Walking brings an unbuilt neighbour
     * into the required near group while the player's own square is still drawn; holding the
     * last frame for that froze the world on every square edge where neighbours are not built
     * ahead (a phone's 12 tile view: about half a second each time). A teleport is still held:
     * its square is not in the drawn grid until its near group is built, and one that lands
     * inside the drawn grid is held by the view's jump until that group is.
     */
    isSquareDrawnAt(tileX: number, tileZ: number, frameCount: number): boolean {
        if (ClientState.inInstance) return this.isSceneReady(frameCount);
        if (this.viewJumped || this.jumpedSinceUpdate(tileX, tileZ)) return false;
        const mapId = getMapSquareId(
            Math.floor(tileX / Scene.MAP_SQUARE_SIZE),
            Math.floor(tileZ / Scene.MAP_SQUARE_SIZE),
        );
        if (this.invalidMapIds.has(mapId)) return true;
        const map = this.mapSquares.get(mapId);
        return this.activeGridMapIdSet.has(mapId) && !map?.farOnly && map?.canRender(frameCount) === true;
    }

    /**
     * WebGL asks about the player's tile before this frame's update(), so on the frame of a
     * teleport the view is still last frame's: the jump is measured here as well. A tile outside
     * the streamed scene is left out, since update() keeps such a view at the scene's centre.
     */
    private jumpedSinceUpdate(tileX: number, tileZ: number): boolean {
        if (this.gridRevision <= 0) return false;
        if (this.usingSceneBaseStreaming && (tileX < this.currentSceneBaseX || tileZ < this.currentSceneBaseY ||
            tileX >= this.currentSceneBaseX + MapManager.SCENE_STREAM_SIZE_TILES ||
            tileZ >= this.currentSceneBaseY + MapManager.SCENE_STREAM_SIZE_TILES)) return false;
        return Math.max(Math.abs(tileX - this.viewX), Math.abs(tileZ - this.viewZ)) > MapManager.VIEW_JUMP_TILES;
    }

    private isTargetGridReady(frameCount: number): boolean {
        for (let i = 0; i < this.gridMapCount; i++) {
            const mapId = this.gridMapIds[i];
            if (!this.gatesScene(mapId)) continue;
            if (!this.isTargetMapReady(mapId, frameCount)) return false;
        }
        return true;
    }

    private isTargetMapReady(mapId: number, frameCount: number): boolean {
        if (this.invalidMapIds.has(mapId)) return true;
        const map = this.mapSquares.get(mapId);
        return !!map?.canRender(frameCount) && (!map.farOnly || !this.requiresFullDetail(mapId));
    }

    isWaitingForFullScene(frameCount: number): boolean {
        return this.streamingPolicy?.waitForVisible === true && !ClientState.inInstance &&
            !this.isTargetGridReady(frameCount);
    }

    hasPendingMapLoads(frameCount: number): boolean {
        for (let i = 0; i < this.gridMapCount; i++) {
            const mapId = this.gridMapIds[i];
            if (this.streamingPolicy?.preloadOffscreen === false && !this.isMapInView(mapId)) continue;
            if (!this.invalidMapIds.has(mapId) && !this.mapSquares.get(mapId)?.canRender(frameCount)) return true;
        }
        return false;
    }

    /** Quality recovery depends on the visible footprint, independently of warm scenery preloads. */
    hasPendingVisibleMapLoads(frameCount: number): boolean {
        if (ClientState.inInstance) return !this.isSceneReady(frameCount);
        for (let i = 0; i < this.gridMapCount; i++) {
            const mapId = this.gridMapIds[i];
            if (this.isMapInView(mapId) && !this.isTargetMapReady(mapId, frameCount)) return true;
        }
        return false;
    }

    private gatesScene(mapId: number): boolean {
        return this.streamingPolicy?.waitForVisible ? this.isMapInView(mapId) : this.requiresFullDetail(mapId);
    }

    private requiresFullDetail(mapId: number): boolean {
        if (!this.usingSceneBaseStreaming || this.viewRangeTiles < 0) return this.isMapInView(mapId);
        return this.isMapWithin(mapId, Math.min(this.viewRangeTiles, MapManager.SCENE_READY_RANGE_TILES));
    }

    private isMapInView(mapId: number): boolean {
        return this.isMapWithin(mapId, this.viewRangeTiles);
    }

    private isMapWithin(mapId: number, range: number): boolean {
        if (range < 0) return true;
        const x = (mapId >> 8) * Scene.MAP_SQUARE_SIZE + 32;
        const z = (mapId & 0xff) * Scene.MAP_SQUARE_SIZE + 32;
        return Math.max(Math.abs(this.viewX - x) - 32, Math.abs(this.viewZ - z) - 32, 0) <=
            range + CHUNK_SIZE;
    }

    private commitTargetGridAsActive(): void {
        this.activeGridMapIds = this.gridMapIds.slice(0, this.gridMapCount).filter(id => this.isMapInView(id));
        this.activeGridMapCount = this.activeGridMapIds.length;
        this.activeGridMapIdSet = new Set(this.activeGridMapIds);
        this.activeGridMinMapX = this.gridMinMapX;
        this.activeGridMaxMapX = this.gridMaxMapX;
        this.activeGridMinMapY = this.gridMinMapY;
        this.activeGridMaxMapY = this.gridMaxMapY;
        this.activeUsingSceneBaseStreaming = this.usingSceneBaseStreaming;
        this.activeSceneBaseX = this.currentSceneBaseX;
        this.activeSceneBaseY = this.currentSceneBaseY;
        this.activeExpandedMapLoading = this.currentExpandedMapLoading;
        this.pruneOutsideGrid(this.gridMapIdSet);
        this.gridTransitionPending = false;
    }

    private resolveExpandedMapLoading(expandedMapLoading?: number, distance = 0): number {
        const cap = Math.max(MapManager.SCENE_MAX_EXPANDED_LEVEL,
            MapManager.getSceneryPadding(Math.min(1024, distance)));
        return Math.max(0, Math.min(cap, Number(expandedMapLoading) | 0));
    }

    private collectRenderGridMapIds(posX: number, posZ: number): number[] {
        this.activeGridMapIds.sort(
            (a, b) =>
                getMapDistanceSq(posX, posZ, a >> 8, a & 0xff) -
                getMapDistanceSq(posX, posZ, b >> 8, b & 0xff),
        );
        return this.activeGridMapIds;
    }

    private retainReadyScenery(outgoing: readonly number[], frameCount: number): void {
        // Reserve room for the new target even if its workers have yet to finish.
        const capacity = Math.max(0, this.maxResidentMaps - this.gridMapCount - this.worldEntityMapIds.size);
        const distance = (id: number) => getMapDistanceSq(this.viewX, this.viewZ, id >> 8, id & 255);
        const candidates = [...new Set([...this.retainedSceneryMapIds, ...outgoing])]
            .filter(id => !this.gridMapIdSet.has(id) && !this.worldEntityMapIds.has(id) &&
                this.mapSquares.get(id)?.canRender(frameCount));
        candidates.sort((a, b) => distance(a) - distance(b));
        this.retainedSceneryMapIds = new Set(candidates.slice(0, capacity));
    }

    private releaseRetainedScenery(): void {
        for (const id of this.retainedSceneryMapIds) {
            if (!this.gridMapIdSet.has(id) && !this.worldEntityMapIds.has(id)) this.removeMap(id >> 8, id & 255);
        }
        this.retainedSceneryMapIds.clear();
    }

    update(
        posX: number,
        posZ: number,
        camera: Camera,
        frameCount: number,
        mapRadius: number,
        sceneBaseX?: number,
        sceneBaseY?: number,
        expandedMapLoading?: number,
        streamRangeTiles?: number,
        retainReducedSceneryUntil?: number,
    ): void {
        // In instance mode, skip grid rebuild entirely — only render the instance scene
        if (ClientState.inInstance) {
            if (this.retainedSceneryMapIds.size > 0) this.releaseRetainedScenery();
            this.visibleMapCount = 0;
            for (const mapSquare of this.mapSquares.values()) {
                if (mapSquare.canRender(frameCount)) {
                    this.visibleMaps[this.visibleMapCount++] = mapSquare;
                }
            }
            this.visibleMaps.length = this.visibleMapCount;
            return;
        }

        const baseX = Number(sceneBaseX) | 0;
        const baseY = Number(sceneBaseY) | 0;
        const baseFiniteAndPositive =
            Number.isFinite(sceneBaseX as number) &&
            Number.isFinite(sceneBaseY as number) &&
            baseX >= 0 &&
            baseY >= 0;
        // A rebuild can arrive before this renderer frame has the new player coordinates.
        // Anchor loading to its authoritative target rather than publishing an empty view.
        if (baseFiniteAndPositive && (posX < baseX || posZ < baseY ||
            posX >= baseX + MapManager.SCENE_STREAM_SIZE_TILES ||
            posZ >= baseY + MapManager.SCENE_STREAM_SIZE_TILES)) {
            posX = baseX + MapManager.SCENE_STREAM_HALF_TILES;
            posZ = baseY + MapManager.SCENE_STREAM_HALF_TILES;
        }
        const previousViewRange = this.viewRangeTiles;
        // A teleport can land in a square the drawn grid already holds, next to ones that are
        // not built: unlike a walk, the view arrives there in one frame.
        if (this.gridRevision > 0 && Math.max(Math.abs(posX - this.viewX), Math.abs(posZ - this.viewZ)) > MapManager.VIEW_JUMP_TILES) {
            this.viewJumped = true;
        }
        this.viewX = posX;
        this.viewZ = posZ;
        this.viewRangeTiles = streamRangeTiles === undefined ? -1 : Math.max(0, streamRangeTiles);
        const playerMapX = Math.floor(posX / Scene.MAP_SQUARE_SIZE);
        const playerMapY = Math.floor(posZ / Scene.MAP_SQUARE_SIZE);
        const expandedLoadingLevel = this.resolveExpandedMapLoading(expandedMapLoading, streamRangeTiles);

        const useSceneBaseStreaming = baseFiniteAndPositive;
        const sameFocus = useSceneBaseStreaming === this.usingSceneBaseStreaming && (useSceneBaseStreaming
            ? baseX === this.currentSceneBaseX && baseY === this.currentSceneBaseY
            : playerMapX === this.currentMapX && playerMapY === this.currentMapY);
        const retainScenery = sameFocus && this.streamingPolicy?.retainOffscreen !== false && !MapManager.lowEnd &&
            retainReducedSceneryUntil !== undefined && performance.now() < retainReducedSceneryUntil;
        const sortX = camera.getPosX();
        const sortZ = camera.getPosZ();

        // Recalculate the grid when the authoritative scene base changes
        // (OSRS-style) or, when unavailable, when player map/radius changes.
        const radiusChanged = mapRadius !== this.currentMapRadius;
        const cullRange =
            MapManager.lowEnd && streamRangeTiles !== undefined
                ? (streamRangeTiles | 0) + MapManager.LOW_END_RANGE_MARGIN_TILES
                : -1;
        const residentMapBudget = Math.max(0, this.maxResidentMaps - this.worldEntityMapIds.size);
        const rangeStale =
            cullRange >= 0 &&
            (cullRange !== this.rangeBuiltTiles ||
                residentMapBudget !== this.rangeBuiltMapBudget ||
                Math.max(Math.abs(posX - this.rangeBuiltX), Math.abs(posZ - this.rangeBuiltZ)) >
                    MapManager.LOW_END_REBUILD_MOVE_TILES);
        const mapSquareChanged = rangeStale || (useSceneBaseStreaming
            ? !this.usingSceneBaseStreaming ||
              baseX !== this.currentSceneBaseX ||
              baseY !== this.currentSceneBaseY ||
              expandedLoadingLevel !== this.currentExpandedMapLoading
            : this.usingSceneBaseStreaming ||
              playerMapX !== this.currentMapX ||
              playerMapY !== this.currentMapY ||
              radiusChanged);

        if (mapSquareChanged) {
            const outgoing = retainScenery && this.viewRangeTiles >= 0 && this.viewRangeTiles < previousViewRange
                ? this.gridMapIds.slice(0, this.gridMapCount) : [];
            this.gridRevision = (this.gridRevision + 1) | 0;
            let minMapX = 0;
            let maxMapX = -1;
            let minMapY = 0;
            let maxMapY = -1;

            if (useSceneBaseStreaming) {
                this.usingSceneBaseStreaming = true;
                this.currentSceneBaseX = baseX;
                this.currentSceneBaseY = baseY;
                this.currentExpandedMapLoading = expandedLoadingLevel;
                const expandedTiles = expandedLoadingLevel * MapManager.SCENE_EXPANDED_STEP_TILES;

                const sceneMinX = baseX - expandedTiles;
                const sceneMinY = baseY - expandedTiles;
                const sceneMaxX = baseX + MapManager.SCENE_STREAM_SIZE_TILES - 1 + expandedTiles;
                const sceneMaxY = baseY + MapManager.SCENE_STREAM_SIZE_TILES - 1 + expandedTiles;
                minMapX = Math.floor(sceneMinX / Scene.MAP_SQUARE_SIZE);
                maxMapX = Math.floor(sceneMaxX / Scene.MAP_SQUARE_SIZE);
                minMapY = Math.floor(sceneMinY / Scene.MAP_SQUARE_SIZE);
                maxMapY = Math.floor(sceneMaxY / Scene.MAP_SQUARE_SIZE);

                const centerTileX = baseX + MapManager.SCENE_STREAM_HALF_TILES;
                const centerTileY = baseY + MapManager.SCENE_STREAM_HALF_TILES;
                const centerMapX = Math.floor(centerTileX / Scene.MAP_SQUARE_SIZE);
                const centerMapY = Math.floor(centerTileY / Scene.MAP_SQUARE_SIZE);
                this.currentMapX = centerMapX;
                this.currentMapY = centerMapY;
                this.currentMapRadius = Math.max(
                    Math.abs(centerMapX - minMapX),
                    Math.abs(maxMapX - centerMapX),
                    Math.abs(centerMapY - minMapY),
                    Math.abs(maxMapY - centerMapY),
                );
            } else {
                this.usingSceneBaseStreaming = false;
                this.currentSceneBaseX = -1;
                this.currentSceneBaseY = -1;
                this.currentExpandedMapLoading = 0;
                this.currentMapX = playerMapX;
                this.currentMapY = playerMapY;
                this.currentMapRadius = mapRadius;
                minMapX = playerMapX - mapRadius;
                maxMapX = playerMapX + mapRadius;
                minMapY = playerMapY - mapRadius;
                maxMapY = playerMapY + mapRadius;
            }

            try {
                this.onCurrentMapChanged?.(
                    this.currentMapX | 0,
                    this.currentMapY | 0,
                    this.currentMapRadius | 0,
                );
            } catch (error) {
                console.log("[MapManager] onCurrentMapChanged callback failed", {
                    mapX: this.currentMapX | 0,
                    mapY: this.currentMapY | 0,
                    mapRadius: this.currentMapRadius | 0,
                    error,
                });
            }

            this.rangeBuiltX = posX;
            this.rangeBuiltZ = posZ;
            this.rangeBuiltTiles = cullRange;
            this.rangeBuiltMapBudget = residentMapBudget;
            const cullSq = cullRange * cullRange;
            const ownMapId = getMapSquareId(playerMapX, playerMapY);
            // Both draw backends use a square radius in tile space. Its chunk padding
            // covers the eight tiles of player travel between low-end grid rebuilds.
            const footprint = this.viewRangeTiles + CHUNK_SIZE;
            const useSquareFootprint = cullRange >= 0 &&
                countMapsWithinAxis(posX, footprint, Math.max(0, minMapX), Math.min(MapManager.MAX_MAP_X - 1, maxMapX)) *
                countMapsWithinAxis(posZ, footprint, Math.max(0, minMapY), Math.min(MapManager.MAX_MAP_Y - 1, maxMapY)) <= residentMapBudget;

            // Build the streaming grid.
            this.gridMapCount = 0;
            this.gridMapIdSet.clear();
            this.gridMinMapX = -1;
            this.gridMaxMapX = -1;
            this.gridMinMapY = -1;
            this.gridMaxMapY = -1;
            for (let mx = minMapX; mx <= maxMapX; mx++) {
                for (let my = minMapY; my <= maxMapY; my++) {
                    if (
                        mx < 0 ||
                        my < 0 ||
                        mx >= MapManager.MAX_MAP_X ||
                        my >= MapManager.MAX_MAP_Y
                    ) {
                        continue;
                    }
                    const mapId = getMapSquareId(mx, my);
                    if (this.invalidMapIds.has(mapId)) {
                        continue;
                    }
                    if (
                        cullRange >= 0 &&
                        mapId !== ownMapId &&
                        (useSquareFootprint ? !this.isMapInView(mapId) : getMapDistanceSq(posX, posZ, mx, my) > cullSq)
                    ) {
                        continue;
                    }
                    this.gridMapIds[this.gridMapCount++] = mapId;
                    this.gridMapIdSet.add(mapId);
                    if (this.gridMinMapX === -1 || mx < this.gridMinMapX) this.gridMinMapX = mx;
                    if (this.gridMaxMapX === -1 || mx > this.gridMaxMapX) this.gridMaxMapX = mx;
                    if (this.gridMinMapY === -1 || my < this.gridMinMapY) this.gridMinMapY = my;
                    if (this.gridMaxMapY === -1 || my > this.gridMaxMapY) this.gridMaxMapY = my;
                }
            }

            // Sort front-to-back based on camera anchor (matches RS scene traversal intent).
            this.gridMapDistances.clear();
            for (let i = 0; i < this.gridMapCount; i++) {
                const mapId = this.gridMapIds[i];
                this.gridMapDistances.set(
                    mapId,
                    getMapDistanceSq(sortX, sortZ, mapId >> 8, mapId & 0xff),
                );
            }
            this.gridMapIds.length = this.gridMapCount;
            this.gridMapIds.sort(
                (a, b) => this.gridMapDistances.get(a)! - this.gridMapDistances.get(b)!,
            );

            // Always prioritize the player's own map square first.
            // When scene-base streaming triggers the rebuild, posX/posZ may still
            // reflect the previous frame. Use the scene base center instead — it is
            // already updated by the network layer before rendering.
            const priorityMapId =
                cullRange >= 0 ? ownMapId : getMapSquareId(this.currentMapX, this.currentMapY);
            for (let i = 1; i < this.gridMapCount; i++) {
                if (this.gridMapIds[i] === priorityMapId) {
                    const tmp = this.gridMapIds[0];
                    this.gridMapIds[0] = priorityMapId;
                    this.gridMapIds[i] = tmp;
                    break;
                }
            }

            // Publish the near foreground together, including initial loads and teleports.
            this.gridTransitionPending = true;
            if (retainScenery) this.retainReadyScenery(outgoing, frameCount);
        }
        if (!retainScenery && this.retainedSceneryMapIds.size > 0) this.releaseRetainedScenery();

        // Required near squares build before optional foreground and off-screen scenery.
        let viewMapCount = 0;
        for (let i = 0; i < this.gridMapCount; i++) {
            const mapId = this.gridMapIds[i];
            if (!this.isMapInView(mapId)) continue;
            viewMapCount++;
            if (!this.activeGridMapIdSet.has(mapId)) this.gridTransitionPending = true;
            if (this.requiresFullDetail(mapId)) this.loadMap(mapId >> 8, mapId & 0xff, !!this.mapSquares.get(mapId)?.farOnly, this.gridRevision);
        }
        for (let i = 0; i < this.gridMapCount; i++) {
            const mapId = this.gridMapIds[i];
            if (this.isMapInView(mapId) && !this.requiresFullDetail(mapId)) {
                this.loadMap(mapId >> 8, mapId & 0xff, false, this.gridRevision);
            }
        }
        if (viewMapCount !== this.activeGridMapCount) this.gridTransitionPending = true;

        const foregroundReady = this.isTargetGridReady(frameCount);
        if (foregroundReady) this.viewJumped = false;
        if (this.gridTransitionPending && foregroundReady) {
            this.commitTargetGridAsActive();
        } else if (foregroundReady && this.streamingPolicy?.retainOffscreen === false) {
            // A preload already running when the memory mode switched may finish after publication.
            this.pruneOutsideGrid(this.gridMapIdSet);
        }

        if (foregroundReady && this.streamingPolicy?.preloadOffscreen !== false) {
            let backgroundLoading = false;
            for (const mapId of this.loadingMapIds) {
                if (this.gridMapIdSet.has(mapId) && !this.isMapInView(mapId)) {
                    backgroundLoading = true;
                    break;
                }
            }
            if (!backgroundLoading) {
                for (let i = 0; i < this.gridMapCount; i++) {
                    const mapId = this.gridMapIds[i];
                    if (this.isMapInView(mapId) || this.mapSquares.has(mapId)) continue;
                    this.loadMap(mapId >> 8, mapId & 0xff, false, this.gridRevision);
                    if (this.loadingMapIds.has(mapId) || this.mapSquares.has(mapId)) break;
                }
            }
        }

        // Collect visible maps from the active grid only.
        this.visibleMapCount = 0;

        if (ClientState.inInstance) {
            // Instance mode: all loaded maps are visible (no grid filtering)
            for (const mapSquare of this.mapSquares.values()) {
                if (mapSquare.canRender(frameCount)) {
                    this.visibleMaps[this.visibleMapCount++] = mapSquare;
                }
            }
        } else {
            const renderMapIds = this.collectRenderGridMapIds(sortX, sortZ);
            for (let i = 0; i < renderMapIds.length; i++) {
                const mapId = renderMapIds[i];
                if (!this.isMapInView(mapId)) continue;

                const mapSquare = this.mapSquares.get(mapId);
                if (!mapSquare) continue;
                if (mapSquare.canRender(frameCount)) {
                    this.visibleMaps[this.visibleMapCount++] = mapSquare;
                }
            }

            // World entity overlays are always visible on top of the normal world
            for (const weMapId of this.worldEntityMapIds) {
                const mapSquare = this.mapSquares.get(weMapId);
                if (!mapSquare) continue;
                if (mapSquare.canRender(frameCount)) {
                    this.visibleMaps[this.visibleMapCount++] = mapSquare;
                }
            }
        }
        // Drop entries from a longer previous frame: backends that iterate visibleMaps (WebGPU)
        // would otherwise draw squares that were removed since.
        this.visibleMaps.length = this.visibleMapCount;
        this.trimGeometryBudget();
    }

    /**
     * Keep warm/retained geometry inside its GPU budget. Visible and target-grid squares are
     * never evicted; if they alone exceed the ceiling the ledger reports hard pressure instead
     * of removing something the player can see. Runs at most every 2 s.
     */
    private trimGeometryBudget(): void {
        if (!Number.isFinite(this.maxResidentGeometryBytes) || this.mapSquares.size === 0) return;
        const now = performance.now();
        if (now - this.lastGeometryTrimAt < 2_000) return;
        this.lastGeometryTrimAt = now;
        let total = 0;
        for (const map of this.mapSquares.values()) {
            total += Math.max(0, Number((map as T & { geometryGpuBytes?: number }).geometryGpuBytes) || 0);
        }
        if (total <= this.maxResidentGeometryBytes) return;
        const candidates = [...this.mapSquares.entries()]
            .filter(([id]) => !this.gridMapIdSet.has(id) && !this.worldEntityMapIds.has(id))
            .map(([id, map]) => {
                const x = (id >> 8) * Scene.MAP_SQUARE_SIZE + 32;
                const z = (id & 0xff) * Scene.MAP_SQUARE_SIZE + 32;
                return {
                    map,
                    bytes: Math.max(0, Number((map as T & { geometryGpuBytes?: number }).geometryGpuBytes) || 0),
                    distance: Math.max(Math.abs(this.viewX - x), Math.abs(this.viewZ - z)),
                };
            })
            .sort((a, b) => b.distance - a.distance);
        for (const candidate of candidates) {
            if (total <= this.maxResidentGeometryBytes) break;
            if (candidate.bytes <= 0) continue;
            this.removeMap(candidate.map.mapX, candidate.map.mapY);
            total -= candidate.bytes;
        }
    }

    cleanUp(): void {
        this.viewJumped = false;
        this.gridRevision = 0;
        this.currentMapX = -1;
        this.currentMapY = -1;
        this.currentMapRadius = -1;
        this.usingSceneBaseStreaming = false;
        this.currentSceneBaseX = -1;
        this.currentSceneBaseY = -1;
        this.currentExpandedMapLoading = 0;
        this.gridMapCount = 0;
        this.gridMapIdSet.clear();
        this.gridMinMapX = -1;
        this.gridMaxMapX = -1;
        this.gridMinMapY = -1;
        this.gridMaxMapY = -1;
        this.activeGridMapCount = 0;
        this.activeGridIdsClear();
        this.activeGridBoundsReset();
        this.activeUsingSceneBaseStreaming = false;
        this.activeSceneBaseX = -1;
        this.activeSceneBaseY = -1;
        this.activeExpandedMapLoading = 0;
        this.gridTransitionPending = false;
        this.clearMaps();
    }
}
