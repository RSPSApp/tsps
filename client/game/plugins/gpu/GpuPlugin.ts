import { ConfigChanged } from "@runelite/api/events";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { Plugin, type PluginDescriptor } from "@runelite/client/plugins/Plugin";
import { CLIENT_TOKEN, inject } from "@runelite/client/plugins/PluginInjector";
import type { OsrsClient } from "../../OsrsClient";
import {
    getPerformancePolicy,
    subscribePerformancePolicy,
} from "../../performance/PerformancePolicy";
import { AntiAliasingMode, DEFAULT_DRAW_DISTANCE, GpuConfig, MAX_DRAW_DISTANCE, MAX_FOG_DEPTH, MIN_DRAW_DISTANCE } from "./GpuConfig";

/** What the renderers apply while the plugin is on. */
export interface GpuSettings {
    /** MSAA sample count asked for: 0 for none, else 2, 4, 8 or 16. */
    msaaSamples: number;
    fxaa: boolean;
    /** Draw distance in tiles. */
    drawDistance: number;
    /** Frame-rate cap; 0 for none. */
    fpsLimit: number;
    /** The shaders' u_colorBanding: 255 is smooth, lower rounds colours into fewer steps. */
    colorBanding: number;
    /** Interpolate RGB between vertices instead of the native per-pixel palette lookup. */
    smoothBanding: boolean;
    /** Fog start follows the draw distance (autoFogDepthFactor) or sits at fogDepth tiles. */
    autoFogDepth: boolean;
    autoFogDepthFactor: number;
    fogDepth: number;
    /** "Fog depth" is 0: no fog is drawn at all, as RuneLite's GPU plugin at 0. */
    fogOff: boolean;
    /** These are the user's choices, so the mobile profile's distance caps must not lower them. */
    overrideDeviceCaps: boolean;
}

const MSAA_SAMPLES: Readonly<Record<string, number>> = {
    [AntiAliasingMode.MSAA_2]: 2,
    [AntiAliasingMode.MSAA_4]: 4,
    [AntiAliasingMode.MSAA_8]: 8,
    [AntiAliasingMode.MSAA_16]: 16,
};

const clamp = (value: number, min: number, max: number) =>
    Math.max(min, Math.min(max, Number.isFinite(value) ? value : min));

/**
 * What a profile that never touched the GPU settings gets. On an ordinary desktop (the "high"
 * preset) these are RuneLite's GPU defaults: 50 tiles, MSAA x2, no fog. A handheld High keeps
 * the 50 tiles and no fog but takes the preset's no-MSAA cap. Weaker presets keep their own:
 * no anti-aliasing, the client's draw distance under the preset's cap, and fog over the last
 * part of a short view (no fog depth: the preset's share of the capped distance).
 */
export function freshGpuDefaults(
    policy: { preset: string; sceneMsaaSamples: number; autoFogDepthFactor: number },
    clientDrawDistance: number,
): { antiAliasingMode: AntiAliasingMode; drawDistance: number; fogDepth: number | undefined } {
    if (policy.preset === "high" || policy.preset === "ultra") {
        return {
            antiAliasingMode: policy.sceneMsaaSamples > 0 ? AntiAliasingMode.MSAA_2 : AntiAliasingMode.DISABLED,
            // A distance chosen elsewhere in the client (above its 25 minimum) is a choice.
            drawDistance: clientDrawDistance > MIN_DRAW_DISTANCE ? clientDrawDistance : DEFAULT_DRAW_DISTANCE,
            fogDepth: 0,
        };
    }
    return {
        antiAliasingMode: policy.sceneMsaaSamples > 0 ? AntiAliasingMode.MSAA_2 : AntiAliasingMode.DISABLED,
        drawDistance: clientDrawDistance,
        fogDepth: undefined,
    };
}

/** Reads the config into what the renderers apply. */
export function resolveGpuSettings(config: {
    antiAliasingMode: string;
    drawDistance: number;
    fpsLimit: number;
    colorBanding: number;
    /** RuneLite's fog depth: tiles in from the edge of the view; 0 is none. Wins when given. */
    fogDepth?: number;
    smoothBanding?: boolean;
    autoFog: boolean;
    fogStart: number;
    manualFogStart: number;
}, overrideDeviceCaps = true): GpuSettings {
    const drawDistance = clamp(config.drawDistance | 0, MIN_DRAW_DISTANCE, MAX_DRAW_DISTANCE);
    // The shaders fade from a start, in tiles out from the player, to the draw distance. A start
    // at the draw distance is no fog.
    const fog = config.fogDepth === undefined
        ? {
            autoFogDepth: config.autoFog,
            autoFogDepthFactor: clamp(config.fogStart, 0, 100) / 100,
            fogDepth: clamp(config.manualFogStart, 0, 400),
            fogOff: false,
        }
        : {
            autoFogDepth: false,
            autoFogDepthFactor: 1,
            fogDepth: Math.max(0, drawDistance - clamp(config.fogDepth | 0, 0, MAX_FOG_DEPTH)),
            // A start at the draw distance would still fade the outermost tile.
            fogOff: (config.fogDepth | 0) <= 0,
        };
    return {
        msaaSamples: MSAA_SAMPLES[config.antiAliasingMode] ?? 0,
        fxaa: config.antiAliasingMode === AntiAliasingMode.FXAA,
        drawDistance,
        fpsLimit: clamp(config.fpsLimit | 0, 0, 1000),
        // The same mapping as the dev panel's Color Banding slider.
        colorBanding: 255 - clamp(config.colorBanding | 0, 0, 100) * 2,
        smoothBanding: !!config.smoothBanding,
        ...fog,
        overrideDeviceCaps,
    };
}

