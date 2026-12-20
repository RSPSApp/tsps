import type { AtmosphereFrame } from "./WeatherAtmosphere";

const HISTORY_MS = 12 * 60_000;
const SAND_HISTORY_MS = 4 * 60_000;
const PERIOD_MS = 45_000;
const MAX_PERIODS = 24;
const MAX_SCOPES = 24;
const PREVIEW = "preview";

export const DEPOSIT_SNOW = 1;
export const DEPOSIT_SAND = 2;
export const DEPOSIT_ALL = DEPOSIT_SNOW | DEPOSIT_SAND;

export interface GroundWeather {
    rain: number;
    snow: number;
    snowDepth: number;
    dust: number;
    temperature: number;
    regionalLogic: boolean;
}

interface WeatherPeriod {
    start: number;
    end: number;
    weather: GroundWeather;
}

export interface GroundWeatherPeriod extends GroundWeather {
    seconds: number;
    meltRate: number;
    dryRate: number;
    retain: number;
    rainRate: number;
    rainFall: number;
    sandRetain: number;
    sandFall: number;
}

interface Observation {
    at: number;
    scope: string;
    weather: GroundWeather;
    forecastEnd: number;
}

const MIXED_FIELDS = ["rain", "snow", "dust", "temperature"] as const;

function signature(weather: GroundWeather): number {
    return Number(weather.rain >= 0.001) | (Number(weather.snow >= 0.001) << 1)
        | (Number(weather.dust >= 0.001) << 2) | (Number(weather.regionalLogic) << 3);
}

function sameWeather(first: GroundWeather, second: GroundWeather): boolean {
    return first.snowDepth === second.snowDepth && signature(first) === signature(second);
}

function period(weather: GroundWeather, length: number, eligibility: number): GroundWeatherPeriod {
    const seconds = length / 1000;
    const warmth = Math.max(0, weather.temperature);
    const meltRate = 0.0015 + warmth * 0.004 + weather.rain * 0.075;
    const rainRate = weather.rain * 0.37;
    const dust = !weather.regionalLogic || (eligibility & DEPOSIT_SAND) !== 0 ? weather.dust : 0;
    const sandDeposition = dust * 0.16;
    const sandRate = 0.025 + weather.rain * 0.17 + sandDeposition;
    return {
        ...weather, seconds, meltRate, dust,
        snow: !weather.regionalLogic || (eligibility & DEPOSIT_SNOW) !== 0 ? weather.snow : 0,
        dryRate: 0.015 + warmth * 0.0011,
        retain: Math.exp(-seconds * meltRate),
        rainRate,
        rainFall: -Math.expm1(-seconds * rainRate),
        sandRetain: Math.exp(-seconds * sandRate),
        sandFall: sandDeposition / sandRate * -Math.expm1(-seconds * sandRate),
    };
}

/** Recent weather evaluated once per region even when its terrain is unloaded. */
export class WeatherGroundHistory {
    private readonly timelines = new Map<string, WeatherPeriod[]>();
    private readonly forecasts = new Map<string, Observation>();
    private previous?: Observation;
    private latest?: WeatherPeriod & { scope: string };
    private lastPrecipitation = -Infinity;
    private lastSolidPrecipitation = -Infinity;
    private lastDust = -Infinity;

    constructor(private readonly maxGap: number) {}

    hasPrecipitation(now: number): boolean {
        return now - this.lastPrecipitation < HISTORY_MS;
    }

    hasSolidPrecipitation(now: number): boolean {
        return now - this.lastSolidPrecipitation < HISTORY_MS;
    }

    hasSand(now: number): boolean {
        return now - this.lastDust < SAND_HISTORY_MS;
    }

