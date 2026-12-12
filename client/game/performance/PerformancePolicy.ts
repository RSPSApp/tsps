import { ConfigManager } from "@runelite/client/config/ConfigManager";
import {
    checkMobile,
    hasCoarsePointer,
    isHandheldDevice,
    isIos,
} from "../../common/utils/DeviceUtil";
import { buildDeviceSignature, detectRenderCapabilities, type RenderCapabilities } from "./DeviceProfile";
import {
    clearPerformanceHistory,
    consumeUncleanSession,
    markSessionStart,
    readPerformanceHistory,
    resetPerformanceHistoryForTests,
    writePerformanceHistory,
} from "./PerformanceHistory";
import { PerformanceConfig, PerformanceMode } from "./PerformanceConfig";
import { createResourceLedger, setResourceLedger } from "./ResourceLedger";

export type PerformanceTier = "minimum" | "low" | "medium" | "high" | "ultra";
export type PerformancePreset = PerformanceTier;

export interface PerformanceFacts {
    /** Phones, tablets and iOS: handheld memory budgets apply. */
    handheld: boolean;
    ios: boolean;
    phone: boolean;
    coarsePointer: boolean;
    cores: number;
    /** False when the browser hides hardwareConcurrency; then only the probe decides. */
    coresKnown: boolean;
    /** navigator.deviceMemory, when the browser exposes it (often rounded or absent). */
    deviceMemoryGb?: number;
    /** Stable-enough key for caching the Auto probe result. */
    signature: string;
}

export interface PerformancePolicy {
    mode: PerformanceMode;
    preset: PerformancePreset;
    tier: PerformanceTier;
    auto: boolean;
    facts: PerformanceFacts;
    /** The GPU limits this policy was built for. */
    capabilities: RenderCapabilities;
    /** Effective scene scale (1 = native); the UI is unaffected. */
    sceneResolution: number;
    /** An explicit user scene-resolution choice, or null when the preset supplies it. */
    explicitSceneResolution: number | null;
    /** The preset's allowed scene-scale range. */
    sceneResolutionMin: number;
    sceneResolutionMax: number;
    /** Hard ceiling for the 3D scene, in megapixels. */
    scenePixelCeiling: number;
    /** Cap applied to the selected/hardware draw distance. */
    drawDistanceCap: number;
    /** HD-specific cap; defaults to the standard cap. */
    hdDrawDistanceCap: number;
    /** Cap applied to the full-detail radius. */
    lodThresholdCap: number;
    /** HD-specific LOD cap; defaults to the standard cap. */
    hdLodThresholdCap: number;
    /** Effective cap; null means leave the GPU plugin/client cap alone, 0 means uncapped. */
    fpsLimit: number | null;
    /** Default offscreen scene MSAA samples when the GPU plugin has no explicit choice. */
    sceneMsaaSamples: number;
    /** Upper bound the MSAA resolver may use; stage 0 lowers this for handheld High. */
    sceneMsaaMaxSamples: number;
    /** Visual actor distance; never removes the minimap dot or the server's position update. */
    actorDistance: number;
    maxAnimatedActors: number;
    textureLayerLimit: number;
    /** Aggregate ceilings the ResourceLedger enforces. */
    gpuMemoryCeiling: number;
    cpuCacheCeiling: number;
    idbCacheCeiling: number;
    workerCacheTotalBytes: number;
    workerCount: number;
    mapSquareCacheLimit: number;
    sceneChunkMaxSquares: number;
    sceneChunkMaxBytes: number;
    cacheFullDat2: boolean;
    cacheRestore: boolean;
    cachePrefetch: boolean;
    /** Build only squares within render distance + margin. */
    nearbyOnlyMaps: boolean;
    /** Apply one map square per frame instead of a 4 ms budget. */
    oneMapSquarePerFrame: boolean;
    /** 0 = redraw as often as the frame rate. */
    hudMaxHz: number;
    /** 0 = measure the overlay size every frame. */
    hudSizeCacheMs: number;
    unanimatedPlayerCount: number;
    maxPlayersPerMap: number;
    reducedOverlayWork: boolean;
    colorBanding: number;
    autoFogDepthFactor: number;
    /** An explicit user draw-distance choice bypasses the preset/profile cap. */
    explicitDrawDistance: number | null;
    /** An explicit user FPS choice (0 = uncapped), or null when the preset supplies it. */
    explicitFpsLimit: number | null;
}

