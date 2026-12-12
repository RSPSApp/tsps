import assert from "node:assert/strict";
import { test } from "node:test";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { EventBus } from "@runelite/client/eventbus/EventBus";
import { DEFAULT_ENVIRONMENT } from "../game/plugins/hd/HdEnvironment";
import { HdGroundMaterial } from "../game/plugins/hd/HdGroundMaterials";
import { readWeatherOptions, WeatherConfig, type WeatherKind, type WeatherOptions } from "../game/plugins/realweather/WeatherConfig";
import { weatherFogColor } from "../game/plugins/realweather/WeatherFogOptics";
import { isOutdoorEnvironment, isSheltered, WeatherAtmosphere, weatherFogDensity } from "../game/plugins/realweather/WeatherAtmosphere";
import { clearWeatherFrame, sampleWeatherFrame, sampleWeatherSceneSky, WeatherSceneLighting, weatherUsesSceneLighting } from "../game/plugins/realweather/WeatherSceneLighting";
import { WEATHER_SURFACE_RESOLUTION, WEATHER_SURFACE_SIZE, WeatherGround } from "../game/plugins/realweather/WeatherGround";

const manager = new ConfigManager(new EventBus());
const defaults = readWeatherOptions(manager.getConfig(WeatherConfig));
const noon = new Date(2026, 5, 1, 12).getTime();
const host = {
    playerPosUni: [3220, 3220],
    getPlayerRawPlane: () => 0,
    mapManager: {
        visibleMaps: [{
            getRenderBaseWorldX: () => 3200,
            getRenderBaseWorldY: () => 3200,
            getTileRenderFlag: (plane: number, x: number) => plane === 1 && x === 21 ? 4 : 0,
        }],
    },
};

function locationAt(x: number, z: number): typeof host {
    return {
        ...host,
        playerPosUni: [x, z],
        mapManager: { visibleMaps: [{
            getRenderBaseWorldX: () => Math.floor(x / 64) * 64,
            getRenderBaseWorldY: () => Math.floor(z / 64) * 64,
            getTileRenderFlag: () => 0,
        }] },
    };
}

function simulate(options: Partial<WeatherOptions>, location = host) {
    const weather = new WeatherAtmosphere();
    const config = { ...defaults, previewTime: "Day" as const, ...options };
    let frame = weather.update(location, DEFAULT_ENVIRONMENT, config, 0, noon);
    let maxFlash = frame.flash;
    let maxGlow = frame.lightningGlow;
    for (let now = 100; now <= 25_000; now += 100) {
        frame = weather.update(location, DEFAULT_ENVIRONMENT, config, now, noon + now);
        maxFlash = Math.max(maxFlash, frame.flash);
        maxGlow = Math.max(maxGlow, frame.lightningGlow);
    }
    return { frame, maxFlash, maxGlow };
}

test("compass wind uses world coordinates and stronger weather moves farther", () => {
    const clear = simulate({ previewWeather: "Clear", windDirection: "Northeast" }).frame;
    const storm = simulate({ previewWeather: "Thunderstorm", windDirection: "Northeast" }).frame;
    const southwest = simulate({ previewWeather: "Thunderstorm", windDirection: "Southwest" }).frame;
    assert.ok(Math.abs(storm.windDirection[0] - Math.SQRT1_2) < 1e-6);
    assert.ok(Math.abs(storm.windDirection[1] - Math.SQRT1_2) < 1e-6);
    assert.ok(storm.windOffset.every(value => value > 0));
    assert.ok(southwest.windOffset.every(value => value < 0));
    assert.ok(storm.windSpeed > clear.windSpeed && storm.windTravel > clear.windTravel);
});

test("117 HD uses the current weather frame for directional light and releases it when lighting is paused", () => {
    const renderer = { ...host, stats: { frameCount: 1 } };
    const lighting = new WeatherSceneLighting();
    const day = { ...defaults, previewWeather: "Clear", previewTime: "Day" } as const;
    const dayFrame = lighting.update(renderer, DEFAULT_ENVIRONMENT, day, 0)!;
    assert.equal(lighting.source, "sun");
    assert.equal(sampleWeatherFrame(renderer, DEFAULT_ENVIRONMENT, day, 16, noon), dayFrame);
    assert.ok(weatherUsesSceneLighting(dayFrame));
    assert.deepEqual([...lighting.lightDirection], dayFrame.sunDirection.map(Math.fround));

    clearWeatherFrame(renderer);
    renderer.stats.frameCount++;
    const night = { ...day, previewTime: "Night" } as const;
    const nightFrame = lighting.update(renderer, DEFAULT_ENVIRONMENT, night, 18)!;
    assert.equal(lighting.source, "moon");
    assert.deepEqual([...lighting.lightDirection], nightFrame.moonDirection.map(Math.fround));
    assert.ok(nightFrame.brightness < dayFrame.brightness);

    renderer.stats.frameCount++;
    const paused = { ...night, lighting: false };
    assert.equal(lighting.update(renderer, DEFAULT_ENVIRONMENT, paused, 34), undefined);
    assert.equal(lighting.source, undefined);
    assert.ok(!weatherUsesSceneLighting(sampleWeatherFrame(renderer, DEFAULT_ENVIRONMENT, paused, 34, noon)));
});

