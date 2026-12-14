import { App as PicoApp, UniformBuffer } from "picogl";

import type { GroundItemOverlayEntry } from "../../game/data/ground/GroundItemStore";
import type { TileHighlightRenderEntry } from "../../game/highlights/TileHighlightManager";
import type { IndexedSprite } from "../../rs/sprite/IndexedSprite";
import type { OverlayTriangleBatch } from "../../game/sailing/HeadingIndicator";

export enum RenderPhase {
    ToSceneFramebuffer = "toSceneFramebuffer",
    ToFrameTexture = "toFrameTexture",
    PostPresent = "postPresent",
}

export interface OverlayInitArgs {
    app: PicoApp;
    sceneUniforms: UniformBuffer;
}

export interface HitsplatEntry {
    worldX: number;
    worldZ: number;
    plane: number;
    /** Actor footprint size in fine units (128/tile) used for min-height anchoring. */
    footprintRadius?: number;
    /** Height offset relative to tile units; defaults to 0.5 tiles. */
    heightOffsetTiles?: number;
    /** Damage number to render; falls back to overlay default when omitted. */
    damage?: number;
    /** How many stacked splats to render (clamped to 1..4). */
    count?: number;
    /** Optional tint override for text (0xRRGGBB). */
    color?: number;
    /** Optional per-entry scale multiplier. */
    scale?: number;
    /** Variant used to rotate default offset pattern. */
    variant?: number;
    /** Optional hitsplat style or sprite name override from the source event. */
    style?: number;
    spriteName?: string;
    /**
     * Secondary hitsplat type (e.g., poison icon displayed alongside damage).
     * Maps to Actor.hitSplatTypes2[slot] in OSRS.
     */
    type2?: number;
    /**
     * Secondary hitsplat value (e.g., poison damage amount).
     * Maps to Actor.hitSplatValues2[slot] in OSRS.
     */
    damage2?: number;
    /**
     * Animation progress ratio from 0..1.
     * 0 = just became visible, 1 = about to expire.
     * Used to animate xOffset (from xOffset to 0), yOffset (from 0 to -yOffset),
     * and fade alpha (from 255 to 0 after fadeStartCycle).
     */
    animProgress?: number;
}

export interface HealthBarEntry {
    worldX: number;
    worldZ: number;
    plane: number;
    /** Actor footprint size in fine units (128/tile) used for min-height anchoring. */
    footprintRadius?: number;
    /** Height offset relative to tile units; defaults to 0.5 tiles (player head). */
    heightOffsetTiles?: number;
    /** Starting health value in definition width units (HealthBarUpdate.health). */
    health: number;
    /** Target health value in definition width units (HealthBarUpdate.health2). */
    health2: number;
    /** Game cycle the update was applied (HealthBarUpdate.cycle). */
    cycle: number;
    /** Transition duration in cycles (HealthBarUpdate.cycleOffset). */
    cycleOffset: number;
    /** Optional override for the definition id to pick sprites/timing. */
    defId?: number;
    /** Group key used to stack 2D elements for the same actor. */
    groupKey?: number;
}

export interface OverheadTextEntry {
    worldX: number;
    worldZ: number;
    plane: number;
    /** Actor footprint size in fine units (128/tile) used for min-height anchoring. */
    footprintRadius?: number;
    /** Group key used to stack 2D elements for the same actor. */
    groupKey?: number;
    heightOffsetTiles: number;
    text: string;
    color: number;
    colorId?: number;
    effect: number;
    modIcon?: number;
    /** Per-character palette for extended colours. */
    pattern?: Int32Array;
    life: number;
    remaining: number;
    duration: number;
}

export interface OverheadPrayerEntry {
    worldX: number;
    worldZ: number;
    plane: number;
    /** Actor footprint size in fine units (128/tile) used for min-height anchoring. */
    footprintRadius?: number;
    /** Group key used to stack 2D elements for the same actor. */
    groupKey?: number;
    heightOffsetTiles: number;
    /** PK head icon index (0 = white skull, 1 = red skull). */
    headIconPk: number;
    /** Prayer head icon index (0 = Protect from Melee, 1 = Missiles, 2 = Magic, etc.) */
    headIconPrayer: number;
    /** The native yellow hint arrow (headicons_hint), for a server-hinted player. */
    headIconHint?: boolean;
    /** Cache-defined overhead sprites for NPCs, which may contain multiple icons. */
    npcHeadIcons?: { archiveId: number; spriteId: number }[];
    customHeadIcons?: readonly IndexedSprite[];
}