const AUTO_KEY = "osrs.performance.autoTier";
const LOW_END_PLUGIN_KEY = "lowenddeviceplugin";

const handheldCaps = {
    workerCount: 1,
    mapSquareCacheLimit: 64,
    sceneChunkMaxSquares: 1,
    sceneChunkMaxBytes: 24 << 20,
    // Interim until the resource ledger can prove 2x fits at the current canvas size.
    sceneMsaaSamples: 0,
};

function readNumber(value: unknown): number | undefined {
    const number = Number(value);
    return Number.isFinite(number) ? number : undefined;
}

export function getPerformanceFacts(): PerformanceFacts {
    const rawCores = typeof navigator !== "undefined" ? navigator.hardwareConcurrency : undefined;
    const coresKnown = Number.isFinite(rawCores) && (rawCores as number) > 0;
    const cores = coresKnown ? Math.max(1, (rawCores as number) | 0) : 4;
    const memory = typeof navigator !== "undefined"
        ? readNumber((navigator as Navigator & { deviceMemory?: number }).deviceMemory)
        : undefined;
    const facts = {
        handheld: isHandheldDevice,
        ios: isIos,
        phone: checkMobile(),
        coarsePointer: hasCoarsePointer,
        cores,
        coresKnown,
        deviceMemoryGb: memory,
    };
    return {
        ...facts,
        // Stable and capability-aware, not the full UA: a browser update or a locale change
        // must not throw away a proven tier.
        signature: buildDeviceSignature(facts, detectRenderCapabilities()),
    };
}

export function adjacentLowerTier(tier: PerformanceTier): PerformanceTier {
    switch (tier) {
        case "ultra": return "high";
        case "high": return "medium";
        case "medium": return "low";
        case "low": return "minimum";
        default: return "minimum";
    }
}

export interface AutoTierOptions {
    /** A tier this device has already run successfully. */
    historyTier?: PerformanceTier;
    /** The previous session left an unfinished marker; start one step lower. */
    unclean?: boolean;
}

/**
 * Auto picks a tier from coarse, unreliable facts and the probe. `deviceMemory` is bucketed and
 * absent in Safari/Firefox, so there is deliberately no 6 GB class: below 8 GB is treated as
 * medium or lower and the probe/history settle the rest.
 */
export function resolveAutoTier(
    facts: PerformanceFacts,
    probeMs?: number,
    options: AutoTierOptions = {},
): PerformanceTier {
    if (options.historyTier) {
        return options.unclean ? adjacentLowerTier(options.historyTier) : options.historyTier;
    }

    const memory = facts.deviceMemoryGb;
    if (memory !== undefined && memory <= 2) return "minimum";
    if (memory !== undefined && memory <= 4) {
        return probeMs !== undefined && probeMs > 8 ? "minimum" : "low";
    }
    if (facts.coresKnown && facts.cores <= 2) {
        return probeMs !== undefined && probeMs > 8 ? "minimum" : "low";
    }
    if (memory !== undefined && memory < 8) {
        if (probeMs === undefined) return "medium";
        return probeMs > 8 ? "low" : "medium";
    }

    if (probeMs === undefined) {
        if (facts.handheld) {
            return facts.coresKnown && facts.cores >= 8 ? "medium" : "low";
        }
        return facts.coresKnown && facts.cores >= 8 ? "high" : "medium";
    }
    if (probeMs > 8) return "low";
    if (probeMs > 3) return "medium";
    // Auto never selects Ultra on a handheld. A user may still choose it explicitly.
    return "high";
}

/** Default request for the offscreen scene: no GPU choice, debug off/on, preset samples. */
export function requestedMsaaSamples(
    gpuSamples: number | undefined,
    msaaEnabled: boolean,
    performanceSamples: number,
): number {
    if (gpuSamples !== undefined) return gpuSamples;
    if (!msaaEnabled) return 0;
    return performanceSamples > 0 ? performanceSamples : 4;
}