test("the sky, fog and 117 HD share the night drizzle frame and release authored skies", () => {
    const renderer = { ...host, stats: { frameCount: 1 } };
    const beige = { ...DEFAULT_ENVIRONMENT, fogColor: [0.94, 0.83, 0.67] };
    const options = { ...defaults, previewWeather: "Drizzle", previewTime: "Night" } as const;
    const sky = sampleWeatherSceneSky(renderer, beige, options, 0, noon)!;
    const lighting = new WeatherSceneLighting();
    assert.equal(lighting.update(renderer, beige, options, 16), sky);
    assert.equal(sampleWeatherFrame(renderer, beige, options, 32, noon), sky);
    const [red, green, blue] = weatherFogColor(sky, options, false);
    assert.ok(red < green && green < blue && blue < 0.45);
    assert.deepEqual(beige.fogColor, [0.94, 0.83, 0.67]);

    renderer.stats.frameCount++;
    assert.equal(sampleWeatherSceneSky(renderer, beige, { ...options, lighting: false }, 48, noon), undefined);
    const dungeon = { ...renderer, playerPosUni: [3136, 10048] };
    assert.equal(sampleWeatherSceneSky(dungeon, { ...beige, name: "DUNGEON" }, options, 64, noon), undefined);
});

test("manual presets control precipitation, fog and lightning independently", () => {
    const { frame: rain, maxFlash, maxGlow } = simulate({ previewWeather: "Thunderstorm", lightning: false });
    assert.ok(rain.rain > 0.95);
    assert.equal(rain.snow, 0);
    assert.equal(maxFlash, 0);
    assert.ok(maxGlow > 0.2);
    assert.ok(simulate({ previewWeather: "Thunderstorm" }).maxFlash > 0.2);

    const snow = (["Light snow", "Snow", "Heavy snow", "Blizzard"] as const)
        .map(previewWeather => simulate({ previewWeather }).frame);
    assert.ok(snow.every(frame => frame.temperature < 0 && frame.rain === 0));
    assert.ok(snow[0].snow < snow[1].snow && snow[1].snow < snow[2].snow && snow[2].snow < snow[3].snow);
    assert.ok(snow[3].snow > 0.95 && snow[3].windSpeed > snow[2].windSpeed);

    const standardFog = simulate({ previewWeather: "Fog" }).frame.distanceFogWeight;
    const extremeFog = simulate({ previewWeather: "Extreme fog" }).frame.distanceFogWeight;
    assert.ok(extremeFog > standardFog * 2);
    assert.equal(simulate({ previewWeather: "Extreme fog", fog: false }).frame.distanceFogWeight, 0);
});

test("distance fog and ground mist respond to separate conditions and controls", () => {
    const foggy = simulate({ previewWeather: "Fog" }).frame;
    assert.equal(foggy.kind, "Fog");
    assert.ok(foggy.distanceFogWeight > 0.7);
    assert.equal(foggy.groundFogWeight, 0);

    for (const previewTime of ["Pre-dawn", "Dawn"] as const) {
        const dawn = simulate({ previewWeather: "Clear", previewTime, fog: false, fogAmount: 0, lighting: false }).frame;
        assert.equal(dawn.kind, "Clear");
        assert.equal(dawn.distanceFogWeight, 0);
        assert.ok(dawn.groundFogWeight > 0.4);
        assert.equal(dawn.groundFogCoverage, 0.50);
    }

    const ordinary = simulate({ previewWeather: "Clear", previewTime: "Night" }).frame;
    assert.equal(ordinary.groundFogCoverage, 0.70);
    for (const previewWeather of ["Fog", "Extreme fog"] as const) {
        const deliberateFog = simulate({ previewWeather, previewTime: "Dawn" }).frame;
        assert.ok(deliberateFog.groundFogWeight > 0.4);
        assert.equal(deliberateFog.groundFogCoverage, 1);
    }

    const stillFoggy = simulate({ previewWeather: "Fog", previewTime: "Dawn", interactiveFog: false }).frame;
    assert.equal(stillFoggy.groundFogWeight, 0);
    assert.equal(stillFoggy.distanceFogWeight, foggy.distanceFogWeight);
    assert.ok(weatherFogDensity(stillFoggy, defaults) > 0);

    const storm = simulate({ previewWeather: "Thunderstorm", previewTime: "Pre-dawn" }).frame;
    assert.equal(storm.groundFogWeight, 0);
    assert.ok(storm.distanceFogWeight > 0);
});

test("heavy rain darkens daylight even with the day/night cycle lighting off", () => {
    const overcast = simulate({ previewWeather: "Overcast" }).frame;
    const storm = simulate({ previewWeather: "Thunderstorm", lighting: false }).frame;
    assert.ok(storm.brightness < 0.6 && storm.brightness < overcast.brightness - 0.2);
});

