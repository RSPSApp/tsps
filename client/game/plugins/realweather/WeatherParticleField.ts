import type { MapManager, MapSquare } from "../../MapManager";
import { weatherHash, type AtmosphereFrame } from "./WeatherAtmosphere";
import { climateAt, regionAllowsWeather, sourceWeatherPosition, squareClimateAt, type WeatherLocationHost } from "./WeatherClimate";
import type { WeatherOptions } from "./WeatherConfig";

export const LOCAL_PRECIPITATION_RADIUS = 17;
export const DISTANT_SNOW_STRIDE = 4;
export const MAX_DISTANT_SNOW_ROOTS = 3 * 20 ** 2;
export const HAIL_BOUNCE_SECONDS = 0.13;
export const HAIL_BOUNCE_HEIGHT = 0.24;
export const HAIL_KICK_DISTANCE = 0.48;
export const MAX_PARTICLE_WIND = 1.5;
export const DISTANT_SNOW_CALM_DRIFT = 1.5;
export const DISTANT_SNOW_WIND_DRIFT = 1.7;
export const DISTANT_SNOW_STORM_DRIFT = 3.9;
export const HURRICANE_RAIN_BOOST = 0.70;
const DISTANT_SNOW_SWEEP = (DISTANT_SNOW_CALM_DRIFT +
    MAX_PARTICLE_WIND * (DISTANT_SNOW_WIND_DRIFT + DISTANT_SNOW_STORM_DRIFT)) / 2;

export const SNOW_PARTICLE_BIT = 1;
export const DUST_PARTICLE_BIT = 2;
export const HAIL_PARTICLE_BIT = 4;

export function particleClimateAt(host: WeatherLocationHost, x: number, z: number, plane: number) {
    if (host.instanceActive) {
        const [sourceX, sourceZ] = sourceWeatherPosition(host, x, z, plane);
        return climateAt("", sourceX, sourceZ).name;
    }
    return climateAt("", x, z).name;
}

/** Test the entire wind sweep once per emitter rebuild. Uniform map squares need just one lookup. */
function allowsDistantSnow(host: WeatherLocationHost, x: number, z: number, plane: number): boolean {
    const minX = Math.floor(x - DISTANT_SNOW_SWEEP);
    const minZ = Math.floor(z - DISTANT_SNOW_SWEEP);
    const maxX = Math.floor(x + DISTANT_SNOW_SWEEP);
    const maxZ = Math.floor(z + DISTANT_SNOW_SWEEP);
    for (let squareZ = minZ & ~63; squareZ <= maxZ; squareZ += 64) {
        for (let squareX = minX & ~63; squareX <= maxX; squareX += 64) {
            const uniform = host.instanceActive ? undefined : squareClimateAt(squareX, squareZ);
            if (uniform) {
                if (!regionAllowsWeather(uniform.name, "Snow")) return false;
                continue;
            }
            for (let tz = Math.max(minZ, squareZ); tz <= Math.min(maxZ, squareZ + 63); tz++) {
                for (let tx = Math.max(minX, squareX); tx <= Math.min(maxX, squareX + 63); tx++) {
                    if (!regionAllowsWeather(particleClimateAt(host, tx, tz, plane), "Snow")) return false;
                }
            }
        }
    }
    return true;
}

type Quality = WeatherOptions["quality"];

export function blowingSnow(weather: AtmosphereFrame): number {
    if (weather.kind === "Thundersnow") return Math.min(0.82, 0.34 + weather.wind * 0.45);
    return weather.kind === "Blizzard" ? Math.min(1, 0.43 + weather.wind * 0.57) : 0;
}

export function rainParticleDensity(rain: number): number {
    return rain * (1 + 0.5 * rain ** 4);
}

/** Carry snow crossing the local weather field back in through its opposite edge. */
export function wrapSnowCoordinate(position: number, center: number): number {
    const offset = position - center;
    const diameter = LOCAL_PRECIPITATION_RADIUS * 2;
    return position - diameter * Math.floor((offset + LOCAL_PRECIPITATION_RADIUS) / diameter);
}