/** WebGPU has one MSAA level today: 4. Medium's preset default is no MSAA. */
export function webgpuSampleCount(
    gpuSamples: number | undefined,
    performanceSamples: number,
): number {
    if (gpuSamples !== undefined) return gpuSamples > 0 ? 4 : 1;
    return performanceSamples > 0 ? 4 : 1;
}

/** Drops the warm-up/first measured batch and returns the median of the rest. */
export function summarizeProbeSamples(samples: readonly number[]): number {
    if (samples.length === 0) return 0;
    const measured = samples.length > 1 ? samples.slice(1) : samples;
    const sorted = [...measured].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
}

/**
 * A fixed 512x512 fill/draw workload. The result is milliseconds per batch on the actual GL
 * stack; a browser that hides the GPU name still answers this. Returns undefined when no
 * WebGL2 context can be created (tests, edit mode, a blocked context).
 */
export function runPerformanceProbe(): number | undefined {
    if (typeof document === "undefined") return undefined;
    try {
        const canvas = document.createElement("canvas");
        canvas.width = 512;
        canvas.height = 512;
        const gl = canvas.getContext("webgl2", {
            alpha: false,
            antialias: false,
            depth: false,
            stencil: false,
        });
        if (!gl) return undefined;
        const compile = (type: number, source: string) => {
            const shader = gl.createShader(type);
            if (!shader) throw new Error("shader");
            gl.shaderSource(shader, source);
            gl.compileShader(shader);
            if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error("compile");
            return shader;
        };
        const program = gl.createProgram();
        if (!program) return undefined;
        gl.attachShader(program, compile(gl.VERTEX_SHADER, `#version 300 es
            layout(location=0) in vec2 p;
            void main(){ gl_Position = vec4(p, 0.0, 1.0); }`));
        gl.attachShader(program, compile(gl.FRAGMENT_SHADER, `#version 300 es
            precision mediump float;
            out vec4 c;
            void main(){
                vec2 p = gl_FragCoord.xy / 512.0;
                vec3 v = vec3(p, 0.5);
                for (int i = 0; i < 48; i++) { v = fract(v * 1.234 + vec3(0.1, 0.2, 0.3)); }
                c = vec4(v, 1.0);
            }`));
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return undefined;
        gl.useProgram(program);
        const buffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
        gl.viewport(0, 0, 512, 512);
        const fence = () => {
            gl.finish();
            // finish() can return before the compositor's GPU work drains on some Chromium
            // builds; a one-pixel readback is a real fence.
            gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
        };
        const drawBatch = (count: number) => {
            for (let i = 0; i < count; i++) gl.drawArrays(gl.TRIANGLES, 0, 3);
        };
        // First-draw startup (shader/pipeline warm-up, driver caches) is not representative.
        drawBatch(2);
        fence();
        const samples: number[] = [];
        for (let round = 0; round < 4; round++) {
            const start = performance.now();
            drawBatch(4);
            fence();
            samples.push((performance.now() - start) / 4);
        }
        const msPerBatch = summarizeProbeSamples(samples);
        console.info("[performance] Auto GPU probe", { samples, msPerBatch, tier: resolveAutoTier(getPerformanceFacts(), msPerBatch) });
        gl.getExtension("WEBGL_lose_context")?.loseContext();
        return msPerBatch;
    } catch {
        return undefined;
    }
}

interface AutoProbeCache {
    signature: string;
    tier: PerformanceTier;
    probeMs?: number;
}

function readAutoCache(): AutoProbeCache | undefined {
    try {
        const raw = typeof localStorage === "undefined" ? null : localStorage.getItem(AUTO_KEY);
        if (!raw) return undefined;
        const parsed = JSON.parse(raw) as AutoProbeCache;
        return typeof parsed?.signature === "string"
            && ["minimum", "low", "medium", "high", "ultra"].includes(parsed.tier)
            ? parsed
            : undefined;
    } catch {
        return undefined;
    }
}

function writeAutoCache(cache: AutoProbeCache): void {
    try {
        if (typeof localStorage !== "undefined") localStorage.setItem(AUTO_KEY, JSON.stringify(cache));
    } catch {}
}

