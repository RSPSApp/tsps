import { resolveHeightSamplePlaneForLocal } from "../../scene/PlaneResolver";
import type { TileFlagMapSquare } from "../../scene/TileRenderFlags";
import { isRoofedTile, weatherHash, type AtmosphereFrame, type ShelterMap } from "./WeatherAtmosphere";
import { regionAllowsWeather, type WeatherLocationHost } from "./WeatherClimate";
import type { WeatherOptions } from "./WeatherConfig";
import { particleClimateAt } from "./WeatherParticleField";

const MOTE_KINDS = ["Pollen drift", "Diamond dust", "Fey lights"] as const;
type MoteKind = typeof MOTE_KINDS[number];
const CELL_SIZE = 3;
const CELL_RADIUS = 7;
const FIELD_RADIUS = 21;
const TAU = Math.PI * 2;
const MIN_INTENSITY = 0.015;
export const MAX_AMBIENT_MOTES = MOTE_KINDS.length * (CELL_RADIUS * 2 + 1) ** 2;
export const AMBIENT_MOTE_STRIDE = 4;
export const AMBIENT_MOTE_SEED_STEPS = 256;
export const AMBIENT_MOTE_SHAPE = -20;
export const AMBIENT_MOTE_DRAW_VERTEX = 48;

type AmbientMoteMap = TileFlagMapSquare & ShelterMap;

interface AmbientMoteHost extends WeatherLocationHost {
    readonly mapManager: { getMapForWorldTile(x: number, z: number): AmbientMoteMap | undefined };
    readonly stats: { readonly frameCount: number };
    sampleHeightAtExactPlane(x: number, z: number, plane: number): number;
}

function fade(value: number): number {
    const t = Math.max(0, Math.min(1, value));
    return t * t * (3 - 2 * t);
}

export function ambientMotesActive(weather: AtmosphereFrame, options: WeatherOptions): boolean {
    return options.ambientMotes !== false &&
        Math.max(weather.pollen ?? 0, weather.diamondDust ?? 0, weather.feyLights ?? 0) >= MIN_INTENSITY;
}

function openMotePlane(host: AmbientMoteHost, x: number, z: number, plane: number,
    kind: MoteKind, regional: boolean): number | undefined {
    const tileX = Math.floor(x);
    const tileZ = Math.floor(z);
    const map = host.mapManager.getMapForWorldTile(tileX, tileZ);
    if (!map?.canRender(host.stats.frameCount)) return;
    if (regional && !regionAllowsWeather(particleClimateAt(host, tileX, tileZ, plane), kind)) return;
    const localX = Math.floor(x - map.getRenderBaseWorldX());
    const localZ = Math.floor(z - map.getRenderBaseWorldY());
    const heightPlane = resolveHeightSamplePlaneForLocal(map, plane, localX, localZ);
    if (!isRoofedTile(map, localX, localZ, heightPlane)) return heightPlane;
}

/** World-anchored seed points give both renderers the same motion and shelter tests. */
export class WeatherAmbientMotes {
    readonly motes = new Float32Array(MAX_AMBIENT_MOTES * AMBIENT_MOTE_STRIDE);
    readonly counts = new Uint16Array(MOTE_KINDS.length);
    count = 0;
    private time = 0;
    private last?: number;

