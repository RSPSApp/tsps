import type { BrowserHostNpcSpawn } from "./hostProtocol/npcSpawnMessage";
import type { ObjectSpawn } from "./hostProtocol/objectSpawnsMessage";
/** Loc shape ids, mirrored from rs/config/loctype/LocModelType. */
export const LOC_SHAPE_NORMAL = 10;
export const LOC_SHAPE_FLOOR_DECORATION = 22;

export type EditModeTool = "select" | "place" | "delete" | "terrain" | "path" | "wall" | "fill" | "stamp" | "pick" | "scatter";

/** Reference editor fallback for a dirt path; overlay 2 is water in this cache. */
export const DEFAULT_PATH_OVERLAY_ID = 1;

/** What the place tool drops: a cache loc or a cache NPC. */
export type EditModePlaceKind = "loc" | "npc";

/** Cache categories exposed by the reference editor's search panel. */
export type EditModeSearchKind = EditModePlaceKind | "item";

export interface EditModeSearchResult {
    id: number;
    name: string;
}

export interface EditModeDefinitionSummary {
    id: number;
    kind: EditModeSearchKind;
    name: string;
    fields: Array<[string, string]>;
}

export interface EditModeOverlaySwatch {
    id: number;
    colorRgb: number;
    textureId?: number;
    name?: string;
}

export type EditModeWorldZoneTag = string;

export type ZonePolygon = [number, number][];

export interface EditModeBoundedWorldZone {
    polygon?: never;
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    z: number;
    tags: EditModeWorldZoneTag[];
}

export type EditModeWorldZone = { _description?: string } & (EditModeBoundedWorldZone | ({
    minX?: never;
    maxX?: never;
    minY?: never;
    maxY?: never;
    tags: EditModeWorldZoneTag[];
} & ({ polygon: ZonePolygon; z: number } | { polygon?: never; z?: never })));

export type ZoneResize = Pick<EditModeBoundedWorldZone, "minX" | "maxX" | "minY" | "maxY"> | { polygon: ZonePolygon };

export interface EditModeWorldDefinition {
    spawn: { x: number; y: number; z: number };
    zones: EditModeWorldZone[];
    experienceMultiplier: number;
    /**
     * Every other world.json key (plugins, pluginConfig, gameframe, membersWorld, ...) is opaque to
     * the editor and carried through unchanged so saving never drops it.
     */
    [key: string]: unknown;
}

export interface EditModeTile {
    tileX: number;
    tileY: number;
    plane: number;
}

/** One region's floor overlays on every plane, indexed (plane * 64 + x) * 64 + y; overlay 0 is none. */
export interface EditModeRegionOverlays {
    overlays: Uint16Array;
    shapes: Uint8Array;
    rotations: Uint8Array;
}

export interface EditModeBuildingProfile {
    format: "elvarg-building-profile";
    version: 1;
    shape: "Rectangle" | "Irregular";
    size: { width: number; depth: number; floors: number };
    materials: {
        wallId: number | null;
        diagonalWallId: number | null;
        doorId: number | null;
        roofEdgeId: number | null;
        roofSlopeId: number | null;
        roofFillId: number | null;
    };
    footprint: Array<{ x: number; y: number }>;
    objects: Array<{
        id: number;
        name: string;
        role: "wall" | "door" | "roof" | "decoration" | "other";
        x: number;
        y: number;
        z: number;
        shape: number;
        rotation: number;
    }>;
}

export interface EditModeEdit extends EditModeTile {
    kind: "place" | "delete" | "npc" | "npcDelete" | "npcWander" | "terrain" | "clear" | "height" | "flag" | "underlay";
    /** Loc id, NPC type id, overlay id, or explicit terrain height (0-255). */
    locId: number;
    /** Loc shape, or overlay shape for terrain; unused for NPCs. */
    shape: number;
    rotation: number;
    /** Wandering range for a spawn; 0 keeps the NPC anchored. */
    wanderRadius?: number;
    leashRadius?: number | null;
    /** Facing of a persisted spawn, preserved when it is moved or overridden. */
    direction?: number;
}

export type EditModeRegionPack = { regionId: number; data: Uint8Array };