function clearAutoCache(): void {
    try {
        if (typeof localStorage !== "undefined") localStorage.removeItem(AUTO_KEY);
    } catch {}
}

export function clearAutoProbeCache(): void {
    clearAutoCache();
    clearPerformanceHistory();
}

function resolveAutoTierCached(facts: PerformanceFacts): { tier: PerformanceTier; probeMs?: number } {
    const unclean = consumeUncleanSession();
    const history = readPerformanceHistory(facts.signature);
    if (history) {
        // An unfinished marker is a hint, not proof: lower this session only. The proven tier
        // stays in history so a single OS kill does not downgrade the device forever.
        const tier = resolveAutoTier(facts, history.probeMs, { historyTier: history.tier, unclean });
        markSessionStart();
        writePerformanceHistory({
            signature: facts.signature,
            tier: history.tier,
            probeMs: history.probeMs,
            updatedAt: Date.now(),
            cleanSessions: (history.cleanSessions ?? 0) + (unclean ? 0 : 1),
        });
        return { tier, probeMs: history.probeMs };
    }

    const cached = readAutoCache();
    let provenTier: PerformanceTier;
    let probeMs: number | undefined;
    if (cached?.signature === facts.signature) {
        provenTier = cached.tier;
        probeMs = cached.probeMs;
    } else {
        probeMs = runPerformanceProbe();
        provenTier = resolveAutoTier(facts, probeMs);
        writeAutoCache({ signature: facts.signature, tier: provenTier, probeMs });
    }
    const tier = unclean ? adjacentLowerTier(provenTier) : provenTier;
    markSessionStart();
    writePerformanceHistory({
        signature: facts.signature,
        tier: provenTier,
        probeMs,
        updatedAt: Date.now(),
        cleanSessions: unclean ? 0 : 1,
    });
    return { tier, probeMs };
}

interface PerformancePresetValues {
    sceneResolution: number;
    sceneResolutionMin: number;
    sceneResolutionMax: number;
    scenePixelCeiling: number;
    drawDistanceCap: number;
    hdDrawDistanceCap: number;
    lodThresholdCap: number;
    hdLodThresholdCap: number;
    fpsLimit: number;
    sceneMsaaSamples: number;
    sceneMsaaMaxSamples: number;
    workerCount: number;
    mapSquareCacheLimit: number;
    sceneChunkMaxSquares: number;
    sceneChunkMaxBytes: number;
    cacheFullDat2: boolean;
    cacheRestore: boolean;
    cachePrefetch: boolean;
    nearbyOnlyMaps: boolean;
    oneMapSquarePerFrame: boolean;
    hudMaxHz: number;
    hudSizeCacheMs: number;
    unanimatedPlayerCount: number;
    maxPlayersPerMap: number;
    reducedOverlayWork: boolean;
    colorBanding: number;
    autoFogDepthFactor: number;
    textureLayerLimit: number;
    actorDistance: number;
    maxAnimatedActors: number;
    gpuMemoryCeiling: number;
    cpuCacheCeiling: number;
    idbCacheCeiling: number;
    workerCacheTotalBytes: number;
}

