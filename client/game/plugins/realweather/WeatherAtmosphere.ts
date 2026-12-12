import { TILE_FLAG_UNDER_ROOF } from "../../scene/TileRenderFlags";
import { environmentViewPlane } from "../../../render/render/environment";
import type { HdEnvironment } from "../hd/HdEnvironment";
import { resolveHdSkyArea, type HdResolvedSkyArea, type HdSkyAreaHost, type HdSkyAreaOptions } from "../hd/HdSkyAreas";
import { climateAt, regionAllowsWeather, sourceWeatherPosition, type ClimateProfile, type WeatherLocationHost } from "./WeatherClimate";
import { weatherPresetEnabled, type WeatherKind, type WeatherOptions, type WeatherSeason } from "./WeatherConfig";
import {
    localHour, PREVIEW_HOURS, seasonAt, seasonalClimate, weatherHash, weatherRandom as random, WeatherForecast, wrapHour,
    type WeatherForecastEntry,
} from "./WeatherForecast";

export type { WeatherKind } from "./WeatherConfig";
export { climateAt, type ClimateProfile } from "./WeatherClimate";
export { weatherHash } from "./WeatherForecast";

export interface ShelterMap {
    getRenderBaseWorldX(): number;
    getRenderBaseWorldY(): number;
    getLocalTileSpan?(): number;
    getTileRenderFlag?(plane: number, x: number, z: number): number;
    getGroundMaterial?(plane: number, x: number, z: number): number;
    borderSize?: number;
    tileRenderFlags?: Uint8Array[][];
}

export interface WeatherAreaHost extends Partial<HdSkyAreaHost> {
    osrsClient?: NonNullable<HdSkyAreaHost["osrsClient"]> & {
        getCameraTargetPosition?(): { level: number } | undefined;
        clientPlugins?: { hdSettings?(): HdSkyAreaOptions | undefined };
    };
}

export interface AtmosphereHost extends WeatherAreaHost {
    playerPosUni: ArrayLike<number>;
    getPlayerRawPlane(): number;
    mapManager: { visibleMaps: readonly ShelterMap[] };
    osrsClient?: NonNullable<WeatherAreaHost["osrsClient"]> & { camera?: { cameraMatrix: ArrayLike<number> } };
}

export function isRoofedTile(map: ShelterMap, localX: number, localZ: number, plane: number, partialFloors = 0): boolean {
    const border = map.borderSize ?? 0;
    for (let level = plane; level < 4; level++) {
        const flag = map.getTileRenderFlag?.(level, localX, localZ)
            ?? map.tileRenderFlags?.[level]?.[localX + border]?.[localZ + border] ?? 0;
        if ((flag & TILE_FLAG_UNDER_ROOF) !== 0) return true;
        if (level > plane && (partialFloors & (1 << level)) === 0 &&
            (map.getGroundMaterial?.(level, localX, localZ) ?? 0) > 0) return true;
    }
    return false;
}

/** Loaded tile flags keep hidden roofs effective. Unknown tiles stay sheltered. */
export function isSheltered(host: AtmosphereHost, x: number, z: number, plane: number): boolean {
    for (const map of host.mapManager.visibleMaps) {
        const localX = Math.floor(x - map.getRenderBaseWorldX());
        const localZ = Math.floor(z - map.getRenderBaseWorldY());
        const span = map.getLocalTileSpan?.() ?? 64;
        if (localX >= 0 && localZ >= 0 && localX < span && localZ < span) {
            return isRoofedTile(map, localX, localZ, plane);
        }
    }
    return true;
}

const clamp = (value: number) => Math.max(0, Math.min(1, value));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const approach = (current: number, target: number, dt: number, seconds: number) =>
    mix(current, target, 1 - Math.exp(-dt / seconds));
const smoothstep = (low: number, high: number, value: number) => {
    const t = clamp((value - low) / (high - low));
    return t * t * (3 - 2 * t);
};
const approachHour = (hour: number, target: number, dt: number, seconds: number) =>
    wrapHour(hour + (((target - hour + 36) % 24) - 12) * (1 - Math.exp(-dt / seconds)));

