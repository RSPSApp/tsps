import type { Model } from "../../rs/model/Model";

/**
 * What the active renderer knows about the 3D scene, for plugins that draw in 2D over it
 * (RuneLite's Perspective + Actor geometry). Set by the WebGL renderer and the WebGPU overlay
 * host; units are tiles, with height negative upwards, as the renderers use them.
 */
export interface SceneGeometry {
    /** Bridge-aware terrain height (tiles, negative up) on a server plane.
     * Polygons pass their center as the anchor so every corner samples the same height plane. */
    tileHeight(worldX: number, worldY: number, plane: number, anchorX?: number, anchorY?: number): number;
    /** The ground actors stand on, which on an uneven tile isn't the blend `tileHeight` is. On the level the anchor is on. */
    actorTileHeight?(worldX: number, worldY: number, plane: number, anchorX: number, anchorY: number): number;
    /** Canvas device pixels for a scene point (world x, height, world y), or undefined off-screen. */
    worldToScreen(x: number, height: number, y: number): readonly [number, number] | undefined;
    /** The tile the ground at a canvas pixel belongs to, or undefined where there is none. */
    tileAt(screenX: number, screenY: number): { tileX: number; tileY: number; plane: number } | undefined;
    /** The NPC's posed model triangles in scene units (x, height, y), for hulls and outlines. */
    npcModelPoints(ecsId: number, serverId: number): ReadonlyArray<readonly [number, number, number]> | undefined;
    /** The player's, by slot in the player store. */
    playerModelPoints?(slot: number): ReadonlyArray<readonly [number, number, number]> | undefined;
    /** The NPC's model in its current pose, facing south. `flat` while a boat lies over it. */
    npcModel?(ecsId: number, serverId: number): { model: Model; flat: boolean } | undefined;
    playerModel?(slot: number): Model | undefined;
    /** The NPC type's default model height in fine units (RuneLite's logical height). */
    npcHeight(npcTypeId: number): number;
    /**
     * Each of a loc's models as triangles in scene units (x, height, y): one for most locs, two
     * for a wall corner or double diagonal decoration (RuneLite's convex hull and hull 2).
     */
    locModelPoints(loc: SceneLoc): ReadonlyArray<ReadonlyArray<readonly [number, number, number]>> | undefined;
    /** The loc's models as `locModelPoints` has them, around its own middle. A diagonal loc's is not turned the last 45 degrees. */
    locModels?(loc: SceneLoc): Model[] | undefined;
    /** An actor's first health bar as shown now: the filled part, -1 before it starts, and the full width. */
    actorHealth?(type: "player" | "npc", serverId: number): { ratio: number; scale: number } | undefined;
    /** The graphics the server put on an actor. */
    actorGraphics?(type: "player" | "npc", serverId: number): Iterable<{ spotId: number; startCycle: number; slot?: number; visualToken?: string }>;
    /** Takes the graphics the server put on an actor off it. */
    clearActorGraphics?(type: "player" | "npc", serverId: number): void;
    /** How far the animation an NPC shows lifts it off the ground, in local units. */
    npcHeightOffset?(ecsId: number): number;
    /** The locs whose origin is this world tile on this plane: base id, shape and rotation. */
    locsAtTile(worldX: number, worldY: number, plane: number): SceneLoc[];
}

/** A loc in the scene: its base (untransformed) id, origin tile, plane, shape and rotation. */
export type SceneLoc = { id: number; tileX: number; tileY: number; plane: number; shape: number; rotation: number };

/** Where the minimap drew this frame (RuneLite's Perspective.localToMinimap). */
export interface MinimapGeometry {
    /** performance.now() when the minimap was last drawn; stale when it is hidden. */
    drawnAt: number;
    plane: number;
    /** Device pixels per minimap pixel. */
    scale: number;
    /** Canvas device pixels for a fractional world tile, or undefined beyond the minimap's reach. */
    worldToMinimap(worldX: number, worldY: number): readonly [number, number] | undefined;
    /** Mask-clipped marker placement. Edge results are directions, never visible world pins. */
    projectMarker?(worldX: number, worldY: number, padding?: number):
        { x: number; y: number; edge: boolean; angle: number } | undefined;
}

/** Resolve the server plane at the polygon center, then sample its individual corners. */
export function sceneTileHeight(
    host: {
        getHeightSamplePlaneForTile(x: number, y: number, plane: number): number;
        getTileHeightAtPlane(x: number, y: number, plane: number): number;
    },
    x: number, y: number, plane: number, anchorX = x, anchorY = y,
): number {
    return host.getTileHeightAtPlane(
        x, y, host.getHeightSamplePlaneForTile(Math.floor(anchorX), Math.floor(anchorY), plane),
    );
}
