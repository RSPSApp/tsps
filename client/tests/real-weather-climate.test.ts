import assert from "node:assert/strict";
import { test } from "node:test";
import { packTemplateChunk } from "../common/instance/InstanceTypes";
import {
    climateAt, regionAllowsWeather, sourceWeatherPosition, squareClimateAt, TEMPERATE_CLIMATE,
} from "../game/plugins/realweather/WeatherClimate";
import type { WeatherKind } from "../game/plugins/realweather/WeatherConfig";

test("the atlas classifies landmarks independently of the renderer's lighting environment", () => {
    const landmarks = [
        ["Lumbridge Castle", 3220, 3220, "temperate"],
        ["Varrock square", 3212, 3424, "temperate"],
        ["Digsite", 3360, 3379, "temperate"],
        ["Lumbridge Swamp", 3187, 3165, "marsh"],
        ["Canifis", 3493, 3485, "marsh"],
        ["Rellekka", 2662, 3658, "cold"],
        ["White Wolf Mountain", 2846, 3499, "cold"],
        ["Catherby", 2792, 3414, "coastal"],
        ["Port Sarim", 3038, 3192, "coastal"],
        ["Port Phasmatys", 3702, 3503, "coastal"],
        ["Port Khazard", 2674, 3144, "coastal"],
        ["Al Kharid bank", 3269, 3167, "desert"],
        ["Al Kharid mine", 3300, 3299, "desert"],
        ["Emir's Arena", 3315, 3235, "desert"],
        ["Shantay Pass", 3304, 3116, "desert"],
        ["Pollnivneach", 3358, 2972, "desert"],
        ["Nardah", 3428, 2915, "desert"],
        ["Sophanem", 3304, 2766, "desert"],
        ["Menaphos", 3212, 2772, "desert"],
        ["Ruins of Unkah", 3148, 2843, "desert"],
        ["Uzer", 3477, 3089, "desert"],
        ["Musa Point", 2954, 3158, "tropical"],
        ["Brimhaven", 2760, 3238, "tropical"],
        ["Shilo Village", 2834, 2951, "tropical"],
        ["Tai Bwo Wannai", 2804, 3085, "tropical"],
        ["Karamja Shipyard", 3001, 3032, "tropical"],
        ["Ape Atoll", 2803, 2706, "tropical"],
        ["Mos Le'Harmless", 3671, 2931, "tropical"],
    ] as const;
    for (const [landmark, x, z, climate] of landmarks) {
        assert.equal(climateAt("", x, z).name, climate, landmark);
        assert.equal(climateAt("OVERWORLD", x, z).name, climate, landmark);
    }
    assert.equal(climateAt("KARAMJA", 2674, 3144).name, "coastal");
    assert.equal(climateAt("KHARIDIAN_DESERT", 3220, 3220).name, "temperate");
});

test("the toll gate divides two climates inside one map square", () => {
    assert.equal(climateAt("", 3267.9, 3227).name, "temperate");
    assert.equal(climateAt("", 3268, 3227).name, "desert");
    assert.equal(squareClimateAt(3268, 3227), undefined);
    assert.equal(squareClimateAt(3220, 3220), TEMPERATE_CLIMATE);
    assert.equal(squareClimateAt(3300, 2900)?.name, "desert");
});

test("weather eligibility follows the mapped climate", () => {
    const winterWeather: WeatherKind[] = [
        "Light snow", "Snow", "Heavy snow", "Blizzard", "Hail", "Arcane aurora", "Freezing rain", "Diamond dust", "Thundersnow",
    ];
    for (const kind of winterWeather) {
        assert.ok(regionAllowsWeather("temperate", kind), kind);
        assert.ok(regionAllowsWeather("cold", kind), kind);
        assert.ok(!regionAllowsWeather("tropical", kind), kind);
        assert.ok(!regionAllowsWeather("desert", kind), kind);
    }
    for (const kind of ["Sandstorm", "Dust devils"] as const) {
        assert.ok(regionAllowsWeather("desert", kind), kind);
        assert.ok(!regionAllowsWeather("tropical", kind), kind);
        assert.ok(!regionAllowsWeather("temperate", kind), kind);
    }
    assert.ok(regionAllowsWeather("coastal", "Hurricane"));
    assert.ok(regionAllowsWeather("tropical", "Hurricane"));
    assert.ok(!regionAllowsWeather("temperate", "Hurricane"));
    assert.ok(!regionAllowsWeather("desert", "Hurricane"));
    assert.ok(regionAllowsWeather("marsh", "Fey lights") && regionAllowsWeather("tropical", "Fey lights"));
    assert.ok(!regionAllowsWeather("temperate", "Fey lights") && !regionAllowsWeather("cold", "Fey lights"));
    assert.ok(regionAllowsWeather("temperate", "Pollen drift") && regionAllowsWeather("tropical", "Pollen drift"));
    assert.ok(!regionAllowsWeather("desert", "Pollen drift") && !regionAllowsWeather("cold", "Pollen drift"));
    assert.ok(regionAllowsWeather("temperate", "Heatwave"));
    assert.ok(!regionAllowsWeather("cold", "Heatwave"));
    for (const kind of ["Rain", "Windy", "Gale"] as const) {
        assert.ok(regionAllowsWeather("tropical", kind), kind);
        assert.ok(regionAllowsWeather("desert", kind), kind);
    }
});

test("the visible instance plane maps each rotated tile back to its source climate", () => {
    const originX = 5000;
    const originZ = 6000;
    const templateChunks: number[][][] = [[[]], [[]]];
    const host = {
        instanceActive: true,
        instanceTemplateChunks: templateChunks,
        instanceRegionX: originX / 8 + 6,
        instanceRegionY: originZ / 8 + 6,
    };
    templateChunks[0][0][0] = packTemplateChunk(0, 2954 >> 3, 3158 >> 3, 0);
    const temperateTiles = [[3, 3], [3, 4], [4, 4], [4, 3]];
    for (const [rotation, [localX, localZ]] of temperateTiles.entries()) {
        templateChunks[1][0][0] = packTemplateChunk(2, 3267 >> 3, 3227 >> 3, rotation);
        assert.deepEqual(sourceWeatherPosition(host, originX + localX, originZ + localZ, 1), [3267, 3227]);
    }
    templateChunks[1][0][0] = packTemplateChunk(2, 3267 >> 3, 3227 >> 3, 1);
    assert.equal(climateAt("", ...sourceWeatherPosition(host, originX + 3, originZ + 3, 1)).name, "desert");
    assert.equal(climateAt("", ...sourceWeatherPosition(host, originX + 3, originZ + 4, 1)).name, "temperate");
    assert.equal(climateAt("", ...sourceWeatherPosition(host, originX + 3, originZ + 4, 0)).name, "tropical");
    assert.deepEqual(sourceWeatherPosition(host, originX + 3, originZ + 4, 2), [3267, 3227]);
    assert.deepEqual(sourceWeatherPosition(host, originX + 10, originZ + 4, 1), [originX + 10, originZ + 4]);
    assert.deepEqual(sourceWeatherPosition({}, 3267.9, 3227, 0), [3267.9, 3227]);
});
