import { regionAllowsWeather, TEMPERATE_CLIMATE, type ClimateProfile } from "./WeatherClimate";
import { weatherPresetEnabled, type WeatherKind, type WeatherOptions, type WeatherSeason } from "./WeatherConfig";

type ForecastKind = Exclude<WeatherKind, "Extreme fog">;

export interface WeatherForecastEntry {
    readonly kind: WeatherKind;
    readonly minutesUntil: number;
}

interface ForecastChange {
    readonly kind: ForecastKind;
    readonly at: number;
}

interface RegionalForecast {
    kind: ForecastKind;
    step: number;
    nextAt: number;
    interval: number;
    updatedAt: number;
    settings: string;
    slots: ForecastKind[];
    upcoming: ForecastChange[];
}

const MINUTE_MS = 60_000;
const MAX_REGIONS = 24;
const MAX_CATCH_UP_STEPS = 64;
const MAX_LOOKAHEAD_STEPS = 24;
const MAX_UPCOMING_CHANGES = 3;
const COUNTDOWN_REFRESH_MS = 500;

export const PREVIEW_HOURS = { "Pre-dawn": 5.25, Dawn: 6.5, Day: 12, Dusk: 18.5, Night: 0 };

export function weatherHash(x: number, z: number): number {
    let hash = Math.imul(x | 0, 374761393) ^ Math.imul(z | 0, 668265263);
    hash = Math.imul(hash ^ hash >>> 13, 1274126177);
    return (hash ^ hash >>> 16) >>> 0;
}

export const weatherRandom = (x: number, z: number) => weatherHash(x, z) / 0x100000000;
export const wrapHour = (hour: number) => (hour % 24 + 24) % 24;

export function localHour(date: Date): number {
    return date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600 + date.getMilliseconds() / 3600000;
}

export function seasonAt(requested: WeatherOptions["season"], date: Date): WeatherSeason {
    if (requested !== "Automatic") return requested;
    const month = date.getMonth();
    if (month < 2 || month === 11) return "Winter";
    if (month < 5) return "Spring";
    return month < 8 ? "Summer" : "Autumn";
}

export function seasonalClimate(base: ClimateProfile, season: WeatherSeason): ClimateProfile {
    if (base.name === "desert") return base;
    return {
        ...base,
        cold: base.cold || (season === "Winter" && (base.name === "temperate" || base.name === "coastal")),
        humidity: Math.min(1, base.humidity + (season === "Summer" ? -0.06 : season === "Autumn" ? 0.06 : 0.025)),
        wetChance: Math.min(0.85, base.wetChance * (season === "Summer" ? 0.75 : season === "Autumn" ? 1.15 : 1)),
    };
}

function fogChance(climate: ClimateProfile): number {
    const humidity = Math.max(0, Math.min(1, (climate.humidity - 0.3) / (0.8 - 0.3)));
    return climate.fogAffinity * humidity * humidity * (3 - 2 * humidity) * 0.23;
}

function eligible(kind: ForecastKind, climate: ClimateProfile, options: WeatherOptions): boolean {
    return weatherPresetEnabled(kind, options) && (!options.regionalLogic || regionAllowsWeather(climate.name, kind));
}

function canHaveSunShower(climate: ClimateProfile, options: WeatherOptions, hour: number): boolean {
    return (!options.regionalLogic || !climate.cold) && eligible("Sun shower", climate, options) &&
        ((hour >= 6.4 && hour < 8.6) || (hour > 15.4 && hour <= 17.6));
}

function canHaveAurora(climate: ClimateProfile, options: WeatherOptions, hour: number): boolean {
    return (!options.regionalLogic || climate.cold) && eligible("Arcane aurora", climate, options) &&
        (hour > 17.5 || hour < 5.8);
}

function canHaveHeatwave(climate: ClimateProfile, options: WeatherOptions, season: WeatherSeason, hour: number): boolean {
    return eligible("Heatwave", climate, options) && hour > 9 && hour < 17.5 &&
        (!options.regionalLogic || climate.name === "desert" || climate.name === "tropical" || season === "Summer");
}