function presetValues(preset: PerformancePreset, facts: PerformanceFacts): PerformancePresetValues {
    const cores = facts.cores;
    const twoCoreSafe = Math.max(1, Math.min(2, cores - 1));
    const desktopHighWorkers = Math.max(2, Math.min(4, cores - 1));
    switch (preset) {
        case "minimum":
            return {
                sceneResolution: 0.4,
                sceneResolutionMin: 0.35,
                sceneResolutionMax: 0.5,
                scenePixelCeiling: 0.7,
                drawDistanceCap: 8,
                hdDrawDistanceCap: 8,
                lodThresholdCap: 6,
                hdLodThresholdCap: 6,
                fpsLimit: 30,
                sceneMsaaSamples: 0,
                sceneMsaaMaxSamples: 0,
                workerCount: 1,
                mapSquareCacheLimit: 32,
                sceneChunkMaxSquares: 1,
                sceneChunkMaxBytes: 16 << 20,
                cacheFullDat2: false,
                cacheRestore: false,
                cachePrefetch: false,
                nearbyOnlyMaps: true,
                oneMapSquarePerFrame: true,
                hudMaxHz: 20,
                hudSizeCacheMs: 500,
                unanimatedPlayerCount: 16,
                maxPlayersPerMap: 24,
                reducedOverlayWork: true,
                colorBanding: 55,
                autoFogDepthFactor: 0.7,
                textureLayerLimit: 128,
                actorDistance: 8,
                maxAnimatedActors: 16,
                gpuMemoryCeiling: 64 << 20,
                cpuCacheCeiling: 48 << 20,
                idbCacheCeiling: 32 << 20,
                workerCacheTotalBytes: 16 << 20,
            };
        case "low":
            return {
                sceneResolution: 0.5,
                sceneResolutionMin: 0.5,
                sceneResolutionMax: 0.65,
                scenePixelCeiling: 1.2,
                drawDistanceCap: 12,
                hdDrawDistanceCap: 12,
                lodThresholdCap: 8,
                hdLodThresholdCap: 8,
                fpsLimit: 30,
                sceneMsaaSamples: 0,
                sceneMsaaMaxSamples: 0,
                workerCount: 1,
                mapSquareCacheLimit: 48,
                sceneChunkMaxSquares: 1,
                sceneChunkMaxBytes: 24 << 20,
                cacheFullDat2: false,
                cacheRestore: false,
                cachePrefetch: false,
                nearbyOnlyMaps: true,
                oneMapSquarePerFrame: true,
                hudMaxHz: 25,
                hudSizeCacheMs: 500,
                unanimatedPlayerCount: 25,
                maxPlayersPerMap: 32,
                reducedOverlayWork: true,
                colorBanding: 55,
                autoFogDepthFactor: 0.7,
                textureLayerLimit: 192,
                actorDistance: 12,
                maxAnimatedActors: 25,
                gpuMemoryCeiling: 96 << 20,
                cpuCacheCeiling: 72 << 20,
                idbCacheCeiling: 64 << 20,
                workerCacheTotalBytes: 24 << 20,
            };
        case "medium":
            return {
                sceneResolution: 0.75,
                sceneResolutionMin: 0.65,
                sceneResolutionMax: 0.85,
                scenePixelCeiling: 2.2,
                drawDistanceCap: 20,
                hdDrawDistanceCap: 20,
                lodThresholdCap: 14,
                hdLodThresholdCap: 14,
                fpsLimit: 60,
                sceneMsaaSamples: 0,
                sceneMsaaMaxSamples: 0,
                workerCount: twoCoreSafe,
                mapSquareCacheLimit: 96,
                sceneChunkMaxSquares: 2,
                sceneChunkMaxBytes: 64 << 20,
                cacheFullDat2: false,
                cacheRestore: true,
                cachePrefetch: true,
                nearbyOnlyMaps: false,
                oneMapSquarePerFrame: false,
                hudMaxHz: 30,
                hudSizeCacheMs: 0,
                unanimatedPlayerCount: 100,
                maxPlayersPerMap: 64,
                reducedOverlayWork: false,
                colorBanding: 255,
                autoFogDepthFactor: 0.85,
                textureLayerLimit: 256,
                actorDistance: 20,
                maxAnimatedActors: 100,
                gpuMemoryCeiling: 160 << 20,
                cpuCacheCeiling: 128 << 20,
                idbCacheCeiling: 128 << 20,
                workerCacheTotalBytes: 48 << 20,
            };
        case "ultra":
            return {
                sceneResolution: 1,
                sceneResolutionMin: 1,
                sceneResolutionMax: 1.25,
                scenePixelCeiling: 10,
                drawDistanceCap: 90,
                hdDrawDistanceCap: 160,
                lodThresholdCap: 90,
                hdLodThresholdCap: 160,
                fpsLimit: 240,
                sceneMsaaSamples: 4,
                sceneMsaaMaxSamples: 4,
                workerCount: desktopHighWorkers,
                mapSquareCacheLimit: 256,
                sceneChunkMaxSquares: 4,
                sceneChunkMaxBytes: 128 << 20,
                cacheFullDat2: true,
                cacheRestore: true,
                cachePrefetch: true,
                nearbyOnlyMaps: false,
                oneMapSquarePerFrame: false,
                hudMaxHz: 0,
                hudSizeCacheMs: 0,
                unanimatedPlayerCount: 200,
                maxPlayersPerMap: Number.POSITIVE_INFINITY,
                reducedOverlayWork: false,
                colorBanding: 255,
                autoFogDepthFactor: 0.85,
                textureLayerLimit: 1024,
                actorDistance: 90,
                maxAnimatedActors: 200,
                gpuMemoryCeiling: 512 << 20,
                cpuCacheCeiling: 384 << 20,
                idbCacheCeiling: 512 << 20,
                workerCacheTotalBytes: 192 << 20,
            };
        case "high":
        default:
            return {
                sceneResolution: 1,
                sceneResolutionMin: 0.85,
                sceneResolutionMax: 1,
                scenePixelCeiling: 4,
                drawDistanceCap: 40,
                hdDrawDistanceCap: 40,
                lodThresholdCap: 24,
                hdLodThresholdCap: 24,
                fpsLimit: 60,
                sceneMsaaSamples: 4,
                sceneMsaaMaxSamples: 4,
                workerCount: desktopHighWorkers,
                mapSquareCacheLimit: 160,
                sceneChunkMaxSquares: 4,
                sceneChunkMaxBytes: 128 << 20,
                cacheFullDat2: true,
                cacheRestore: true,
                cachePrefetch: true,
                nearbyOnlyMaps: false,
                oneMapSquarePerFrame: false,
                hudMaxHz: 0,
                hudSizeCacheMs: 0,
                unanimatedPlayerCount: 200,
                maxPlayersPerMap: Number.POSITIVE_INFINITY,
                reducedOverlayWork: false,
                colorBanding: 255,
                autoFogDepthFactor: 0.85,
                textureLayerLimit: 512,
                actorDistance: 40,
                maxAnimatedActors: 200,
                gpuMemoryCeiling: 256 << 20,
                cpuCacheCeiling: 224 << 20,
                idbCacheCeiling: 256 << 20,
                workerCacheTotalBytes: 96 << 20,
            };
    }
}

