import type { Point } from "@runelite/api/Point";
import type { WorldPoint } from "@runelite/api/coords/WorldPoint";

/** RuneLite's WorldMapData: the map that is shown, such as the surface or a dungeon. */
export interface WorldMapData {
    /** Whether a place on the map is part of it. */
    surfaceContainsPosition(x: number, y: number): boolean;
}

/** RuneLite's WorldMap. Its places are those on the map, which for a dungeon can differ from the world's. */
export interface WorldMap {
    /** The place in the middle. */
    getWorldMapPosition(): Point;

    /** How many pixels a tile takes. */
    getWorldMapZoom(): number;

    /** Moves the map there. Nothing happens for a place that isn't on it. */
    setWorldMapPositionTarget(worldPoint: WorldPoint): void;

    getWorldMapData(): WorldMapData;
}
