import { CollisionFlag } from "../../../common/CollisionFlag";
import { OBJECT_TOP_RESOLUTION, type WeatherObjectTopData } from "../../../render/loader/WeatherObjectTopData";

interface FogObstacleMap {
    getCollisionFlag(plane: number, x: number, z: number): number;
    weatherObjectTops?: WeatherObjectTopData;
}

function wallWeight(distance: number): number {
    return Math.max(0, Math.min(1, (0.38 - distance) / 0.22));
}

function objectIndex(data: WeatherObjectTopData, x: number, z: number): number {
    const sx = Math.floor(x * OBJECT_TOP_RESOLUTION), sz = Math.floor(z * OBJECT_TOP_RESOLUTION);
    const cell = sz * data.width + sx;
    let left = 0, right = data.cells.length;
    while (left < right) {
        const mid = (left + right) >>> 1;
        if (data.cells[mid] < cell) left = mid + 1;
        else right = mid;
    }
    return data.cells[left] === cell ? left * 4 : -1;
}

/** A floor-level obstacle, in [0,1], for slope-independent shallow airflow. */
export function fogBarrierAt(map: FogObstacleMap, plane: number, x: number, z: number, groundY: number): number {
    const tileX = Math.floor(x), tileZ = Math.floor(z);
    const u = x - tileX, v = z - tileZ;
    const flags = map.getCollisionFlag(plane, tileX, tileZ);
    let wall = 0;
    if (flags & CollisionFlag.WALL_WEST) wall = Math.max(wall, wallWeight(u));
    if (flags & CollisionFlag.WALL_EAST) wall = Math.max(wall, wallWeight(1 - u));
    if (flags & CollisionFlag.WALL_SOUTH) wall = Math.max(wall, wallWeight(v));
    if (flags & CollisionFlag.WALL_NORTH) wall = Math.max(wall, wallWeight(1 - v));
    if ((flags & CollisionFlag.OBJECT) === 0) return wall;

    const tops = map.weatherObjectTops;
    if (tops) {
        const i = objectIndex(tops, x, z);
        if (i >= 0) {
            const coverage = tops.samples[i + 3];
            if (coverage < 0) return wall; // Shallow fog can drift over a pool's water.
            const height = groundY - tops.samples[i];
            // A footprint with a solid raised surface provides better detail than the
            // tile's collision flag, which often covers a whole tile for a small prop.
            if (height >= 0.20 && height < 3.5) {
                return Math.max(wall, 0.52 + Math.min(0.48, coverage));
            }
        }
    }
    const radius = Math.hypot(u - 0.5, v - 0.5);
    return Math.max(wall, Math.max(0, Math.min(0.86, (0.42 - radius) / 0.24)));
}