function canHavePollen(climate: ClimateProfile, options: WeatherOptions, season: WeatherSeason, hour: number): boolean {
    return eligible("Pollen drift", climate, options) && hour >= 7 && hour < 18 &&
        (!options.regionalLogic || climate.name === "tropical" || season === "Spring");
}

function canHaveFeyLights(climate: ClimateProfile, options: WeatherOptions, hour: number): boolean {
    return eligible("Fey lights", climate, options) && (hour >= 19.5 || hour < 4.5);
}

function randomWeather(
    climate: ClimateProfile, options: WeatherOptions, chance: number, hour: number, season: WeatherSeason,
): ForecastKind {
    const regional = options.regionalLogic;
    const desert = regional && climate.name === "desert";
    const pool: ForecastKind[] = ["Clear", "Overcast", "Windy"];
    if (options.extremeWeather) pool.push("Gale");
    if (eligible("Sandstorm", climate, options)) pool.push("Sandstorm", "Dust devils");
    if (canHaveHeatwave(climate, options, season, hour)) pool.push("Heatwave");
    if (canHavePollen(climate, options, season, hour)) pool.push("Pollen drift");
    if (!desert) {
        pool.push("Fog");
        if (!regional || climate.cold) {
            pool.push("Light snow", "Snow", "Heavy snow", "Diamond dust", "Freezing rain");
            if (options.extremeWeather) pool.push("Blizzard", "Thundersnow");
        }
        if (!regional || !climate.cold) {
            pool.push("Drizzle", "Rain", "Storm", "Thunderstorm");
            if (eligible("Hail", climate, options)) pool.push("Hail");
            if (eligible("Hurricane", climate, options)) pool.push("Hurricane");
            if (canHaveSunShower(climate, options, hour)) pool.push("Sun shower");
        }
        if (canHaveAurora(climate, options, hour)) pool.push("Arcane aurora");
        if (canHaveFeyLights(climate, options, hour)) pool.push("Fey lights");
    }
    return pool[Math.floor(chance * pool.length)];
}

function forClimate(weather: ForecastKind, climate: ClimateProfile, options: WeatherOptions): ForecastKind {
    if (!eligible(weather, climate, options)) {
        switch (weather) {
            case "Blizzard":
            case "Thundersnow":
                weather = options.regionalLogic && !regionAllowsWeather(climate.name, weather) ? "Overcast" : "Heavy snow";
                break;
            case "Hurricane": weather = "Thunderstorm"; break;
            case "Gale": weather = "Windy"; break;
            case "Hail": weather = "Rain"; break;
            case "Sun shower":
            case "Freezing rain": weather = "Drizzle"; break;
            case "Light snow":
            case "Snow":
            case "Heavy snow": weather = "Overcast"; break;
            default: weather = "Clear"; break;
        }
    }
    if (!options.regionalLogic) return weather;
    if (climate.name === "desert") {
        switch (weather) {
            case "Clear":
            case "Windy":
            case "Gale":
            case "Sandstorm":
            case "Dust devils":
            case "Heatwave": return weather;
            default: return "Overcast";
        }
    }
    if ((weather === "Arcane aurora" || weather === "Diamond dust") && !climate.cold) return "Clear";
    if (weather === "Freezing rain" && !climate.cold) return "Drizzle";
    if (weather === "Hail" && climate.cold) weather = "Rain";
    if (weather === "Sun shower" && climate.cold) weather = "Drizzle";
    if (climate.cold) {
        const firstSnow = options.weatherVolatility === "Progressive" ? "Overcast" : undefined;
        if (weather === "Drizzle") return firstSnow ?? "Light snow";
        if (weather === "Rain") return firstSnow ?? "Snow";
        if (weather === "Storm") return firstSnow ?? "Heavy snow";
        if (weather === "Thunderstorm") return firstSnow ?? (options.extremeWeather ? "Blizzard" : "Heavy snow");
    } else if (weather === "Light snow" || weather === "Snow" || weather === "Heavy snow" || weather === "Blizzard" || weather === "Thundersnow") {
        return "Overcast";
    }
    return weather;
}

