import type { SceneryFog, ScenerySettings } from "../game/plugins/ScenePresentation";
import { clamp } from "../common/utils/MathUtil";

export const MOBILE_ADAPTIVE_RENDER_DISTANCE_BUSY = 10;
export const MOBILE_ADAPTIVE_RENDER_DISTANCE_HEAVY = 8;

type EffectiveRenderDistanceOptions = {
    baseRenderDistance: number;
    currentEffectiveRenderDistance: number;
    isTouchDevice: boolean;
    mobilePressure: number;
    triangles: number;
    batches: number;
};

type FogRangeOptions = {
    renderDistance: number;
    autoFogDepth: boolean;
    autoFogDepthFactor: number;
    manualFogDepth: number;
    hd?: boolean;
    sceneryFog?: SceneryFog;
    /** False draws no fog at all, as the native client. Left out, the stock fog applies. */
    fogEnabled?: boolean;
};

export function resolveTerrainCutoff(renderDistance: number, fogEnd: number, fogHeight = 0): number {
    return fogEnd > 0 && fogHeight <= 0 ? Math.min(renderDistance, fogEnd) : renderDistance;
}

export function resolveNextEffectiveRenderDistanceTiles(
    options: EffectiveRenderDistanceOptions,
): number {
    const base = clamp(options.baseRenderDistance | 0, 25, 90);
    if (!options.isTouchDevice) {
        return base;
    }

    let target = base;

    if (options.mobilePressure >= 1 || options.triangles >= 1_000_000 || options.batches >= 900) {
        target = Math.min(target, MOBILE_ADAPTIVE_RENDER_DISTANCE_BUSY);
    }
    if (options.mobilePressure >= 2 || options.triangles >= 1_350_000 || options.batches >= 1200) {
        target = Math.min(target, MOBILE_ADAPTIVE_RENDER_DISTANCE_HEAVY);
    }

    const floor = Math.max(4, Math.min(8, base));
    target = Math.max(floor, Math.min(base, target));

    const seededCurrent =
        (options.currentEffectiveRenderDistance | 0) > 0
            ? options.currentEffectiveRenderDistance | 0
            : base;
    const current = Math.max(floor, Math.min(base, seededCurrent));
    if (target < current) {
        return Math.max(target, current - 1);
    }
    if (target > current) {
        return Math.min(target, current + 1);
    }
    return current;
}

type AtmospherePlugins = {
    gpuSettings(): unknown;
    hdEnabled?(): boolean;
    scenerySettings?(): Pick<ScenerySettings, "fog"> | undefined;
};

/**
 * Whether anything asked for fog and a sky colour. The native client has neither: geometry
 * stops at the draw distance and the void behind it is black. The GPU plugin, 117 HD and
 * Distant World each bring their own, so the plain client draws none.
 */
export function sceneAtmosphereEnabled(plugins: AtmospherePlugins | undefined): boolean {
    if (!plugins) return false;
    if (plugins.gpuSettings() || plugins.hdEnabled?.()) return true;
    const fog = plugins.scenerySettings?.()?.fog;
    return !!fog && fog.mode !== "off";
}

/**
 * Whether colours are interpolated as RGB between a face's vertices. The native client and
 * RuneLite's GPU plugin interpolate the HSL value and look the palette up per pixel, which gives
 * the game its lightness bands; the GPU plugin's "Smooth banding" option interpolates RGB
 * instead. 117 HD lights vertices itself and always uses the RGB path.
 */
export function smoothBandingEnabled(plugins: {
    gpuSettings(): { smoothBanding?: boolean } | undefined;
    hdEnabled?(): boolean;
}): boolean {
    return !!plugins.hdEnabled?.() || !!plugins.gpuSettings()?.smoothBanding;
}

/** The fog options resolveFogRange takes: the GPU plugin's while it is on, else the renderer's own. */
export function fogSettings(host: {
    osrsClient: {
        editorRenderDistance?: number;
        clientPlugins: {
            gpuSettings(): { autoFogDepth: boolean; autoFogDepthFactor: number; fogDepth: number } | undefined;
            hdEnabled?(): boolean;
            scenerySettings?(): Pick<ScenerySettings, "fog" | "fogHeight"> | undefined;
        };
    };
    autoFogDepth: boolean; autoFogDepthFactor: number; fogDepth: number;
}) {
    const gpu = host.osrsClient.clientPlugins.gpuSettings() ?? host;
    const scenery = host.osrsClient.editorRenderDistance === undefined
        ? host.osrsClient.clientPlugins.scenerySettings?.() : undefined;
    return {
        autoFogDepth: gpu.autoFogDepth,
        autoFogDepthFactor: gpu.autoFogDepthFactor,
        manualFogDepth: gpu.fogDepth,
        sceneryFog: scenery?.fog,
        fogEnabled: !!host.osrsClient.clientPlugins.gpuSettings() || !!host.osrsClient.clientPlugins.hdEnabled?.(),
        fogHeight: scenery?.fog && scenery.fog.mode !== "off" ? scenery.fogHeight ?? 0 : 0,
    };
}

export function resolveSceneryFogRange(fog: SceneryFog, renderDistance: number): { fogEnd: number; fogDepth: number } {
    if (fog.mode === "off") return { fogEnd: -1, fogDepth: 0 };
    if (fog.mode === "custom") {
        const fogEnd = clamp(fog.end, 1, Math.max(1, renderDistance));
        return { fogEnd, fogDepth: clamp(fog.start, 0, fogEnd - 1) };
    }
    const fogEnd = renderDistance * fog.endFraction;
    return { fogEnd, fogDepth: fogEnd * (1 - fog.fadeFraction) };
}

export function resolveFogRange(options: FogRangeOptions): { fogEnd: number; fogDepth: number } {
    if (options.sceneryFog) return resolveSceneryFogRange(options.sceneryFog, options.renderDistance);
    if (options.fogEnabled === false && !options.hd) return { fogEnd: -1, fogDepth: 0 };
    // Short views keep most nearby scenery clear. Longer views spread haze
    // over the distance and leave a larger obscured margin for cheap culling.
    const longView = clamp((options.renderDistance - 25) / 135, 0, 1);
    const fogEnd = options.renderDistance * (options.hd ? 0.75 + 0.24 * (1 - longView) : 1);
    const autoDepth = options.hd
        ? Math.min(36 - 12 * longView, options.renderDistance * (0.15 + 0.63 * (1 - longView)),
            fogEnd * options.autoFogDepthFactor)
        : fogEnd * options.autoFogDepthFactor;
    const fogDepth = options.autoFogDepth ? Math.max(0, autoDepth) : options.manualFogDepth;
    return { fogEnd, fogDepth: Math.min(fogDepth, Math.max(0, fogEnd - 1)) };
}
