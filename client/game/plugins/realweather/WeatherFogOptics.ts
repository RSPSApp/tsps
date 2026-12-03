import type { AtmosphereFrame } from "./WeatherAtmosphere";
import type { WeatherOptions } from "./WeatherConfig";

type FogColor = readonly [number, number, number];
const DAY: FogColor = [0.68, 0.72, 0.75];
const NIGHT: FogColor = [0.26, 0.32, 0.41];
const TWILIGHT: FogColor = [0.72, 0.65, 0.59];

/** Both scene compositors use the same eye-space extinction curve. */
const AIR_FOG_TRANSMITTANCE = `
    travel = max(0.0, travel - 7.0);
    // Keep depth cues in an extended view while letting the same fog reach its horizon.
    travel = travel * mix(1.0, 0.66, smoothstep(80.0, 240.0, horizon));
    return exp(-travel * density * mix(0.18, 1.0, smoothstep(5.0, 24.0, travel)));
`;

export const AIR_FOG_WGSL = `
fn airFogTransmittance(distance: f32, density: f32, horizon: f32) -> f32 {
    var travel = distance;
    ${AIR_FOG_TRANSMITTANCE}
}
`;

export const AIR_FOG_GLSL = `
float airFogTransmittance(float travel, float density, float horizon) {
    ${AIR_FOG_TRANSMITTANCE}
}
`;

/** Real Weather controls outdoor ground mist whenever its weather effects are active. */
export function weatherOwnsSurfaceFog(options: WeatherOptions | undefined): boolean {
    return options?.weather === true;
}

export function weatherFogColor(
    frame: Pick<AtmosphereFrame, "night" | "twilight"> & Partial<Pick<AtmosphereFrame, "dust" | "stormShade">>,
    options: Pick<WeatherOptions, "lighting" | "fogTint">,
    linear: boolean,
    filmicExposure = 0,
): readonly number[] {
    const night = options.lighting ? frame.night : 0;
    const twilight = options.lighting ? frame.twilight * 0.2 : 0;
    const clearTint = options.fogTint ?? DAY.map((day, i) => {
        const light = day + (NIGHT[i] - day) * night;
        return light + (TWILIGHT[i] - light) * twilight;
    });
    const sand = [0.76, 0.60, 0.40];
    const dust = frame.dust ?? 0;
    const fade = 1 - (frame.stormShade ?? 0) * 0.44;
    const tint = clearTint.map((color, i) => (color * (1 - dust) + sand[i] * dust * (1 - night * 0.52)) * fade);
    return weatherColorForScene(tint, linear, filmicExposure);
}

/** Convert a display palette to the scene target's transfer space. */
export function weatherColorForScene(
    color: readonly number[], linear: boolean, filmicExposure = 0,
): readonly number[] {
    if (!linear) return color;
    return color.map(component => {
        const displayLinear = Math.max(0, component) ** 2.2;
        if (filmicExposure <= 0) return displayLinear;
        // Match the display palette under ACES before the user's 117 HD color grade.
        const y = Math.min(0.999, displayLinear);
        const a = 2.51 - 2.43 * y, b = 0.03 - 0.59 * y, c = 0.14 * y;
        return (Math.sqrt(b * b + 4 * a * c) - b) / (2 * a * filmicExposure);
    });
}