function buildPolicy(
    mode: PerformanceMode,
    facts: PerformanceFacts,
    overrides: { sceneResolution: number; drawDistance: number; fpsLimit: number },
    resolvedAutoTier?: PerformanceTier,
    capabilities: RenderCapabilities = detectRenderCapabilities(),
): PerformancePolicy {
    const auto = mode === PerformanceMode.AUTO;
    const tier: PerformanceTier = auto
        ? (resolvedAutoTier ?? resolveAutoTier(facts))
        : (mode as PerformanceTier);
    const preset: PerformancePreset = tier;
    const base = presetValues(preset, facts);

    const explicitDrawDistance = overrides.drawDistance > 0 ? overrides.drawDistance : null;
    const explicitSceneResolution =
        overrides.sceneResolution >= 50 && overrides.sceneResolution <= 100
            ? overrides.sceneResolution / 100
            : null;
    const explicitFps = overrides.fpsLimit >= 0 ? overrides.fpsLimit : null;

    const handheld = facts.handheld;
    const workerCount = handheld
        ? Math.min(base.workerCount, handheldCaps.workerCount)
        : base.workerCount;
    const mapSquareCacheLimit = handheld
        ? Math.min(base.mapSquareCacheLimit, handheldCaps.mapSquareCacheLimit)
        : base.mapSquareCacheLimit;
    const sceneChunkMaxSquares = handheld
        ? Math.min(base.sceneChunkMaxSquares, handheldCaps.sceneChunkMaxSquares)
        : base.sceneChunkMaxSquares;
    const sceneChunkMaxBytes = handheld
        ? Math.min(base.sceneChunkMaxBytes, handheldCaps.sceneChunkMaxBytes)
        : base.sceneChunkMaxBytes;
    const sceneMsaaSamples = handheld
        ? Math.min(base.sceneMsaaSamples, handheldCaps.sceneMsaaSamples)
        : base.sceneMsaaSamples;
    // The policy owns the atlas budget, but never above the device's array-layer limit.
    const textureLayerLimit = Math.min(
        base.textureLayerLimit,
        capabilities.maxArrayTextureLayers > 0 ? capabilities.maxArrayTextureLayers : base.textureLayerLimit,
    );

    return {
        mode,
        preset,
        tier,
        auto,
        facts,
        capabilities,
        sceneResolution: explicitSceneResolution ?? base.sceneResolution,
        explicitSceneResolution,
        sceneResolutionMin: base.sceneResolutionMin,
        sceneResolutionMax: base.sceneResolutionMax,
        scenePixelCeiling: base.scenePixelCeiling,
        drawDistanceCap: explicitDrawDistance ?? base.drawDistanceCap,
        hdDrawDistanceCap: explicitDrawDistance ?? base.hdDrawDistanceCap,
        lodThresholdCap: base.lodThresholdCap,
        hdLodThresholdCap: base.hdLodThresholdCap,
        fpsLimit: explicitFps ?? base.fpsLimit,
        sceneMsaaSamples,
        sceneMsaaMaxSamples: Math.min(base.sceneMsaaMaxSamples, sceneMsaaSamples),
        actorDistance: base.actorDistance,
        maxAnimatedActors: base.maxAnimatedActors,
        textureLayerLimit,
        gpuMemoryCeiling: base.gpuMemoryCeiling,
        cpuCacheCeiling: base.cpuCacheCeiling,
        idbCacheCeiling: base.idbCacheCeiling,
        workerCacheTotalBytes: base.workerCacheTotalBytes,
        workerCount,
        mapSquareCacheLimit,
        sceneChunkMaxSquares,
        sceneChunkMaxBytes,
        cacheFullDat2: handheld ? false : base.cacheFullDat2,
        cacheRestore: handheld ? false : base.cacheRestore,
        cachePrefetch: handheld ? false : base.cachePrefetch,
        nearbyOnlyMaps: handheld ? true : base.nearbyOnlyMaps,
        oneMapSquarePerFrame: base.oneMapSquarePerFrame,
        hudMaxHz: base.hudMaxHz,
        hudSizeCacheMs: base.hudSizeCacheMs,
        unanimatedPlayerCount: base.unanimatedPlayerCount,
        maxPlayersPerMap: base.maxPlayersPerMap,
        reducedOverlayWork: base.reducedOverlayWork,
        colorBanding: base.colorBanding,
        autoFogDepthFactor: base.autoFogDepthFactor,
        explicitDrawDistance,
        explicitFpsLimit: explicitFps,
    };
}