export function resolveWeatherArea(host: WeatherAreaHost, x: number, z: number, plane: number): HdResolvedSkyArea {
    return resolveHdSkyArea(host, x, z, plane, host.osrsClient?.clientPlugins?.hdSettings?.());
}

export function isOutdoorEnvironment(environment: string, z: number,
    area?: Partial<Pick<HdResolvedSkyArea, "name" | "isOverworld" | "hasSky">>): boolean {
    const authored = area?.name ? area.isOverworld ?? area.hasSky : undefined;
    // Use the map row and environment name where there is no authored classification.
    return authored ?? (z < 65 * 64 &&
        !/DUNGEON|CAVE|CRYPT|TOMB|GAUNTLET|CATACOMB|INTERIOR|UNDERGROUND|UNDERWATER|TUNNEL/i.test(environment));
}

interface WeatherTarget {
    readonly rain: number;
    readonly snow: number;
    readonly cloud: number;
    readonly fog: number;
    readonly wind: number;
    readonly gust: number;
    readonly dust?: number;
    readonly hail?: number;
    readonly rainbow?: number;
    readonly aurora?: number;
    readonly hurricane?: number;
    readonly heatHaze?: number;
    readonly windTracers?: number;
    readonly dustDevils?: number;
    readonly freezingRain?: number;
    readonly diamondDust?: number;
    readonly pollen?: number;
    readonly feyLights?: number;
}

const CLEAR_WEATHER: WeatherTarget = { rain: 0, snow: 0, cloud: 0.10, fog: 0, wind: 2.1, gust: 1.1 };
const CONDITIONS: Record<WeatherKind, WeatherTarget> = {
    Clear: CLEAR_WEATHER,
    Overcast: { rain: 0, snow: 0, cloud: 0.65, fog: 0.04, wind: 4, gust: 2.2 },
    Windy: { rain: 0, snow: 0, cloud: 0.28, fog: 0.016, wind: 6.8, gust: 4.1, windTracers: 0.52 },
    Gale: { rain: 0, snow: 0, cloud: 0.61, fog: 0.10, wind: 11.2, gust: 7.6, windTracers: 1 },
    Heatwave: { rain: 0, snow: 0, cloud: 0.06, fog: 0.045, wind: 1.35, gust: 1.1, heatHaze: 1 },
    "Pollen drift": { rain: 0, snow: 0, cloud: 0.19, fog: 0.032, wind: 2.6, gust: 1.6, pollen: 0.83 },
    Drizzle: { rain: 0.22, snow: 0, cloud: 0.59, fog: 0.08, wind: 3.7, gust: 2 },
    "Sun shower": { rain: 0.22, snow: 0, cloud: 0.28, fog: 0.036, wind: 3.4, gust: 1.8, rainbow: 1 },
    Rain: { rain: 0.65, snow: 0, cloud: 0.78, fog: 0.16, wind: 6.2, gust: 4.8 },
    Storm: { rain: 0.92, snow: 0, cloud: 0.92, fog: 0.32, wind: 10.8, gust: 8.2 },
    Thunderstorm: { rain: 1, snow: 0, cloud: 0.98, fog: 0.47, wind: 12, gust: 9.2 },
    Hurricane: { rain: 1, snow: 0, cloud: 0.995, fog: 0.60, wind: 20, gust: 12, hurricane: 1, windTracers: 0.77 },
    Hail: { rain: 0.36, snow: 0, cloud: 0.83, fog: 0.20, wind: 8.4, gust: 6.4, hail: 0.80 },
    "Freezing rain": { rain: 0.47, snow: 0, cloud: 0.76, fog: 0.17, wind: 3.7, gust: 2.8, freezingRain: 1 },
    Fog: { rain: 0, snow: 0, cloud: 0.34, fog: 0.78, wind: 1.15, gust: 0.75 },
    "Extreme fog": { rain: 0, snow: 0, cloud: 0.62, fog: 1.6, wind: 0.8, gust: 0.6 },
    "Light snow": { rain: 0, snow: 0.28, cloud: 0.47, fog: 0.08, wind: 2.1, gust: 1.8 },
    Snow: { rain: 0, snow: 0.65, cloud: 0.58, fog: 0.14, wind: 2.8, gust: 4.2 },
    "Heavy snow": { rain: 0, snow: 0.90, cloud: 0.80, fog: 0.38, wind: 5.1, gust: 4.8 },
    Blizzard: { rain: 0, snow: 1, cloud: 0.94, fog: 0.86, wind: 10.5, gust: 8 },
    Thundersnow: { rain: 0, snow: 0.97, cloud: 0.96, fog: 0.59, wind: 8.6, gust: 7.5 },
    "Diamond dust": { rain: 0, snow: 0, cloud: 0.18, fog: 0.07, wind: 1.2, gust: 0.6, diamondDust: 0.94 },
    Sandstorm: { rain: 0, snow: 0, cloud: 0.31, fog: 0.11, wind: 13, gust: 9, dust: 1 },
    "Dust devils": { rain: 0, snow: 0, cloud: 0.14, fog: 0.048, wind: 7.6, gust: 6.0,
        dust: 0.15, dustDevils: 1, windTracers: 0.86, heatHaze: 0.28 },
    "Fey lights": { rain: 0, snow: 0, cloud: 0.22, fog: 0.042, wind: 1.3, gust: 0.8, feyLights: 1 },
    "Arcane aurora": { ...CLEAR_WEATHER, aurora: 1 },
};

