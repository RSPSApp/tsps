import assert from "node:assert/strict";
import { test } from "node:test";
import { weatherIceGlaze } from "../game/plugins/realweather/WeatherIceGlaze";

test("freezing rain carries its blended strength into the surface pass only while glaze is enabled", () => {
    const frame = { surface: true, freezingRain: 0.42 };
    const options = { weather: true, iceGlaze: true };
    assert.equal(weatherIceGlaze(frame, options), 0.42);
    assert.equal(weatherIceGlaze(frame, { ...options, iceGlaze: false }), 0);
    assert.equal(weatherIceGlaze(frame, { ...options, weather: false }), 0);
    assert.equal(weatherIceGlaze({ ...frame, surface: false }, options), 0);
    assert.equal(weatherIceGlaze({ surface: true }, options), 0);
});