export interface EditModePluginConfig {
    /** Plugin Hub on/off. */
    enabled: boolean;
    /** Whether clicks in the world are captured for editing. */
    active: boolean;
    tool: EditModeTool;
    placeKind: EditModePlaceKind;
    locId: number;
    npcId: number;
    shape: number;
    rotation: number;
    /** Floor overlay the terrain and path tools paint with. */
    overlayId: number;
    /** Tile shape and rotation painted by the terrain tool and Paint overlay; 0 fills the tile. */
    overlayShape: number;
    overlayRotation: number;
    /** Height level edited by pointer, placement, and terrain tools. */
    heightLevel: number;
    /** Show every height level, or heightLevel and everything below it. */
    renderAllHeightLevels: boolean;
    /** Overrides automatic roof hiding when inspecting upper floors. */
    floorView?: "up-to" | "one-above" | "all";
    brushTiming?: import("./TerrainBrush").BrushTiming;
    /** A tile distance for this editor only. Undefined uses the game's default. */
    renderDistance?: number;
    saveObjectSpawns: boolean;
    /** Draw selectable map-function sprites at their floor tiles. */
    showMapIcons: boolean;
    showUnwalkableFlags: boolean;
    showBridgeFlags: boolean;
    showRemoveRoofFlags: boolean;
    showLowerZFlags: boolean;
    showDisableRenderFlags: boolean;
    showPvpZones: boolean;
    showDuelZones: boolean;
    showSafeZones: boolean;
    showF2pZones: boolean;
    showMultiCombatZones: boolean;
    edits: EditModeEdit[];
}

export interface EditModeSelection extends EditModeTile {
    kind?: "ground" | "loc" | "npc" | "building";
    locId: number;
    locName: string;
    shape?: number;
    rotation?: number;
    /** The selected NPC instance, used to despawn it while editing. */
    npcServerId?: number;
    /** Whether the selected NPC is a persisted spawn or an editor-placed one. */
    npcSource?: "spawn" | "custom";
    /** The persisted spawn the selection came from, when known. */
    npcSpawn?: BrowserHostNpcSpawn;
    /** Current wandering range; 0 keeps the NPC anchored. */
    npcWanderRadius?: number;
    npcLeashRadius?: number | null;
    tileEndX?: number;
    tileEndY?: number;
    planeEnd?: number;
    buildingWidth?: number;
    buildingDepth?: number;
    buildingFloors?: number;
    buildingTileCount?: number;
    buildingShape?: "Rectangle" | "Irregular";
    buildingObjectCount?: number;
    buildingWallCount?: number;
    buildingDoorCount?: number;
    buildingRoofCount?: number;
    buildingDecorationCount?: number;
    buildingOtherCount?: number;
    buildingWallId?: number;
    buildingProfile?: EditModeBuildingProfile;
}

export interface EditModePluginState {
    config: EditModePluginConfig;
    selection?: EditModeSelection;
    search: {
        kind: EditModeSearchKind;
        query: string;
        loading: boolean;
        results: EditModeSearchResult[];
    };
    /** First click of the path tool, waiting for its end tile. */
    pathStart?: EditModeTile;
    /** First click of the wall tool, waiting for its end tile. */
    wallStart?: EditModeTile;
    /** Camera detached from the player, flown with WASD/QE. Never persisted. */
    freeCamera: boolean;
    /** World rendered on the login screen. Never persisted. */
    scenePreview: boolean;
    world: {
        loading: boolean;
        definition?: EditModeWorldDefinition;
        error?: string;
    };
    version: number;
}

export interface EditModePluginPersistence {
    load(): Partial<EditModePluginConfig> | undefined;
    save(config: EditModePluginConfig): void;
}

export type EditModePreviewEdit = EditModeEdit & { previewHeight?: number };

