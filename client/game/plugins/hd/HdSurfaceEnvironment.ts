import type { HdEnvironment } from "./HdEnvironment";
import { srgbChannelToLinear } from "./HdSky";

export const HD_SURFACE_ENVIRONMENT_VECTORS = 3;
export const HD_SURFACE_ENVIRONMENT_FLOATS = HD_SURFACE_ENVIRONMENT_VECTORS * 4;

const WHITE = [1, 1, 1];
const BLACK = [0, 0, 0];

/** Writes water tint and override flag, caustic color and strength, then underglow color and strength. */
export function writeHdSurfaceEnvironment(
    target: Float32Array, offset: number, environment: HdEnvironment, useLighting: boolean,
): void {
    const water = environment.waterColor;
    const hasCaustics = useLighting && (environment.isUnderwater || environment.waterCausticsColor !== undefined
        || environment.waterCausticsStrength !== undefined);
    const caustics = hasCaustics ? environment.waterCausticsColor ?? environment.directionalColor : WHITE;
    const underglow = useLighting ? environment.underglowColor ?? BLACK : BLACK;
    for (let i = 0; i < 3; i++) {
        target[offset + i] = srgbChannelToLinear(water?.[i] ?? 0);
        target[offset + 4 + i] = srgbChannelToLinear(caustics[i]);
        target[offset + 8 + i] = srgbChannelToLinear(underglow[i]);
    }
    target[offset + 3] = Number(water !== undefined);
    target[offset + 7] = hasCaustics ? environment.waterCausticsStrength ?? environment.lightStrength : 1;
    target[offset + 11] = useLighting ? environment.underglowStrength ?? 0 : 0;
}

export function resolveHdSceneCausticsLayer(environment: HdEnvironment, enabled: boolean, layer: number): number {
    return enabled && environment.isUnderwater ? layer : 0;
}
