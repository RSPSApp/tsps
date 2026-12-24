import { ConfigGroup, ConfigItem, ConfigSection, type ConfigItemDef, type ConfigOf } from "@runelite/client/config/ConfigItem";

const Weather = {
    Automatic: "Automatic",
    Sunny: "Clear",
    Overcast: "Overcast",
    Windy: "Windy",
    Gale: "Gale",
    Heatwave: "Heatwave",
    "Pollen drift": "Pollen drift",
    Drizzle: "Drizzle",
    Rain: "Rain",
    "Sun shower": "Sun shower",
    Hail: "Hail",
    "Freezing rain": "Freezing rain",
    Storm: "Storm",
    Thunderstorm: "Thunderstorm",
    Hurricane: "Hurricane",
    Foggy: "Fog",
    "Extreme fog": "Extreme fog",
    "Light snow": "Light snow",
    Snow: "Snow",
    "Heavy snow": "Heavy snow",
    Blizzard: "Blizzard",
    Thundersnow: "Thundersnow",
    "Diamond dust": "Diamond dust",
    Sandstorm: "Sandstorm",
    "Dust devils": "Dust devils",
    "Arcane aurora": "Arcane aurora",
    "Fey lights": "Fey lights",
} as const;
const Time = { Automatic: "Automatic", "Pre-dawn": "Pre-dawn", Dawn: "Dawn", Day: "Day", Dusk: "Dusk", Night: "Night" } as const;
const Clock = { "Day/night cycle": "Day/night cycle", "Local time": "Local time" } as const;
// Keep the serialized names used by saved settings.
const ForecastMode = { Gradual: "Progressive", Balanced: "Logical random", Wild: "True random" } as const;
const Quality = { Low: "Low", Medium: "Medium", High: "High" } as const;
const Wind = {
    Automatic: "Automatic", North: "North", Northeast: "Northeast", East: "East", Southeast: "Southeast",
    South: "South", Southwest: "Southwest", West: "West", Northwest: "Northwest",
} as const;
const Season = { Automatic: "Automatic", Spring: "Spring", Summer: "Summer", Autumn: "Autumn", Winter: "Winter" } as const;

type Value<T> = T[keyof T];
type WeatherPreset = Value<typeof Weather>;
type TimePreset = Value<typeof Time>;
export type WeatherKind = Exclude<WeatherPreset, "Automatic">;
export type WeatherSeason = Exclude<Value<typeof Season>, "Automatic">;

export type WeatherWindDirection = Value<typeof Wind>;

