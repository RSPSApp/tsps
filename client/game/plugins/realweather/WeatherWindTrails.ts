import { resolveHeightSamplePlaneForLocal } from "../../scene/PlaneResolver";
import type { TileFlagMapSquare } from "../../scene/TileRenderFlags";
import { isRoofedTile, weatherHash, type AtmosphereFrame, type ShelterMap } from "./WeatherAtmosphere";
import { regionAllowsWeather, type WeatherLocationHost } from "./WeatherClimate";
import type { WeatherOptions } from "./WeatherConfig";
import { fogBarrierAt } from "./WeatherFogTerrain";
import { particleClimateAt } from "./WeatherParticleField";

export const WIND_TRAIL_STRIDE = 8;
export const WIND_TRAIL_SHAPE = -2;
export const DUST_TRAIL_SHAPE = -12;

const WIND_STEPS = 12;
const DEVIL_STEPS = 24;
const DEVIL_STRANDS = 3;
const MAX_DEVILS = 3;
const FIELD_RADIUS = 27;
const TAU = Math.PI * 2;
export const MAX_WIND_SEGMENTS = 25 * WIND_STEPS + MAX_DEVILS * DEVIL_STRANDS * DEVIL_STEPS;

type WindTrailMap = TileFlagMapSquare & ShelterMap & Parameters<typeof fogBarrierAt>[0] & {
    getLocalTileSpan(): number;
};

interface WindTrailHost extends WeatherLocationHost {
    readonly mapManager: { getMapForWorldTile(x: number, z: number): WindTrailMap | undefined };
    readonly stats: { readonly frameCount: number };
    sampleHeightAtExactPlane(x: number, z: number, plane: number): number;
}

export function windTrailsActive(weather: AtmosphereFrame, options: WeatherOptions): boolean {
    return !!options.windTracers && ((weather.windTracers ?? 0) >= 0.015 || (weather.dustDevils ?? 0) >= 0.015);
}

function fract(value: number): number {
    return value - Math.floor(value);
}

function fade(value: number): number {
    const t = Math.max(0, Math.min(1, value));
    return t * t * (3 - 2 * t);
}

/** Wind paths are anchored to map tiles so walking does not drag them with the camera. */
export class WeatherWindTrails {
    readonly segments = new Float32Array(MAX_WIND_SEGMENTS * WIND_TRAIL_STRIDE);
    count = 0;
    private time = 0;
    private flow = 0;
    private last?: number;
    private ground = NaN;
    private x = 0;
    private z = 0;
    private bypass = 0;
    private next = false;
    private previousX = 0;
    private previousY = 0;
    private previousZ = 0;

