import { ConfigGroup, ConfigItem } from "@runelite/client/config/ConfigItem";

/** The saved graphics preset. Auto resolves from the device; the rest are explicit. */
export enum PerformanceMode {
    AUTO = "auto",
    MINIMUM = "minimum",
    LOW = "low",
    MEDIUM = "medium",
    HIGH = "high",
    ULTRA = "ultra",
}

/** True when the active client renderer is WebGPU; used to mark scene resolution unsupported. */
export function isWebGPURendererActive(): boolean {
    try {
        return (globalThis as any)?.__osrsClient?.renderer?.type === "webgpu";
    } catch {
        return false;
    }
}

/**
 * One place for every low-end switch. The old Low-end Device plugin is migrated into `mode`
 * (see PerformancePolicy); the old GPU draw-distance/FPS/AA settings remain explicit
 * overrides when the GPU plugin is on.
 */
export const PerformanceConfig = ConfigGroup("performance", {
    mode: ConfigItem({
        name: "Graphics preset",
        description:
            "Auto picks a profile from the device, its GPU limits, a small startup probe and this " +
            "device's saved history. Minimum is for the smallest phones; Low keeps half resolution, " +
            "one render worker and 30 FPS, and on a phone draws at no more than twice the CSS " +
            "resolution (softer text, less GPU work); Medium is balanced; High is for flagship " +
            "phones and laptops; Ultra is for discrete-GPU desktops. Phone/tablet memory caps still " +
            "apply on every preset. Changing the worker count, cache budgets or map-building mode " +
            "needs a reload; scene resolution, draw distance, FPS, AA and HUD limits apply immediately.",
        position: 1,
        enum: {
            Auto: PerformanceMode.AUTO,
            Minimum: PerformanceMode.MINIMUM,
            Low: PerformanceMode.LOW,
            Medium: PerformanceMode.MEDIUM,
            High: PerformanceMode.HIGH,
            Ultra: PerformanceMode.ULTRA,
        },
        default: PerformanceMode.AUTO,
    }),
    sceneResolution: ConfigItem({
        name: "Scene resolution",
        description:
            "Override the preset's 3D resolution (50-100%). 0 follows the preset. The UI stays sharp. " +
            "WebGL only: the WebGPU renderer has no scene-resolution scaling yet.",
        position: 2,
        units: "%",
        range: { min: 0, max: 100 },
        step: 5,
        default: 0,
        disabled: isWebGPURendererActive,
        disabledReason:
            "Unsupported by the WebGPU renderer. Use WebGL for scene-resolution scaling; " +
            "WebGPU support is follow-up work.",
    }),
    drawDistance: ConfigItem({
        name: "Draw distance",
        description:
            "Override the preset's draw-distance cap, in tiles. 0 follows the preset. The hard range " +
            "is 25-160; above 90 needs 117 HD.",
        position: 3,
        units: " tiles",
        range: { min: 0, max: 160 },
        step: 5,
        default: 0,
    }),
    fpsLimit: ConfigItem({
        name: "FPS limit",
        description:
            "Override the preset's frame-rate cap. -1 follows the preset, 0 removes the preset cap " +
            "(the game's FPS setting and hidden-tab cap still apply).",
        position: 4,
        units: " fps",
        range: { min: -1, max: 1000 },
        step: 1,
        default: -1,
    }),
    displayFps: ConfigItem({
        name: "Display FPS",
        description:
            "Shows the frame rate at the top right of the game. The ::displayfps command switches " +
            "this as well.",
        position: 5,
        default: false,
    }),
});

export type PerformanceConfigValues = {
    mode: PerformanceMode;
    sceneResolution: number;
    drawDistance: number;
    fpsLimit: number;
    displayFps: boolean;
};