export function weatherPreviewPrecipitation(kind: WeatherKind): Pick<WeatherTarget, "rain" | "snow" | "dust"> {
    return CONDITIONS[kind];
}

type Color = readonly [number, number, number];
const NEUTRAL: Color = [1, 1, 1];
const NOON = 12;
const WEATHER_TELEPORT_DISTANCE = 32;
const MAX_RAINBOW_SUN_HEIGHT = Math.sin(42 * Math.PI / 180);
// World X points east and world Z points north.
const COMPASS_HEADINGS: Record<Exclude<WeatherOptions["windDirection"], "Automatic">, number> = {
    East: 0, Northeast: 1, North: 2, Northwest: 3, West: 4, Southwest: 5, South: 6, Southeast: 7,
};

export interface AtmosphereFrame {
    readonly kind: WeatherKind;
    readonly environment: HdEnvironment;
    readonly surface: boolean;
    readonly outdoor: boolean;
    readonly rain: number;
    readonly snow: number;
    readonly cloud: number;
    readonly dust: number;
    readonly stormShade: number;
    readonly distanceFogWeight: number;
    readonly groundFogWeight: number;
    readonly groundFogCoverage: number;
    readonly wind: number;
    readonly windSpeed: number;
    readonly windDirection: readonly [number, number];
    readonly windOffset: readonly [number, number];
    readonly windTravel: number;
    readonly gust: number;
    readonly flash: number;
    readonly lightningGlow: number;
    readonly lightningAge: number;
    readonly lightningSeed: number;
    readonly lightningDirection: Color;
    readonly sunDirection: Color;
    readonly moonDirection: Color;
    readonly twilight: number;
    readonly moonPhase: number;
    readonly night: number;
    readonly brightness: number;
    readonly lightTint: Color;
    readonly hour: number;
    readonly season: WeatherSeason;
    readonly climate: ClimateProfile["name"];
    readonly temperature: number;
    readonly groundForecastEnd?: number;
    readonly forecast?: readonly WeatherForecastEntry[];
    readonly hail?: number;
    readonly rainbow?: number;
    readonly aurora?: number;
    readonly hurricane?: number;
    readonly heatHaze?: number;
    readonly windTracers?: number;
    readonly dustDevils?: number;
    readonly freezingRain?: number;
    readonly diamondDust?: number;
    readonly pollen?: number;
    readonly feyLights?: number;
}

