import type { AtmosphereFrame } from "./WeatherAtmosphere";
import type { WeatherOptions } from "./WeatherConfig";

type DistortionFrame = Pick<AtmosphereFrame, "outdoor" | "heatHaze" | "hurricane" | "windDirection" | "windTravel">;
type DistortionOptions = Pick<WeatherOptions, "weather" | "weatherDistortion" | "distortionStrength" | "reducedEffects">;

export function writeWeatherDistortion(
    uniforms: Float32Array, offset: number, frame: DistortionFrame, options: DistortionOptions,
    cameraToWorld: ArrayLike<number>,
): void {
    const strength = frame.outdoor && options.weather && options.weatherDistortion && !options.reducedEffects
        ? options.distortionStrength : 0;
    uniforms[offset] = strength * (frame.heatHaze ?? 0);
    uniforms[offset + 1] = strength * (frame.hurricane ?? 0);
    if (uniforms[offset + 1] > 0) {
        const [windX, windZ] = frame.windDirection;
        uniforms[offset + 2] = windX * cameraToWorld[0] + windZ * cameraToWorld[2];
        uniforms[offset + 3] = frame.windTravel * 3.1;
    } else {
        uniforms[offset + 2] = 0;
        uniforms[offset + 3] = 0;
    }
}