test("mist can form at night and after the rain eases", () => {
    assert.ok(simulate({ previewWeather: "Clear", previewTime: "Night" }).frame.groundFogWeight > 0.15);
    const weather = new WeatherAtmosphere();
    const rain = { ...defaults, previewTime: "Day", previewWeather: "Rain" } as const;
    let frame = weather.update(host, DEFAULT_ENVIRONMENT, rain, 0, noon);
    for (let now = 100; now <= 15_000; now += 100) {
        frame = weather.update(host, DEFAULT_ENVIRONMENT, rain, now, noon + now);
    }
    assert.equal(frame.groundFogWeight, 0);
    for (let now = 15_100; now <= 23_000; now += 100) {
        frame = weather.update(host, DEFAULT_ENVIRONMENT, { ...rain, previewWeather: "Clear" }, now, noon + now);
    }
    assert.ok(frame.groundFogWeight > 0.2);
    assert.ok(frame.rain < 0.01);
});

test("sandstorms add dust without snow, rain, or ground mist", () => {
    const { frame } = simulate({ previewWeather: "Sandstorm", previewTime: "Night" }, locationAt(3328, 3220));
    assert.ok(frame.dust > 0.9);
    assert.equal(frame.snow + frame.rain + frame.groundFogWeight, 0);
});

test("a regional Foggy forecast can arrive at midday", () => {
    const options = { ...defaults, previewTime: "Day" as const };
    const interval = options.weatherChangeMinutes * 60_000;
    for (let step = 0; step < 100; step++) {
        const atmosphere = new WeatherAtmosphere();
        const day = atmosphere.update(host, DEFAULT_ENVIRONMENT, options, 0, noon + interval * step);
        if (day.kind !== "Fog") continue;
        assert.equal(day.hour, 12);
        assert.equal(day.groundFogWeight, 0);
        return;
    }
    assert.fail("No Foggy forecast found across 100 regional intervals");
});

test("returning to a region preserves its current front and forecast deadline", () => {
    const options = { ...defaults, weatherChangeMinutes: 1 };
    const atmosphere = new WeatherAtmosphere();
    const desert = { ...host, playerPosUni: [3328, 3220] };
    const elsewhere = { ...host, playerPosUni: [2816, 3220] };
    const wallTime = 27 * 60_000;
    const update = (location: typeof host, now: number) =>
        atmosphere.update(location, DEFAULT_ENVIRONMENT, options, now, wallTime + now);

    let now = 0;
    let storm = update(desert, now);
    for (let step = 0; step < 120 && storm.kind !== "Sandstorm"; step++) {
        now = storm.groundForecastEnd! + 0.01;
        storm = update(desert, now);
    }
    assert.equal(storm.kind, "Sandstorm");
    update(elsewhere, now + 1_000);
    const returned = update(desert, now + 2_000);
    assert.equal(returned.kind, "Sandstorm");
    assert.ok(Math.abs(returned.groundForecastEnd! - storm.groundForecastEnd!) < 1e-6);
});

test("the regional outlook counts down to the weather that takes effect", () => {
    const weather = new WeatherAtmosphere();
    const options = { ...defaults, weatherChangeMinutes: 1, dayNightCycleMinutes: 5 };
    const start = weather.update(host, DEFAULT_ENVIRONMENT, options, 0, noon);
    const outlook = start.forecast!;
    assert.equal(outlook.length, 3);
    assert.deepEqual(new WeatherAtmosphere().update(host, DEFAULT_ENVIRONMENT, options, 0, noon).forecast, outlook);

    const shortStep = Math.min(250, start.groundForecastEnd! / 2);
    assert.equal(weather.update(host, DEFAULT_ENVIRONMENT, options, shortStep, noon + shortStep).forecast, outlook);
    let lastKind = start.kind;
    let lastEta = 0;
    for (const { kind, minutesUntil } of outlook) {
        assert.ok(minutesUntil > lastEta && kind !== lastKind);
        const arrival = minutesUntil * 60_000;
        const justBefore = weather.update(host, DEFAULT_ENVIRONMENT, options, arrival - 0.001, noon + arrival - 0.001);
        const arrived = weather.update(host, DEFAULT_ENVIRONMENT, options, arrival + 0.001, noon + arrival + 0.001);
        assert.equal(justBefore.kind, lastKind);
        assert.equal(arrived.kind, kind);
        assert.ok(arrived.forecast!.every(entry => entry.minutesUntil > 0));
        lastKind = kind;
        lastEta = minutesUntil;
    }

    const deadline = start.groundForecastEnd!;
    const settingsCheck = new WeatherAtmosphere();
    settingsCheck.update(host, DEFAULT_ENVIRONMENT, options, 0, noon);
    const hidden = settingsCheck.update(host, DEFAULT_ENVIRONMENT, { ...options, showForecast: false }, 0, noon);
    assert.equal(hidden.kind, start.kind);
    assert.equal(hidden.forecast, undefined);
    assert.equal(hidden.groundForecastEnd, deadline);
    const rescheduled = settingsCheck.update(host, DEFAULT_ENVIRONMENT, { ...options, weatherChangeMinutes: 2 }, 0, noon);
    assert.equal(rescheduled.groundForecastEnd, deadline * 2);
    const random = settingsCheck.update(host, DEFAULT_ENVIRONMENT, {
        ...options, weatherChangeMinutes: 2, weatherVolatility: "True random",
    }, 0, noon);
    assert.equal(random.kind, rescheduled.kind);
    assert.equal(random.groundForecastEnd, rescheduled.groundForecastEnd);
});