class WeatherLightning {
    private clock = 0;
    private next = 0;
    private struckAt = -Infinity;
    private index = 0;
    private seed = 0;
    private angle = 0;

    update(enabled: boolean, elapsed: number, regionSeed: number, dramatic: boolean, camera?: ArrayLike<number>) {
        if (!enabled) {
            this.clock = 0;
            this.next = 0;
            this.struckAt = -Infinity;
            return { flash: 0, lightningAge: -1, lightningSeed: 0, lightningDirection: [0, -1, 0] as const };
        }
        if (this.next === 0) this.next = 2.5 + random(regionSeed ^ 0x5a17, 0) * 3.5;
        this.clock += elapsed;
        if (this.clock >= this.next) {
            this.struckAt = this.clock;
            this.seed = weatherHash(regionSeed ^ 0x5a17, this.index++) & 65535;
            const heading = camera ? Math.atan2(-camera[8], -camera[10]) : this.seed / 65536 * Math.PI * 2;
            this.angle = heading + (random(this.seed, 4) - 0.5) * 1.26;
            this.next = this.clock + (dramatic ? 15 : 30) * (0.67 + random(regionSeed, this.index) * 0.68);
        }
        const age = this.clock - this.struckAt;
        const active = age < 0.6;
        const pulse = (center: number, width: number) => Math.exp(-(((age - center) / width) ** 2));
        const flash = active ? (pulse(0.035, 0.018) * 0.27 + pulse(0.11, 0.045) + pulse(0.27, 0.06) * 0.23) * (dramatic ? 1 : 0.58) : 0;
        return {
            flash, lightningAge: active ? age : -1, lightningSeed: this.seed,
            lightningDirection: [Math.sin(this.angle) * 0.76, -Math.sqrt(1 - 0.76 ** 2), Math.cos(this.angle) * 0.76] as const,
        };
    }
}

/** Local weather state, shared by all scene renderers. */
export class WeatherAtmosphere {
    private readonly lightning = new WeatherLightning();
    private last?: number;
    private automaticHour?: number;
    private hour?: number;
    private readonly forecast = new WeatherForecast();
    private rain = 0;
    private snow = 0;
    private dust = 0;
    private hail = 0;
    private rainbow = 0;
    private aurora = 0;
    private hurricane = 0;
    private heatHaze = 0;
    private windTracers = 0;
    private dustDevils = 0;
    private freezingRain = 0;
    private diamondDust = 0;
    private pollen = 0;
    private feyLights = 0;
    private wetness = 0;
    private cloud = 0;
    private distanceFog = 0;
    private groundMist = 0;
    private groundFogCoverage = 1;
    private windTime = 0;
    private windAngle?: number;
    private windSpeed = CONDITIONS.Clear.wind;
    private gust = 0.25;
    private windX = 0;
    private windZ = 0;
    private windTravel = 0;
    private lastPreview?: WeatherOptions["previewWeather"];
    private lastKind?: WeatherKind;
    private boundaryTransitionUntil = -Infinity;
    private lastX = NaN;
    private lastZ = NaN;
    private lastInstance?: WeatherLocationHost["instanceTemplateChunks"];

