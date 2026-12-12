import type { AtmosphereFrame } from "../realweather/WeatherAtmosphere";

/** Real Weather draws the sky, but HD still needs its celestial lights for water reflections. */
export function writeWeatherSkyReflections(data: Float32Array, weather: AtmosphereFrame, legacyLightning: number): void {
    const { sunDirection: sun, moonDirection: moon } = weather;
    const transmission = 1 - 0.78 * weather.cloud;
    const glare = (1 - weather.night) * transmission;
    const moonlight = weather.night * transmission;
    data.fill(0);
    // HD sky directions are Y-up. A negative visibility flag enables reflections only.
    data.set([sun[0], -sun[1], sun[2], -1], 0);
    data.set([moon[0], -moon[1], moon[2], weather.moonPhase], 4);
    data.set([glare, glare * 0.68, glare * 0.38, 0], 16);
    data.set([moonlight * 0.38, moonlight * 0.60, moonlight, 1], 20);
    // HD still uses this flash for scene lighting, fog and water.
    data[47] = legacyLightning;
}