function nextStructuredWeather(
    previous: ForecastKind, climate: ClimateProfile, options: WeatherOptions,
    chance: number, special: number, hour: number, season: WeatherSeason,
): ForecastKind {
    const progressive = options.weatherVolatility === "Progressive";
    const { wetChance, stormChance, cold } = climate;
    const desert = options.regionalLogic && climate.name === "desert";
    if (previous === "Clear") {
        if (special < 0.12 && canHaveHeatwave(climate, options, season, hour)) return "Heatwave";
        if (special > 0.91) return "Windy";
    }
    if (previous === "Windy") {
        if (chance < 0.23 && eligible("Dust devils", climate, options)) return "Dust devils";
        if (chance < 0.34 && options.extremeWeather) return "Gale";
        return chance < 0.63 ? "Windy" : "Clear";
    }
    if (previous === "Gale") return chance < 0.42 ? "Gale" : "Windy";
    if (previous === "Dust devils") return chance < 0.24 ? "Dust devils" : "Windy";
    if (previous === "Heatwave") return chance < 0.44 && canHaveHeatwave(climate, options, season, hour) ? "Heatwave" : "Clear";
    if (previous === "Sandstorm") return chance < 0.32 ? "Sandstorm" : "Overcast";
    if (previous === "Overcast" && eligible("Sandstorm", climate, options) && chance < (desert ? 0.18 : 0.064)) return "Sandstorm";
    if (desert) return chance > 0.82 ? "Overcast" : "Clear";

    if (previous === "Clear") {
        if (special < 0.16 && canHaveFeyLights(climate, options, hour)) return "Fey lights";
        if (special < 0.24 && canHaveAurora(climate, options, hour)) return "Arcane aurora";
        if (special >= 0.24 && special < 0.31 && cold && eligible("Diamond dust", climate, options)) return "Diamond dust";
        if (special >= 0.32 && special < 0.46 && canHavePollen(climate, options, season, hour)) return "Pollen drift";
    }
    if ((previous === "Overcast" || previous === "Drizzle" || (!progressive && previous === "Clear")) &&
        special < 0.20 && canHaveSunShower(climate, options, hour)) {
        return "Sun shower";
    }
    if (!cold && eligible("Hail", climate, options) &&
        (previous === "Rain" || previous === "Storm" || (!progressive && previous === "Thunderstorm")) &&
        special < (previous === "Rain" ? 0.08 : 0.27)) {
        return "Hail";
    }
    if ((previous === "Thunderstorm" || (!progressive && previous === "Storm")) &&
        special > 0.84 && eligible("Hurricane", climate, options)) return "Hurricane";
    if ((previous === "Light snow" || previous === "Snow" || (!options.regionalLogic && previous === "Drizzle")) &&
        special > 0.86 && eligible("Freezing rain", climate, options)) return "Freezing rain";
    if ((previous === "Heavy snow" || previous === "Blizzard") && chance < stormChance && special < 0.35 &&
        eligible("Thundersnow", climate, options)) return "Thundersnow";

    switch (previous) {
        case "Clear": {
            const fog = fogChance(climate);
            if (chance < fog) return "Fog";
            if (!progressive && chance < fog + (wetChance - fog) * 0.25) return cold ? "Snow" : "Rain";
            return chance < wetChance ? "Overcast" : "Clear";
        }
        case "Fog": return chance < 0.36 ? "Fog" : chance < 0.67 ? "Overcast" : "Clear";
        case "Overcast":
            if (chance < wetChance * (progressive ? 0.72 : 0.53)) return cold ? "Light snow" : "Drizzle";
            if (chance < wetChance * 0.72) return cold ? "Snow" : "Rain";
            return chance < 0.74 ? "Overcast" : "Clear";
        case "Sun shower": return chance < 0.2 ? "Drizzle" : progressive ? "Overcast" : "Clear";
        case "Drizzle": return chance < 0.4 ? "Rain" : "Overcast";
        case "Rain": return chance < stormChance ? "Storm" : chance < 0.62 ? "Rain" : progressive ? "Drizzle" : "Overcast";
        case "Storm": return chance < stormChance ? "Thunderstorm" : chance < 0.4 ? "Storm" : "Rain";
        case "Thunderstorm": return chance < 0.25 ? "Thunderstorm" : "Storm";
        case "Hurricane": return chance < 0.35 ? "Hurricane" : "Thunderstorm";
        case "Freezing rain": return cold ? (chance < 0.3 ? "Snow" : "Light snow") : "Drizzle";
        case "Hail": return chance < 0.25 ? "Storm" : "Rain";
        case "Light snow": return chance < 0.34 ? "Snow" : chance < 0.65 ? "Light snow" : "Overcast";
        case "Snow": return chance < stormChance ? "Heavy snow" : chance < 0.62 ? "Snow" : "Light snow";
        case "Heavy snow":
            if (chance < stormChance && options.extremeWeather) return "Blizzard";
            return chance < 0.54 ? "Heavy snow" : "Snow";
        case "Blizzard": return chance < 0.25 ? "Blizzard" : "Heavy snow";
        case "Thundersnow": return chance < 0.27 ? "Thundersnow" : "Heavy snow";
        case "Pollen drift": return chance < 0.33 && canHavePollen(climate, options, season, hour) ? "Pollen drift" : "Clear";
        case "Fey lights":
        case "Diamond dust":
        case "Arcane aurora": return "Clear";
    }
}

