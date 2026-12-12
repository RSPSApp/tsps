import type { VisualEnvironment } from "../../../../common/cache/VisualEnvironment";

/** cR.I initializes the native FTW palette when the graphics profile loads. */
export const HDOS_PALETTE_GAMMA = 0.7;

/** FyW's recovered constructor defaults, before brightness and region-specific updates. */
export const HDOS_ENVIRONMENT_DEFAULTS: Omit<VisualEnvironment, "regionId"> = {
    lightColor: 0xffffff,
    ambient: 1.15234375,
    diffuse: 0.69921875,
    negativeDiffuse: 1.19921875,
    sun: [-50, -60, -50],
    fogColor: 0xc8c0a8,
    fogDepthScale: 1,
    fogDistance: 0,
};