let currentPolicy: PerformancePolicy | undefined;
let currentConfigManager: ConfigManager | undefined;
const listeners = new Set<(policy: PerformancePolicy) => void>();

function readConfig(configManager: ConfigManager) {
    const config = configManager.getConfig(PerformanceConfig);
    return {
        mode: config.mode() as PerformanceMode,
        sceneResolution: config.sceneResolution(),
        drawDistance: config.drawDistance(),
        fpsLimit: config.fpsLimit(),
    };
}

function migrateLowEndPlugin(configManager: ConfigManager, facts: PerformanceFacts): PerformanceMode {
    const savedMode = configManager.getConfiguration(PerformanceConfig.group, "mode");
    if (savedMode !== undefined) return configManager.getConfig(PerformanceConfig).mode() as PerformanceMode;
    // Only an explicitly stored plugin choice migrates. A mobile default must stay Auto.
    const legacy = configManager.getConfiguration("runelite", LOW_END_PLUGIN_KEY);
    if (legacy === "true") {
        configManager.setConfigValue(PerformanceConfig, "mode", PerformanceMode.LOW);
        return PerformanceMode.LOW;
    }
    if (legacy === "false" && facts.handheld) {
        // A handheld user who explicitly turned the old low-end preset off keeps that opt-out:
        // the high preset still enforces every handheld worker/cache cap and the canvas pixel budget.
        configManager.setConfigValue(PerformanceConfig, "mode", PerformanceMode.HIGH);
        return PerformanceMode.HIGH;
    }
    return PerformanceMode.AUTO;
}