export function precipitationBudget(weather: AtmosphereFrame, quality: Quality) {
    const detail = quality === "High" ? 760 : quality === "Low" ? 250 : 480;
    const blizzard = blowingSnow(weather);
    return {
        rain: Math.floor(detail * rainParticleDensity(weather.rain) * (1 + HURRICANE_RAIN_BOOST * (weather.hurricane ?? 0))),
        snow: Math.floor(detail * weather.snow * (1.55 + blizzard * 1.16)),
        dust: Math.floor(detail * weather.dust * 1.30),
        hail: Math.floor(detail * (weather.hail ?? 0) * 1.65),
    };
}

/** Accumulate the blizzard's contribution to fall speed so changing gusts cannot jump the phase. */
export class SnowFallClock {
    time = 0;
    stormTime = 0;
    private last?: number;

    update(now: number, storm: number): void {
        const seconds = this.last === undefined ? 0 : Math.min(0.12, Math.max(0, (now - this.last) / 1000));
        this.last = now;
        this.time += seconds;
        this.stormTime += storm * seconds;
    }

    reset(): void {
        this.last = undefined;
        this.time = this.stormTime = 0;
    }
}

type GroundHeight = (x: number, z: number, plane: number) => number | undefined;
type MapChanges = Pick<MapManager<MapSquare>, "mapAddedListeners" | "mapRemovedListeners">;

/** Sparse world-anchored flake emitters. Each wider ring uses coarser spacing with a fixed budget. */
export class DistantSnowField {
    readonly roots = new Float32Array(MAX_DISTANT_SNOW_ROOTS * DISTANT_SNOW_STRIDE);
    count = 0;
    private key = "";
    private maps?: MapChanges;
    private templateChunks?: WeatherLocationHost["instanceTemplateChunks"];
    private readonly invalidate = () => { this.key = ""; };

    trackMaps(maps: MapChanges | undefined): void {
        if (this.maps === maps) return;
        this.maps?.mapAddedListeners.delete(this.invalidate);
        this.maps?.mapRemovedListeners.delete(this.invalidate);
        this.maps = maps;
        this.maps?.mapAddedListeners.add(this.invalidate);
        this.maps?.mapRemovedListeners.add(this.invalidate);
        this.reset();
    }

    update(x: number, z: number, plane: number, drawDistance: number, detail: Quality, mapRevision: string,
        sampleHeight: GroundHeight, regionalHost?: WeatherLocationHost): boolean {
        x = Math.floor(x / 4) * 4 + 2;
        z = Math.floor(z / 4) * 4 + 2;
        const radius = Math.max(0, Math.floor(drawDistance / 4) * 4);
        const instance = regionalHost?.instanceActive ? regionalHost : undefined;
        const key = `${x}:${z}:${plane}:${radius}:${detail}:${mapRevision}:${!!regionalHost}:${instance?.instanceRegionX}:${instance?.instanceRegionY}`;
        const templateChunks = instance?.instanceTemplateChunks;
        if (this.key === key && this.templateChunks === templateChunks) return false;
        this.key = key;
        this.templateChunks = templateChunks;
        this.count = 0;
        const columns = detail === "High" ? 18 : detail === "Low" ? 11 : 15;
        let inner = LOCAL_PRECIPITATION_RADIUS - 4;
        for (const limit of [52, 128, radius]) {
            const outer = Math.min(limit, radius);
            if (outer <= inner) continue;
            const step = Math.max(3, Math.ceil(outer * 2 / columns));
            for (let tz = Math.floor((z - outer) / step) * step; tz < z + outer; tz += step) {
                for (let tx = Math.floor((x - outer) / step) * step; tx < x + outer; tx += step) {
                    if (this.count >= MAX_DISTANT_SNOW_ROOTS) return true;
                    const hash = weatherHash(tx ^ step, tz);
                    const wx = tx + step * ((hash & 255) / 256);
                    const wz = tz + step * ((hash >>> 8 & 255) / 256);
                    const distance = Math.hypot(wx - x, wz - z);
                    if (distance < inner || distance >= outer) continue;
                    const y = sampleHeight(wx, wz, plane);
                    if (y === undefined || !Number.isFinite(y)) continue;
                    if (regionalHost && !allowsDistantSnow(regionalHost, wx, wz, plane)) continue;
                    this.roots.set([wx, y, wz, (hash >>> 16) / 65536], this.count++ * DISTANT_SNOW_STRIDE);
                }
            }
            inner = outer;
        }
        return true;
    }

    reset(): void {
        this.key = "";
        this.templateChunks = undefined;
        this.count = 0;
    }

    dispose(): void {
        this.trackMaps(undefined);
    }
}
