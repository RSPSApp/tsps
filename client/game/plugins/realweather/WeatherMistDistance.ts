import { Scene } from "../../../rs/scene/Scene";
import { resolveHeightSamplePlaneForLocal } from "../../scene/PlaneResolver";
import type { TileFlagMapSquare } from "../../scene/TileRenderFlags";
import { isRoofedTile, type ShelterMap } from "./WeatherAtmosphere";

export const FAR_MIST_SIZE = 128;
export const MIST_NEAR_BLEND_START = 10;
export const MIST_NEAR_BLEND_END = 21;
export const MIST_DENSITY_LOW = 0.32;
export const MIST_DENSITY_HIGH = 0.77;
export const MIST_DENSITY_SCALE = 1.18;
export const MIST_DENSITY_CUTOFF_SCALE = MIST_DENSITY_SCALE * 0.85;
export const MIST_OPACITY_SCALE = 0.85;

const ORIGIN_STEP = 8;
const REFRESH_MS = 550;
const GROUND_SCALE = -Scene.UNITS_TILE_HEIGHT_BASIS / 128;

type MistMap = TileFlagMapSquare & ShelterMap & {
    readonly heightMapData: Int16Array;
    readonly heightMapSize: number;
    readonly borderSize: number;
};
type MistMapSource = { getMap(x: number, z: number): MistMap | undefined };

/** Coarse terrain for distant mist. Samples stay on the same world grid as the window moves. */
export class WeatherMistDistance {
    readonly region = new Float32Array(4);
    private current = new Float32Array(FAR_MIST_SIZE ** 2 * 2);
    private next = new Float32Array(FAR_MIST_SIZE ** 2 * 2);
    private last = -Infinity;
    private plane = -1;

    get data(): Float32Array { return this.current; }

    update(maps: MistMapSource, x: number, z: number, plane: number, distance: number, now: number): boolean {
        if (distance <= 0) {
            this.reset();
            return false;
        }
        const usableRadius = FAR_MIST_SIZE / 2 - ORIGIN_STEP - 3;
        const cell = Math.max(2, 2 ** Math.ceil(Math.log2((distance + 16) / usableRadius)));
        const step = cell * ORIGIN_STEP;
        const originX = Math.floor(x / step) * step - FAR_MIST_SIZE / 2 * cell;
        const originZ = Math.floor(z / step) * step - FAR_MIST_SIZE / 2 * cell;
        const [oldX, oldZ, oldCell, enabled] = this.region;
        const reuse = enabled !== 0 && plane === this.plane;
        if (reuse && cell === oldCell && originX === oldX && originZ === oldZ && now - this.last < REFRESH_MS) return false;

        const { MAP_SQUARE_SIZE } = Scene;
        const since = now / 1000 + 1;
        this.next.fill(0);
        for (let row = 0; row < FAR_MIST_SIZE; row++) {
            const wz = originZ + (row + 0.5) * cell;
            const mapZ = Math.floor(wz / MAP_SQUARE_SIZE);
            const oldRow = Math.floor((wz - oldZ) / oldCell);
            let previousMapX = NaN;
            let map: MistMap | undefined;
            for (let col = 0; col < FAR_MIST_SIZE; col++) {
                const wx = originX + (col + 0.5) * cell;
                const mapX = Math.floor(wx / MAP_SQUARE_SIZE);
                if (mapX !== previousMapX) {
                    map = maps.getMap(mapX, mapZ);
                    previousMapX = mapX;
                }
                if (!map?.heightMapData.length) continue;
                const localX = Math.floor(wx - map.getRenderBaseWorldX());
                const localZ = Math.floor(wz - map.getRenderBaseWorldY());
                if (localX < 0 || localX >= MAP_SQUARE_SIZE || localZ < 0 || localZ >= MAP_SQUARE_SIZE) continue;
                const floorPlane = resolveHeightSamplePlaneForLocal(map, plane, localX, localZ);
                if (isRoofedTile(map, localX, localZ, floorPlane)) continue;
                const s = map.heightMapSize, b = map.borderSize;
                const height = map.heightMapData[(floorPlane * s + localZ + b) * s + localX + b];
                if (height === undefined) continue;
                const index = (row * FAR_MIST_SIZE + col) * 2;
                const oldCol = Math.floor((wx - oldX) / oldCell);
                const overlapping = reuse && oldRow >= 0 && oldRow < FAR_MIST_SIZE && oldCol >= 0 && oldCol < FAR_MIST_SIZE;
                this.next[index] = height * GROUND_SCALE;
                this.next[index + 1] = (overlapping ? this.current[(oldRow * FAR_MIST_SIZE + oldCol) * 2 + 1] : 0) || since;
            }
        }
        [this.current, this.next] = [this.next, this.current];
        this.region.set([originX, originZ, cell, 1]);
        this.plane = plane;
        this.last = now;
        return true;
    }

    reset(): void {
        this.region[3] = 0;
    }
}