    update(host: WindTrailHost, playerX: number, playerZ: number, plane: number,
        weather: AtmosphereFrame, options: WeatherOptions, now: number): void {
        this.count = 0;
        if (!windTrailsActive(weather, options)) return;
        const elapsed = this.last === undefined ? 0 : Math.max(0, Math.min(0.12, (now - this.last) / 1000));
        this.last = now;
        this.time += elapsed;
        this.flow += elapsed * (0.13 + Math.min(25, weather.windSpeed) * 0.02);
        const [windX, windZ] = weather.windDirection;
        const strength = weather.windTracers ?? 0;
        const quality = options.quality === "Low" ? 0.65 : options.quality === "High" ? 1 : 0.83;
        const devilStrength = weather.dustDevils ?? 0;

        const cellX = Math.floor(playerX / 10);
        const cellZ = Math.floor(playerZ / 10);
        for (let row = cellZ - 2; row <= cellZ + 2; row++) {
            for (let column = cellX - 2; column <= cellX + 2; column++) {
                const hash = weatherHash(column, row);
                const seed = (hash >>> 16) / 65536;
                if (seed >= strength * quality) continue;
                const phase = fract(this.flow * (0.75 + seed * 0.50) + seed * 11.45);
                const travel = (phase - 0.5) * (16 + seed * 8);
                const x = (column + 0.12 + (hash & 255) / 336) * 10 + windX * travel;
                const z = (row + 0.12 + (hash >>> 8 & 255) / 336) * 10 + windZ * travel;
                const edge = fade((FIELD_RADIUS - Math.hypot(x - playerX, z - playerZ)) / 8);
                const life = fade(phase * 5) * fade((1 - phase) * 5);
                if (edge * life < 0.015) continue;
                this.ribbon(host, x, z, plane, windX, windZ, seed,
                    strength * edge * life * (0.68 + weather.gust * 0.32), devilStrength);
            }
        }

        if (devilStrength < 0.015) return;
        let devils = 0;
        // Visit the player's cell first, then the surrounding cells.
        for (let ring = 0; ring <= 1 && devils < MAX_DEVILS; ring++) {
            const centerX = Math.floor(playerX / 15);
            const centerZ = Math.floor(playerZ / 15);
            for (let row = -ring; row <= ring && devils < MAX_DEVILS; row++) {
                for (let column = -ring; column <= ring && devils < MAX_DEVILS; column++) {
                    if (Math.max(Math.abs(row), Math.abs(column)) !== ring) continue;
                    const hash = weatherHash(centerX + column + 53, centerZ + row + 103);
                    const seed = (hash >>> 16) / 65536;
                    const phase = fract(this.flow * (0.27 + seed * 0.06) + seed * 17.63);
                    const travel = (phase - 0.5) * 13;
                    const x = (centerX + column + 0.23 + (hash & 255) / 470) * 15 + windX * travel;
                    const z = (centerZ + row + 0.23 + (hash >>> 8 & 255) / 470) * 15 + windZ * travel;
                    const edge = fade((FIELD_RADIUS - Math.hypot(x - playerX, z - playerZ)) / 9);
                    const life = fade(phase * 6) * fade((1 - phase) * 6);
                    if (edge * life < 0.04 || !this.allowsDust(host, x, z, plane, options)) continue;
                    if (this.surface(host, x, z, plane) >= 1) continue;
                    this.vortex(host, x, z, plane, windX, windZ, seed, devilStrength * edge * life, quality, options);
                    devils++;
                }
            }
        }
    }

    private ribbon(host: WindTrailHost, x: number, z: number, plane: number, windX: number, windZ: number,
        seed: number, opacity: number, dust: number): void {
        this.next = false;
        this.bypass = 0;
        const heading = seed < 0.5 ? -1 : 1;
        const length = 3.8 + seed * 2.9;
        const lift = 0.63 + fract(seed * 19.36) * 1.9;
        const phase = this.time * (1.4 + seed) + seed * 46;
        for (let point = 0; point <= WIND_STEPS; point++) {
            const t = point / WIND_STEPS;
            const forward = (t - 0.5) * length;
            const wave = phase + t * (4.3 + seed * 2.2);
            const curl = Math.sin(wave) * (0.38 + seed * 0.38) + Math.sin(wave * 0.47 + 1.3) * 0.36;
            this.route(host, x + windX * forward - windZ * curl, z + windZ * forward + windX * curl,
                plane, -windZ, windX, heading);
            const taper = Math.sin(Math.PI * Math.max(0, (point - 0.5) / WIND_STEPS));
            const height = lift + t * 0.38 + Math.cos(wave + 0.6) * 0.18;
            this.emit(height, opacity * (0.22 + dust * 0.20) * taper ** 1.3, 0.34 + taper * 0.70, false);
        }
    }