const rainStages: readonly WeatherKind[] = ["Clear", "Overcast", "Drizzle", "Rain", "Storm", "Thunderstorm"];
const snowStages: readonly WeatherKind[] = ["Clear", "Overcast", "Light snow", "Snow", "Heavy snow", "Blizzard"];
const desertStages: readonly WeatherKind[] = ["Clear", "Overcast", "Sandstorm"];

function forecastKinds(name: string, overrides: Partial<WeatherOptions>): WeatherKind[] {
    const weather = new WeatherAtmosphere();
    const options = { ...defaults, season: "Summer" as const, weatherChangeMinutes: 1, ...overrides };
    const environment = { ...DEFAULT_ENVIRONMENT, name };
    const location = name === "FREMENNIK" ? locationAt(2662, 3658)
        : name === "DESERT" ? locationAt(3328, 3220)
        : name === "KARAMJA" ? locationAt(2918, 3176) : host;
    const start = Date.UTC(2026, 5, 1, 16);
    let now = 0;
    return Array.from({ length: 500 }, () => {
        const frame = weather.update(location, environment, options, now, start + now);
        now = frame.groundForecastEnd! + 0.01;
        return frame.kind;
    });
}

function hasTransition(kinds: readonly WeatherKind[], from: WeatherKind, to: WeatherKind): boolean {
    return kinds.some((kind, i) => kind === to && kinds[i - 1] === from);
}

test("progressive forecasts move one step at a time even as severe weather clears", () => {
    const climates = [
        { name: "OVERWORLD", stages: rainStages, severe: "Storm" },
        { name: "FREMENNIK", stages: snowStages, severe: "Heavy snow" },
        { name: "DESERT", stages: desertStages, severe: "Sandstorm" },
    ] as const;
    const sideSteps: Partial<Record<WeatherKind, readonly WeatherKind[]>> = {
        Fog: ["Clear", "Overcast", "Fog"],
        Heatwave: ["Clear", "Heatwave"],
        "Pollen drift": ["Clear", "Pollen drift"],
        "Diamond dust": ["Clear", "Diamond dust"],
        "Freezing rain": ["Light snow", "Snow", "Freezing rain"],
        Thundersnow: ["Heavy snow", "Blizzard", "Thundersnow"],
        "Dust devils": ["Windy", "Dust devils"],
        Gale: ["Windy", "Gale"],
        Windy: ["Clear", "Windy", "Gale", "Dust devils"],
    };
    for (const { name, stages, severe } of climates) {
        const kinds = forecastKinds(name, { previewTime: "Day", weatherVolatility: "Progressive", hailstorms: false });
        assert.ok(kinds.includes(severe), name);
        for (let i = 1; i < kinds.length; i++) {
            const previous = kinds[i - 1], next = kinds[i];
            if (sideSteps[previous] || sideSteps[next]) {
                assert.ok(sideSteps[previous]?.includes(next) || sideSteps[next]?.includes(previous), `${previous} to ${next}`);
            } else {
                assert.ok(stages.includes(previous) && stages.includes(next));
                assert.ok(Math.abs(stages.indexOf(previous) - stages.indexOf(next)) <= 1, `${previous} to ${next}`);
            }
        }
    }
    const showers = forecastKinds("OVERWORLD", { previewTime: "Dawn", weatherVolatility: "Progressive" });
    assert.ok(showers.includes("Sun shower") && !hasTransition(showers, "Clear", "Sun shower"));
});

test("logical random forecasts allow sudden rain or snow and build up to severe conditions", () => {
    const settings = { weatherVolatility: "Logical random", previewTime: "Night" } as const;
    const warm = forecastKinds("OVERWORLD", settings);
    const cold = forecastKinds("FREMENNIK", { ...settings, fantasyWeather: true });
    const desert = forecastKinds("DESERT", settings);
    assert.ok(hasTransition(warm, "Clear", "Rain"));
    assert.ok(hasTransition(cold, "Clear", "Snow"));
    assert.ok(cold.includes("Arcane aurora"));
    assert.ok(!cold.includes("Hail") && !cold.includes("Sun shower"));
    for (let i = 1; i < warm.length; i++) {
        const previous = warm[i - 1], next = warm[i];
        if (next === "Storm") assert.ok(["Rain", "Storm", "Thunderstorm", "Hail"].includes(previous), previous);
        if (next === "Thunderstorm") assert.ok(previous === "Storm" || previous === "Thunderstorm", previous);
        if (cold[i] === "Heavy snow") assert.ok(["Snow", "Heavy snow", "Blizzard", "Thundersnow"].includes(cold[i - 1]), cold[i - 1]);
        if (cold[i] === "Blizzard" || cold[i] === "Thundersnow") {
            assert.ok(["Heavy snow", "Blizzard", "Thundersnow"].includes(cold[i - 1]), cold[i - 1]);
        }
        if (desert[i] === "Sandstorm") assert.ok(desert[i - 1] === "Overcast" || desert[i - 1] === "Sandstorm");
    }
});

