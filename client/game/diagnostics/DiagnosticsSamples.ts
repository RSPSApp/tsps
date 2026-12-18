import { bytesToMb, collectThresholdCrossings, type ThresholdCrossing } from "./DiagnosticsPolicy";
import type { DiagnosticsSessionData, DiagnosticsSummary, RenderSample } from "./DiagnosticsTypes";

export type SampleAccumulator = { fpsSum: number; fpsCount: number };

function peak(summary: DiagnosticsSummary, field: keyof DiagnosticsSummary, value: number | undefined): void {
    if (value === undefined || !Number.isFinite(value)) return;
    const record = summary as unknown as Record<string, unknown>;
    const current = record[field];
    record[field] = typeof current === "number" ? Math.max(current, value) : value;
}

/**
 * Appends one render sample, updates averages/high-water marks and the heartbeat mirror, and
 * returns any first-time threshold crossings for the store to log. Keeps per-sample work light.
 */
export function applyRenderSampleToSession(
    session: DiagnosticsSessionData,
    sample: RenderSample,
    maxSamples: number,
    accumulator: SampleAccumulator,
    firedThresholds: Set<string>,
): ThresholdCrossing[] {
    session.samples.push(sample);
    if (session.samples.length > maxSamples) {
        session.samples.splice(0, session.samples.length - maxSamples);
    }
    const summary = session.summary;
    if (Number.isFinite(sample.fps) && sample.fps > 0) {
        accumulator.fpsSum += sample.fps;
        accumulator.fpsCount++;
        summary.avgFps = Math.round((accumulator.fpsSum / accumulator.fpsCount) * 10) / 10;
        summary.minFps =
            summary.minFps === undefined
                ? Math.round(sample.fps)
                : Math.min(summary.minFps, Math.round(sample.fps));
    }
    if (sample.maxFrame !== undefined) {
        summary.maxFrameMs = Math.max(summary.maxFrameMs, Math.round(sample.maxFrame));
    }
    if (sample.slow25 !== undefined) summary.slowFrames += sample.slow25;

    const geoMB = sample.geoBytes !== undefined ? bytesToMb(sample.geoBytes) : undefined;
    const canvasMB = sample.canvasBytes !== undefined ? bytesToMb(sample.canvasBytes) : undefined;
    const sceneMB = sample.sceneBytes !== undefined ? bytesToMb(sample.sceneBytes) : undefined;
    const gpuTexMB = sample.gpuTexBytes !== undefined ? bytesToMb(sample.gpuTexBytes) : undefined;
    const gpuFbMB = sample.gpuFbBytes !== undefined ? bytesToMb(sample.gpuFbBytes) : undefined;
    const gpuBufMB = sample.gpuBufBytes !== undefined ? bytesToMb(sample.gpuBufBytes) : undefined;
    const imgDecMB = sample.imgDecBytes !== undefined ? bytesToMb(sample.imgDecBytes) : undefined;
    const uiMB = sample.uiBytes !== undefined ? bytesToMb(sample.uiBytes) : undefined;
    const audioMB = sample.audioBytes !== undefined ? bytesToMb(sample.audioBytes) : undefined;
    const wasmMB = sample.wasmBytes !== undefined ? bytesToMb(sample.wasmBytes) : undefined;
    peak(summary, "maxGeoMB", geoMB);
    peak(summary, "maxTexLoaded", sample.texLoaded);
    peak(summary, "maxTexTotal", sample.texTotal);
    peak(summary, "maxCanvasMB", canvasMB);
    peak(summary, "maxSceneMB", sceneMB);
    peak(summary, "maxMaps", sample.maps);
    peak(summary, "maxLoadedMaps", sample.loadedMaps);
    peak(summary, "maxCacheMB", sample.cacheMb);
    peak(summary, "maxCacheSparseMB", sample.cacheSparseMb);
    peak(summary, "maxCacheFilesMB", sample.cacheFilesMb);
    peak(summary, "maxImgCount", sample.imgCount);
    peak(summary, "maxImgMB", sample.imgMb);
    peak(summary, "maxImgDecMB", imgDecMB);
    peak(summary, "maxHeapMB", sample.heap);
    peak(summary, "maxGpuTexMB", gpuTexMB);
    peak(summary, "maxGpuFbMB", gpuFbMB);
    peak(summary, "maxGpuBufMB", gpuBufMB);
    peak(summary, "maxUiLayers", sample.uiLayers);
    peak(summary, "maxUiMB", uiMB);
    peak(summary, "maxAudioMB", audioMB);
    peak(summary, "maxWasmMB", wasmMB);

    const heartbeat = session.heartbeat;
    heartbeat.fps = sample.fps;
    if (sample.heap !== undefined) heartbeat.heapMB = sample.heap;
    if (geoMB !== undefined) heartbeat.geoMB = geoMB;
    if (sample.texLoaded !== undefined) heartbeat.texLoaded = sample.texLoaded;
    if (sample.texTotal !== undefined) heartbeat.texTotal = sample.texTotal;
    if (gpuTexMB !== undefined) heartbeat.texMB = gpuTexMB;
    if (gpuFbMB !== undefined) heartbeat.fbMB = gpuFbMB;
    if (wasmMB !== undefined) heartbeat.wasmMB = wasmMB;
    if (canvasMB !== undefined) heartbeat.canvasMB = canvasMB;
    if (sceneMB !== undefined) heartbeat.sceneMB = sceneMB;
    if (sample.maps !== undefined) heartbeat.maps = sample.maps;
    if (sample.loadedMaps !== undefined) heartbeat.loadedMaps = sample.loadedMaps;
    if (sample.cacheMb !== undefined) heartbeat.cacheMB = sample.cacheMb;
    if (sample.cacheSparseMb !== undefined) heartbeat.cacheSparseMB = sample.cacheSparseMb;
    if (sample.cacheFilesMb !== undefined) heartbeat.cacheFilesMB = sample.cacheFilesMb;
    if (sample.imgCount !== undefined) heartbeat.imgCount = sample.imgCount;
    if (sample.imgMb !== undefined) heartbeat.imgMB = sample.imgMb;
    if (imgDecMB !== undefined) heartbeat.imgDecMB = imgDecMB;
    if (uiMB !== undefined) heartbeat.uiMB = uiMB;
    if (audioMB !== undefined) heartbeat.audioMB = audioMB;
    if (sample.js5InFlight !== undefined) heartbeat.js5InFlight = sample.js5InFlight;
    if (sample.js5FetchedBytes !== undefined) heartbeat.js5FetchedBytes = sample.js5FetchedBytes;
    if (sample.js5FetchedGroups !== undefined) heartbeat.js5FetchedGroups = sample.js5FetchedGroups;
    if (sample.prefetchActive !== undefined) heartbeat.prefetchActive = sample.prefetchActive;
    if (sample.prefetchRemainingBytes !== undefined) {
        heartbeat.prefetchRemainingBytes = sample.prefetchRemainingBytes;
    }

    return collectThresholdCrossings(sample, firedThresholds);
}
