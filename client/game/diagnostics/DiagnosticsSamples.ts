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
    peak(summary, "maxGeoMB", geoMB);
    peak(summary, "maxTexLoaded", sample.texLoaded);
    peak(summary, "maxTexTotal", sample.texTotal);
    peak(summary, "maxCanvasMB", canvasMB);
    peak(summary, "maxSceneMB", sceneMB);
    peak(summary, "maxMaps", sample.maps);
    peak(summary, "maxLoadedMaps", sample.loadedMaps);
    peak(summary, "maxCacheMB", sample.cacheMb);
    peak(summary, "maxImgCount", sample.imgCount);
    peak(summary, "maxImgMB", sample.imgMb);
    peak(summary, "maxHeapMB", sample.heap);

    const heartbeat = session.heartbeat;
    heartbeat.fps = sample.fps;
    if (sample.heap !== undefined) heartbeat.heapMB = sample.heap;
    if (geoMB !== undefined) heartbeat.geoMB = geoMB;
    if (sample.texLoaded !== undefined) heartbeat.texLoaded = sample.texLoaded;
    if (sample.texTotal !== undefined) heartbeat.texTotal = sample.texTotal;
    if (canvasMB !== undefined) heartbeat.canvasMB = canvasMB;
    if (sceneMB !== undefined) heartbeat.sceneMB = sceneMB;
    if (sample.maps !== undefined) heartbeat.maps = sample.maps;
    if (sample.loadedMaps !== undefined) heartbeat.loadedMaps = sample.loadedMaps;
    if (sample.cacheMb !== undefined) heartbeat.cacheMB = sample.cacheMb;
    if (sample.imgCount !== undefined) heartbeat.imgCount = sample.imgCount;
    if (sample.imgMb !== undefined) heartbeat.imgMB = sample.imgMb;

    return collectThresholdCrossings(sample, firedThresholds);
}