function initialWeather(
    climate: ClimateProfile, options: WeatherOptions, chance: number, hour: number, season: WeatherSeason,
): ForecastKind {
    if (options.weatherVolatility === "True random") return randomWeather(climate, options, chance, hour, season);
    if (options.regionalLogic && climate.name === "desert") return chance > 0.82 ? "Overcast" : "Clear";
    const fog = fogChance(climate);
    if (chance < fog) return "Fog";
    if (chance < fog + climate.wetChance * 0.15) {
        if (options.weatherVolatility === "Progressive") return climate.cold ? "Light snow" : "Drizzle";
        return climate.cold ? "Snow" : "Rain";
    }
    return chance < fog + climate.wetChance * 0.7 ? "Overcast" : "Clear";
}

function forecastHour(date: Date, options: WeatherOptions, automaticHour: number, elapsed: number): number {
    if (options.previewTime !== "Automatic") return PREVIEW_HOURS[options.previewTime];
    if (options.timeMode === "Local time") return localHour(date);
    return wrapHour(automaticHour + elapsed * 24 / (options.dayNightCycleMinutes * MINUTE_MS));
}

/** The same scheduled slots drive live weather and the regional outlook. */
export class WeatherForecast {
    private readonly regions = new Map<string, RegionalForecast>();
    private current?: RegionalForecast;
    private countdown?: {
        readonly changes: readonly ForecastChange[];
        readonly refreshAt: number;
        readonly entries: readonly WeatherForecastEntry[];
    };
    private options?: WeatherOptions;
    private settings = "";

