import type { Scene } from "../../rs/scene/Scene";
import type { SceneTile } from "../../rs/scene/SceneTile";
import { TILE_FLAG_BRIDGE, TILE_FLAG_FORCE_LOWEST_PLANE } from "./TileRenderFlags";

export function isBridgeColumn(scene: Scene, tileX: number, tileY: number): boolean {
    const row = scene?.tileRenderFlags?.[1]?.[tileX];
    const flag = row ? row[tileY] | 0 : 0;
    return (flag & TILE_FLAG_BRIDGE) !== 0;
}

export function isBridgeSurfaceTile(tile: SceneTile | undefined): boolean {
    return !!tile?.isBridgeSurface;
}

export function getBridgeLinkedBelow(tile: SceneTile | undefined): SceneTile | undefined {
    return tile?.linkedBelow;
}

/** Whether a tile shows from below (flag 0x8), so roof removal never hides it. Its own map plane says so, also where a bridge moved it down. */
export function isVisibleFromBelow(scene: Scene, tile: SceneTile, tileX: number, tileY: number): boolean {
    return ((scene.tileRenderFlags[tile.originalLevel]?.[tileX]?.[tileY] ?? 0) & TILE_FLAG_FORCE_LOWEST_PLANE) !== 0;
}

/** Plane used for roof culling of a tile's scenery: the ground when it shows from below, one down on a bridge, else its own. */
export function getBridgeAdjustedPlane(scene: Scene, tile: SceneTile, tileX: number, tileY: number): number {
    return scene.getTileMinLevel(tile.originalLevel, tileX, tileY);
}
