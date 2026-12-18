import type { RenderStats } from "../render/RenderStats";
import type { DiagnosticResourceSnapshot, RenderSample } from "./DiagnosticsTypes";
import type { DiagnosticsStore } from "./DiagnosticsStore";

export function readHeapMb(): number | undefined {
    try {
        const memory = (performance as Performance & {
            memory?: { usedJSHeapSize?: number };
        }).memory;
        if (memory?.usedJSHeapSize !== undefined) {
            return Math.round((memory.usedJSHeapSize / (1024 * 1024)) * 10) / 10;
        }
    } catch {}
    return undefined;
}

function round(value: number, digits = 1): number {
    const scale = 10 ** digits;
    return Math.round(value * scale) / scale;
}

function bytesToMb(bytes: number): number {
    return round(bytes / 1_048_576, 2);
}

/**
 * Turns a renderer's per-frame stats into one compact sample per second plus rare stall events.
 * Per-frame work is only arithmetic and field updates; no objects are allocated until a sample.
 */
export class RenderMonitor {
    private windowStart = 0;
    private frames = 0;
    private frameSum = 0;
    private frameMax = 0;
    private jsSum = 0;
    private jsMax = 0;
    private slow25 = 0;
    private slow50 = 0;
    private lastStallLog = -Infinity;
    private resourceProbe?: () => DiagnosticResourceSnapshot | undefined;
    private lastSampleMaps?: number;
    private lastSampleLoadedMaps?: number;

    constructor(
        private readonly store: DiagnosticsStore | undefined,
        private readonly nowPerf: () => number = () =>
            typeof performance !== "undefined" ? performance.now() : Date.now(),
        private readonly hidden: () => boolean = () =>
            typeof document !== "undefined" ? !!document.hidden : false,
    ) {}

    setResourceProbe(probe: () => DiagnosticResourceSnapshot | undefined): void {
        this.resourceProbe = probe;
    }

    private readResources(): DiagnosticResourceSnapshot | undefined {
        try {
            return this.resourceProbe?.();
        } catch {
            return undefined;
        }
    }

    recordFrame(stats: RenderStats): void {
        if (!this.store) return;
        const now = this.nowPerf();
        if (this.windowStart === 0) this.windowStart = now;
        const delta = stats.frameTime;
        const js = stats.frameTimeJs;
        if (Number.isFinite(delta) && delta > 0) {
            this.frames++;
            this.frameSum += delta;
            if (delta > this.frameMax) this.frameMax = delta;
            if (delta > 25) this.slow25++;
            if (delta > 50) this.slow50++;
            if (delta > 2_000 && now - this.lastStallLog > 2_000) {
                this.lastStallLog = now;
                this.store.mark(
                    "frame-stall",
                    `frame interval ${Math.round(delta)}ms`,
                    { ms: Math.round(delta), jsMs: round(js), frameCount: stats.frameCount },
                    "warn",
                );
            }
        }
        if (Number.isFinite(js) && js >= 0) {
            this.jsSum += js;
            if (js > this.jsMax) this.jsMax = js;
        }
        const elapsed = now - this.windowStart;
        if (elapsed >= 1_000) {
            if (this.frames > 0) {
                this.emitSample(stats, elapsed);
            }
            this.resetWindow(now);
        }
    }