    update(
        region: number, base: ClimateProfile, options: WeatherOptions, now: number, wallTime: number, automaticHour: number,
    ): { readonly kind: WeatherKind; readonly nextAt: number } {
        const interval = options.weatherChangeMinutes * MINUTE_MS;
        if (options !== this.options) {
            this.options = options;
            this.settings = [
                interval, options.season, options.weatherVolatility, options.sunShowers, options.hailstorms,
                options.fantasyWeather, options.extremeWeather, options.previewTime, options.timeMode, options.dayNightCycleMinutes,
            ].join(":");
        }
        const profile = options.regionalLogic ? base : TEMPERATE_CLIMATE;
        const key = `${region}:${options.regionalLogic ? base.name : "unrestricted"}`;
        let forecast = this.regions.get(key);
        if (!forecast) {
            const step = Math.floor(wallTime / interval);
            const date = new Date(wallTime);
            const season = seasonAt(options.season, date);
            const climate = seasonalClimate(profile, season);
            const hour = forecastHour(date, options, automaticHour, 0);
            forecast = {
                kind: initialWeather(climate, options, weatherRandom(region, step), hour, season),
                step, nextAt: now + (1 - weatherRandom(region ^ 0x514a, step)) * interval,
                interval, updatedAt: now, settings: this.settings, slots: [], upcoming: [],
            };
        }
        const settingsChanged = forecast.settings !== this.settings;
        if (settingsChanged) {
            if (forecast.interval !== interval) {
                const remaining = (forecast.nextAt - forecast.updatedAt) * interval / forecast.interval;
                forecast.nextAt = forecast.updatedAt + remaining;
                forecast.interval = interval;
            }
            const climate = seasonalClimate(profile, seasonAt(options.season, new Date(wallTime)));
            forecast.kind = forClimate(forecast.kind, climate, options);
            forecast.settings = this.settings;
            forecast.slots.length = 0;
        }
        const passes = Math.max(0, Math.floor((now - forecast.nextAt) / interval) + 1);
        if (passes > 0 || settingsChanged || forecast.slots.length === 0) {
            const predict = (previous: ForecastKind, step: number, at: number): ForecastKind => {
                const elapsed = at - now;
                const date = new Date(wallTime + elapsed);
                const hour = forecastHour(date, options, automaticHour, elapsed);
                const season = seasonAt(options.season, date);
                const climate = seasonalClimate(profile, season);
                const chance = weatherRandom(region, step);
                if (options.weatherVolatility === "True random") return randomWeather(climate, options, chance, hour, season);
                return nextStructuredWeather(forClimate(previous, climate, options), climate, options,
                    chance, weatherRandom(region ^ 0x5d42, step), hour, season);
            };
            for (let i = Math.max(0, passes - MAX_CATCH_UP_STEPS); i < passes; i++) {
                forecast.kind = forecast.slots[i] ?? predict(forecast.kind, forecast.step + i + 1, forecast.nextAt + i * interval);
            }
            if (passes > 0) {
                forecast.slots.splice(0, passes);
                forecast.step += passes;
                forecast.nextAt += passes * interval;
            }
            const upcoming: ForecastChange[] = [];
            let previous = forecast.kind;
            for (let i = 0; i < MAX_LOOKAHEAD_STEPS && upcoming.length < MAX_UPCOMING_CHANGES; i++) {
                const at = forecast.nextAt + i * interval;
                const kind: ForecastKind = forecast.slots[i] ?? predict(previous, forecast.step + i + 1, at);
                forecast.slots[i] = kind;
                if (kind !== previous) upcoming.push({ kind, at });
                previous = kind;
            }
            forecast.upcoming = upcoming;
        }
        forecast.updatedAt = now;
        if (forecast !== this.current) {
            this.regions.delete(key);
            this.regions.set(key, forecast);
            this.current = forecast;
            if (this.regions.size > MAX_REGIONS) this.regions.delete(this.regions.keys().next().value!);
        }
        return forecast;
    }

    upcoming(now: number): readonly WeatherForecastEntry[] {
        const changes = this.current?.upcoming;
        if (!changes) return [];
        if (this.countdown?.changes !== changes || now >= this.countdown.refreshAt) {
            const entries = changes.map(({ kind, at }) => ({ kind, minutesUntil: (at - now) / MINUTE_MS }));
            this.countdown = { changes, refreshAt: now + COUNTDOWN_REFRESH_MS, entries };
        }
        return this.countdown.entries;
    }
}