/** Everything the plugin needs from the client, kept structural so tests can fake it. */
export interface EditModeHost {
    getCanvas(): HTMLCanvasElement | undefined;
    /** Temporary audio mute for the editor session. */
    setAudioMuted?(muted: boolean): void;
    /** Tile under the pointer, in world coordinates. */
    getPointerTile(): EditModeTile | undefined;
    loadMinimap?(tile: EditModeTile): Promise<Blob | undefined>;
    getCameraTile?(): EditModeTile | undefined;
    /** Menu entries for the current hover, used to identify the loc being pointed at. */
    getPointerLoc(): { locId: number; locName: string } | undefined;
    /** Selects and visually marks the topmost entity, or the ground tile. */
    selectPointer?(tile: EditModeTile, onlyObjects?: boolean): EditModeSelection;
    /** Position of the object's footprint in CSS viewport pixels. */
    projectObject?(object: EditModeSelection): { x: number; y: number } | undefined;
    /** One-off transparent PNG of the currently selected loc or NPC. */
    captureSelectionImage?(): Promise<string | undefined>;
    loadObjectThumbnail?(locId: number): Promise<string | undefined>;
    loadNpcThumbnail?(npcId: number): Promise<string | undefined>;
    loadItemThumbnail?(itemId: number): Promise<string | undefined>;
    setEditorRenderDistance?(distance: number | undefined): void;
    previewPointer?(tile: EditModeTile): void;
    previewBuilding?(tile?: EditModeTile): void;
    selectBuilding?(tile?: EditModeTile): EditModeSelection | undefined;
    clearPointerPreview?(): void;
    selectTileRange?(start: EditModeTile, end: EditModeTile): EditModeSelection;
    afterNextSceneFrame?(callback: () => void): void;
    clearSelectionHighlight?(): void;
    rotateCamera?(deltaX: number, deltaY: number): void;
    /** Shows the currently armed loc/NPC at the tile under the pointer. */
    setPlacementPreview?(
        kind: EditModePlaceKind,
        id: number,
        tile: EditModeTile,
        shape: number,
        rotation: number,
    ): void;
    /** Shows wall and stamp previews without touching map-square state. */
    setWallPreview?(walls: readonly EditModePreviewEdit[], height?: number, floors?: readonly EditModePreviewEdit[]): void;
    clearPlacementPreview?(): void;
    onLocAddChange(
        locId: number,
        tile: { x: number; y: number },
        level: number,
        shape: number,
        rotation: number,
    ): void;
    onLocDel(tile: { x: number; y: number }, level: number, shape: number, rotation: number): void;
    /** Brings back what onLocDel suppressed in this slot. */
    restoreLoc?(tile: { x: number; y: number }, level: number, shape: number, rotation: number): void;
    getLocPlacementShape?(locId: number): number;
    getLocPlacementShapes?(locId: number): readonly number[];
    hasLocAt?(tile: EditModeTile): boolean;
    getStampObjectInfo?(id: number): import("./AreaStamp").StampObjectInfo | undefined;
    isEditableMapRegion?(regionId: number): boolean;
    validateStampRegions?(regionIds: readonly number[]): void | Promise<void>;
    prepareNewRegion?(regionId: number, underlay: number, cave: boolean, copyFrom?: number): Promise<Uint8Array>;
    previewNewRegion?(data: Uint8Array): void;
    showLandscapePreview?(packs: readonly EditModeRegionPack[]): void;
    frameLandscape?(tile: EditModeTile, span: number): void;
    removeNewRegion?(regionId: number): void;
    isRegionOccupied?(id: number): boolean;
    landscapeData?(part?: string): Promise<any>;
    loadTemplateCatalog?(): Promise<Array<{ name: string; width: number; height: number }>>;
    loadTemplate?(name: string): Promise<unknown>;
    loadMapPlans?(): Promise<{
        presets: Array<{ name: string; about: string }>;
        styles: Array<{
            name: string;
            label: string;
            about: string;
            roof: boolean;
            roles: Array<"wall" | "building" | "ruins">;
            wall: number;
            corner: number;
            diagonal: number | null;
            diagonalJoin?: number | null;
            gate: number | null;
            variants?: number[];
        }>;
        generators: Array<{
            name: string;
            label: string;
            about: string;
            styleRole: "wall" | "building" | "ruins";
            defaultStyle: string;
            minSize: number;
            maxSize: number;
            defaultWidth: number;
            defaultHeight: number;
            seeded?: boolean;
            storeys?: boolean;
            entrance?: boolean;
            crop?: boolean;
            interior?: string;
            exterior?: string;
        }>;
        interiors: Array<{ name: string; label: string }>;
        exteriors: Array<{ name: string; label: string }>;
    }>;
    previewMapPlan?(query: URLSearchParams): Promise<unknown>;
    loadObjectTravel?(object: EditModeSelection): Promise<unknown>;
    loadTravel?(kind: "game-warps" | "map-warps"): Promise<unknown>;
    getLocActions?(id: number): readonly (string | undefined)[];
    loadGroundItems?(): Promise<unknown>;
    previewGroundItems?(items: readonly import("./EditorGroundItems").GroundItemPlacement[]): void;
    getLocName(locId: number): string;
    getNpcName(npcTypeId: number): string;
    /** Name/id search over the cache; the index is built on first use. */
    search(kind: EditModeSearchKind, query: string): Promise<EditModeSearchResult[]>;
    describeDefinition?(kind: EditModeSearchKind, id: number): EditModeDefinitionSummary | undefined;
    /** Saved npc-spawns-custom.json records, converted to editor edits. */
    loadPersistedNpcSpawnEdits?(): Promise<{ edits: EditModeEdit[]; contents: string } | undefined>;
    /** Cache-backed overlay colours and textures for the terrain palette. */
    isWaterOverlay?(id: number): boolean;
    getOverlaySwatches?(): readonly EditModeOverlaySwatch[];
    getUnderlaySwatches?(): readonly EditModeOverlaySwatch[];
    getOverlayTexture?(textureId: number): string | undefined;
    loadWorldDefinition?(): Promise<EditModeWorldDefinition>;
    /** Spawns a cache NPC client-side. Returns the synthetic server id used. */
    spawnNpc(npcTypeId: number, tile: EditModeTile, rotation: number, direction?: number): number | undefined;
    despawnNpc(serverId: number): void;
    /** Hides the client-side NPC for a persisted game spawn until it is shown again. */
    hideNpcSpawn?(spawn: BrowserHostNpcSpawn): void;
    /** Puts a hidden persisted game spawn back in the scene. */
    showNpcSpawn?(spawn: BrowserHostNpcSpawn): void;
    /**
     * How many persisted game spawns with this NPC id and tile are in the scene (not hidden by a removal
     * marker): a stacked tile's identical spawns, which the editor cannot tell apart.
     */
    countNpcSpawns?(spawn: BrowserHostNpcSpawn): number;
    /** Paints a floor overlay on a tile and reloads the map square. */
    setTerrainOverlay(tile: EditModeTile, overlay: number, shape: number, rotation: number): void;
    clearTerrainOverride(tile: EditModeTile): void;
    /** Temporary path-tile highlights used by the hover preview. */
    setTerrainPreview?(tiles: readonly EditModeTile[], color?: number): void;
    clearTerrainPreview?(): void;
    setScatterBrushPreview?(tiles: readonly EditModeTile[]): void;
    previewScatteredLocs?(edits: readonly EditModeEdit[]): void;
    /** Samples terrain at an exact tile vertex; undefined when its map is unavailable. */
    getTerrainOverlay?(tile: EditModeTile): number | undefined;
    getTerrainHeight?(tile: EditModeTile): number | undefined;
    getTerrainFlags?(tile: EditModeTile): number | undefined;
    showTileFlagTiles?(flag: number, tiles: readonly EditModeTile[]): void;
    getVisibleRegionIds?(): readonly number[];
    getBaseRegionFlags?(regionId: number): Uint8Array | undefined;
    showTravelMarkers?(sources: readonly EditModeTile[], arrivals: readonly EditModeTile[]): void;
    /** Overlay, shape and rotation of every tile in a region with the edits applied; undefined when it is not loaded. */
    getRegionOverlays?(regionId: number, edits: readonly EditModeEdit[]): EditModeRegionOverlays | undefined;
    /** Rebuilds edited map squares from their persisted base data. */
    refreshEditedRegions?(regionIds: readonly number[], edits: readonly EditModeEdit[]): void;
    /** Pulls server-side region replacements and object spawns into the scene. */
    syncServerReplacements?(): Promise<void>;
    setFreeCamera(enabled: boolean): void;
    /** Renders the world instead of the login screen while logged out. */
    setScenePreview(enabled: boolean, spawn?: EditModeTile): void;
    setHeightLevel?(level: number): void;
    setRenderAllHeightLevels?(enabled: boolean): void;
    isLoggedIn(): boolean;
    testTile?(tile: EditModeTile): void;
    reloadSavedRegions?(regionIds: readonly number[]): void;
    /** Moves the camera over a world tile, for navigating while flying. */
    jumpCameraToTile(tile: EditModeTile): void;
    /** Serializes the map square under the camera for data/regions/{regionId}.pack. */
    getLoadedObjectSpawns?(): ObjectSpawn[] | undefined;
    getLoadedMapData?(id: number): { terrainData: Uint8Array; objectData?: Uint8Array } | undefined;
    markMapEditsSaved?(packs: readonly EditModeRegionPack[], spawns?: ObjectSpawn[]): void;
    isPluginRegion?(regionId: number): boolean;
    requiresObjectSpawns?(edits: readonly EditModeEdit[]): boolean;
    exportObjectSpawns?(edits: readonly EditModeEdit[], saveToJson: boolean): ObjectSpawn[] | undefined;
    exportRegionPack?(
        tile: EditModeTile,
        edits: readonly EditModeEdit[],
        saveToJson?: boolean,
    ): EditModeRegionPack;
    hasWideTerrain?(): boolean;
    copyArea?(
        bounds: { minX: number; maxX: number; minY: number; maxY: number },
        edits: readonly EditModeEdit[],
    ): string;
    getAreaNpcs?(bounds: { minX: number; maxX: number; minY: number; maxY: number }): readonly BrowserHostNpcSpawn[];
    /** Drops the click the client has queued, so a tool press does not also
     *  walk the player or open a menu. */
    cancelPendingClick(): void;
    /** Re-frames the camera north-up at the editor's working angle. */
    levelCamera(): void;
    /** Opens the editor-owned world map surface. */
    toggleWorldMap?(actions?: import("./EditorWorldMap").EditorWorldMapActions): void;
    closeEditorWorldMap?(): void;
    /** Editor modal surface currently owns keyboard input. */
    isEditorModalOpen?(): boolean;
}