    private emitSample(stats: RenderStats, elapsedMs: number): void {
        const store = this.store;
        if (!store) return;
        const frames = this.frames;
        const fps = stats.frameTimeFps > 0 ? stats.frameTimeFps : (frames * 1000) / Math.max(elapsedMs, 1);
        const resources = this.readResources();
        const canvasBytes =
            stats.width > 0 && stats.height > 0 ? stats.width * stats.height * 4 : undefined;
        const sceneBytes =
            stats.sceneWidth > 0 && stats.sceneHeight > 0
                ? stats.sceneWidth * stats.sceneHeight * 4
                : undefined;
        const sample: RenderSample = {
            t: Math.round(store.elapsed()),
            fps: round(fps),
            frame: round(this.frameSum / frames),
            js: round(this.jsSum / frames),
            maxFrame: round(this.frameMax),
            maxJs: round(this.jsMax),
            frames,
            slow25: this.slow25,
            slow50: this.slow50,
            heap: readHeapMb(),
            maps: stats.visibleMaps,
            loadedMaps: stats.loadedMaps,
            tris: stats.trianglesSubmitted,
            batches: stats.drawBatches,
            w: stats.width,
            h: stats.height,
            sw: stats.sceneWidth,
            sh: stats.sceneHeight,
            hidden: this.hidden(),
            geoBytes: stats.geometryGpuBytes,
            texLoaded: stats.texturesLoaded,
            texTotal: stats.texturesTotal,
            canvasBytes,
            sceneBytes,
            cacheMb:
                resources?.cacheBytes !== undefined ? bytesToMb(resources.cacheBytes) : undefined,
            cacheSparseMb:
                resources?.cacheSparseAllocatedBytes !== undefined
                    ? bytesToMb(resources.cacheSparseAllocatedBytes)
                    : undefined,
            cacheFilesMb:
                resources?.cacheFileBytes !== undefined ? bytesToMb(resources.cacheFileBytes) : undefined,
            imgCount: resources?.imgCount,
            imgMb: resources?.imgBytes !== undefined ? bytesToMb(resources.imgBytes) : undefined,
            imgDecBytes: resources?.imgDecBytes,
            gpuTexBytes: resources?.gpuTexBytes,
            gpuFbBytes: resources?.gpuFbBytes,
            gpuBufBytes: resources?.gpuBufBytes,
            uiLayers: resources?.uiLayers,
            uiBytes: resources?.uiBytes,
            audioBytes: resources?.audioBytes,
            wasmBytes: resources?.wasmBytes,
            js5InFlight:
                resources?.js5InFlight !== undefined || resources?.js5Queued !== undefined
                    ? (resources?.js5InFlight ?? 0) + (resources?.js5Queued ?? 0)
                    : undefined,
            js5Queued: resources?.js5Queued,
            js5FetchedBytes: resources?.js5FetchedBytes,
            js5FetchedGroups: resources?.js5FetchedGroups,
            prefetchActive: resources?.prefetchActive,
            prefetchRemainingBytes: resources?.prefetchRemainingBytes,
        };
        store.noteRenderSample(sample);
        const mapsChanged =
            this.lastSampleMaps !== undefined &&
            (this.lastSampleMaps !== sample.maps || this.lastSampleLoadedMaps !== sample.loadedMaps);
        if (mapsChanged) {
            store.mark(
                "maps-changed",
                `maps ${this.lastSampleMaps ?? 0}->${sample.maps ?? 0} / loaded ${this.lastSampleLoadedMaps ?? 0}->${sample.loadedMaps ?? 0}`,
                {
                    maps: sample.maps,
                    loadedMaps: sample.loadedMaps,
                    geoMB: sample.geoBytes !== undefined ? bytesToMb(sample.geoBytes) : undefined,
                    texLoaded: sample.texLoaded,
                    texMB: sample.gpuTexBytes !== undefined ? bytesToMb(sample.gpuTexBytes) : undefined,
                    cacheMb: sample.cacheMb,
                    imgCount: sample.imgCount,
                    imgDecMB: sample.imgDecBytes !== undefined ? bytesToMb(sample.imgDecBytes) : undefined,
                },
                "info",
            );
            store.flush();
        }
        this.lastSampleMaps = sample.maps;
        this.lastSampleLoadedMaps = sample.loadedMaps;
    }

    private resetWindow(now: number): void {
        this.windowStart = now;
        this.frames = 0;
        this.frameSum = 0;
        this.frameMax = 0;
        this.jsSum = 0;
        this.jsMax = 0;
        this.slow25 = 0;
        this.slow50 = 0;
    }
}
