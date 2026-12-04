import { clamp } from "../common/utils/MathUtil";
import type { SceneryFog, ScenerySettings } from "../game/plugins/ScenePresentation";
import type { HdOptions } from "../game/plugins/hd/HdConfig";

export const MOBILE_ADAPTIVE_RENDER_DISTANCE_BUSY = 10;
export const MOBILE_ADAPTIVE_RENDER_DISTANCE_HEAVY = 8;
export const MAX_HD_DRAW_DISTANCE = 184;

/** Distant scenery and the editor stream to the horizon. HD's own setting is in 8-tile chunks. */
export function resolveMapLoadingPadding(client: {
    expandedMapLoading: number;
    editorRenderDistance?: number;

    clientPlugins: {
        scenerySettings?(): ScenerySettings | undefined;
        hdSettings?(): Readonly<Pick<HdOptions, "expandedMapLoadingChunks"> & Partial<Pick<HdOptions, "lowMemoryMode">>> | undefined;
    };
}, horizonPadding: number): number {
    if (client.editorRenderDistance === undefined && !client.clientPlugins.scenerySettings?.()) {
        const hd = client.clientPlugins.hdSettings?.();
        if (hd?.expandedMapLoadingChunks !== undefined) return hd.lowMemoryMode ? 0 : hd.expandedMapLoadingChunks;
    }
    return Math.max(client.expandedMapLoading | 0, horizonPadding);
}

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
    hdFogDepth?: number;
    /** The GPU plugin's Fog depth is 0: no distance fog. */
    gpuFogOff?: boolean;
};

/** RLHD scales the regional or static fog depth by view distance, up to 90 tiles. */
export function resolveHdFogDensity(options: Pick<FogRangeOptions, "renderDistance" | "sceneryFog" | "hdFogDepth">): number {
    if (options.sceneryFog) return 0;
    return Math.max(0, options.hdFogDepth ?? 0) * Math.min(options.renderDistance, 90) / 10;
}

export function resolveTerrainCutoff(renderDistance: number, fogEnd: number, fogHeight = 0): number {
    return fogEnd > 0 && fogHeight <= 0 ? Math.min(renderDistance, fogEnd) : renderDistance;
}

export function hdFogBounds(bounds?: { minX: number; minY: number; maxX: number; maxY: number }): number[] {
    return bounds ? [bounds.minX + 1, bounds.minY + 1, bounds.maxX - 1, bounds.maxY - 1]
        : [-1e6, -1e6, 1e6, 1e6];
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
            gpuSettings(): { autoFogDepth: boolean; autoFogDepthFactor: number; fogDepth: number; fogOff?: boolean } | undefined;
            hdEnabled?(): boolean;
            scenerySettings?(): ScenerySettings | undefined;
            hdSettings?(): Readonly<Pick<HdOptions, "fogDepthMode" | "fogDepth" | "fogHeight">> | undefined;
        };
    };
    autoFogDepth: boolean; autoFogDepthFactor: number; fogDepth: number;
}, environmentFogDepth = 5, scriptedSky = false) {
    const { osrsClient } = host;
    const gpu = osrsClient.clientPlugins.gpuSettings();
    const settings = gpu ?? host;
    const hd = osrsClient.clientPlugins.hdSettings?.();
    const scenery = (gpu && !hd) || osrsClient.editorRenderDistance !== undefined
        ? undefined : osrsClient.clientPlugins.scenerySettings?.();
    // The skybox is drawn separately. Distant World's ring can fog the
    // foreground while a scripted skybox remains visible behind it.
    const sceneryFog = scenery?.fog;
    const hdFogDepth = hd?.fogDepthMode === undefined ? undefined
        : scriptedSky || hd.fogDepthMode === "NONE" ? 0
        : hd.fogDepthMode === "USER_DEFINED" ? hd.fogDepth
        : environmentFogDepth;
    const fogDisabled = sceneryFog ? sceneryFog.mode === "off" : scriptedSky || hdFogDepth === 0;
    const fogHeight = sceneryFog ? scenery?.fogHeight : hd?.fogHeight;
    return {
        autoFogDepth: settings.autoFogDepth,
        autoFogDepthFactor: settings.autoFogDepthFactor,
        manualFogDepth: settings.fogDepth,
        hdFogDepth,
        gpuFogOff: gpu?.fogOff === true,
        sceneryFog,
        // Edit mode keeps the stock fog: it marks the edge of the loaded area.
        fogEnabled: !!gpu || !!hd || !!osrsClient.clientPlugins.hdEnabled?.() || osrsClient.editorRenderDistance !== undefined,
        fogHeight: fogDisabled ? 0 : fogHeight ?? 0,
    };
}

export function resolveCustomFogRange(start: number, end: number, renderDistance: number) {
    const fogEnd = clamp(end, 1, Math.max(1, renderDistance));
    return { fogEnd, fogDepth: clamp(start, 0, fogEnd - 1) };
}

export function resolveSceneryFogRange(fog: SceneryFog, renderDistance: number): { fogEnd: number; fogDepth: number } {
    // A negative fog end disables distance fog in both shader backends.
    if (fog.mode === "off") return { fogEnd: -1, fogDepth: 0 };
    if (fog.mode === "custom") return resolveCustomFogRange(fog.start, fog.end, renderDistance);
    const fogEnd = renderDistance * fog.endFraction;
    return { fogEnd, fogDepth: fogEnd * (1 - fog.fadeFraction) };
}

export function resolveFogRange(options: FogRangeOptions): { fogEnd: number; fogDepth: number } {
    if (options.sceneryFog) {
        return resolveSceneryFogRange(options.sceneryFog, options.renderDistance);
    }
    if (options.hdFogDepth !== undefined) {
        if (options.hdFogDepth <= 0) return { fogEnd: -1, fogDepth: 0 };
        return { fogEnd: options.renderDistance, fogDepth: Math.max(0, options.renderDistance - 5) };
    }
    // A negative fog end is no fog in both shader backends, as for HD's and Distant World's "off".
    if (options.gpuFogOff) return { fogEnd: -1, fogDepth: 0 };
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