/**
 * RuneLite's GPU plugin: anti-aliasing (FXAA or MSAA x2 to x16), draw distance, an FPS cap
 * and colour banding, kept across sessions. While it is on, its settings replace the
 * renderer's defaults and the browser quality profile's; the renderers ask `gpuSettings()` each
 * frame, so changes apply straight away on WebGL and WebGPU alike.
 */
export class GpuPlugin extends Plugin {
    static descriptor: PluginDescriptor = {
        name: "GPU",
        description: "Anti-aliasing, draw distance, FPS limit and other graphics settings.",
        tags: ["gpu", "graphics", "anti-aliasing", "msaa", "fxaa", "draw distance", "fps", "banding"],
        enabledByDefault: false,
        configKey: "gpuplugin",
    };

    static config = GpuConfig;

    private readonly configManager = inject(ConfigManager);
    private readonly client = inject<OsrsClient>(CLIENT_TOKEN);
    private current: GpuSettings;
    private unsubscribePolicy?: () => void;

    constructor() {
        super();
        this.current = this.readConfig();
    }

    /** Config events only reach a started plugin, so pick up changes made while it was off. */
    protected override async startUp(): Promise<void> {
        this.current = this.readConfig();
        // Preset changes alter the GPU defaults (AA, draw distance, FPS, banding, fog).
        this.unsubscribePolicy?.();
        this.unsubscribePolicy = subscribePerformancePolicy(() => {
            this.current = this.readConfig();
        });
        // Brightness is one setting: the Settings slider's value wins, and this option follows it.
        this.mirrorBrightness(this.client.getScreenBrightness());
        this.client.screenBrightnessListener = (value) => this.mirrorBrightness(value);
        this.applySkyColor();
    }

    protected override async shutDown(): Promise<void> {
        this.unsubscribePolicy?.();
        this.unsubscribePolicy = undefined;
        this.client.screenBrightnessListener = undefined;
    }

    private mirrorBrightness(value: number): void {
        this.configManager.setConfigValue(GpuConfig, "brightness", value);
    }

    onConfigChanged(event: ConfigChanged): void {
        if (event.getGroup() !== GpuConfig.group) return;
        this.current = this.readConfig();
        if (event.getKey() === "brightness") {
            this.client.applyScreenBrightness(this.configManager.getConfig(GpuConfig).brightness());
        }
        if (event.getKey() === "skyColor") this.applySkyColor();
    }

    private applySkyColor(): void {
        const renderer = this.client.renderer as {
            setSkyColor?: (r: number, g: number, b: number, explicit?: boolean) => void;
            clearSkyColorOverride?: () => void;
        } | undefined;
        if (this.configManager.getConfiguration(GpuConfig.group, "skyColor") === undefined) {
            renderer?.clearSkyColorOverride?.();
            return;
        }
        const color = this.configManager.getConfig(GpuConfig).skyColor() >>> 0;
        renderer?.setSkyColor?.((color >>> 16) & 0xff, (color >>> 8) & 0xff, color & 0xff, true);
    }

    /** The settings to apply while the GPU plugin is on. Explicit plugin choices win. */
    gpuSettings(): GpuSettings | undefined {
        return this.isEnabled() ? this.current : undefined;
    }

    private readConfig(): GpuSettings {
        const config = this.configManager.getConfig(GpuConfig);
        const policy = getPerformancePolicy();
        const stored = (key: string) =>
            this.configManager.getConfiguration(GpuConfig.group, key) !== undefined;

        const fresh = freshGpuDefaults(policy, this.client.renderDistance);
        const antiAliasingMode = stored("antiAliasingMode") ? config.antiAliasingMode() : fresh.antiAliasingMode;
        const drawDistance = policy.explicitDrawDistance
            ?? (stored("drawDistance") ? config.drawDistance() : fresh.drawDistance);
        const fpsLimit = policy.explicitFpsLimit
            ?? (stored("fpsLimit") ? config.fpsLimit() : policy.fpsLimit ?? config.fpsLimit());
        const colorBanding = stored("colorBanding")
            ? config.colorBanding()
            : policy.colorBanding === 255 ? 0 : 100;
        // "Fog depth" once set; else a fog choice saved under the older settings; else the default.
        const legacyFog = stored("autoFog") || stored("fogStart") || stored("manualFogStart");
        const fogDepth = stored("fogDepth") ? config.fogDepth() : legacyFog ? undefined : fresh.fogDepth;
        const fogStart = stored("fogStart") ? config.fogStart() : policy.autoFogDepthFactor * 100;
        return resolveGpuSettings({
            antiAliasingMode,
            drawDistance,
            fpsLimit,
            colorBanding,
            fogDepth,
            smoothBanding: config.smoothBanding(),
            autoFog: stored("autoFog") ? config.autoFog() : true,
            fogStart,
            manualFogStart: config.manualFogStart(),
        }, stored("drawDistance") || policy.explicitDrawDistance !== null ||
            this.client.renderDistance > MIN_DRAW_DISTANCE);
    }
}