    update(host: AmbientMoteHost, playerX: number, playerZ: number, plane: number,
        weather: AtmosphereFrame, options: WeatherOptions, now: number): void {
        this.count = 0;
        this.counts.fill(0);
        if (!ambientMotesActive(weather, options)) return;
        const elapsed = this.last === undefined ? 0 : Math.min(0.12, Math.max(0, (now - this.last) / 1000));
        this.last = now;
        this.time += elapsed;
        const cellX = Math.floor(playerX / CELL_SIZE);
        const cellZ = Math.floor(playerZ / CELL_SIZE);
        const [windX, windZ] = weather.windDirection;
        const wind = Math.min(1.5, weather.wind);
        const detail = (options.quality === "Low" ? 0.48 : options.quality === "High" ? 1 : 0.74) *
            (options.reducedEffects ? 0.46 : 1);
        const regional = options.regionalLogic !== false;

        for (let kind = 0; kind < MOTE_KINDS.length; kind++) {
            const intensity = (kind === 0 ? weather.pollen : kind === 1 ? weather.diamondDust : weather.feyLights) ?? 0;
            if (intensity < MIN_INTENSITY) continue;
            const preset = MOTE_KINDS[kind];
            const pollen = kind === 0;
            const crystal = kind === 1;
            const density = detail * (pollen ? 0.74 : crystal ? 0.87 : 0.48);
            const begin = this.count;
            for (let row = cellZ - CELL_RADIUS; row <= cellZ + CELL_RADIUS; row++) {
                for (let column = cellX - CELL_RADIUS; column <= cellX + CELL_RADIUS; column++) {
                    const hash = weatherHash(column * 31 + kind * 379, row);
                    if ((hash >>> 24) / AMBIENT_MOTE_SEED_STEPS > density) continue;
                    const variant = hash >>> 16 & 255;
                    const seed = variant / AMBIENT_MOTE_SEED_STEPS;
                    const originX = (column + ((hash & 255) + 0.5) / 256) * CELL_SIZE;
                    const originZ = (row + ((hash >>> 8 & 255) + 0.5) / 256) * CELL_SIZE;
                    const cycle = this.time * (pollen ? 0.10 + seed * 0.05 : crystal ? 0.18 + seed * 0.09 : 0.07 + seed * 0.035) + seed;
                    const age = cycle - Math.floor(cycle);
                    const angle = TAU * (age + seed);
                    const eddy = Math.sin(angle * 2 + seed * 13.8);
                    const curl = pollen ? 0.48 : crystal ? 0.16 : 0.52;
                    const drift = (age - 0.5) * (pollen ? 1.0 + wind * 1.60 : crystal ? 0.4 + wind * 0.56 : 0.52 + wind * 0.24);
                    const x = originX + windX * drift + Math.cos(angle) * curl - windZ * eddy * curl * 0.50;
                    const z = originZ + windZ * drift + Math.sin(angle) * curl + windX * eddy * curl * 0.50;
                    const edge = fade((FIELD_RADIUS - Math.hypot(x - playerX, z - playerZ)) / 6);
                    const lifetime = Math.min(fade(age * 7), fade((1 - age) * 7));
                    if (edge * lifetime < 0.02) continue;
                    const groundPlane = openMotePlane(host, x, z, plane, preset, regional);
                    if (groundPlane === undefined) continue;
                    if ((Math.floor(x) !== Math.floor(originX) || Math.floor(z) !== Math.floor(originZ)) &&
                        openMotePlane(host, originX, originZ, plane, preset, regional) === undefined) continue;
                    const ground = host.sampleHeightAtExactPlane(x, z, groundPlane);
                    if (!Number.isFinite(ground)) continue;
                    const height = pollen ? 0.4 + seed * 1.65 + eddy * 0.19
                        : crystal ? 0.12 + (1 - age) * (0.65 + seed * 0.45)
                        : 0.23 + seed * 1.37 + Math.sin(angle * 2 - seed) * 0.21;
                    const shine = Math.max(0, Math.sin(this.time * (pollen ? 1.8 : crystal ? 4.1 : 2.25) + seed * 47.72));
                    const brightness = pollen ? 0.31 + shine * 0.16 : crystal ? 0.19 + shine ** 7 * 0.55 : 0.19 + shine ** 2 * 0.46;
                    const at = this.count++ * AMBIENT_MOTE_STRIDE;
                    this.motes[at] = x;
                    this.motes[at + 1] = ground - height;
                    this.motes[at + 2] = z;
                    this.motes[at + 3] = variant + intensity * edge * lifetime * brightness;
                }
            }
            this.counts[kind] = this.count - begin;
        }
    }
}