test("true random can jump to severe weather and respects climate, time and preset toggles", () => {
    const settings = { weatherVolatility: "True random" } as const;
    const cold = forecastKinds("FREMENNIK", { ...settings, previewTime: "Day", fantasyWeather: true });
    assert.ok(hasTransition(cold, "Clear", "Blizzard"));
    assert.ok(hasTransition(cold, "Blizzard", "Clear"));
    assert.ok(!cold.includes("Arcane aurora"));
    const coldNight = forecastKinds("FREMENNIK", { ...settings, previewTime: "Night", fantasyWeather: true });
    assert.ok(coldNight.includes("Arcane aurora") && !coldNight.includes("Sun shower") && !coldNight.includes("Hail"));
    const warm = forecastKinds("OVERWORLD", { ...settings, previewTime: "Dawn", fantasyWeather: true });
    assert.ok(hasTransition(warm, "Clear", "Thunderstorm"));
    assert.ok(warm.includes("Sun shower") && warm.includes("Hail"));
    assert.ok(!warm.includes("Arcane aurora") && warm.every(kind => !snowStages.slice(2).includes(kind)));
    const disabled = forecastKinds("OVERWORLD", { ...settings, previewTime: "Dawn", sunShowers: false, hailstorms: false });
    assert.ok(!disabled.includes("Sun shower") && !disabled.includes("Hail"));
    const desert = forecastKinds("DESERT", { ...settings, previewTime: "Night", fantasyWeather: true });
    assert.ok(hasTransition(desert, "Clear", "Sandstorm"));
    assert.ok(desert.every(kind => desertStages.includes(kind) || ["Windy", "Gale", "Dust devils"].includes(kind)));
});

test("walking across the Kharidian boundary immediately clears blocked precipitation and preserves the preset", () => {
    const atmosphere = new WeatherAtmosphere();
    const west = locationAt(3267, 3220);
    const east = locationAt(3268, 3220);
    const options = { ...defaults, previewWeather: "Blizzard", previewTime: "Day" } as const;
    const update = (location: typeof host, now: number, settings = options as WeatherOptions) =>
        atmosphere.update(location, DEFAULT_ENVIRONMENT, settings, now, noon + now);
    const snow = update(west, 0);
    assert.equal(snow.kind, "Blizzard");
    assert.ok(snow.snow > 0);
    const desert = update(east, 16);
    assert.equal(desert.climate, "desert");
    assert.notEqual(desert.kind, "Blizzard");
    assert.equal(desert.snow, 0);
    assert.ok(desert.forecast);
    assert.equal(update(west, 32).kind, "Blizzard");
    assert.equal(update(east, 48, { ...options, regionalLogic: false }).kind, "Blizzard");
});

test("teleporting from the desert to Karamja cannot carry sandstorm dust, wind or fog across", () => {
    const atmosphere = new WeatherAtmosphere();
    const options = { ...defaults, previewWeather: "Sandstorm", previewTime: "Day" } as const;
    const desert = locationAt(3328, 3220);
    const island = locationAt(2918, 3176);
    const dust = atmosphere.update(desert, DEFAULT_ENVIRONMENT, options, 0, noon);
    assert.equal(dust.kind, "Sandstorm");
    assert.ok(dust.dust > 0);
    const arrived = atmosphere.update(island, DEFAULT_ENVIRONMENT, options, 16, noon + 16);
    assert.equal(arrived.climate, "tropical");
    assert.equal(arrived.dust, 0);
    assert.equal(arrived.snow, 0);
    assert.notEqual(arrived.kind, "Sandstorm");
    assert.ok(arrived.windSpeed < 13);
    const unrestricted = atmosphere.update(island, DEFAULT_ENVIRONMENT, { ...options, regionalLogic: false }, 32, noon + 32);
    assert.equal(unrestricted.kind, "Sandstorm");
    assert.ok(unrestricted.dust > 0);
});

test("tropical forecasts stay warm and hurricane eligibility follows regional and extreme settings", () => {
    const settings = { weatherVolatility: "True random", previewTime: "Day", season: "Winter" } as const;
    const tropical = forecastKinds("KARAMJA", settings);
    assert.ok(tropical.includes("Hurricane") && tropical.includes("Heatwave"));
    const incompatible: WeatherKind[] = [...snowStages.slice(2), "Sandstorm", "Diamond dust", "Freezing rain", "Thundersnow"];
    assert.ok(tropical.every(kind => !incompatible.includes(kind)));
    const mild = forecastKinds("KARAMJA", { ...settings, extremeWeather: false });
    assert.ok(!mild.includes("Hurricane") && !mild.includes("Blizzard") && !mild.includes("Thundersnow") && !mild.includes("Gale"));
    const inland = forecastKinds("OVERWORLD", { ...settings, season: "Summer" });
    assert.ok(!inland.includes("Hurricane"));
    const unrestricted = forecastKinds("KARAMJA", { ...settings, regionalLogic: false });
    assert.ok(unrestricted.includes("Blizzard") && unrestricted.includes("Sandstorm"));
});

