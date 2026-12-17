import { ConfigGroup, ConfigItem } from "@runelite/client/config/ConfigItem";
import { SCREEN_BRIGHTNESS_MAX, loadScreenBrightness } from "../../../ui/ScreenBrightness";

/** Anti-aliasing modes, as in RuneLite's GPU plugin. */
export enum AntiAliasingMode {
    DISABLED = "disabled",
    FXAA = "fxaa",
    MSAA_2 = "msaa2",
    MSAA_4 = "msaa4",
    MSAA_8 = "msaa8",
    MSAA_16 = "msaa16",
}

/** The renderer backend; the debug panel's Render > Renderer, kept across sessions. */
export enum RendererChoice {
    AUTOMATIC = "auto",
    WEBGL = "webgl",
    WEBGPU = "webgpu",
}

export const MIN_DRAW_DISTANCE = 25;
export const MAX_DRAW_DISTANCE = 160;
/** RuneLite's GPU plugin defaults: 50 tiles, MSAA x2, no fog. */
export const DEFAULT_DRAW_DISTANCE = 50;
export const MAX_FOG_DEPTH = 100;

export const GpuConfig = ConfigGroup("gpu", {
    antiAliasingMode: ConfigItem({
        name: "Anti-aliasing",
        description:
            "Smooths jagged edges in the 3D scene. MSAA is capped at what the graphics card supports. " +
            "Replaces 117 HD's own anti-aliasing while this plugin is on. Until changed here, " +
            "low-end and mobile Performance presets keep it off.",
        warning: "The WebGPU renderer draws every MSAA level as x4.",
        position: 1,
        enum: {
            Disabled: AntiAliasingMode.DISABLED,
            FXAA: AntiAliasingMode.FXAA,
            "MSAA x2": AntiAliasingMode.MSAA_2,
            "MSAA x4": AntiAliasingMode.MSAA_4,
            "MSAA x8": AntiAliasingMode.MSAA_8,
            "MSAA x16": AntiAliasingMode.MSAA_16,
        },
        default: AntiAliasingMode.MSAA_2,
    }),
    drawDistance: ConfigItem({
        name: "Draw distance",
        description: "How far the scene is drawn, in tiles. Above 90 needs 117 HD.",
        position: 2,
        units: " tiles",
        range: { min: MIN_DRAW_DISTANCE, max: MAX_DRAW_DISTANCE },
        default: DEFAULT_DRAW_DISTANCE,
    }),
    fpsLimit: ConfigItem({
        name: "FPS limit",
        description:
            "Caps the frame rate. The browser draws in step with the display (vsync is always on), " +
            "so the rate is never above the display's refresh rate; 0 removes this cap. " +
            "The game's FPS setting and the hidden-tab cap of 30 still apply.",
        position: 3,
        units: " fps",
        range: { min: 0, max: 1000 },
        default: 240,
    }),
    colorBanding: ConfigItem({
        name: "Colour banding",
        description: "Rounds model colours into fewer steps for a retro look. 0 keeps them smooth.",
        position: 4,
        units: "%",
        range: { min: 0, max: 100 },
        default: 0,
    }),
    smoothBanding: ConfigItem({
        name: "Smooth banding",
        description: "Blends colours smoothly across each face. Off keeps the game's own lightness bands.",
        position: 4,
        default: false,
    }),
    renderer: ConfigItem({
        name: "Renderer",
        description: "WebGL or WebGPU. Automatic prefers WebGPU when the browser has it. Takes effect after a reload.",
        position: 5,
        enum: { Automatic: RendererChoice.AUTOMATIC, WebGL: RendererChoice.WEBGL, WebGPU: RendererChoice.WEBGPU },
        default: RendererChoice.AUTOMATIC,
    }),
    brightness: ConfigItem({
        name: "Brightness",
        description: "The Settings tab's Screen brightness (0 darkest, 100 brightest).",
        position: 6,
        range: { min: 0, max: SCREEN_BRIGHTNESS_MAX },
        default: loadScreenBrightness(),
    }),
    fogDepth: ConfigItem({
        name: "Fog depth",
        description:
            "Distance from the edge of the drawn scene the fog starts, in tiles. 0 is no fog. Until this " +
            "is set, an older fog choice or the Performance preset's fog applies.",
        position: 7,
        units: " tiles",
        range: { min: 0, max: MAX_FOG_DEPTH },
        default: 0,
    }),
    // The fog settings before "Fog depth". No longer shown; a saved choice still applies until
    // Fog depth is set.
    autoFog: ConfigItem({
        name: "Dynamic fog",
        hidden: true,
        default: true,
    }),
    fogStart: ConfigItem({
        name: "Fog start",
        hidden: true,
        units: "%",
        range: { min: 0, max: 100 },
        default: 85,
    }),
    manualFogStart: ConfigItem({
        name: "Manual fog start",
        hidden: true,
        units: " tiles",
        range: { min: 0, max: 400 },
        default: 24,
    }),
    skyColor: ConfigItem({
        name: "Sky colour",
        description: "Overrides the area's sky and fog colour once picked; the debug panel's Sky.",
        position: 10,
        color: true,
        default: 0,
    }),
});