export interface OverlayUpdateArgs {
    time: number;
    delta: number;
    resolution: { width: number; height: number };
    state: {
        // Hover marker
        hoverEnabled: boolean;
        hoverTile?: { x: number; y: number; plane?: number };
        // Player
        playerLevel: number;
        playerRawLevel?: number;
        // Destination marker
        destTile?: { x: number; y: number };
        // Current true tile marker
        currentTile?: { x: number; y: number; plane?: number };
        tileHighlights?: ReadonlyArray<TileHighlightRenderEntry>;
        /** The helm's heading arrows (HeadingIndicator), as world triangles per colour. */
        headingIndicator?: ReadonlyArray<OverlayTriangleBatch>;
        // Animation / timing
        clientTickPhase: number;
        // Player frame sampling (for overlays that need it)
        playerFrameCount?: number;
        playerFreezeFrame?: boolean;
        playerFixedFrame?: number;
        playerFrameIndex?: number;
        playerFrameHeightTiles?: number[];
        playerDefaultHeightTiles?: number;
        // Player position (world tile units)
        playerWorldX?: number;
        playerWorldZ?: number;
        /**
         * Dev overlay: non-interpolated server tiles for actors (NPCs + Players).
         * Values are in world tile coords (not local-to-map).
         */
        actorServerTiles?: Array<{
            x: number;
            y: number;
            plane: number;
            kind: "player" | "npc";
            serverId: number;
            label: string;
        }>;
        // Hitsplat entries to render this frame
        hitsplats?: HitsplatEntry[];
        healthBars?: HealthBarEntry[];
        overheadTexts?: OverheadTextEntry[];
        overheadPrayers?: OverheadPrayerEntry[];
        groundItems?: GroundItemOverlayEntry[];
        /** Current game cycle (20ms client ticks) used for health bar timing. */
        gameCycle?: number;
        /**
         * Per-actor running 2D element offset shared across overhead text, health bars
         * and head icons, keyed by group key. Cleared by the renderer each frame.
         */
        actor2dStacks?: Map<number, number>;
    };
    helpers: {
        getTileHeightAtPlane: (worldX: number, worldY: number, plane: number) => number;
        /**
         * Bridge-aware actor anchor height: minimum (highest) terrain sample across the
         * actor footprint, promoting the sample plane on bridge tiles.
         */
        getMinTileHeightInRadius: (
            worldX: number,
            worldZ: number,
            plane: number,
            radiusFine: number,
        ) => number;
        sampleHeightAtExactPlane: (worldX: number, worldZ: number, plane: number) => number;
        getHeightSamplePlaneForTile?: (tileX: number, tileY: number, basePlane: number) => number;
        getEffectivePlaneForTile: (tileX: number, tileY: number, basePlane: number) => number;
        getOccupancyPlaneForTile?: (tileX: number, tileY: number, basePlane: number) => number;
        getTileRenderFlagAt: (level: number, tileX: number, tileY: number) => number;
        isBridgeSurfaceTile?: (tileX: number, tileY: number, plane: number) => boolean;
        worldToScreen?: (x: number, y: number, z: number) => Float32Array | number[] | undefined;
        getCollisionFlagAt?: (level: number, tileX: number, tileY: number) => number;
    };
}

export interface Overlay {
    /** Interactive world tools still need their scene geometry on low-performance devices. */
    sceneEssential?: boolean;
    init(args: OverlayInitArgs): void;
    update(args: OverlayUpdateArgs): void;
    /** `clip` is the scissor box (x, y, w, h) already applied for a viewport-clipped overlay. */
    draw(phase: RenderPhase, clip?: readonly number[]): void;
    dispose(): void;
}