test("hurricanes, heatwaves and wind presets generate their own effects", () => {
    const island = locationAt(2918, 3176);
    const hurricane = simulate({ previewWeather: "Hurricane" }, island).frame;
    assert.equal(hurricane.kind, "Hurricane");
    assert.ok(hurricane.hurricane! > 0.95 && hurricane.rain > 0.95 && hurricane.windSpeed > 17);
    const blocked = simulate({ previewWeather: "Hurricane", extremeWeather: false }, island).frame;
    assert.notEqual(blocked.kind, "Hurricane");
    assert.equal(blocked.hurricane, 0);
    const heatwave = simulate({ previewWeather: "Heatwave" }, locationAt(3328, 3220)).frame;
    assert.ok(heatwave.heatHaze! > 0.95 && heatwave.temperature > 35);
    const windy = simulate({ previewWeather: "Windy" }).frame;
    const gale = simulate({ previewWeather: "Gale" }).frame;
    assert.ok(windy.windTracers! > 0.4 && gale.windTracers! > windy.windTracers!);
    const hidden = simulate({ previewWeather: "Gale", windTracers: false }).frame;
    assert.equal(hidden.windTracers, 0);
    const dust = simulate({ previewWeather: "Dust devils" }, locationAt(3328, 3220)).frame;
    assert.ok(dust.dustDevils! > 0.95 && dust.dust > 0 && dust.dust < 0.2);
});

test("the expanded roster adds distinct ice, lightning and airborne effects", () => {
    const island = locationAt(2918, 3176);
    const cold = locationAt(2662, 3658);
    const freezing = simulate({ previewWeather: "Freezing rain" }).frame;
    assert.ok(freezing.freezingRain! > 0.95 && freezing.rain > 0.4 && freezing.temperature < 0);
    assert.equal(freezing.snow, 0);
    const diamond = simulate({ previewWeather: "Diamond dust" }, cold).frame;
    assert.ok(diamond.diamondDust! > 0.9);
    assert.equal(diamond.rain + diamond.snow, 0);
    const cloudyIce = simulate({ previewWeather: "Diamond dust", ambientMotes: false }, cold).frame;
    assert.equal(cloudyIce.diamondDust, 0);
    const pollen = simulate({ previewWeather: "Pollen drift", season: "Spring" }).frame;
    assert.ok(pollen.pollen! > 0.8 && pollen.diamondDust === 0);
    const fey = { previewWeather: "Fey lights", fantasyWeather: true } as const;
    assert.ok(simulate({ ...fey, previewTime: "Night" }, island).frame.feyLights! > 0.95);
    assert.equal(simulate({ ...fey, previewTime: "Day" }, island).frame.feyLights, 0);
    assert.equal(simulate({ ...fey, fantasyWeather: false, previewTime: "Night" }, island).frame.feyLights, 0);
    const thundersnow = simulate({ previewWeather: "Thundersnow" }, cold);
    assert.ok(thundersnow.frame.snow > 0.9 && thundersnow.maxFlash > 0.5);
    assert.equal(thundersnow.frame.rain, 0);
});

test("the new forecast types remain seasonal and carry the fantasy opt-in", () => {
    const random = { weatherVolatility: "True random" } as const;
    assert.ok(forecastKinds("OVERWORLD", { ...random, season: "Spring", previewTime: "Day" }).includes("Pollen drift"));
    assert.ok(!forecastKinds("OVERWORLD", { ...random, season: "Winter", previewTime: "Day" }).includes("Pollen drift"));
    const winter = forecastKinds("FREMENNIK", { ...random, season: "Winter", previewTime: "Day" });
    assert.ok(winter.includes("Thundersnow") && winter.includes("Diamond dust") && winter.includes("Freezing rain"));
    const island = forecastKinds("KARAMJA", { ...random, previewTime: "Night", fantasyWeather: true });
    assert.ok(island.includes("Fey lights"));
    assert.ok(!forecastKinds("KARAMJA", { ...random, previewTime: "Night", fantasyWeather: false }).includes("Fey lights"));
});

test("saved volatility choices map to the new forecast modes", () => {
    const settings = new ConfigManager(new EventBus());
    const config = settings.getConfig(WeatherConfig);
    const modes = [["Gradual", "Progressive"], ["Balanced", "Logical random"], ["Wild", "True random"]] as const;
    assert.equal(readWeatherOptions(config).weatherVolatility, "Logical random");
    for (const [saved, mode] of modes) {
        settings.setConfiguration(WeatherConfig.group, "weatherVolatility", saved);
        assert.equal(readWeatherOptions(config).weatherVolatility, mode);
        settings.setConfigValue(WeatherConfig, "weatherVolatility", mode);
        assert.equal(settings.getConfiguration(WeatherConfig.group, "weatherVolatility"), saved);
    }
});