    private vortex(host: WindTrailHost, x: number, z: number, plane: number, windX: number, windZ: number,
        seed: number, opacity: number, quality: number, options: WeatherOptions): void {
        const direction = seed < 0.5 ? -1 : 1;
        const spin = this.time * direction * (2.2 + seed * 1.3) + seed * TAU;
        const strands = quality < 0.7 ? 2 : DEVIL_STRANDS;
        for (let strand = 0; strand < strands; strand++) {
            this.next = false;
            this.bypass = 0;
            for (let point = 0; point <= DEVIL_STEPS; point++) {
                const t = point / DEVIL_STEPS;
                const angle = spin + strand * TAU / strands - direction * t * (8.8 + seed * 3.4);
                const radius = 0.25 + t ** 1.4 * (0.95 + seed * 0.85);
                const bend = t * t * (0.9 + seed * 1.45);
                const sideX = Math.cos(angle);
                const sideZ = Math.sin(angle);
                this.route(host, x + sideX * radius + windX * bend, z + sideZ * radius + windZ * bend,
                    plane, sideX, sideZ, 1);
                if (!this.allowsDust(host, this.x, this.z, plane, options)) this.ground = NaN;
                const taper = Math.sin(Math.PI * Math.max(0, (point - 0.5) / DEVIL_STEPS));
                const height = 0.12 + t ** 1.25 * (3.4 + seed * 1.8);
                this.emit(height, opacity * (0.52 - t * 0.20) * taper ** 0.62, 0.56 + taper * 1.03, true);
            }
        }
    }

    private allowsDust(host: WindTrailHost, x: number, z: number, plane: number, options: WeatherOptions): boolean {
        return options.regionalLogic === false || regionAllowsWeather(particleClimateAt(host, x, z, plane), "Dust devils");
    }

    private route(host: WindTrailHost, x: number, z: number, plane: number,
        sideX: number, sideZ: number, preferred: number): void {
        this.bypass *= 0.79;
        this.x = x + sideX * this.bypass;
        this.z = z + sideZ * this.bypass;
        const obstacle = this.surface(host, this.x, this.z, plane);
        if (obstacle < 0.28) return;
        // Keep a lateral offset along the curve, so it bends around a wall or prop before recovering.
        const distance = 0.36 + obstacle * 0.69;
        for (let side = 0; side < 2; side++) {
            const sign = side === 0 ? preferred : -preferred;
            const offset = this.bypass + sign * distance;
            const targetX = x + sideX * offset;
            const targetZ = z + sideZ * offset;
            if (this.surface(host, targetX, targetZ, plane) >= 0.28) continue;
            this.x = targetX;
            this.z = targetZ;
            this.bypass = offset;
            return;
        }
        this.ground = NaN;
    }

    private surface(host: WindTrailHost, x: number, z: number, plane: number): number {
        this.ground = NaN;
        const tileX = Math.floor(x);
        const tileZ = Math.floor(z);
        const map = host.mapManager.getMapForWorldTile(tileX, tileZ);
        if (!map?.canRender(host.stats.frameCount)) return 1;
        const localX = x - map.getRenderBaseWorldX();
        const localZ = z - map.getRenderBaseWorldY();
        const mapX = Math.floor(localX);
        const mapZ = Math.floor(localZ);
        const groundPlane = resolveHeightSamplePlaneForLocal(map, plane, mapX, mapZ);
        const partial = map.weatherObjectTops?.terrainPartialPlanes?.[mapZ * map.getLocalTileSpan() + mapX];
        if (isRoofedTile(map, mapX, mapZ, groundPlane, partial)) return 1;
        this.ground = host.sampleHeightAtExactPlane(x, z, groundPlane);
        return fogBarrierAt(map, groundPlane, localX, localZ, this.ground);
    }

    private emit(height: number, opacity: number, width: number, dusty: boolean): void {
        const y = this.ground - height;
        if (!Number.isFinite(y)) {
            this.next = false;
            return;
        }
        if (this.next && opacity > 0.004 && Math.hypot(this.previousX - this.x, this.previousZ - this.z) < 1.2) {
            const start = this.count++ * WIND_TRAIL_STRIDE;
            const data = this.segments;
            data[start] = this.previousX;
            data[start + 1] = this.previousY;
            data[start + 2] = this.previousZ;
            data[start + 3] = opacity;
            data[start + 4] = this.x;
            data[start + 5] = y;
            data[start + 6] = this.z;
            data[start + 7] = (dusty ? DUST_TRAIL_SHAPE : WIND_TRAIL_SHAPE) - width;
        }
        this.previousX = this.x;
        this.previousY = y;
        this.previousZ = this.z;
        this.next = true;
    }
}
