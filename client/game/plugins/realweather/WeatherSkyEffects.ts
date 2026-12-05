import type { AtmosphereFrame } from "./WeatherAtmosphere";
import type { WeatherOptions, WeatherSeason } from "./WeatherConfig";

const AURORA_COOLNESS: Record<WeatherSeason, number> = {
    Spring: 0.42,
    Summer: 0.15,
    Autumn: 0.32,
    Winter: 0.94,
};

/** Pack rainbow intensity, aurora intensity, curtain phase, and seasonal palette. */
export function writeWeatherSkyEffects(
    uniforms: Float32Array, offset: number, frame: AtmosphereFrame, options: WeatherOptions, now: number,
): void {
    const intensity = frame.surface && options.weather ? options.skyEffectIntensity : 0;
    uniforms[offset] = options.rainbows ? (frame.rainbow ?? 0) * intensity : 0;
    uniforms[offset + 1] = options.auroraLights ? (frame.aurora ?? 0) * intensity : 0;
    uniforms[offset + 2] = options.reducedEffects ? 0 : now * 0.00012;
    uniforms[offset + 3] = AURORA_COOLNESS[frame.season];
}