test("sun showers, hail and auroras use the time, intensity and effect settings", () => {
    const shower = simulate({ previewWeather: "Sun shower", previewTime: "Dawn" }).frame;
    assert.ok(shower.rain > 0 && shower.rain < 0.25 && shower.cloud < 0.4);
    assert.ok(shower.rainbow! > 0.8 && shower.rainbow! <= 1);
    assert.equal(simulate({ previewWeather: "Sun shower", previewTime: "Day" }).frame.rainbow, 0);
    assert.equal(simulate({ previewWeather: "Sun shower", previewTime: "Dawn", rainbows: false }).frame.rainbow, 0);

    const hail = simulate({ previewWeather: "Hail" }).frame;
    const reduced = simulate({ previewWeather: "Hail", reducedEffects: true }).frame;
    assert.ok(hail.hail! > 0.7 && hail.hail! <= 1 && hail.rain > 0.3);
    assert.equal(hail.snow, 0);
    assert.ok(reduced.hail! > 0 && reduced.hail! < hail.hail!);
    const disabled = simulate({ previewWeather: "Hail", hailstorms: false }).frame;
    assert.notEqual(disabled.kind, "Hail");
    assert.equal(disabled.hail, 0);

    const auroraOptions = { previewWeather: "Arcane aurora", fantasyWeather: true } as const;
    const night = simulate({ ...auroraOptions, previewTime: "Night" }).frame;
    const dusk = simulate({ ...auroraOptions, previewTime: "Dusk" }).frame;
    const clear = simulate({ previewWeather: "Clear", previewTime: "Night" }).frame;
    assert.ok(night.aurora! > dusk.aurora! && dusk.aurora! > 0);
    assert.deepEqual(night.environment, clear.environment);
    assert.equal(simulate({ ...auroraOptions, previewTime: "Day" }).frame.aurora, 0);
    assert.equal(simulate({ ...auroraOptions, previewTime: "Night", weather: false }).frame.aurora, 0);
    assert.equal(simulate({ ...auroraOptions, previewTime: "Night", auroraLights: false }).frame.aurora, 0);

    const saved = new ConfigManager(new EventBus());
    const config = saved.getConfig(WeatherConfig);
    saved.setConfigValue(WeatherConfig, "previewWeather", "Arcane aurora");
    assert.equal(readWeatherOptions(config).previewWeather, "Automatic");
    saved.setConfigValue(WeatherConfig, "fantasyWeather", true);
    assert.equal(readWeatherOptions(config).previewWeather, "Arcane aurora");
});

test("saved Blizzard and Night have visible effects on the first frame outside", () => {
    const weather = new WeatherAtmosphere();
    const frame = weather.update(host, DEFAULT_ENVIRONMENT, {
        ...defaults, previewWeather: "Blizzard", previewTime: "Night",
    }, 0, noon);
    assert.equal(frame.kind, "Blizzard");
    assert.equal(frame.night, 1);
    assert.ok(frame.snow > 0.24);
    assert.ok(frame.cloud > 0.24);
    assert.ok(frame.moonDirection[1] < 0);
});

test("a lightning strike keeps its sky direction as the camera turns", () => {
    const weather = new WeatherAtmosphere();
    const cameraMatrix = new Float32Array(16);
    cameraMatrix[10] = -1;
    const cameraHost = { ...host, osrsClient: { camera: { cameraMatrix } } };
    const settings = { ...defaults, previewWeather: "Thunderstorm" as const, lightning: true };
    for (let now = 0; now < 15_000; now += 30) {
        const frame = weather.update(cameraHost, DEFAULT_ENVIRONMENT, settings, now, noon + now);
        if (frame.flash < 0.2) continue;
        assert.ok(frame.lightningDirection[2] > 0.55);
        cameraMatrix[10] = 1;
        const turned = weather.update(cameraHost, DEFAULT_ENVIRONMENT, settings, now + 30, noon + now + 30);
        assert.equal(turned.lightningSeed, frame.lightningSeed);
        assert.deepEqual(turned.lightningDirection, frame.lightningDirection);
        return;
    }
    assert.fail("Storm did not produce its first strike");
});