    update(
        host: AtmosphereHost, base: HdEnvironment, options: WeatherOptions,
        now = performance.now(), wallTime = Date.now(),
    ): AtmosphereFrame {
        const previous = this.last;
        const elapsed = previous === undefined ? 0 : Math.min(86400, Math.max(0, (now - previous) / 1000));
        this.last = now;
        const dt = Math.min(elapsed, 0.25);
        const x = host.playerPosUni[0], z = host.playerPosUni[1];
        const plane = host.getPlayerRawPlane();
        const [sourceX, sourceZ] = sourceWeatherPosition(host, x, z, plane);
        const instance = host.instanceActive ? host.instanceTemplateChunks : undefined;
        const teleported = previous !== undefined && (instance !== this.lastInstance ||
            Math.max(Math.abs(x - this.lastX), Math.abs(z - this.lastZ)) >= WEATHER_TELEPORT_DISTANCE);
        this.lastX = x;
        this.lastZ = z;
        this.lastInstance = instance;
        const area = resolveWeatherArea(host, x, z, environmentViewPlane(host));
        const surface = isOutdoorEnvironment(base.name, sourceZ, area);
        const outdoor = surface && !isSheltered(host, x, z, plane);
        const date = new Date(wallTime);
        const season = seasonAt(options.season, date);
        const baseClimate = climateAt(base.name, sourceX, sourceZ);
        const climate = seasonalClimate(baseClimate, season);
        const seed = weatherHash(Math.floor(sourceX / 512), Math.floor(sourceZ / 512));
        const hour = this.updateClock(date, elapsed, options);
        const forecast = this.forecast.update(seed, baseClimate, options, now, wallTime, this.automaticHour ?? hour);

        const weatherEnabled = options.weather && surface;
        const requested = options.previewWeather;
        const regional = options.regionalLogic;
        const preview = weatherPresetEnabled(requested, options) &&
            (requested === "Automatic" || !regional || regionAllowsWeather(climate.name, requested)) ? requested : "Automatic";
        const automatic = preview === "Automatic";
        const kind: WeatherKind = weatherEnabled ? (automatic ? forecast.kind : preview) : "Clear";
        const target = CONDITIONS[kind];
        const previewChanged = preview !== this.lastPreview;
        const disabledFront = this.lastKind !== undefined && !weatherPresetEnabled(this.lastKind, options);
        const incompatibleFront = regional && this.lastKind !== undefined && !regionAllowsWeather(climate.name, this.lastKind);
        if (teleported) this.boundaryTransitionUntil = -Infinity;
        else if (incompatibleFront) this.boundaryTransitionUntil = now + 2_500;
        this.lastPreview = preview;
        this.lastKind = kind;
        const transition = automatic ? options.weatherTransitionSeconds : 0.95;
        // Previews respond immediately. Walking out of a restricted front clears its particles
        // at the boundary and lets the remaining cloud and fog recede over a shorter transition.
        const transitionDt = previewChanged && !automatic ? Math.max(0.32, dt) : dt;
        const blendTime = now < this.boundaryTransitionUntil ? 0.70 : transition;
        const blend = teleported || disabledFront ? 1 : 1 - Math.exp(-transitionDt / blendTime);
        this.rain = mix(this.rain, target.rain, blend);
        this.snow = !regional || regionAllowsWeather(climate.name, "Snow") ? mix(this.snow, target.snow, blend) : 0;
        this.dust = !regional || regionAllowsWeather(climate.name, "Sandstorm") ? mix(this.dust, target.dust ?? 0, blend) : 0;
        this.hail = options.hailstorms && (!regional || regionAllowsWeather(climate.name, "Hail"))
            ? mix(this.hail, target.hail ?? 0, blend) : 0;
        this.rainbow = options.rainbows && options.sunShowers ? mix(this.rainbow, target.rainbow ?? 0, blend) : 0;
        this.aurora = options.auroraLights && options.fantasyWeather && (!regional || regionAllowsWeather(climate.name, "Arcane aurora"))
            ? mix(this.aurora, target.aurora ?? 0, blend) : 0;
        this.hurricane = options.extremeWeather && (!regional || regionAllowsWeather(climate.name, "Hurricane"))
            ? mix(this.hurricane, target.hurricane ?? 0, blend) : 0;
        this.heatHaze = !regional || regionAllowsWeather(climate.name, "Heatwave")
            ? mix(this.heatHaze, target.heatHaze ?? 0, blend) : 0;
        this.windTracers = mix(this.windTracers, target.windTracers ?? 0, blend);
        this.dustDevils = !regional || regionAllowsWeather(climate.name, "Dust devils")
            ? mix(this.dustDevils, target.dustDevils ?? 0, blend) : 0;
        this.freezingRain = !regional || regionAllowsWeather(climate.name, "Freezing rain")
            ? mix(this.freezingRain, target.freezingRain ?? 0, blend) : 0;
        this.diamondDust = !regional || regionAllowsWeather(climate.name, "Diamond dust")
            ? mix(this.diamondDust, target.diamondDust ?? 0, blend) : 0;
        this.pollen = !regional || regionAllowsWeather(climate.name, "Pollen drift") ? mix(this.pollen, target.pollen ?? 0, blend) : 0;
        this.feyLights = options.fantasyWeather && (!regional || regionAllowsWeather(climate.name, "Fey lights"))
            ? mix(this.feyLights, target.feyLights ?? 0, blend) : 0;
        this.cloud = mix(this.cloud, target.cloud, blend);
        this.wetness = teleported ? target.rain : approach(this.wetness, this.rain, dt, this.rain > this.wetness ? 7 : 68);
        if (teleported) {
            this.windAngle = undefined;
            this.windSpeed = target.wind;
            this.gust = 0.25;
            this.windX = this.windZ = this.windTravel = 0;
        }

        const humidity = clamp(climate.humidity + this.rain * 0.22 + this.wetness * 0.16);
        this.distanceFog = mix(this.distanceFog, target.fog, blend);
        // Terrain masks keep the mist out of covered cells.
        const morning = smoothstep(3.9, 5.2, hour) * (1 - smoothstep(6.75, 8.5, hour));
        const moisture = smoothstep(0.32, 0.78, humidity);
        const nocturnal = (smoothstep(20, 23, hour) + 1 - smoothstep(2.5, 5, hour)) * 0.51;
        const afterRain = smoothstep(0.12, 0.53, this.wetness) * 0.76;
        const precipitation = Math.max(this.rain + this.snow + this.dust, target.rain + target.snow + (target.dust ?? 0));
        const stableAir = (1 - smoothstep(3.5, 7, target.wind)) * (1 - smoothstep(0.04, 0.24, precipitation));
        const mistTarget = weatherEnabled
            ? Math.max(morning, nocturnal, afterRain) * moisture * climate.fogAffinity * stableAir * 1.8 : 0;
        this.groundMist = previous === undefined || teleported ? mistTarget : approach(this.groundMist, mistTarget, dt, 1.8);
        const foggy = kind === "Fog" || kind === "Extreme fog";
        const coverage = foggy ? 1 : mix(0.70, 0.50, kind === "Clear" ? morning : 0);
        this.groundFogCoverage = previous === undefined || teleported ? coverage : approach(this.groundFogCoverage, coverage, dt, 1.8);

        const snowLightning = kind === "Thundersnow";
        const storm = kind === "Storm" || kind === "Thunderstorm" || kind === "Hurricane" || snowLightning;
        const strikePrecipitation = snowLightning ? this.snow : this.rain;
        const lightning = this.lightning.update(
            weatherEnabled && storm && strikePrecipitation > 0.3 && !options.reducedEffects && !teleported,
            dt, seed, kind !== "Storm", host.osrsClient?.camera?.cameraMatrix,
        );
        const flash = options.lightning ? lightning.flash : 0;
        const orbit = (hour - 6) / 24 * Math.PI * 2;
        const sunHeight = Math.sin(orbit);
        const sunDirection = celestialDirection(orbit, 0.30);
        const moonOrbit = orbit + Math.PI - 0.43;
        const moonHeight = -Math.sin(moonOrbit) * 0.25;
        const moonAzimuth = -0.18 - Math.cos(moonOrbit) * 0.43;
        const moonHorizon = Math.sqrt(1 - moonHeight * moonHeight);
        const moonDirection: Color = [Math.sin(moonAzimuth) * moonHorizon, moonHeight, Math.cos(moonAzimuth) * moonHorizon];
        const moonPhase = 0.42 + 0.24 * Math.sin(wallTime / (29.53 * 86400000) * Math.PI * 2);
        const daylight = smoothstep(-0.28, 0.45, sunHeight);
        const night = 1 - daylight;
        const lit = surface && options.lighting;
        const cloud = weatherEnabled ? this.cloud : 0;
        const stormShade = weatherEnabled ? smoothstep(0.33, 1, this.rain) * smoothstep(0.55, 0.96, cloud) : 0;
        const cloudShade = smoothstep(0.15, 0.98, cloud) * mix(0.13, 0.24, lit ? daylight : 1);
        const brightness = (lit ? mix(options.nightBrightness, 1, daylight) : 1)
            * (1 - cloudShade) * (1 - stormShade * 0.38) * (1 - (weatherEnabled ? this.dust : 0) * 0.16);
        const twilight = (1 - smoothstep(0.02, 0.44, Math.abs(sunHeight))) * smoothstep(-0.24, 0.12, sunHeight);
        const heatTint = weatherEnabled ? this.heatHaze * daylight * 0.045 : 0;
        const lightTint: Color = lit
            ? [1 - night * 0.22 + twilight * 0.08 + heatTint,
                1 - night * 0.09 - twilight * 0.03, 1 - twilight * 0.14 - heatTint]
            : NEUTRAL;
        const environment = this.shadeEnvironment(base, brightness, lightTint, lit ? cloud : 0, flash);
        const visible = weatherEnabled ? (options.reducedEffects ? 0.45 : 1) : 0;
        const sunAltitude = -sunDirection[1];
        // A primary bow can only clear the horizon when the sun is lower than its radius.
        const lowSun = smoothstep(0.02, 0.1, sunAltitude) * (1 - smoothstep(0.50, MAX_RAINBOW_SUN_HEIGHT, sunAltitude));
        const clearSky = 1 - smoothstep(0.32, 0.72, cloud);
        const rainbow = this.rainbow * lowSun * clearSky * smoothstep(0.012, 0.14, this.rain) * visible;
        const aurora = this.aurora * smoothstep(-0.14, 0.46, -sunHeight) * clearSky * visible;

        const airTemperature = (climate.name === "desert" ? 28 : climate.name === "tropical" ? 25 : climate.name === "cold" ? -8
            : season === "Winter" ? -3 : season === "Summer" ? 20 : 11) + daylight * 5 - this.cloud * 3;
        const freezing = target.snow > 0 || kind === "Freezing rain" || kind === "Diamond dust";
        const temperature = freezing ? Math.min(-1, airTemperature) : airTemperature + this.heatHaze * 13;
        const moteVisibility = options.ambientMotes ? visible : 0;

        return {
            kind, environment, surface, outdoor,
            rain: this.rain * visible, snow: this.snow * visible, dust: this.dust * visible, stormShade, cloud,
            distanceFogWeight: options.fog ? this.distanceFog * visible : 0,
            groundFogWeight: options.interactiveFog ? this.groundMist * visible : 0,
            groundFogCoverage: this.groundFogCoverage,
            ...this.updateWind(target, seed, elapsed, dt, options.windDirection),
            ...lightning,
            flash, lightningGlow: lightning.flash,
            sunDirection, moonDirection, twilight, moonPhase, night, brightness, lightTint, hour, season, climate: climate.name, temperature,
            hail: this.hail * visible, rainbow, aurora,
            hurricane: this.hurricane * visible,
            heatHaze: this.heatHaze * mix(0.12, 1, daylight) * visible,
            windTracers: options.windTracers ? this.windTracers * visible : 0,
            dustDevils: this.dustDevils * visible,
            freezingRain: this.freezingRain * visible,
            diamondDust: this.diamondDust * moteVisibility,
            pollen: this.pollen * daylight * moteVisibility,
            feyLights: this.feyLights * smoothstep(0.33, 0.79, night) * moteVisibility,
            groundForecastEnd: weatherEnabled && automatic ? forecast.nextAt : undefined,
            forecast: weatherEnabled && automatic && options.showForecast ? this.forecast.upcoming(now) : undefined,
        };
    }