    observe(scope: string, manual: boolean, weather: GroundWeather, now: number, forecastEnd = -Infinity, enabled = true): void {
        const key = manual ? PREVIEW : scope;
        const previous = this.previous;
        const end = Math.min(now, (previous?.at ?? now) + this.maxGap);
        const samePolicy = previous?.weather.regionalLogic === weather.regionalLogic;
        if (!enabled || manual || !samePolicy || previous?.scope === PREVIEW || (previous && now - previous.at > this.maxGap)) {
            this.forecasts.clear();
        }
        if (enabled && samePolicy && previous && key !== previous.scope && previous.scope !== PREVIEW && !manual &&
            previous.forecastEnd > now && end === now) {
            this.forecasts.set(previous.scope, previous);
        }
        if (previous && end > previous.at) {
            // A front change takes effect at the observation, so a new storm never fills the earlier clear interval.
            const live = key === previous.scope && sameWeather(weather, previous.weather) ? weather : previous.weather;
            this.append(previous.scope, previous.at, end, live);
            this.latest = { scope: previous.scope, start: previous.at, end, weather: live };
            for (const [other, forecast] of this.forecasts) {
                if (other !== previous.scope) {
                    this.append(other, previous.at, Math.min(end, forecast.forecastEnd), forecast.weather);
                }
                if (other === key || forecast.forecastEnd <= now) this.forecasts.delete(other);
            }
        } else {
            this.latest = undefined;
        }
        if (!previous) {
            this.append(key, now - this.maxGap / 3, now, weather);
        }
        this.previous = { at: now, scope: key, weather, forecastEnd };
        while (this.timelines.size > MAX_SCOPES) {
            const oldest = this.timelines.keys().next().value!;
            this.timelines.delete(oldest);
            this.forecasts.delete(oldest);
        }
    }

    periods(scope: string, after: number, now: number, frame: AtmosphereFrame, eligibility: number): GroundWeatherPeriod[] {
        if (after >= now) return [];
        const latest = this.latest;
        if (latest && (latest.scope === scope || latest.scope === PREVIEW) && latest.start === after && latest.end === now) {
            return [period(latest.weather, now - after, eligibility)];
        }
        const local = this.timelines.get(scope) ?? [];
        const preview = this.timelines.get(PREVIEW) ?? [];
        const start = Number.isFinite(after) ? after : now - HISTORY_MS;
        const recent = Math.max(start, now - HISTORY_MS);
        const selected = [...local, ...preview].filter(entry => entry.end > recent).sort((a, b) => a.start - b.start);
        const periods: GroundWeatherPeriod[] = [];
        const clear = { rain: 0, snow: 0, snowDepth: 1, dust: 0, temperature: frame.temperature, regionalLogic: true };
        let last = start;
        for (const entry of selected) {
            const from = Math.max(last, recent, entry.start);
            if (entry.end <= from) continue;
            if (from > last && (Number.isFinite(after) || periods.length > 0)) periods.push(period(clear, from - last, eligibility));
            periods.push(period(entry.weather, entry.end - from, eligibility));
            last = entry.end;
        }
        if (last < now && (Number.isFinite(after) || periods.length > 0)) periods.push(period(clear, now - last, eligibility));
        return periods;
    }

    private append(scope: string, start: number, end: number, weather: GroundWeather): void {
        if (end <= start) return;
        if (weather.dust >= 0.001) this.lastDust = Math.max(this.lastDust, end);
        if (weather.snow >= 0.001 || weather.dust >= 0.001) this.lastSolidPrecipitation = Math.max(this.lastSolidPrecipitation, end);
        if (weather.rain >= 0.001 || weather.snow >= 0.001 || weather.dust >= 0.001) {
            this.lastPrecipitation = Math.max(this.lastPrecipitation, end);
        }
        const timeline = this.timelines.get(scope) ?? [];
        this.timelines.delete(scope);
        this.timelines.set(scope, timeline);
        while (timeline.length && timeline[0].end <= end - HISTORY_MS) timeline.shift();
        const last = timeline.at(-1);
        if (last && start === last.end && end - last.start <= PERIOD_MS && sameWeather(weather, last.weather)) {
            const blend = (end - start) / (end - last.start);
            for (const key of MIXED_FIELDS) last.weather[key] += (weather[key] - last.weather[key]) * blend;
            last.end = end;
        } else {
            timeline.push({ start, end, weather: { ...weather } });
            if (timeline.length > MAX_PERIODS) timeline.shift();
        }
    }

    clear(): void {
        this.timelines.clear();
        this.forecasts.clear();
        this.previous = undefined;
        this.latest = undefined;
        this.lastPrecipitation = -Infinity;
        this.lastSolidPrecipitation = -Infinity;
        this.lastDust = -Infinity;
    }
}