test("wet ground dries and snow accumulates only on exposed terrain", () => {
    const ground = new WeatherGround();
    const span = 8;
    const map = {
        id: 1,
        borderSize: 0,
        heightMapSize: span,
        heightMapData: new Int16Array(span * span * 4),
        getLocalTileSpan: () => span,
        getRenderBaseWorldX: () => 3220,
        getRenderBaseWorldY: () => 3220,
        getGroundMaterial: (plane: number, x: number) => plane === 0
            ? (x === 2 ? HdGroundMaterial.CARPET : HdGroundMaterial.GRASS) : HdGroundMaterial.NONE,
        getTileRenderFlag: (plane: number, x: number) => plane === 1 && x === 1 ? 4 : 0,
    };
    const groundHost = { playerPosUni: [3221, 3220], mapManager: {
        visibleMaps: [map], worldEntityMapIds: new Set<number>(),
    }, osrsClient: { loaderFactory: undefined } };
    const rain = simulate({ previewWeather: "Thunderstorm" }).frame;
    const snow = simulate({ previewWeather: "Blizzard" }).frame;
    const dry = simulate({ previewWeather: "Clear" }).frame;
    const surface = (tileX: number, channel: number) => ground.coverage[
        ((3220 - ground.originZ) * WEATHER_SURFACE_RESOLUTION * WEATHER_SURFACE_SIZE
            + (tileX - ground.originX) * WEATHER_SURFACE_RESOLUTION) * 4 + channel
    ];

    for (let now = 0; now <= 10_000; now += 500) ground.update(groundHost, rain, now);
    const soaked = surface(3220, 0);
    assert.ok(soaked > 50);
    assert.equal(surface(3221, 0), 0);
    assert.equal(surface(3222, 0), 0);
    ground.update(groundHost, dry, 40_000);
    assert.ok(surface(3220, 0) < soaked);

    const settledAt = 340_000;
    for (let now = 40_500; now <= settledAt; now += 500) ground.update(groundHost, snow, now);
    const covered = surface(3220, 1);
    assert.ok(covered > 140);
    assert.equal(surface(3221, 1), 0);
    assert.equal(surface(3222, 1), 0);
    ground.update(groundHost, rain, settledAt + 15_000);
    assert.ok(surface(3220, 1) < covered);
});

test("the day and night cycle changes brightness while preserving base environment data", () => {
    const options = { ...defaults, previewWeather: "Clear" as const, dayNightCycleMinutes: 5 };
    const weather = new WeatherAtmosphere();
    const day = weather.update(host, DEFAULT_ENVIRONMENT, options, 0, noon);
    const night = weather.update(host, DEFAULT_ENVIRONMENT, options, 150_000, noon + 150_000);
    assert.equal(day.hour, 12);
    assert.equal(night.hour, 0);
    assert.equal(day.brightness, 1);
    assert.ok(night.brightness < day.brightness);
    assert.equal(day.environment.fogDepth, night.environment.fogDepth);
    const unlit = simulate({ previewTime: "Night", previewWeather: "Clear", lighting: false }).frame;
    assert.equal(unlit.brightness, 1);
    assert.equal(unlit.environment, DEFAULT_ENVIRONMENT);
});

test("cache roofs and unknown ground shelter individual tiles", () => {
    assert.equal(isSheltered(host, 3220.5, 3220.5, 0), false);
    assert.equal(isSheltered(host, 3221.5, 3220.5, 0), true);
    assert.equal(isSheltered(host, 3199.5, 3220.5, 0), true);
    const underground = new WeatherAtmosphere().update(
        { ...host, playerPosUni: [3220, 9820] }, { ...DEFAULT_ENVIRONMENT, name: "CAVE" },
        { ...defaults, previewTime: "Night", previewWeather: "Thunderstorm" }, 0, noon,
    );
    assert.equal(underground.surface, false);
    assert.equal(underground.kind, "Clear");
    assert.equal(underground.groundFogWeight, 0);
    assert.equal(underground.brightness, 1);
});

test("authored areas determine whether weather reaches off-map skies and covered rooms", () => {
    const options = { ...defaults, previewWeather: "Rain" as const };
    const island = new WeatherAtmosphere().update(
        { ...host, playerPosUni: [2500, 4750] }, DEFAULT_ENVIRONMENT, options, 0, noon,
    );
    assert.equal(island.surface, true);
    assert.ok(island.rain > 0);

    const entrance = new WeatherAtmosphere().update(
        { ...host, playerPosUni: [1288, 1240] }, DEFAULT_ENVIRONMENT, options, 0, noon,
    );
    assert.equal(entrance.surface, false);
    assert.equal(entrance.rain, 0);
    assert.equal(isOutdoorEnvironment("CAVE", 3200, { name: "Unclassified" }), false);
    assert.equal(isOutdoorEnvironment("OVERWORLD", 3200, { name: "Unclassified" }), true);
});

test("malformed stored choices fall back before reaching the simulation", () => {
    const storedConfig = new ConfigManager(new EventBus());
    storedConfig.setConfiguration(WeatherConfig.group, "previewWeather", "Lost preset");
    storedConfig.setConfiguration(WeatherConfig.group, "previewTime", "Lost time");
    storedConfig.setConfigValue(WeatherConfig, "weatherChangeMinutes", 0);
    const options = readWeatherOptions(storedConfig.getConfig(WeatherConfig));
    assert.equal(options.previewWeather, "Automatic");
    assert.equal(options.previewTime, "Automatic");
    assert.equal(options.weatherChangeMinutes, 1);
    assert.ok(Number.isFinite(new WeatherAtmosphere().update(host, DEFAULT_ENVIRONMENT, options, 0, noon).hour));
});
