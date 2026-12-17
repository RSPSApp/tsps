import { isTouchDevice } from "../../../common/utils/DeviceUtil";
import { getPerformancePolicy } from "../../performance/PerformancePolicy";
import type { HdDynamicLights, HdTiledLighting } from "./HdConfig";

export const HD_LIGHT_GRID_RADIUS = 48;
const SIDE = HD_LIGHT_GRID_RADIUS * 2 + 1;
const VALUES_PER_TEXEL = 4;
const TEXELS_PER_TILE = 3;
const LIGHTS_PER_TILE = TEXELS_PER_TILE * VALUES_PER_TEXEL;
export const HD_LIGHT_GRID_WIDTH = SIDE * TEXELS_PER_TILE;
export const HD_LIGHT_GRID_HEIGHT = SIDE + 1;
export const HD_MAX_SCENE_LIGHTS = 100;
export const HD_FALLBACK_LIGHTS = 16;

const limits = {
    NONE: { tile: 0, scene: 0 },
    FEW: { tile: 4, scene: 25 },
    SOME: { tile: 8, scene: 50 },
    MANY: { tile: 12, scene: 100 },
} as const;

export function hdLightBudgets(mode: HdDynamicLights) {
    return limits[mode] ?? limits.SOME;
}

export function hdLightGridEnabled(mode: HdTiledLighting, maxTextureSize: number): boolean {
    return maxTextureSize >= HD_LIGHT_GRID_WIDTH && mode !== "DISABLED" &&
        (mode === "ENABLED" || (!isTouchDevice && !getPerformancePolicy().nearbyOnlyMaps));
}

/** Packs per-world-tile indices followed by one row of position/color pairs. */
export class HdLightGrid {
    readonly pixels = new Float32Array(HD_LIGHT_GRID_WIDTH * HD_LIGHT_GRID_HEIGHT * VALUES_PER_TEXEL);
    readonly info = new Float32Array(4);
    private readonly scores = new Float32Array(SIDE * SIDE * LIGHTS_PER_TILE);
    private readonly counts = new Uint8Array(SIDE * SIDE);

    update(x: number, z: number, tileLimit: number, sceneCount: number,
        positions: Float32Array, colors: Float32Array): void {
        const left = Math.floor(x) - HD_LIGHT_GRID_RADIUS, bottom = Math.floor(z) - HD_LIGHT_GRID_RADIUS;
        this.info[0] = left;
        this.info[1] = bottom;
        this.info[2] = sceneCount > 0 ? Math.min(LIGHTS_PER_TILE, tileLimit) : 0;
        if (!sceneCount || !tileLimit) return;
        this.pixels.fill(0);
        this.counts.fill(0);
        const limit = this.info[2];
        const lightRow = SIDE * SIDE * LIGHTS_PER_TILE;
        for (let index = 0; index < sceneCount; index++) {
            const position = index * VALUES_PER_TEXEL;
            const lightX = positions[position], lightZ = positions[position + 2], radius = positions[position + 3];
            const strength = colors[position + 3];
            const packed = lightRow + position * 2;
            this.pixels.set(positions.subarray(position, position + VALUES_PER_TEXEL), packed);
            this.pixels.set(colors.subarray(position, position + VALUES_PER_TEXEL), packed + VALUES_PER_TEXEL);
            if (radius <= 0 || strength <= 0) continue;
            const fromX = Math.max(left, Math.floor(lightX - radius));
            const toX = Math.min(left + SIDE - 1, Math.floor(lightX + radius));
            const fromZ = Math.max(bottom, Math.floor(lightZ - radius));
            const toZ = Math.min(bottom + SIDE - 1, Math.floor(lightZ + radius));
            for (let tileZ = fromZ; tileZ <= toZ; tileZ++) {
                const dz = Math.max(tileZ - lightZ, lightZ - tileZ - 1, 0);
                for (let tileX = fromX; tileX <= toX; tileX++) {
                    const dx = Math.max(tileX - lightX, lightX - tileX - 1, 0);
                    const distanceSquared = dx * dx + dz * dz;
                    if (distanceSquared >= radius * radius) continue;
                    const score = (1 - Math.sqrt(distanceSquared) / radius) ** 2 * strength;
                    const tile = (tileZ - bottom) * SIDE + tileX - left;
                    const base = tile * LIGHTS_PER_TILE;
                    const count = this.counts[tile];
                    if (count === limit && this.scores[base + count - 1] >= score) continue;
                    let slot = Math.min(count, limit - 1);
                    while (slot > 0 && this.scores[base + slot - 1] < score) {
                        this.scores[base + slot] = this.scores[base + slot - 1];
                        this.pixels[base + slot] = this.pixels[base + slot - 1];
                        slot--;
                    }
                    this.scores[base + slot] = score;
                    this.pixels[base + slot] = index + 1;
                    this.counts[tile] = Math.min(count + 1, limit);
                }
            }
        }
    }
}