const items = {
    previewWeather: ConfigItem<WeatherPreset>({
        name: "Weather", description: "Follow a regional forecast or choose the current weather.",
        enum: Weather, default: "Automatic", position: 1,
    }),
    previewTime: ConfigItem<TimePreset>({
        name: "Time of day", description: "Follow the clock or keep the world at a fixed time.",
        enum: Time, default: "Automatic", position: 2,
    }),
    lighting: ConfigItem({ name: "Day and night lighting", default: true, section: "clock", position: 1 }),
    timeMode: ConfigItem<Value<typeof Clock>>({
        name: "Automatic time", enum: Clock, default: "Day/night cycle", section: "clock", position: 2,
    }),
    dayNightCycleMinutes: ConfigItem({
        name: "Day length", description: "Real minutes in one full in-game day.",
        default: 90, range: { min: 5, max: 1440 }, units: "minutes", section: "clock", position: 3,
    }),
    nightBrightness: ConfigItem({
        name: "Night brightness", default: 0.65, range: { min: 0.3, max: 1 }, step: 0.05, section: "clock", position: 4,
    }),
    weather: ConfigItem({ name: "Weather effects", default: true, section: "conditions", position: 1 }),
    season: ConfigItem<Value<typeof Season>>({
        name: "Season", description: "Automatic follows your local calendar.",
        enum: Season, default: "Automatic", section: "conditions", position: 2,
    }),
    weatherChangeMinutes: ConfigItem({
        name: "Forecast interval", description: "Real minutes between forecast steps.", default: 20, range: { min: 1, max: 180 }, units: "minutes", section: "conditions", position: 3,
    }),
    weatherTransitionSeconds: ConfigItem({
        name: "Front transition", description: "How slowly one forecast condition blends into the next.", default: 25, range: { min: 2, max: 120 }, units: "seconds", section: "conditions", position: 4,
    }),
    windDirection: ConfigItem<WeatherWindDirection>({
        name: "Wind direction", description: "Choose which compass direction the wind blows toward.",
        enum: Wind, default: "Automatic", section: "conditions", position: 5,
    }),
    weatherVolatility: ConfigItem<Value<typeof ForecastMode>>({
        name: "Forecast mode",
        description: "Progressive changes one step at a time. Logical random allows moderate jumps. True random can pick any eligible weather.",
        enum: ForecastMode, enumLabels: ForecastMode, default: "Logical random", section: "conditions", position: 6,
    }),
    sunShowers: ConfigItem({
        name: "Sun showers", description: "Allow light showers under broken clouds.",
        default: true, section: "conditions", position: 7,
    }),
    hailstorms: ConfigItem({
        name: "Hail showers", description: "Allow showers of bouncing ice pellets.",
        default: true, section: "conditions", position: 8,
    }),
    fantasyWeather: ConfigItem({
        name: "Fantasy weather", description: "Allow arcane auroras and glowing Fey lights after dark.",
        default: false, section: "conditions", position: 9,
    }),
    showForecast: ConfigItem({
        name: "Show local forecast", default: true, section: "conditions", position: 10,
    }),
    regionalLogic: ConfigItem({
        name: "Regional logic",
        description: "Limit weather to the local climate. Snow stays out of tropical regions and deserts, and sandstorms stay in deserts.",
        default: true, section: "conditions", position: 11,
    }),
    extremeWeather: ConfigItem({
        name: "Extreme weather",
        description: "Allow gales, hurricanes, blizzards, thundersnow and extreme fog.",
        default: true, section: "conditions", position: 12,
    }),
    windTracers: ConfigItem({
        name: "Wind trails",
        description: "Show wind and dust curling around scenery in windy weather.",
        default: true, section: "sky", position: 4,
    }),
    weatherDistortion: ConfigItem({
        name: "Weather distortion",
        description: "Show heat shimmer and sheets of water during hurricanes.",
        default: true, section: "sky", position: 5,
    }),
    distortionStrength: ConfigItem({
        name: "Distortion strength",
        default: 0.65, range: { min: 0, max: 1 }, step: 0.05, section: "sky", position: 6,
    }),
    ambientMotes: ConfigItem({
        name: "Airborne motes",
        description: "Show the particles in Pollen drift, Diamond dust and Fey lights.",
        default: true, section: "sky", position: 7,
    }),
    iceGlaze: ConfigItem({
        name: "Ice glaze",
        description: "Show an icy sheen on exposed surfaces during freezing rain.",
        default: true, section: "sky", position: 8,
    }),
    rainbows: ConfigItem({
        name: "Rainbows", description: "Show a rainbow opposite the sun during a sun shower.",
        default: true, section: "sky", position: 1,
    }),
    auroraLights: ConfigItem({
        name: "Aurora lights", description: "Show the moving curtains of light in an arcane aurora.",
        default: true, section: "sky", position: 2,
    }),
    skyEffectIntensity: ConfigItem({
        name: "Sky effects intensity", description: "Adjust the brightness of rainbows and auroras.",
        default: 0.8, range: { min: 0, max: 1 }, step: 0.05, section: "sky", position: 3,
    }),
    wetSurfaces: ConfigItem({ name: "Wet surfaces", default: true, section: "effects", position: 1 }),
    snowAccumulation: ConfigItem({ name: "Snow accumulation", default: true, section: "effects", position: 2 }),
    fog: ConfigItem({ name: "Distance fog", default: true, section: "effects", position: 3 }),
    interactiveFog: ConfigItem({
        name: "Interactive ground mist", description: "Mist can form on calm nights, around dawn, and after rain. It swirls around moving players and NPCs.",
        default: true, section: "effects", position: 4,
    }),
    fogAmount: ConfigItem({
        name: "Distance fog density", default: 1, range: { min: 0, max: 2 }, step: 0.1, section: "effects", position: 5,
    }),
    groundMist: ConfigItem({
        name: "Ground mist height", default: 0.4, range: { min: 0.2, max: 1.2 }, step: 0.05, units: "tiles", section: "effects", position: 6,
    }),
    lightning: ConfigItem({
        name: "Lightning flashes", description: "Let lightning brighten the landscape during storms.",
        default: true, section: "effects", position: 7,
    }),
    weatherAudio: ConfigItem({
        name: "Weather sounds", description: "Play rain, wind and thunder through the game’s area-sound volume.",
        default: true, section: "effects", position: 10,
    }),
    reducedEffects: ConfigItem({
        name: "Reduced effects", description: "Reduce precipitation, fog and sky effects. Turn off lightning flashes.",
        default: false, section: "effects", position: 8,
    }),
    quality: ConfigItem<Value<typeof Quality>>({
        name: "Weather detail", description: "Adjust particle density and ground mist detail.",
        enum: Quality, default: "Medium", section: "effects", position: 9,
    }),
};

export const WeatherConfig = {
    ...ConfigGroup("realweather", items, { sections: {
        clock: ConfigSection({ name: "Day and night", position: 1 }),
        conditions: ConfigSection({ name: "Forecast", position: 2, closedByDefault: true }),
        effects: ConfigSection({ name: "Weather effects", position: 3 }),
        sky: ConfigSection({ name: "Sky effects", position: 4, closedByDefault: true }),
    } }),
    items,
};

type WeatherSettings = ConfigOf<typeof WeatherConfig>;