export function computePerformancePolicy(
    configManager: ConfigManager,
    options: { probe?: boolean; facts?: PerformanceFacts } = {},
): PerformancePolicy {
    const facts = options.facts ?? getPerformanceFacts();
    const overrides = readConfig(configManager);
    const mode = migrateLowEndPlugin(configManager, facts);
    const capabilities = detectRenderCapabilities();
    let resolvedAutoTier: PerformanceTier | undefined;
    if (mode === PerformanceMode.AUTO) {
        if (options.probe === false) {
            resolvedAutoTier = resolveAutoTier(facts);
        } else {
            const auto = resolveAutoTierCached(facts);
            resolvedAutoTier = auto.tier;
        }
    }
    const policy = buildPolicy(mode, facts, overrides, resolvedAutoTier, capabilities);
    setResourceLedger(createResourceLedger(policy));
    return policy;
}

export function initPerformancePolicy(configManager: ConfigManager): PerformancePolicy {
    if (currentPolicy && currentConfigManager === configManager) return currentPolicy;
    currentConfigManager = configManager;
    currentPolicy = computePerformancePolicy(configManager);
    for (const listener of listeners) listener(currentPolicy);
    return currentPolicy;
}

export function refreshPerformancePolicy(): PerformancePolicy {
    currentConfigManager ??= new ConfigManager();
    currentPolicy = computePerformancePolicy(currentConfigManager);
    for (const listener of listeners) listener(currentPolicy);
    return currentPolicy;
}

export function getPerformancePolicy(): PerformancePolicy {
    if (!currentPolicy) {
        // The worker count is chosen in the React tree before OsrsClient constructs RuneLite,
        // so the first read must already use the saved mode and the same Auto probe result.
        currentConfigManager ??= new ConfigManager();
        currentPolicy = computePerformancePolicy(currentConfigManager);
    }
    return currentPolicy;
}

export function getPerformanceMode(): PerformanceMode {
    return getPerformancePolicy().mode;
}

/** The subset a render worker needs; workers cannot read the saved config themselves. */
export interface WorkerPerformancePolicy {
    mapSquareCacheLimit: number;
    sceneChunkMaxSquares: number;
    sceneChunkMaxBytes: number;
    textureLayerLimit: number;
    idbCacheByteLimit: number;
}

/**
 * Per-worker limits. The scene-chunk cache is a single total budget divided among the pool;
 * sending every worker the full total multiplied memory by the worker count.
 */
export function getWorkerPerformancePolicy(workerCount?: number): WorkerPerformancePolicy {
    const policy = getPerformancePolicy();
    const count = Math.max(1, (workerCount ?? policy.workerCount) | 0);
    return {
        mapSquareCacheLimit: policy.mapSquareCacheLimit,
        sceneChunkMaxSquares: policy.sceneChunkMaxSquares,
        sceneChunkMaxBytes: Math.max(4 << 20, Math.floor(policy.workerCacheTotalBytes / count)),
        textureLayerLimit: policy.textureLayerLimit,
        idbCacheByteLimit: policy.idbCacheCeiling,
    };
}

export function setPerformanceMode(mode: PerformanceMode): void {
    if (!currentConfigManager) return;
    const previous = readConfig(currentConfigManager).mode;
    if (previous === mode) return;
    // Switching back to Auto is the "re-detect" action: drop the cached probe and history.
    if (mode === PerformanceMode.AUTO) clearAutoProbeCache();
    currentConfigManager.setConfigValue(PerformanceConfig, "mode", mode);
    refreshPerformancePolicy();
}

export function subscribePerformancePolicy(listener: (policy: PerformancePolicy) => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

/** Test seam: drop module state so a fresh process-like scenario can initialize again. */
export function resetPerformancePolicyForTests(): void {
    currentPolicy = undefined;
    currentConfigManager = undefined;
    clearAutoCache();
    resetPerformanceHistoryForTests();
    listeners.clear();
}

export function _setAutoCacheForTests(signature: string, tier: PerformanceTier, probeMs?: number): void {
    writeAutoCache({ signature, tier, probeMs });
}