    private updateClock(date: Date, elapsed: number, options: WeatherOptions): number {
        const local = localHour(date);
        const automatic = this.automaticHour ?? local;
        this.automaticHour = options.timeMode === "Day/night cycle"
            ? wrapHour(automatic + elapsed * 24 / (options.dayNightCycleMinutes * 60))
            : approachHour(automatic, local, elapsed, 8);
        const target = options.previewTime === "Automatic" ? this.automaticHour : PREVIEW_HOURS[options.previewTime] ?? NOON;
        this.hour = this.hour === undefined ? target : approachHour(this.hour, target, elapsed, options.previewTime === "Automatic" ? 2.5 : 0.72);
        return this.hour;
    }

    private updateWind(target: WeatherTarget, seed: number, elapsed: number, dt: number,
        directionSetting: WeatherOptions["windDirection"],
    ) {
        this.windTime += elapsed;
        const phase = random(seed ^ 0x4f31, 0x39a7) * Math.PI * 2;
        const prevailing = random(seed ^ 0x2dc9, 0x19b5) * Math.PI * 2;
        const heading = directionSetting === "Automatic"
            ? prevailing + Math.sin(this.windTime / 95 + phase) * 0.22
            : COMPASS_HEADINGS[directionSetting] * Math.PI / 4;
        const delta = heading - (this.windAngle ?? heading);
        const response = directionSetting === "Automatic" ? 20 : 0.75;
        this.windAngle = (this.windAngle ?? heading) + Math.atan2(Math.sin(delta), Math.cos(delta)) * (1 - Math.exp(-dt / response));
        const envelope = Math.sin(this.windTime * 0.19 + phase) * 0.65 +
            Math.sin(this.windTime * 0.071 + phase * 1.9) * 0.35;
        this.gust = approach(this.gust, smoothstep(-0.25, 0.85, envelope), dt, 2);
        this.windSpeed = approach(this.windSpeed, target.wind + target.gust * this.gust, dt, 6);
        const direction = [Math.cos(this.windAngle), Math.sin(this.windAngle)] as const;
        const travel = this.windSpeed * Math.min(elapsed, 2);
        this.windX += direction[0] * travel;
        this.windZ += direction[1] * travel;
        this.windTravel += travel;
        return {
            wind: Math.min(1.5, this.windSpeed / 12), windSpeed: this.windSpeed,
            windDirection: direction, windOffset: [this.windX, this.windZ] as const, windTravel: this.windTravel, gust: this.gust,
        };
    }

