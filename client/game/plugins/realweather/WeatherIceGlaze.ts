import type { AtmosphereFrame } from "./WeatherAtmosphere";
import type { WeatherOptions } from "./WeatherConfig";

export function weatherIceGlaze(
    frame: Pick<AtmosphereFrame, "freezingRain" | "surface">,
    options: Pick<WeatherOptions, "weather" | "iceGlaze">,
): number {
    return frame.surface && options.weather && options.iceGlaze ? frame.freezingRain ?? 0 : 0;
}