export interface WeatherOptions {
    readonly previewWeather: WeatherPreset;
    readonly previewTime: TimePreset;
    readonly lighting: boolean;
    readonly timeMode: Value<typeof Clock>;
    readonly dayNightCycleMinutes: number;
    readonly nightBrightness: number;
    readonly weather: boolean;
    readonly season: Value<typeof Season>;
    readonly weatherChangeMinutes: number;
    readonly weatherTransitionSeconds: number;
    readonly weatherVolatility: Value<typeof ForecastMode>;
    readonly sunShowers: boolean;
    readonly hailstorms: boolean;
    readonly fantasyWeather: boolean;
    readonly showForecast: boolean;
    readonly regionalLogic: boolean;
    readonly extremeWeather: boolean;
    readonly windTracers: boolean;
    readonly weatherDistortion: boolean;
    readonly distortionStrength: number;
    readonly ambientMotes: boolean;
    readonly iceGlaze: boolean;
    readonly rainbows: boolean;
    readonly auroraLights: boolean;
    readonly skyEffectIntensity: number;
    readonly windDirection: WeatherWindDirection;
    readonly wetSurfaces: boolean;
    readonly snowAccumulation: boolean;
    readonly fog: boolean;
    readonly interactiveFog: boolean;
    readonly fogAmount: number;
    readonly groundMist: number;
    readonly lightning: boolean;
    readonly weatherAudio: boolean;
    readonly reducedEffects: boolean;
    readonly quality: Value<typeof Quality>;
    readonly fogTint?: readonly number[];
}

type NumericSetting = {
    [K in keyof WeatherSettings]: ReturnType<WeatherSettings[K]> extends number ? K : never;
}[keyof WeatherSettings];

function readNumber(config: WeatherSettings, key: NumericSetting): number {
    const value = config[key]();
    const { default: fallback, range } = items[key];
    return Number.isFinite(value) ? Math.min(range?.max ?? Infinity, Math.max(range?.min ?? -Infinity, value)) : fallback;
}

function readEnum<T>(item: ConfigItemDef<T>, value: T): T {
    return Object.values(item.enum ?? {}).includes(value) ? value : item.default;
}

export function weatherPresetEnabled(preset: WeatherPreset, options: Pick<WeatherOptions,
    "sunShowers" | "hailstorms" | "fantasyWeather" | "extremeWeather">): boolean {
    switch (preset) {
        case "Sun shower": return options.sunShowers;
        case "Hail": return options.hailstorms;
        case "Arcane aurora":
        case "Fey lights": return options.fantasyWeather;
        case "Gale":
        case "Hurricane":
        case "Blizzard":
        case "Thundersnow":
        case "Extreme fog": return options.extremeWeather;
        default: return true;
    }
}

export function readWeatherOptions(config: WeatherSettings): WeatherOptions {
    const patterns = {
        sunShowers: config.sunShowers(),
        hailstorms: config.hailstorms(),
        fantasyWeather: config.fantasyWeather(),
        extremeWeather: config.extremeWeather(),
    };
    const preset = readEnum(items.previewWeather, config.previewWeather());
    return {
        ...patterns,
        previewWeather: weatherPresetEnabled(preset, patterns) ? preset : "Automatic",
        previewTime: readEnum(items.previewTime, config.previewTime()),
        lighting: config.lighting(),
        timeMode: readEnum(items.timeMode, config.timeMode()),
        dayNightCycleMinutes: readNumber(config, "dayNightCycleMinutes"),
        nightBrightness: readNumber(config, "nightBrightness"),
        weather: config.weather(),
        season: readEnum(items.season, config.season()),
        weatherChangeMinutes: readNumber(config, "weatherChangeMinutes"),
        weatherTransitionSeconds: readNumber(config, "weatherTransitionSeconds"),
        weatherVolatility: readEnum(items.weatherVolatility, config.weatherVolatility()),
        showForecast: config.showForecast(),
        regionalLogic: config.regionalLogic(),
        windTracers: config.windTracers(),
        weatherDistortion: config.weatherDistortion(),
        distortionStrength: readNumber(config, "distortionStrength"),
        ambientMotes: config.ambientMotes(),
        iceGlaze: config.iceGlaze(),
        rainbows: config.rainbows(),
        auroraLights: config.auroraLights(),
        skyEffectIntensity: readNumber(config, "skyEffectIntensity"),
        windDirection: readEnum(items.windDirection, config.windDirection()),
        wetSurfaces: config.wetSurfaces(),
        snowAccumulation: config.snowAccumulation(),
        fog: config.fog(),
        interactiveFog: config.interactiveFog(),
        fogAmount: readNumber(config, "fogAmount"),
        groundMist: readNumber(config, "groundMist"),
        lightning: config.lightning(),
        weatherAudio: config.weatherAudio(),
        reducedEffects: config.reducedEffects(),
        quality: readEnum(items.quality, config.quality()),
    };
}