    private shadeEnvironment(base: HdEnvironment, brightness: number, tint: Color, cloud: number, flash: number): HdEnvironment {
        if (brightness === 1 && tint === NEUTRAL && flash === 0) return base;
        return {
            ...base,
            ambient: base.ambient * brightness + flash * 0.4,
            ambientColor: base.ambientColor.map((value, channel) => value * tint[channel]),
            lightStrength: base.lightStrength * brightness * (1 - cloud * 0.32),
            directionalColor: base.directionalColor.map((value, channel) => value * tint[channel]),
            fogColor: base.fogColor.map((value, channel) => Math.min(1, value * Math.sqrt(brightness) * tint[channel] + flash * 0.12)),
        };
    }
}

function celestialDirection(orbit: number, declination: number): Color {
    const span = Math.sqrt(1 - declination * declination);
    return [-Math.cos(orbit) * span, -Math.sin(orbit) * span, declination];
}

export function weatherFogDensity(frame: AtmosphereFrame, options: WeatherOptions): number {
    if (!frame.surface) return 0;
    const distance = frame.kind === "Extreme fog" ? 0.034 : 0.030;
    const fog = options.fog ? frame.distanceFogWeight * distance * options.fogAmount : 0;
    return (fog + frame.dust * 0.036) * (frame.outdoor ? 1 : 0.46);
}
