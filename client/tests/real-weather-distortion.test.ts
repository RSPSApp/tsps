import assert from "node:assert/strict";
import { test } from "node:test";
import { writeWeatherDistortion } from "../game/plugins/realweather/WeatherDistortion";

test("scene distortion honors reduced effects, shelter and the strength setting", () => {
    const frame = { outdoor: true, heatHaze: 0.25, hurricane: 0.8, windDirection: [0, -1], windTravel: 7 } as const;
    const options = { weather: true, weatherDistortion: true, distortionStrength: 0.5, reducedEffects: false };
    const camera = [0, 0, 1];
    const uniforms = new Float32Array(8).fill(9);
    writeWeatherDistortion(uniforms, 4, frame, options, camera);
    assert.deepEqual([...uniforms], [9, 9, 9, 9, 0.125, Math.fround(0.4), -1, Math.fround(21.7)]);

    const disabledSettings = [
        { reducedEffects: true },
        { weatherDistortion: false },
        { distortionStrength: 0 },
        { weather: false },
    ];
    for (const settings of disabledSettings) {
        writeWeatherDistortion(uniforms, 4, frame, { ...options, ...settings }, camera);
        assert.deepEqual([...uniforms.slice(4)], [0, 0, 0, 0]);
    }
    writeWeatherDistortion(uniforms, 4, { ...frame, outdoor: false }, options, camera);
    assert.deepEqual([...uniforms.slice(4)], [0, 0, 0, 0]);
});
