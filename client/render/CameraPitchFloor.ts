import type { MapManager, MapSquare } from "../game/MapManager";
import { Scene } from "../rs/scene/Scene";

/**
 * The native client raises the camera's minimum pitch beside higher ground, so the camera
 * looks down over a hill instead of into it. Both renderers use this one implementation.
 *
 * The pressure is the minimum pitch times 256 (pitch in 2048 units per turn, 128-383). Each
 * client cycle it moves toward a target taken from the highest ground within four tiles of the
 * camera's focal point: quickly up (1/24 of the way), slowly back down (1/80).
 */
export const PITCH_PRESSURE_MIN = 128 * 256;
export const PITCH_PRESSURE_MAX = 383 * 256;

export interface PitchFloorTerrain {
    /** True where the tile above belongs to this level (a bridge): its height is sampled a level up. */
    bridgeAbove(tileX: number, tileY: number): boolean;
    /** Height of a tile's corner in world units, positive down; undefined where no map is loaded. */
    tileHeight(tileX: number, tileY: number, plane: number): number | undefined;
}

/** The pressure the ground around the focal point asks for. Heights are in world units, positive down. */
export function terrainPitchPressureTarget(
    focalHeight: number, focalTileX: number, focalTileY: number, basePlane: number, terrain: PitchFloorTerrain,
): number {
    let maxDelta = 0;
    for (let tileX = focalTileX - 4; tileX <= focalTileX + 4; tileX++) {
        for (let tileY = focalTileY - 4; tileY <= focalTileY + 4; tileY++) {
            let plane = Math.max(0, Math.min(3, basePlane | 0));
            if (plane < 3 && terrain.bridgeAbove(tileX, tileY)) plane++;
            const height = terrain.tileHeight(tileX, tileY, plane);
            if (height === undefined) continue;
            const delta = focalHeight - height;
            if (delta > maxDelta) maxDelta = delta;
        }
    }
    return Math.max(PITCH_PRESSURE_MIN, Math.min(PITCH_PRESSURE_MAX, maxDelta * 192));
}

/** The pressure after `cycles` client cycles of moving toward `target`. */
export function stepPitchPressure(current: number, target: number, cycles: number): number {
    let pressure = current | 0;
    for (let i = 0; i < cycles; i++) {
        if (target > pressure) pressure += ((target - pressure) / 24) | 0;
        else if (target < pressure) pressure += ((target - pressure) / 80) | 0;
        else break;
    }
    return pressure;
}

/**
 * The pitch the follow camera is drawn and placed with: the player's own pitch, no lower than
 * the terrain pressure allows, and no lower than an active pitch shake's wave amplitude + 128.
 */
export function followPitchFloor(controlPitch: number, pressure: number, pitchShakeWave?: number, relaxed = false): number {
    let pitch = controlPitch;
    // Keep the extra lift from hills even when the flat-ground limit is removed.
    const terrainMin = ((pressure | 0) >> 8) - (relaxed ? 128 : 0);
    if (terrainMin > pitch) pitch = terrainMin;
    if (pitchShakeWave !== undefined) {
        const shakeMin = (pitchShakeWave | 0) + 128;
        if (shakeMin > pitch) pitch = shakeMin;
    }
    return pitch;
}

type HeightMapSquare = MapSquare & {
    borderSize?: number;
    heightMapSize?: number;
    heightMapData?: Int16Array;
    getRenderBaseTileX?: () => number;
    getRenderBaseTileY?: () => number;
};

/** A tile corner's height from the loaded map squares, in world units, positive down. */
export function mapTileVertexHeight<T extends MapSquare>(
    mapManager: MapManager<T>, tileX: number, tileY: number, plane: number,
): number | undefined {
    const map = mapManager.getMapForWorldTile(tileX, tileY) as HeightMapSquare | undefined;
    const size = (map?.heightMapSize ?? 0) | 0;
    if (!map || !map.heightMapData || size <= 0) return undefined;
    const border = (map.borderSize ?? 0) | 0;
    const ix = tileX - (map.getRenderBaseTileX?.() ?? map.mapX * Scene.MAP_SQUARE_SIZE) + border;
    const iz = tileY - (map.getRenderBaseTileY?.() ?? map.mapY * Scene.MAP_SQUARE_SIZE) + border;
    if (ix < 0 || iz < 0 || ix >= size || iz >= size) return undefined;
    const samplePlane = Math.max(0, Math.min(3, plane | 0));
    const texel = map.heightMapData[samplePlane * size * size + iz * size + ix] ?? 0;
    return (-texel * Scene.UNITS_TILE_HEIGHT_BASIS) | 0;
}
